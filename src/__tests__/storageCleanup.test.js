const mockKvsDelete = jest.fn();

function makeQueryBuilder(items) {
  const builder = {
    where: () => builder,
    limit: () => builder,
    cursor: () => builder,
    getMany: async () => ({ results: items, nextCursor: undefined })
  };
  return builder;
}

let scanHistoryItems = [];

jest.mock('@forge/kvs', () => ({
  __esModule: true,
  kvs: { delete: mockKvsDelete, query: jest.fn() },
  WhereConditions: { beginsWith: (v) => v }
}));

const { kvs } = require('@forge/kvs');
const { cleanupOldScanHistory } = require('../resolvers/storageCleanup');

function historyRecord(scannedAt) {
  return { key: `ScanHistory:site-1_space-1_${scannedAt}`, value: { scannedAt } };
}

beforeEach(() => {
  mockKvsDelete.mockReset();
  kvs.query.mockReset();
});

describe('cleanupOldScanHistory', () => {
  test('xoá ScanHistory cũ hơn 90 ngày, giữ lại record mới', async () => {
    const now = Date.now();
    const oldRecord = historyRecord(now - 100 * 24 * 60 * 60 * 1000); // 100 ngày trước
    const recentRecord = historyRecord(now - 10 * 24 * 60 * 60 * 1000); // 10 ngày trước
    scanHistoryItems = [oldRecord, recentRecord];
    kvs.query.mockReturnValue(makeQueryBuilder(scanHistoryItems));

    const result = await cleanupOldScanHistory('site-1', 'space-1', now);

    expect(mockKvsDelete).toHaveBeenCalledTimes(1);
    expect(mockKvsDelete).toHaveBeenCalledWith(oldRecord.key);
    expect(result.deletedCount).toBe(1);
  });

  test('không xoá gì khi mọi record đều còn mới', async () => {
    const now = Date.now();
    scanHistoryItems = [historyRecord(now - 1000)];
    kvs.query.mockReturnValue(makeQueryBuilder(scanHistoryItems));

    const result = await cleanupOldScanHistory('site-1', 'space-1', now);

    expect(mockKvsDelete).not.toHaveBeenCalled();
    expect(result.deletedCount).toBe(0);
  });
});
