const mockRequestConfluence = jest.fn();

jest.mock('@forge/api', () => ({
  __esModule: true,
  default: { asApp: () => ({ requestConfluence: mockRequestConfluence }) },
  route: (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), '')
}));

const { handler: searchUsers } = require('../resolvers/searchUsers');

function req(query) {
  return { payload: { query } };
}

beforeEach(() => {
  mockRequestConfluence.mockReset();
});

describe('searchUsers', () => {
  test('trả danh sách user khớp query', async () => {
    mockRequestConfluence.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          { user: { accountId: 'u1', displayName: 'Hung Hoang', profilePicture: { path: '/avatar1.png' } } },
          { user: { accountId: 'u2', displayName: 'Hung Nguyen', profilePicture: null } }
        ]
      })
    });

    const result = await searchUsers(req('hung'));

    expect(result.users).toEqual([
      { accountId: 'u1', displayName: 'Hung Hoang', avatarUrl: '/avatar1.png' },
      { accountId: 'u2', displayName: 'Hung Nguyen', avatarUrl: undefined }
    ]);
  });

  test('query quá ngắn (<2 ký tự) -> trả rỗng ngay, không gọi API', async () => {
    const result = await searchUsers(req('h'));

    expect(result.users).toEqual([]);
    expect(mockRequestConfluence).not.toHaveBeenCalled();
  });

  test('bỏ dấu ngoặc kép trong query để tránh phá cú pháp CQL', async () => {
    mockRequestConfluence.mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: [] }) });

    await searchUsers(req('a" OR user.fullname ~ "b'));

    const calledUrl = mockRequestConfluence.mock.calls[0][0];
    expect(calledUrl).not.toContain('OR user.fullname ~ "b"'); // dấu " gốc đã bị strip
  });

  test('lọc bỏ result không có accountId', async () => {
    mockRequestConfluence.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [{ user: { displayName: 'No Account' } }] })
    });

    const result = await searchUsers(req('test'));

    expect(result.users).toEqual([]);
  });

  test('throw khi API lỗi', async () => {
    mockRequestConfluence.mockResolvedValue({ ok: false, status: 500, text: async () => 'error' });

    await expect(searchUsers(req('test'))).rejects.toThrow();
  });
});
