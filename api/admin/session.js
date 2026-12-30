import { getAdminSessionFromReq, isAdminAuthConfigured, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const configured = isAdminAuthConfigured();
  const session = configured ? getAdminSessionFromReq(req) : null;
  return sendJson(res, 200, {
    configured,
    authenticated: Boolean(session),
    email: session ? session.email : null
  });
}
