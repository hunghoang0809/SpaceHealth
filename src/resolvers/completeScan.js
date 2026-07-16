import { kvs } from '@forge/kvs';
import { calculateScore } from './scoring';
import { listAllPageHealth, getLatestScanHistory } from './pageHealthStore';
import { levenshteinSimilarity } from './levenshtein';
import { getSpaceConfig } from './spaceConfig';
import { computeDelta } from './delta';
import { cleanupOldScanHistory } from './storageCleanup';
import { log } from './log';

// So sánh title TẤT CẢ page active với nhau (O(n²), chấp nhận được với vài trăm page -
// xem lại nếu space lớn hơn ở S10.1 Phase 4). Trả về Set pageId bị coi là duplicate
// (design mục 4.3, Phụ lục B câu 2, T10.2.1-T10.3.1). Chạy ở completeScan (không phải
// processBatch) vì cần so title với TOÀN BỘ space, không chỉ 1 batch 50 page.
function findDuplicateTitlePageIds(activePages, similarityThreshold) {
  const duplicateIds = new Set();
  for (let i = 0; i < activePages.length; i++) {
    for (let j = i + 1; j < activePages.length; j++) {
      const a = activePages[i];
      const b = activePages[j];
      if (levenshteinSimilarity(a.title, b.title) > similarityThreshold) {
        duplicateIds.add(a.pageId);
        duplicateIds.add(b.pageId);
      }
    }
  }
  return duplicateIds;
}

// Merge outgoing links (page.metadata.linkTargets) của TẤT CẢ pages trong space thành 1
// link graph đầy đủ, thay vì chỉ partial graph trong từng batch 50 pages (design mục 4.5
// Option A - merge trong completeScan, T6.3.1).
function buildFullLinkGraph(pageHealthRecords) {
  const graph = {};
  for (const { value: page } of pageHealthRecords) {
    for (const targetId of page.metadata?.linkTargets ?? []) {
      if (!graph[targetId]) graph[targetId] = [];
      graph[targetId].push(page.pageId);
    }
  }
  return graph;
}

const EMPTY_ISSUE_BREAKDOWN = () => ({
  stale: 0,
  orphan: 0,
  duplicateTitle: 0,
  missingLabels: 0,
  ownerDeactivated: 0,
  tooShort: 0
});

// Plain JS function (KHÔNG phải function module - design mục 4.1 note), được processBatch
// import trực tiếp và gọi khi batch cuối hoàn thành.
//
// 1. Merge link graph đầy đủ toàn space từ mọi PageHealth record (T6.2.1, T6.3.1)
// 2. Recompute orphan với graph đầy đủ - chính xác hơn partial graph trong processBatch (T6.4.1)
// 3. Tính Space Health Score = average healthScore các page active (T6.5.1)
// 4. Tính delta so với ScanHistory gần nhất - newIssues/resolvedIssues/persistentPages
//    (S7.1, T18.1.1-T18.5.1). First scan (chưa có ScanHistory) -> delta null (T18.5.1, T6.8.1)
// 5. Lưu ScanHistory (T6.6.1)
// 6. Đóng ScanJob với status='success' (T6.7.1)
export async function completeScan(siteId, spaceId, scanId) {
  const jobKey = `ScanJob:${siteId}_${spaceId}_${scanId}`;
  const [job, config, pageHealthRecords, previousScanHistory] = await Promise.all([
    kvs.get(jobKey),
    getSpaceConfig(siteId, spaceId), // T16.4.1: đọc duplicateSimilarity từ SpaceConfig
    listAllPageHealth(siteId, spaceId),
    getLatestScanHistory(siteId, spaceId) // baseline để tính delta - đọc TRƯỚC khi ghi ScanHistory mới
  ]);

  const linkGraph = buildFullLinkGraph(pageHealthRecords);
  const activePages = pageHealthRecords.map((r) => r.value).filter((p) => p.status === 'active');
  const duplicateTitleIds = findDuplicateTitlePageIds(activePages, config.thresholds.duplicateSimilarity);

  // 1. Dựng cây phân cấp (hierarchy tree) để tìm Area Root của từng trang
  const parentMap = new Map();
  let homepageId = null;
  for (const page of activePages) {
    parentMap.set(page.pageId, page.metadata?.parentId || null);
    if (!page.metadata?.parentId) {
      homepageId = page.pageId;
    }
  }

  const getAreaRootPageId = (pageId) => {
    if (!homepageId || pageId === homepageId) return null;
    let current = pageId;
    let parent = parentMap.get(current);
    while (parent && parent !== homepageId && parentMap.has(parent)) {
      current = parent;
      parent = parentMap.get(current);
    }
    return current;
  };

  // 2. Fetch toàn bộ PageOverride trong space song song
  const pageOverrides = await Promise.all(
    activePages.map((p) => kvs.get(`PageOverride:${siteId}_${spaceId}_${p.pageId}`))
  );
  const overridesMap = new Map(activePages.map((p, i) => [p.pageId, pageOverrides[i]]));

  // 3. Tính toán labelUsageRate toàn space
  const pagesWithLabels = activePages.filter((p) => (p.metadata?.labelCount ?? 0) > 0).length;
  const labelUsageRate = activePages.length > 0 ? pagesWithLabels / activePages.length : 1.0;
  const ignoreLabelDeduction = labelUsageRate < 0.10;

  const issueBreakdown = EMPTY_ISSUE_BREAKDOWN();
  const currentPages = [];
  let scoreSum = 0;
  let activeCount = 0;

  // Theo dõi điểm số theo từng Area
  const areaScoresAccumulator = {};
  const getAreaKey = (rootId) => rootId || 'General/Unassigned';

  for (const { value: page } of pageHealthRecords) {
    if (page.status !== 'active') continue;

    const override = overridesMap.get(page.pageId);
    const dismissedIssues = new Set(override?.dismissedIssues || []);
    const areaRootPageId = getAreaRootPageId(page.pageId);

    const incomingLinkCount = (linkGraph[page.pageId] || []).length;
    const isTooNew = page.metadata?.createdAt && (Date.now() - new Date(page.metadata.createdAt).getTime() < (config.thresholds.gracePeriodDays ?? 14) * 86400000);
    const isAreaRoot = config.areas?.some((a) => a.rootPageId === areaRootPageId) ?? false;

    const issues = [];

    // 1. Kiểm tra stale từ issues cũ (và check override manualVerifiedAt)
    const hasStale = page.issues?.some((i) => i.type === 'stale');
    if (hasStale && !dismissedIssues.has('stale')) {
      if (page.metadata?.lastModified) {
        const lastModifiedTs = new Date(page.metadata.lastModified).getTime();
        const manualVerifiedAt = override?.manualVerifiedAt ?? 0;
        const effectiveLastModified = Math.max(lastModifiedTs, manualVerifiedAt);
        const daysSinceModified = (Date.now() - effectiveLastModified) / (1000 * 60 * 60 * 24);
        if (daysSinceModified > config.thresholds.staleDays) {
          issues.push(page.issues.find((i) => i.type === 'stale'));
        }
      } else {
        issues.push(page.issues.find((i) => i.type === 'stale'));
      }
    }

    // 2. Giữ lại các issue khác (như tooShort, missingLabels) từ issues cũ nếu không bị dismiss
    for (const issue of page.issues || []) {
      if (issue.type === 'stale' || issue.type === 'orphan' || issue.type === 'duplicateTitle') continue;
      if (!dismissedIssues.has(issue.type)) {
        issues.push(issue);
      }
    }

    // 3. Recompute Orphan (loại trừ area root và trang mới tạo)
    if (!dismissedIssues.has('orphan') && !isTooNew && !isAreaRoot) {
      if (incomingLinkCount === 0) {
        issues.push({ type: 'orphan', detail: 'No incoming links found (full space graph)' });
      }
    }

    // 4. Recompute Duplicate Title (loại trừ trang mới tạo)
    if (!dismissedIssues.has('duplicateTitle') && !isTooNew) {
      if (duplicateTitleIds.has(page.pageId)) {
        issues.push({ type: 'duplicateTitle', detail: 'Title similar to another page in this space' });
      }
    }

    const healthScore = calculateScore(issues, ignoreLabelDeduction);

    await kvs.set(`PageHealth:${siteId}_${spaceId}_${page.pageId}`, {
      ...page,
      issues,
      healthScore,
      metadata: { 
        ...page.metadata, 
        incomingLinkCount,
        areaRootPageId
      }
    });

    for (const issue of issues) {
      if (issueBreakdown[issue.type] !== undefined) issueBreakdown[issue.type]++;
    }
    currentPages.push({ pageId: page.pageId, title: page.title, healthScore, issueTypes: issues.map((i) => i.type) });
    scoreSum += healthScore;
    activeCount++;

    const areaKey = getAreaKey(areaRootPageId);
    if (!areaScoresAccumulator[areaKey]) areaScoresAccumulator[areaKey] = { sum: 0, count: 0 };
    areaScoresAccumulator[areaKey].sum += healthScore;
    areaScoresAccumulator[areaKey].count++;
  }

  // Rollup Area Health Scores
  const areaRollups = {};
  for (const [key, val] of Object.entries(areaScoresAccumulator)) {
    areaRollups[key] = val.count > 0 ? Math.round(val.sum / val.count) : 0;
  }

  const spaceHealthScore = activeCount > 0 ? Math.round(scoreSum / activeCount) : 0;
  const now = Date.now();

  // First scan (chưa có ScanHistory trước) -> không có baseline để so sánh, delta null
  // (T18.5.1, T6.8.1). Từ scan thứ 2 trở đi mới tính delta thật.
  const { newIssues, resolvedIssues, persistentPages, nextPageIssues } = computeDelta(
    currentPages,
    previousScanHistory?.pageIssues ?? {}
  );
  const delta = previousScanHistory ? { newIssues, resolvedIssues, persistentPages } : null;
  const scoreDelta = previousScanHistory ? spaceHealthScore - previousScanHistory.spaceHealthScore : null;

  await kvs.set(`ScanHistory:${siteId}_${spaceId}_${now}`, {
    siteId,
    spaceId,
    scannedAt: now,
    spaceHealthScore,
    scoreDelta,
    pagesScanned: activeCount,
    issueBreakdown,
    delta,
    // Snapshot per-page issues (không phải 1 phần của design entity gốc, thêm để scan SAU
    // có baseline so sánh - không có cách nào khác tra "trạng thái trước" vì PageHealth bị
    // ghi đè in-place mỗi lần scan).
    pageIssues: nextPageIssues,
    status: 'success',
    areaScores: areaRollups,
    labelUsageRate
  });

  await kvs.set(jobKey, { ...job, status: 'success', finishedAt: now });

  // S10.2: dọn ScanHistory > 90 ngày mỗi lần scan xong, tiện thể không cần scheduled trigger riêng.
  const { deletedCount } = await cleanupOldScanHistory(siteId, spaceId, now);

  log('info', 'scan completed', `${siteId}_${spaceId}_${scanId}`, {
    spaceId,
    spaceHealthScore,
    scoreDelta,
    pagesScanned: activeCount,
    scanHistoryDeleted: deletedCount
  });

  return { spaceHealthScore, pagesScanned: activeCount, issueBreakdown, delta };
}
