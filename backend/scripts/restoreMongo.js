import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import {
  closeDatabase,
  ensureDatabaseReady,
  resetSeedStateForRestore,
  withMongoTransaction,
} from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { BACKUP_MODELS } from './backupMongo.js';

export async function restoreMongoBackupSnapshot({
  fileName,
  filePath,
  backupsDir = env.localBackupsDir,
} = {}) {
  let resolvedPath = '';
  if (filePath) {
    resolvedPath = path.resolve(filePath);
  } else if (fileName) {
    const cleanName = path.basename(String(fileName).trim());
    if (!cleanName.endsWith('.json')) {
      throw Object.assign(new Error('Backup file must be a valid .json snapshot.'), {
        statusCode: 400,
      });
    }
    resolvedPath = path.resolve(backupsDir, cleanName);
  } else {
    throw Object.assign(new Error('Specify backup fileName or filePath to restore.'), {
      statusCode: 400,
    });
  }

  let rawText;
  try {
    rawText = await fs.readFile(resolvedPath, 'utf8');
  } catch {
    throw Object.assign(new Error(`Backup file not found: ${path.basename(resolvedPath)}`), {
      statusCode: 404,
    });
  }

  let parsed;
  try {
    parsed = mongoose.mongo.BSON.EJSON.parse(rawText, { relaxed: false });
  } catch (err) {
    throw Object.assign(new Error(`Corrupted backup snapshot JSON: ${err.message}`), {
      statusCode: 400,
    });
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.collections) {
    throw Object.assign(new Error('Invalid ALTAF FOOD COURT MongoDB backup format.'), {
      statusCode: 400,
    });
  }

  const ready = await ensureDatabaseReady(null);
  if (!ready) {
    throw Object.assign(new Error('Cannot restore backup: MongoDB Atlas is not connected.'), {
      statusCode: 503,
    });
  }

  const counts = {};
  await withMongoTransaction(async (session) => {
    const db = mongoose.connection.db;
    const opts = session ? { session } : {};

    for (const Model of BACKUP_MODELS) {
      const colName = Model.collection.collectionName;
      const docs = Array.isArray(parsed.collections[colName]) ? parsed.collections[colName] : null;
      if (!docs) continue;

      const col = db.collection(colName);
      await col.deleteMany({}, opts);
      if (docs.length > 0) {
        await col.insertMany(docs, { ...opts, ordered: false });
      }
      counts[colName] = docs.length;
    }
  });

  resetSeedStateForRestore();

  return {
    restoredFrom: resolvedPath,
    fileName: path.basename(resolvedPath),
    restoredAt: new Date().toISOString(),
    counts,
  };
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const target = fileArg ? fileArg.slice('--file='.length) : process.argv[2];
  if (!target) {
    console.error('Usage: node scripts/restoreMongo.js --file=<path-to-backup.json>');
    process.exit(1);
  }
  restoreMongoBackupSnapshot({ filePath: target })
    .then((result) => {
      console.log('MongoDB Atlas restore completed successfully:');
      console.log(JSON.stringify(result, null, 2));
      return closeDatabase();
    })
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('MongoDB restore failed:', err.message);
      await closeDatabase();
      process.exit(1);
    });
}
