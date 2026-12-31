import pg from 'pg';
import { DEFAULT_CATALOG } from './catalog.js';

const { Pool } = pg;

let pool = null;
let initPromise = null;

export function isDatabaseConfigured() {
  return Boolean((process.env.DATABASE_URL || '').trim());
}

function getPool() {
  if (!isDatabaseConfigured()) {
    const err = new Error(
      'Database is not configured. Set DATABASE_URL (PostgreSQL — Neon / Supabase / Vercel Postgres) in Vercel environment variables.'
    );
    err.code = 'DATABASE_NOT_CONFIGURED';
    err.status = 503;
    throw err;
  }
  if (!pool) {
    const connStr = process.env.DATABASE_URL.trim();
    const isLocal = /localhost|127\.0\.0\.1/.test(connStr);
    pool = new Pool({
      connectionString: connStr,
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocal ? false : { rejectUnauthorized: false }
    });
  }
  return pool;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER CHECK (price IS NULL OR price >= 0),
  compare_price INTEGER CHECK (compare_price IS NULL OR compare_price >= 0),
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),
  available BOOLEAN NOT NULL DEFAULT TRUE,
  category TEXT NOT NULL,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  colors JSONB NOT NULL DEFAULT '[]'::jsonb,
  sizes JSONB NOT NULL DEFAULT '[]'::jsonb,
  img TEXT,
  images JSONB NOT NULL DEFAULT '{}'::jsonb,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  shipping_address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pin TEXT NOT NULL,
  delivery_mode TEXT NOT NULL DEFAULT 'standard',
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'PENDING',
  order_status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  razorpay_signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  razorpay_method_detail TEXT,
  failure_code TEXT,
  failure_reason TEXT,
  coupon_code TEXT,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  shipping INTEGER NOT NULL DEFAULT 0 CHECK (shipping >= 0),
  cod_fee INTEGER NOT NULL DEFAULT 0 CHECK (cod_fee >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  items JSONB NOT NULL,
  inventory_deducted BOOLEAN NOT NULL DEFAULT FALSE,
  confirmation_email_sent BOOLEAN NOT NULL DEFAULT FALSE,
  email_status TEXT NOT NULL DEFAULT 'pending',
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders (payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_customer_email ON orders (LOWER(customer_email));
CREATE INDEX IF NOT EXISTS idx_orders_razorpay_order_id ON orders (razorpay_order_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id BIGSERIAL PRIMARY KEY,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  amount_paise INTEGER,
  currency TEXT DEFAULT 'INR',
  method TEXT,
  error_code TEXT,
  error_description TEXT,
  source TEXT NOT NULL,
  raw_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_events_order_id ON payment_events (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_events_created_at ON payment_events (created_at DESC);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function ensureDbInitialized() {
  const p = getPool();
  if (!initPromise) {
    initPromise = (async () => {
      await p.query(SCHEMA_SQL);
      const countRes = await p.query('SELECT COUNT(*)::int AS cnt FROM products');
      if (countRes.rows[0].cnt === 0) {
        for (const prod of DEFAULT_CATALOG) {
          await p.query(
            `INSERT INTO products (id, name, price, compare_price, stock, available, category, tags, colors, sizes, img, images, description, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12::jsonb,$13,$14)
             ON CONFLICT (id) DO NOTHING`,
            [
              prod.id,
              prod.name,
              prod.price,
              prod.comparePrice,
              prod.stock,
              prod.available,
              prod.category,
              JSON.stringify(prod.tags),
              JSON.stringify(prod.colors),
              JSON.stringify(prod.sizes),
              prod.img,
              JSON.stringify(prod.images || {}),
              prod.desc,
              prod.sortOrder ?? 0
            ]
          );
        }
      }
      // Update existing seeded products still using the old default size list to M only
      await p.query(
        `UPDATE products
         SET sizes = '["M"]'::jsonb, updated_at = NOW()
         WHERE sizes = '["S","M","L","XL","XXL"]'::jsonb`
      );
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return p;
}

function mapProductRow(row) {
  return {
    id: row.id,
    name: row.name,
    price: row.price === null ? null : Number(row.price),
    comparePrice: row.compare_price === null ? null : Number(row.compare_price),
    stock: row.stock === null ? null : Number(row.stock),
    available: Boolean(row.available),
    category: row.category,
    tags: Array.isArray(row.tags) ? row.tags : [],
    colors: Array.isArray(row.colors) ? row.colors : [],
    sizes: Array.isArray(row.sizes) ? row.sizes : ['M'],
    img: row.img || null,
    images: row.images || {},
    desc: row.description || '',
    sortOrder: Number(row.sort_order || 0)
  };
}

function mapOrderRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    date: row.order_date instanceof Date ? row.order_date.toISOString().slice(0, 10) : String(row.order_date).slice(0, 10),
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    shippingAddress: row.shipping_address,
    city: row.city,
    state: row.state,
    pin: row.pin,
    deliveryMode: row.delivery_mode,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    orderStatus: row.order_status,
    status: row.order_status,
    razorpayOrderId: row.razorpay_order_id || null,
    razorpayPaymentId: row.razorpay_payment_id || null,
    razorpaySignatureVerified: Boolean(row.razorpay_signature_verified),
    razorpayMethodDetail: row.razorpay_method_detail || null,
    failureCode: row.failure_code || null,
    failureReason: row.failure_reason || null,
    couponCode: row.coupon_code || '',
    subtotal: Number(row.subtotal),
    discount: Number(row.discount),
    shipping: Number(row.shipping),
    codFee: Number(row.cod_fee),
    total: Number(row.total),
    amountPaise: Number(row.amount_paise),
    currency: row.currency || 'INR',
    items: Array.isArray(row.items) ? row.items : [],
    inventoryDeducted: Boolean(row.inventory_deducted),
    confirmationEmailSent: Boolean(row.confirmation_email_sent),
    emailStatus: row.email_status || 'pending',
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null
  };
}

export function createPostgresStore() {
  return {
    async listProducts() {
      const p = await ensureDbInitialized();
      const res = await p.query('SELECT * FROM products ORDER BY sort_order ASC, created_at DESC');
      return res.rows.map(mapProductRow);
    },

    async getProductMap() {
      const products = await this.listProducts();
      return new Map(products.map((prod) => [prod.id, prod]));
    },

    async upsertProduct(prod) {
      const p = await ensureDbInitialized();
      const res = await p.query(
        `INSERT INTO products (id, name, price, compare_price, stock, available, category, tags, colors, sizes, img, images, description, sort_order, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12::jsonb,$13,$14,NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           price = EXCLUDED.price,
           compare_price = EXCLUDED.compare_price,
           stock = EXCLUDED.stock,
           available = EXCLUDED.available,
           category = EXCLUDED.category,
           tags = EXCLUDED.tags,
           colors = EXCLUDED.colors,
           sizes = EXCLUDED.sizes,
           img = COALESCE(EXCLUDED.img, products.img),
           images = CASE WHEN EXCLUDED.images = '{}'::jsonb THEN products.images ELSE EXCLUDED.images END,
           description = EXCLUDED.description,
           updated_at = NOW()
         RETURNING *`,
        [
          prod.id,
          prod.name,
          prod.price,
          prod.comparePrice ?? null,
          prod.stock,
          prod.available !== false,
          prod.category,
          JSON.stringify(prod.tags || [prod.category, 'New Arrivals']),
          JSON.stringify(prod.colors || [{ name: 'Black', hex: '#181817' }]),
          JSON.stringify(prod.sizes || ['M']),
          prod.img || null,
          JSON.stringify(prod.images || {}),
          prod.desc || '',
          prod.sortOrder ?? 0
        ]
      );
      return mapProductRow(res.rows[0]);
    },

    async deleteProduct(id) {
      const p = await ensureDbInitialized();
      const res = await p.query('DELETE FROM products WHERE id = $1 RETURNING id', [id]);
      return res.rowCount > 0;
    },

    async createOrder(order) {
      const p = await ensureDbInitialized();
      const client = await p.connect();
      try {
        await client.query('BEGIN');
        const res = await client.query(
          `INSERT INTO orders (
            id, customer_name, customer_email, customer_phone, shipping_address, city, state, pin,
            delivery_mode, payment_method, payment_status, order_status, razorpay_order_id,
            coupon_code, subtotal, discount, shipping, cod_fee, total, amount_paise, currency, items, inventory_deducted
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,
            $9,$10,$11,$12,$13,
            $14,$15,$16,$17,$18,$19,$20,$21,$22::jsonb,FALSE
          ) RETURNING *`,
          [
            order.id,
            order.customerName,
            order.customerEmail,
            order.customerPhone,
            order.shippingAddress,
            order.city,
            order.state,
            order.pin,
            order.deliveryMode,
            order.paymentMethod,
            order.paymentStatus,
            order.orderStatus,
            order.razorpayOrderId || null,
            order.couponCode || null,
            order.subtotal,
            order.discount,
            order.shipping,
            order.codFee,
            order.total,
            order.amountPaise,
            order.currency || 'INR',
            JSON.stringify(order.items)
          ]
        );

        let saved = res.rows[0];
        // COD orders deduct stock immediately once
        if (order.paymentMethod === 'cod') {
          for (const item of order.items) {
            await client.query(
              `UPDATE products
               SET stock = GREATEST(0, stock - $1), updated_at = NOW()
               WHERE id = $2 AND stock IS NOT NULL`,
              [item.qty, item.id]
            );
          }
          const upd = await client.query(
            `UPDATE orders SET inventory_deducted = TRUE, updated_at = NOW() WHERE id = $1 RETURNING *`,
            [saved.id]
          );
          saved = upd.rows[0];
          await client.query(
            `INSERT INTO payment_events (order_id, event_type, status, amount_paise, currency, method, source)
             VALUES ($1, 'cod.confirmed', 'COD_PENDING', $2, 'INR', 'COD', 'cod')`,
            [saved.id, saved.amount_paise]
          );
        }

        await client.query('COMMIT');
        return mapOrderRow(saved);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async getOrderById(id) {
      const p = await ensureDbInitialized();
      const res = await p.query('SELECT * FROM orders WHERE UPPER(id) = UPPER($1)', [String(id || '').trim()]);
      return mapOrderRow(res.rows[0]);
    },

    async getOrderByRazorpayOrderId(razorpayOrderId) {
      const p = await ensureDbInitialized();
      const res = await p.query('SELECT * FROM orders WHERE razorpay_order_id = $1', [razorpayOrderId]);
      return mapOrderRow(res.rows[0]);
    },

    async markOrderPaidAtomic({
      orderId,
      razorpayOrderId,
      razorpayPaymentId,
      methodDetail,
      signatureVerified,
      source,
      eventType,
      rawPayload
    }) {
      const p = await ensureDbInitialized();
      const client = await p.connect();
      try {
        await client.query('BEGIN');
        const lookup = orderId
          ? await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId])
          : await client.query('SELECT * FROM orders WHERE razorpay_order_id = $1 FOR UPDATE', [razorpayOrderId]);

        if (lookup.rows.length === 0) {
          await client.query('ROLLBACK');
          return { found: false, alreadyPaid: false, order: null };
        }

        const current = lookup.rows[0];
        const alreadyPaid = current.payment_status === 'PAID';

        // Deduct inventory strictly once
        if (!current.inventory_deducted) {
          const items = Array.isArray(current.items) ? current.items : [];
          for (const item of items) {
            await client.query(
              `UPDATE products
               SET stock = GREATEST(0, stock - $1), updated_at = NOW()
               WHERE id = $2 AND stock IS NOT NULL`,
              [Number(item.qty), item.id]
            );
          }
        }

        const upd = await client.query(
          `UPDATE orders
           SET payment_status = 'PAID',
               order_status = CASE
                 WHEN order_status IN ('PENDING_PAYMENT', 'PAYMENT_FAILED') THEN 'Confirmed'
                 ELSE order_status
               END,
               razorpay_payment_id = COALESCE(razorpay_payment_id, $2),
               razorpay_signature_verified = razorpay_signature_verified OR $3,
               razorpay_method_detail = COALESCE($4, razorpay_method_detail),
               failure_code = NULL,
               failure_reason = NULL,
               inventory_deducted = TRUE,
               paid_at = COALESCE(paid_at, NOW()),
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [current.id, razorpayPaymentId || null, Boolean(signatureVerified), methodDetail || null]
        );

        await client.query(
          `INSERT INTO payment_events (order_id, razorpay_order_id, razorpay_payment_id, event_type, status, amount_paise, currency, method, source, raw_payload)
           VALUES ($1,$2,$3,$4,'PAID',$5,$6,$7,$8,$9::jsonb)`,
          [
            current.id,
            current.razorpay_order_id || razorpayOrderId || null,
            razorpayPaymentId || null,
            eventType || 'payment.verified',
            current.amount_paise,
            current.currency || 'INR',
            methodDetail || null,
            source || 'verify_api',
            rawPayload ? JSON.stringify(rawPayload) : null
          ]
        );

        await client.query('COMMIT');
        return { found: true, alreadyPaid, order: mapOrderRow(upd.rows[0]) };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async markOrderFailedAtomic({
      orderId,
      razorpayOrderId,
      razorpayPaymentId,
      errorCode,
      errorDescription,
      source,
      eventType,
      rawPayload
    }) {
      const p = await ensureDbInitialized();
      const client = await p.connect();
      try {
        await client.query('BEGIN');
        const lookup = orderId
          ? await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId])
          : await client.query('SELECT * FROM orders WHERE razorpay_order_id = $1 FOR UPDATE', [razorpayOrderId]);

        if (lookup.rows.length === 0) {
          await client.query('ROLLBACK');
          return { found: false, ignoredAlreadyPaid: false, order: null };
        }

        const current = lookup.rows[0];
        // Never downgrade a PAID order if a delayed payment.failed event arrives!
        if (current.payment_status === 'PAID') {
          await client.query(
            `INSERT INTO payment_events (order_id, razorpay_order_id, razorpay_payment_id, event_type, status, amount_paise, currency, error_code, error_description, source, raw_payload)
             VALUES ($1,$2,$3,$4,'IGNORED_ALREADY_PAID',$5,$6,$7,$8,$9,$10::jsonb)`,
            [
              current.id,
              current.razorpay_order_id || razorpayOrderId || null,
              razorpayPaymentId || null,
              eventType || 'payment.failed',
              current.amount_paise,
              current.currency || 'INR',
              errorCode || null,
              errorDescription || null,
              source || 'webhook',
              rawPayload ? JSON.stringify(rawPayload) : null
            ]
          );
          await client.query('COMMIT');
          return { found: true, ignoredAlreadyPaid: true, order: mapOrderRow(current) };
        }

        const upd = await client.query(
          `UPDATE orders
           SET payment_status = 'FAILED',
               order_status = 'PAYMENT_FAILED',
               failure_code = $2,
               failure_reason = $3,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [current.id, errorCode || null, errorDescription || 'Payment failed']
        );

        await client.query(
          `INSERT INTO payment_events (order_id, razorpay_order_id, razorpay_payment_id, event_type, status, amount_paise, currency, error_code, error_description, source, raw_payload)
           VALUES ($1,$2,$3,$4,'FAILED',$5,$6,$7,$8,$9,$10::jsonb)`,
          [
            current.id,
            current.razorpay_order_id || razorpayOrderId || null,
            razorpayPaymentId || null,
            eventType || 'payment.failed',
            current.amount_paise,
            current.currency || 'INR',
            errorCode || null,
            errorDescription || 'Payment failed',
            source || 'failure_api',
            rawPayload ? JSON.stringify(rawPayload) : null
          ]
        );

        await client.query('COMMIT');
        return { found: true, ignoredAlreadyPaid: false, order: mapOrderRow(upd.rows[0]) };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async claimEmailSend(orderId) {
      const p = await ensureDbInitialized();
      const res = await p.query(
        `UPDATE orders
         SET email_status = 'sending', updated_at = NOW()
         WHERE id = $1 AND confirmation_email_sent = FALSE AND email_status <> 'sending'
         RETURNING id`,
        [orderId]
      );
      return res.rowCount > 0;
    },

    async markEmailResult(orderId, sent, status) {
      const p = await ensureDbInitialized();
      await p.query(
        `UPDATE orders
         SET confirmation_email_sent = CASE WHEN $2 THEN TRUE ELSE confirmation_email_sent END,
             email_status = $3,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, Boolean(sent), String(status || 'unknown')]
      );
    },

    async tryRecordWebhookEvent({ eventId, eventType, razorpayOrderId, razorpayPaymentId }) {
      const p = await ensureDbInitialized();
      const res = await p.query(
        `INSERT INTO webhook_events (event_id, event_type, razorpay_order_id, razorpay_payment_id)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [eventId, eventType, razorpayOrderId || null, razorpayPaymentId || null]
      );
      return res.rowCount > 0; // true = first time seen, false = duplicate
    },

    async updateOrderStatus(orderId, newStatus) {
      const p = await ensureDbInitialized();
      const res = await p.query(
        `UPDATE orders SET order_status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [orderId, newStatus]
      );
      return mapOrderRow(res.rows[0]);
    },

    async getAdminOverview({ search = '', paymentFilter = 'all' } = {}) {
      const p = await ensureDbInitialized();
      const [ordersRes, eventsRes, products] = await Promise.all([
        p.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 500'),
        p.query('SELECT * FROM payment_events ORDER BY created_at DESC LIMIT 200'),
        this.listProducts()
      ]);

      const allOrders = ordersRes.rows.map(mapOrderRow);
      const q = String(search || '').trim().toLowerCase();
      const pf = String(paymentFilter || 'all').toUpperCase();

      const filteredOrders = allOrders.filter((o) => {
        if (pf !== 'ALL' && o.paymentStatus.toUpperCase() !== pf) return false;
        if (!q) return true;
        return (
          o.id.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.customerEmail.toLowerCase().includes(q) ||
          (o.razorpayPaymentId || '').toLowerCase().includes(q) ||
          (o.razorpayOrderId || '').toLowerCase().includes(q)
        );
      });

      const now = new Date();
      const todayKey = now.toISOString().slice(0, 10);
      const monthKey = now.toISOString().slice(0, 7);

      const paidOrders = allOrders.filter((o) => o.paymentStatus === 'PAID');
      const confirmedRevenueOrders = allOrders.filter(
        (o) => (o.paymentStatus === 'PAID' || o.paymentStatus === 'COD_PENDING') && o.orderStatus !== 'Cancelled'
      );

      const totalRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
      const grossOrderValue = confirmedRevenueOrders.reduce((s, o) => s + o.total, 0);
      const dailyRevenue = paidOrders
        .filter((o) => (o.paidAt || o.date).slice(0, 10) === todayKey)
        .reduce((s, o) => s + o.total, 0);
      const monthlyRevenue = paidOrders
        .filter((o) => (o.paidAt || o.date).slice(0, 7) === monthKey)
        .reduce((s, o) => s + o.total, 0);
      const failedCount = allOrders.filter((o) => o.paymentStatus === 'FAILED').length;
      const pendingCount = allOrders.filter((o) => o.paymentStatus === 'PENDING').length;

      const payments = eventsRes.rows.map((e) => ({
        id: Number(e.id),
        orderId: e.order_id,
        razorpayOrderId: e.razorpay_order_id,
        razorpayPaymentId: e.razorpay_payment_id,
        eventType: e.event_type,
        status: e.status,
        amountPaise: e.amount_paise === null ? null : Number(e.amount_paise),
        amount: e.amount_paise === null ? null : Number(e.amount_paise) / 100,
        method: e.method,
        errorCode: e.error_code,
        errorDescription: e.error_description,
        source: e.source,
        createdAt: e.created_at ? new Date(e.created_at).toISOString() : null
      }));

      return {
        stats: {
          totalRevenue,
          grossOrderValue,
          dailyRevenue,
          monthlyRevenue,
          paidOrders: paidOrders.length,
          activeOrders: confirmedRevenueOrders.length,
          failedPayments: failedCount,
          pendingPayments: pendingCount,
          avgOrderValue: paidOrders.length ? Math.round(totalRevenue / paidOrders.length) : 0,
          productCount: products.length
        },
        orders: filteredOrders,
        payments,
        products
      };
    }
  };
}

let defaultStore = null;
export function getStore() {
  if (!defaultStore) {
    defaultStore = createPostgresStore();
  }
  return defaultStore;
}
