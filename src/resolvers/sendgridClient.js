// Gọi SendGrid v3 Mail Send API qua egress đã khai trong manifest.yml
// (permissions.external.fetch.backend -> api.sendgrid.com, design mục 3.6/4.1 v0.6).
// Dùng native `fetch` (Node.js runtime) - KHÔNG phải api.fetch của @forge/api, vì egress
// tới domain external phải qua fetch client thường (đã declare domain là đủ).
const SENDGRID_ENDPOINT = 'https://api.sendgrid.com/v3/mail/send';

// Secrets lấy qua `forge variables set --encrypt SENDGRID_API_KEY <key>` (không hardcode).
export async function sendEmail({ to, subject, text }) {
  const apiKey = process.env.SENDGRID_API_KEY;
  const fromEmail = process.env.SENDGRID_FROM_EMAIL;
  if (!apiKey || !fromEmail) {
    throw new Error('sendEmail: thiếu SENDGRID_API_KEY hoặc SENDGRID_FROM_EMAIL (forge variables set)');
  }
  if (!to || to.length === 0) {
    throw new Error('sendEmail: danh sách "to" rỗng');
  }

  const body = {
    personalizations: [{ to: to.map((email) => ({ email })) }],
    from: { email: fromEmail },
    subject,
    content: [{ type: 'text/plain', value: text }]
  };

  const res = await fetch(SENDGRID_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`SendGrid gửi mail thất bại: ${res.status} ${await res.text()}`);
  }
}
