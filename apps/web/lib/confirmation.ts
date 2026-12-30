import { randomBytes } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { getEarlyAccessPool } from './earlyAccessServer';
import { digest } from './adminFactor';
import { mailConfig } from './campaignServer';
export async function sendConfirmation(email: string) {
  const pool = getEarlyAccessPool();
  if (!pool) throw Error('Database unavailable');
  const config = mailConfig();
  const token = randomBytes(32).toString('hex');
  const result = await pool.query(
    `INSERT INTO public.bondi_pending(email,token_hash,expires)
 SELECT email,$2,now()+interval '24 hours' FROM public.early_access_signups WHERE email=$1 AND confirmed_at IS NULL AND unsubscribed_at IS NULL AND marketing_consent
 ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires WHERE bondi_pending.expires<now()+interval '23 hours 50 minutes'`,
    [email, digest(token)]
  );
  if (!result.rowCount) return;
  try {
    await createTransport(config.smtp).sendMail({
      from: 'Bondi Poker <admin@bondipoker.com>',
      to: { name: '', address: email },
      subject: 'Confirm your Bondi Poker email updates',
      text: `Confirm your subscription within 24 hours using this link. If you did not request updates, ignore this email.\n\n${config.origin}/confirm-subscription#${token}`,
    });
  } catch (error) {
    await pool.query('DELETE FROM public.bondi_pending WHERE token_hash=$1', [digest(token)]);
    throw error;
  }
}
