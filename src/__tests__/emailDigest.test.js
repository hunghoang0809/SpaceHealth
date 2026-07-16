const { buildSpaceDigestEmail, buildAreaDigestEmail } = require('../resolvers/emailDigest');

describe('buildSpaceDigestEmail', () => {
  test('lần scan đầu tiên (delta null) - không báo lỗi, ghi rõ chưa có dữ liệu so sánh', () => {
    const email = buildSpaceDigestEmail({
      spaceId: 'space-1',
      scanHistory: { spaceHealthScore: 90, scoreDelta: null, delta: null, pagesScanned: 10 }
    });

    expect(email.subject).toContain('space-1');
    expect(email.subject).toContain('90');
    expect(email.text).toContain('lần scan đầu tiên');
  });

  test('có delta - chỉ hiện con số tổng, không liệt kê tên trang', () => {
    const email = buildSpaceDigestEmail({
      spaceId: 'space-1',
      scanHistory: {
        spaceHealthScore: 85,
        scoreDelta: -5,
        pagesScanned: 20,
        delta: {
          newIssues: { stale: 2, orphan: 1 },
          resolvedIssues: { stale: 1 },
          persistentPages: [{ pageId: '1', title: 'Secret Page' }, { pageId: '2', title: 'Another' }]
        }
      }
    });

    expect(email.text).toContain('Issues mới phát sinh tuần này: 3');
    expect(email.text).toContain('Issues đã fix tuần này: 1');
    expect(email.text).toContain('Trang tồn đọng nhiều tuần chưa xử lý: 2');
    expect(email.text).not.toContain('Secret Page');
    expect(email.text).toContain('-5');
  });
});

describe('buildAreaDigestEmail', () => {
  test('build nội dung email theo area với score và issue count', () => {
    const email = buildAreaDigestEmail({
      spaceId: 'space-1',
      areaLabel: 'Backend Docs',
      areaScore: 75,
      issueCount: 4
    });

    expect(email.subject).toContain('Backend Docs');
    expect(email.subject).toContain('75');
    expect(email.text).toContain('Số trang đang có issue trong area này: 4');
  });

  test('areaScore null (chưa có dữ liệu) không throw, hiển thị fallback', () => {
    const email = buildAreaDigestEmail({ spaceId: 'space-1', areaLabel: 'Frontend', areaScore: null, issueCount: 0 });

    expect(email.text).toContain('chưa có dữ liệu');
  });
});
