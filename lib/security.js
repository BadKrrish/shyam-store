import crypto from 'node:crypto';

export const ADMIN_COOKIE_NAME = 'shyam_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Burn comparable time before returning false
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRazorpayPaymentSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const payload = `${orderId}|${paymentId}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return timingSafeEqualStr(expected, String(signature).trim().toLowerCase());
}

export function verifyRazorpayWebhookSignature({ rawBody, signature, secret }) {
  if (!rawBody || !signature || !secret) return false;
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expected = crypto.createHmac('sha256', secret).update(bodyBuf).digest('hex');
  return timingSafeEqualStr(expected, String(signature).trim().toLowerCase());
}

export function generateOrderId() {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const num = String(1000 + crypto.randomInt(0, 9000));
  return `SHY-${year}-${num}-${suffix}`;
}

export function deriveWebhookEventId(reqHeaders, rawBody, parsedPayload) {
  const headerId = reqHeaders?.['x-razorpay-event-id'] || reqHeaders?.['X-Razorpay-Event-Id'];
  if (headerId) return String(headerId).trim();
  const event = parsedPayload?.event || 'unknown';
  const entityId =
    parsedPayload?.payload?.payment?.entity?.id ||
    parsedPayload?.payload?.order?.entity?.id ||
    '';
  const createdAt = parsedPayload?.created_at || '';
  if (entityId) {
    return `${event}:${entityId}:${createdAt}`;
  }
  return crypto.createHash('sha256').update(rawBody).digest('hex');
}

function getSessionSecret() {
  return process.env.ADMIN_SESSION_SECRET || '';
}

export function isAdminAuthConfigured() {
  const email = (process.env.ADMIN_EMAIL || '').trim();
  const pass = process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD_HASH || '';
  const secret = getSessionSecret();
  return Boolean(email && pass && secret.length >= 16);
}

export function verifyAdminCredentials(inputEmail, inputPassword) {
  const configuredEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const configuredPassword = process.env.ADMIN_PASSWORD || '';
  const configuredHash = (process.env.ADMIN_PASSWORD_HASH || '').trim().toLowerCase();

  if (!configuredEmail || (!configuredPassword && !configuredHash)) {
    return false;
  }

  const emailOk = timingSafeEqualStr(
    String(inputEmail || '').trim().toLowerCase(),
    configuredEmail
  );

  let passOk = false;
  if (configuredHash) {
    const incomingHash = crypto
      .createHash('sha256')
      .update(String(inputPassword || ''))
      .digest('hex')
      .toLowerCase();
    passOk = timingSafeEqualStr(incomingHash, configuredHash);
  } else if (configuredPassword) {
    passOk = timingSafeEqualStr(String(inputPassword || ''), configuredPassword);
  }

  return emailOk && passOk;
}

export function createAdminSessionToken(email) {
  const secret = getSessionSecret();
  if (!secret || secret.length < 16) {
    throw new Error('ADMIN_SESSION_SECRET must be at least 16 characters');
  }
  const payloadObj = {
    email: String(email).toLowerCase(),
    role: 'admin',
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyAdminSessionToken(token) {
  const secret = getSessionSecret();
  if (!token || !secret || secret.length < 16) return null;
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  if (!timingSafeEqualStr(expectedSig, sig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload.role !== 'admin') return null;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

export function parseCookies(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

export function getAdminSessionFromReq(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  return verifyAdminSessionToken(cookies[ADMIN_COOKIE_NAME]);
}

export function buildAdminCookie(token, maxAgeSeconds = SESSION_TTL_SECONDS) {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

export function requireAdmin(req, res) {
  if (!isAdminAuthConfigured()) {
    sendJson(res, 503, {
      error: 'Admin authentication is not configured. Set ADMIN_EMAIL, ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH), and ADMIN_SESSION_SECRET in Vercel environment variables.',
      code: 'ADMIN_NOT_CONFIGURED'
    });
    return null;
  }
  const session = getAdminSessionFromReq(req);
  if (!session) {
    sendJson(res, 401, { error: 'Administrator authentication required.', code: 'UNAUTHORIZED' });
    return null;
  }
  return session;
}

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export function readRawBody(req, maxBytes = 2 * 1024 * 1024) {
  if (Buffer.isBuffer(req.rawBody)) return Promise.resolve(req.rawBody);
  if (typeof req.rawBody === 'string') return Promise.resolve(Buffer.from(req.rawBody, 'utf8'));
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === 'string') return Promise.resolve(Buffer.from(req.body, 'utf8'));
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.length > 0) {
    return JSON.parse(req.body);
  }
  const raw = await readRawBody(req);
  if (!raw.length) return {};
  return JSON.parse(raw.toString('utf8'));
}
