// Build nội dung email digest (design mục 3.5 Flow 3, 3.6, 3.7 - v0.6). Chỉ đếm số liệu tổng
// quan, KHÔNG liệt kê tên trang cụ thể - xem chi tiết trang nào thì vào dashboard (quyết định
// v0.6: "chỉ cần liệt kê các con số, muốn xem chi tiết thì vào dashboard xem").
function sumValues(counts) {
  return Object.values(counts || {}).reduce((sum, n) => sum + n, 0);
}

// Email rollup toàn space, gửi cho digestConfig.recipients (Space Admin).
export function buildSpaceDigestEmail({ spaceId, scanHistory }) {
  const { spaceHealthScore, scoreDelta, delta, pagesScanned } = scanHistory;
  const subject = `SpaceHealth Weekly Digest - Space ${spaceId} - Score ${spaceHealthScore}`;

  const scoreLine =
    scoreDelta != null
      ? `Space Health Score: ${spaceHealthScore} (${scoreDelta >= 0 ? '+' : ''}${scoreDelta} so với tuần trước)`
      : `Space Health Score: ${spaceHealthScore}`;

  const deltaLines = delta
    ? [
        `Issues mới phát sinh tuần này: ${sumValues(delta.newIssues)}`,
        `Issues đã fix tuần này: ${sumValues(delta.resolvedIssues)}`,
        `Trang tồn đọng nhiều tuần chưa xử lý: ${delta.persistentPages?.length ?? 0}`
      ]
    : ['Đây là lần scan đầu tiên - chưa có dữ liệu tuần trước để so sánh.'];

  const text = [
    scoreLine,
    `Số trang đã scan: ${pagesScanned}`,
    '',
    ...deltaLines,
    '',
    'Xem chi tiết từng trang trên SpaceHealth Dashboard.'
  ].join('\n');

  return { subject, text };
}

// Email riêng cho Area Owner, gửi khi digestConfig.perAreaDigest = true và area đó có cấu hình
// email trong digestConfig.areaRecipients (design mục 4.2 v0.6). Chỉ có current score + issue
// count - KHÔNG có delta theo tuần (newIssues/resolvedIssues chỉ tính ở mức toàn space, chưa
// có breakdown theo area - ghi nhận là scope MVP, không phải thiếu sót).
export function buildAreaDigestEmail({ spaceId, areaLabel, areaScore, issueCount }) {
  const subject = `SpaceHealth Weekly Digest - ${areaLabel} - Score ${areaScore ?? 'N/A'}`;
  const text = [
    `Area: ${areaLabel} (space ${spaceId})`,
    `Area Health Score: ${areaScore ?? 'chưa có dữ liệu'}`,
    `Số trang đang có issue trong area này: ${issueCount}`,
    '',
    'Xem chi tiết từng trang trên SpaceHealth Dashboard (lọc theo area này).'
  ].join('\n');

  return { subject, text };
}
