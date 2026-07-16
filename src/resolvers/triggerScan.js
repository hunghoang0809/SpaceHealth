import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { listAllPages } from './confluenceApi';
import { log } from './log';

const BATCH_SIZE = 50;
const scanQueue = new Queue({ key: 'page-scan-queue' });

// KHÔNG có trong design mục 4.4 - thêm 1 pointer key nhỏ để tra "scan nào đang chạy cho
// space này" bằng kvs.get (strictly consistent). Không dùng kvs.query trên prefix ScanJob
// vì query là eventually consistent - không đủ tin cậy để chặn double-scan khi user bấm
// nhanh 2 lần liên tiếp (T4.4.1).
function currentScanPointerKey(siteId, spaceId) {
  return `ScanJobCurrent:${siteId}_${spaceId}`;
}

function scanJobKey(siteId, spaceId, scanId) {
  return `ScanJob:${siteId}_${spaceId}_${scanId}`;
}

function generateScanId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildBatches(pageIds) {
  const batches = {};
  for (let i = 0; i < pageIds.length; i += BATCH_SIZE) {
    batches[String(i / BATCH_SIZE)] = pageIds.slice(i, i + BATCH_SIZE);
  }
  return batches;
}

// Resolver triggerScan(spaceId) - tạo ScanJob mới trong KVS và push batch đầu vào queue
// với concurrency key để đảm bảo các batch của CÙNG 1 space chạy tuần tự (design mục 3.3).
export async function handler(req) {
  const { spaceId } = req.payload || {};
  const siteId = req.context?.cloudId;

  if (!spaceId) throw new Error('triggerScan: thiếu spaceId trong payload');
  if (!siteId) throw new Error('triggerScan: thiếu cloudId trong context');

  const pointerKey = currentScanPointerKey(siteId, spaceId);
  const currentScanId = await kvs.get(pointerKey);
  if (currentScanId) {
    const existingJob = await kvs.get(scanJobKey(siteId, spaceId, currentScanId));
    if (existingJob?.status === 'running') {
      log('info', 'triggerScan skipped - already running', `${siteId}_${spaceId}_${currentScanId}`, { spaceId });
      return { scanId: currentScanId, status: 'running', alreadyRunning: true };
    }
  }

  const pages = await listAllPages(spaceId);
  const batches = buildBatches(pages.map((p) => p.id));
  const totalBatches = Object.keys(batches).length;
  const scanId = generateScanId();
  const now = Date.now();

  const scanJob = {
    scanId,
    siteId,
    spaceId,
    status: totalBatches > 0 ? 'running' : 'success',
    totalBatches,
    currentBatchIndex: 0,
    batches,
    startedAt: now,
    finishedAt: totalBatches > 0 ? null : now,
    errorMessage: null
  };

  await kvs.set(scanJobKey(siteId, spaceId, scanId), scanJob);
  await kvs.set(pointerKey, scanId);

  if (totalBatches > 0) {
    await scanQueue.push({
      body: { scanId, batchIndex: 0, siteId, spaceId, totalBatches },
      concurrency: { key: `scan-${siteId}_${spaceId}`, limit: 1 }
    });
  }

  log('info', 'scan triggered', `${siteId}_${spaceId}_${scanId}`, { spaceId, totalBatches, pageCount: pages.length });

  return { scanId, status: scanJob.status, totalBatches };
}
