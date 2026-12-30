import type { NextApiRequest, NextApiResponse } from 'next';
import { requireAdminAnalytics } from '../../../lib/adminAuth';
import { getNakamaConfig } from '../../../lib/nakamaClient';
export default async function report(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!(await requireAdminAnalytics(req, res))) return;
  const cfg = getNakamaConfig();
  const response = await fetch(
    `${cfg.useSSL ? 'https' : 'http'}://${cfg.host}:${cfg.port}/v2/rpc/pdh_player_report`,
    {
      method: 'POST',
      headers: { Authorization: req.headers.authorization!, 'Content-Type': 'application/json' },
      body: JSON.stringify(
        JSON.stringify({ cursor: req.body?.cursor, adminProof: process.env.BONDI_REPORT_KEY })
      ),
      signal: AbortSignal.timeout(7000),
      redirect: 'error',
    }
  );
  if (!response.ok) return res.status(503).end();
  const data = await response.json();
  return res.json(JSON.parse(data.payload));
}
