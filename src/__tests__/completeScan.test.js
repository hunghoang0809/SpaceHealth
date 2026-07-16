const mockKvsGet = jest.fn();
const mockKvsSet = jest.fn();
const mockKvsDelete = jest.fn();

function makeQueryBuilder(getItems) {
  // Giả lập chuỗi query().where().limit().cursor().getMany() của @forge/kvs (immutable Query):
  // phân biệt PageHealth vs ScanHistory theo prefix trong where(), VÀ vẫn phân trang thật
  // (tối đa 100/lần) để giữ đúng test pagination gốc.
  const builder = {
    prefix: undefined,
    cursorValue: undefined,
    where(_field, prefix) {
      builder.prefix = prefix;
      return builder;
    },
    limit: () => builder,
    cursor(c) {
      builder.cursorValue = c;
      return builder;
    },
    getMany: async () => {
      const items = getItems(builder.prefix);
      const startIndex = builder.cursorValue ? Number(builder.cursorValue) : 0;
      const slice = items.slice(startIndex, startIndex + 100);
      const nextIndex = startIndex + 100;
      return { results: slice, nextCursor: nextIndex < items.length ? String(nextIndex) : undefined };
    }
  };
  return builder;
}

jest.mock('@forge/kvs', () => ({
  __esModule: true,
  kvs: { get: mockKvsGet, set: mockKvsSet, delete: mockKvsDelete, query: jest.fn() },
  WhereConditions: { beginsWith: (v) => v }
}));

const { kvs } = require('@forge/kvs');
const { completeScan } = require('../resolvers/completeScan');

function pageHealthRecord(id, { status = 'active', issues = [], linkTargets = [], healthScore = 100, title } = {}) {
  return {
    key: `PageHealth:site-1_space-1_${id}`,
    value: {
      siteId: 'site-1',
      spaceId: 'space-1',
      pageId: id,
      title: title ?? `Page ${id}`,
      healthScore,
      issues,
      metadata: { 
        linkTargets, 
        incomingLinkCount: 0,
        createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
      },
      status
    }
  };
}

let pageHealthItems = [];
let scanHistoryItems = []; // mặc định rỗng = first scan, không có baseline để tính delta

function setPageHealth(pages) {
  pageHealthItems = pages;
  kvs.query.mockImplementation(() =>
    makeQueryBuilder((prefix) => (prefix.startsWith('PageHealth:') ? pageHealthItems : scanHistoryItems))
  );
}

function scanHistoryRecord(scannedAt, { spaceHealthScore = 100, pageIssues = {} } = {}) {
  return { key: `ScanHistory:site-1_space-1_${scannedAt}`, value: { scannedAt, spaceHealthScore, pageIssues } };
}

beforeEach(() => {
  mockKvsGet.mockReset();
  mockKvsSet.mockReset();
  mockKvsDelete.mockReset();
  kvs.query.mockReset();
  pageHealthItems = [];
  scanHistoryItems = [];
  // Phân biệt theo key: ScanJob trả job đang running, SpaceConfig trả undefined (dùng default
  // thresholds) - tránh 2 loại key khác nhau vô tình dùng chung 1 mockResolvedValue.
  mockKvsGet.mockImplementation(async (key) => {
    if (key.startsWith('ScanJob:')) return { scanId: 'scan-1', status: 'running' };
    return undefined;
  });
});

describe('completeScan', () => {
  test('tính Space Health Score = average healthScore các page active', async () => {
    const pages = [
      pageHealthRecord('1', { linkTargets: ['2'] }), // không issue -> score 100
      pageHealthRecord('2', { issues: [{ type: 'stale' }], linkTargets: ['1'] }) // stale -20 -> score 80
    ];
    setPageHealth(pages);

    const result = await completeScan('site-1', 'space-1', 'scan-1');

    expect(result.spaceHealthScore).toBe(90); // avg(100, 80) - cả 2 đều có incoming link nên không bị trừ orphan
  });

  test('recompute orphan với link graph đầy đủ: page có incoming link thật thì bỏ flag orphan cũ', async () => {
    const pages = [
      pageHealthRecord('1', { issues: [{ type: 'orphan', detail: 'partial' }], linkTargets: ['2'] }),
      pageHealthRecord('2', { linkTargets: ['1'] })
    ];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    const page1Update = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_1')[1];
    expect(page1Update.issues.map((i) => i.type)).not.toContain('orphan');
    expect(page1Update.metadata.incomingLinkCount).toBe(1);
  });

  test('page thực sự không có incoming link nào thì vẫn giữ/flag orphan', async () => {
    const pages = [pageHealthRecord('1', { linkTargets: [] })];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    const page1Update = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_1')[1];
    expect(page1Update.issues.map((i) => i.type)).toContain('orphan');
  });

  test('lưu ScanHistory với issueBreakdown và delta rỗng (Phase 1 chưa có scan trước)', async () => {
    const pages = [pageHealthRecord('1', { issues: [{ type: 'missingLabels' }], linkTargets: ['1'] })];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    const historyCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('ScanHistory:'));
    expect(historyCall[1]).toEqual(
      expect.objectContaining({
        status: 'success',
        pagesScanned: 1,
        delta: null,
        issueBreakdown: expect.objectContaining({ missingLabels: 1 })
      })
    );
  });

  test('đóng ScanJob với status success', async () => {
    setPageHealth([]);

    await completeScan('site-1', 'space-1', 'scan-1');

    expect(mockKvsSet).toHaveBeenCalledWith(
      'ScanJob:site-1_space-1_scan-1',
      expect.objectContaining({ status: 'success' })
    );
  });

  test('flag duplicateTitle cho cả 2 page có title tương tự nhau (similarity > 0.85)', async () => {
    const pages = [
      pageHealthRecord('1', { title: 'Setup Guide v1', linkTargets: ['2'] }),
      pageHealthRecord('2', { title: 'Setup Guide v2', linkTargets: ['1'] })
    ];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    const page1Update = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_1')[1];
    const page2Update = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_2')[1];
    expect(page1Update.issues.map((i) => i.type)).toContain('duplicateTitle');
    expect(page2Update.issues.map((i) => i.type)).toContain('duplicateTitle');
  });

  test('không flag duplicateTitle khi title khác biệt rõ ràng', async () => {
    const pages = [
      pageHealthRecord('1', { title: 'API Docs', linkTargets: ['2'] }),
      pageHealthRecord('2', { title: 'Meeting Notes', linkTargets: ['1'] })
    ];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    const page1Update = mockKvsSet.mock.calls.find(([key]) => key === 'PageHealth:site-1_space-1_1')[1];
    expect(page1Update.issues.map((i) => i.type)).not.toContain('duplicateTitle');
  });

  test('pagination: 150 pages chia 2 vòng query (100 + 50)', async () => {
    const pages = Array.from({ length: 150 }, (_, i) => pageHealthRecord(String(i), { linkTargets: [] }));
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    // 150 pages active -> 150 lần kvs.set PageHealth + 1 lần ScanHistory + 1 lần ScanJob
    const pageHealthSets = mockKvsSet.mock.calls.filter(([key]) => key.startsWith('PageHealth:'));
    expect(pageHealthSets).toHaveLength(150);
  });

  test('scan thứ 2: page mới bị stale -> newIssues.stale = 1, scoreDelta tính đúng', async () => {
    scanHistoryItems = [scanHistoryRecord(1000, { spaceHealthScore: 100, pageIssues: {} })];
    const pages = [pageHealthRecord('1', { issues: [{ type: 'stale' }], linkTargets: ['1'] })];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-2');

    const historyCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('ScanHistory:'));
    expect(historyCall[1].delta.newIssues.stale).toBe(1);
    expect(historyCall[1].scoreDelta).toBe(historyCall[1].spaceHealthScore - 100);
  });

  test('scan thứ 2: page hết stale -> resolvedIssues.stale = 1', async () => {
    scanHistoryItems = [scanHistoryRecord(1000, { pageIssues: { 1: { types: ['stale'], weeksUnresolved: { stale: 1 } } } })];
    const pages = [pageHealthRecord('1', { issues: [], linkTargets: ['1'] })];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-2');

    const historyCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('ScanHistory:'));
    expect(historyCall[1].delta.resolvedIssues.stale).toBe(1);
  });

  test('lưu pageIssues snapshot vào ScanHistory mới cho lần scan sau dùng', async () => {
    const pages = [pageHealthRecord('1', { issues: [{ type: 'stale' }], linkTargets: ['1'] })];
    setPageHealth(pages);

    await completeScan('site-1', 'space-1', 'scan-1');

    const historyCall = mockKvsSet.mock.calls.find(([key]) => key.startsWith('ScanHistory:'));
    expect(historyCall[1].pageIssues['1'].types).toEqual(['stale']);
  });
});
