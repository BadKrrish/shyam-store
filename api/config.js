import { getPublicRazorpayConfig } from '../lib/razorpay.js';
import { isDatabaseConfigured } from '../lib/db.js';
import { isEmailConfigured } from '../lib/email.js';
import { isAdminAuthConfigured, sendJson } from '../lib/security.js';
import { COUPONS, FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE, EXPRESS_SHIPPING_FEE, COD_FEE } from '../lib/catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const rzp = getPublicRazorpayConfig();
  return sendJson(res, 200, {
    razorpayKeyId: rzp.keyId, // Public Key ID only — NEVER exposes RAZORPAY_KEY_SECRET
    razorpayMode: rzp.mode,
    paymentsConfigured: rzp.configured,
    webhookConfigured: rzp.webhookConfigured,
    dbConfigured: isDatabaseConfigured(),
    emailConfigured: isEmailConfigured(),
    adminConfigured: isAdminAuthConfigured(),
    codEnabled: true,
    pricing: {
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      standardShippingFee: STANDARD_SHIPPING_FEE,
      expressShippingFee: EXPRESS_SHIPPING_FEE,
      codFee: COD_FEE,
      coupons: Object.entries(COUPONS).map(([code, meta]) => ({ code, label: meta.label }))
    }
  });
}
