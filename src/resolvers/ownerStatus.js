import api, { route } from '@forge/api';

// GET /wiki/rest/api/user?accountId= (v1 - chưa có v2 tương đương, design mục 4.8 API 4).
// LƯU Ý: response thật dùng field 'active' (boolean), không phải 'accountStatus' (string)
// như design doc mô tả - verify qua forge lint/runtime thật, fallback đọc cả 2 field.
async function fetchOwnerInfo(accountId) {
  const res = await api.asApp().requestConfluence(route`/wiki/rest/api/user?accountId=${accountId}`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`fetch user ${accountId} failed: ${res.status}`);

  const json = await res.json();
  const active = typeof json.active === 'boolean' ? json.active : json.accountStatus === 'active';
  return {
    active,
    displayName: json.displayName ?? null,
    avatarUrl: json.profilePicture?.path ?? null
  };
}

// Cache theo accountId trong phạm vi 1 batch để tránh gọi lặp khi nhiều page cùng owner
// (design T11.1.1). Lookup fail (VD user bị xoá hẳn) không được làm cả batch fail - coi
// như active để không flag oan, page vẫn có issues khác được tính bình thường.
export async function buildOwnerInfoMap(ownerIds) {
  const uniqueIds = [...new Set(ownerIds.filter(Boolean))];
  const entries = await Promise.all(
    uniqueIds.map(async (id) => {
      try {
        return [id, await fetchOwnerInfo(id)];
      } catch (err) {
        return [id, { active: true, displayName: null, avatarUrl: null, lookupFailed: true }];
      }
    })
  );
  return new Map(entries);
}
