const mockKvsGet = jest.fn();
const mockKvsSet = jest.fn();
const mockQueuePush = jest.fn();
const mockListAllPages = jest.fn();

jest.mock('@forge/kvs', () => ({
  __esModule: true,
  kvs: { get: mockKvsGet, set: mockKvsSet }
}));

jest.mock('@forge/events', () => ({
  __esModule: true,
  Queue: jest.fn().mockImplementation(() => ({ push: mockQueuePush }))
}));

jest.mock('../resolvers/confluenceApi', () => ({
  __esModule: true,
  listAllPages: mockListAllPages
}));

const { handler: triggerScan } = require('../resolvers/triggerScan');

function makePages(count) {
  return Array.from({ length: count }, (_, i) => ({ id: `page-${i}` }));
}

function req(payload, cloudId = 'site-1') {
  return { payload, context: { cloudId } };
}

beforeEach(() => {
  mockKvsGet.mockReset();
  mockKvsSet.mockReset();
  mockQueuePush.mockReset();
  mockListAllPages.mockReset();
  mockKvsGet.mockResolvedValue(undefined); // mặc định: chưa có scan nào đang chạy
});

describe('triggerScan', () => {
  test('tạo ScanJob status running trong KVS khi chưa có scan nào đang chạy', async () => {
    mockListAllPages.mockResolvedValue(makePages(10));

    const result = await triggerScan(req({ spaceId: 'space-1' }));

    expect(result.status).toBe('running');
    expect(mockKvsSet).toHaveBeenCalledWith(
      expect.stringMatching(/^ScanJob:site-1_space-1_/),
      expect.objectContaining({ status: 'running', siteId: 'site-1', spaceId: 'space-1' })
    );
  });

  test('bấm Scan Now 2 lần liên tiếp không tạo 2 job - trả về scanId cũ', async () => {
    mockListAllPages.mockResolvedValue(makePages(10));
    mockKvsGet
      .mockResolvedValueOnce('existing-scan-id') // pointer
      .mockResolvedValueOnce({ status: 'running' }); // ScanJob hiện tại

    const result = await triggerScan(req({ spaceId: 'space-1' }));

    expect(result).toEqual({ scanId: 'existing-scan-id', status: 'running', alreadyRunning: true });
    expect(mockKvsSet).not.toHaveBeenCalled();
    expect(mockQueuePush).not.toHaveBeenCalled();
  });

  test('chia batch đúng 50 pages/batch, batch cuối ít hơn', async () => {
    mockListAllPages.mockResolvedValue(makePages(120));

    const result = await triggerScan(req({ spaceId: 'space-1' }));

    expect(result.totalBatches).toBe(3); // 50 + 50 + 20
    const savedJob = mockKvsSet.mock.calls[0][1];
    expect(savedJob.batches['0']).toHaveLength(50);
    expect(savedJob.batches['1']).toHaveLength(50);
    expect(savedJob.batches['2']).toHaveLength(20);
  });

  test('push batch đầu vào queue kèm concurrency key', async () => {
    mockListAllPages.mockResolvedValue(makePages(5));

    await triggerScan(req({ spaceId: 'space-1' }));

    expect(mockQueuePush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({ batchIndex: 0, siteId: 'site-1', spaceId: 'space-1' }),
        concurrency: { key: 'scan-site-1_space-1', limit: 1 }
      })
    );
  });

  test('space không có page nào - đánh dấu success ngay, không push queue', async () => {
    mockListAllPages.mockResolvedValue([]);

    const result = await triggerScan(req({ spaceId: 'space-1' }));

    expect(result.status).toBe('success');
    expect(mockQueuePush).not.toHaveBeenCalled();
  });
});
