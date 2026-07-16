const mockRequestConfluence = jest.fn();

jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asApp: () => ({ requestConfluence: mockRequestConfluence }) },
  route: (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), '')
}));

const { listAllPages } = require('../resolvers/confluenceApi');
const requestConfluence = mockRequestConfluence;

function jsonResponse(body) {
  return { ok: true, status: 200, json: async () => body };
}

beforeEach(() => {
  requestConfluence.mockReset();
});

describe('listAllPages', () => {
  test('trả đủ pages khi response không cần phân trang (1 trang kết quả)', async () => {
    requestConfluence.mockResolvedValueOnce(
      jsonResponse({
        results: [
          { id: '1', title: 'Page A', status: 'current', ownerId: 'u1', version: { createdAt: '2026-01-01T00:00:00Z' }, parentId: null },
          { id: '2', title: 'Page B', status: 'current', ownerId: 'u2', version: { createdAt: '2026-02-01T00:00:00Z' }, parentId: '1' },
          { id: '3', title: 'Page C', status: 'current', ownerId: 'u1', version: { createdAt: '2026-03-01T00:00:00Z' }, parentId: '1' }
        ],
        _links: {}
      })
    );

    const pages = await listAllPages('space-123');

    expect(requestConfluence).toHaveBeenCalledTimes(1);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toEqual({
      id: '1',
      title: 'Page A',
      status: 'current',
      ownerId: 'u1',
      lastModified: '2026-01-01T00:00:00Z',
      parentId: null
    });
  });

  test('loop qua nhiều trang khi response có _links.next (cursor)', async () => {
    requestConfluence
      .mockResolvedValueOnce(
        jsonResponse({
          results: [{ id: '1', title: 'Page A', status: 'current', ownerId: 'u1', version: { createdAt: '2026-01-01T00:00:00Z' } }],
          _links: { next: '/wiki/api/v2/spaces/space-123/pages?cursor=abc123&limit=250' }
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          results: [{ id: '2', title: 'Page B', status: 'current', ownerId: 'u2', version: { createdAt: '2026-02-01T00:00:00Z' } }],
          _links: {}
        })
      );

    const pages = await listAllPages('space-123');

    expect(requestConfluence).toHaveBeenCalledTimes(2);
    expect(requestConfluence.mock.calls[1][0]).toContain('cursor=abc123');
    expect(pages.map((p) => p.id)).toEqual(['1', '2']);
  });

  test('throw error khi response không ok', async () => {
    requestConfluence.mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'server error' });

    await expect(listAllPages('space-123')).rejects.toThrow('listAllPages failed: 500');
  });
});
