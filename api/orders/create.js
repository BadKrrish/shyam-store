import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { createRazorpayOrder, getPublicRazorpayConfig } from '../../lib/razorpay.js';
import { sendOrderConfirmationEmail } from '../../lib/email.js';
import { handleCreateOrder } from '../../lib/handlers.js';
import { readJsonBody, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, {
      error: 'Database is not configured yet. Set DATABASE_URL in Vercel environment variables before accepting orders.',
      code: 'DATABASE_NOT_CONFIGURED'
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    return sendJson(res, 400, { error: 'Invalid JSON request body.' });
  }

  const rzpCfg = getPublicRazorpayConfig();

  try {
    const result = await handleCreateOrder({
      body,
      store: getStore(),
      razorpay: {
        isConfigured: () => rzpCfg.configured,
        getKeyId: () => rzpCfg.keyId,
        getMode: () => rzpCfg.mode,
        createOrder: createRazorpayOrder
      },
      emailSender: sendOrderConfirmationEmail
    });
    return sendJson(res, result.status, result.payload);
  } catch (err) {
    console.error('POST /api/orders/create error:', err);
    return sendJson(res, err.status || 500, {
      error: err.message || 'Unable to create order. Please try again.',
      code: err.code || 'ORDER_CREATE_ERROR'
    });
  }
}
