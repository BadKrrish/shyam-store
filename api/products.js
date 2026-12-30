import { DEFAULT_CATALOG } from '../lib/catalog.js';
import { getStore, isDatabaseConfigured } from '../lib/db.js';
import { sendJson } from '../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 200, { source: 'default', products: DEFAULT_CATALOG });
  }

  try {
    const products = await getStore().listProducts();
    return sendJson(res, 200, { source: 'db', products });
  } catch (err) {
    console.error('GET /api/products error:', err);
    return sendJson(res, 200, { source: 'default', products: DEFAULT_CATALOG, warning: 'Database unavailable' });
  }
}
