// Shared, dependency-injectable business logic for payment verification & webhooks.
// Allows unit/integration tests to exercise exact production paths cleanly.

import {
  calculateOrderTotals,
  validateCustomerInput
} from './catalog.js';
import {
  generateOrderId,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  deriveWebhookEventId
} from './security.js';
import { formatRazorpayMethod } from './razorpay.js';

export async function handleCreateOrder({ body, store, razorpay, emailSender }) {
  const custCheck = validateCustomerInput(body?.customer || body);
  if (!custCheck.ok) {
    return { status: 400, payload: { error: custCheck.error } };
  }

  const productMap = await store.getProductMap();
  const pricing = calculateOrderTotals(
    body?.items,
    {
      couponCode: body?.couponCode,
      deliveryMode: body?.deliveryMode,
      paymentMethod: body?.paymentMethod
    },
    productMap
  );

  if (!pricing.ok) {
    return { status: 400, payload: { error: pricing.error } };
  }

  const orderId = generateOrderId();
  const c = custCheck.customer;

  if (pricing.paymentMethod === 'cod') {
    const order = await store.createOrder({
      id: orderId,
      customerName: c.name,
      customerEmail: c.email,
      customerPhone: c.phone,
      shippingAddress: c.address,
      city: c.city,
      state: c.state,
      pin: c.pin,
      deliveryMode: pricing.deliveryMode,
      paymentMethod: 'cod',
      paymentStatus: 'COD_PENDING',
      orderStatus: 'Confirmed',
      razorpayOrderId: null,
      couponCode: pricing.couponCode,
      subtotal: pricing.subtotal,
      discount: pricing.discount,
      shipping: pricing.shipping,
      codFee: pricing.codFee,
      total: pricing.total,
      amountPaise: pricing.amountPaise,
      currency: 'INR',
      items: pricing.items
    });

    // Send confirmation email once (non-fatal if unconfigured)
    let emailStatus = 'skipped_unconfigured';
    if (emailSender && (await store.claimEmailSend(order.id))) {
      const emailRes = await emailSender(order);
      emailStatus = emailRes.status;
      await store.markEmailResult(order.id, emailRes.sent, emailRes.status);
    }

    return {
      status: 201,
      payload: {
        orderId: order.id,
        paymentMethod: 'cod',
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        emailStatus,
        order: toPublicOrderSummary(order)
      }
    };
  }

  // Razorpay Standard Checkout flow — create server-side Razorpay order first
  if (!razorpay.isConfigured()) {
    return {
      status: 503,
      payload: {
        error: 'Razorpay is not configured yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel environment variables.',
        code: 'RAZORPAY_NOT_CONFIGURED'
      }
    };
  }

  const rzpOrder = await razorpay.createOrder({
    amountPaise: pricing.amountPaise,
    currency: 'INR',
    receipt: orderId,
    notes: {
      orderId,
      customerEmail: c.email,
      customerPhone: c.phone
    }
  });

  const savedOrder = await store.createOrder({
    id: orderId,
    customerName: c.name,
    customerEmail: c.email,
    customerPhone: c.phone,
    shippingAddress: c.address,
    city: c.city,
    state: c.state,
    pin: c.pin,
    deliveryMode: pricing.deliveryMode,
    paymentMethod: 'razorpay',
    paymentStatus: 'PENDING',
    orderStatus: 'PENDING_PAYMENT',
    razorpayOrderId: rzpOrder.id,
    couponCode: pricing.couponCode,
    subtotal: pricing.subtotal,
    discount: pricing.discount,
    shipping: pricing.shipping,
    codFee: 0,
    total: pricing.total,
    amountPaise: pricing.amountPaise,
    currency: 'INR',
    items: pricing.items
  });

  return {
    status: 201,
    payload: {
      orderId: savedOrder.id,
      razorpayOrderId: rzpOrder.id,
      amountPaise: savedOrder.amountPaise,
      currency: 'INR',
      keyId: razorpay.getKeyId(),
      mode: razorpay.getMode(),
      customer: {
        name: c.name,
        email: c.email,
        contact: c.phone
      },
      totals: {
        subtotal: savedOrder.subtotal,
        discount: savedOrder.discount,
        shipping: savedOrder.shipping,
        codFee: 0,
        total: savedOrder.total,
        couponCode: savedOrder.couponCode
      },
      items: savedOrder.items
    }
  };
}

export async function handleVerifyPayment({ body, store, razorpay, keySecret, emailSender }) {
  const orderId = String(body?.orderId || '').trim();
  const razorpayOrderId = String(body?.razorpay_order_id || '').trim();
  const razorpayPaymentId = String(body?.razorpay_payment_id || '').trim();
  const razorpaySignature = String(body?.razorpay_signature || '').trim();

  if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return {
      status: 400,
      payload: { error: 'Missing required payment verification parameters.' }
    };
  }

  if (!keySecret) {
    return {
      status: 503,
      payload: { error: 'RAZORPAY_KEY_SECRET is not configured on the server.' }
    };
  }

  const order = await store.getOrderById(orderId);
  if (!order) {
    return { status: 404, payload: { error: 'Order not found.' } };
  }

  if (order.razorpayOrderId !== razorpayOrderId) {
    return {
      status: 400,
      payload: { error: 'Razorpay order ID mismatch. Verification rejected.' }
    };
  }

  // 1. Cryptographic signature verification (timing-safe HMAC-SHA256)
  const signatureOk = verifyRazorpayPaymentSignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
    secret: keySecret
  });

  if (!signatureOk) {
    await store.markOrderFailedAtomic({
      orderId: order.id,
      razorpayOrderId,
      razorpayPaymentId,
      errorCode: 'INVALID_SIGNATURE',
      errorDescription: 'Razorpay payment signature verification failed.',
      source: 'verify_api',
      eventType: 'payment.signature_invalid'
    });
    return {
      status: 400,
      payload: { error: 'Payment signature verification failed. Order was NOT marked paid.' }
    };
  }

  // 2. Confirm directly against Razorpay REST API (amount, currency, status, order_id)
  let methodDetail = 'Razorpay';
  let paymentEntity = null;
  if (razorpay?.fetchPayment) {
    paymentEntity = await razorpay.fetchPayment(razorpayPaymentId);
    if (paymentEntity.order_id && paymentEntity.order_id !== razorpayOrderId) {
      return { status: 400, payload: { error: 'Payment does not belong to this Razorpay order.' } };
    }
    if (Number(paymentEntity.amount) !== Number(order.amountPaise)) {
      return { status: 400, payload: { error: 'Verified payment amount does not match order total.' } };
    }
    if (String(paymentEntity.currency || 'INR').toUpperCase() !== 'INR') {
      return { status: 400, payload: { error: 'Unexpected payment currency.' } };
    }
    if (!['captured', 'authorized'].includes(String(paymentEntity.status || '').toLowerCase())) {
      await store.markOrderFailedAtomic({
        orderId: order.id,
        razorpayOrderId,
        razorpayPaymentId,
        errorCode: paymentEntity.error_code || 'NOT_CAPTURED',
        errorDescription: paymentEntity.error_description || `Payment status is ${paymentEntity.status}`,
        source: 'verify_api',
        eventType: 'payment.not_captured',
        rawPayload: paymentEntity
      });
      return { status: 400, payload: { error: 'Payment has not been completed or captured.' } };
    }
    methodDetail = formatRazorpayMethod(paymentEntity);
  }

  // 3. Atomically mark order PAID & deduct inventory exactly once
  const result = await store.markOrderPaidAtomic({
    orderId: order.id,
    razorpayOrderId,
    razorpayPaymentId,
    methodDetail,
    signatureVerified: true,
    source: 'verify_api',
    eventType: 'payment.verified',
    rawPayload: paymentEntity
      ? { id: paymentEntity.id, status: paymentEntity.status, method: paymentEntity.method, amount: paymentEntity.amount }
      : null
  });

  // 4. Send confirmation email strictly once
  let emailStatus = result.order.emailStatus;
  if (emailSender && (await store.claimEmailSend(result.order.id))) {
    const emailRes = await emailSender(result.order);
    emailStatus = emailRes.status;
    await store.markEmailResult(result.order.id, emailRes.sent, emailRes.status);
  }

  return {
    status: 200,
    payload: {
      verified: true,
      alreadyPaid: result.alreadyPaid,
      emailStatus,
      order: toPublicOrderSummary(result.order)
    }
  };
}

export async function handlePaymentFailure({ body, store }) {
  const orderId = String(body?.orderId || '').trim();
  const razorpayOrderId = String(body?.razorpay_order_id || '').trim();
  const razorpayPaymentId = String(body?.razorpay_payment_id || '').trim();
  const errorCode = String(body?.code || 'PAYMENT_FAILED').trim().slice(0, 80);
  const errorDescription = String(body?.description || body?.reason || 'Payment was not completed.').trim().slice(0, 300);

  if (!orderId && !razorpayOrderId) {
    return { status: 400, payload: { error: 'orderId or razorpay_order_id is required.' } };
  }

  const res = await store.markOrderFailedAtomic({
    orderId: orderId || null,
    razorpayOrderId: razorpayOrderId || null,
    razorpayPaymentId: razorpayPaymentId || null,
    errorCode,
    errorDescription,
    source: 'failure_api',
    eventType: 'payment.failed'
  });

  if (!res.found) {
    return { status: 404, payload: { error: 'Order not found.' } };
  }

  return {
    status: 200,
    payload: {
      recorded: !res.ignoredAlreadyPaid,
      ignoredAlreadyPaid: res.ignoredAlreadyPaid,
      paymentStatus: res.order.paymentStatus,
      orderStatus: res.order.orderStatus
    }
  };
}

export async function handleRazorpayWebhook({ rawBody, headers, store, webhookSecret, emailSender }) {
  if (!webhookSecret) {
    return {
      status: 503,
      payload: { error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' }
    };
  }

  const sig = headers?.['x-razorpay-signature'] || headers?.['X-Razorpay-Signature'];
  if (!sig) {
    return { status: 400, payload: { error: 'Missing X-Razorpay-Signature header.' } };
  }

  const valid = verifyRazorpayWebhookSignature({ rawBody, signature: sig, secret: webhookSecret });
  if (!valid) {
    return { status: 401, payload: { error: 'Invalid webhook signature.' } };
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  } catch (_) {
    return { status: 400, payload: { error: 'Invalid JSON payload.' } };
  }

  const eventType = String(parsed?.event || '');
  const paymentEntity = parsed?.payload?.payment?.entity || null;
  const orderEntity = parsed?.payload?.order?.entity || null;
  const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id || null;
  const razorpayPaymentId = paymentEntity?.id || null;
  const eventId = deriveWebhookEventId(headers, rawBody, parsed);

  // Idempotency guard — duplicate deliveries are acknowledged with 200 and ignored
  const isNew = await store.tryRecordWebhookEvent({
    eventId,
    eventType,
    razorpayOrderId,
    razorpayPaymentId
  });

  if (!isNew) {
    return {
      status: 200,
      payload: { ok: true, duplicate: true, eventId, eventType }
    };
  }

  if (eventType === 'order.paid' || eventType === 'payment.captured') {
    if (!razorpayOrderId) {
      return { status: 200, payload: { ok: true, ignored: 'missing_order_id' } };
    }
    const existing = await store.getOrderByRazorpayOrderId(razorpayOrderId);
    if (!existing) {
      return { status: 200, payload: { ok: true, ignored: 'order_not_found' } };
    }

    const paidAmountPaise = Number(paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount);
    if (Number.isFinite(paidAmountPaise) && paidAmountPaise !== existing.amountPaise) {
      return { status: 200, payload: { ok: true, ignored: 'amount_mismatch' } };
    }

    const paidRes = await store.markOrderPaidAtomic({
      orderId: existing.id,
      razorpayOrderId,
      razorpayPaymentId,
      methodDetail: paymentEntity ? formatRazorpayMethod(paymentEntity) : null,
      signatureVerified: true,
      source: 'webhook',
      eventType,
      rawPayload: { eventId, eventType, paymentId: razorpayPaymentId, amount: paidAmountPaise }
    });

    if (emailSender && (await store.claimEmailSend(paidRes.order.id))) {
      const emailRes = await emailSender(paidRes.order);
      await store.markEmailResult(paidRes.order.id, emailRes.sent, emailRes.status);
    }

    return {
      status: 200,
      payload: {
        ok: true,
        eventType,
        orderId: paidRes.order.id,
        alreadyPaid: paidRes.alreadyPaid,
        paymentStatus: paidRes.order.paymentStatus
      }
    };
  }

  if (eventType === 'payment.failed') {
    if (!razorpayOrderId) {
      return { status: 200, payload: { ok: true, ignored: 'missing_order_id' } };
    }
    const failRes = await store.markOrderFailedAtomic({
      razorpayOrderId,
      razorpayPaymentId,
      errorCode: paymentEntity?.error_code || 'PAYMENT_FAILED',
      errorDescription: paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed',
      source: 'webhook',
      eventType,
      rawPayload: { eventId, eventType, paymentId: razorpayPaymentId }
    });
    return {
      status: 200,
      payload: {
        ok: true,
        eventType,
        ignoredAlreadyPaid: failRes.ignoredAlreadyPaid,
        found: failRes.found
      }
    };
  }

  return { status: 200, payload: { ok: true, ignored: `unhandled_event:${eventType}` } };
}

export function toPublicOrderSummary(order) {
  const deliveryEstimate =
    order.deliveryMode === 'express'
      ? 'Express Air Dispatch (1–2 business days)'
      : 'Standard Delivery (3–5 business days)';
  return {
    id: order.id,
    date: order.date,
    customerName: order.customerName,
    city: order.city,
    state: order.state,
    deliveryMode: order.deliveryMode,
    deliveryEstimate,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    status: order.orderStatus,
    paymentLabel:
      order.paymentMethod === 'cod'
        ? 'Cash on Delivery'
        : order.paymentStatus === 'PAID'
          ? `PAID · ${order.razorpayMethodDetail || 'Razorpay'}`
          : order.paymentStatus === 'FAILED'
            ? 'Payment Failed'
            : 'Payment Pending',
    razorpayOrderRef: order.razorpayOrderId || null,
    razorpayPaymentRef: order.razorpayPaymentId || null,
    couponCode: order.couponCode || '',
    subtotal: order.subtotal,
    discount: order.discount,
    shipping: order.shipping,
    codFee: order.codFee,
    total: order.total,
    currency: order.currency || 'INR',
    items: (order.items || []).map((it) => ({
      id: it.id,
      name: it.name,
      size: it.size,
      color: it.color,
      qty: it.qty,
      price: it.price,
      lineTotal: it.lineTotal ?? it.price * it.qty
    })),
    emailStatus: order.emailStatus,
    paidAt: order.paidAt || null,
    createdAt: order.createdAt || null
  };
}
