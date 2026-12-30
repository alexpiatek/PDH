type Context = { env?: Record<string, string>; userId?: string };
type Runtime = { sqlQuery: (sql: string, params: string[]) => { allowed: boolean }[] };
export function throttle(ctx: Context, nk: unknown, scope: string, value: string) {
  if (ctx.env?.BONDI_LIMITS !== 'on') return;
  const key = scope + ':' + value.trim().toLowerCase();
  const rows = (nk as Runtime).sqlQuery('SELECT public.bondi_allow_signup($1,$2) AS allowed', [
    key,
    key,
  ]);
  if (!rows[0]?.allowed) throw Error('Too many attempts. Please try again later.');
}
export function beforeEmail(
  ctx: Context,
  _logger: unknown,
  nk: unknown,
  input: { account?: { email?: string } }
) {
  if (input.account?.email) throttle(ctx, nk, 'auth', input.account.email);
  return input;
}
(globalThis as any).beforeEmail = beforeEmail;
