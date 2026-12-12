import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export const createAdminEmailCipher = (hexKey) => {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) throw new Error('Invalid admin email outbox key');
  return {
    seal(id, payload) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(Buffer.from(id));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64url');
    },
    open(id, payload) {
      const bytes = Buffer.from(payload, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(id));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
    },
    recipientKey(email, interval) {
      return createHmac('sha256', key).update(`reset-cooldown:${interval}:${email}`).digest('hex');
    },
  };
};

export const buildAdminEmail = ({ config, email, purpose, rawToken }) => {
  const invite = purpose === 'invitation';
  const url = new URL(invite ? '/admin/activate' : '/admin/reset-password', config.origin);
  url.searchParams.set('token', rawToken);
  const action = invite ? 'Set your admin password' : 'Reset your admin password';
  const expiry = invite ? '72 hours' : 'one hour';
  const text = `${action} for Baseline Arena. This link expires in ${expiry}.\n\n${url}\n\n`
    + 'If you were not expecting this email, you can ignore it.';
  return { from: config.from, to: [email], subject: `${action} | Baseline Arena`, text };
};

export class AdminEmailDeliveryError extends Error {
  constructor({ retryable, status = null }) {
    super('Admin email provider request failed');
    this.retryable = retryable;
    this.status = status;
  }
}

export const createResendTransport = ({ apiKey, fetchImpl = fetch }) => ({
  async send(payload, id) {
    let response;
    try {
      response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `admin-auth/${id}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new AdminEmailDeliveryError({ retryable: true });
    }
    if (!response.ok) {
      throw new AdminEmailDeliveryError({
        status: response.status,
        retryable: [408, 409, 429].includes(response.status) || response.status >= 500,
      });
    }
  },
});
