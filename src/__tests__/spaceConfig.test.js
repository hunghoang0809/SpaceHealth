const mockKvsGet = jest.fn();
const mockKvsSet = jest.fn();
const mockKvsQuery = jest.fn();

function makeQueryBuilder(items) {
  const builder = {
    cursorValue: undefined,
    where: () => builder,
    limit: () => builder,
    cursor(c) {
      builder.cursorValue = c;
      return builder;
    },
    getMany: async () => {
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
  kvs: { get: mockKvsGet, set: mockKvsSet, query: mockKvsQuery },
  WhereConditions: { beginsWith: (v) => v }
}));

jest.mock('../resolvers/permissions', () => ({
  isSpaceAdmin: jest.fn().mockResolvedValue(true)
}));

const {
  getAdminConfig,
  updateConfig,
  getSpaceConfig,
  listAllSpaceConfigs,
  DEFAULT_THRESHOLDS
} = require('../resolvers/spaceConfig');

function req(payload, cloudId = 'site-1') {
  return { payload, context: { cloudId } };
}

beforeEach(() => {
  mockKvsGet.mockReset();
  mockKvsSet.mockReset();
  mockKvsQuery.mockReset();
});

describe('getAdminConfig', () => {
  test('trả defaults khi chưa từng config (T16.2.1)', async () => {
    mockKvsGet.mockResolvedValue(undefined);

    const result = await getAdminConfig(req({ spaceId: 'space-1' }));

    expect(result.thresholds).toEqual(DEFAULT_THRESHOLDS);
    expect(result.digestConfig).toEqual({ enabled: false, recipients: [], perAreaDigest: false, areaRecipients: {} });
  });

  test('trả config đã lưu nếu có', async () => {
    const saved = {
      siteId: 'site-1',
      spaceId: 'space-1',
      thresholds: { staleDays: 30, minWordCount: 100, duplicateSimilarity: 0.9 },
      digestConfig: { enabled: true, recipients: ['a@b.com'] }
    };
    mockKvsGet.mockResolvedValue(saved);

    const result = await getAdminConfig(req({ spaceId: 'space-1' }));

    expect(result).toEqual({
      ...saved,
      thresholds: { ...DEFAULT_THRESHOLDS, ...saved.thresholds },
      digestConfig: { ...saved.digestConfig, perAreaDigest: false, areaRecipients: {} },
      areas: []
    });
  });
});

describe('updateConfig', () => {
  test('merge partial update, không ghi đè toàn bộ (T16.3.1)', async () => {
    mockKvsGet.mockResolvedValue({
      siteId: 'site-1',
      spaceId: 'space-1',
      thresholds: { staleDays: 90, minWordCount: 50, duplicateSimilarity: 0.85 },
      digestConfig: { enabled: false, recipients: [] },
      createdAt: 1000
    });

    const result = await updateConfig(req({ spaceId: 'space-1', thresholds: { staleDays: 30 } }));

    expect(result.thresholds).toEqual({ staleDays: 30, minWordCount: 50, duplicateSimilarity: 0.85, gracePeriodDays: 14 });
    expect(result.createdAt).toBe(1000); // giữ nguyên createdAt cũ
    expect(result.updatedAt).toBeGreaterThan(0);
  });

  test('set createdAt lần đầu khi chưa từng config', async () => {
    mockKvsGet.mockResolvedValue(undefined);

    const result = await updateConfig(req({ spaceId: 'space-1', digestConfig: { enabled: true, recipients: ['x@y.com'] } }));

    expect(result.createdAt).toBe(result.updatedAt);
    expect(result.digestConfig).toEqual({ enabled: true, recipients: ['x@y.com'], perAreaDigest: false, areaRecipients: {} });
  });

  test('lưu vào đúng KVS key SpaceConfig:siteId_spaceId', async () => {
    mockKvsGet.mockResolvedValue(undefined);

    await updateConfig(req({ spaceId: 'space-1', thresholds: { staleDays: 60 } }));

    expect(mockKvsSet).toHaveBeenCalledWith('SpaceConfig:site-1_space-1', expect.objectContaining({ siteId: 'site-1', spaceId: 'space-1' }));
  });
});

describe('getSpaceConfig (dùng nội bộ bởi processBatch/completeScan)', () => {
  test('trả defaults khi kvs.get undefined', async () => {
    mockKvsGet.mockResolvedValue(undefined);

    const result = await getSpaceConfig('site-1', 'space-1');

    expect(result.thresholds).toEqual(DEFAULT_THRESHOLDS);
  });
});

describe('listAllSpaceConfigs (dùng bởi sendWeeklyDigest - T v0.6)', () => {
  test('parse siteId/spaceId từ key và áp default cho từng config', async () => {
    mockKvsQuery.mockImplementation(() =>
      makeQueryBuilder([
        {
          key: 'SpaceConfig:site-1_space-1',
          value: { siteId: 'site-1', spaceId: 'space-1', digestConfig: { enabled: true, recipients: ['a@b.com'] } }
        },
        { key: 'SpaceConfig:site-2_space-9', value: { siteId: 'site-2', spaceId: 'space-9' } }
      ])
    );

    const result = await listAllSpaceConfigs();

    expect(result).toHaveLength(2);
    expect(result[0].siteId).toBe('site-1');
    expect(result[0].spaceId).toBe('space-1');
    expect(result[0].digestConfig).toEqual({
      enabled: true,
      recipients: ['a@b.com'],
      perAreaDigest: false,
      areaRecipients: {}
    });
    expect(result[1].digestConfig).toEqual({ enabled: false, recipients: [], perAreaDigest: false, areaRecipients: {} });
  });

  test('phân trang qua nhiều cursor nếu > 100 spaces', async () => {
    const items = Array.from({ length: 150 }, (_, i) => ({
      key: `SpaceConfig:site-1_space-${i}`,
      value: { siteId: 'site-1', spaceId: `space-${i}` }
    }));
    mockKvsQuery.mockImplementation(() => makeQueryBuilder(items));

    const result = await listAllSpaceConfigs();

    expect(result).toHaveLength(150);
  });
});
