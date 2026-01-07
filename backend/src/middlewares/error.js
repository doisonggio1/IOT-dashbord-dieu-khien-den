export function errorHandler(err, req, res, next) {
  console.error(err);
  res.status(err.status || 500).json({ ok: false, message: err.message || "Internal Server Error" });
}
