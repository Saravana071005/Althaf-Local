import crypto from 'node:crypto';

/**
 * Generates a high-entropy random cancellation token returned once to the placing customer.
 */
export function generateCancellationToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Hashes a cancellation token with SHA-256 so plaintext tokens are never stored in MongoDB.
 */
export function hashCancellationToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

/**
 * Performs constant-time verification between a submitted cancellation token and stored hash.
 */
export function verifyCancellationToken(rawToken, expectedHash) {
  if (
    !rawToken ||
    typeof rawToken !== 'string' ||
    !expectedHash ||
    typeof expectedHash !== 'string'
  ) {
    return false;
  }

  const trimmed = rawToken.trim();
  if (!trimmed) return false;

  const actualHash = hashCancellationToken(trimmed);
  const actualBuf = Buffer.from(actualHash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
