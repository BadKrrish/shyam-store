import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { toPublicOrderSummary } from '../../lib/handlers.js';
import { sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const orderId = (url.searchParams.get('orderId') || '').trim();
  if (!orderId) {
    return sendJson(res, 400, { error: 'orderId query parameter is required.' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Order database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }

  try {
    const order = await getStore().getOrderById(orderId);
    if (!order) {
      return sendJson(res, 404, { error: `No order found with ID ${orderId}.` });
    }
    return sendJson(res, 200, { order: toPublicOrderSummary(order) });
  } catch (err) {
    console.error('GET /api/orders/track error:', err);
    return sendJson(res, 500, { error: 'Unable to fetch order tracking details.' });
  }
}
