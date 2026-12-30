import type { NextApiRequest, NextApiResponse } from 'next';
import { clearAdminSessionCookie } from '../../../lib/adminAuth';
import { revokeFactor } from '../../../lib/adminFactor';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<{ ok: true } | { error: string }>
) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (
    req.headers['x-bondi-logout'] !== '1' ||
    (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
  ) {
    return res.status(403).json({ error: 'Same-origin sign-out required.' });
  }
  try {
    await revokeFactor(req, res, clearAdminSessionCookie());
  } catch {
    return res.status(503).json({ error: 'Could not verify session revocation.' });
  }
  return res.status(200).json({ ok: true });
}
