import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

const ADMIN_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function adminCacheKey(siteId, spaceId, accountId) {
  return `AdminCache:${siteId}_${spaceId}_${accountId}`;
}

function extractCursor(next) {
  if (!next) return undefined;
  try {
    return new URL(next, 'https://placeholder.invalid').searchParams.get('cursor') || undefined;
  } catch (e) {
    return undefined;
  }
}

// Queries Confluence Space Permissions API (GET /wiki/api/v2/spaces/{id}/permissions)
// to check if the user has direct 'administer' permission for the space.
async function checkViaSpacePermissionApi(accountId, spaceId) {
  let cursor;
  const limit = 100;

  do {
    const query = new URLSearchParams({ limit: String(limit) });
    if (cursor) query.set('cursor', cursor);

    const res = await api.asApp().requestConfluence(
      route`/wiki/api/v2/spaces/${spaceId}/permissions?${query}`,
      { headers: { Accept: 'application/json' } }
    );

    if (!res.ok) {
      throw new Error(`Failed to fetch space permissions: ${res.status} ${await res.text()}`);
    }

    const { results, _links } = await res.json();
    for (const entry of results || []) {
      if (
        entry.principal?.type === 'user' &&
        entry.principal?.id === accountId &&
        entry.operation?.key === 'administer' &&
        entry.operation?.targetType === 'space'
      ) {
        return true;
      }
    }

    cursor = extractCursor(_links?.next);
  } while (cursor);

  return false;
}

// Checks if user is space admin using KVS cache with 1h TTL
export async function isSpaceAdmin(accountId, siteId, spaceId) {
  if (!accountId || !siteId || !spaceId) return false;

  const cacheKey = adminCacheKey(siteId, spaceId, accountId);
  const cached = await kvs.get(cacheKey);

  // KVS native TTL sẽ tự động làm cho key biến mất/trả về undefined sau khi hết hạn
  if (cached) {
    return cached.isAdmin;
  }

  try {
    const isAdmin = await checkViaSpacePermissionApi(accountId, spaceId);
    // Sử dụng native TTL của Forge KVS để lưu thông tin trong 1 giờ
    await kvs.set(cacheKey, { isAdmin }, {
      ttl: {
        unit: 'HOURS',
        value: 1
      }
    });
    return isAdmin;
  } catch (err) {
    console.error(`Error in isSpaceAdmin for user ${accountId}:`, err);
    // In case of API failure, fall back to false (don't cache failure)
    return false;
  }
}

// Finds the area configured for a given page health record
export function findAreaForPage(pageHealth, spaceConfig) {
  const areaRootPageId = pageHealth?.metadata?.areaRootPageId;
  if (!areaRootPageId || !spaceConfig?.areas) return null;
  return spaceConfig.areas.find(a => a.rootPageId === areaRootPageId) || null;
}

// Performs the 3-tier check (Area Owner OR Space Admin)
export async function checkUserPermission(accountId, siteId, spaceId, pageHealth, spaceConfig) {
  const area = findAreaForPage(pageHealth, spaceConfig);
  if (area && accountId === area.ownerAccountId) {
    return true; // Tier 1: Area Owner
  }
  
  const isAdmin = await isSpaceAdmin(accountId, siteId, spaceId);
  if (isAdmin) {
    return true; // Tier 2: Space Admin
  }

  return false; // Tier 3: Confluence permissions will be checked next via api.asUser()
}
