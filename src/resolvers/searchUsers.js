import api, { route } from '@forge/api';

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 8;

// Resolver searchUsers({ query }) - dùng cho account picker typeahead ở BulkActionBar
// (nâng cấp T14.1.1, thay ô nhập accountId thủ công). Confluence có endpoint tìm user
// riêng /wiki/rest/api/search/user (CQL field user.fullname), khác /wiki/rest/api/search
// vốn không còn hỗ trợ tìm theo user từ 2020 (GDPR deprecation).
export async function handler(req) {
  const { query } = req.payload || {};
  const trimmed = (query ?? '').trim();
  if (trimmed.length < MIN_QUERY_LENGTH) return { users: [] };

  // Bỏ dấu " để tránh phá cú pháp CQL (query nằm trong chuỗi user.fullname ~ "...").
  const safeQuery = trimmed.replace(/"/g, '');
  const cql = `user.fullname ~ "${safeQuery}"`;

  const res = await api.asApp().requestConfluence(route`/wiki/rest/api/search/user?cql=${cql}&limit=${MAX_RESULTS}`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`searchUsers failed: ${res.status} ${await res.text()}`);

  const json = await res.json();
  const users = (json.results ?? [])
    .map((r) => ({
      accountId: r.user?.accountId,
      displayName: r.user?.displayName,
      avatarUrl: r.user?.profilePicture?.path
    }))
    .filter((u) => u.accountId);

  return { users };
}
