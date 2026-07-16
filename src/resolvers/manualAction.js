import { kvs } from '@forge/kvs';
import { checkUserPermission } from './permissions';
import { getSpaceConfig } from './spaceConfig';
import { calculateScore } from './scoring';

function pageHealthKey(siteId, spaceId, pageId) {
  return `PageHealth:${siteId}_${spaceId}_${pageId}`;
}

function pageOverrideKey(siteId, spaceId, pageId) {
  return `PageOverride:${siteId}_${spaceId}_${pageId}`;
}

// Recomputes a single page's PageHealth using the current configuration and override,
// and saves it back to the store.
async function reevaluateAndSavePage(siteId, spaceId, pageId, spaceConfig, override) {
  const phKey = pageHealthKey(siteId, spaceId, pageId);
  const page = await kvs.get(phKey);
  if (!page) return null;

  // Re-run the issue checks using cached metadata
  const dismissedIssues = new Set(override?.dismissedIssues || []);
  const incomingLinkCount = page.metadata?.incomingLinkCount ?? 0;
  const isTooNew = page.metadata?.createdAt && (Date.now() - new Date(page.metadata.createdAt).getTime() < (spaceConfig.thresholds?.gracePeriodDays ?? 14) * 86400000);
  const isAreaRoot = spaceConfig.areas?.some((a) => a.rootPageId === page.metadata?.areaRootPageId) ?? false;

  const issues = [];

  // 1. Stale Check
  if (!dismissedIssues.has('stale') && page.metadata?.lastModified) {
    const lastModifiedTs = new Date(page.metadata.lastModified).getTime();
    const manualVerifiedAt = override?.manualVerifiedAt ?? 0;
    const effectiveLastModified = Math.max(lastModifiedTs, manualVerifiedAt);
    const daysSinceModified = (Date.now() - effectiveLastModified) / (1000 * 60 * 60 * 24);
    if (daysSinceModified > spaceConfig.thresholds.staleDays) {
      issues.push({ type: 'stale', detail: `Last modified ${Math.floor(daysSinceModified)} days ago` });
    }
  }

  // 2. Orphan Check
  if (!dismissedIssues.has('orphan') && !isTooNew && !isAreaRoot) {
    if (incomingLinkCount === 0) {
      issues.push({ type: 'orphan', detail: 'No incoming links found (full space graph)' });
    }
  }

  // 3. Duplicate Title Check
  const hadDuplicate = page.issues?.some((i) => i.type === 'duplicateTitle');
  if (!dismissedIssues.has('duplicateTitle') && !isTooNew && hadDuplicate) {
    issues.push({ type: 'duplicateTitle', detail: 'Title similar to another page in this space' });
  }

  // 4. Missing Labels Check
  if (!dismissedIssues.has('missingLabels') && !isTooNew) {
    if ((page.metadata?.labelCount ?? 0) === 0) {
      issues.push({ type: 'missingLabels', detail: 'No global labels' });
    }
  }

  // 5. Too Short Check
  if (!dismissedIssues.has('tooShort')) {
    if ((page.metadata?.wordCount ?? 0) < spaceConfig.thresholds.minWordCount) {
      issues.push({ type: 'tooShort', detail: `${page.metadata.wordCount} words (min ${spaceConfig.thresholds.minWordCount})` });
    }
  }

  // Fetch labelUsageRate from latest ScanHistory to check if we ignore label deduction
  let ignoreLabelDeduction = false;
  try {
    const queryKey = `ScanHistory:${siteId}_${spaceId}_`;
    const results = await kvs.query().where('key', kvs.WhereConditions.beginsWith(queryKey)).limit(10).getMany();
    if (results.results?.length > 0) {
      const latest = results.results.reduce((lat, r) => (r.value.scannedAt > lat.value.scannedAt ? r : lat)).value;
      if (latest.labelUsageRate < 0.10) {
        ignoreLabelDeduction = true;
      }
    }
  } catch (err) {
    console.error('Failed to read ScanHistory for labelUsageRate:', err);
  }

  const healthScore = calculateScore(issues, ignoreLabelDeduction);

  const updatedPage = {
    ...page,
    issues,
    healthScore,
    lastScannedAt: Date.now()
  };

  await kvs.set(phKey, updatedPage);
  return updatedPage;
}

export async function verifyPage(req) {
  const { spaceId, pageId } = req.payload || {};
  const siteId = req.context?.cloudId;
  const accountId = req.context?.accountId;

  if (!spaceId || !pageId) throw new Error('verifyPage: thiếu spaceId/pageId trong payload');
  if (!siteId) throw new Error('verifyPage: thiếu cloudId trong context');

  const spaceConfig = await getSpaceConfig(siteId, spaceId);
  const phKey = pageHealthKey(siteId, spaceId, pageId);
  const pageHealth = await kvs.get(phKey);

  const isAuthorized = await checkUserPermission(accountId, siteId, spaceId, pageHealth, spaceConfig);
  if (!isAuthorized) {
    throw new Error('Chỉ Space Admin hoặc Area Owner của area này mới được phép verify trang này');
  }

  const poKey = pageOverrideKey(siteId, spaceId, pageId);
  const override = (await kvs.get(poKey)) || { manualVerifiedAt: 0, dismissedIssues: [], updatedBy: null };
  
  override.manualVerifiedAt = Date.now();
  override.updatedBy = accountId;

  await kvs.set(poKey, override);

  return reevaluateAndSavePage(siteId, spaceId, pageId, spaceConfig, override);
}

export async function dismissIssue(req) {
  const { spaceId, pageId, issueType, dismiss } = req.payload || {};
  const siteId = req.context?.cloudId;
  const accountId = req.context?.accountId;

  if (!spaceId || !pageId || !issueType) throw new Error('dismissIssue: thiếu spaceId/pageId/issueType trong payload');
  if (!siteId) throw new Error('dismissIssue: thiếu cloudId trong context');

  const spaceConfig = await getSpaceConfig(siteId, spaceId);
  const phKey = pageHealthKey(siteId, spaceId, pageId);
  const pageHealth = await kvs.get(phKey);

  const isAuthorized = await checkUserPermission(accountId, siteId, spaceId, pageHealth, spaceConfig);
  if (!isAuthorized) {
    throw new Error('Chỉ Space Admin hoặc Area Owner của area này mới được phép ẩn cảnh báo trang này');
  }

  const poKey = pageOverrideKey(siteId, spaceId, pageId);
  const override = (await kvs.get(poKey)) || { manualVerifiedAt: 0, dismissedIssues: [], updatedBy: null };

  const dismissedSet = new Set(override.dismissedIssues);
  const dismissVal = dismiss !== false;
  if (dismissVal) {
    dismissedSet.add(issueType);
  } else {
    dismissedSet.delete(issueType);
  }

  override.dismissedIssues = [...dismissedSet];
  override.updatedBy = accountId;

  await kvs.set(poKey, override);

  return reevaluateAndSavePage(siteId, spaceId, pageId, spaceConfig, override);
}
