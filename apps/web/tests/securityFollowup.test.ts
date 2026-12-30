import { it, expect, vi, afterAll } from 'vitest';
import { TOTP, Secret } from 'otpauth';
import { Pool } from 'pg';
import { readFileSync } from 'node:fs';
import { checkFactor, digest } from '../lib/adminFactor';
import confirm from '../pages/api/confirm-subscription';
const config = process.env.BONDI_DISPOSABLE_DB;
if (config && new URL(config).pathname !== '/pdh_campaign_test_followup')
  throw Error('Disposable DB required');
const pool = new Pool({ connectionString: config });
vi.mock('../lib/emailAlerts', () => ({ sendEarlyAccessEmailAlert: vi.fn() }));
vi.mock('../lib/earlyAccessServer', () => ({
  notifyEarlyAccessSignup: vi.fn(),
  getEarlyAccessPool: () => pool,
}));
afterAll(async () => {
  vi.unstubAllEnvs();
  await pool.end();
});
it.skipIf(!config)(
  'checks authenticator replay, cookie expiry, and single-use subscription confirmations',
  async () => {
    for (const name of ['0002_create_early_access_signups', '0005_signup_limits'])
      await pool.query(readFileSync('db/migrations/' + name + '.sql', 'utf8'));
    await pool.query(
      "INSERT INTO early_access_signups(email,is_18_plus_confirmed,marketing_consent) VALUES ('old@example.invalid',true,true)"
    );
    const migration = readFileSync('db/migrations/0006_security.sql', 'utf8');
    await pool.query(migration);
    const secret = new Secret().base32;
    vi.stubEnv('BONDI_MFA', 'on');
    vi.stubEnv('BONDI_MFA_KEYS', JSON.stringify({ admin: secret }));
    const req: any = { headers: {}, cookies: {} },
      res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
        end: vi.fn(),
      };
    expect(await checkFactor(req, res, 'admin')).toBe(false);
    req.headers['x-bondi-otp'] = new TOTP({ secret }).generate();
    expect(await checkFactor(req, res, 'admin')).toBe(true);
    expect(await checkFactor(req, res, 'admin')).toBe(false);
    req.cookies['__Host-bondi-admin'] = res.setHeader.mock.calls[0][1].split(';')[0].split('=')[1];
    delete req.headers['x-bondi-otp'];
    expect(await checkFactor(req, res, 'admin')).toBe(true);
    expect(await checkFactor(req, res, 'other')).toBe(false);
    vi.stubEnv('BONDI_MFA_TEMP_EXEMPT_ID', 'other');
    expect(await checkFactor(req, res, 'other')).toBe(true);
    expect(await checkFactor(req, res, 'third')).toBe(false);
    vi.stubEnv('BONDI_MFA_TEMP_EXEMPT_ID', 'admin');
    await pool.query('UPDATE bondi_admin_sessions SET expires=now()');
    expect(await checkFactor(req, res, 'admin')).toBe(false);
    const token = 'a'.repeat(64);
    await pool.query(
      "INSERT INTO early_access_signups(email,is_18_plus_confirmed,marketing_consent) VALUES ('a@example.invalid',true,true)"
    );
    await pool.query(
      "INSERT INTO bondi_pending VALUES ('a@example.invalid',$1,now()+interval '1 hour')",
      [digest(token)]
    );
    await pool.query(migration);
    expect(
      (await pool.query('SELECT pre_confirmation_signup FROM early_access_signups ORDER BY email'))
        .rows
    ).toEqual([{ pre_confirmation_signup: false }, { pre_confirmation_signup: true }]);
    await confirm({ method: 'GET', body: { token } } as any, res);
    expect(res.status).toHaveBeenLastCalledWith(405);
    await confirm({ method: 'POST', body: { token } } as any, res);
    expect(res.status).toHaveBeenLastCalledWith(200);
    await confirm({ method: 'POST', body: { token } } as any, res);
    expect(res.status).toHaveBeenLastCalledWith(400);
  }
);
