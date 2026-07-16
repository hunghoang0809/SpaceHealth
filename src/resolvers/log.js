// Structured JSON logging dùng chung toàn app - cho phép query theo field trong Forge logs
// (design mục 4.7, S11.1 "Logs có đủ field query metrics được").
export function log(level, msg, correlationId, extra = {}) {
  const payload = JSON.stringify({ level, msg, correlationId, ...extra });
  if (level === 'error') console.error(payload);
  else console.log(payload);
}
