import { afterEach, it, expect, vi } from 'vitest';
import logout from '../pages/api/admin/logout';
import {
  ensureNakamaSession,
  signInWithEmail,
  signOutPlayer,
  hasSignedInPlayerSession,
} from '../lib/nakamaClient';
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  logout: vi.fn(),
  refresh: vi.fn(),
  restore: vi.fn(),
}));
vi.mock('../lib/earlyAccessServer', () => ({ getEarlyAccessPool: () => ({ query: mocks.query }) }));
vi.mock('@heroiclabs/nakama-js', () => ({
  Client: class {
    sessionLogout = mocks.logout;
    sessionRefresh = mocks.refresh;
    async authenticateEmail() {
      return { token: 'fixture', refresh_token: 'fixture', isexpired: () => false };
    }
  },
  Session: { restore: mocks.restore },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
const response = () => ({ setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() });
const headers = { 'x-bondi-logout': '1' };
it.each([
  ['GET', headers, 405],
  ['POST', {}, 403],
  ['POST', { ...headers, 'sec-fetch-site': 'cross-site' }, 403],
] as const)('rejects %s without same-origin logout intent (%s)', async (method, h, status) => {
  const res = response();
  await logout({ method, headers: h, cookies: {} } as any, res as any);
  expect(res.status).toHaveBeenCalledWith(status);
  expect(mocks.query).not.toHaveBeenCalled();
  expect(res.setHeader).not.toHaveBeenCalledWith('Set-Cookie', expect.anything());
});
it('clears both cookies without needing a player session or database for an absent cookie', async () => {
  const res = response();
  await logout({ method: 'POST', headers, cookies: {} } as any, res as any);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(mocks.query).not.toHaveBeenCalled();
  expect(res.setHeader).toHaveBeenCalledWith('Set-Cookie', [
    expect.stringMatching(/^pdh_admin_session=.*Max-Age=0/),
    expect.stringMatching(
      /^__Host-bondi-admin=; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=0$/
    ),
  ]);
});
it('expires the browser cookie but reports failed database revocation', async () => {
  mocks.query.mockRejectedValueOnce(Error('offline'));
  const res = response();
  await logout(
    { method: 'POST', headers, cookies: { '__Host-bondi-admin': 'fixture' } } as any,
    res as any
  );
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.setHeader).toHaveBeenCalledWith(
    'Set-Cookie',
    expect.arrayContaining([expect.stringContaining('__Host-bondi-admin=;')])
  );
});
function store() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
}
it('ends MFA even when Nakama is unreachable', async () => {
  const localStorage = store(),
    sessionStorage = store();
  vi.stubGlobal('window', { localStorage, sessionStorage, location: { hostname: 'localhost' } });

  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal('fetch', fetch);
  const key = 'pdh.nakama.session_token';
  localStorage.setItem(key, 'legacy');
  localStorage.setItem('unrelated', 'keep');
  await signInWithEmail('fixture.invalid', '', false);
  expect(localStorage.getItem(key)).toBe('fixture');
  expect(sessionStorage.getItem(key)).toBe(null);
  mocks.logout.mockRejectedValueOnce(Error('offline'));
  await signOutPlayer();
  expect(fetch).toHaveBeenCalledWith(
    '/api/admin/logout',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Bondi-Logout': '1' },
    })
  );
  expect(mocks.logout).toHaveBeenCalled();
  expect(hasSignedInPlayerSession()).toBe(false);
  for (const storage of [localStorage, sessionStorage]) {
    expect(storage.getItem(key)).toBeNull();
    expect(storage.getItem('pdh.nakama.refresh_token')).toBeNull();
  }
  expect(localStorage.getItem('unrelated')).toBe('keep');
});
it('warns on failed MFA logout even with no cached player session', async () => {
  vi.stubGlobal('window', { localStorage: store(), sessionStorage: store() });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
  await expect(signOutPlayer()).rejects.toThrow('Admin verification');
});
it('does not let a pending refresh restore a signed-out session', async () => {
  const localStorage = store(),
    sessionStorage = store();
  vi.stubGlobal('window', { localStorage, sessionStorage, location: { hostname: 'localhost' } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) }));

  localStorage.setItem('pdh.nakama.device_id', 'fixture');
  localStorage.setItem('pdh.nakama.session_token', 'fixture');
  localStorage.setItem('pdh.nakama.refresh_token', 'fixture');
  mocks.restore.mockReturnValue({ isexpired: () => true, isrefreshexpired: () => false });
  let release!: (value: unknown) => void;
  mocks.refresh.mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    })
  );
  const pending = ensureNakamaSession();
  await signOutPlayer();
  release({ token: 'late', refresh_token: 'late' });
  await expect(pending).rejects.toThrow('Session ended');
  expect(localStorage.getItem('pdh.nakama.session_token')).toBeNull();
  expect(localStorage.getItem('pdh.nakama.signed_out')).toBeTruthy();
});
