import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { PAYMENT_STATUS } from '../constants/payment.js';
import {
  TABLE_ENGAGEMENT_STATUS,
  TABLE_OCCUPANCY,
  TABLE_SESSION_STATUS,
  TABLE_STATUS,
} from '../constants/tables.js';
import { env } from '../config/env.js';
import { withMongoTransaction } from '../config/db.js';
import { cacheGetJson, cacheSetJson } from '../config/redis.js';
import { measureDbCall } from '../middleware/perfMiddleware.js';
import { getCachedBusinessContext } from './catalogCacheService.js';
import { AuditLog } from '../models/AuditLog.js';
import { BillGroup } from '../models/BillGroup.js';
import { Order } from '../models/Order.js';
import { Setting } from '../models/Setting.js';
import { Table } from '../models/Table.js';
import { TableAssignment } from '../models/TableAssignment.js';
import { TableSession } from '../models/TableSession.js';
import { CustomerQrToken } from '../models/CustomerQrToken.js';
import { TableDailyAccess } from '../models/TableDailyAccess.js';
import { TableQrToken } from '../models/TableQrToken.js';
import { User } from '../models/User.js';
import {
  buildSeatsMap,
  formatBillGroupSummary,
} from './billGroupService.js';
import {
  formatTableSessionSummary,
  recalculateTableSessionTotals,
} from './tableSessionService.js';
import { getRestaurantBusinessDate, resolveValidTimezone } from '../utils/businessDate.js';
import {
  DEFAULT_PUBLIC_AVAILABILITY_URL,
  DEFAULT_PUBLIC_DINING_URL,
  isValidPublicHttpUrl,
  pickFirstPublicHttpUrl,
} from '../utils/publicUrl.js';
import { recordAuditLog } from './auditService.js';

const AES_ALGO = 'aes-256-gcm';

function deriveQrEncryptionKey(kind = 'WAITER') {
  const namespace = kind === 'CUSTOMER' ? 'altaf-customer-qr' : 'altaf-waiter-qr';
  return crypto
    .createHash('sha256')
    .update(`${namespace}::${String(env.jwtSecret || 'fallback-dev-secret')}`)
    .digest();
}

export function hashQrToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

export function generateOpaqueQrToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function generatePublicRefCode() {
  return String(crypto.randomInt(100000, 999999));
}

export function encryptQrToken(rawToken, kind = 'WAITER') {
  const key = deriveQrEncryptionKey(kind);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(AES_ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(rawToken), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptQrToken(payload, kind = 'WAITER') {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3) return '';
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveQrEncryptionKey(kind);
    const decipher = crypto.createDecipheriv(AES_ALGO, key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

/**
 * Extracts opaque token either from raw token input or scanned QR URL.
 * Waiter mode reads ?t= / ?token= / /qr/... / /scan/... and never treats ?ct= as a waiter token.
 */
export function extractTokenFromScannedInput(rawInput, { allowCustomerParam = false } = {}) {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';

  if (/^https?:\/\//i.test(raw) || raw.startsWith('/')) {
    try {
      const parsed = raw.startsWith('/')
        ? new URL(raw, 'https://portal.local')
        : new URL(raw);
      if (allowCustomerParam) {
        const cToken = parsed.searchParams.get('ct');
        return cToken && cToken.trim() ? cToken.trim() : '';
      }
      if (parsed.searchParams.has('ct') && !parsed.searchParams.get('t') && !parsed.searchParams.get('token')) {
        return '';
      }
      const qToken = parsed.searchParams.get('t') || parsed.searchParams.get('token');
      if (qToken && qToken.trim()) {
        return qToken.trim();
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      const qrIdx = segments.findIndex((s) => s === 'qr' || s === 'scan');
      if (qrIdx >= 0 && segments[qrIdx + 1]) {
        return segments[qrIdx + 1].trim();
      }
    } catch {
      // fall through
    }
  }

  return raw;
}

export async function resolveWaiterBaseUrl(explicitBaseUrl = '') {
  const cleanExplicit = String(explicitBaseUrl || '').trim().replace(/\/+$/, '');
  if (cleanExplicit) return cleanExplicit;

  const envUrl = String(process.env.CLIENT_WAITER_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;

  const setting = await Setting.findOne({ key: 'restaurant' }).select('waiterAppUrl').lean();
  const dbUrl = String(setting?.waiterAppUrl || '').trim().replace(/\/+$/, '');
  if (dbUrl) return dbUrl;

  return 'http://localhost:5176';
}

export async function resolveOrderingBaseUrl(explicitBaseUrl = '') {
  const cleanExplicit = String(explicitBaseUrl || '').trim().replace(/\/+$/, '');
  if (cleanExplicit) return cleanExplicit;

  const envUrl = String(process.env.CLIENT_ORDERING_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;

  const setting = await Setting.findOne({ key: 'restaurant' }).select('orderingAppUrl').lean();
  const dbUrl = String(setting?.orderingAppUrl || '').trim().replace(/\/+$/, '');
  if (dbUrl) return dbUrl;

  return 'http://localhost:5173';
}

/**
 * Resolves the deployed public Availability Website URL for all Customer Dining Table QRs.
 * Strictly blocks localhost, 127.0.0.1, private LAN IPs, and Ordering Website fallbacks.
 */
export async function resolveAvailabilityBaseUrl(explicitBaseUrl = '') {
  const explicitPublic = pickFirstPublicHttpUrl(explicitBaseUrl);
  if (explicitPublic) return explicitPublic;

  const envPublic = pickFirstPublicHttpUrl(process.env.CLIENT_AVAILABILITY_URL);
  if (envPublic) return envPublic;

  const setting = await Setting.findOne({ key: 'restaurant' }).select('availabilityAppUrl').lean();
  const dbPublic = pickFirstPublicHttpUrl(setting?.availabilityAppUrl);
  if (dbPublic) return dbPublic;

  return DEFAULT_PUBLIC_AVAILABILITY_URL;
}

/**
 * Resolves the deployed public Customer Dining Ordering Website URL for all Customer Dining Table QRs.
 * Never returns localhost / private IPs, and never the Availability Website.
 */
export async function resolveCustomerDiningBaseUrl(explicitBaseUrl = '') {
  const availabilityHosts = new Set(
    [DEFAULT_PUBLIC_AVAILABILITY_URL, process.env.CLIENT_AVAILABILITY_URL]
      .flatMap((v) => String(v || '').split(','))
      .map((v) => {
        try {
          return new URL(v.trim()).host.toLowerCase();
        } catch {
          return '';
        }
      })
      .filter(Boolean)
  );
  const isDiningCandidate = (url) => {
    if (!url) return false;
    try {
      return !availabilityHosts.has(new URL(url).host.toLowerCase());
    } catch {
      return false;
    }
  };

  const explicitPublic = pickFirstPublicHttpUrl(explicitBaseUrl);
  if (isDiningCandidate(explicitPublic)) return explicitPublic;

  const envPublic = pickFirstPublicHttpUrl(process.env.CLIENT_ORDERING_URL);
  if (isDiningCandidate(envPublic)) return envPublic;

  const setting = await Setting.findOne({ key: 'restaurant' }).select('orderingAppUrl').lean();
  const dbPublic = pickFirstPublicHttpUrl(setting?.orderingAppUrl);
  if (isDiningCandidate(dbPublic)) return dbPublic;

  return DEFAULT_PUBLIC_DINING_URL;
}

export function buildWaiterQrScanUrl(baseWaiterUrl, rawToken, publicRefCode = '') {
  const cleanBase = String(baseWaiterUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase || !rawToken) return '';
  const url = new URL(`${cleanBase}/scan`);
  url.searchParams.set('t', rawToken);
  if (publicRefCode) {
    url.searchParams.set('ref', publicRefCode);
  }
  return url.toString();
}

export function buildCustomerQrScanUrl(baseDiningUrl, tableNumber, rawToken = '') {
  const cleanBase = String(baseDiningUrl || '').trim().replace(/\/+$/, '');
  const tblNum = Number(tableNumber);
  if (!cleanBase || !isValidPublicHttpUrl(cleanBase) || !Number.isInteger(tblNum) || tblNum < 1) {
    return '';
  }
  const url = new URL(`${cleanBase}/order`);
  url.searchParams.set('table', String(tblNum));
  if (rawToken) {
    url.searchParams.set('ct', rawToken);
  }
  return url.toString();
}

function getQrMetaByKind(kind = 'WAITER') {
  if (kind === 'CUSTOMER') {
    return {
      kind: 'CUSTOMER',
      Model: CustomerQrToken,
      label: 'Customer Dining QR',
      auditPrefix: 'CUSTOMER_QR',
    };
  }
  return {
    kind: 'WAITER',
    Model: TableQrToken,
    label: 'Waiter QR',
    auditPrefix: 'WAITER_QR',
  };
}

function resolveStatusFromLatestDoc(latestDoc) {
  if (!latestDoc) {
    return { status: 'NOT_GENERATED', isActive: false };
  }
  if (latestDoc.status === 'REVOKED') {
    return { status: 'REVOKED', isActive: false };
  }
  if (latestDoc.status === 'DISABLED' || latestDoc.isActive === false) {
    return { status: 'DISABLED', isActive: false };
  }
  return { status: 'ACTIVE', isActive: true };
}

async function syncTableSummaryFromQrState(
  tableIdOrNum,
  kind,
  { status, version, publicRefCode },
  session = null
) {
  const filter = mongoose.Types.ObjectId.isValid(String(tableIdOrNum))
    ? { _id: tableIdOrNum }
    : { tableNumber: Number(tableIdOrNum) };
  const opts = session ? { session } : {};

  if (kind === 'CUSTOMER') {
    const update = {
      customerQrStatus: status,
      customerQrEnabled: status === 'ACTIVE',
      ...(typeof version === 'number' ? { customerQrVersion: version } : {}),
      ...(publicRefCode !== undefined ? { customerQrPublicRefCode: publicRefCode } : {}),
    };
    await Table.updateOne(filter, { $set: update }, opts);
    return;
  }

  const update = {
    waiterQrStatus: status,
    waiterQrEnabled: status === 'ACTIVE',
    ...(publicRefCode ? { publicRefCode } : {}),
  };
  await Table.updateOne(filter, { $set: update }, opts);
}

async function ensureTableHasQrByKind(tableDoc, kind, createdByAdminId = 'SYSTEM') {
  if (!tableDoc?._id) return null;
  const { Model } = getQrMetaByKind(kind);

  const existingLatest = await Model.findOne({ tableNumber: tableDoc.tableNumber })
    .sort({ version: -1 })
    .select('+encryptedToken')
    .lean();

  if (existingLatest) {
    const resolved = resolveStatusFromLatestDoc(existingLatest);
    await syncTableSummaryFromQrState(tableDoc._id, kind, {
      status: resolved.status,
      version: existingLatest.version,
      publicRefCode: existingLatest.publicRefCode,
    });
    return existingLatest;
  }

  const rawToken = generateOpaqueQrToken();
  const tokenHash = hashQrToken(rawToken);
  const encryptedToken = encryptQrToken(rawToken, kind);
  const publicRefCode =
    kind === 'WAITER' && tableDoc.publicRefCode
      ? tableDoc.publicRefCode
      : generatePublicRefCode();

  try {
    const created = await Model.create({
      table: tableDoc._id,
      tableNumber: tableDoc.tableNumber,
      tokenHash,
      encryptedToken,
      publicRefCode,
      version: 1,
      qrType: kind,
      status: 'ACTIVE',
      isActive: true,
      createdByAdminId,
    });

    await syncTableSummaryFromQrState(tableDoc._id, kind, {
      status: 'ACTIVE',
      version: 1,
      publicRefCode,
    });

    return created.toObject();
  } catch (err) {
    if (err?.code === 11000) {
      return Model.findOne({ tableNumber: tableDoc.tableNumber })
        .sort({ version: -1 })
        .select('+encryptedToken')
        .lean();
    }
    throw err;
  }
}

export async function ensureTableHasWaiterQr(tableDoc, createdByAdminId = 'SYSTEM') {
  return ensureTableHasQrByKind(tableDoc, 'WAITER', createdByAdminId);
}

export async function ensureTableHasCustomerQr(tableDoc, createdByAdminId = 'SYSTEM') {
  return ensureTableHasQrByKind(tableDoc, 'CUSTOMER', createdByAdminId);
}

/**
 * Safely normalizes missing status/isActive metadata across existing Waiter & Customer QR collections
 * without modifying active/revoked token values or deleting existing records.
 */
export async function migrateTableQrRecordsSafe() {
  await Promise.all([
    TableQrToken.updateMany(
      { qrType: { $exists: false } },
      { $set: { qrType: 'WAITER' } }
    ),
    TableQrToken.updateMany(
      { status: 'ACTIVE', isActive: { $ne: true } },
      { $set: { isActive: true } }
    ),
    TableQrToken.updateMany(
      { status: 'REVOKED', isActive: { $ne: false } },
      { $set: { isActive: false } }
    ),
    TableQrToken.updateMany(
      { status: 'DISABLED', isActive: { $ne: false } },
      { $set: { isActive: false } }
    ),
    CustomerQrToken.updateMany(
      { status: 'ACTIVE', isActive: { $ne: true } },
      { $set: { isActive: true } }
    ),
    CustomerQrToken.updateMany(
      { status: { $in: ['DISABLED', 'REVOKED'] }, isActive: { $ne: false } },
      { $set: { isActive: false } }
    ),
  ]);

  const settingDoc = await Setting.findOne({ key: 'restaurant' }).select('availabilityAppUrl orderingAppUrl').lean();
  // The Dining Ordering URL is customer-facing; repair a stored localhost / private-IP value.
  if (settingDoc && !pickFirstPublicHttpUrl(settingDoc.orderingAppUrl)) {
    await Setting.updateOne(
      { key: 'restaurant' },
      { $set: { orderingAppUrl: pickFirstPublicHttpUrl(process.env.CLIENT_ORDERING_URL) || DEFAULT_PUBLIC_DINING_URL } }
    );
  }
  if (!pickFirstPublicHttpUrl(settingDoc?.availabilityAppUrl)) {
    const publicAvailUrl =
      pickFirstPublicHttpUrl(process.env.CLIENT_AVAILABILITY_URL) || DEFAULT_PUBLIC_AVAILABILITY_URL;
    await Setting.updateOne(
      { key: 'restaurant' },
      { $set: { availabilityAppUrl: publicAvailUrl } }
    );
  }

  const tables = await Table.find().sort({ tableNumber: 1 }).lean();
  for (const tbl of tables) {
    // Customer Dining QRs open the Dining Ordering Website (/order?table=N).
    // Restores paths previously rewritten to the Availability Website; other custom paths are kept.
    const targetQrPath = `/order?table=${tbl.tableNumber}`;
    if (!tbl.qrPath || /^\/\?table=\d+#availability$/i.test(tbl.qrPath)) {
      await Table.updateOne({ _id: tbl._id }, { $set: { qrPath: targetQrPath } });
    }
    await ensureTableHasCustomerQr(tbl, 'SAFE_MIGRATION');
    const latestWaiter = await TableQrToken.findOne({ tableNumber: tbl.tableNumber })
      .sort({ version: -1 })
      .lean();
    const waiterSummary = resolveStatusFromLatestDoc(latestWaiter);
    await syncTableSummaryFromQrState(tbl._id, 'WAITER', {
      status: waiterSummary.status,
      publicRefCode: latestWaiter?.publicRefCode || tbl.publicRefCode || '',
    });
  }
}

async function generateOrRotateQrByKind({ tableNumber, kind, actor = null }) {
  const tblNum = Number(tableNumber);
  const { Model, label, auditPrefix } = getQrMetaByKind(kind);

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const adminId = actor?.adminId || 'ADMIN';
    const now = new Date();

    await Model.updateMany(
      { tableNumber: tblNum, status: { $in: ['ACTIVE', 'DISABLED'] } },
      {
        $set: {
          status: 'REVOKED',
          isActive: false,
          revokedAt: now,
          revokedByAdminId: adminId,
        },
      },
      opts
    );

    const lastDoc = await Model.findOne({ tableNumber: tblNum })
      .sort({ version: -1 })
      .select('version')
      .session(session)
      .lean();
    const nextVersion = Number(lastDoc?.version || 0) + 1;

    const rawToken = generateOpaqueQrToken();
    const tokenHash = hashQrToken(rawToken);
    const encryptedToken = encryptQrToken(rawToken, kind);
    const publicRefCode = generatePublicRefCode();

    const [created] = await Model.create(
      [
        {
          table: tableDoc._id,
          tableNumber: tblNum,
          tokenHash,
          encryptedToken,
          publicRefCode,
          version: nextVersion,
          qrType: kind,
          status: 'ACTIVE',
          isActive: true,
          createdByAdminId: adminId,
        },
      ],
      opts
    );

    await syncTableSummaryFromQrState(
      tableDoc._id,
      kind,
      {
        status: 'ACTIVE',
        version: nextVersion,
        publicRefCode,
      },
      session
    );

    await recordAuditLog(
      {
        actor,
        action: `${auditPrefix}_GENERATED`,
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `Generated ${label} v${nextVersion} (Ref ${publicRefCode}) for Table 0${tblNum}`,
        metadata: { tableNumber: tblNum, qrType: kind, version: nextVersion, publicRefCode },
      },
      session
    );

    return {
      tokenDoc: created.toObject(),
      rawToken,
      publicRefCode,
    };
  });
}

async function setQrActivationByKind({ tableNumber, kind, enabled, actor = null }) {
  const tblNum = Number(tableNumber);
  const { Model, label, auditPrefix } = getQrMetaByKind(kind);

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const latestDoc = await Model.findOne({ tableNumber: tblNum })
      .sort({ version: -1 })
      .select('+encryptedToken')
      .session(session);

    if (!latestDoc || latestDoc.status === 'REVOKED') {
      throw Object.assign(
        new Error(
          `${label} for Table 0${tblNum} is ${!latestDoc ? 'not generated' : 'revoked'}. Click Generate / Regenerate QR to create an active QR code.`
        ),
        { statusCode: 409 }
      );
    }

    const nextEnabled = Boolean(enabled);
    const nextStatus = nextEnabled ? 'ACTIVE' : 'DISABLED';
    const adminId = actor?.adminId || 'ADMIN';
    const now = new Date();

    if (nextEnabled) {
      // Ensure partial unique constraint consistency if any stale active record existed
      await Model.updateMany(
        { tableNumber: tblNum, status: 'ACTIVE', _id: { $ne: latestDoc._id } },
        { $set: { status: 'REVOKED', isActive: false, revokedAt: now, revokedByAdminId: adminId } },
        opts
      );
    }

    latestDoc.status = nextStatus;
    latestDoc.isActive = nextEnabled;
    latestDoc.disabledAt = nextEnabled ? null : now;
    latestDoc.disabledByAdminId = nextEnabled ? '' : adminId;
    await latestDoc.save(opts);

    await syncTableSummaryFromQrState(
      tableDoc._id,
      kind,
      {
        status: nextStatus,
        version: latestDoc.version,
        publicRefCode: latestDoc.publicRefCode,
      },
      session
    );

    await recordAuditLog(
      {
        actor,
        action: `${auditPrefix}_${nextEnabled ? 'ENABLED' : 'DISABLED'}`,
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `${nextEnabled ? 'Enabled' : 'Disabled'} ${label} v${latestDoc.version} for Table 0${tblNum}`,
        metadata: { tableNumber: tblNum, qrType: kind, version: latestDoc.version, isActive: nextEnabled },
      },
      session
    );

    return {
      tableNumber: tblNum,
      status: nextStatus,
      isActive: nextEnabled,
      version: latestDoc.version,
      publicRefCode: latestDoc.publicRefCode,
    };
  });
}

async function revokeQrByKind({ tableNumber, kind, actor = null }) {
  const tblNum = Number(tableNumber);
  const { Model, label, auditPrefix } = getQrMetaByKind(kind);

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const now = new Date();
    const adminId = actor?.adminId || 'ADMIN';

    const updateRes = await Model.updateMany(
      { tableNumber: tblNum, status: { $in: ['ACTIVE', 'DISABLED'] } },
      {
        $set: {
          status: 'REVOKED',
          isActive: false,
          revokedAt: now,
          revokedByAdminId: adminId,
        },
      },
      opts
    );

    await syncTableSummaryFromQrState(
      tableDoc._id,
      kind,
      { status: 'REVOKED' },
      session
    );

    await recordAuditLog(
      {
        actor,
        action: `${auditPrefix}_REVOKED`,
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `Revoked ${label} for Table 0${tblNum}`,
        metadata: { tableNumber: tblNum, qrType: kind, revokedCount: updateRes.modifiedCount || 0 },
      },
      session
    );

    return {
      tableNumber: tblNum,
      status: 'REVOKED',
      revokedCount: updateRes.modifiedCount || 0,
    };
  });
}

export async function listQrRecordsForTables({ kind = 'WAITER', baseUrl = '' }) {
  const { Model } = getQrMetaByKind(kind);
  const [tables, allTokens] = await Promise.all([
    Table.find().sort({ tableNumber: 1 }).lean(),
    Model.find().select('+encryptedToken').sort({ tableNumber: 1, version: -1 }).lean(),
  ]);

  const latestByTable = new Map();
  for (const doc of allTokens) {
    if (!latestByTable.has(doc.tableNumber)) {
      latestByTable.set(doc.tableNumber, doc);
    }
  }

  return tables.map((tbl) => {
    const latest = latestByTable.get(tbl.tableNumber) || null;
    const resolved = resolveStatusFromLatestDoc(latest);
    const isActive = resolved.status === 'ACTIVE';
    const rawToken =
      isActive && latest?.encryptedToken ? decryptQrToken(latest.encryptedToken, kind) : '';
    const qrValue =
      isActive && rawToken
        ? kind === 'CUSTOMER'
          ? buildCustomerQrScanUrl(baseUrl, tbl.tableNumber, rawToken)
          : buildWaiterQrScanUrl(baseUrl, rawToken, latest.publicRefCode)
        : '';

    return {
      tableNumber: tbl.tableNumber,
      capacity: tbl.capacity,
      qrType: kind,
      status: resolved.status,
      isActive,
      version: latest?.version || 0,
      publicRefCode: latest?.publicRefCode || (kind === 'WAITER' ? tbl.publicRefCode : tbl.customerQrPublicRefCode) || '',
      qrValue,
      ...(kind === 'CUSTOMER' ? { legacyPath: `/order?table=${tbl.tableNumber}` } : {}),
      rawToken: isActive ? rawToken : '',
      lastScannedAt: latest?.lastScannedAt || null,
      disabledAt: latest?.disabledAt || null,
      revokedAt: latest?.revokedAt || null,
      updatedAt: latest?.updatedAt || tbl.updatedAt,
    };
  });
}

export async function generateOrRotateTableWaiterQr({ tableNumber, actor = null }) {
  return generateOrRotateQrByKind({ tableNumber, kind: 'WAITER', actor });
}

export async function setTableWaiterQrActivation({ tableNumber, enabled, actor = null }) {
  return setQrActivationByKind({ tableNumber, kind: 'WAITER', enabled, actor });
}

export async function revokeTableWaiterQr({ tableNumber, actor = null }) {
  return revokeQrByKind({ tableNumber, kind: 'WAITER', actor });
}

export async function generateOrRotateTableCustomerQr({ tableNumber, actor = null }) {
  return generateOrRotateQrByKind({ tableNumber, kind: 'CUSTOMER', actor });
}

export async function setTableCustomerQrActivation({ tableNumber, enabled, actor = null }) {
  return setQrActivationByKind({ tableNumber, kind: 'CUSTOMER', enabled, actor });
}

export async function revokeTableCustomerQr({ tableNumber, actor = null }) {
  return revokeQrByKind({ tableNumber, kind: 'CUSTOMER', actor });
}

/**
 * Validates Customer Dining QR (?table=N and/or ?ct=TOKEN).
 * Strictly isolated from Waiter QR records so waiter/staff data is never exposed publicly.
 */
export async function validateCustomerDiningQr({
  rawQrInput = '',
  tableNumberParam = null,
  recordScan = false,
} = {}) {
  const inputStr = String(rawQrInput || '').trim();
  let parsedTableFromUrl = null;
  let hasWaiterParam = false;

  if (/^https?:\/\//i.test(inputStr) || inputStr.startsWith('/')) {
    try {
      const parsed = inputStr.startsWith('/')
        ? new URL(inputStr, 'https://ordering.local')
        : new URL(inputStr);
      hasWaiterParam = Boolean(parsed.searchParams.get('t') || parsed.searchParams.get('token'));
      const tParam = parsed.searchParams.get('table');
      if (tParam !== null && tParam !== '') {
        parsedTableFromUrl = Number(tParam);
      }
    } catch {
      // ignore URL parse error
    }
  }

  if (hasWaiterParam) {
    throw Object.assign(
      new Error('This QR code is available for authorized staff only.'),
      { statusCode: 403, qrStatus: 'WAITER_ONLY' }
    );
  }

  const token = extractTokenFromScannedInput(inputStr, { allowCustomerParam: true });
  const requestedTable =
    tableNumberParam !== null && tableNumberParam !== ''
      ? Number(tableNumberParam)
      : parsedTableFromUrl;

  if (token) {
    if (token.length < 16) {
      throw Object.assign(new Error('Invalid dining table QR token format.'), {
        statusCode: 400,
        qrStatus: 'INVALID',
      });
    }

    const tokenHash = hashQrToken(token);
    const qrDoc = await CustomerQrToken.findOne({ tokenHash }).lean();
    if (!qrDoc) {
      throw Object.assign(new Error('Invalid or unrecognized dining table QR code.'), {
        statusCode: 404,
        qrStatus: 'INVALID',
      });
    }

    if (
      requestedTable !== null &&
      Number.isInteger(requestedTable) &&
      requestedTable > 0 &&
      requestedTable !== qrDoc.tableNumber
    ) {
      throw Object.assign(new Error('Dining QR code does not match the requested table.'), {
        statusCode: 400,
        qrStatus: 'INVALID',
      });
    }

    if (qrDoc.status === 'REVOKED') {
      throw Object.assign(
        new Error(
          `This dining QR code for Table 0${qrDoc.tableNumber} has been revoked or replaced. Please scan the updated table QR.`
        ),
        { statusCode: 403, qrStatus: 'REVOKED' }
      );
    }

    if (qrDoc.status === 'DISABLED' || qrDoc.isActive === false) {
      throw Object.assign(
        new Error(
          `Dining table menu QR for Table 0${qrDoc.tableNumber} is temporarily disabled by Admin.`
        ),
        { statusCode: 403, qrStatus: 'DISABLED' }
      );
    }

    if (recordScan) {
      CustomerQrToken.updateOne(
        { _id: qrDoc._id },
        { $set: { lastScannedAt: new Date() } }
      ).catch(() => {});
    }

    return {
      valid: true,
      tableNumber: qrDoc.tableNumber,
      status: 'ACTIVE',
      isActive: true,
      version: qrDoc.version,
      mode: 'TOKEN',
    };
  }

  if (!Number.isInteger(requestedTable) || requestedTable < 1 || requestedTable > 6) {
    throw Object.assign(new Error('Valid dining table number (1 to 6) or table QR is required.'), {
      statusCode: 400,
      qrStatus: 'INVALID',
    });
  }

  const tblDoc = await Table.findOne({ tableNumber: requestedTable })
    .select('tableNumber customerQrStatus customerQrEnabled customerQrVersion')
    .lean();

  if (!tblDoc) {
    throw Object.assign(new Error(`Table 0${requestedTable} was not found.`), {
      statusCode: 404,
      qrStatus: 'INVALID',
    });
  }

  const latestCustomerToken = await CustomerQrToken.findOne({ tableNumber: requestedTable })
    .sort({ version: -1 })
    .select('status isActive version')
    .lean();

  const resolved = latestCustomerToken
    ? resolveStatusFromLatestDoc(latestCustomerToken)
    : {
        status: tblDoc.customerQrStatus || (tblDoc.customerQrEnabled === false ? 'DISABLED' : 'ACTIVE'),
        isActive: tblDoc.customerQrEnabled !== false,
      };

  if (resolved.status === 'NOT_GENERATED') {
    throw Object.assign(
      new Error(`Customer Dining QR for Table 0${requestedTable} has not been generated yet.`),
      { statusCode: 403, qrStatus: 'NOT_GENERATED' }
    );
  }
  if (resolved.status === 'REVOKED') {
    throw Object.assign(
      new Error(`Customer Dining QR for Table 0${requestedTable} has been revoked by Admin.`),
      { statusCode: 403, qrStatus: 'REVOKED' }
    );
  }
  if (resolved.status === 'DISABLED' || !resolved.isActive) {
    throw Object.assign(
      new Error(`Dining table menu QR for Table 0${requestedTable} is temporarily disabled by Admin.`),
      { statusCode: 403, qrStatus: 'DISABLED' }
    );
  }

  return {
    valid: true,
    tableNumber: tblDoc.tableNumber,
    status: 'ACTIVE',
    isActive: true,
    version: latestCustomerToken?.version || tblDoc.customerQrVersion || 1,
    mode: 'LEGACY_PATH',
  };
}

/**
 * Public unauthenticated lookup for customer phone camera scans.
 * Strictly returns only a harmless staff-only notice and opaque public reference, never table numbers,
 * internal IDs, waiter names, orders, or product details.
 */
export async function lookupPublicQrNotice(rawInput) {
  const token = extractTokenFromScannedInput(rawInput, { allowCustomerParam: false });
  if (!token || token.length < 16) {
    return {
      authorizedStaffOnly: true,
      referenceCode: null,
      message: 'This QR code is available for authorized staff only.',
    };
  }

  const hash = hashQrToken(token);
  const qrDoc = await TableQrToken.findOne({
    tokenHash: hash,
    status: 'ACTIVE',
    isActive: { $ne: false },
  })
    .select('publicRefCode status')
    .lean();

  if (!qrDoc) {
    return {
      authorizedStaffOnly: true,
      referenceCode: null,
      message: 'This QR code is available for authorized staff only.',
    };
  }

  return {
    authorizedStaffOnly: true,
    referenceCode: `Table Reference: ${qrDoc.publicRefCode}`,
    message: 'This QR code is available for authorized staff only.',
  };
}

export function computeTableCurrentStatus(tableDoc, activeOrders = [], openSession = null) {
  if (openSession?.status === TABLE_SESSION_STATUS.PAYMENT_PENDING) {
    return TABLE_STATUS.PAYMENT_PENDING;
  }
  if (activeOrders.length > 0) {
    const hasUnfinishedKitchen = activeOrders.some(
      (o) => o.orderStatus !== ORDER_STATUS.SERVED && o.orderStatus !== ORDER_STATUS.COMPLETED
    );
    const hasPendingPayment = activeOrders.some((o) => o.paymentStatus === PAYMENT_STATUS.PENDING);
    if (!hasUnfinishedKitchen && hasPendingPayment) {
      return TABLE_STATUS.PAYMENT_PENDING;
    }
    return TABLE_STATUS.OCCUPIED;
  }
  if (openSession || tableDoc?.assignedWaiter || tableDoc?.activeAssignmentId) {
    return TABLE_STATUS.OCCUPIED;
  }
  if (tableDoc?.occupancyStatus === TABLE_OCCUPANCY.OCCUPIED) {
    return TABLE_STATUS.OCCUPIED;
  }
  return TABLE_STATUS.AVAILABLE;
}

export function computeTableEngagementStatus(tableDoc, activeOrders = []) {
  if (activeOrders.length > 0) {
    const kitchenActive = activeOrders.some((o) =>
      [ORDER_STATUS.PREPARING, ORDER_STATUS.READY].includes(o.orderStatus)
    );
    if (kitchenActive) {
      return TABLE_ENGAGEMENT_STATUS.PREPARING;
    }

    const orderPending = activeOrders.some((o) =>
      [ORDER_STATUS.NEW, ORDER_STATUS.PENDING, ORDER_STATUS.ACCEPTED].includes(o.orderStatus)
    );
    if (orderPending) {
      return TABLE_ENGAGEMENT_STATUS.ORDER_PENDING;
    }

    const servedUnpaid = activeOrders.some(
      (o) =>
        (o.orderStatus === ORDER_STATUS.SERVED || o.orderStatus === ORDER_STATUS.COMPLETED) &&
        o.paymentStatus === PAYMENT_STATUS.PENDING
    );
    if (servedUnpaid) {
      return TABLE_ENGAGEMENT_STATUS.BILL_PENDING;
    }
  }

  if (tableDoc?.assignedWaiter || tableDoc?.activeAssignmentId) {
    return TABLE_ENGAGEMENT_STATUS.WAITER_ASSIGNED;
  }

  if (tableDoc?.occupancyStatus === TABLE_OCCUPANCY.OCCUPIED) {
    return TABLE_ENGAGEMENT_STATUS.OCCUPIED;
  }

  return TABLE_ENGAGEMENT_STATUS.AVAILABLE;
}

export async function getRestaurantBusinessContext(session = null, now = new Date()) {
  if (!session) {
    return getCachedBusinessContext(now);
  }
  const query = Setting.findOne({ key: 'restaurant' }).select('timezone').session(session);
  const setting = await query.lean();
  const timezone = resolveValidTimezone(setting?.timezone);
  const businessDate = getRestaurantBusinessDate(now, timezone);
  return { timezone, businessDate };
}

export async function expireStaleDailyTableState({
  businessDate,
  timezone = 'Asia/Kolkata',
  tableNumber = null,
  session = null,
  now = new Date(),
} = {}) {
  const opts = session ? { session } : {};
  const resolvedDate = businessDate || getRestaurantBusinessDate(now, timezone);
  const tblScope = Number.isInteger(Number(tableNumber)) && Number(tableNumber) >= 1 ? `t${Number(tableNumber)}` : 'all';
  const cacheKey = `daily:expired:${resolvedDate}:${tblScope}`;

  if (!session) {
    const alreadyCleaned = await cacheGetJson(cacheKey);
    if (alreadyCleaned) {
      return { businessDate: resolvedDate, timezone };
    }
  }

  const dailyFilter = {
    status: 'ACTIVE',
    businessDate: { $lt: resolvedDate },
    ...(Number.isInteger(Number(tableNumber)) && Number(tableNumber) >= 1
      ? { tableNumber: Number(tableNumber) }
      : {}),
  };
  await TableDailyAccess.updateMany(dailyFilter, { $set: { status: 'EXPIRED' } }, opts);

  const assignFilter = {
    status: 'ACTIVE',
    ...(Number.isInteger(Number(tableNumber)) && Number(tableNumber) >= 1
      ? { tableNumber: Number(tableNumber) }
      : {}),
  };
  const assignQuery = TableAssignment.find(assignFilter);
  if (session) assignQuery.session(session);
  const activeAssigns = await assignQuery;

  for (const assign of activeAssigns) {
    const assignDate =
      assign.businessDate || getRestaurantBusinessDate(assign.scannedAt || assign.createdAt || now, timezone);
    if (assignDate < resolvedDate) {
      assign.status = 'EXPIRED';
      assign.releasedAt = now;
      assign.releasedReason = 'DAILY_RESET';
      await assign.save(opts);

      const tblQuery = Table.findOne({ tableNumber: assign.tableNumber });
      if (session) tblQuery.session(session);
      const tblDoc = await tblQuery;
      if (tblDoc && String(tblDoc.activeAssignmentId || '') === String(assign._id)) {
        tblDoc.activeAssignmentId = null;
        tblDoc.assignedWaiter = null;
        tblDoc.assignedWaiterId = '';
        tblDoc.assignedWaiterName = '';
        tblDoc.waiterScannedAt = null;
        tblDoc.engagedAt = null;
        tblDoc.lastReleasedAt = now;
        const openOrderCount = await Order.countDocuments({
          tableNumber: assign.tableNumber,
          sessionClosedAt: null,
          orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED, ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] },
        }).session(session);
        tblDoc.occupancyStatus =
          openOrderCount > 0 ? TABLE_OCCUPANCY.HAS_ACTIVE_ORDER : TABLE_OCCUPANCY.AVAILABLE;
        tblDoc.engagementStatus = openOrderCount > 0 ? TABLE_ENGAGEMENT_STATUS.ORDER_PENDING : TABLE_ENGAGEMENT_STATUS.AVAILABLE;
        await tblDoc.save(opts);
      }
    }
  }

  if (!session) {
    await cacheSetJson(cacheKey, true, 3600);
  }

  return { businessDate: resolvedDate, timezone };
}

export async function listAuthorizedTablesTodayMap(waiterUserId, { now = new Date() } = {}) {
  if (!waiterUserId || !mongoose.Types.ObjectId.isValid(String(waiterUserId))) {
    return new Set();
  }
  const { timezone, businessDate } = await getRestaurantBusinessContext(null, now);
  const authCacheKey = `waiter:authorized:${String(waiterUserId)}:${businessDate}`;
  const cachedNums = await cacheGetJson(authCacheKey);
  if (Array.isArray(cachedNums)) {
    return new Set(cachedNums.map(Number));
  }

  await expireStaleDailyTableState({ businessDate, timezone, now });
  const docs = await measureDbCall(() =>
    TableDailyAccess.find({
      waiter: new mongoose.Types.ObjectId(String(waiterUserId)),
      businessDate,
      status: 'ACTIVE',
    })
      .select('tableNumber')
      .lean()
  );
  const tableNums = docs.map((d) => Number(d.tableNumber));
  await cacheSetJson(authCacheKey, tableNums, 120);
  return new Set(tableNums);
}

export async function ensureWaiterTableDailyAccess({
  waiterUser,
  tableNumber,
  allowUnassignedClaim = false,
  now = new Date(),
} = {}) {
  const tblNum = Number(tableNumber);
  if (!Number.isInteger(tblNum) || tblNum < 1 || tblNum > 6) {
    throw Object.assign(new Error('Valid tableNumber (1 to 6) is required.'), { statusCode: 400 });
  }

  const { timezone, businessDate } = await getRestaurantBusinessContext(null, now);
  await expireStaleDailyTableState({ businessDate, timezone, tableNumber: tblNum, now });

  const isCallerAdmin = waiterUser?.role === 'ADMIN';
  const waiterObjIdQuery =
    !isCallerAdmin && waiterUser?.id && mongoose.Types.ObjectId.isValid(String(waiterUser.id))
      ? new mongoose.Types.ObjectId(String(waiterUser.id))
      : null;

  const [tableDoc, activeAssign, dailyAccess] = await measureDbCall(() =>
    Promise.all([
      Table.findOne({ tableNumber: tblNum }).lean(),
      isCallerAdmin
        ? Promise.resolve(null)
        : TableAssignment.findOne({ tableNumber: tblNum, status: 'ACTIVE' }).lean(),
      waiterObjIdQuery
        ? TableDailyAccess.findOne({
            waiter: waiterObjIdQuery,
            tableNumber: tblNum,
            businessDate,
            status: 'ACTIVE',
          })
            .select('_id tableNumber businessDate status qrTokenId firstScannedAt lastAccessedAt')
            .lean()
        : Promise.resolve(null),
    ])
  );

  if (!tableDoc) {
    throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
  }

  if (isCallerAdmin) {
    return { allowed: true, tableDoc, businessDate, timezone };
  }

  if (activeAssign && String(activeAssign.waiter) !== String(waiterUser.id)) {
    throw Object.assign(
      new Error(
        `Access denied: Table 0${tblNum} is currently assigned to another waiter (${activeAssign.waiterName || activeAssign.waiterId}).`
      ),
      { statusCode: 403 }
    );
  }

  if (tableDoc.assignedWaiter && String(tableDoc.assignedWaiter) !== String(waiterUser.id)) {
    throw Object.assign(
      new Error(
        `Access denied: Table 0${tblNum} is currently assigned to another waiter (${tableDoc.assignedWaiterName || tableDoc.assignedWaiterId}).`
      ),
      { statusCode: 403 }
    );
  }

  const assignDate = activeAssign
    ? activeAssign.businessDate || getRestaurantBusinessDate(activeAssign.scannedAt || activeAssign.createdAt, timezone)
    : '';
  const hasTodayAssignment = Boolean(
    activeAssign && String(activeAssign.waiter) === String(waiterUser.id) && assignDate === businessDate
  );

  if (!dailyAccess && !hasTodayAssignment) {
    if (!allowUnassignedClaim) {
      throw Object.assign(
        new Error(
          `Daily QR scan required for Table 0${tblNum}. Scan Table 0${tblNum}'s QR code once for ${businessDate} to access it.`
        ),
        { statusCode: 403 }
      );
    }

    try {
      return await withMongoTransaction(async (session) => {
        const opts = session ? { session } : {};
        const tbl = await Table.findOne({ tableNumber: tblNum }).session(session);
        if (!tbl) {
          throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
        }
        if (tbl.assignedWaiter && String(tbl.assignedWaiter) !== String(waiterUser.id)) {
          throw Object.assign(
            new Error(
              `Access denied: Table 0${tblNum} is currently assigned to another waiter (${tbl.assignedWaiterName || tbl.assignedWaiterId}).`
            ),
            { statusCode: 403 }
          );
        }

        let currentAssign = await TableAssignment.findOne({
          tableNumber: tblNum,
          status: 'ACTIVE',
        }).session(session);

        if (currentAssign && String(currentAssign.waiter) !== String(waiterUser.id)) {
          throw Object.assign(
            new Error(
              `Access denied: Table 0${tblNum} is currently assigned to another waiter (${currentAssign.waiterName || currentAssign.waiterId}).`
            ),
            { statusCode: 403 }
          );
        }

        const waiterObjId = new mongoose.Types.ObjectId(String(waiterUser.id));
        await TableDailyAccess.findOneAndUpdate(
          { waiter: waiterObjId, tableNumber: tblNum, businessDate },
          {
            $set: {
              table: tbl._id,
              waiterId: waiterUser.adminId,
              waiterName: waiterUser.name,
              timezone,
              lastAccessedAt: now,
              status: 'ACTIVE',
            },
            $setOnInsert: {
              qrTokenId: null,
              firstScannedAt: now,
            },
          },
          { upsert: true, new: true, ...opts }
        );

        if (!currentAssign) {
          const [createdAssign] = await TableAssignment.create(
            [
              {
                table: tbl._id,
                tableNumber: tblNum,
                waiter: waiterObjId,
                waiterId: waiterUser.adminId,
                waiterName: waiterUser.name,
                qrTokenId: null,
                assignmentType: 'MANUAL_SELECT',
                businessDate,
                timezone,
                status: 'ACTIVE',
                scannedAt: now,
                lastScannedAt: now,
                engagedAt: now,
              },
            ],
            opts
          );
          currentAssign = createdAssign;
        }

        tbl.activeAssignmentId = currentAssign._id;
        tbl.assignedWaiter = waiterObjId;
        tbl.assignedWaiterId = waiterUser.adminId;
        tbl.assignedWaiterName = waiterUser.name;
        tbl.waiterScannedAt = tbl.waiterScannedAt || now;
        tbl.engagedAt = tbl.engagedAt || now;
        if (tbl.occupancyStatus === TABLE_OCCUPANCY.AVAILABLE) {
          tbl.occupancyStatus = TABLE_OCCUPANCY.OCCUPIED;
        }
        await tbl.save(opts);

        await recordAuditLog(
          {
            actor: waiterUser,
            action: 'WAITER_TABLE_SELECTED',
            entityType: 'TABLE',
            entityId: String(tbl._id),
            summary: `Waiter "${waiterUser.adminId}" selected unassigned Table 0${tblNum}`,
            metadata: { tableNumber: tblNum, businessDate },
          },
          session
        );

        return { allowed: true, tableDoc: tbl.toObject(), businessDate, timezone, newlyClaimed: true };
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw Object.assign(
          new Error(`Access denied: Table 0${tblNum} was just claimed by another waiter.`),
          { statusCode: 403 }
        );
      }
      throw err;
    }
  }

  if (dailyAccess) {
    const prevMs = dailyAccess.lastAccessedAt ? new Date(dailyAccess.lastAccessedAt).getTime() : 0;
    if (now.getTime() - prevMs >= 30000) {
      TableDailyAccess.updateOne(
        { _id: dailyAccess._id },
        { $set: { lastAccessedAt: now } }
      ).catch(() => {});
    }
  }

  // Re-attach an idle session automatically if the waiter unlocked this table earlier today and closed a previous session
  if (!activeAssign && dailyAccess) {
    return withMongoTransaction(async (session) => {
      const opts = session ? { session } : {};
      const tbl = await Table.findOne({ tableNumber: tblNum }).session(session);
      if (!tbl) return { allowed: true, tableDoc, businessDate, timezone };
      if (tbl.assignedWaiter && String(tbl.assignedWaiter) !== String(waiterUser.id)) {
        throw Object.assign(
          new Error(`Access denied: Table 0${tblNum} is currently assigned to another waiter.`),
          { statusCode: 403 }
        );
      }

      let currentAssign = await TableAssignment.findOne({
        tableNumber: tblNum,
        status: 'ACTIVE',
      }).session(session);

      if (!currentAssign) {
        const [createdAssign] = await TableAssignment.create(
          [
            {
              table: tbl._id,
              tableNumber: tblNum,
              waiter: new mongoose.Types.ObjectId(String(waiterUser.id)),
              waiterId: waiterUser.adminId,
              waiterName: waiterUser.name,
              qrTokenId: dailyAccess.qrTokenId || null,
              assignmentType: 'QR_SCAN',
              businessDate,
              timezone,
              status: 'ACTIVE',
              scannedAt: dailyAccess.firstScannedAt || now,
              lastScannedAt: now,
              engagedAt: now,
            },
          ],
          opts
        );
        currentAssign = createdAssign;
      }

      tbl.activeAssignmentId = currentAssign._id;
      tbl.assignedWaiter = new mongoose.Types.ObjectId(String(waiterUser.id));
      tbl.assignedWaiterId = waiterUser.adminId;
      tbl.assignedWaiterName = waiterUser.name;
      tbl.waiterScannedAt = dailyAccess.firstScannedAt || now;
      tbl.engagedAt = tbl.engagedAt || now;
      if (tbl.currentStatus === TABLE_STATUS.AVAILABLE) {
        tbl.currentStatus = TABLE_STATUS.OCCUPIED;
      }
      await tbl.save(opts);

      return { allowed: true, tableDoc: tbl.toObject(), businessDate, timezone };
    });
  }

  return { allowed: true, tableDoc, businessDate, timezone };
}

export async function syncTableStateDoc(tableNumber, { actor = null, session = null } = {}) {
  const tblNum = Number(tableNumber);
  if (!Number.isInteger(tblNum) || tblNum < 1) return null;
  const opts = session ? { session } : {};

  const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
  if (!tableDoc) return null;

  const activeOrders = await Order.find({
    tableNumber: tblNum,
    sessionClosedAt: null,
    orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
    $or: [
      { orderStatus: { $nin: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] } },
      { paymentStatus: PAYMENT_STATUS.PENDING },
    ],
  })
    .select('orderStatus paymentStatus totalAmount')
    .session(session)
    .lean();

  const hasActiveOrders = activeOrders.length > 0;
  let releasedAssignment = false;

  if (hasActiveOrders) {
    tableDoc.occupancyStatus = TABLE_OCCUPANCY.HAS_ACTIVE_ORDER;
  } else {
    // Check if an active waiter assignment exists & orders are now fully billed/closed
    const hadAnyCompletedOrder = await Order.exists({
      tableNumber: tblNum,
      orderStatus: { $in: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] },
      paymentStatus: PAYMENT_STATUS.PAID,
    }).session(session);

    const existingOpenSession = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    })
      .select('_id')
      .session(session)
      .lean();

    const activeAssign = await TableAssignment.findOne({
      tableNumber: tblNum,
      status: 'ACTIVE',
    }).session(session);

    // Only auto-release legacy pre-session orders when NO TableSession / BillGroup lifecycle owns this table
    if (!existingOpenSession && activeAssign && hadAnyCompletedOrder) {
      // Only auto-release on bill closing if all table orders post-engagedAt are completed/paid
      const openSinceEngaged = await Order.countDocuments({
        tableNumber: tblNum,
        sessionClosedAt: null,
        createdAt: { $gte: activeAssign.engagedAt },
        orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
        $or: [
          { orderStatus: { $nin: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] } },
          { paymentStatus: PAYMENT_STATUS.PENDING },
        ],
      }).session(session);

      const totalOrdersSinceEngaged = await Order.countDocuments({
        tableNumber: tblNum,
        createdAt: { $gte: activeAssign.engagedAt },
        orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      }).session(session);

      if (totalOrdersSinceEngaged > 0 && openSinceEngaged === 0) {
        const now = new Date();
        await Order.updateMany(
          {
            tableNumber: tblNum,
            tableSessionId: activeAssign._id,
            sessionClosedAt: null,
            orderStatus: { $in: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] },
            paymentStatus: PAYMENT_STATUS.PAID,
          },
          {
            $set: {
              sessionClosedAt: now,
              closedByRole: actor?.role === 'WAITER' ? 'WAITER' : 'ADMIN',
              closedByWaiterId: actor?.adminId || '',
            },
          },
          opts
        );

        activeAssign.status = 'RELEASED';
        activeAssign.releasedAt = now;
        activeAssign.releasedReason = 'PAYMENT_VERIFIED';
        await activeAssign.save(opts);

        const openSess = await TableSession.findOne({
          tableNumber: tblNum,
          status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
        }).session(session);
        if (openSess) {
          await recalculateTableSessionTotals(openSess._id, { session, now });
          openSess.status = TABLE_SESSION_STATUS.CLOSED;
          openSess.closedAt = now;
          openSess.settledAt = now;
          openSess.closedByRole = actor?.role === 'WAITER' ? 'WAITER' : 'ADMIN';
          openSess.closedById = actor?.adminId || '';
          openSess.closedByName = actor?.name || '';
          await openSess.save(opts);
        }

        tableDoc.currentSessionId = null;
        tableDoc.currentStatus = TABLE_STATUS.AVAILABLE;
        tableDoc.activeAssignmentId = null;
        tableDoc.assignedWaiter = null;
        tableDoc.assignedWaiterId = '';
        tableDoc.assignedWaiterName = '';
        tableDoc.waiterScannedAt = null;
        tableDoc.engagedAt = null;
        tableDoc.lastReleasedAt = now;
        tableDoc.occupancyStatus = TABLE_OCCUPANCY.AVAILABLE;
        releasedAssignment = true;

        await recordAuditLog(
          {
            actor,
            action: 'TABLE_RELEASED',
            entityType: 'TABLE',
            entityId: String(tableDoc._id),
            summary: `Table 0${tblNum} auto-released after bill settlement (Waiter ${activeAssign.waiterId})`,
            metadata: {
              tableNumber: tblNum,
              assignmentId: String(activeAssign._id),
              waiterId: activeAssign.waiterId,
              reason: 'BILL_CLOSED',
            },
          },
          session
        );
      }
    }

    if (!releasedAssignment && tableDoc.occupancyStatus === TABLE_OCCUPANCY.HAS_ACTIVE_ORDER) {
      tableDoc.occupancyStatus = tableDoc.assignedWaiter
        ? TABLE_OCCUPANCY.OCCUPIED
        : TABLE_OCCUPANCY.AVAILABLE;
    }
  }

  let openSessionDoc = null;
  if (!releasedAssignment) {
    openSessionDoc = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).session(session);
    if (openSessionDoc) {
      openSessionDoc = await recalculateTableSessionTotals(openSessionDoc._id, { session });
    }
  }
  tableDoc.currentSessionId = openSessionDoc?._id || null;
  tableDoc.currentStatus = computeTableCurrentStatus(tableDoc, activeOrders, openSessionDoc);
  tableDoc.engagementStatus = computeTableEngagementStatus(tableDoc, activeOrders);
  await tableDoc.save(opts);
  return { tableDoc: tableDoc.toObject(), releasedAssignment };
}

export async function closeWaiterTableSession({
  tableNumber,
  actorUser,
  now = new Date(),
} = {}) {
  const tblNum = Number(tableNumber);
  if (!Number.isInteger(tblNum) || tblNum < 1 || tblNum > 6) {
    throw Object.assign(new Error('Valid tableNumber (1 to 6) is required.'), { statusCode: 400 });
  }

  const { timezone, businessDate } = await getRestaurantBusinessContext(null, now);

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const isAdmin = actorUser?.role === 'ADMIN';
    const isAssigned =
      tableDoc.assignedWaiter && String(tableDoc.assignedWaiter) === String(actorUser?.id);

    let hasDailyAccess = false;
    if (!isAdmin && !isAssigned && actorUser?.id) {
      hasDailyAccess = Boolean(
        await TableDailyAccess.exists({
          waiter: new mongoose.Types.ObjectId(String(actorUser.id)),
          tableNumber: tblNum,
          businessDate,
          status: 'ACTIVE',
        }).session(session)
      );
    }

    if (!isAdmin && !isAssigned && !(hasDailyAccess && !tableDoc.assignedWaiter)) {
      throw Object.assign(
        new Error(`Forbidden: Table 0${tblNum} is not assigned to your active waiter session.`),
        { statusCode: 403 }
      );
    }

    const activeAssign = await TableAssignment.findOne({
      tableNumber: tblNum,
      status: 'ACTIVE',
    }).session(session);

    const sessionConditions = [
      { orderStatus: { $nin: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] } },
      { paymentStatus: PAYMENT_STATUS.PENDING },
    ];
    if (activeAssign?._id) {
      sessionConditions.push({ tableSessionId: activeAssign._id });
    }

    const openOrders = await Order.find({
      tableNumber: tblNum,
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      $or: sessionConditions,
    }).session(session);

    const closedOrders = [];
    let paidCount = 0;
    let unpaidCount = 0;

    if (!isAdmin) {
      const hasUnpaidOrder = openOrders.some(
        (orderDoc) => orderDoc.paymentStatus !== PAYMENT_STATUS.PAID
      );
      if (hasUnpaidOrder) {
        throw Object.assign(
          new Error('Payment must be verified by Admin before closing this table session.'),
          { statusCode: 409 }
        );
      }
    }

    for (const orderDoc of openOrders) {
      orderDoc.sessionClosedAt = now;
      orderDoc.closedByRole = isAdmin ? 'ADMIN' : 'WAITER';
      orderDoc.closedByWaiterId = actorUser?.adminId || '';

      if (Array.isArray(orderDoc.items)) {
        for (const it of orderDoc.items) {
          if (it.itemStatus !== 'CANCELLED' && it.itemStatus !== 'SERVED') {
            it.itemStatus = 'SERVED';
            it.servedQuantity = Number(it.quantity || 1);
            it.servedAt = it.servedAt || now;
          }
        }
        orderDoc.markModified('items');
      }

      if (
        orderDoc.orderStatus !== ORDER_STATUS.SERVED &&
        orderDoc.orderStatus !== ORDER_STATUS.COMPLETED
      ) {
        orderDoc.orderStatus = ORDER_STATUS.SERVED;
        orderDoc.servedAt = orderDoc.servedAt || now;
        orderDoc.completedAt = orderDoc.completedAt || now;
        if (!orderDoc.servedByWaiterId && actorUser?.adminId) {
          orderDoc.servedByWaiterId = actorUser.adminId;
        }
      }

      // Strictly preserve verified Paid status vs Unpaid Pending Payment status
      if (orderDoc.paymentStatus === PAYMENT_STATUS.PAID) {
        paidCount += 1;
      } else {
        unpaidCount += 1;
      }

      await orderDoc.save(opts);
      closedOrders.push(orderDoc.toObject());
    }

    if (activeAssign) {
      activeAssign.status = 'RELEASED';
      activeAssign.releasedAt = now;
      activeAssign.releasedReason = 'SESSION_CLOSED';
      await activeAssign.save(opts);
    }

    const openSess = await TableSession.findOne({
      tableNumber: tblNum,
      status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
    }).session(session);
    if (openSess) {
      await recalculateTableSessionTotals(openSess._id, { session, now });
      openSess.status = TABLE_SESSION_STATUS.CLOSED;
      openSess.closedAt = now;
      openSess.settledAt = openSess.paymentStatus === 'PAID' ? now : openSess.settledAt;
      openSess.closedByRole = isAdmin ? 'ADMIN' : 'WAITER';
      openSess.closedById = actorUser?.adminId || '';
      openSess.closedByName = actorUser?.name || '';
      await openSess.save(opts);
    }

    tableDoc.currentSessionId = null;
    tableDoc.currentStatus = TABLE_STATUS.AVAILABLE;
    tableDoc.activeAssignmentId = null;
    tableDoc.assignedWaiter = null;
    tableDoc.assignedWaiterId = '';
    tableDoc.assignedWaiterName = '';
    tableDoc.waiterScannedAt = null;
    tableDoc.engagedAt = null;
    tableDoc.lastReleasedAt = now;
    tableDoc.occupancyStatus = TABLE_OCCUPANCY.AVAILABLE;
    tableDoc.engagementStatus = TABLE_ENGAGEMENT_STATUS.AVAILABLE;
    await tableDoc.save(opts);

    await recordAuditLog(
      {
        actor: actorUser,
        action: 'TABLE_SESSION_CLOSED',
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `Closed Table 0${tblNum} session (${closedOrders.length} order(s): ${paidCount} paid, ${unpaidCount} pending payment)`,
        metadata: {
          tableNumber: tblNum,
          businessDate,
          timezone,
          closedOrderCount: closedOrders.length,
          paidCount,
          unpaidCount,
          assignmentId: activeAssign ? String(activeAssign._id) : null,
        },
      },
      session
    );

    return {
      tableNumber: tblNum,
      closedAt: now,
      closedOrders,
      paidCount,
      unpaidCount,
      table: tableDoc.toObject(),
    };
  });
}

export async function scanWaiterQrAndAssignTable({
  rawQrInput,
  waiterUser,
  overrideAssignment = false,
  now = new Date(),
}) {
  const rawStr = String(rawQrInput || '').trim();
  const isCustomerUrl =
    (/(^https?:\/\/|^\/)/i.test(rawStr) && /[?&]ct=/.test(rawStr) && !/[?&](t|token)=/.test(rawStr));
  if (isCustomerUrl) {
    throw Object.assign(
      new Error('This is a Customer Dining QR code. Scan the official staff Waiter QR code instead.'),
      { statusCode: 400 }
    );
  }

  const token = extractTokenFromScannedInput(rawStr, { allowCustomerParam: false });
  if (!token || token.length < 16) {
    throw Object.assign(new Error('Invalid QR code format. Scan an official table QR code.'), {
      statusCode: 400,
    });
  }

  const tokenHash = hashQrToken(token);

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const qrDoc = await TableQrToken.findOne({ tokenHash }).session(session);
    if (!qrDoc) {
      throw Object.assign(new Error('Invalid or unrecognized table QR code.'), {
        statusCode: 404,
      });
    }
    if (qrDoc.status === 'REVOKED') {
      throw Object.assign(
        new Error(
          `This QR code for Table 0${qrDoc.tableNumber} has been revoked. Ask Admin to generate a new table QR.`
        ),
        { statusCode: 403 }
      );
    }
    if (qrDoc.status === 'DISABLED' || qrDoc.isActive === false) {
      throw Object.assign(
        new Error(
          `Waiter QR code for Table 0${qrDoc.tableNumber} is currently disabled by Admin.`
        ),
        { statusCode: 403 }
      );
    }

    const { timezone, businessDate } = await getRestaurantBusinessContext(session, now);
    await expireStaleDailyTableState({
      businessDate,
      timezone,
      tableNumber: qrDoc.tableNumber,
      session,
      now,
    });

    const tableDoc = await Table.findOne({ tableNumber: qrDoc.tableNumber }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error('Associated table record not found.'), { statusCode: 404 });
    }

    const isCallerAdmin = waiterUser.role === 'ADMIN';
    const waiterObjectId = new mongoose.Types.ObjectId(waiterUser.id);

    const existingAssign = await TableAssignment.findOne({
      tableNumber: qrDoc.tableNumber,
      status: 'ACTIVE',
    }).session(session);

    let assignmentDoc = existingAssign;
    let reentry = false;

    if (existingAssign) {
      const assignedSameWaiter = String(existingAssign.waiter) === String(waiterUser.id);
      if (assignedSameWaiter) {
        reentry = true;
        existingAssign.lastScannedAt = now;
        existingAssign.businessDate = businessDate;
        existingAssign.timezone = timezone;
        await existingAssign.save(opts);
        tableDoc.waiterScannedAt = now;
      } else if (isCallerAdmin && overrideAssignment) {
        existingAssign.status = 'OVERRIDDEN';
        existingAssign.releasedAt = now;
        existingAssign.releasedReason = 'ADMIN_OVERRIDE';
        await existingAssign.save(opts);

        const [createdAssign] = await TableAssignment.create(
          [
            {
              table: tableDoc._id,
              tableNumber: tableDoc.tableNumber,
              waiter: waiterObjectId,
              waiterId: waiterUser.adminId,
              waiterName: waiterUser.name,
              qrTokenId: qrDoc._id,
              assignmentType: 'ADMIN_REASSIGN',
              businessDate,
              timezone,
              status: 'ACTIVE',
              scannedAt: now,
              lastScannedAt: now,
              engagedAt: now,
              assignedByAdminId: waiterUser.adminId,
            },
          ],
          opts
        );
        assignmentDoc = createdAssign;
      } else {
        await recordAuditLog(
          {
            actor: waiterUser,
            action: 'TABLE_ASSIGNMENT_CONFLICT',
            entityType: 'TABLE',
            entityId: String(tableDoc._id),
            summary: `Waiter "${waiterUser.adminId}" denied scan for Table 0${tableDoc.tableNumber} (already assigned to ${existingAssign.waiterId})`,
            metadata: {
              tableNumber: tableDoc.tableNumber,
              currentWaiterId: existingAssign.waiterId,
            },
          },
          session
        );
        throw Object.assign(
          new Error(
            `Table 0${tableDoc.tableNumber} is currently assigned to ${existingAssign.waiterName} (${existingAssign.waiterId}). Wait until they close the table session or ask Admin to reassign.`
          ),
          { statusCode: 409 }
        );
      }
    } else {
      const [createdAssign] = await TableAssignment.create(
        [
          {
            table: tableDoc._id,
            tableNumber: tableDoc.tableNumber,
            waiter: waiterObjectId,
            waiterId: waiterUser.adminId,
            waiterName: waiterUser.name,
            qrTokenId: qrDoc._id,
            assignmentType: 'QR_SCAN',
            businessDate,
            timezone,
            status: 'ACTIVE',
            scannedAt: now,
            lastScannedAt: now,
            engagedAt: now,
          },
        ],
        opts
      );
      assignmentDoc = createdAssign;
    }

    await TableDailyAccess.findOneAndUpdate(
      {
        waiter: waiterObjectId,
        tableNumber: tableDoc.tableNumber,
        businessDate,
      },
      {
        $setOnInsert: {
          table: tableDoc._id,
          tableNumber: tableDoc.tableNumber,
          waiter: waiterObjectId,
          firstScannedAt: now,
        },
        $set: {
          waiterId: waiterUser.adminId,
          waiterName: waiterUser.name,
          timezone,
          qrTokenId: qrDoc._id,
          lastAccessedAt: now,
          status: 'ACTIVE',
        },
      },
      { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true }
    );

    qrDoc.lastScannedAt = now;
    qrDoc.lastScannedByWaiter = waiterObjectId;
    await qrDoc.save(opts);

    tableDoc.activeAssignmentId = assignmentDoc._id;
    tableDoc.assignedWaiter = waiterObjectId;
    tableDoc.assignedWaiterId = waiterUser.adminId;
    tableDoc.assignedWaiterName = waiterUser.name;
    tableDoc.waiterScannedAt = assignmentDoc.scannedAt;
    tableDoc.engagedAt = assignmentDoc.engagedAt;

    const activeOrders = await Order.find({
      tableNumber: tableDoc.tableNumber,
      sessionClosedAt: null,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      $or: [
        { orderStatus: { $nin: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] } },
        { paymentStatus: PAYMENT_STATUS.PENDING },
      ],
    })
      .select('orderStatus paymentStatus')
      .session(session)
      .lean();

    if (activeOrders.length > 0) {
      tableDoc.occupancyStatus = TABLE_OCCUPANCY.HAS_ACTIVE_ORDER;
    } else if (tableDoc.occupancyStatus === TABLE_OCCUPANCY.AVAILABLE) {
      tableDoc.occupancyStatus = TABLE_OCCUPANCY.OCCUPIED;
    }

    tableDoc.currentStatus = computeTableCurrentStatus(tableDoc, activeOrders);
    tableDoc.engagementStatus = computeTableEngagementStatus(tableDoc, activeOrders);
    await tableDoc.save(opts);

    await recordAuditLog(
      {
        actor: waiterUser,
        action: reentry ? 'WAITER_QR_SCANNED' : 'TABLE_ASSIGNED',
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: reentry
          ? `Waiter "${waiterUser.adminId}" verified Table 0${tableDoc.tableNumber} for ${businessDate}`
          : `Waiter "${waiterUser.adminId}" scanned QR and unlocked Table 0${tableDoc.tableNumber} for ${businessDate}`,
        metadata: {
          tableNumber: tableDoc.tableNumber,
          businessDate,
          assignmentId: String(assignmentDoc._id),
          qrVersion: qrDoc.version,
        },
      },
      session
    );

    return {
      reentry,
      businessDate,
      timezone,
      tableNumber: tableDoc.tableNumber,
      assignment: assignmentDoc.toObject(),
      table: tableDoc.toObject(),
    };
  });
}

export async function adminReassignOrReleaseTable({
  tableNumber,
  targetWaiterId,
  action = 'ASSIGN',
  adminUser,
  notes = '',
}) {
  const tblNum = Number(tableNumber);

  return withMongoTransaction(async (session) => {
    const opts = session ? { session } : {};
    const tableDoc = await Table.findOne({ tableNumber: tblNum }).session(session);
    if (!tableDoc) {
      throw Object.assign(new Error(`Table 0${tblNum} not found.`), { statusCode: 404 });
    }

    const now = new Date();
    const existingAssign = await TableAssignment.findOne({
      tableNumber: tblNum,
      status: 'ACTIVE',
    }).session(session);

    if (action === 'RELEASE' || !targetWaiterId) {
      if (existingAssign) {
        existingAssign.status = 'RELEASED';
        existingAssign.releasedAt = now;
        existingAssign.releasedReason = 'ADMIN_RELEASE';
        if (notes) existingAssign.notes = String(notes).trim().slice(0, 200);
        await existingAssign.save(opts);
      }

      tableDoc.activeAssignmentId = null;
      tableDoc.assignedWaiter = null;
      tableDoc.assignedWaiterId = '';
      tableDoc.assignedWaiterName = '';
      tableDoc.waiterScannedAt = null;
      tableDoc.engagedAt = null;
      tableDoc.lastReleasedAt = now;

      const activeOrders = await Order.find({
        tableNumber: tblNum,
        orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
        $or: [
          { orderStatus: { $nin: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] } },
          { paymentStatus: PAYMENT_STATUS.PENDING },
        ],
      })
        .select('orderStatus paymentStatus')
        .session(session)
        .lean();

      tableDoc.occupancyStatus =
        activeOrders.length > 0 ? TABLE_OCCUPANCY.HAS_ACTIVE_ORDER : TABLE_OCCUPANCY.AVAILABLE;
      tableDoc.engagementStatus = computeTableEngagementStatus(tableDoc, activeOrders);
      await tableDoc.save(opts);

      await recordAuditLog(
        {
          actor: adminUser,
          action: 'TABLE_RELEASED',
          entityType: 'TABLE',
          entityId: String(tableDoc._id),
          summary: `Admin "${adminUser.adminId}" released waiter assignment on Table 0${tblNum}`,
          metadata: { tableNumber: tblNum, reason: 'ADMIN_RELEASE' },
        },
        session
      );

      return { table: tableDoc.toObject(), released: true, previousWaiterId: existingAssign?.waiter || null };
    }

    if (!mongoose.Types.ObjectId.isValid(String(targetWaiterId))) {
      throw Object.assign(new Error('Valid waiter user ID is required.'), { statusCode: 400 });
    }

    const targetWaiter = await User.findOne({
      _id: targetWaiterId,
      role: 'WAITER',
    })
      .select('_id adminId name isActive')
      .session(session)
      .lean();

    if (!targetWaiter) {
      throw Object.assign(new Error('Target waiter account not found.'), { statusCode: 404 });
    }
    if (targetWaiter.isActive === false) {
      throw Object.assign(new Error(`Waiter account "${targetWaiter.adminId}" is deactivated.`), {
        statusCode: 409,
      });
    }

    if (existingAssign) {
      existingAssign.status = 'OVERRIDDEN';
      existingAssign.releasedAt = now;
      existingAssign.releasedReason = 'ADMIN_OVERRIDE';
      await existingAssign.save(opts);
    }

    const [createdAssign] = await TableAssignment.create(
      [
        {
          table: tableDoc._id,
          tableNumber: tblNum,
          waiter: targetWaiter._id,
          waiterId: targetWaiter.adminId,
          waiterName: targetWaiter.name,
          assignmentType: 'ADMIN_REASSIGN',
          status: 'ACTIVE',
          scannedAt: now,
          lastScannedAt: now,
          engagedAt: now,
          assignedByAdminId: adminUser.adminId,
          notes: String(notes || '').trim().slice(0, 200),
        },
      ],
      opts
    );

    const activeOrders = await Order.find({
      tableNumber: tblNum,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
      $or: [
        { orderStatus: { $nin: [ORDER_STATUS.SERVED, ORDER_STATUS.COMPLETED] } },
        { paymentStatus: PAYMENT_STATUS.PENDING },
      ],
    })
      .select('orderStatus paymentStatus')
      .session(session)
      .lean();

    tableDoc.activeAssignmentId = createdAssign._id;
    tableDoc.assignedWaiter = targetWaiter._id;
    tableDoc.assignedWaiterId = targetWaiter.adminId;
    tableDoc.assignedWaiterName = targetWaiter.name;
    tableDoc.waiterScannedAt = now;
    tableDoc.engagedAt = now;
    tableDoc.occupancyStatus =
      activeOrders.length > 0 ? TABLE_OCCUPANCY.HAS_ACTIVE_ORDER : TABLE_OCCUPANCY.OCCUPIED;
    tableDoc.engagementStatus = computeTableEngagementStatus(tableDoc, activeOrders);
    await tableDoc.save(opts);

    await recordAuditLog(
      {
        actor: adminUser,
        action: 'TABLE_REASSIGNED',
        entityType: 'TABLE',
        entityId: String(tableDoc._id),
        summary: `Admin "${adminUser.adminId}" assigned Table 0${tblNum} to Waiter "${targetWaiter.adminId}"`,
        metadata: {
          tableNumber: tblNum,
          waiterId: targetWaiter.adminId,
          previousWaiterId: existingAssign?.waiterId || '',
        },
      },
      session
    );

    return {
      table: tableDoc.toObject(),
      assignment: createdAssign.toObject(),
      previousWaiterId: existingAssign?.waiter || null,
    };
  });
}

export async function buildMonitoringPayload({
  includeWaiters = false,
  waiterUserId = null,
  includeQrTokens = includeWaiters,
} = {}) {
  const tableFilter = waiterUserId
    ? { assignedWaiter: new mongoose.Types.ObjectId(waiterUserId) }
    : {};

  const activeOrderFilter = {
    tableNumber: { $ne: null },
    sessionClosedAt: null,
    orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
    $or: [
      { orderStatus: { $ne: ORDER_STATUS.SERVED } },
      { paymentStatus: PAYMENT_STATUS.PENDING },
    ],
  };

  const [tables, orders, openSessions, releasedPendingSessions, waiterQrDocs, customerQrDocs, auditLogs, waiters] = await measureDbCall(() =>
    Promise.all([
      Table.find(tableFilter).sort({ tableNumber: 1 }).lean(),
      Order.find(activeOrderFilter)
        .select(
          '_id orderCode orderType orderStatus paymentStatus paymentMethod tableNumber tableSessionId tableSession tableSessionCode billGroup billGroupId billGroupName seatIds items subtotal subtotalAmount discountAmount totalAmount assignedWaiter assignedWaiterId assignedWaiterName customer customerName customerMobile submittedByRole submittedAt adminReceivedAt acceptedAt kitchenSentAt chefReceivedAt preparingAt readyAt servedAt sessionClosedAt createdAt updatedAt'
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(80)
        .lean(),
      TableSession.find({
        status: { $in: [TABLE_SESSION_STATUS.ACTIVE, TABLE_SESSION_STATUS.PAYMENT_PENDING] },
      }).lean(),
      includeWaiters
        ? TableSession.find({
            status: TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT,
          })
            .sort({ releasedAt: -1, createdAt: -1 })
            .limit(40)
            .lean()
        : TableSession.find({
            status: TABLE_SESSION_STATUS.RELEASED_WITH_PENDING_PAYMENT,
          })
            .select('_id sessionCode tableNumber pendingAmount releasedAt')
            .lean(),
      includeQrTokens
        ? TableQrToken.find().sort({ tableNumber: 1, version: -1 }).lean()
        : Promise.resolve([]),
      includeQrTokens
        ? CustomerQrToken.find().sort({ tableNumber: 1, version: -1 }).lean()
        : Promise.resolve([]),
      includeWaiters
        ? AuditLog.find({
          action: {
            $in: [
              'WAITER_QR_SCANNED',
              'WAITER_QR_GENERATED',
              'WAITER_QR_ENABLED',
              'WAITER_QR_DISABLED',
              'WAITER_QR_REVOKED',
              'CUSTOMER_QR_GENERATED',
              'CUSTOMER_QR_ENABLED',
              'CUSTOMER_QR_DISABLED',
              'CUSTOMER_QR_REVOKED',
              'TABLE_ASSIGNED',
              'TABLE_REASSIGNED',
              'TABLE_RELEASED',
              'TABLE_RELEASED_PENDING_PAYMENT',
              'TABLE_RELEASE_PASSWORD_FAILED',
              'TABLE_SESSION_CLOSED',
              'RELEASED_SESSION_SETTLED',
              'BILL_GROUP_CREATED',
              'BILL_GROUP_PAID',
              'SEAT_MOVED_BILL_GROUP',
              'TABLE_SEAT_COUNT_UPDATED',
              'TABLE_ASSIGNMENT_CONFLICT',
              'ORDER_SERVED',
              'ORDER_CANCELLED',
            ],
          },
        })
          .sort({ createdAt: -1 })
          .limit(30)
          .lean()
      : Promise.resolve([]),
      includeWaiters
        ? User.find({ role: 'WAITER' })
            .select('_id adminId name isActive createdAt updatedAt')
            .sort({ adminId: 1 })
            .lean()
        : Promise.resolve([]),
    ])
  );

  const openSessionByTable = new Map();
  const openSessIds = [];
  for (const s of openSessions) {
    openSessionByTable.set(Number(s.tableNumber), s);
    openSessIds.push(s._id);
  }

  const allSessionIdsForGroups = [
    ...openSessIds,
    ...(includeWaiters ? releasedPendingSessions.map((s) => s._id) : []),
  ];

  const [allSessionBillGroups, openSessionAllOrders] = await measureDbCall(() =>
    Promise.all([
      allSessionIdsForGroups.length
        ? BillGroup.find({ sessionId: { $in: allSessionIdsForGroups } })
            .sort({ createdAt: 1, _id: 1 })
            .lean()
        : Promise.resolve([]),
      openSessIds.length
        ? Order.find({
            tableSession: { $in: openSessIds },
            sessionClosedAt: null,
            orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED] },
          })
            .select(
              '_id orderCode orderType orderStatus paymentStatus paymentMethod tableNumber tableSessionId tableSession tableSessionCode billGroup billGroupId billGroupName seatIds items subtotal subtotalAmount totalSavingsAmount couponDiscountAmount taxAmount discountAmount totalAmount assignedWaiter assignedWaiterId assignedWaiterName customer customerName customerMobile submittedByRole submittedAt adminReceivedAt acceptedAt kitchenSentAt chefReceivedAt preparingAt readyAt servedAt paidAt sessionClosedAt createdAt updatedAt'
            )
            .sort({ createdAt: 1, _id: 1 })
            .lean()
        : Promise.resolve([]),
    ])
  );

  const billGroupsBySessionId = new Map();
  for (const bg of allSessionBillGroups) {
    const sid = String(bg.sessionId);
    if (!billGroupsBySessionId.has(sid)) billGroupsBySessionId.set(sid, []);
    billGroupsBySessionId.get(sid).push(bg);
  }

  let releasedSessionOrdersBySessId = new Map();
  if (includeWaiters && releasedPendingSessions.length > 0) {
    const rSessIds = releasedPendingSessions.map((s) => s._id);
    const rOrderIds = releasedPendingSessions.flatMap((s) => s.orderIds || []);
    const relOrders = await Order.find({
      $or: [
        { tableSession: { $in: rSessIds } },
        ...(rOrderIds.length ? [{ _id: { $in: rOrderIds } }] : []),
      ],
    })
      .select(
        '_id orderCode orderType orderStatus paymentStatus paymentMethod tableNumber tableSessionId tableSession tableSessionCode items subtotalAmount totalAmount assignedWaiterId assignedWaiterName customerName customerMobile cancelledReason cancelledAt createdAt'
      )
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    for (const s of releasedPendingSessions) {
      const idSet = new Set((s.orderIds || []).map((id) => String(id)));
      releasedSessionOrdersBySessId.set(
        String(s._id),
        relOrders
          .filter((o) => String(o.tableSession || '') === String(s._id) || idSet.has(String(o._id)))
          .map((o) => ({
            ...o,
            _id: String(o._id),
            tableSession: o.tableSession ? String(o.tableSession) : String(s._id),
          }))
      );
    }
  }

  const qrByTable = new Map();
  for (const doc of waiterQrDocs) {
    if (!qrByTable.has(doc.tableNumber)) qrByTable.set(doc.tableNumber, doc);
  }
  const customerQrByTable = new Map();
  for (const doc of customerQrDocs) {
    if (!customerQrByTable.has(doc.tableNumber)) customerQrByTable.set(doc.tableNumber, doc);
  }

  const monitoredTables = tables.map((tbl) => {
    const tblOrders = orders.filter((o) => Number(o.tableNumber) === Number(tbl.tableNumber));
    const activeOrders = tblOrders.filter(
      (o) =>
        !o.sessionClosedAt &&
        o.orderStatus !== ORDER_STATUS.CANCELLED &&
        o.orderStatus !== ORDER_STATUS.REJECTED &&
        (o.orderStatus !== ORDER_STATUS.SERVED || o.paymentStatus === PAYMENT_STATUS.PENDING)
    );

    const productAggregation = new Map();
    const kitchenBreakdown = { pending: 0, accepted: 0, preparing: 0, ready: 0, served: 0 };

    for (const ord of activeOrders) {
      if (ord.orderStatus === ORDER_STATUS.NEW || ord.orderStatus === ORDER_STATUS.PENDING) {
        kitchenBreakdown.pending += 1;
      } else if (ord.orderStatus === ORDER_STATUS.ACCEPTED) {
        kitchenBreakdown.accepted += 1;
      } else if (ord.orderStatus === ORDER_STATUS.PREPARING) {
        kitchenBreakdown.preparing += 1;
      } else if (ord.orderStatus === ORDER_STATUS.READY) {
        kitchenBreakdown.ready += 1;
      } else if (
        ord.orderStatus === ORDER_STATUS.SERVED ||
        ord.orderStatus === ORDER_STATUS.COMPLETED
      ) {
        kitchenBreakdown.served += 1;
      }

      for (const item of ord.items || []) {
        const key = String(item.productId || item.productName);
        const existing = productAggregation.get(key) || {
          productId: item.productId || '',
          productName: item.productName,
          quantity: 0,
          statuses: [],
        };
        existing.quantity += Number(item.quantity || 0);
        if (!existing.statuses.includes(ord.orderStatus)) {
          existing.statuses.push(ord.orderStatus);
        }
        productAggregation.set(key, existing);
      }
    }

    const totalActiveAmount = activeOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const pendingPaymentAmount = activeOrders
      .filter((o) => o.paymentStatus === PAYMENT_STATUS.PENDING)
      .reduce((s, o) => s + Number(o.totalAmount || 0), 0);

    const openSessionDoc = openSessionByTable.get(Number(tbl.tableNumber)) || null;
    const currentStatus = computeTableCurrentStatus(tbl, activeOrders, openSessionDoc);
    const tblReleasedPending = releasedPendingSessions.filter(
      (s) => Number(s.tableNumber) === Number(tbl.tableNumber)
    );
    const engagementStatus = computeTableEngagementStatus(tbl, activeOrders);
    const qrInfo = qrByTable.get(tbl.tableNumber) || null;
    const customerQrInfo = customerQrByTable.get(tbl.tableNumber) || null;
    const waiterQrSummary = resolveStatusFromLatestDoc(qrInfo);
    const customerQrSummary = customerQrInfo
      ? resolveStatusFromLatestDoc(customerQrInfo)
      : {
          status: tbl.customerQrStatus || 'NOT_GENERATED',
          isActive: tbl.customerQrStatus === 'ACTIVE' && tbl.customerQrEnabled !== false,
        };
    const engagedAtMs = tbl.engagedAt ? Date.parse(tbl.engagedAt) : null;
    const engagementDurationMinutes =
      engagedAtMs && Number.isFinite(engagedAtMs)
        ? Math.max(0, Math.floor((Date.now() - engagedAtMs) / 60000))
        : 0;

    let billStatus = 'NO_BILL';
    if (activeOrders.length > 0) {
      billStatus = pendingPaymentAmount > 0 ? 'PENDING' : 'SETTLED';
    } else if (tblOrders.length > 0 && tblOrders[0]?.paymentStatus === PAYMENT_STATUS.PAID) {
      billStatus = 'SETTLED';
    }

    const formattedActiveOrders = activeOrders.map((o) => ({
      ...o,
      _id: String(o._id),
      customer: o.customer ? String(o.customer) : null,
      tableSession: o.tableSession ? String(o.tableSession) : null,
      billGroup: o.billGroup ? String(o.billGroup) : null,
      billGroupId: o.billGroupId || '',
      billGroupName: o.billGroupName || '',
      seatIds: Array.isArray(o.seatIds) ? o.seatIds : [],
    }));

    const rawSessionGroups = openSessionDoc
      ? billGroupsBySessionId.get(String(openSessionDoc._id)) || []
      : [];
    const sessionAllOrdersFormatted = openSessionDoc
      ? openSessionAllOrders
          .filter((o) => String(o.tableSession || '') === String(openSessionDoc._id))
          .map((o) => ({
            ...o,
            _id: String(o._id),
            customer: o.customer ? String(o.customer) : null,
            tableSession: String(openSessionDoc._id),
            billGroup: o.billGroup ? String(o.billGroup) : null,
            billGroupId: o.billGroupId || '',
            billGroupName: o.billGroupName || '',
            seatIds: Array.isArray(o.seatIds) ? o.seatIds : [],
          }))
      : formattedActiveOrders;

    const formattedBillGroups = rawSessionGroups.map((bg) => {
      const idSet = new Set((bg.orderIds || []).map((id) => String(id)));
      const bgOrders = sessionAllOrdersFormatted.filter(
        (o) => String(o.billGroup || '') === String(bg._id) || idSet.has(String(o._id))
      );
      return formatBillGroupSummary(bg, bgOrders);
    });

    const seatCount = Math.max(1, Math.min(12, Number(tbl.capacity || openSessionDoc?.seatCount || 4)));
    const seats = buildSeatsMap(seatCount, rawSessionGroups);
    const openUnpaidBillGroups = formattedBillGroups.filter(
      (g) => g.paymentStatus !== 'PAID' && (Number(g.pendingAmount || 0) > 0 || (g.orderIds || []).length > 0)
    );
    const canCloseNormally =
      formattedBillGroups.length > 0
        ? openUnpaidBillGroups.length === 0 && pendingPaymentAmount <= 0
        : pendingPaymentAmount <= 0;

    return {
      _id: String(tbl._id),
      tableNumber: Number(tbl.tableNumber),
      capacity: seatCount,
      seatCount,
      seats,
      billGroups: formattedBillGroups,
      canCloseNormally,
      currentStatus,
      currentSessionId: openSessionDoc ? String(openSessionDoc._id) : null,
      currentSession: openSessionDoc
        ? formatTableSessionSummary(openSessionDoc, sessionAllOrdersFormatted, formattedBillGroups)
        : null,
      releasedPendingCount: tblReleasedPending.length,
      releasedPendingAmount: tblReleasedPending.reduce((s, r) => s + Number(r.pendingAmount || 0), 0),
      occupancyStatus:
        activeOrders.length > 0
          ? TABLE_OCCUPANCY.HAS_ACTIVE_ORDER
          : tbl.assignedWaiter
          ? tbl.occupancyStatus === TABLE_OCCUPANCY.AVAILABLE
            ? TABLE_OCCUPANCY.OCCUPIED
            : tbl.occupancyStatus
          : tbl.occupancyStatus,
      engagementStatus,
      assignedWaiter: tbl.assignedWaiter
        ? {
            _id: String(tbl.assignedWaiter),
            waiterId: tbl.assignedWaiterId || '',
            name: tbl.assignedWaiterName || '',
          }
        : null,
      waiterScannedAt: tbl.waiterScannedAt || null,
      engagedAt: tbl.engagedAt || null,
      lastReleasedAt: tbl.lastReleasedAt || null,
      engagementDurationMinutes,
      orderCount: activeOrders.length,
      activeOrders: formattedActiveOrders,
      activeProducts: Array.from(productAggregation.values()),
      kitchenBreakdown,
      billStatus,
      totalActiveAmount,
      pendingPaymentAmount,
      hasActiveWaiterQr: waiterQrSummary.isActive,
      waiterQrStatus: waiterQrSummary.status,
      customerQrStatus: customerQrSummary.status,
      customerQrEnabled: customerQrSummary.isActive,
      qrVersion: qrInfo?.version || null,
      publicRefCode: qrInfo?.publicRefCode || tbl.publicRefCode || '',
    };
  });

  return {
    tables: monitoredTables,
    releasedPendingSessions: includeWaiters
      ? releasedPendingSessions.map((s) => {
          const sOrders = releasedSessionOrdersBySessId.get(String(s._id)) || [];
          const sGroups = (billGroupsBySessionId.get(String(s._id)) || []).map((bg) => {
            const idSet = new Set((bg.orderIds || []).map((id) => String(id)));
            const bgOrds = sOrders.filter(
              (o) => String(o.billGroup || '') === String(bg._id) || idSet.has(String(o._id))
            );
            return formatBillGroupSummary(bg, bgOrds);
          });
          return formatTableSessionSummary(s, sOrders, sGroups);
        })
      : [],
    waiters: waiters.map((w) => ({
      id: String(w._id),
      _id: String(w._id),
      waiterId: w.adminId,
      adminId: w.adminId,
      name: w.name,
      isActive: w.isActive !== false,
    })),
    recentEvents: auditLogs,
    generatedAt: new Date().toISOString(),
  };
}
