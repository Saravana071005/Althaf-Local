import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { closeDatabase, ensureDatabaseReady } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { AvailabilityHistory } from '../src/models/AvailabilityHistory.js';
import { BillGroup } from '../src/models/BillGroup.js';
import { Category } from '../src/models/Category.js';
import { Coupon } from '../src/models/Coupon.js';
import { Customer } from '../src/models/Customer.js';
import { CustomerQrToken } from '../src/models/CustomerQrToken.js';
import { Notification } from '../src/models/Notification.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { Setting } from '../src/models/Setting.js';
import { Table } from '../src/models/Table.js';
import { TableAssignment } from '../src/models/TableAssignment.js';
import { TableDailyAccess } from '../src/models/TableDailyAccess.js';
import { TableQrToken } from '../src/models/TableQrToken.js';
import { TableSession } from '../src/models/TableSession.js';
import { User } from '../src/models/User.js';

export const BACKUP_MODELS = [
  User,
  Category,
  Product,
  Table,
  TableSession,
  BillGroup,
  TableQrToken,
  CustomerQrToken,
  TableAssignment,
  TableDailyAccess,
  Setting,
  Customer,
  Coupon,
  Order,
  Notification,
  AvailabilityHistory,
  AuditLog,
];

export async function createMongoBackupSnapshot({
  backupsDir = env.localBackupsDir,
  createdBy = 'ADMIN',
} = {}) {
  const ready = await ensureDatabaseReady(null);
  if (!ready) {
    throw Object.assign(new Error('Cannot create backup: MongoDB Atlas is not connected.'), {
      statusCode: 503,
    });
  }

  await fs.mkdir(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `altaf_mongodb_backup_${stamp}.json`;
  const outFile = path.join(backupsDir, fileName);

  const db = mongoose.connection.db;
  const collections = {};
  const counts = {};

  for (const Model of BACKUP_MODELS) {
    const colName = Model.collection.collectionName;
    const docs = await db.collection(colName).find({}).toArray();
    collections[colName] = docs;
    counts[colName] = docs.length;
  }

  const snapshot = {
    meta: {
      app: 'ALTHAF FOOD COURT',
      formatVersion: 1,
      database: mongoose.connection.name || env.mongodbDatabase,
      createdAt: new Date().toISOString(),
      createdBy,
      counts,
    },
    collections,
  };

  const ejsonText = mongoose.mongo.BSON.EJSON.stringify(snapshot, null, 2, { relaxed: false });
  await fs.writeFile(outFile, ejsonText, 'utf8');

  return {
    backupPath: outFile,
    fileName,
    createdAt: snapshot.meta.createdAt,
    counts,
  };
}

export async function listMongoBackupSnapshots(backupsDir = env.localBackupsDir) {
  try {
    await fs.mkdir(backupsDir, { recursive: true });
    const entries = await fs.readdir(backupsDir, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && e.name.endsWith('.json'))
      .map((e) => e.name);

    const enriched = await Promise.all(
      files.map(async (name) => {
        const full = path.join(backupsDir, name);
        const stat = await fs.stat(full);
        return {
          fileName: name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        };
      })
    );

    return enriched.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  } catch {
    return [];
  }
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  createMongoBackupSnapshot({ createdBy: 'CLI' })
    .then((result) => {
      console.log('MongoDB Atlas backup created successfully:');
      console.log(JSON.stringify(result, null, 2));
      return closeDatabase();
    })
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('MongoDB backup failed:', err.message);
      await closeDatabase();
      process.exit(1);
    });
}
