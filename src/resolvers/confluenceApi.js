import api, { route } from '@forge/api';

const PAGE_LIMIT = 250;

// GET /wiki/api/v2/spaces/{spaceId}/pages - liệt kê toàn bộ page active của 1 space,
// loop theo cursor vì response giới hạn tối đa 250 page/request (design mục 4.8 API 1).
// Dùng asApp() vì scan engine chạy trong queue consumer, không có user context cố định.
export async function listAllPages(spaceId) {
  const pages = [];
  let cursor;

  do {
    const query = new URLSearchParams({ limit: String(PAGE_LIMIT), status: 'current' });
    if (cursor) query.set('cursor', cursor);

    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/spaces/${spaceId}/pages?${query}`, {
        headers: { Accept: 'application/json' }
      });

    if (!res.ok) {
      throw new Error(`listAllPages failed: ${res.status} ${await res.text()}`);
    }

    const { results, _links } = await res.json();
    for (const page of results) {
      pages.push({
        id: page.id,
        title: page.title,
        status: page.status,
        ownerId: page.ownerId,
        // version.createdAt = thời điểm version hiện tại được save = lastModified thật,
        // KHÔNG phải ngày tạo page (design mục 4.8 lưu ý quan trọng).
        lastModified: page.version?.createdAt,
        parentId: page.parentId
      });
    }

    cursor = extractCursor(_links?.next);
  } while (cursor);

  return pages;
}

function extractCursor(next) {
  if (!next) return undefined;
  return new URL(next, 'https://placeholder.invalid').searchParams.get('cursor') || undefined;
}
