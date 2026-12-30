type Context = { env?: Record<string, string>; userId?: string };
type Runtime = {
  sqlQuery: (sql: string, params: (string | boolean)[]) => { wait_seconds: number }[];
};
type Operation = 'login' | 'register' | 'quick' | 'join' | 'code' | 'create';
type EmailRequest = { account?: { email?: string }; create?: boolean };
export function limitsEnabled(ctx: Context, scope: 'auth' | 'join') {
  const flag = scope === 'auth' ? ctx.env?.BONDI_AUTH_LIMITS : ctx.env?.BONDI_JOIN_LIMITS;
  return (flag || ctx.env?.BONDI_LIMITS) === 'on';
}
function decision(nk: unknown, op: Operation, subject: string, refund: boolean) {
  const rows = (nk as Runtime).sqlQuery(
    'SELECT public.bondi_operation_wait($1,$2,$3) AS wait_seconds',
    [op, subject, refund]
  );
  const wait = rows[0]?.wait_seconds;
  if (!Number.isInteger(wait) || wait < 0)
    throw Error('Rate limit unavailable. Please try again later.');
  if (wait > 0) {
    // Nakama maps RESOURCE_EXHAUSTED to HTTP 429. Plain Error exposes a runtime trace.
    throw {
      code: 8,
      message: 'Too many attempts. Try again in ' + wait + (wait === 1 ? ' second.' : ' seconds.'),
    };
  }
}
export function throttle(ctx: Context, nk: unknown, op: Operation, value: string) {
  if (!limitsEnabled(ctx, op === 'login' || op === 'register' ? 'auth' : 'join')) return;
  decision(nk, op, value, false);
}
export function refundCode(ctx: Context, nk: unknown, userId: string) {
  if (limitsEnabled(ctx, 'join')) decision(nk, 'code', userId, true);
}
export function beforeEmail(ctx: Context, _logger: unknown, nk: unknown, input: EmailRequest) {
  if (!limitsEnabled(ctx, 'auth')) return input;
  const email = input.account?.email?.trim().toLowerCase();
  if (!email) throw Error('Email required.');
  // Nakama defaults create to true. Creation requests can also log in to existing accounts.
  if (input.create !== false) decision(nk, 'register', email, false);
  decision(nk, 'login', email, false);
  return input;
}
export function afterEmail(
  ctx: Context,
  _logger: unknown,
  nk: unknown,
  _session: unknown,
  input: EmailRequest
) {
  if (!limitsEnabled(ctx, 'auth')) return;
  const email = input?.account?.email?.trim().toLowerCase();
  if (email) decision(nk, 'login', email, true);
}
(globalThis as any).beforeEmail = beforeEmail;
(globalThis as any).afterEmail = afterEmail;
