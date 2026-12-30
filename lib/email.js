// Order confirmation email sender via Resend REST API (zero npm dependencies).
// Gracefully skips if RESEND_API_KEY / EMAIL_FROM are not configured yet.

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInr(amount) {
  return '₹' + Number(amount || 0).toLocaleString('en-IN');
}

export function isEmailConfigured() {
  return Boolean((process.env.RESEND_API_KEY || '').trim() && (process.env.EMAIL_FROM || '').trim());
}

export function buildOrderEmailHtml(order) {
  const siteUrl = (process.env.PUBLIC_SITE_URL || 'https://shyamwearyouridentity-2.vercel.app').replace(/\/$/, '');
  const trackUrl = `${siteUrl}/?track=${encodeURIComponent(order.id)}`;

  const itemRows = (order.items || [])
    .map(
      (it) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #e6dfd5;font-size:13px;color:#0f0f0e;">
          ${escapeHtml(it.name)}<br/>
          <span style="color:#6e6a63;font-size:11px;">Size: ${escapeHtml(it.size)} · Color: ${escapeHtml(it.color)} · Qty: ${Number(it.qty)}</span>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #e6dfd5;font-size:13px;color:#0f0f0e;text-align:right;white-space:nowrap;">
          ${formatInr(it.lineTotal ?? it.price * it.qty)}
        </td>
      </tr>`
    )
    .join('');

  const paymentLine =
    order.paymentMethod === 'cod'
      ? 'Cash on Delivery (Payable at delivery)'
      : `PAID via ${escapeHtml(order.razorpayMethodDetail || 'Razorpay')}${order.razorpayPaymentId ? ` · Ref: ${escapeHtml(order.razorpayPaymentId)}` : ''}`;

  return `
  <!DOCTYPE html>
  <html>
    <body style="margin:0;padding:0;background:#faf8f5;font-family:Inter,Arial,sans-serif;color:#0f0f0e;">
      <div style="max-width:580px;margin:0 auto;padding:32px 20px;">
        <div style="background:#0f0f0e;color:#faf8f5;padding:28px 24px;text-align:center;">
          <div style="font-family:Georgia,serif;font-size:28px;letter-spacing:0.32em;font-weight:600;">SHYAM</div>
          <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#e6dfd5;margin-top:6px;">Wear Your Identity</div>
        </div>
        <div style="background:#ffffff;border:1px solid #e6dfd5;border-top:none;padding:28px 24px;">
          <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#8b7355;margin:0 0 8px;">Order Confirmed</p>
          <h1 style="font-family:Georgia,serif;font-size:28px;font-weight:400;margin:0 0 12px;">Thank you, ${escapeHtml(order.customerName)}.</h1>
          <p style="font-size:13px;line-height:1.6;color:#444;margin:0 0 20px;">
            Your order <strong>${escapeHtml(order.id)}</strong> has been confirmed and is being prepared for dispatch.
          </p>

          <div style="background:#f2eee8;padding:14px 16px;margin-bottom:20px;font-size:12px;line-height:1.6;">
            <strong>Payment:</strong> ${paymentLine}<br/>
            <strong>Order ID:</strong> ${escapeHtml(order.id)}<br/>
            <strong>Delivery To:</strong> ${escapeHtml(order.customerName)}, ${escapeHtml(order.shippingAddress)}, ${escapeHtml(order.city)}, ${escapeHtml(order.state)} – ${escapeHtml(order.pin)}<br/>
            <strong>Phone:</strong> ${escapeHtml(order.customerPhone)}
          </div>

          <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
            ${itemRows}
          </table>

          <table style="width:100%;border-collapse:collapse;font-size:13px;">
            <tr><td style="padding:4px 0;color:#6e6a63;">Subtotal</td><td style="text-align:right;">${formatInr(order.subtotal)}</td></tr>
            ${order.discount > 0 ? `<tr><td style="padding:4px 0;color:#166534;">Discount${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ''}</td><td style="text-align:right;color:#166534;">−${formatInr(order.discount)}</td></tr>` : ''}
            <tr><td style="padding:4px 0;color:#6e6a63;">Delivery</td><td style="text-align:right;">${order.shipping === 0 ? 'FREE' : formatInr(order.shipping)}</td></tr>
            ${order.codFee > 0 ? `<tr><td style="padding:4px 0;color:#6e6a63;">COD Fee</td><td style="text-align:right;">${formatInr(order.codFee)}</td></tr>` : ''}
            <tr><td style="padding:10px 0 0;border-top:1px solid #0f0f0e;font-weight:700;font-size:15px;">Total Payable</td><td style="padding:10px 0 0;border-top:1px solid #0f0f0e;text-align:right;font-weight:700;font-size:15px;">${formatInr(order.total)}</td></tr>
          </table>

          <div style="text-align:center;margin-top:28px;">
            <a href="${trackUrl}" style="display:inline-block;background:#0f0f0e;color:#faf8f5;text-decoration:none;padding:13px 28px;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;font-weight:600;">
              Track Your Order
            </a>
          </div>
        </div>
        <p style="text-align:center;font-size:11px;color:#6e6a63;margin-top:18px;">
          Questions? Reply to this email or write to hello@shyamlabel.in<br/>
          © ${new Date().getUTCFullYear()} SHYAM-WEAR — THE IDENTITY
        </p>
      </div>
    </body>
  </html>`;
}

export async function sendOrderConfirmationEmail(order) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.EMAIL_FROM || '').trim();
  if (!apiKey || !from) {
    return { sent: false, status: 'skipped_unconfigured' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [order.customerEmail],
        subject: `Order Confirmed · ${order.id} — SHYAM-WEAR`,
        html: buildOrderEmailHtml(order)
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error('Resend email failed:', res.status, errText);
      return { sent: false, status: `failed_${res.status}` };
    }
    return { sent: true, status: 'sent' };
  } catch (err) {
    console.error('Resend email error:', err);
    return { sent: false, status: 'error' };
  }
}
