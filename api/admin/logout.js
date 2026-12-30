import { buildAdminCookie, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  res.setHeader('Set-Cookie', buildAdminCookie('', 0));
  return sendJson(res, 200, { authenticated: false });
}
