import type { NextApiRequest, NextApiResponse } from 'next';
import {
  getEarlyAccessPool,
  createEarlyAccessSignup,
  normalizeEmail,
  notifyEarlyAccessSignup,
} from '../../lib/earlyAccessServer';
import { sendEarlyAccessEmailAlert } from '../../lib/emailAlerts';

const SUCCESS_MESSAGE =
  'You\u2019re on the list. We\u2019ll send early access invites, test-night announcements, and launch updates.';

type EarlyAccessResponse =
  | {
      ok: true;
      message: string;
    }
  | {
      ok: false;
      error: string;
    };

type EarlyAccessRequestBody = {
  website?: unknown;
  email?: unknown;
  name?: unknown;
  is18PlusConfirmed?: unknown;
  marketingConsent?: unknown;
  source?: unknown;
  referrer?: unknown;
  utmSource?: unknown;
  utmMedium?: unknown;
  utmCampaign?: unknown;
};

function isPlainObject(value: unknown): value is EarlyAccessRequestBody {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<EarlyAccessResponse>
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  if (!isPlainObject(req.body)) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
  }

  const email = normalizeEmail(req.body.email);
  if (!email) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
  }

  if (req.body.is18PlusConfirmed !== true) {
    return res.status(400).json({ ok: false, error: 'Please confirm you are 18 or older.' });
  }

  if (req.body.marketingConsent !== true) {
    return res.status(400).json({
      ok: false,
      error: 'Please agree to receive Bondi Poker updates before joining the list.',
    });
  }

  res.setHeader('Cache-Control', 'no-store');
  if (req.body.website) return res.status(200).json({ ok: true, message: SUCCESS_MESSAGE });
  try {
    if (process.env.BONDI_SIGNUP_LIMITS === 'on') {
      const pool = getEarlyAccessPool();
      if (!pool) throw new Error('Signup database unavailable');
      const ip = req.headers['x-bondi-client'] || req.socket.remoteAddress;
      const result = await pool.query('SELECT public.bondi_allow_signup($1,$2) AS allowed', [
        ip,
        email,
      ]);
      if (!result.rows[0].allowed) {
        res.setHeader('Retry-After', '900');
        return res
          .status(429)
          .json({ ok: false, error: 'Too many attempts. Please try again later.' });
      }
    }
    const result = await createEarlyAccessSignup({
      email,
      name: typeof req.body.name === 'string' ? req.body.name : undefined,
      is18PlusConfirmed: true,
      marketingConsent: true,
      source: typeof req.body.source === 'string' ? req.body.source : undefined,
      referrer: typeof req.body.referrer === 'string' ? req.body.referrer : undefined,
      utmSource: typeof req.body.utmSource === 'string' ? req.body.utmSource : undefined,
      utmMedium: typeof req.body.utmMedium === 'string' ? req.body.utmMedium : undefined,
      utmCampaign: typeof req.body.utmCampaign === 'string' ? req.body.utmCampaign : undefined,
    });

    if (process.env.BONDI_CONFIRM_EMAIL === 'on') {
      const { sendConfirmation } = await import('../../lib/confirmation');
      await sendConfirmation(email);
    } else if (result.created && result.signup) {
      await Promise.allSettled([
        notifyEarlyAccessSignup(result.signup),
        sendEarlyAccessEmailAlert(result.signup),
      ]);
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      message:
        process.env.BONDI_CONFIRM_EMAIL === 'on'
          ? 'Check your inbox to confirm your subscription if you are new to the list.'
          : SUCCESS_MESSAGE,
    });
  } catch (error) {
    console.error('early access signup failed', (error as { code?: string }).code);
    return res.status(500).json({
      ok: false,
      error: 'Something went wrong while joining the list. Please try again.',
    });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '8kb' } } };
