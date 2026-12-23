import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { DEFAULT_PUBLIC_AVAILABILITY_URL } from '../utils/publicUrl.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');

function hasUsableMongoUri(rawUri) {
  const clean = String(rawUri || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!clean) return false;
  if (/(<username>|<password>|<cluster>|replace_with)/i.test(clean)) return false;
  if (!/^mongodb(\+srv)?:\/\//i.test(clean) || /\s/.test(clean)) return false;
  const schemeEnd = clean.indexOf('://') + 3;
  const pathSlash = clean.indexOf('/', schemeEnd);
  const authority = pathSlash >= 0 ? clean.slice(schemeEnd, pathSlash) : clean.slice(schemeEnd);
  const atMatches = authority.match(/@/g);
  if (atMatches && atMatches.length > 1) return false;
  try {
    const parsed = new URL(clean);
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function inspectCandidateEnv(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return { exists: false, hasValidMongoUri: false };
    }
    let raw = fs.readFileSync(filePath, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) {
      raw = raw.slice(1);
    }
    const parsed = dotenv.parse(raw);
    return {
      exists: true,
      hasValidMongoUri: hasUsableMongoUri(parsed.MONGODB_URI),
    };
  } catch {
    return { exists: false, hasValidMongoUri: false };
  }
}

function resolveAndLoadEnvFile() {
  const isDesktop = process.env.ALTAF_DESKTOP_MODE === 'true';
  const preserveRuntimeKeys = {};
  if (isDesktop) {
    for (const k of [
      'ALTAF_DESKTOP_MODE',
      'PORT',
      'HOST',
      'DESKTOP_CLIENT_ORIGIN',
      'ALTAF_ADMIN_DIST_DIR',
      'LOCAL_UPLOADS_DIR',
      'LOCAL_BACKUPS_DIR',
    ]) {
      if (process.env[k] !== undefined) {
        preserveRuntimeKeys[k] = process.env[k];
      }
    }
  } else {
    for (const k of ['PORT', 'HOST']) {
      if (process.env[k] !== undefined) {
        preserveRuntimeKeys[k] = process.env[k];
      }
    }
  }

  let selectedPath = '';
  let selectedSource = 'process-env-only';

  const explicitPath = (process.env.ALTAF_ENV_PATH || '').trim()
    ? path.resolve(process.env.ALTAF_ENV_PATH.trim())
    : '';
  const appDataRoot = (process.env.APPDATA || '').trim();
  const desktopUserEnvPath = appDataRoot
    ? path.join(appDataRoot, 'ALTHAF FOOD COURT', '.env')
    : '';
  const backendEnvPath = path.join(backendRoot, '.env');

  if (explicitPath && fs.existsSync(explicitPath)) {
    selectedPath = explicitPath;
    selectedSource =
      desktopUserEnvPath &&
      path.resolve(explicitPath).toLowerCase() === path.resolve(desktopUserEnvPath).toLowerCase()
        ? 'appdata-userData-env'
        : 'ALTAF_ENV_PATH';
  } else if (isDesktop && desktopUserEnvPath && fs.existsSync(desktopUserEnvPath)) {
    const appDataCheck = inspectCandidateEnv(desktopUserEnvPath);
    const devCheck = inspectCandidateEnv(backendEnvPath);
    if (!appDataCheck.hasValidMongoUri && devCheck.hasValidMongoUri) {
      selectedPath = backendEnvPath;
      selectedSource = 'backend-env-fallback-over-placeholder';
    } else {
      selectedPath = desktopUserEnvPath;
      selectedSource = 'appdata-userData-env';
    }
  } else if (fs.existsSync(backendEnvPath)) {
    const devCheck = inspectCandidateEnv(backendEnvPath);
    const appDataCheck = desktopUserEnvPath
      ? inspectCandidateEnv(desktopUserEnvPath)
      : { exists: false, hasValidMongoUri: false };
    if (!devCheck.hasValidMongoUri && appDataCheck.hasValidMongoUri) {
      selectedPath = desktopUserEnvPath;
      selectedSource = 'appdata-userData-env-fallback-over-placeholder';
    } else {
      selectedPath = backendEnvPath;
      selectedSource = 'backend-env';
    }
  } else if (desktopUserEnvPath && fs.existsSync(desktopUserEnvPath)) {
    selectedPath = desktopUserEnvPath;
    selectedSource = 'appdata-userData-env';
  }

  let loadError = null;
  if (selectedPath) {
    // Strip UTF-8 BOM if a user saved .env with Notepad UTF-8 BOM encoding
    let rawContent = fs.readFileSync(selectedPath, 'utf8');
    if (rawContent.charCodeAt(0) === 0xfeff) {
      rawContent = rawContent.slice(1);
    }
    const parsed = dotenv.parse(rawContent);
    for (const [k, v] of Object.entries(parsed)) {
      if (Object.hasOwn(preserveRuntimeKeys, k)) continue;
      process.env[k] = v;
    }
  } else {
    const fallbackResult = dotenv.config();
    if (fallbackResult.error && fallbackResult.error.code !== 'ENOENT') {
      loadError = fallbackResult.error.message;
    }
  }

  for (const [k, v] of Object.entries(preserveRuntimeKeys)) {
    process.env[k] = v;
  }

  return {
    selectedPath,
    selectedSource,
    appDataEnvExists: Boolean(desktopUserEnvPath && fs.existsSync(desktopUserEnvPath)),
    backendEnvExists: fs.existsSync(backendEnvPath),
    loadError,
  };
}

const envMeta = resolveAndLoadEnvFile();

const parseOrigins = () => {
  const configured = [
    process.env.RENDER_EXTERNAL_URL,
    process.env.CLIENT_RENDER_URLS,
    process.env.ALLOWED_ORIGINS,
    process.env.CLIENT_ADMIN_URL,
    process.env.CLIENT_ORDERING_URL,
    process.env.CLIENT_WAITER_URL,
    process.env.CLIENT_AVAILABILITY_URL,
    DEFAULT_PUBLIC_AVAILABILITY_URL,
    process.env.DESKTOP_CLIENT_ORIGIN,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '',
  ]
    .filter(Boolean)
    .flatMap((entry) => entry.split(',').map((s) => s.trim().replace(/\/+$/, '')))
    .filter(Boolean);

  if (process.env.NODE_ENV !== 'production' || process.env.ALTAF_DESKTOP_MODE === 'true') {
    configured.push(
      'http://localhost:5000',
      'http://127.0.0.1:5000',
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:5175',
      'http://localhost:5176',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
      'http://127.0.0.1:5175',
      'http://127.0.0.1:5176',
      'http://localhost:4174',
      'http://127.0.0.1:4174',
      'http://localhost:4176',
      'http://127.0.0.1:4176'
    );
  }

  return Array.from(new Set(configured));
};

function sanitizeQuotedValue(val) {
  const trimmed = String(val || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function extractDatabaseFromMongoUri(rawUri) {
  const uri = sanitizeQuotedValue(rawUri);
  if (!uri) return '';
  try {
    const parsed = new URL(uri);
    const dbFromPath = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    return dbFromPath.trim();
  } catch {
    return '';
  }
}

const isCloudServerRuntime =
  process.env.RENDER === 'true' ||
  Boolean(process.env.RENDER_EXTERNAL_URL) ||
  (process.env.NODE_ENV === 'production' && process.env.ALTAF_DESKTOP_MODE !== 'true');

export const env = {
  port: Number(process.env.PORT || 5000),
  host: (process.env.HOST || (isCloudServerRuntime ? '0.0.0.0' : '127.0.0.1')).trim(),
  nodeEnv: process.env.NODE_ENV || 'development',
  isRender: process.env.RENDER === 'true' || Boolean(process.env.RENDER_EXTERNAL_URL),
  renderExternalUrl: sanitizeQuotedValue(process.env.RENDER_EXTERNAL_URL),
  desktopMode: process.env.ALTAF_DESKTOP_MODE === 'true',
  envSource: envMeta.selectedSource,
  envFilePath: envMeta.selectedPath || null,
  appDataEnvExists: envMeta.appDataEnvExists,
  backendEnvExists: envMeta.backendEnvExists,
  envLoadError: envMeta.loadError,
  mongodbUri: sanitizeQuotedValue(process.env.MONGODB_URI),
  mongodbDatabase:
    sanitizeQuotedValue(process.env.MONGODB_DATABASE) ||
    extractDatabaseFromMongoUri(process.env.MONGODB_URI),
  mongodbMaxPoolSize: Math.max(2, Number(process.env.MONGODB_MAX_POOL_SIZE || 20)),
  redisUrl: sanitizeQuotedValue(process.env.REDIS_URL),
  redisPrefix: sanitizeQuotedValue(process.env.REDIS_KEY_PREFIX) || 'althaf:',
  redisConnectTimeoutMs: Math.max(500, Number(process.env.REDIS_CONNECT_TIMEOUT_MS || 2500)),
  jwtSecret: (process.env.JWT_SECRET || 'dev-only-change-jwt-secret-in-production').trim(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  adminUsername: sanitizeQuotedValue(process.env.ADMIN_USERNAME || process.env.ADMIN_DEFAULT_ID),
  adminPassword: String(process.env.ADMIN_PASSWORD || process.env.ADMIN_DEFAULT_PASSWORD || '').trim(),
  chefUsername: sanitizeQuotedValue(process.env.CHEF_USERNAME || process.env.CHEF_DEFAULT_ID),
  chefPassword: String(process.env.CHEF_PASSWORD || process.env.CHEF_DEFAULT_PASSWORD || '').trim(),
  waiterUsername: sanitizeQuotedValue(process.env.WAITER_USERNAME || process.env.WAITER_DEFAULT_ID),
  waiterPassword: String(process.env.WAITER_PASSWORD || process.env.WAITER_DEFAULT_PASSWORD || '').trim(),
  cloudinary: {
    cloudName: sanitizeQuotedValue(process.env.CLOUDINARY_CLOUD_NAME),
    apiKey: sanitizeQuotedValue(process.env.CLOUDINARY_API_KEY),
    apiSecret: sanitizeQuotedValue(process.env.CLOUDINARY_API_SECRET),
  },
  localUploadsDir:
    (process.env.LOCAL_UPLOADS_DIR || '').trim() ||
    path.resolve(backendRoot, 'public/uploads'),
  localBackupsDir:
    (process.env.LOCAL_BACKUPS_DIR || '').trim() ||
    path.resolve(backendRoot, '../backups'),
  allowDesktopLoopbackCors: process.env.ALLOW_DESKTOP_LOOPBACK_CORS !== 'false',
  allowedOrigins: parseOrigins(),
};

export function inspectMongoUriState(rawUri = env.mongodbUri) {
  const uri = sanitizeQuotedValue(rawUri);
  const configLocationHint = env.desktopMode
    ? '%APPDATA%\\ALTHAF FOOD COURT\\.env'
    : 'backend/.env';

  if (!uri) {
    return {
      valid: false,
      category: 'missing_uri',
      hasPlaceholder: false,
      message: `MONGODB_URI is missing. Add MONGODB_URI to ${configLocationHint}.`,
    };
  }

  if (/(<username>|<password>|<cluster>|replace_with)/i.test(uri)) {
    return {
      valid: false,
      category: 'placeholder_uri',
      hasPlaceholder: true,
      message: `MONGODB_URI still contains placeholder values. Replace it with your real MongoDB Atlas URI in ${configLocationHint}.`,
    };
  }

  if (!/^mongodb(\+srv)?:\/\//i.test(uri) || /\s/.test(uri)) {
    return {
      valid: false,
      category: 'invalid_uri',
      hasPlaceholder: false,
      message: `Invalid MONGODB_URI format in ${configLocationHint}. Must start with mongodb:// or mongodb+srv:// without spaces.`,
    };
  }

  // Detect common unencoded '@' in password or double '@@' before host path
  const schemeEnd = uri.indexOf('://') + 3;
  const pathSlash = uri.indexOf('/', schemeEnd);
  const authority = pathSlash >= 0 ? uri.slice(schemeEnd, pathSlash) : uri.slice(schemeEnd);
  const atMatches = authority.match(/@/g);
  if (atMatches && atMatches.length > 1) {
    return {
      valid: false,
      category: 'invalid_uri',
      hasPlaceholder: false,
      message: `Invalid MONGODB_URI in ${configLocationHint}: unexpected extra '@' before host. Percent-encode special characters in password (e.g. '@' -> '%40') and remove duplicate '@'.`,
    };
  }

  try {
    const parsed = new URL(uri);
    if (!parsed.hostname) {
      return {
        valid: false,
        category: 'invalid_uri',
        hasPlaceholder: false,
        message: `Invalid MONGODB_URI host in ${configLocationHint}.`,
      };
    }
  } catch {
    return {
      valid: false,
      category: 'invalid_uri',
      hasPlaceholder: false,
      message: `Invalid MONGODB_URI syntax in ${configLocationHint}. Check URL encoding of special characters in password.`,
    };
  }

  return {
    valid: true,
    category: 'valid',
    hasPlaceholder: false,
    message: null,
  };
}

export function isJwtSecretConfigured() {
  const secret = String(env.jwtSecret || '').trim();
  return Boolean(secret && secret !== 'dev-only-change-jwt-secret-in-production' && secret.length >= 16);
}

export function isMongoConfigured() {
  return inspectMongoUriState(env.mongodbUri).valid;
}

export function isCloudinaryConfigured() {
  const { cloudName, apiKey, apiSecret } = env.cloudinary;
  return (
    Boolean(cloudName && apiKey && apiSecret) &&
    cloudName !== 'your_cloud_name' &&
    apiKey !== 'your_api_key' &&
    apiSecret !== 'your_api_secret'
  );
}

const OWN_VERCEL_PROJECT_ORIGIN_RE =
  /^https:\/\/(althaf-website|altaf-food-court-ordering|altaf-food-court-g5ff)(-[a-z0-9-]+)?\.vercel\.app$/i;

// Packaged Windows Admin Electron EXE serves UI on http://127.0.0.1:<port> (5000 or 5080..5150).
const ELECTRON_DESKTOP_LOOPBACK_ORIGIN_RE =
  /^http:\/\/127\.0\.0\.1:(5000|50[89]\d|51[0-4]\d|5150)$/i;

// Custom Electron desktop scheme (if a custom app:// protocol is enabled in future desktop builds).
const ELECTRON_APP_PROTOCOL_ORIGIN_RE =
  /^app:\/\/althaf(-food-court)?(-admin)?$/i;

/**
 * Validates HTTP and Socket.IO request origins against:
 * 1. Empty/missing Origin (native Android Waiter/Chef APKs and non-browser clients; never uses wildcard '*')
 * 2. Explicitly configured approved HTTPS origins (CUSTOMER sites, optional CLIENT_ADMIN_URL, ALLOWED_ORIGINS)
 * 3. Packaged Admin Windows Electron EXE renderer origin (http://127.0.0.1:5000/5080-5150 or app://althaf-*)
 * Explicitly blocks 'Origin: null' and unapproved arbitrary origins.
 */
export function isOriginAllowed(origin) {
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, '');
  if (!normalized) return true;
  if (normalized.toLowerCase() === 'null') return false;

  if (env.allowedOrigins.includes(normalized)) return true;
  if (OWN_VERCEL_PROJECT_ORIGIN_RE.test(normalized)) return true;
  if (env.allowDesktopLoopbackCors && ELECTRON_APP_PROTOCOL_ORIGIN_RE.test(normalized)) {
    return true;
  }
  if (env.allowDesktopLoopbackCors && ELECTRON_DESKTOP_LOOPBACK_ORIGIN_RE.test(normalized)) {
    return true;
  }
  if (
    (env.desktopMode || env.host === '127.0.0.1' || env.host === 'localhost') &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)
  ) {
    return true;
  }
  return false;
}

let cachedSafeEnvDiagnostics = null;

export function getSafeEnvDiagnostics() {
  if (cachedSafeEnvDiagnostics) return cachedSafeEnvDiagnostics;
  const uriCheck = inspectMongoUriState(env.mongodbUri);
  cachedSafeEnvDiagnostics = {
    envSource: env.envSource,
    envFileConfiguredPath: env.envFilePath
      ? path.basename(path.dirname(env.envFilePath)) + path.sep + path.basename(env.envFilePath)
      : null,
    appDataEnvExists: env.appDataEnvExists,
    backendEnvExists: env.backendEnvExists,
    mongoUriPresent: Boolean(env.mongodbUri),
    mongoUriStatus: uriCheck.category,
    hasPlaceholder: uriCheck.hasPlaceholder,
    mongodbDatabase: env.mongodbDatabase || 'test',
  };
  return cachedSafeEnvDiagnostics;
}

// Safe startup diagnostic (never logs MONGODB_URI, username, password, or secrets)
console.log(
  `[Env] Source=${env.envSource} | appDataEnvExists=${env.appDataEnvExists} | mongoUriStatus=${inspectMongoUriState(env.mongodbUri).category} | db=${env.mongodbDatabase || 'test (URI default)'}`
);
