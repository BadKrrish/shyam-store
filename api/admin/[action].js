import { ALLOWED_ORDER_STATUSES } from '../../lib/catalog.js';
import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import {
  buildAdminCookie,
  createAdminSessionToken,
  getAdminSessionFromReq,
  isAdminAuthConfigured,
  readJsonBody,
  requireAdmin,
  sendJson,
  verifyAdminCredentials
} from '../../lib/security.js';

function extractAction(req) {
  if (req.query?.action) return String(req.query.action).trim().toLowerCase();
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const match = url.pathname.match(/\/api\/admin\/([^/]+)/);
  return match ? match[1].toLowerCase() : '';
}

export default async function handler(req, res) {
  const action = extractAction(req);

  if (action === 'session') {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
    const configured = isAdminAuthConfigured();
    const session = configured ? getAdminSessionFromReq(req) : null;
    return sendJson(res, 200, {
      configured,
      authenticated: Boolean(session),
      email: session ? session.email : null
    });
  }

  if (action === 'login') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    if (!isAdminAuthConfigured()) {
      return sendJson(res, 503, {
        error: 'Admin login is not configured yet. Set ADMIN_EMAIL, ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH), and ADMIN_SESSION_SECRET in Vercel environment variables.',
        code: 'ADMIN_NOT_CONFIGURED'
      });
    }
    let body;
    try { body = await readJsonBody(req); } catch (_) { return sendJson(res, 400, { error: 'Invalid JSON request body.' }); }
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    if (!verifyAdminCredentials(email, password)) {
      return sendJson(res, 401, { error: 'Invalid administrator email or password.' });
    }
    const token = createAdminSessionToken(email);
    res.setHeader('Set-Cookie', buildAdminCookie(token));
    return sendJson(res, 200, { authenticated: true, email });
  }

  if (action === 'logout') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    res.setHeader('Set-Cookie', buildAdminCookie('', 0));
    return sendJson(res, 200, { authenticated: false });
  }

  // All remaining admin routes strictly require a valid signed HttpOnly session cookie
  if (!requireAdmin(req, res)) return;
  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }
  const store = getStore();
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (action === 'overview') {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
    try {
      const search = url.searchParams.get('search') || '';
      const paymentFilter = url.searchParams.get('payment') || 'all';
      const data = await store.getAdminOverview({ search, paymentFilter });
      return sendJson(res, 200, data);
    } catch (err) {
      console.error('GET /api/admin/overview error:', err);
      return sendJson(res, 500, { error: 'Unable to load admin overview.' });
    }
  }

  if (action === 'orders') {
    if (req.method !== 'PATCH') return sendJson(res, 405, { error: 'Method not allowed' });
    let body;
    try { body = await readJsonBody(req); } catch (_) { return sendJson(res, 400, { error: 'Invalid JSON request body.' }); }
    const orderId = String(body?.orderId || '').trim();
    const status = String(body?.status || '').trim();
    if (!orderId || !ALLOWED_ORDER_STATUSES.includes(status)) {
      return sendJson(res, 400, { error: 'Valid orderId and status are required.' });
    }
    try {
      const updated = await store.updateOrderStatus(orderId, status);
      if (!updated) return sendJson(res, 404, { error: 'Order not found.' });
      return sendJson(res, 200, { order: updated });
    } catch (err) {
      console.error('PATCH /api/admin/orders error:', err);
      return sendJson(res, 500, { error: 'Unable to update order status.' });
    }
  }

  if (action === 'products') {
    try {
      if (req.method === 'GET') {
        const products = await store.listProducts();
        return sendJson(res, 200, { products });
      }
      if (req.method === 'POST' || req.method === 'PUT') {
        const body = await readJsonBody(req);
        const id = String(body?.id || `prod-${Date.now()}`).trim().slice(0, 80);
        const name = String(body?.name || '').trim().slice(0, 140);
        if (!name) return sendJson(res, 400, { error: 'Product name is required.' });
        const price = body?.price === '' || body?.price === null || body?.price === undefined ? null : Math.max(0, Math.round(Number(body.price)));
        const stock = body?.stock === '' || body?.stock === null || body?.stock === undefined ? null : Math.max(0, Math.round(Number(body.stock)));
        if (price !== null && !Number.isFinite(price)) return sendJson(res, 400, { error: 'Invalid price.' });
        if (stock !== null && !Number.isFinite(stock)) return sendJson(res, 400, { error: 'Invalid stock.' });
        const category = String(body?.category || 'Oversized T-Shirts').trim().slice(0, 60);
        const saved = await store.upsertProduct({
          id,
          name,
          price,
          comparePrice: body?.comparePrice ? Math.round(Number(body.comparePrice)) : null,
          stock,
          available: body?.available !== false,
          category,
          tags: Array.isArray(body?.tags) && body.tags.length ? body.tags : [category, 'Men’s Wear', 'New Arrivals'],
          colors: Array.isArray(body?.colors) && body.colors.length ? body.colors : [{ name: 'Black', hex: '#181817' }],
          sizes: Array.isArray(body?.sizes) && body.sizes.length ? body.sizes : ['S', 'M', 'L', 'XL', 'XXL'],
          img: typeof body?.img === 'string' ? body.img : null,
          images: body?.images && typeof body.images === 'object' ? body.images : {},
          desc: String(body?.desc || '').trim().slice(0, 1000),
          sortOrder: Number.isFinite(Number(body?.sortOrder)) ? Number(body.sortOrder) : 0
        });
        return sendJson(res, req.method === 'POST' ? 201 : 200, { product: saved });
      }
      if (req.method === 'DELETE') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) return sendJson(res, 400, { error: 'Product id is required.' });
        const ok = await store.deleteProduct(id);
        if (!ok) return sendJson(res, 404, { error: 'Product not found.' });
        return sendJson(res, 200, { deleted: true, id });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      console.error(`${req.method} /api/admin/products error:`, err);
      return sendJson(res, 500, { error: 'Unable to manage product.' });
    }
  }

  return sendJson(res, 404, { error: `Unknown admin action: ${action}` });
}
