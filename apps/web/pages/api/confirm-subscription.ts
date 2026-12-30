import type { NextApiRequest, NextApiResponse } from 'next';
import { sendEarlyAccessEmailAlert } from '../../lib/emailAlerts';
import { getEarlyAccessPool, notifyEarlyAccessSignup } from '../../lib/earlyAccessServer';
import { digest } from '../../lib/adminFactor';
export default async function confirm(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  const token = req.body?.token;
  if (typeof token !== 'string' || !/^\w{64}$/.test(token)) return res.status(400).end();
  const pool = getEarlyAccessPool();
  if (!pool) return res.status(503).end();
  const result = await pool.query(
    'WITH verified AS (DELETE FROM public.bondi_pending WHERE token_hash=$1 AND expires>now() RETURNING email) UPDATE public.early_access_signups s SET confirmed_at=now() FROM verified v WHERE s.email=v.email AND s.unsubscribed_at IS NULL AND s.marketing_consent AND s.confirmed_at IS NULL RETURNING s.email,s.name,s.source,s.referrer,s.utm_source AS "utmSource",s.utm_medium AS "utmMedium",s.utm_campaign AS "utmCampaign",s.marketing_consent AS "marketingConsent",s.created_at AS "createdAt"',
    [digest(token)]
  );
  if (result.rowCount) {
    const row = result.rows[0];
    const signup = { ...row, createdAt: row.createdAt.toISOString() };
    await Promise.allSettled([notifyEarlyAccessSignup(signup), sendEarlyAccessEmailAlert(signup)]);
  }
  return res.status(result.rowCount ? 200 : 400).end();
}
