import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { requireAdmin, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  if (!requireAdmin(req, res)) return;

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }

  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const search = url.searchParams.get('search') || '';
    const paymentFilter = url.searchParams.get('payment') || 'all';
    const data = await getStore().getAdminOverview({ search, paymentFilter });
    return sendJson(res, 200, data);
  } catch (err) {
    console.error('GET /api/admin/overview error:', err);
    return sendJson(res, 500, { error: 'Unable to load admin overview.' });
  }
}
