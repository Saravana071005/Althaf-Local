import mongoose from 'mongoose';
import {
  env,
  getSafeEnvDiagnostics,
  inspectMongoUriState,
  isMongoConfigured,
} from './env.js';

let connectPromise = null;
let lastError = null;
let lastErrorCategory = null;
let lastConnectedAt = null;
let reconnectAttempts = 0;
let listenersAttached = false;
let seedCompleted = false;
let seedPromise = null;
let transactionsSupported = null;

function redactUriSecrets(text) {
  return String(text || '').replace(/mongodb(\+srv)?:\/\/[^\s@]+@/gi, 'mongodb$1://[redacted]@');
}

function classifyMongoConnectionError(err) {
  const rawMsg = redactUriSecrets(err?.message || 'Failed to connect to MongoDB Atlas.');
  const lower = rawMsg.toLowerCase();
  const code = err?.code;
  const codeName = String(err?.codeName || '').toLowerCase();

  if (
    code === 18 ||
    code === 8000 ||
    codeName === 'authenticationfailed' ||
    lower.includes('bad auth') ||
    lower.includes('authentication failed') ||
    lower.includes('auth failed')
  ) {
    return {
      category: 'auth_failed',
      message:
        'MongoDB Atlas authentication failed. Verify the database username and password in MONGODB_URI.',
    };
  }

  if (
    err?.name === 'MongoParseError' ||
    lower.includes('invalid scheme') ||
    lower.includes('invalid connection string') ||
    lower.includes('unescaped characters')
  ) {
    return {
      category: 'invalid_uri',
      message:
        'Invalid MONGODB_URI format. Check special character URL encoding in your MongoDB connection string.',
    };
  }

  if (
    err?.name === 'MongooseServerSelectionError' ||
    err?.name === 'MongoNetworkTimeoutError' ||
    lower.includes('enotfound') ||
    lower.includes('querysrv') ||
    lower.includes('eai_again') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('server selection') ||
    lower.includes('timed out')
  ) {
    return {
      category: 'network_unreachable',
      message: `Cannot reach MongoDB Atlas (${rawMsg}). Check internet access and Atlas Network Access IP allowlist.`,
    };
  }

  return {
    category: 'connection_error',
    message: rawMsg,
  };
}

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    lastError = null;
    lastErrorCategory = null;
    lastConnectedAt = new Date().toISOString();
    reconnectAttempts = 0;
  });

  mongoose.connection.on('reconnected', () => {
    lastError = null;
    lastErrorCategory = null;
    lastConnectedAt = new Date().toISOString();
  });

  mongoose.connection.on('disconnected', () => {
    connectPromise = null;
  });

  mongoose.connection.on('error', (err) => {
    const classified = classifyMongoConnectionError(err);
    lastError = classified.message;
    lastErrorCategory = classified.category;
    reconnectAttempts += 1;
    connectPromise = null;
  });
}

export async function connectDatabase() {
  attachConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    return true;
  }

  const uriState = inspectMongoUriState(env.mongodbUri);
  if (!uriState.valid) {
    lastError = uriState.message;
    lastErrorCategory = uriState.category;
    return false;
  }

  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    try {
      if (mongoose.connection.readyState === 3) {
        await mongoose.disconnect().catch(() => {});
      }

      await mongoose.connect(env.mongodbUri, {
        dbName: env.mongodbDatabase || undefined,
        maxPoolSize: env.mongodbMaxPoolSize || 20,
        minPoolSize: process.env.VERCEL ? 0 : 2,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000,
        connectTimeoutMS: 10000,
        retryWrites: true,
      });

      lastError = null;
      lastErrorCategory = null;
      lastConnectedAt = new Date().toISOString();
      console.log(`[MongoDB] Connected cleanly to database "${mongoose.connection.name || env.mongodbDatabase}".`);
      return true;
    } catch (err) {
      const classified = classifyMongoConnectionError(err);
      lastError = classified.message;
      lastErrorCategory = classified.category;
      console.error(`[MongoDB] Connection failed (${classified.category}): ${classified.message}`);
      return false;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export async function ensureDatabaseReady(seedFn = null) {
  const connected = await connectDatabase();
  if (!connected) return false;

  if (seedFn && !seedCompleted) {
    if (!seedPromise) {
      seedPromise = Promise.resolve()
        .then(() => seedFn())
        .then(() => {
          seedCompleted = true;
        })
        .catch((err) => {
          seedPromise = null;
          throw err;
        });
    }
    await seedPromise;
  }

  return true;
}

function isReplicaSetUnsupportedError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    msg.includes('transaction numbers are only allowed on a replica set member') ||
    msg.includes('sessions are not supported')
  );
}

/**
 * Executes work inside a MongoDB multi-document ACID transaction when backed by a
 * replica set (including MongoDB Atlas). Falls back cleanly without transactions if
 * run against an unclustered standalone local mongod during development.
 */
export async function withMongoTransaction(workFn) {
  const connected = await connectDatabase();
  if (!connected) {
    throw Object.assign(new Error(lastError || 'MongoDB database is not connected.'), {
      statusCode: 503,
    });
  }

  if (transactionsSupported === false) {
    return workFn(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      transactionsSupported = true;
      result = await workFn(session);
    });
    return result;
  } catch (err) {
    if (isReplicaSetUnsupportedError(err)) {
      transactionsSupported = false;
      return workFn(null);
    }
    throw err;
  } finally {
    await session.endSession().catch(() => {});
  }
}

export function resetSeedStateForRestore() {
  seedCompleted = false;
  seedPromise = null;
}

export function getDatabaseHealth() {
  const readyState = mongoose.connection.readyState;
  const stateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const connected = readyState === 1;
  const diagnostics = getSafeEnvDiagnostics();
  return {
    configured: isMongoConfigured(),
    connected,
    state: stateMap[readyState] || 'unknown',
    database: mongoose.connection.name || env.mongodbDatabase || 'altaf_food_court',
    host: mongoose.connection.host || null,
    poolMaxSize: env.mongodbMaxPoolSize || 20,
    transactionsSupported,
    reconnectAttempts,
    lastConnectedAt,
    errorCategory: connected ? null : lastErrorCategory,
    error: connected ? null : lastError,
    envDiagnostics: diagnostics,
  };
}

export async function closeDatabase() {
  connectPromise = null;
  seedPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
}
