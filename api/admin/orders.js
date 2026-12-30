import { ALLOWED_ORDER_STATUSES } from '../../lib/catalog.js';
import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { readJsonBody, requireAdmin, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'PATCH') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  if (!requireAdmin(req, res)) return;

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    return sendJson(res, 400, { error: 'Invalid JSON request body.' });
  }

  const orderId = String(body?.orderId || '').trim();
  const status = String(body?.status || '').trim();
  if (!orderId || !ALLOWED_ORDER_STATUSES.includes(status)) {
    return sendJson(res, 400, { error: 'Valid orderId and status are required.' });
  }

  try {
    const updated = await getStore().updateOrderStatus(orderId, status);
    if (!updated) {
      return sendJson(res, 404, { error: 'Order not found.' });
    }
    return sendJson(res, 200, { order: updated });
  } catch (err) {
    console.error('PATCH /api/admin/orders error:', err);
    return sendJson(res, 500, { error: 'Unable to update order status.' });
  }
}
