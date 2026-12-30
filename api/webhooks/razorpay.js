import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { sendOrderConfirmationEmail } from '../../lib/email.js';
import { handleRazorpayWebhook } from '../../lib/handlers.js';
import { readRawBody, sendJson } from '../../lib/security.js';

// Disable automatic body parsing so HMAC signature verification uses exact raw bytes
export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req);
  } catch (_) {
    return sendJson(res, 400, { error: 'Unable to read webhook request body.' });
  }

  try {
    const result = await handleRazorpayWebhook({
      rawBody,
      headers: req.headers,
      store: getStore(),
      webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
      emailSender: sendOrderConfirmationEmail
    });
    return sendJson(res, result.status, result.payload);
  } catch (err) {
    console.error('POST /api/webhooks/razorpay error:', err);
    return sendJson(res, 500, { error: 'Webhook processing error.' });
  }
}
