const mockListAllSpaceConfigs = jest.fn();
const mockGetLatestScanHistory = jest.fn();
const mockListAllPageHealth = jest.fn();
const mockSendEmail = jest.fn();

jest.mock('../resolvers/spaceConfig', () => ({ listAllSpaceConfigs: mockListAllSpaceConfigs }));
jest.mock('../resolvers/pageHealthStore', () => ({
  getLatestScanHistory: mockGetLatestScanHistory,
  listAllPageHealth: mockListAllPageHealth
}));
jest.mock('../resolvers/sendgridClient', () => ({ sendEmail: mockSendEmail }));

const { trigger } = require('../resolvers/sendWeeklyDigest');

function config(overrides = {}) {
  return {
    siteId: 'site-1',
    spaceId: 'space-1',
    areas: [],
    digestConfig: { enabled: true, recipients: ['admin@example.com'], perAreaDigest: false, areaRecipients: {} },
    ...overrides
  };
}

beforeEach(() => {
  mockListAllSpaceConfigs.mockReset();
  mockGetLatestScanHistory.mockReset();
  mockListAllPageHealth.mockReset();
  mockSendEmail.mockReset();
  mockSendEmail.mockResolvedValue(undefined);
});

describe('sendWeeklyDigest trigger', () => {
  test('bỏ qua space có digestConfig.enabled = false', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([config({ digestConfig: { enabled: false, recipients: [] } })]);

    await trigger();

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test('bỏ qua space chưa có recipients dù enabled = true', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([config({ digestConfig: { enabled: true, recipients: [] } })]);

    await trigger();

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test('bỏ qua space chưa có ScanHistory nào (chưa từng scan)', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([config()]);
    mockGetLatestScanHistory.mockResolvedValue(null);

    await trigger();

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  test('gửi 1 email rollup cho Space Admin khi có ScanHistory', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([config()]);
    mockGetLatestScanHistory.mockResolvedValue({ spaceHealthScore: 90, scoreDelta: null, delta: null, pagesScanned: 5 });

    await trigger();

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: ['admin@example.com'], subject: expect.stringContaining('space-1') })
    );
  });

  test('1 space lỗi (SendGrid throw) không chặn space khác gửi mail', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([
      config({ spaceId: 'space-1' }),
      config({ spaceId: 'space-2' })
    ]);
    mockGetLatestScanHistory.mockResolvedValue({ spaceHealthScore: 90, scoreDelta: null, delta: null, pagesScanned: 5 });
    mockSendEmail.mockRejectedValueOnce(new Error('SendGrid down')).mockResolvedValueOnce(undefined);

    await trigger();

    expect(mockSendEmail).toHaveBeenCalledTimes(2);
  });

  test('perAreaDigest = false: không gọi listAllPageHealth, không gửi email area dù có areaRecipients', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([
      config({
        areas: [{ rootPageId: 'p1', label: 'Backend', ownerAccountId: 'u1' }],
        digestConfig: {
          enabled: true,
          recipients: ['admin@example.com'],
          perAreaDigest: false,
          areaRecipients: { p1: ['owner@example.com'] }
        }
      })
    ]);
    mockGetLatestScanHistory.mockResolvedValue({ spaceHealthScore: 90, scoreDelta: null, delta: null, pagesScanned: 5 });

    await trigger();

    expect(mockListAllPageHealth).not.toHaveBeenCalled();
    expect(mockSendEmail).toHaveBeenCalledTimes(1); // chỉ rollup, không có area
  });

  test('perAreaDigest = true: gửi thêm email riêng cho area có areaRecipients cấu hình', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([
      config({
        areas: [
          { rootPageId: 'p1', label: 'Backend Docs', ownerAccountId: 'u1' },
          { rootPageId: 'p2', label: 'Frontend Docs', ownerAccountId: 'u2' } // không có email -> bỏ qua
        ],
        digestConfig: {
          enabled: true,
          recipients: ['admin@example.com'],
          perAreaDigest: true,
          areaRecipients: { p1: ['owner@example.com'] }
        }
      })
    ]);
    mockGetLatestScanHistory.mockResolvedValue({
      spaceHealthScore: 90,
      scoreDelta: null,
      delta: null,
      pagesScanned: 5,
      areaScores: { p1: 70 }
    });
    mockListAllPageHealth.mockResolvedValue([
      { value: { pageId: 'a', issues: [{ type: 'stale' }], metadata: { areaRootPageId: 'p1' } } },
      { value: { pageId: 'b', issues: [], metadata: { areaRootPageId: 'p1' } } },
      { value: { pageId: 'c', issues: [{ type: 'orphan' }], metadata: { areaRootPageId: 'p2' } } }
    ]);

    await trigger();

    expect(mockSendEmail).toHaveBeenCalledTimes(2); // 1 rollup + 1 area (Frontend bỏ qua vì không có email)
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: ['owner@example.com'], subject: expect.stringContaining('Backend Docs') })
    );
    // Area Backend Docs (p1) chỉ có 1/2 page có issue -> issueCount = 1
    const areaCall = mockSendEmail.mock.calls.find(([arg]) => arg.to[0] === 'owner@example.com')[0];
    expect(areaCall.text).toContain('Số trang đang có issue trong area này: 1');
  });

  test('1 area lỗi (email sai) không chặn area khác cùng space gửi tiếp', async () => {
    mockListAllSpaceConfigs.mockResolvedValue([
      config({
        areas: [
          { rootPageId: 'p1', label: 'Backend Docs', ownerAccountId: 'u1' },
          { rootPageId: 'p2', label: 'Frontend Docs', ownerAccountId: 'u2' }
        ],
        digestConfig: {
          enabled: true,
          recipients: ['admin@example.com'],
          perAreaDigest: true,
          areaRecipients: { p1: ['bad-email'], p2: ['owner2@example.com'] }
        }
      })
    ]);
    mockGetLatestScanHistory.mockResolvedValue({
      spaceHealthScore: 90,
      scoreDelta: null,
      delta: null,
      pagesScanned: 5,
      areaScores: {}
    });
    mockListAllPageHealth.mockResolvedValue([]);
    // sendEmail: rollup ok, area p1 lỗi, area p2 vẫn phải được gọi
    mockSendEmail
      .mockResolvedValueOnce(undefined) // rollup
      .mockRejectedValueOnce(new Error('invalid email')) // area p1
      .mockResolvedValueOnce(undefined); // area p2

    await trigger();

    expect(mockSendEmail).toHaveBeenCalledTimes(3);
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: ['owner2@example.com'] }));
  });
});
