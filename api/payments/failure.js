import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { handlePaymentFailure } from '../../lib/handlers.js';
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
    const result = await handlePaymentFailure({ body, store: getStore() });
    return sendJson(res, result.status, result.payload);
  } catch (err) {
    console.error('POST /api/payments/failure error:', err);
    return sendJson(res, 500, { error: 'Unable to record payment failure.' });
  }
}
