import nodemailer from 'nodemailer';
import { getSetting, getRuntimeSecret } from './store.ts';
import type { EmailConfigPublic } from '../../frontend/src/types/kalvi40.ts';

export interface SendEmailPayload {
  toEmail: string;
  toName: string;
  ccEmails: string[];
  subject: string;
  bodyText: string;
  attachmentFilename: string;
  attachmentBuffer: Buffer;
}

export interface SendEmailResult {
  success: boolean;
  provider: 'smtp' | 'brevo' | 'unconfigured';
  messageId: string | null;
  deliveryStatus: 'accepted' | 'failed';
  errorMessage: string | null;
  retryable: boolean;
}

const DEFAULT_SMTP_EMAIL = 'sankareswari@bumbleb.org.in';
const DEFAULT_REPLY_TO_EMAIL = 'sankareswari@bumbleb.org.in';
const LEGACY_REPLY_TO_EMAIL = 'prem@bumbleb.org.in';

function getReplyToEmail(): string {
  const configured = getSetting('reply_to', '').trim();
  if (configured && configured !== LEGACY_REPLY_TO_EMAIL) return configured;
  return (process.env.SMTP_REPLY_TO || DEFAULT_REPLY_TO_EMAIL).trim();
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function textToCleanEmailHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 14px 0;line-height:1.6;">${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
    .join('');

  return `<!DOCTYPE html>
<html>
<body style="font-family:'Segoe UI',Arial,sans-serif;font-size:14px;color:#10243A;background:#ffffff;padding:24px;">
  <div style="max-width:620px;margin:0 auto;">
    ${paragraphs}
  </div>
</body>
</html>`;
}

export function normalizeSmtpPassword(host: string, rawPassword: string): string {
  const trimmed = rawPassword.trim();
  if (host.toLowerCase().includes('gmail.com')) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

export function isValidSmtpHost(host: string): boolean {
  const clean = host.trim();
  if (!clean || clean.includes('@') || /\s/.test(clean)) return false;
  return true;
}

export function isProviderConfigured(): boolean {
  if (process.env.BREVO_API_KEY?.trim()) return Boolean(getSenderEmail());
  const host = (getSetting('smtp_host', '') || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const user = (getSetting('smtp_user', '') || process.env.SMTP_USER || DEFAULT_SMTP_EMAIL).trim();
  const pass = (getRuntimeSecret('smtp_pass') || process.env.SMTP_PASS || '').trim();
  const sender = (getSetting('sender_email', '') || process.env.SMTP_SENDER_EMAIL || process.env.SMTP_USER || DEFAULT_SMTP_EMAIL).trim();
  return Boolean(isValidSmtpHost(host) && user && pass && sender);
}

function getSenderEmail(): string {
  return (getSetting('sender_email', '') || process.env.SMTP_SENDER_EMAIL || process.env.SMTP_USER || DEFAULT_SMTP_EMAIL).trim();
}

function getSenderName(): string {
  return getSetting('sender_name', '') || process.env.SMTP_SENDER_NAME || 'BumbleB Trust - Kalvi40';
}

export function getPublicEmailConfig(): EmailConfigPublic {
  const smtpPass = getRuntimeSecret('smtp_pass') || process.env.SMTP_PASS || '';

  return {
    email_provider: process.env.BREVO_API_KEY?.trim() ? 'brevo' : 'smtp',
    sender_name: getSenderName(),
    sender_email: getSenderEmail(),
    reply_to: getReplyToEmail(),
    smtp_host: getSetting('smtp_host', '') || process.env.SMTP_HOST || 'smtp.gmail.com',
    smtp_port: getSetting('smtp_port', '') || process.env.SMTP_PORT || '587',
    smtp_user: getSetting('smtp_user', '') || process.env.SMTP_USER || DEFAULT_SMTP_EMAIL,
    smtp_pass_set: Boolean(smtpPass),
    smtp_secure: (getSetting('smtp_secure', '') || process.env.SMTP_SECURE || 'false') === 'true',
    rate_limit_per_minute: Math.max(1, Number(getSetting('rate_limit_per_minute', '45')) || 45),
    max_retries: Math.max(0, Number(getSetting('max_retries', '3')) || 3),
    provider_configured: isProviderConfigured(),
  };
}

export async function verifyEmailProviderConnection(): Promise<{
  ok: boolean;
  provider: string;
  accountInfo?: string;
  error?: string;
}> {
  const brevoApiKey = process.env.BREVO_API_KEY?.trim();
  if (brevoApiKey) {
    try {
      const response = await fetch('https://api.brevo.com/v3/account', {
        headers: { accept: 'application/json', 'api-key': brevoApiKey },
      });
      if (!response.ok) {
        const detail = await response.text();
        return { ok: false, provider: 'brevo', error: `Brevo API check failed (${response.status}): ${detail.slice(0, 300)}` };
      }
      return { ok: true, provider: 'brevo', accountInfo: 'Brevo API key verified.' };
    } catch (err) {
      return { ok: false, provider: 'brevo', error: err instanceof Error ? err.message : 'Brevo API connection failed.' };
    }
  }

  const host = (getSetting('smtp_host', '') || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(getSetting('smtp_port', '') || process.env.SMTP_PORT || '587') || 587;
  const user = (getSetting('smtp_user', '') || process.env.SMTP_USER || DEFAULT_SMTP_EMAIL).trim();
  const pass = normalizeSmtpPassword(host, getRuntimeSecret('smtp_pass') || process.env.SMTP_PASS || '');
  const secure = (getSetting('smtp_secure', '') || process.env.SMTP_SECURE || 'false') === 'true';

  if (!host || !user || !pass) {
    return {
      ok: false,
      provider: 'smtp',
      error: 'SMTP host, username, and password are required before testing the connection.',
    };
  }

  if (!isValidSmtpHost(host)) {
    return {
      ok: false,
      provider: 'smtp',
      error: `Invalid SMTP Host "${host}". Enter a mail server hostname such as smtp.gmail.com, not an email address.`,
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
    await transporter.verify();
    return {
      ok: true,
      provider: 'smtp',
      accountInfo: `SMTP verified (${host}:${port} as ${user})`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'smtp',
      error: err instanceof Error ? err.message : 'SMTP handshake failed.',
    };
  }
}

export async function sendTransactionalOfferEmail(payload: SendEmailPayload): Promise<SendEmailResult> {
  const brevoApiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = getSenderEmail();
  const senderName = getSenderName();
  const replyTo = getReplyToEmail();

  // Deduplicate and sanitize CCs; strictly exclude candidate email from CC
  const cleanCc = Array.from(
    new Set(
      payload.ccEmails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && e !== payload.toEmail.trim().toLowerCase())
    )
  );

  if (brevoApiKey) {
    if (!senderEmail) {
      return {
        success: false,
        provider: 'brevo',
        messageId: null,
        deliveryStatus: 'failed',
        errorMessage: 'A verified sender email address is required for Brevo delivery.',
        retryable: false,
      };
    }
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': brevoApiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: payload.toEmail.trim(), name: payload.toName }],
          ...(cleanCc.length ? { cc: cleanCc.map((email) => ({ email })) } : {}),
          ...(replyTo ? { replyTo: { email: replyTo } } : {}),
          subject: payload.subject,
          textContent: payload.bodyText,
          htmlContent: textToCleanEmailHtml(payload.bodyText),
          attachment: [{ name: payload.attachmentFilename, content: payload.attachmentBuffer.toString('base64') }],
        }),
      });
      const responseBody = await response.json().catch(() => ({})) as { message?: string; code?: string; messageId?: string };
      if (!response.ok) {
        const errorMessage = responseBody.message || responseBody.code || `Brevo rejected the email (${response.status}).`;
        return {
          success: false,
          provider: 'brevo',
          messageId: null,
          deliveryStatus: 'failed',
          errorMessage,
          retryable: response.status === 429 || response.status >= 500,
        };
      }
      return {
        success: true,
        provider: 'brevo',
        messageId: responseBody.messageId || null,
        deliveryStatus: 'accepted',
        errorMessage: null,
        retryable: false,
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Brevo email delivery failed.';
      return {
        success: false,
        provider: 'brevo',
        messageId: null,
        deliveryStatus: 'failed',
        errorMessage,
        retryable: /timeout|ECONNRESET|ETIMEDOUT|fetch failed/i.test(errorMessage),
      };
    }
  }

  const host = (getSetting('smtp_host', '') || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(getSetting('smtp_port', '') || process.env.SMTP_PORT || '587') || 587;
  const user = (getSetting('smtp_user', '') || process.env.SMTP_USER || DEFAULT_SMTP_EMAIL).trim();
  const pass = normalizeSmtpPassword(host, getRuntimeSecret('smtp_pass') || process.env.SMTP_PASS || '');
  const secure = (getSetting('smtp_secure', '') || process.env.SMTP_SECURE || 'false') === 'true';

  if (!host || !user || !pass || !senderEmail) {
    return {
      success: false,
      provider: 'unconfigured',
      messageId: null,
      deliveryStatus: 'failed',
      errorMessage: 'SMTP credentials are not configured. Configure SMTP settings in Email Configuration before sending.',
      retryable: false,
    };
  }

  if (!isValidSmtpHost(host)) {
    return {
      success: false,
      provider: 'smtp',
      messageId: null,
      deliveryStatus: 'failed',
      errorMessage: `Invalid SMTP Host "${host}". Use a mail server hostname such as smtp.gmail.com.`,
      retryable: false,
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const info = await transporter.sendMail({
      from: `"${senderName}" <${senderEmail}>`,
      to: `"${payload.toName}" <${payload.toEmail.trim()}>`,
      cc: cleanCc.length > 0 ? cleanCc : undefined,
      replyTo: replyTo || undefined,
      subject: payload.subject,
      text: payload.bodyText,
      html: textToCleanEmailHtml(payload.bodyText),
      attachments: [
        {
          filename: payload.attachmentFilename,
          content: payload.attachmentBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    return {
      success: true,
      provider: 'smtp',
      messageId: info.messageId || null,
      deliveryStatus: 'accepted',
      errorMessage: null,
      retryable: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP delivery error';
    const retryable = /timeout|ECONNRESET|ETIMEDOUT|421|450|451/i.test(msg);
    return {
      success: false,
      provider: 'smtp',
      messageId: null,
      deliveryStatus: 'failed',
      errorMessage: msg,
      retryable,
    };
  }
}
