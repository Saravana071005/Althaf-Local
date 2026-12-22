export function sendSuccess(res, data, message = 'OK', statusCode = 200) {
  return res.status(statusCode).json({
    ok: true,
    message,
    data,
  });
}

export function sendError(res, message = 'Internal server error', statusCode = 500, details = null) {
  return res.status(statusCode).json({
    ok: false,
    message,
    ...(details ? { details } : {}),
  });
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
