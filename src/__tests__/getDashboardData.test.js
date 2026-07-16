const mockKvsGet = jest.fn();

function makeQueryBuilder(getItems) {
  const builder = {
    prefix: undefined,
    where(_field, prefix) {
      builder.prefix = prefix;
      return builder;
    },
    limit: () => builder,
    cursor: () => builder,
    getMany: async () => ({ results: getItems(builder.prefix), nextCursor: undefined })
  };
  return builder;
}

let pageHealthItems = [];
let scanHistoryItems = [];

jest.mock('@forge/kvs', () => ({
  __esModule: true,
  kvs: {
    get: mockKvsGet,
    query: jest.fn()
  },
  WhereConditions: { beginsWith: (v) => v }
}));

const mockTriggerScan = jest.fn();
jest.mock('../resolvers/triggerScan', () => ({
  __esModule: true,
  handler: mockTriggerScan
}));

const { kvs } = require('@forge/kvs');
const { handler: getDashboardData } = require('../resolvers/getDashboardData');

function req(spaceId = 'space-1', cloudId = 'site-1') {
  return { payload: { spaceId }, context: { cloudId } };
}

beforeEach(() => {
  mockKvsGet.mockReset();
  mockTriggerScan.mockReset();
  mockTriggerScan.mockResolvedValue(undefined);
  pageHealthItems = [];
  scanHistoryItems = [];
  mockKvsGet.mockResolvedValue(undefined); // mặc định: không có scan nào đang chạy

  kvs.query.mockImplementation(() =>
    makeQueryBuilder((prefix) => (prefix.startsWith('PageHealth:') ? pageHealthItems : scanHistoryItems))
  );
});

function pageHealthResult(id, { issues = [], healthScore = 100 } = {}) {
  return { key: `PageHealth:site-1_space-1_${id}`, value: { pageId: id, title: `P${id}`, healthScore, issues } };
}

function scanHistoryResult(scannedAt, { spaceHealthScore = 90, scoreDelta = null, delta = null } = {}) {
  return { key: `ScanHistory:site-1_space-1_${scannedAt}`, value: { scannedAt, spaceHealthScore, scoreDelta, delta } };
}

describe('getDashboardData', () => {
  test('data cũ < 24h -> trả data hiện có, không trigger scan', async () => {
    pageHealthItems = [pageHealthResult('1')];
    const recentScannedAt = Date.now() - 60 * 1000; // 1 phút trước
    scanHistoryItems = [scanHistoryResult(recentScannedAt)];

    const result = await getDashboardData(req());

    expect(result.scanStatus).toBe('idle');
    expect(result.scannedAt).toBe(recentScannedAt);
    expect(mockTriggerScan).not.toHaveBeenCalled();
  });

  test('data > 24h -> trả data cũ + trigger scan background, không await lỗi throw ra ngoài', async () => {
    pageHealthItems = [pageHealthResult('1')];
    const oldScannedAt = Date.now() - 25 * 60 * 60 * 1000; // 25 giờ trước
    scanHistoryItems = [scanHistoryResult(oldScannedAt)];

    const result = await getDashboardData(req());

    expect(result.scanStatus).toBe('running');
    expect(result.pages).toHaveLength(1); // vẫn trả data cũ ngay, không đợi scan xong
    expect(mockTriggerScan).toHaveBeenCalledWith({ payload: { spaceId: 'space-1' }, context: { cloudId: 'site-1' } });
  });

  test('chưa scan lần nào (không có ScanHistory) -> coi như stale, trigger scan', async () => {
    pageHealthItems = [];
    scanHistoryItems = [];

    const result = await getDashboardData(req());

    expect(result.scannedAt).toBeNull();
    expect(result.scanStatus).toBe('running');
    expect(mockTriggerScan).toHaveBeenCalledTimes(1);
  });

  test('đã có scan đang running -> không trigger thêm (double-scan protection)', async () => {
    const oldScannedAt = Date.now() - 25 * 60 * 60 * 1000;
    scanHistoryItems = [scanHistoryResult(oldScannedAt)];
    mockKvsGet.mockResolvedValueOnce('scan-x').mockResolvedValueOnce({ status: 'running' });

    const result = await getDashboardData(req());

    expect(result.scanStatus).toBe('running');
    expect(result.scanId).toBe('scan-x'); // đã có scanId thật -> frontend poll được progress chi tiết
    expect(mockTriggerScan).not.toHaveBeenCalled();
  });

  test('vừa auto-trigger scan mới trong chính lệnh gọi này -> scanId null (chưa await xong)', async () => {
    const oldScannedAt = Date.now() - 25 * 60 * 60 * 1000;
    scanHistoryItems = [scanHistoryResult(oldScannedAt)];

    const result = await getDashboardData(req());

    expect(result.scanId).toBeNull();
  });

  test('trả delta từ ScanHistory mới nhất (S7.2, T19.1.1)', async () => {
    const delta = { newIssues: { stale: 2 }, resolvedIssues: { orphan: 1 }, persistentPages: [] };
    scanHistoryItems = [scanHistoryResult(Date.now(), { delta })];

    const result = await getDashboardData(req());

    expect(result.delta).toEqual(delta);
  });

  test('delta null khi chưa có ScanHistory (scan đầu tiên)', async () => {
    scanHistoryItems = [];

    const result = await getDashboardData(req());

    expect(result.delta).toBeNull();
  });

  test('tính issueBreakdown đúng từ pages hiện có', async () => {
    pageHealthItems = [
      pageHealthResult('1', { issues: [{ type: 'stale' }] }),
      pageHealthResult('2', { issues: [{ type: 'stale' }, { type: 'orphan' }] })
    ];
    scanHistoryItems = [scanHistoryResult(Date.now())];

    const result = await getDashboardData(req());

    expect(result.issueBreakdown).toEqual(
      expect.objectContaining({ stale: 2, orphan: 1, missingLabels: 0 })
    );
  });
});
