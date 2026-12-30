import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { fetchRazorpayPayment } from '../../lib/razorpay.js';
import { sendOrderConfirmationEmail } from '../../lib/email.js';
import { handleVerifyPayment } from '../../lib/handlers.js';
import { readJsonBody, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    return sendJson(res, 400, { error: 'Invalid JSON request body.' });
  }

  try {
    const result = await handleVerifyPayment({
      body,
      store: getStore(),
      razorpay: { fetchPayment: fetchRazorpayPayment },
      keySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
      emailSender: sendOrderConfirmationEmail
    });
    return sendJson(res, result.status, result.payload);
  } catch (err) {
    console.error('POST /api/payments/verify error:', err);
    return sendJson(res, err.status || 500, {
      error: err.message || 'Unable to verify payment.',
      code: err.code || 'PAYMENT_VERIFY_ERROR'
    });
  }
}
