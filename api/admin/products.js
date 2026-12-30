import { getStore, isDatabaseConfigured } from '../../lib/db.js';
import { readJsonBody, requireAdmin, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (!requireAdmin(req, res)) return;

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, { error: 'Database is not configured.', code: 'DATABASE_NOT_CONFIGURED' });
  }

  const store = getStore();

  try {
    if (req.method === 'GET') {
      const products = await store.listProducts();
      return sendJson(res, 200, { products });
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const body = await readJsonBody(req);
      const id = String(body?.id || `prod-${Date.now()}`).trim().slice(0, 80);
      const name = String(body?.name || '').trim().slice(0, 140);
      if (!name) {
        return sendJson(res, 400, { error: 'Product name is required.' });
      }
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
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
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
