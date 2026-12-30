// Server-side single source of truth for catalog defaults, coupons, and pricing.
// NEVER trust prices, discounts, shipping, or totals sent from the frontend.

export const COUPONS = Object.freeze({
  SHYAM15: { pct: 0.15, label: '15% OFF' },
  WELCOME10: { pct: 0.10, label: '10% OFF' }
});

export const FREE_SHIPPING_THRESHOLD = 2999;
export const STANDARD_SHIPPING_FEE = 199;
export const EXPRESS_SHIPPING_FEE = 299;
export const COD_FEE = 49;

export const ALLOWED_ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'Confirmed',
  'Packed',
  'Shipped',
  'Delivered',
  'Cancelled',
  'PAYMENT_FAILED'
];

export const DEFAULT_CATALOG = [
  {
    id: 'nyc-segr-oversized-jersey-tee',
    name: 'NYC Contrast-Collar Oversized Jersey Tee',
    price: 699,
    comparePrice: null,
    stock: null,
    available: true,
    category: 'Oversized T-Shirts',
    tags: ['Men’s Wear', 'Oversized T-Shirts', 'New Arrivals', 'Best Sellers'],
    colors: [{ name: 'Black & White', hex: '#141413' }],
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    img: null,
    images: { front: null, back: null, model: null },
    desc: 'Relaxed oversized black jersey-style t-shirt with contrast white polo collar, layered V-neck trim, embroidered NYC crest badge, and SEGR diamond chest graphic.',
    sortOrder: 0
  },
  {
    id: 'striped-knit-sweater',
    name: 'Black & Ivory Striped Knit Sweater',
    price: 1199,
    comparePrice: null,
    stock: null,
    available: true,
    category: 'Hoodies & Sweatshirts',
    tags: ['Men’s Wear', 'Hoodies & Sweatshirts', 'New Arrivals', 'Best Sellers'],
    colors: [{ name: 'Ivory & Black Stripe', hex: '#EDEAE2' }],
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    img: null,
    images: { front: null, back: null, model: null },
    desc: 'Horizontal black-and-ivory striped ribbed knit sweater shown on model.',
    sortOrder: 1
  },
  {
    id: 'textured-sleeve-set',
    name: 'Black Textured-Sleeve Hoodie & Wide Trousers',
    price: 1299,
    comparePrice: null,
    stock: null,
    available: true,
    category: 'Hoodies & Sweatshirts',
    tags: ['Men’s Wear', 'Hoodies & Sweatshirts', 'Jeans & Trousers', 'New Arrivals', 'Best Sellers'],
    colors: [{ name: 'Black & Speckled Grey', hex: '#181817' }],
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    img: null,
    images: { front: null, back: null, model: null },
    desc: 'Black hooded top with speckled monochrome knit sleeves styled with relaxed black wide-leg trousers.',
    sortOrder: 2
  },
  {
    id: 'off-grid-zip-jacket',
    name: '“OFF GRID” Colorblock Zip Jacket',
    price: 1499,
    comparePrice: null,
    stock: null,
    available: true,
    category: 'Jackets',
    tags: ['Men’s Wear', 'Jackets', 'New Arrivals', 'Best Sellers'],
    colors: [{ name: 'White & Grey Block', hex: '#D8D8D6' }],
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    img: null,
    images: { front: null, back: null, model: null },
    desc: 'Structured zip-up jacket featuring “OFF GRID” chest lettering, crest badge, and contrast shoulder panels.',
    sortOrder: 3
  },
  {
    id: 'fitted-black-tee-denim',
    name: 'Essential Black Crew Tee (Denim Styling)',
    price: 699,
    comparePrice: null,
    stock: null,
    available: true,
    category: 'Oversized T-Shirts',
    tags: ['Men’s Wear', 'Oversized T-Shirts', 'Jeans & Trousers', 'New Arrivals', 'Best Sellers'],
    colors: [{ name: 'Black', hex: '#121211' }],
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    img: null,
    images: { front: null, back: null, model: null },
    desc: 'Minimalist black short-sleeve crew-neck tee paired with relaxed washed denim and black belt.',
    sortOrder: 4
  }
];

export function validateCustomerInput(raw = {}) {
  const name = String(raw.name || '').trim();
  const email = String(raw.email || '').trim().toLowerCase();
  const phone = String(raw.phone || '').replace(/[^\d+]/g, '').trim();
  const address = String(raw.address || '').trim();
  const city = String(raw.city || '').trim();
  const state = String(raw.state || '').trim();
  const pin = String(raw.pin || '').trim();

  if (name.length < 2 || name.length > 100) {
    return { ok: false, error: 'Please enter a valid full name (2–100 characters).' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 13) {
    return { ok: false, error: 'Please enter a valid 10-digit Indian phone number.' };
  }
  if (address.length < 5 || address.length > 300) {
    return { ok: false, error: 'Please enter a complete delivery address.' };
  }
  if (city.length < 2 || city.length > 80) {
    return { ok: false, error: 'Please enter a valid city.' };
  }
  if (state.length < 2 || state.length > 80) {
    return { ok: false, error: 'Please select a delivery state.' };
  }
  if (!/^\d{6}$/.test(pin)) {
    return { ok: false, error: 'Please enter a valid 6-digit Indian PIN code.' };
  }

  return {
    ok: true,
    customer: { name, email, phone, address, city, state, pin }
  };
}

/**
 * Computes authoritative order totals strictly from server-side catalog records.
 * Returns integer rupee amounts AND integer paise (`amountPaise`) for Razorpay.
 */
export function calculateOrderTotals(rawItems, options, productMap) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'Your shopping bag is empty.' };
  }
  if (rawItems.length > 30) {
    return { ok: false, error: 'Too many line items in a single order.' };
  }

  const deliveryMode = options?.deliveryMode === 'express' ? 'express' : 'standard';
  const paymentMethod = options?.paymentMethod === 'cod' ? 'cod' : 'razorpay';
  const requestedCoupon = String(options?.couponCode || '').trim().toUpperCase();
  const coupon = requestedCoupon && COUPONS[requestedCoupon] ? COUPONS[requestedCoupon] : null;
  const appliedCouponCode = coupon ? requestedCoupon : '';

  const normalizedItems = [];
  const qtyByProduct = new Map();
  let subtotal = 0;

  for (const rawItem of rawItems) {
    const id = String(rawItem?.id || '').trim();
    const product = productMap.get(id);
    if (!product) {
      return { ok: false, error: `Product not found: ${id || 'unknown'}` };
    }
    if (product.available === false) {
      return { ok: false, error: `${product.name} is currently unavailable.` };
    }
    if (product.price === null || product.price === undefined || !Number.isFinite(Number(product.price)) || Number(product.price) <= 0) {
      return { ok: false, error: `${product.name} does not have a valid price configured.` };
    }

    const qty = Number(rawItem?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      return { ok: false, error: `Invalid quantity for ${product.name}.` };
    }

    const totalQtyForProduct = (qtyByProduct.get(id) || 0) + qty;
    if (product.stock !== null && product.stock !== undefined && totalQtyForProduct > Number(product.stock)) {
      return {
        ok: false,
        error: product.stock <= 0
          ? `${product.name} is out of stock.`
          : `Only ${product.stock} unit(s) left in stock for ${product.name}.`
      };
    }
    qtyByProduct.set(id, totalQtyForProduct);

    const allowedSizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ['M'];
    const requestedSize = String(rawItem?.size || '').trim();
    const size = allowedSizes.includes(requestedSize)
      ? requestedSize
      : (allowedSizes.includes('M') ? 'M' : allowedSizes[0]);

    const color = String(rawItem?.color || (product.colors?.[0]?.name || 'Default')).trim().slice(0, 60);
    const unitPrice = Math.round(Number(product.price));
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;

    normalizedItems.push({
      id: product.id,
      name: product.name,
      category: product.category,
      size,
      color,
      qty,
      price: unitPrice,
      lineTotal
    });
  }

  const discount = coupon ? Math.round(subtotal * coupon.pct) : 0;
  const afterDiscount = Math.max(0, subtotal - discount);

  let shipping = 0;
  if (afterDiscount > 0) {
    if (deliveryMode === 'express') {
      shipping = EXPRESS_SHIPPING_FEE;
    } else {
      shipping = afterDiscount >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
    }
  }

  const codFee = paymentMethod === 'cod' && afterDiscount > 0 ? COD_FEE : 0;
  const total = afterDiscount + shipping + codFee;
  const amountPaise = total * 100;

  if (total <= 0 || amountPaise < 100) {
    return { ok: false, error: 'Order total must be at least ₹1.' };
  }

  return {
    ok: true,
    items: normalizedItems,
    deliveryMode,
    paymentMethod,
    couponCode: appliedCouponCode,
    subtotal,
    discount,
    shipping,
    codFee,
    total,
    amountPaise,
    currency: 'INR'
  };
}
