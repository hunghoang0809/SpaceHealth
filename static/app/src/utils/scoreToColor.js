// design mục 4.2: <40 đỏ, 40-69 vàng, >=70 xanh
export function scoreToColor(score) {
  if (score < 40) return '#DE350B'; // đỏ
  if (score < 70) return '#FF991F'; // vàng
  return '#00875A'; // xanh
}

export function formatRelativeTime(timestampMs) {
  if (!timestampMs) return 'never';
  const diffMs = Date.now() - timestampMs;
  const minutes = Math.floor(diffMs / (60 * 1000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
