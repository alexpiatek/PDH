import { randomBytes, createHash } from 'node:crypto';
import { TOTP } from 'otpauth';
import type { NextApiRequest, NextApiResponse } from 'next';
import { getEarlyAccessPool } from './earlyAccessServer';
const cookie = '__Host-bondi-admin';
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export async function checkFactor(req: NextApiRequest, res: NextApiResponse, uid: string) {
  if (process.env.BONDI_MFA !== 'on') return true;
  // Scope a staged rollout independently of key storage. Missing keys must never bypass MFA.
  const exempt = process.env.BONDI_MFA_TEMP_EXEMPT_ID;
  if (exempt === uid && !JSON.parse(process.env.BONDI_MFA_KEYS || '{}')[uid]) return true;
  const pool = getEarlyAccessPool();
  if (!pool) throw Error('Database unavailable');
  const token = req.cookies[cookie];
  if (
    token &&
    (
      await pool.query(
        'SELECT 1 FROM public.bondi_admin_sessions WHERE uid=$1 AND digest=$2 AND expires>now()',
        [uid, digest(token)]
      )
    ).rowCount
  )
    return true;
  const code = req.headers['x-bondi-otp'];
  if (typeof code === 'string' && /^\d{6}$/.test(code)) {
    const secret = JSON.parse(process.env.BONDI_MFA_KEYS || '{}')[uid];
    const allowed = await pool.query('SELECT public.bondi_allow_signup($1,$2) AS ok', [
      'admin:' + uid,
      'otp:' + uid,
    ]);
    if (secret && allowed.rows[0].ok) {
      const now = Date.now();
      const delta = new TOTP({ secret }).validate({ token: code, timestamp: now, window: 1 });
      if (delta !== null) {
        const value = randomBytes(32).toString('hex');
        const issued = await pool.query(
          "INSERT INTO public.bondi_admin_sessions VALUES($1,$2,$3,now()+interval '10 minutes') ON CONFLICT(uid) DO UPDATE SET step=excluded.step,digest=excluded.digest,expires=excluded.expires WHERE bondi_admin_sessions.step<excluded.step",
          [uid, Math.floor(now / 30000) + delta, digest(value)]
        );
        if (issued.rowCount) {
          res.setHeader(
            'Set-Cookie',
            cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=600'
          );
          return true;
        }
      }
    }
    console.warn('Administrator second factor rejected');
  }
  res.status(428).json({ error: 'Enter a fresh authenticator code to continue.' });
  return false;
}

// Keep the last accepted TOTP step so logout cannot enable replay.
// Match only the presented cookie, even if a replacement session was issued.
export async function revokeFactor(
  req: NextApiRequest,
  res: NextApiResponse,
  legacyCookie: string
) {
  res.setHeader('Set-Cookie', [
    legacyCookie,
    cookie + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
  ]);
  const token = req.cookies[cookie];
  if (!token) return;
  const pool = getEarlyAccessPool();
  if (!pool) throw Error('Database unavailable');
  await pool.query(
    'UPDATE public.bondi_admin_sessions SET expires=now() WHERE digest=$1 AND expires>now()',
    [digest(token)]
  );
}
