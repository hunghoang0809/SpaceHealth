const mockKvsGet = jest.fn();

jest.mock('@forge/kvs', () => ({
  __esModule: true,
  kvs: { get: mockKvsGet }
}));

const { handler: getScanStatus } = require('../resolvers/getScanStatus');

function req(payload, cloudId = 'site-1') {
  return { payload, context: { cloudId } };
}

beforeEach(() => {
  mockKvsGet.mockReset();
});

describe('getScanStatus', () => {
  test('trả đúng status/progress từ ScanJob', async () => {
    mockKvsGet.mockResolvedValue({ status: 'running', currentBatchIndex: 3, totalBatches: 10 });

    const result = await getScanStatus(req({ spaceId: 'space-1', scanId: 'scan-1' }));

    expect(result).toEqual({ status: 'running', currentBatchIndex: 3, totalBatches: 10 });
    expect(mockKvsGet).toHaveBeenCalledWith('ScanJob:site-1_space-1_scan-1');
  });

  test('trả status unknown khi không tìm thấy ScanJob', async () => {
    mockKvsGet.mockResolvedValue(undefined);

    const result = await getScanStatus(req({ spaceId: 'space-1', scanId: 'missing' }));

    expect(result).toEqual({ status: 'unknown' });
  });

  test('throw khi thiếu scanId', async () => {
    await expect(getScanStatus(req({ spaceId: 'space-1' }))).rejects.toThrow();
  });
});
