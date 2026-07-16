import { kvs } from '@forge/kvs';

// Resolver getScanStatus({ spaceId, scanId }) - đọc ScanJob qua kvs.get (strictly consistent)
// để frontend poll tiến trình scan (design mục 4.4, T9.1.1).
export async function handler(req) {
  const { spaceId, scanId } = req.payload || {};
  const siteId = req.context?.cloudId;

  if (!spaceId || !scanId) throw new Error('getScanStatus: thiếu spaceId/scanId trong payload');
  if (!siteId) throw new Error('getScanStatus: thiếu cloudId trong context');

  const job = await kvs.get(`ScanJob:${siteId}_${spaceId}_${scanId}`);
  if (!job) return { status: 'unknown' };

  return { status: job.status, currentBatchIndex: job.currentBatchIndex, totalBatches: job.totalBatches };
}
