import { sendError } from '../utils/apiResponse.js';

export function notFoundHandler(req, res) {
  return sendError(res, `API endpoint not found: ${req.method} ${req.originalUrl}`, 404);
}

export function errorHandler(err, req, res, next) {
  console.error('[Backend Error]', err);

  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors || {}).map((e) => e.message);
    return sendError(res, messages.join('; ') || 'Validation failed.', 400);
  }

  if (err.name === 'CastError') {
    return sendError(res, 'Invalid resource identifier.', 400);
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return sendError(res, `A record with this ${field} already exists.`, 409);
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    return sendError(res, 'Uploaded image must be smaller than 5 MB.', 400);
  }

  return sendError(
    res,
    err.message || 'Unexpected backend error occurred.',
    err.statusCode || 500,
    err.details || (err.qrStatus ? { qrStatus: err.qrStatus } : null)
  );
}
