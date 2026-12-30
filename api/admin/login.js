import {
  buildAdminCookie,
  createAdminSessionToken,
  isAdminAuthConfigured,
  readJsonBody,
  sendJson,
  verifyAdminCredentials
} from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  if (!isAdminAuthConfigured()) {
    return sendJson(res, 503, {
      error: 'Admin login is not configured yet. Set ADMIN_EMAIL, ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH), and ADMIN_SESSION_SECRET in Vercel environment variables.',
      code: 'ADMIN_NOT_CONFIGURED'
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (_) {
    return sendJson(res, 400, { error: 'Invalid JSON request body.' });
  }

  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');

  if (!verifyAdminCredentials(email, password)) {
    return sendJson(res, 401, { error: 'Invalid administrator email or password.' });
  }

  const token = createAdminSessionToken(email);
  res.setHeader('Set-Cookie', buildAdminCookie(token));
  return sendJson(res, 200, { authenticated: true, email });
}
