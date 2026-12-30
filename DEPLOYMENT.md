# SHYAM-WEAR — THE IDENTITY | Live Payment & Deployment Guide

This repository deploys automatically to Vercel from `main` (`https://shyamwearyouridentity-2.vercel.app/`).

## 1. Backend API Endpoints (8 Serverless Functions — within Vercel Hobby 12-function limit)

| Endpoint | Function File | Method | Auth | Purpose |
| --- | --- | --- | --- | --- |
| `/api/config` | `api/config.js` | `GET` | Public | Returns non-secret checkout configuration (public `RAZORPAY_KEY_ID`, mode, pricing rules) |
| `/api/products` | `api/products.js` | `GET` | Public | Returns live product catalog from PostgreSQL |
| `/api/orders/create` | `api/orders/create.js` | `POST` | Public | Validates customer & stock, recalculates totals server-side, creates Razorpay order (in paise) or COD order |
| `/api/payments/verify` | `api/payments/verify.js` | `POST` | Public | Verifies HMAC-SHA256 signature + Razorpay payment API amount/status, marks order `PAID`, deducts stock once, sends email once |
| `/api/payments/failure` | `api/payments/failure.js` | `POST` | Public | Records failed/dismissed payment attempts without downgrading `PAID` orders |
| `/api/webhooks/razorpay` | `api/webhooks/razorpay.js` | `POST` | HMAC Webhook Signature | Handles `order.paid`, `payment.captured`, `payment.failed` with raw-body verification and idempotency ledger |
| `/api/orders/track?orderId=...` | `api/orders/track.js` | `GET` | Public (non-PII) | Live order payment & fulfillment tracking |
| `/api/admin/login` | `api/admin/[action].js` | `POST` | Admin credentials | Issues signed `HttpOnly` session cookie |
| `/api/admin/logout` | `api/admin/[action].js` | `POST` | Session | Clears admin session cookie |
| `/api/admin/session` | `api/admin/[action].js` | `GET` | Session | Checks active server-verified admin session |
| `/api/admin/overview` | `api/admin/[action].js` | `GET` | Admin Cookie | Daily/monthly/total revenue, orders search/filter, full customer/address/payment details, event ledger, catalog |
| `/api/admin/orders` | `api/admin/[action].js` | `PATCH` | Admin Cookie | Update fulfillment status |
| `/api/admin/products` | `api/admin/[action].js` | `GET/POST/PUT/DELETE` | Admin Cookie | Manage products, prices, inventory, availability, and images |

## 2. Required Vercel Environment Variables

Add these in **Vercel Dashboard → Project → Settings → Environment Variables** (for Production & Preview):

### Razorpay (start with Test Mode first!)
- `RAZORPAY_KEY_ID` — e.g. `rzp_test_xxxxxxxxxxxxx` (later `rzp_live_...`)
- `RAZORPAY_KEY_SECRET` — **Server only, never exposed to browser**
- `RAZORPAY_WEBHOOK_SECRET` — Exact secret entered in Razorpay Webhook settings

### PostgreSQL Database
- `DATABASE_URL` — PostgreSQL connection string (Neon, Supabase, or Vercel Postgres with `?sslmode=require`)
- Tables are created and seeded automatically on first API call. You can also run `db/schema.sql` manually in your DB console.

### Admin Dashboard Authentication
- `ADMIN_EMAIL` — e.g. `owner@shyamlabel.in`
- `ADMIN_PASSWORD` — strong unique password (or `ADMIN_PASSWORD_HASH` as SHA-256 hex)
- `ADMIN_SESSION_SECRET` — random 64-character hex string (`openssl rand -hex 32`)

### Optional: Order Confirmation Emails (Resend)
- `RESEND_API_KEY` — API key from resend.com
- `EMAIL_FROM` — Verified sender, e.g. `SHYAM-WEAR <orders@yourdomain.com>`
- `PUBLIC_SITE_URL` — `https://shyamwearyouridentity-2.vercel.app`

## 3. Razorpay Webhook Setup

1. Open **Razorpay Dashboard → Settings → Webhooks → + Add New Webhook**.
2. **Webhook URL**: `https://shyamwearyouridentity-2.vercel.app/api/webhooks/razorpay`
3. **Secret**: Create a strong random secret and save the **exact same value** in Vercel as `RAZORPAY_WEBHOOK_SECRET`.
4. **Active Events** (select all three):
   - `order.paid`
   - `payment.captured`
   - `payment.failed`
5. Save and redeploy Vercel so the backend picks up all env vars.

## 4. Test Mode → Live Mode Checklist

1. Complete KYC & bank account verification in Razorpay Dashboard (so settlements go directly to your registered bank account).
2. Test end-to-end in **Test Mode** (`rzp_test_...`):
   - UPI success (`success@razorpay`), card failure, dismiss/retry, duplicate webhook delivery, COD order, confirmation email, order tracking, and Admin Dashboard login/search/status update.
3. Switch Razorpay Dashboard toggle from **Test Mode → Live Mode**.
4. Generate **Live API Keys** (`rzp_live_...`) and create the **Live Webhook** with a separate live secret.
5. Replace `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in Vercel **Production** environment variables and **redeploy**.
6. Perform one real ₹1–₹10 / low-value live UPI test transaction and confirm:
   - Order flips to `PAID` in Admin Dashboard with verified `pay_...` reference
   - Stock decrements once
   - Confirmation email arrives once
   - Payment appears in Razorpay Dashboard → Payments → Settlements

## 5. Run Local Verification

```bash
npm install
npm run check
npm test
```
