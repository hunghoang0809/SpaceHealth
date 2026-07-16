import { listAllSpaceConfigs } from './spaceConfig';
import { getLatestScanHistory, listAllPageHealth } from './pageHealthStore';
import { buildSpaceDigestEmail, buildAreaDigestEmail } from './emailDigest';
import { sendEmail } from './sendgridClient';
import { log } from './log';

// Scheduled trigger hàng tuần (design mục 3.2, 3.5 Flow 3). CHỈ đọc Storage, không tự scan -
// PageHealth/ScanHistory đã có sẵn từ lần user scan gần nhất.
//
// Trigger chạy ở mức app (không có siteId/spaceId cố định như 1 resolver invoke từ frontend),
// nên phải tự enumerate mọi SpaceConfig đã lưu qua prefix key (spaceConfig.listAllSpaceConfigs).
//
// Với mỗi space có digestConfig.enabled:
//   1. Gửi 1 email rollup toàn space cho digestConfig.recipients (Space Admin)
//   2. Nếu perAreaDigest = true: với mỗi area có areaRecipients cấu hình, lọc PageHealth theo
//      areaRootPageId -> gửi email riêng cho area đó (design mục 3.6/3.7/4.2 v0.6)
//
// Mỗi space xử lý độc lập trong try/catch riêng - 1 space lỗi (thiếu ScanHistory, SendGrid
// down...) không được chặn các space khác gửi mail.
export async function trigger() {
  const configs = await listAllSpaceConfigs();

  for (const config of configs) {
    const { siteId, spaceId, digestConfig, areas } = config;
    const correlationId = `${siteId}_${spaceId}`;

    if (!digestConfig?.enabled || !digestConfig.recipients?.length) continue;

    try {
      const scanHistory = await getLatestScanHistory(siteId, spaceId);
      if (!scanHistory) {
        log('info', 'sendWeeklyDigest: chưa có scan nào, bỏ qua', correlationId);
        continue;
      }

      const spaceEmail = buildSpaceDigestEmail({ spaceId, scanHistory });
      await sendEmail({ to: digestConfig.recipients, ...spaceEmail });
      log('info', 'sendWeeklyDigest: đã gửi rollup Space Admin', correlationId, {
        recipients: digestConfig.recipients.length
      });

      await sendAreaDigests({ siteId, spaceId, correlationId, areas, digestConfig, scanHistory });
    } catch (err) {
      log('error', 'sendWeeklyDigest thất bại cho 1 space', correlationId, { error: err.message });
    }
  }
}

async function sendAreaDigests({ siteId, spaceId, correlationId, areas, digestConfig, scanHistory }) {
  if (!digestConfig.perAreaDigest || !areas?.length) return;

  const areasWithEmail = areas.filter((a) => digestConfig.areaRecipients?.[a.rootPageId]?.length);
  if (areasWithEmail.length === 0) return;

  const pageHealthRecords = await listAllPageHealth(siteId, spaceId);

  for (const area of areasWithEmail) {
    try {
      const areaPages = pageHealthRecords.filter((r) => r.value.metadata?.areaRootPageId === area.rootPageId);
      const issueCount = areaPages.filter((r) => (r.value.issues?.length ?? 0) > 0).length;
      const areaScore = scanHistory.areaScores?.[area.rootPageId] ?? null;
      const recipients = digestConfig.areaRecipients[area.rootPageId];

      const areaEmail = buildAreaDigestEmail({ spaceId, areaLabel: area.label, areaScore, issueCount });
      await sendEmail({ to: recipients, ...areaEmail });
      log('info', 'sendWeeklyDigest: đã gửi area digest', correlationId, {
        area: area.label,
        recipients: recipients.length
      });
    } catch (err) {
      // 1 area gửi lỗi (vd email sai định dạng) không được chặn các area khác trong cùng
      // space - cùng nguyên tắc cô lập lỗi như giữa các space (xem trigger() ở trên).
      log('error', 'sendWeeklyDigest: gửi area digest thất bại', correlationId, { area: area.label, error: err.message });
    }
  }
}
