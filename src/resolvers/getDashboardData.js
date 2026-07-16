import { kvs } from '@forge/kvs';
import { listAllPageHealth, getLatestScanHistory } from './pageHealthStore';
import { handler as triggerScan } from './triggerScan';
import { isSpaceAdmin } from './permissions';
import { getSpaceConfig } from './spaceConfig';

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

function scanJobKey(siteId, spaceId, scanId) {
  return `ScanJob:${siteId}_${spaceId}_${scanId}`;
}

function emptyIssueBreakdown() {
  return { stale: 0, orphan: 0, duplicateTitle: 0, missingLabels: 0, ownerDeactivated: 0, tooShort: 0 };
}

function buildIssueBreakdown(pages) {
  const breakdown = emptyIssueBreakdown();
  for (const page of pages) {
    for (const issue of page.issues) {
      if (breakdown[issue.type] !== undefined) breakdown[issue.type]++;
    }
  }
  return breakdown;
}

// Resolver getDashboardData({ spaceId }) - đọc PageHealth + ScanHistory ngay lập tức từ
// Storage, và tự trigger scan background nếu data cũ > 24h hoặc chưa scan lần nào
// (design mục 3.5 Flow 1, T7.1.1-T7.3.1).
export async function handler(req) {
  const { spaceId } = req.payload || {};
  const siteId = req.context?.cloudId;
  const accountId = req.context?.accountId;

  if (!spaceId) throw new Error('getDashboardData: thiếu spaceId trong payload');
  if (!siteId) throw new Error('getDashboardData: thiếu cloudId trong context');

  const [pageHealthRecords, latestScanHistory] = await Promise.all([
    listAllPageHealth(siteId, spaceId),
    getLatestScanHistory(siteId, spaceId)
  ]);

  const pages = pageHealthRecords.map((r) => r.value);
  const lastScannedAt = latestScanHistory?.scannedAt ?? null;

  // Kiểm tra có scan nào đang chạy không (dùng kvs.get - strictly consistent) trước khi
  // quyết định có tự trigger scan mới hay không, tránh double-scan (design mục 3.5).
  const pointerKey = `ScanJobCurrent:${siteId}_${spaceId}`;
  const currentScanId = await kvs.get(pointerKey);
  const currentJob = currentScanId ? await kvs.get(scanJobKey(siteId, spaceId, currentScanId)) : null;
  let isScanRunning = currentJob?.status === 'running';
  let activeScanId = currentScanId ?? null;

  const isStale = lastScannedAt === null || Date.now() - lastScannedAt > STALE_AFTER_MS;
  if (isStale && !isScanRunning) {
    try {
      // Chuyển sang await để tránh lỗi "Forge proxy authorization expired" do gọi network
      // sau khi resolver đã return (T7.2.1). triggerScan chỉ list page + queue batch 0 nên chạy rất nhanh.
      const result = await triggerScan({ payload: { spaceId }, context: { cloudId: siteId } });
      isScanRunning = true;
      activeScanId = result.scanId;
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'background triggerScan failed', siteId, spaceId, error: err.message }));
    }
  }

  // Xác định vai trò của user đang xem dashboard để frontend ẩn/hiện action phù hợp.
  // Space Admin: có quyền Assign Owner + Archive.
  // Area Owner: chỉ có quyền Verify + Dismiss trong area của mình.
  // Viewer: chỉ xem, không có action nào.
  let userRole = 'viewer';
  try {
    const adminCheck = await isSpaceAdmin(accountId, siteId, spaceId);
    if (adminCheck) {
      userRole = 'spaceAdmin';
    } else {
      // Kiểm tra xem user có phải Area Owner trong bất kỳ area nào không
      const spaceConfig = await getSpaceConfig(siteId, spaceId);
      const isAreaOwner = spaceConfig.areas?.some(a => a.ownerAccountId === accountId);
      if (isAreaOwner) userRole = 'areaOwner';
    }
  } catch (err) {
    console.error('getDashboardData: lỗi khi xác định userRole:', err.message);
  }

  return {
    spaceHealthScore: latestScanHistory?.spaceHealthScore ?? null,
    scoreDelta: latestScanHistory?.scoreDelta ?? null,
    // null ở scan đầu tiên (chưa có baseline) - T19.1.1, S7.2.
    delta: latestScanHistory?.delta ?? null,
    scannedAt: lastScannedAt,
    pages,
    issueBreakdown: buildIssueBreakdown(pages),
    scanStatus: isScanRunning ? 'running' : 'idle',
    scanId: activeScanId,
    userRole
  };
}
