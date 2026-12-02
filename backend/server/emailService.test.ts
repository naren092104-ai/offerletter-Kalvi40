import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sendTransactionalOfferEmail, verifyEmailProviderConnection } from './emailService.ts';

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.BREVO_API_KEY;
const originalSenderEmail = process.env.SMTP_SENDER_EMAIL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.BREVO_API_KEY;
  else process.env.BREVO_API_KEY = originalApiKey;
  if (originalSenderEmail === undefined) delete process.env.SMTP_SENDER_EMAIL;
  else process.env.SMTP_SENDER_EMAIL = originalSenderEmail;
});

test('Brevo connection check uses the server-side API key without sending mail', async () => {
  process.env.BREVO_API_KEY = 'test-only-key';
  let requestedUrl = '';
  let requestHeaders: Headers | undefined;
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    requestHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify({ email: 'account@example.test' }), { status: 200 });
  };

  const result = await verifyEmailProviderConnection();
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'brevo');
  assert.equal(requestedUrl, 'https://api.brevo.com/v3/account');
  assert.equal(requestHeaders?.get('api-key'), 'test-only-key');
});

test('Brevo email dispatch includes the isolated recipient, Reply-To, and PDF attachment', async () => {
  process.env.BREVO_API_KEY = 'test-only-key';
  process.env.SMTP_SENDER_EMAIL = 'sender@example.test';
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ messageId: '<brevo-test-id>' }), { status: 201 });
  };

  const result = await sendTransactionalOfferEmail({
    toEmail: 'candidate@example.test',
    toName: 'Test Candidate',
    ccEmails: ['copy@example.test', 'candidate@example.test'],
    subject: 'Test offer',
    bodyText: 'Hello Test Candidate',
    attachmentFilename: 'offer.pdf',
    attachmentBuffer: Buffer.from('%PDF-test'),
  });

  assert.equal(result.success, true);
  assert.equal(result.provider, 'brevo');
  assert.equal(result.messageId, '<brevo-test-id>');
  assert.deepEqual(requestBody?.to, [{ email: 'candidate@example.test', name: 'Test Candidate' }]);
  assert.deepEqual(requestBody?.cc, [{ email: 'copy@example.test' }]);
  assert.deepEqual(requestBody?.replyTo, { email: 'sankareswari@bumbleb.org.in' });
  assert.deepEqual(requestBody?.attachment, [{ name: 'offer.pdf', content: Buffer.from('%PDF-test').toString('base64') }]);
});

test('Brevo rate-limit errors are marked retryable', async () => {
  process.env.BREVO_API_KEY = 'test-only-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 });

  const result = await sendTransactionalOfferEmail({
    toEmail: 'candidate@example.test',
    toName: 'Test Candidate',
    ccEmails: [],
    subject: 'Test offer',
    bodyText: 'Hello',
    attachmentFilename: 'offer.pdf',
    attachmentBuffer: Buffer.from('%PDF-test'),
  });

  assert.equal(result.success, false);
  assert.equal(result.retryable, true);
  assert.equal(result.errorMessage, 'Too many requests');
});
