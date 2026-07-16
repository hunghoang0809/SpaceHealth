const { sendEmail } = require('../resolvers/sendgridClient');

describe('sendEmail (SendGrid client)', () => {
  const OLD_ENV = process.env;

  beforeEach(() => {
    process.env = { ...OLD_ENV, SENDGRID_API_KEY: 'key-123', SENDGRID_FROM_EMAIL: 'noreply@spacehealth.app' };
    global.fetch = jest.fn();
  });

  afterEach(() => {
    process.env = OLD_ENV;
  });

  test('gọi đúng endpoint SendGrid với body/headers hợp lệ', async () => {
    global.fetch.mockResolvedValue({ ok: true });

    await sendEmail({ to: ['a@b.com', 'c@d.com'], subject: 'Subj', text: 'Body' });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.sendgrid.com/v3/mail/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer key-123', 'Content-Type': 'application/json' })
      })
    );
    const callBody = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(callBody.personalizations[0].to).toEqual([{ email: 'a@b.com' }, { email: 'c@d.com' }]);
    expect(callBody.from).toEqual({ email: 'noreply@spacehealth.app' });
    expect(callBody.subject).toBe('Subj');
  });

  test('throw lỗi rõ ràng nếu thiếu SENDGRID_API_KEY', async () => {
    delete process.env.SENDGRID_API_KEY;

    await expect(sendEmail({ to: ['a@b.com'], subject: 'S', text: 'T' })).rejects.toThrow('SENDGRID_API_KEY');
  });

  test('throw lỗi nếu "to" rỗng', async () => {
    await expect(sendEmail({ to: [], subject: 'S', text: 'T' })).rejects.toThrow('to');
  });

  test('throw lỗi kèm status code nếu SendGrid trả lỗi', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 401, text: async () => 'Unauthorized' });

    await expect(sendEmail({ to: ['a@b.com'], subject: 'S', text: 'T' })).rejects.toThrow('401');
  });
});
