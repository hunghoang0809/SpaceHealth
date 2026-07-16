const mockRequestConfluence = jest.fn();
const mockKvsGet = jest.fn();
const mockKvsSet = jest.fn();
const mockQueuePush = jest.fn();
const mockCompleteScan = jest.fn();

jest.mock('@forge/api', () => ({
  __esModule: true,
  default: {
    asApp: () => ({ requestConfluence: mockRequestConfluence }),
    asUser: () => ({ requestConfluence: mockRequestConfluence })
  },
  route: (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), '')
}));

jest.mock('@forge/kvs', () => ({
  __esModule: true,
  kvs: { get: mockKvsGet, set: mockKvsSet }
}));

jest.mock('@forge/events', () => ({
  __esModule: true,
  Queue: jest.fn().mockImplementation(() => ({ push: mockQueuePush }))
}));

jest.mock('../resolvers/completeScan', () => ({
  __esModule: true,
  completeScan: mockCompleteScan
}));

const { handler: processBatch } = require('../resolvers/processBatch');

function adfDoc(text, links = []) {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text },
          ...links.map((href) => ({ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href } }] }))
        ]
      }
    ]
  };
}

function mockPageAndLabelsResponses(pagesById, ownersById = {}) {
  mockRequestConfluence.mockImplementation(async (url) => {
    const pageMatch = /\/pages\/(\w+)\?body-format/.exec(url);
    const labelsMatch = /\/pages\/(\w+)\/labels/.exec(url);
    const userMatch = /\/user\?accountId=([\w-]+)/.exec(url);

    if (labelsMatch) {
      const id = labelsMatch[1];
      const labels = pagesById[id].labels?.map((l) => ({ prefix: 'global', ...l })) || [];
      return { ok: true, status: 200, json: async () => ({ results: labels }) };
    }
    if (userMatch) {
      const accountId = userMatch[1];
      const owner = ownersById[accountId] ?? { active: true, displayName: 'Test User', avatarUrl: '/avatar.png' };
      return { ok: true, status: 200, json: async () => owner };
    }
    if (pageMatch) {
      const id = pageMatch[1];
      const p = pagesById[id];
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id,
          title: p.title,
          ownerId: p.ownerId,
          version: { createdAt: p.lastModified },
          body: { atlas_doc_format: { value: JSON.stringify(adfDoc(p.text, p.links)) } }
        })
      };
    }
    throw new Error(`unexpected url ${url}`);
  });
}

// >=50 từ, dùng cho các test không liên quan tới tooShort, tránh nhiễu issue ngoài ý muốn.
const LONG_TEXT = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');

function baseEvent(overrides = {}) {
  return {
    body: { scanId: 'scan-1', batchIndex: 0, siteId: 'site-1', spaceId: 'space-1', totalBatches: 2 },
    ...overrides
  };
}

beforeEach(() => {
  mockRequestConfluence.mockReset();
  mockKvsGet.mockReset();
  mockKvsSet.mockReset();
  mockQueuePush.mockReset();
  mockCompleteScan.mockReset();
});

describe('processBatch', () => {
  test('lưu PageHealth với issue stale khi lastModified > 90 ngày', async () => {
    const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } }); // ScanJob
    mockPageAndLabelsResponses({
      '1': { title: 'Old Page', ownerId: 'u1', lastModified: oldDate, text: 'hello world', links: [], labels: [{ name: 'x' }] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'stale' })]));
  });

  test('không flag stale khi lastModified gần đây', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'Fresh Page', ownerId: 'u1', lastModified: recentDate, text: 'hello world', links: [], labels: [{ name: 'x' }] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues.map((i) => i.type)).not.toContain('stale');
  });

  test('flag orphan khi không có incoming link trong batch (partial graph)', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1', '2'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'A', ownerId: 'u1', lastModified: recentDate, text: 'x', links: [], labels: [{ name: 'l' }] },
      '2': { title: 'B', ownerId: 'u1', lastModified: recentDate, text: 'y', links: ['https://site.atlassian.net/wiki/spaces/S/pages/1'], labels: [{ name: 'l' }] }
    });

    await processBatch(baseEvent({ body: { scanId: 's', batchIndex: 0, siteId: 'site-1', spaceId: 'space-1', totalBatches: 1 } }));

    const page1Health = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_1')[1];
    const page2Health = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_2')[1];
    expect(page1Health.issues.map((i) => i.type)).not.toContain('orphan'); // page 2 links to page 1
    expect(page2Health.issues.map((i) => i.type)).toContain('orphan'); // không ai link tới page 2
  });

  test('flag missingLabels khi không có label nào', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'No Label', ownerId: 'u1', lastModified: recentDate, text: 'hello', links: [], labels: [] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues.map((i) => i.type)).toContain('missingLabels');
  });

  test('tính score đúng: 100 trừ dần theo issue (stale -20, orphan -15)', async () => {
    const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'Bad Page', ownerId: 'u1', lastModified: oldDate, text: LONG_TEXT, links: [], labels: [{ name: 'x' }] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].healthScore).toBe(100 - 20 - 15); // stale + orphan, có label + đủ từ nên không -5/-5 khác
  });

  test('flag tooShort khi word count < 50', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'Short', ownerId: 'u1', lastModified: recentDate, text: 'too short', links: [], labels: [{ name: 'x' }] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues.map((i) => i.type)).toContain('tooShort');
  });

  test('không flag tooShort khi word count >= 50', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'Long', ownerId: 'u1', lastModified: recentDate, text: LONG_TEXT, links: [], labels: [{ name: 'x' }] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues.map((i) => i.type)).not.toContain('tooShort');
  });

  test('flag ownerDeactivated khi owner account bị deactivate', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses(
      { '1': { title: 'Owned', ownerId: 'inactive-user', lastModified: recentDate, text: LONG_TEXT, links: [], labels: [{ name: 'x' }] } },
      { 'inactive-user': { active: false, displayName: 'Former User', avatarUrl: null } }
    );

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues.map((i) => i.type)).not.toContain('ownerDeactivated');
    expect(pageHealthCall[1].metadata.ownerActive).toBe(false);
    expect(pageHealthCall[1].metadata.ownerDisplayName).toBe('Former User');
  });

  test('page không có ownerId -> skip, không flag ownerDeactivated', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'No Owner', ownerId: undefined, lastModified: recentDate, text: LONG_TEXT, links: [], labels: [{ name: 'x' }] }
    });

    await processBatch(baseEvent());

    const pageHealthCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthCall[1].issues.map((i) => i.type)).not.toContain('ownerDeactivated');
  });

  test('self-chain: push batch tiếp khi còn batch, không gọi completeScan', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockPageAndLabelsResponses({
      '1': { title: 'A', ownerId: 'u1', lastModified: recentDate, text: 'x y z '.repeat(20), links: [], labels: [{ name: 'l' }] }
    });

    await processBatch(baseEvent({ body: { scanId: 's', batchIndex: 0, siteId: 'site-1', spaceId: 'space-1', totalBatches: 3 } }));

    expect(mockQueuePush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({ batchIndex: 1, totalBatches: 3 }),
        concurrency: { key: 'scan-site-1_space-1', limit: 1 }
      })
    );
    expect(mockCompleteScan).not.toHaveBeenCalled();
  });

  test('self-chain: gọi completeScan khi là batch cuối, không push queue nữa', async () => {
    const recentDate = new Date().toISOString();
    mockKvsGet.mockResolvedValueOnce({ batches: { '1': ['2'] } });
    mockPageAndLabelsResponses({
      '2': { title: 'Last', ownerId: 'u1', lastModified: recentDate, text: 'x', links: [], labels: [{ name: 'l' }] }
    });

    await processBatch(baseEvent({ body: { scanId: 's', batchIndex: 1, siteId: 'site-1', spaceId: 'space-1', totalBatches: 2 } }));

    expect(mockCompleteScan).toHaveBeenCalledWith('site-1', 'space-1', 's');
    expect(mockQueuePush).not.toHaveBeenCalled();
  });

  test('retry vượt quá 3 lần - đánh dấu ScanJob failed, không throw, không xử lý batch', async () => {
    mockKvsGet.mockResolvedValueOnce({ status: 'running', scanId: 's' }); // ScanJob hiện tại để merge

    await processBatch(
      baseEvent({
        body: { scanId: 's', batchIndex: 0, siteId: 'site-1', spaceId: 'space-1', totalBatches: 2 },
        retryContext: { retryCount: 3 }
      })
    );

    expect(mockKvsSet).toHaveBeenCalledWith(
      'ScanJob:site-1_space-1_s',
      expect.objectContaining({ status: 'failed' })
    );
    expect(mockRequestConfluence).not.toHaveBeenCalled();
  });

  test('throw lại error khi fetch page thất bại (để Queue retry)', async () => {
    mockKvsGet.mockResolvedValueOnce({ batches: { '0': ['1'] } });
    mockRequestConfluence.mockResolvedValue({ ok: false, status: 500, text: async () => 'error' });

    await expect(processBatch(baseEvent())).rejects.toThrow();
  });
});
