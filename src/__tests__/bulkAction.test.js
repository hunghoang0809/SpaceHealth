const mockRequestConfluence = jest.fn();
const mockKvsGet = jest.fn();
const mockKvsSet = jest.fn();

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

jest.mock('../resolvers/permissions', () => ({
  checkUserPermission: jest.fn().mockResolvedValue(true),
  isSpaceAdmin: jest.fn().mockResolvedValue(true)
}));

jest.mock('../resolvers/spaceConfig', () => ({
  getSpaceConfig: jest.fn().mockResolvedValue({ thresholds: {}, areas: [] })
}));

const { handler: bulkAction } = require('../resolvers/bulkAction');

function req(payload, cloudId = 'site-1') {
  return { payload, context: { cloudId, accountId: 'user-1' } };
}

function mockGetPage(pageId, { title = 'Title', status = 'current', versionNumber = 3, bodyValue = '<p>content</p>' } = {}) {
  return { ok: true, status: 200, json: async () => ({
    title, status,
    version: { number: versionNumber },
    // body.storage.value bắt buộc phải có vì getCurrentPage dùng ?body-format=storage
    body: { storage: { value: bodyValue } }
  }) };
}

beforeEach(() => {
  mockRequestConfluence.mockReset();
  mockKvsGet.mockReset();
  mockKvsSet.mockReset();
  mockKvsGet.mockResolvedValue({ metadata: {} }); // PageHealth cũ mặc định tồn tại
});

describe('bulkAction - archive', () => {
  test('archive thành công: GET version rồi PUT status=archived, version+1', async () => {
    mockRequestConfluence.mockImplementation(async (url, options) => {
      if (options?.method !== 'PUT') return mockGetPage('1', { title: 'My Page', versionNumber: 3, bodyValue: '<p>hello</p>' });
      const body = JSON.parse(options.body);
      expect(body).toEqual({
        id: '1', status: 'archived', title: 'My Page',
        body: { representation: 'storage', value: '<p>hello</p>' },
        version: { number: 4 }
      });
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await bulkAction(req({ action: 'archive', spaceId: 'space-1', pageIds: ['1'] }));

    expect(result).toEqual({ success: ['1'], failed: [] });
  });

  test('archive 1 page 409 Conflict -> failed entry có error message, các page khác vẫn archive', async () => {
    mockRequestConfluence.mockImplementation(async (url, options) => {
      const id = /pages\/(\w+)/.exec(url)[1];
      if (options?.method !== 'PUT') return mockGetPage(id);
      if (id === '2') return { ok: false, status: 409, text: async () => '' };
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await bulkAction(req({ action: 'archive', spaceId: 'space-1', pageIds: ['1', '2', '3'] }));

    expect(result.success).toEqual(['1', '3']);
    expect(result.failed).toEqual([{ pageId: '2', error: expect.stringContaining('409') }]);
  });

  test('sau khi archive thành công, cập nhật PageHealth.status = archived trong KVS', async () => {
    mockRequestConfluence.mockImplementation(async (url, options) => {
      if (options?.method !== 'PUT') return mockGetPage('1');
      return { ok: true, status: 200, json: async () => ({}) };
    });

    await bulkAction(req({ action: 'archive', spaceId: 'space-1', pageIds: ['1'] }));

    expect(mockKvsSet).toHaveBeenCalledWith('PageHealth:site-1_space-1_1', expect.objectContaining({ status: 'archived' }));
  });
});

describe('bulkAction - assignOwner', () => {
  test('reassign owner thành công: PUT giữ nguyên status, đổi ownerId', async () => {
    mockRequestConfluence.mockImplementation(async (url, options) => {
      if (options?.method !== 'PUT') return mockGetPage('1', { title: 'P', status: 'current', versionNumber: 5, bodyValue: '<p>body</p>' });
      const body = JSON.parse(options.body);
      expect(body).toEqual({
        id: '1', status: 'current', title: 'P', ownerId: 'new-owner',
        body: { representation: 'storage', value: '<p>body</p>' },
        version: { number: 6 }
      });
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await bulkAction(req({ action: 'assignOwner', spaceId: 'space-1', pageIds: ['1'], newOwnerAccountId: 'new-owner', comment: 'Lý do thay đổi' }));

    expect(result).toEqual({ success: ['1'], failed: [] });
  });

  test('thiếu newOwnerAccountId -> throw ngay, không gọi API', async () => {
    await expect(
      bulkAction(req({ action: 'assignOwner', spaceId: 'space-1', pageIds: ['1'], comment: 'Lý do thay đổi' }))
    ).rejects.toThrow('newOwnerAccountId');
    expect(mockRequestConfluence).not.toHaveBeenCalled();
  });

  test('sau khi reassign thành công, cập nhật ownerAccountId trong PageHealth, reset owner profile fields', async () => {
    mockRequestConfluence.mockImplementation(async (url, options) => {
      if (options?.method !== 'PUT') return mockGetPage('1');
      return { ok: true, status: 200, json: async () => ({}) };
    });

    await bulkAction(req({ action: 'assignOwner', spaceId: 'space-1', pageIds: ['1'], newOwnerAccountId: 'new-owner', comment: 'Lý do thay đổi' }));

    expect(mockKvsSet).toHaveBeenCalledWith(
      'PageHealth:site-1_space-1_1',
      expect.objectContaining({
        metadata: expect.objectContaining({ ownerAccountId: 'new-owner', ownerDisplayName: null, ownerActive: null })
      })
    );
  });

  test('parse mentions thành Confluence storage format tags khi post footer comment', async () => {
    let footerCommentBody = null;
    mockRequestConfluence.mockImplementation(async (url, options) => {
      if (url.includes('footer-comments')) {
        footerCommentBody = JSON.parse(options.body);
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (options?.method === 'PUT') return { ok: true, status: 200, json: async () => ({}) };
      return mockGetPage('1');
    });

    await bulkAction(req({
      action: 'assignOwner',
      spaceId: 'space-1',
      pageIds: ['1'],
      newOwnerAccountId: 'new-owner',
      comment: 'Giao lại cho @[Hung Hoang](user-hung-123) xử lý tiếp.'
    }));

    expect(footerCommentBody).toEqual({
      body: {
        representation: 'storage',
        value: '<p>[SpaceHealth] Chủ sở hữu trang được thay đổi. Lý do: Giao lại cho <ac:link><ri:user account-id="user-hung-123" /></ac:link> xử lý tiếp.</p>'
      }
    });
  });
});

describe('bulkAction - validation', () => {
  test('thiếu action/spaceId/pageIds -> throw', async () => {
    await expect(bulkAction(req({ pageIds: ['1'] }))).rejects.toThrow();
    await expect(bulkAction(req({ action: 'archive', spaceId: 'space-1' }))).rejects.toThrow();
  });

  test('action không hỗ trợ -> failed entry, không throw ra ngoài', async () => {
    mockRequestConfluence.mockImplementation(async () => mockGetPage('1'));

    const result = await bulkAction(req({ action: 'unknown', spaceId: 'space-1', pageIds: ['1'] }));

    expect(result.failed).toEqual([{ pageId: '1', error: expect.stringContaining('unknown') }]);
  });
});
