import { kvs, WhereConditions } from '@forge/kvs';
import { isSpaceAdmin } from './permissions';

export const DEFAULT_THRESHOLDS = { staleDays: 90, minWordCount: 50, duplicateSimilarity: 0.85, gracePeriodDays: 14 };
// v0.6: thêm perAreaDigest (toggle gửi email riêng theo area) + areaRecipients (map
// rootPageId -> email thủ công) - xem design mục 3.6/3.7/4.4.
const DEFAULT_DIGEST_CONFIG = { enabled: false, recipients: [], perAreaDigest: false, areaRecipients: {} };
const QUERY_LIMIT = 100;

function spaceConfigKey(siteId, spaceId) {
  return `SpaceConfig:${siteId}_${spaceId}`;
}

function withDefaults(siteId, spaceId, config) {
  if (!config) {
    return { siteId, spaceId, thresholds: DEFAULT_THRESHOLDS, digestConfig: DEFAULT_DIGEST_CONFIG, areas: [] };
  }
  return {
    ...config,
    thresholds: { ...DEFAULT_THRESHOLDS, ...config.thresholds },
    digestConfig: { ...DEFAULT_DIGEST_CONFIG, ...config.digestConfig },
    areas: config.areas ?? []
  };
}

// Đọc SpaceConfig, trả defaults nếu chưa từng config (T16.2.1). Export riêng để
// processBatch/completeScan gọi trực tiếp (không qua invoke - đó là dành cho frontend).
export async function getSpaceConfig(siteId, spaceId) {
  const config = await kvs.get(spaceConfigKey(siteId, spaceId));
  return withDefaults(siteId, spaceId, config);
}

// Liệt kê TẤT CẢ SpaceConfig đã lưu, dùng bởi sendWeeklyDigest (scheduled trigger chạy ở
// mức app, không có siteId/spaceId cố định sẵn - phải tự enumerate qua prefix key, design
// mục 3.5 Flow 3 v0.6).
export async function listAllSpaceConfigs() {
  const all = [];
  let cursor;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith('SpaceConfig:')).limit(QUERY_LIMIT);
    if (cursor) query = query.cursor(cursor);
    const { results, nextCursor } = await query.getMany();
    all.push(...results);
    cursor = nextCursor;
  } while (cursor);

  return all.map(({ key, value }) => {
    const [siteId, spaceId] = key.replace('SpaceConfig:', '').split('_');
    return withDefaults(siteId, spaceId, value);
  });
}

// Resolver getAdminConfig({ spaceId }) cho frontend Space Settings.
export async function getAdminConfig(req) {
  const { spaceId } = req.payload || {};
  const siteId = req.context?.cloudId;
  const accountId = req.context?.accountId;
  if (!spaceId) throw new Error('getAdminConfig: thiếu spaceId trong payload');
  if (!siteId) throw new Error('getAdminConfig: thiếu cloudId trong context');

  const adminCheck = await isSpaceAdmin(accountId, siteId, spaceId);
  if (!adminCheck) {
    throw new Error('Unauthorized');
  }

  return getSpaceConfig(siteId, spaceId);
}

// Resolver updateConfig({ spaceId, thresholds?, digestConfig?, areas? }) - merge partial update,
// KHÔNG ghi đè toàn bộ (T16.3.1).
export async function updateConfig(req) {
  const { spaceId, thresholds, digestConfig, areas } = req.payload || {};
  const siteId = req.context?.cloudId;
  const accountId = req.context?.accountId;
  if (!spaceId) throw new Error('updateConfig: thiếu spaceId trong payload');
  if (!siteId) throw new Error('updateConfig: thiếu cloudId trong context');

  const adminCheck = await isSpaceAdmin(accountId, siteId, spaceId);
  if (!adminCheck) {
    throw new Error('Unauthorized');
  }

  const current = await getSpaceConfig(siteId, spaceId);
  const now = Date.now();
  const updated = {
    siteId,
    spaceId,
    thresholds: { ...current.thresholds, ...thresholds },
    digestConfig: { ...current.digestConfig, ...digestConfig },
    areas: areas !== undefined ? areas : current.areas,
    createdAt: current.createdAt ?? now,
    updatedAt: now
  };

  await kvs.set(spaceConfigKey(siteId, spaceId), updated);
  return updated;
}
