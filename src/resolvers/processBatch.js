import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { countWords, extractLinkTargets } from './adf';
import { calculateScore } from './scoring';
import { buildOwnerInfoMap } from './ownerStatus';
import { getSpaceConfig } from './spaceConfig';
import { completeScan } from './completeScan';
import { log } from './log';

const scanQueue = new Queue({ key: 'page-scan-queue' });
const MAX_RETRIES = 3;

function scanJobKey(siteId, spaceId, scanId) {
  return `ScanJob:${siteId}_${spaceId}_${scanId}`;
}

function pageHealthKey(siteId, spaceId, pageId) {
  return `PageHealth:${siteId}_${spaceId}_${pageId}`;
}

async function fetchPageDetail(pageId) {
  const [bodyRes, labelsRes] = await Promise.all([
    api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`, {
      headers: { Accept: 'application/json' }
    }),
    api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}/labels`, {
      headers: { Accept: 'application/json' }
    })
  ]);

  if (!bodyRes.ok) throw new Error(`fetch page ${pageId} failed: ${bodyRes.status}`);
  if (!labelsRes.ok) throw new Error(`fetch labels ${pageId} failed: ${labelsRes.status}`);

  const pageJson = await bodyRes.json();
  const labelsJson = await labelsRes.json();
  const adf = JSON.parse(pageJson.body.atlas_doc_format.value);

  // Chỉ tính global labels
  const globalLabels = labelsJson.results?.filter((l) => l.prefix === 'global') || [];

  return {
    id: pageJson.id,
    title: pageJson.title,
    ownerId: pageJson.ownerId,
    lastModified: pageJson.version?.createdAt,
    createdAt: pageJson.createdAt,
    parentId: pageJson.parentId,
    wordCount: countWords(adf),
    labelCount: globalLabels.length,
    linkTargets: extractLinkTargets(adf)
  };
}

// Link graph CHỈ cho 50 pages trong batch này - chưa đầy đủ toàn space (partial).
// completeScan (S2.4) merge lại link graph của mọi batch để tính orphan chính xác hơn.
function buildLinkGraph(pages) {
  const graph = {};
  for (const page of pages) {
    for (const targetId of page.linkTargets) {
      if (!graph[targetId]) graph[targetId] = [];
      graph[targetId].push(page.id);
    }
  }
  return graph;
}

function detectIssues(page, linkGraph, thresholds, ownerInfoMap, override, spaceConfig) {
  const issues = [];
  const dismissedIssues = new Set(override?.dismissedIssues || []);

  if (!dismissedIssues.has('stale') && page.lastModified) {
    const lastModifiedTs = new Date(page.lastModified).getTime();
    const manualVerifiedAt = override?.manualVerifiedAt ?? 0;
    const effectiveLastModified = Math.max(lastModifiedTs, manualVerifiedAt);
    const daysSinceModified = (Date.now() - effectiveLastModified) / (1000 * 60 * 60 * 24);
    if (daysSinceModified > thresholds.staleDays) {
      issues.push({ type: 'stale', detail: `Last modified ${Math.floor(daysSinceModified)} days ago` });
    }
  }

  const isTooNew = page.createdAt && ((Date.now() - new Date(page.createdAt).getTime()) < (thresholds.gracePeriodDays ?? 14) * 86400000);
  const isAreaRoot = spaceConfig.areas?.some((a) => a.rootPageId === page.id) ?? false;

  // orphan = không có incoming link nào trong PARTIAL graph của batch này - tạm chấp nhận
  // false positive (design Phụ lục B câu 3, T5.7.1). completeScan sẽ recompute với graph đầy đủ.
  if (!dismissedIssues.has('orphan') && !isTooNew && !isAreaRoot) {
    const incoming = linkGraph[page.id] || [];
    if (incoming.length === 0) {
      issues.push({ type: 'orphan', detail: 'No incoming links found in this batch (partial graph)' });
    }
  }

  if (!dismissedIssues.has('missingLabels') && !isTooNew) {
    if (page.labelCount === 0) {
      issues.push({ type: 'missingLabels', detail: 'No global labels' });
    }
  }

  if (!dismissedIssues.has('tooShort')) {
    if (page.wordCount < thresholds.minWordCount) {
      issues.push({ type: 'tooShort', detail: `${page.wordCount} words (min ${thresholds.minWordCount})` });
    }
  }

  // ownerDeactivated bị loại bỏ khỏi Issues trong v0.4 để không trừ điểm Health Score.
  // Trạng thái tài khoản của owner được lưu riêng trong metadata.ownerActive để cảnh báo.

  return issues;
}

// Queue consumer cho page-scan-queue. Xử lý 1 batch (tối đa 50 pages): fetch song song,
// tính issues + score, lưu PageHealth, rồi self-chain batch tiếp hoặc gọi completeScan
// (design mục 4.5, T5.1.1-T5.12.1).
export async function handler(event) {
  const { scanId, batchIndex, siteId, spaceId, totalBatches } = event.body;
  const correlationId = `${siteId}_${spaceId}_${scanId}_batch${batchIndex}`;
  const jobKey = scanJobKey(siteId, spaceId, scanId);

  // Retry handling: sau 3 lần fail, đánh dấu ScanJob failed và KHÔNG throw nữa (T5.2.1) -
  // throw sẽ khiến Forge tiếp tục retry, return thường sẽ dừng chain lại.
  if (event.retryContext && event.retryContext.retryCount >= MAX_RETRIES) {
    const job = await kvs.get(jobKey);
    await kvs.set(jobKey, { ...job, status: 'failed', errorMessage: `Batch ${batchIndex} failed after ${MAX_RETRIES} retries` });
    log('error', 'batch failed after max retries - scan marked failed', correlationId);
    return;
  }

  const start = Date.now();
  log('info', 'batch started', correlationId);

  try {
    const scanJob = await kvs.get(jobKey);
    const pageIds = scanJob.batches[String(batchIndex)];

    const [pages, config, pageOverrides] = await Promise.all([
      Promise.all(pageIds.map(fetchPageDetail)),
      getSpaceConfig(siteId, spaceId), // T16.4.1: đọc threshold từ SpaceConfig thay vì hardcode
      Promise.all(pageIds.map((id) => kvs.get(`PageOverride:${siteId}_${spaceId}_${id}`)))
    ]);
    const overridesMap = new Map(pageIds.map((id, index) => [id, pageOverrides[index]]));
    const linkGraph = buildLinkGraph(pages);
    const ownerInfoMap = await buildOwnerInfoMap(pages.map((p) => p.ownerId));

    for (const page of pages) {
      const override = overridesMap.get(page.id);
      const issues = detectIssues(page, linkGraph, config.thresholds, ownerInfoMap, override, config);
      const healthScore = calculateScore(issues);
      const ownerInfo = page.ownerId ? ownerInfoMap.get(page.ownerId) : null;
      await kvs.set(pageHealthKey(siteId, spaceId, page.id), {
        siteId,
        spaceId,
        pageId: page.id,
        title: page.title,
        healthScore,
        issues,
        metadata: {
          lastModified: page.lastModified,
          createdAt: page.createdAt,
          parentId: page.parentId,
          wordCount: page.wordCount,
          incomingLinkCount: (linkGraph[page.id] || []).length,
          labelCount: page.labelCount,
          ownerAccountId: page.ownerId,
          ownerDisplayName: ownerInfo?.displayName ?? null,
          ownerAvatarUrl: ownerInfo?.avatarUrl ?? null,
          ownerActive: ownerInfo?.active ?? null,
          // outgoing links của CHÍNH page này - completeScan cần field này để dựng lại
          // link graph đầy đủ toàn space (design mục 4.5 Option A merge trong completeScan).
          linkTargets: page.linkTargets
        },
        lastScannedAt: Date.now(),
        status: 'active'
      });
    }

    await kvs.set(jobKey, { ...scanJob, currentBatchIndex: batchIndex + 1 });

    const nextBatchIndex = batchIndex + 1;
    if (nextBatchIndex < totalBatches) {
      await scanQueue.push({
        body: { scanId, batchIndex: nextBatchIndex, siteId, spaceId, totalBatches },
        concurrency: { key: `scan-${siteId}_${spaceId}`, limit: 1 }
      });
    } else {
      await completeScan(siteId, spaceId, scanId);
    }

    log('info', 'batch completed', correlationId, { durationMs: Date.now() - start, pagesProcessed: pages.length });
  } catch (err) {
    log('error', 'batch failed', correlationId, { error: err.message });
    throw err; // Queue sẽ retry (tối đa 3 lần theo retryContext check ở trên)
  }
}
