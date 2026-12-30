// Razorpay server-side client powered by the official `razorpay` Node.js SDK.
// Credentials are read strictly from environment variables and NEVER exposed to the frontend.

import crypto from 'node:crypto';
import Razorpay from 'razorpay';

let cachedClient = null;
let cachedCredHash = '';

export function getPublicRazorpayConfig() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const hasSecret = Boolean((process.env.RAZORPAY_KEY_SECRET || '').trim());
  const hasWebhookSecret = Boolean((process.env.RAZORPAY_WEBHOOK_SECRET || '').trim());

  let mode = 'unconfigured';
  if (keyId.startsWith('rzp_live_') && hasSecret) mode = 'live';
  else if (keyId.startsWith('rzp_test_') && hasSecret) mode = 'test';

  return {
    keyId: mode !== 'unconfigured' ? keyId : null,
    mode,
    configured: mode !== 'unconfigured',
    webhookConfigured: hasWebhookSecret
  };
}

function getRazorpayClient() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    const err = new Error('Razorpay credentials are not configured on the server.');
    err.code = 'RAZORPAY_NOT_CONFIGURED';
    err.status = 503;
    throw err;
  }

  const credKey = crypto.createHash('sha256').update(`${keyId}:${keySecret}`).digest('hex');
  if (!cachedClient || cachedCredHash !== credKey) {
    cachedClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
    cachedCredHash = credKey;
  }
  return cachedClient;
}

function mapRazorpayError(error, fallbackMessage) {
  const statusCode = Number(error?.statusCode || error?.status || 500);
  const description =
    error?.error?.description ||
    error?.error?.reason ||
    error?.description ||
    error?.message ||
    fallbackMessage;

  const mapped = new Error(description);
  mapped.details = error?.error || null;
  if (statusCode === 401) {
    mapped.code = 'RAZORPAY_AUTH_FAILED';
    mapped.status = 401;
  } else if (statusCode === 400) {
    mapped.code = 'RAZORPAY_BAD_REQUEST';
    mapped.status = 400;
  } else {
    mapped.code = 'RAZORPAY_API_ERROR';
    mapped.status = 500;
  }
  return mapped;
}

export async function createRazorpayOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
  const amount = Math.round(Number(amountPaise));
  if (!Number.isFinite(amount) || amount < 100) {
    const err = new Error('Order amount must be at least 100 paise (₹1).');
    err.code = 'INVALID_AMOUNT';
    err.status = 400;
    throw err;
  }

  const client = getRazorpayClient();
  try {
    return await client.orders.create({
      amount,
      currency,
      receipt,
      payment_capture: 1,
      notes
    });
  } catch (error) {
    throw mapRazorpayError(error, 'Razorpay order creation failed.');
  }
}

export async function fetchRazorpayPayment(paymentId) {
  if (!paymentId || typeof paymentId !== 'string') {
    const err = new Error('Valid payment ID is required.');
    err.code = 'INVALID_PAYMENT_ID';
    err.status = 400;
    throw err;
  }
  const client = getRazorpayClient();
  try {
    return await client.payments.fetch(paymentId);
  } catch (error) {
    throw mapRazorpayError(error, 'Unable to verify payment with Razorpay.');
  }
}

export function formatRazorpayMethod(paymentEntity = {}) {
  const method = String(paymentEntity.method || '').toLowerCase();
  if (method === 'upi') {
    const vpa = paymentEntity.vpa ? ` (${paymentEntity.vpa})` : '';
    return `UPI${vpa}`;
  }
  if (method === 'card') {
    const net = paymentEntity.card?.network || '';
    const last4 = paymentEntity.card?.last4 || '';
    return `Card ${net} ${last4 ? '•••• ' + last4 : ''}`.trim();
  }
  if (method === 'netbanking') {
    return `NetBanking${paymentEntity.bank ? ' (' + paymentEntity.bank + ')' : ''}`;
  }
  if (method === 'wallet') {
    return `Wallet${paymentEntity.wallet ? ' (' + paymentEntity.wallet + ')' : ''}`;
  }
  return method ? method.toUpperCase() : 'Razorpay';
}
