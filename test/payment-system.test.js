import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { calculateOrderTotals, DEFAULT_CATALOG, validateCustomerInput } from '../lib/catalog.js';
import {
  createAdminSessionToken,
  verifyAdminCredentials,
  verifyAdminSessionToken,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature
} from '../lib/security.js';
import {
  handleCreateOrder,
  handlePaymentFailure,
  handleRazorpayWebhook,
  handleVerifyPayment
} from '../lib/handlers.js';

const TEST_KEY_SECRET = 'test_rzp_secret_abc123456';
const TEST_WEBHOOK_SECRET = 'test_webhook_secret_xyz789';

function signPayment(orderId, paymentId, secret = TEST_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(rawBody, secret = TEST_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

// In-memory ACID-like mock store implementing the exact same contract as lib/db.js
function createMockStore() {
  const products = new Map(
    DEFAULT_CATALOG.map((p) => [p.id, { ...p, stock: 10 }])
  );
  const orders = new Map();
  const webhookEvents = new Set();
  const paymentEvents = [];
  let rzpSeq = 1;

  return {
    products,
    orders,
    webhookEvents,
    paymentEvents,
    nextRazorpayOrderId: () => `order_TEST${String(rzpSeq++).padStart(4, '0')}`,
    async listProducts() {
      return [...products.values()];
    },
    async getProductMap() {
      return new Map([...products.entries()].map(([k, v]) => [k, { ...v }]));
    },
    async createOrder(order) {
      const saved = {
        ...order,
        date: '2026-12-30',
        status: order.orderStatus,
        inventoryDeducted: false,
        confirmationEmailSent: false,
        emailStatus: 'pending',
        paidAt: null,
        razorpayPaymentId: null,
        razorpaySignatureVerified: false,
        razorpayMethodDetail: null,
        failureCode: null,
        failureReason: null
      };
      if (saved.paymentMethod === 'cod') {
        for (const it of saved.items) {
          const p = products.get(it.id);
          if (p && p.stock !== null) p.stock = Math.max(0, p.stock - it.qty);
        }
        saved.inventoryDeducted = true;
      }
      orders.set(saved.id, saved);
      return { ...saved };
    },
    async getOrderById(id) {
      const o = orders.get(id);
      return o ? { ...o } : null;
    },
    async getOrderByRazorpayOrderId(rzpOrderId) {
      for (const o of orders.values()) {
        if (o.razorpayOrderId === rzpOrderId) return { ...o };
      }
      return null;
    },
    async markOrderPaidAtomic({ orderId, razorpayOrderId, razorpayPaymentId, methodDetail, signatureVerified, source, eventType }) {
      const current = orderId ? orders.get(orderId) : await this.getOrderByRazorpayOrderId(razorpayOrderId).then((r) => (r ? orders.get(r.id) : null));
      if (!current) return { found: false, alreadyPaid: false, order: null };
      const alreadyPaid = current.paymentStatus === 'PAID';
      if (!current.inventoryDeducted) {
        for (const it of current.items) {
          const p = products.get(it.id);
          if (p && p.stock !== null) p.stock = Math.max(0, p.stock - it.qty);
        }
        current.inventoryDeducted = true;
      }
      current.paymentStatus = 'PAID';
      if (['PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(current.orderStatus)) {
        current.orderStatus = 'Confirmed';
        current.status = 'Confirmed';
      }
      current.razorpayPaymentId = current.razorpayPaymentId || razorpayPaymentId || null;
      current.razorpaySignatureVerified = current.razorpaySignatureVerified || Boolean(signatureVerified);
      current.razorpayMethodDetail = methodDetail || current.razorpayMethodDetail;
      current.failureCode = null;
      current.failureReason = null;
      current.paidAt = current.paidAt || new Date().toISOString();
      paymentEvents.push({ orderId: current.id, eventType, status: 'PAID', source, razorpayPaymentId });
      return { found: true, alreadyPaid, order: { ...current } };
    },
    async markOrderFailedAtomic({ orderId, razorpayOrderId, razorpayPaymentId, errorCode, errorDescription, source, eventType }) {
      const current = orderId ? orders.get(orderId) : await this.getOrderByRazorpayOrderId(razorpayOrderId).then((r) => (r ? orders.get(r.id) : null));
      if (!current) return { found: false, ignoredAlreadyPaid: false, order: null };
      if (current.paymentStatus === 'PAID') {
        paymentEvents.push({ orderId: current.id, eventType, status: 'IGNORED_ALREADY_PAID', source });
        return { found: true, ignoredAlreadyPaid: true, order: { ...current } };
      }
      current.paymentStatus = 'FAILED';
      current.orderStatus = 'PAYMENT_FAILED';
      current.status = 'PAYMENT_FAILED';
      current.failureCode = errorCode;
      current.failureReason = errorDescription;
      paymentEvents.push({ orderId: current.id, eventType, status: 'FAILED', source, razorpayPaymentId });
      return { found: true, ignoredAlreadyPaid: false, order: { ...current } };
    },
    async claimEmailSend(orderId) {
      const o = orders.get(orderId);
      if (!o || o.confirmationEmailSent || o.emailStatus === 'sending') return false;
      o.emailStatus = 'sending';
      return true;
    },
    async markEmailResult(orderId, sent, status) {
      const o = orders.get(orderId);
      if (!o) return;
      if (sent) o.confirmationEmailSent = true;
      o.emailStatus = status;
    },
    async tryRecordWebhookEvent({ eventId }) {
      if (webhookEvents.has(eventId)) return false;
      webhookEvents.add(eventId);
      return true;
    }
  };
}

const VALID_CUSTOMER = {
  name: 'Aarav Patel',
  email: 'aarav@example.in',
  phone: '9820012345',
  address: '14 Civil Lines, Near Clock Tower',
  city: 'Raipur',
  state: 'Chhattisgarh',
  pin: '492001'
};

describe('SHYAM-WEAR Payment System & Security', () => {
  let store;
  let sentEmails;
  let mockRazorpay;
  let emailSender;

  beforeEach(() => {
    store = createMockStore();
    sentEmails = [];
    emailSender = async (order) => {
      sentEmails.push(order.id);
      return { sent: true, status: 'sent' };
    };
    mockRazorpay = {
      isConfigured: () => true,
      getKeyId: () => 'rzp_test_mockkey',
      getMode: () => 'test',
      createOrder: async ({ amountPaise, currency, receipt }) => ({
        id: store.nextRazorpayOrderId(),
        amount: amountPaise,
        currency,
        receipt
      }),
      fetchPayment: async (paymentId) => ({
        id: paymentId,
        order_id: mockRazorpay._lastOrderId,
        amount: mockRazorpay._lastAmountPaise,
        currency: 'INR',
        status: 'captured',
        method: 'upi',
        vpa: 'aarav@okicici'
      })
    };
  });

  it('calculates authoritative totals server-side and ignores client price tampering', async () => {
    const productMap = await store.getProductMap();
    const res = calculateOrderTotals(
      [{ id: 'nyc-segr-oversized-jersey-tee', size: 'L', qty: 2, price: 1 }], // attempted ₹1 tamper!
      { couponCode: 'SHYAM15', deliveryMode: 'standard', paymentMethod: 'razorpay' },
      productMap
    );
    assert.equal(res.ok, true);
    assert.equal(res.subtotal, 1398); // 2 * ₹699, NOT ₹2!
    assert.equal(res.discount, 210); // Math.round(1398 * 0.15)
    assert.equal(res.shipping, 199); // < ₹2999
    assert.equal(res.total, 1387);
    assert.equal(res.amountPaise, 138700);
  });

  it('applies free shipping at ₹2,999+ and COD fee only for COD', async () => {
    const productMap = await store.getProductMap();
    const prepaid = calculateOrderTotals(
      [{ id: 'off-grid-zip-jacket', size: 'M', qty: 2 }], // ₹2,998
      { deliveryMode: 'standard', paymentMethod: 'razorpay' },
      productMap
    );
    assert.equal(prepaid.shipping, 199);

    const freeShip = calculateOrderTotals(
      [{ id: 'off-grid-zip-jacket', size: 'M', qty: 3 }], // ₹4,497
      { deliveryMode: 'standard', paymentMethod: 'razorpay' },
      productMap
    );
    assert.equal(freeShip.shipping, 0);
    assert.equal(freeShip.codFee, 0);

    const cod = calculateOrderTotals(
      [{ id: 'nyc-segr-oversized-jersey-tee', size: 'M', qty: 1 }],
      { deliveryMode: 'standard', paymentMethod: 'cod' },
      productMap
    );
    assert.equal(cod.codFee, 49);
    assert.equal(cod.total, 699 + 199 + 49);
  });

  it('validates customer input and blocks insufficient stock', async () => {
    assert.equal(validateCustomerInput({ ...VALID_CUSTOMER, pin: '123' }).ok, false);
    assert.equal(validateCustomerInput({ ...VALID_CUSTOMER, email: 'bad-email' }).ok, false);
    assert.equal(validateCustomerInput({ ...VALID_CUSTOMER, phone: '1234' }).ok, false);
    assert.equal(validateCustomerInput(VALID_CUSTOMER).ok, true);

    const productMap = await store.getProductMap();
    const overStock = calculateOrderTotals(
      [{ id: 'nyc-segr-oversized-jersey-tee', size: 'M', qty: 15 }],
      { paymentMethod: 'razorpay' },
      productMap
    );
    assert.equal(overStock.ok, false);
  });

  it('verifies UPI payment end-to-end, deducts stock once, and sends email once (even on duplicate verify)', async () => {
    const created = await handleCreateOrder({
      body: {
        customer: VALID_CUSTOMER,
        items: [{ id: 'nyc-segr-oversized-jersey-tee', size: 'L', qty: 2 }],
        deliveryMode: 'standard',
        paymentMethod: 'razorpay'
      },
      store,
      razorpay: mockRazorpay,
      emailSender
    });

    assert.equal(created.status, 201);
    assert.equal(created.payload.amountPaise, (1398 + 199) * 100);
    // Stock NOT deducted before payment verification!
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 10);

    const paymentId = 'pay_UPI_SUCCESS_001';
    const sig = signPayment(created.payload.razorpayOrderId, paymentId);
    mockRazorpay._lastOrderId = created.payload.razorpayOrderId;
    mockRazorpay._lastAmountPaise = created.payload.amountPaise;

    const verify1 = await handleVerifyPayment({
      body: {
        orderId: created.payload.orderId,
        razorpay_order_id: created.payload.razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig
      },
      store,
      razorpay: mockRazorpay,
      keySecret: TEST_KEY_SECRET,
      emailSender
    });
    assert.equal(verify1.status, 200);
    assert.equal(verify1.payload.verified, true);
    assert.equal(verify1.payload.order.paymentStatus, 'PAID');
    assert.equal(verify1.payload.order.orderStatus, 'Confirmed');
    assert.equal(verify1.payload.order.paymentLabel, 'PAID · UPI (aarav@okicici)');
    assert.equal(verify1.payload.order.razorpayPaymentRef, paymentId);
    assert.equal(verify1.payload.order.razorpayOrderRef, created.payload.razorpayOrderId);
    assert.equal(verify1.payload.order.deliveryEstimate, 'Standard Delivery (3–5 business days)');
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 8);
    assert.equal(sentEmails.length, 1);

    // Duplicate verify call must be idempotent
    const verify2 = await handleVerifyPayment({
      body: {
        orderId: created.payload.orderId,
        razorpay_order_id: created.payload.razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig
      },
      store,
      razorpay: mockRazorpay,
      keySecret: TEST_KEY_SECRET,
      emailSender
    });
    assert.equal(verify2.status, 200);
    assert.equal(verify2.payload.alreadyPaid, true);
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 8); // NOT deducted twice!
    assert.equal(sentEmails.length, 1); // Email NOT sent twice!
  });

  it('rejects tampered payment signatures and amount mismatches', async () => {
    const created = await handleCreateOrder({
      body: {
        customer: VALID_CUSTOMER,
        items: [{ id: 'nyc-segr-oversized-jersey-tee', size: 'M', qty: 1 }],
        paymentMethod: 'razorpay'
      },
      store,
      razorpay: mockRazorpay,
      emailSender
    });

    const badSig = await handleVerifyPayment({
      body: {
        orderId: created.payload.orderId,
        razorpay_order_id: created.payload.razorpayOrderId,
        razorpay_payment_id: 'pay_FAKE_001',
        razorpay_signature: 'deadbeef'.repeat(8)
      },
      store,
      razorpay: mockRazorpay,
      keySecret: TEST_KEY_SECRET,
      emailSender
    });
    assert.equal(badSig.status, 400);
    assert.equal(store.orders.get(created.payload.orderId).paymentStatus, 'FAILED');
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 10);
    assert.equal(sentEmails.length, 0);

    // Retry with valid signature BUT mismatched amount from Razorpay API
    const paymentId = 'pay_UNDERPAID_001';
    const validSig = signPayment(created.payload.razorpayOrderId, paymentId);
    mockRazorpay._lastOrderId = created.payload.razorpayOrderId;
    mockRazorpay._lastAmountPaise = 100; // ₹1 instead of ₹898
    const underpaid = await handleVerifyPayment({
      body: {
        orderId: created.payload.orderId,
        razorpay_order_id: created.payload.razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: validSig
      },
      store,
      razorpay: mockRazorpay,
      keySecret: TEST_KEY_SECRET,
      emailSender
    });
    assert.equal(underpaid.status, 400);
    assert.equal(store.orders.get(created.payload.orderId).paymentStatus, 'FAILED');
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 10);
  });

  it('supports failed payment followed by successful retry', async () => {
    const created = await handleCreateOrder({
      body: {
        customer: VALID_CUSTOMER,
        items: [{ id: 'nyc-segr-oversized-jersey-tee', size: 'S', qty: 1 }],
        paymentMethod: 'razorpay'
      },
      store,
      razorpay: mockRazorpay,
      emailSender
    });

    // First attempt fails
    const failRes = await handlePaymentFailure({
      body: {
        orderId: created.payload.orderId,
        razorpay_order_id: created.payload.razorpayOrderId,
        code: 'BAD_REQUEST_ERROR',
        description: 'UPI collect request declined by customer.'
      },
      store
    });
    assert.equal(failRes.status, 200);
    assert.equal(failRes.payload.paymentStatus, 'FAILED');
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 10);

    // Retry succeeds
    const paymentId = 'pay_RETRY_OK';
    mockRazorpay._lastOrderId = created.payload.razorpayOrderId;
    mockRazorpay._lastAmountPaise = created.payload.amountPaise;
    const retryRes = await handleVerifyPayment({
      body: {
        orderId: created.payload.orderId,
        razorpay_order_id: created.payload.razorpayOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signPayment(created.payload.razorpayOrderId, paymentId)
      },
      store,
      razorpay: mockRazorpay,
      keySecret: TEST_KEY_SECRET,
      emailSender
    });
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.payload.order.paymentStatus, 'PAID');
    assert.equal(retryRes.payload.order.orderStatus, 'Confirmed');
    assert.equal(store.products.get('nyc-segr-oversized-jersey-tee').stock, 9);
    assert.equal(sentEmails.length, 1);
  });

  it('verifies webhook signatures, handles duplicate events idempotently, and ignores late payment.failed after PAID', async () => {
    const created = await handleCreateOrder({
      body: {
        customer: VALID_CUSTOMER,
        items: [{ id: 'striped-knit-sweater', size: 'L', qty: 1 }],
        paymentMethod: 'razorpay'
      },
      store,
      razorpay: mockRazorpay,
      emailSender
    });

    const paidPayload = JSON.stringify({
      event: 'order.paid',
      created_at: 1798600000,
      payload: {
        payment: {
          entity: {
            id: 'pay_WEBHOOK_001',
            order_id: created.payload.razorpayOrderId,
            amount: created.payload.amountPaise,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
            vpa: 'customer@ybl'
          }
        }
      }
    });
    const rawBuf = Buffer.from(paidPayload, 'utf8');

    // Invalid signature rejected
    const badWh = await handleRazorpayWebhook({
      rawBody: rawBuf,
      headers: { 'x-razorpay-signature': 'bad_sig', 'x-razorpay-event-id': 'evt_1' },
      store,
      webhookSecret: TEST_WEBHOOK_SECRET,
      emailSender
    });
    assert.equal(badWh.status, 401);

    // Valid webhook marks PAID & deducts stock once
    const goodSig = signWebhook(rawBuf);
    const wh1 = await handleRazorpayWebhook({
      rawBody: rawBuf,
      headers: { 'x-razorpay-signature': goodSig, 'x-razorpay-event-id': 'evt_1' },
      store,
      webhookSecret: TEST_WEBHOOK_SECRET,
      emailSender
    });
    assert.equal(wh1.status, 200);
    assert.equal(wh1.payload.paymentStatus, 'PAID');
    assert.equal(store.products.get('striped-knit-sweater').stock, 9);
    assert.equal(sentEmails.length, 1);

    // Duplicate webhook event acknowledged & skipped
    const whDup = await handleRazorpayWebhook({
      rawBody: rawBuf,
      headers: { 'x-razorpay-signature': goodSig, 'x-razorpay-event-id': 'evt_1' },
      store,
      webhookSecret: TEST_WEBHOOK_SECRET,
      emailSender
    });
    assert.equal(whDup.status, 200);
    assert.equal(whDup.payload.duplicate, true);
    assert.equal(store.products.get('striped-knit-sweater').stock, 9);
    assert.equal(sentEmails.length, 1);

    // Delayed payment.failed after PAID MUST NOT downgrade order!
    const lateFailPayload = Buffer.from(
      JSON.stringify({
        event: 'payment.failed',
        created_at: 1798600100,
        payload: {
          payment: {
            entity: {
              id: 'pay_LATE_FAIL',
              order_id: created.payload.razorpayOrderId,
              error_code: 'GATEWAY_ERROR',
              error_description: 'Delayed failure'
            }
          }
        }
      }),
      'utf8'
    );
    const lateFail = await handleRazorpayWebhook({
      rawBody: lateFailPayload,
      headers: { 'x-razorpay-signature': signWebhook(lateFailPayload), 'x-razorpay-event-id': 'evt_2' },
      store,
      webhookSecret: TEST_WEBHOOK_SECRET,
      emailSender
    });
    assert.equal(lateFail.status, 200);
    assert.equal(lateFail.payload.ignoredAlreadyPaid, true);
    assert.equal(store.orders.get(created.payload.orderId).paymentStatus, 'PAID');
  });

  it('enforces COD stock deduction and confirmation email once', async () => {
    const cod = await handleCreateOrder({
      body: {
        customer: VALID_CUSTOMER,
        items: [{ id: 'fitted-black-tee-denim', size: 'M', qty: 1 }],
        paymentMethod: 'cod'
      },
      store,
      razorpay: mockRazorpay,
      emailSender
    });
    assert.equal(cod.status, 201);
    assert.equal(cod.payload.paymentStatus, 'COD_PENDING');
    assert.equal(cod.payload.orderStatus, 'Confirmed');
    assert.equal(store.products.get('fitted-black-tee-denim').stock, 9);
    assert.equal(sentEmails.length, 1);
  });

  it('validates admin credentials and signed session tokens securely', () => {
    process.env.ADMIN_EMAIL = 'owner@shyamlabel.in';
    process.env.ADMIN_PASSWORD = 'UltraStrongPassword!99';
    process.env.ADMIN_SESSION_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    assert.equal(verifyAdminCredentials('owner@shyamlabel.in', 'wrong'), false);
    assert.equal(verifyAdminCredentials('other@shyamlabel.in', 'UltraStrongPassword!99'), false);
    assert.equal(verifyAdminCredentials('owner@shyamlabel.in', 'UltraStrongPassword!99'), true);

    const token = createAdminSessionToken('owner@shyamlabel.in');
    const verified = verifyAdminSessionToken(token);
    assert.ok(verified);
    assert.equal(verified.email, 'owner@shyamlabel.in');
    assert.equal(verifyAdminSessionToken(token + 'x'), null);
  });
});
