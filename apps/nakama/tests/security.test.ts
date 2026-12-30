import { it, expect, vi } from 'vitest';
import { beforeEmail, afterEmail, throttle } from '../src/security';
import { rpcCreateTable, rpcJoinByCode, rpcQuickPlay } from '../src/pokerLobby';
const ctx = { userId: 'player', env: { BONDI_LIMITS: 'on' } };
const admit = [{ wait_seconds: 0 }];
const block = [{ wait_seconds: 15 }];
const login = { account: { email: ' Test@example.invalid ' }, create: false };
it('charges sign-in and credits success without resetting earlier failures', () => {
  const nk = { sqlQuery: vi.fn().mockReturnValue(admit) };
  expect(beforeEmail(ctx, null, nk, login)).toBe(login);
  afterEmail(ctx, null, nk, {}, login);
  expect(nk.sqlQuery.mock.calls.map((c) => c[1])).toEqual([
    ['login', 'test@example.invalid', false],
    ['login', 'test@example.invalid', true],
  ]);
});
it.each([true, undefined])(
  'keeps the registration cap separate but also reserves login for create=%s',
  (create) => {
    const nk = { sqlQuery: vi.fn().mockReturnValue(admit) };
    const req = { ...login, create };
    beforeEmail(ctx, null, nk, req);
    afterEmail(ctx, null, nk, {}, req);
    expect(nk.sqlQuery.mock.calls.map((c) => c[1])).toEqual([
      ['register', 'test@example.invalid', false],
      ['login', 'test@example.invalid', false],
      ['login', 'test@example.invalid', true],
    ]);
  }
);
it('denied registrations do not consume the login budget', () => {
  const nk = { sqlQuery: vi.fn().mockReturnValueOnce(block).mockReturnValue(admit) };
  expect(() => beforeEmail(ctx, null, nk, { ...login, create: true })).toThrow('15 seconds');
  expect(beforeEmail(ctx, null, nk, login)).toBe(login);
  expect(nk.sqlQuery).toHaveBeenCalledTimes(2);
});
it('keeps disabled limits inert and rejects missing decisions', () => {
  const nk = { sqlQuery: vi.fn().mockReturnValue([]) };
  throttle({}, nk, 'login', 'test');
  beforeEmail({}, null, nk, {});
  afterEmail({}, null, nk, {}, login);
  expect(nk.sqlQuery).not.toHaveBeenCalled();
  expect(() => throttle(ctx, nk, 'login', 'test')).toThrow('unavailable');
});
it.each([
  [rpcJoinByCode, 'join'],
  [rpcQuickPlay, 'quick'],
  [rpcCreateTable, 'create'],
] as const)('limits lobby operations before allocation %s', (rpc, op) => {
  const nk = { sqlQuery: vi.fn().mockReturnValue(block) };
  expect(() => rpc(ctx, {} as any, nk as any, '{}')).toThrow('Too many');
  expect(nk.sqlQuery.mock.calls[0][1]).toEqual([op, 'player', false]);
});
it('declines exhausted code lookups before reading table storage', () => {
  const nk = {
    sqlQuery: vi.fn().mockReturnValueOnce(admit).mockReturnValueOnce(block),
    storageRead: vi.fn(),
  };
  expect(() => rpcJoinByCode(ctx, {} as any, nk as any, '{"code":"ABCDEF"}')).toThrow('15 seconds');
  expect(nk.storageRead).not.toHaveBeenCalled();
});
it('keeps malformed and missing codes charged', () => {
  const nk = { sqlQuery: vi.fn().mockReturnValue(admit), storageRead: vi.fn().mockReturnValue([]) };
  expect(() => rpcJoinByCode(ctx, {} as any, nk as any, '{}')).toThrow('required');
  expect(rpcJoinByCode(ctx, {} as any, nk as any, '{"code":"ABCDEF"}')).toContain('could not find');
  expect(nk.sqlQuery.mock.calls.map((c) => c[1])).toEqual([
    ['join', 'player', false],
    ['code', 'player', false],
    ['join', 'player', false],
    ['code', 'player', false],
  ]);
});
it('lets account and lobby limits be disabled independently', () => {
  for (const flag of ['BONDI_AUTH_LIMITS', 'BONDI_JOIN_LIMITS']) {
    const nk = { sqlQuery: vi.fn().mockReturnValue(admit) };
    for (const op of ['login', 'join'] as const)
      throttle({ env: { BONDI_LIMITS: 'on', [flag]: 'off' } }, nk, op, 'player');
    expect(nk.sqlQuery).toHaveBeenCalledTimes(1);
    expect(nk.sqlQuery.mock.calls[0][1][0]).toBe(flag === 'BONDI_AUTH_LIMITS' ? 'join' : 'login');
  }
});
