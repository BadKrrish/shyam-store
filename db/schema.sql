-- SHYAM-WEAR — THE IDENTITY
-- PostgreSQL Schema for Vercel Serverless Commerce & Razorpay Payments
-- Compatible with Neon, Supabase, and Vercel Postgres.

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
  payment_method TEXT NOT NULL, -- 'razorpay' | 'cod'
  payment_status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'PAID' | 'FAILED' | 'COD_PENDING'
  order_status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT', -- 'PENDING_PAYMENT' | 'Confirmed' | 'Packed' | 'Shipped' | 'Delivered' | 'Cancelled' | 'PAYMENT_FAILED'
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
  source TEXT NOT NULL, -- 'verify_api' | 'webhook' | 'failure_api' | 'cod'
  raw_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_events_order_id ON payment_events (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_events_created_at ON payment_events (created_at DESC);

-- Idempotency ledger for Razorpay webhooks (prevents duplicate processing)
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
