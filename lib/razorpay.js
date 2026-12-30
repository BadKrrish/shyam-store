// Minimal zero-dependency Razorpay REST API client using Node native fetch.

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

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

function getAuthHeader() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    const err = new Error('Razorpay credentials are not configured on the server.');
    err.code = 'RAZORPAY_NOT_CONFIGURED';
    err.status = 503;
    throw err;
  }
  return 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
}

export async function createRazorpayOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
  const authHeader = getAuthHeader();
  const res = await fetch(`${RAZORPAY_API_BASE}/orders`, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency,
      receipt,
      payment_capture: 1,
      notes
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.description || data?.error?.reason || `Razorpay order creation failed (${res.status})`;
    const err = new Error(msg);
    err.code = 'RAZORPAY_ORDER_ERROR';
    err.status = 502;
    err.details = data?.error || null;
    throw err;
  }
  return data;
}

export async function fetchRazorpayPayment(paymentId) {
  const authHeader = getAuthHeader();
  const res = await fetch(`${RAZORPAY_API_BASE}/payments/${encodeURIComponent(paymentId)}`, {
    method: 'GET',
    headers: { Authorization: authHeader }
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.description || `Unable to verify payment with Razorpay (${res.status})`;
    const err = new Error(msg);
    err.code = 'RAZORPAY_FETCH_ERROR';
    err.status = 502;
    throw err;
  }
  return data;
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
