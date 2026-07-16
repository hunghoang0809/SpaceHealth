import { kvs } from '@forge/kvs';
import { listAllScanHistory } from './pageHealthStore';

const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000; // 90 ngày (design R5 mục 8, S10.2 T25.1.1)

// Xoá ScanHistory cũ hơn 90 ngày của 1 space. Gọi opportunistically trong completeScan
// (mỗi lần scan xong tiện dọn luôn) thay vì cần 1 scheduled trigger riêng - design backlog
// cho phép cả 2 cách ("Scheduled task hoặc trong completeScan").
export async function cleanupOldScanHistory(siteId, spaceId, now = Date.now()) {
  const all = await listAllScanHistory(siteId, spaceId);
  const cutoff = now - MAX_AGE_MS;
  const toDelete = all.filter((r) => r.value.scannedAt < cutoff);

  await Promise.all(toDelete.map((r) => kvs.delete(r.key)));

  return { deletedCount: toDelete.length };
}
