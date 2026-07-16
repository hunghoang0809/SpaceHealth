import { kvs, WhereConditions } from '@forge/kvs';

const QUERY_LIMIT = 100;

// Đọc toàn bộ PageHealth của 1 space, paginate qua cursor vì kvs.query() giới hạn tối đa
// 100 kết quả/lần (design mục 4.4). Dùng chung bởi completeScan và getDashboardData.
// Trả về danh sách { key, value }.
export async function listAllPageHealth(siteId, spaceId) {
  const all = [];
  let cursor;
  do {
    let query = kvs
      .query()
      .where('key', WhereConditions.beginsWith(`PageHealth:${siteId}_${spaceId}_`))
      .limit(QUERY_LIMIT);
    if (cursor) query = query.cursor(cursor);

    const { results, nextCursor } = await query.getMany();
    all.push(...results);
    cursor = nextCursor;
  } while (cursor);
  return all;
}

// Đọc toàn bộ ScanHistory của 1 space (dùng chung bởi getLatestScanHistory và cleanup S10.2).
export async function listAllScanHistory(siteId, spaceId) {
  const all = [];
  let cursor;
  do {
    let query = kvs
      .query()
      .where('key', WhereConditions.beginsWith(`ScanHistory:${siteId}_${spaceId}_`))
      .limit(QUERY_LIMIT);
    if (cursor) query = query.cursor(cursor);

    const { results, nextCursor } = await query.getMany();
    all.push(...results);
    cursor = nextCursor;
  } while (cursor);
  return all;
}

// Trả về record ScanHistory mới nhất theo scannedAt. kvs.query() cơ bản không hỗ trợ sort -
// phải fetch hết rồi reduce trong memory (design mục 4.4, T7.1.1).
export async function getLatestScanHistory(siteId, spaceId) {
  const all = await listAllScanHistory(siteId, spaceId);
  if (all.length === 0) return null;
  return all.reduce((latest, r) => (r.value.scannedAt > latest.value.scannedAt ? r : latest)).value;
}
