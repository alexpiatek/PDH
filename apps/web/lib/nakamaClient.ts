import { withRetryMessage } from './nakamaRetry';
import { Client as NakamaClient, Session } from '@heroiclabs/nakama-js';
import type { Socket as NakamaSocket } from '@heroiclabs/nakama-js';

export const LOBBY_RPC_CREATE_TABLE = 'rpc_create_table';
export const LOBBY_RPC_JOIN_BY_CODE = 'rpc_join_by_code';
export const LOBBY_RPC_QUICK_PLAY = 'rpc_quick_play';
export const LOBBY_RPC_LIST_TABLES = 'rpc_list_tables';
export const PDH_RPC_ENSURE_MATCH = 'pdh_ensure_match';

export type QuickPlaySkillTier = 'newcomer' | 'casual' | 'regular' | 'pro';

const STORAGE_KEYS = {
  deviceId: 'pdh.nakama.device_id',
  sessionToken: 'pdh.nakama.session_token',
  refreshToken: 'pdh.nakama.refresh_token',
} as const;

const SESSION_EXPIRY_SKEW_SECONDS = 20;
const LOCAL_NAKAMA_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '0.0.0.0']);

export interface NakamaClientConfig {
  host: string;
  port: string;
  useSSL: boolean;
  clientKey: string;
}

export interface CreateTableRpcRequest {
  name: string;
  maxPlayers: number;
  isPrivate: boolean;
}

export interface CreateTableRpcResponse {
  code: string;
  matchId: string;
}

export interface JoinByCodeRpcRequest {
  code: string;
}

export interface JoinByCodeRpcResponse {
  matchId: string;
  error?: string;
}

export interface QuickPlayRpcRequest {
  maxPlayers?: number;
  targetBuyIn?: number;
  skillTier?: QuickPlaySkillTier;
}

export interface QuickPlayRpcResponse {
  code: string;
  matchId: string;
  name: string;
  maxPlayers: number;
  isPrivate: boolean;
  created: boolean;
  quickPlayBuyIn: number;
  quickPlaySkillTier: QuickPlaySkillTier;
}

export interface ListTablesRpcRequest {
  includePrivate?: boolean;
  limit?: number;
}

export interface ListTablesRpcTable {
  code: string;
  matchId: string;
  name: string;
  maxPlayers: number;
  isPrivate: boolean;
  createdAt: string;
  presenceCount: number;
  seatsOpen: number;
  quickPlayBuyIn?: number;
  quickPlaySkillTier?: QuickPlaySkillTier;
}

export interface ListTablesRpcResponse {
  tables: ListTablesRpcTable[];
}

export interface EnsurePdhMatchRpcRequest {
  tableId?: string;
  module?: string;
}

export interface EnsurePdhMatchRpcResponse {
  tableId: string;
  module: string;
  matchId: string;
  created: boolean;
}

let clientSingleton: NakamaClient | null = null;
let sessionSingleton: Session | null = null;
let sessionGeneration = 0;
const logoutEvent = 'pdh.nakama.signed_out';
let socketSingleton: NakamaSocket | null = null;
let socketConnected = false;

let inFlightSessionPromise: Promise<Session> | null = null;
let inFlightSocketPromise: Promise<NakamaSocket> | null = null;

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return fallback;
}

function nowInSeconds() {
  return Math.floor(Date.now() / 1000);
}

function isAuthError(error: unknown): boolean {
  const message = formatNakamaError(error).toLowerCase();
  return (
    message.includes('401') || message.includes('unauthorized') || message.includes('forbidden')
  );
}

function ensureBrowserStorage() {
  if (typeof window === 'undefined') {
    throw new Error('Nakama client APIs are available in the browser only.');
  }
  return window.localStorage;
}

function readStoredSession(): Session | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const storage = window.localStorage;
  const token = storage.getItem(STORAGE_KEYS.sessionToken);
  const refreshToken = storage.getItem(STORAGE_KEYS.refreshToken);

  if (!token || !refreshToken) {
    return null;
  }

  try {
    return Session.restore(token, refreshToken);
  } catch {
    storage.removeItem(STORAGE_KEYS.sessionToken);
    storage.removeItem(STORAGE_KEYS.refreshToken);
    return null;
  }
}

function persistSession(session: Session): void {
  const storage = ensureBrowserStorage();
  storage.setItem(STORAGE_KEYS.sessionToken, session.token);
  storage.setItem(STORAGE_KEYS.refreshToken, session.refresh_token);
}

function clearSessionCache(): void {
  sessionSingleton = null;
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(STORAGE_KEYS.sessionToken);
  window.localStorage.removeItem(STORAGE_KEYS.refreshToken);
}

function createDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pdh-device-${Date.now()}-${Math.floor(Math.random() * 1_000_000_000)}`;
}

function getOrCreateDeviceId(): string {
  const storage = ensureBrowserStorage();
  const existing = storage.getItem(STORAGE_KEYS.deviceId);
  if (existing) {
    return existing;
  }

  const created = createDeviceId();
  storage.setItem(STORAGE_KEYS.deviceId, created);
  return created;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function authenticateDeviceWithRetries(
  client: NakamaClient,
  deviceId: string
): Promise<Session> {
  try {
    return await client.authenticateDevice(deviceId, true);
  } catch (createError) {
    let lastError: unknown = createError;
    for (const delayMs of [50, 150, 350, 700]) {
      await sleep(delayMs);
      try {
        return await client.authenticateDevice(deviceId, false);
      } catch (loginError) {
        lastError = loginError;
      }
    }
    throw lastError;
  }
}

export function getNakamaConfig(): NakamaClientConfig {
  const configuredHost =
    process.env.NEXT_PUBLIC_NAKAMA_HOST || process.env.NAKAMA_HOST || '127.0.0.1';
  const host =
    typeof window !== 'undefined' &&
    LOCAL_NAKAMA_HOSTS.has(configuredHost.trim().toLowerCase()) &&
    !LOCAL_NAKAMA_HOSTS.has(window.location.hostname.toLowerCase())
      ? window.location.hostname
      : configuredHost;

  return {
    host,
    port: process.env.NEXT_PUBLIC_NAKAMA_PORT || process.env.NAKAMA_PORT || '7350',
    useSSL: parseBoolean(
      process.env.NEXT_PUBLIC_NAKAMA_USE_SSL || process.env.NAKAMA_USE_SSL,
      false
    ),
    clientKey: process.env.NEXT_PUBLIC_NAKAMA_CLIENT_KEY || 'defaultkey',
  };
}

export function getNakamaClient(): NakamaClient {
  if (!clientSingleton) {
    const config = getNakamaConfig();
    clientSingleton = new NakamaClient(
      config.clientKey,
      config.host,
      config.port,
      config.useSSL,
      7000,
      false
    );
  }
  return clientSingleton;
}

function isSessionUsable(session: Session): boolean {
  return !session.isexpired(nowInSeconds() + SESSION_EXPIRY_SKEW_SECONDS);
}

export function hasSignedInPlayerSession(): boolean {
  const session = sessionSingleton ?? readStoredSession();
  return Boolean(
    session &&
    (isSessionUsable(session) ||
      !session.isrefreshexpired(nowInSeconds() + SESSION_EXPIRY_SKEW_SECONDS))
  );
}

async function getFreshSession(client: NakamaClient): Promise<Session> {
  const generation = sessionGeneration;
  const deviceId = getOrCreateDeviceId();
  const cached = readStoredSession();

  if (cached && isSessionUsable(cached)) {
    sessionSingleton = cached;
    return cached;
  }

  if (cached && !cached.isrefreshexpired(nowInSeconds() + SESSION_EXPIRY_SKEW_SECONDS)) {
    try {
      const refreshed = await client.sessionRefresh(cached);
      if (generation !== sessionGeneration) throw Error('Session ended.');
      sessionSingleton = refreshed;
      persistSession(refreshed);
      return refreshed;
    } catch {
      if (generation !== sessionGeneration) throw Error('Session ended.');
      clearSessionCache();
    }
  }

  if (process.env.NEXT_PUBLIC_PLAYER_PROFILES !== 'false')
    throw new Error('Sign in with email and password to play.');
  const authenticated = await authenticateDeviceWithRetries(client, deviceId);
  if (generation !== sessionGeneration) throw Error('Session ended.');
  sessionSingleton = authenticated;
  persistSession(authenticated);
  return authenticated;
}

export async function ensureNakamaSession(): Promise<Session> {
  if (sessionSingleton && isSessionUsable(sessionSingleton)) {
    return sessionSingleton;
  }

  if (inFlightSessionPromise) {
    return inFlightSessionPromise;
  }

  const client = getNakamaClient();
  const pending = getFreshSession(client).finally(() => {
    if (inFlightSessionPromise === pending) inFlightSessionPromise = null;
  });
  inFlightSessionPromise = pending;

  return inFlightSessionPromise;
}

function attachSocketLifecycleHooks(socket: NakamaSocket): void {
  const existingDisconnect = socket.ondisconnect;
  socket.ondisconnect = (event: Event) => {
    socketConnected = false;
    if (typeof existingDisconnect === 'function') {
      existingDisconnect.call(socket, event);
    }
  };
}

export async function ensureNakamaSocket(): Promise<NakamaSocket> {
  if (socketSingleton && socketConnected) {
    return socketSingleton;
  }

  if (inFlightSocketPromise) {
    return inFlightSocketPromise;
  }

  inFlightSocketPromise = (async () => {
    const client = getNakamaClient();
    let session = await ensureNakamaSession();

    if (!socketSingleton) {
      socketSingleton = client.createSocket(getNakamaConfig().useSSL, false);
      attachSocketLifecycleHooks(socketSingleton);
    }

    try {
      await socketSingleton.connect(session, true);
      socketConnected = true;
      return socketSingleton;
    } catch (error) {
      if (!isAuthError(error)) {
        throw error;
      }

      clearSessionCache();
      session = await ensureNakamaSession();
      await socketSingleton.connect(session, true);
      socketConnected = true;
      return socketSingleton;
    }
  })().finally(() => {
    inFlightSocketPromise = null;
  });

  return inFlightSocketPromise;
}

function parseRpcPayload<T>(payload: unknown): T {
  if (typeof payload === 'string') {
    const parsed = JSON.parse(payload) as unknown;
    if (typeof parsed === 'string') {
      return JSON.parse(parsed) as T;
    }
    return parsed as T;
  }

  return payload as T;
}

export async function callNakamaRpc<T>(
  rpcId: string,
  input: object | Record<string, unknown>
): Promise<T> {
  const client = getNakamaClient();
  let session = await ensureNakamaSession();
  const payload = input as Record<string, unknown>;

  try {
    const response = await withRetryMessage(client.rpc(session, rpcId, payload));
    return parseRpcPayload<T>(response.payload);
  } catch (error) {
    if (!isAuthError(error)) {
      throw error;
    }

    clearSessionCache();
    session = await ensureNakamaSession();
    const retried = await withRetryMessage(client.rpc(session, rpcId, payload));
    return parseRpcPayload<T>(retried.payload);
  }
}

export async function createLobbyTable(
  input: CreateTableRpcRequest
): Promise<CreateTableRpcResponse> {
  return callNakamaRpc<CreateTableRpcResponse>(LOBBY_RPC_CREATE_TABLE, input);
}

export async function resolveLobbyCode(
  input: JoinByCodeRpcRequest
): Promise<JoinByCodeRpcResponse> {
  const result = await callNakamaRpc<JoinByCodeRpcResponse>(LOBBY_RPC_JOIN_BY_CODE, input);
  if (typeof result.error === 'string' && result.error.trim()) {
    throw new Error(result.error);
  }
  if (!result.matchId) {
    throw new Error('We could not find a table with that code.');
  }
  return result;
}

export async function quickPlayLobby(
  input: QuickPlayRpcRequest = {}
): Promise<QuickPlayRpcResponse> {
  return callNakamaRpc<QuickPlayRpcResponse>(LOBBY_RPC_QUICK_PLAY, input);
}

export async function listLobbyTables(
  input: ListTablesRpcRequest = {}
): Promise<ListTablesRpcResponse> {
  return callNakamaRpc<ListTablesRpcResponse>(LOBBY_RPC_LIST_TABLES, input);
}

export async function ensurePdhMatch(
  input: EnsurePdhMatchRpcRequest = {}
): Promise<EnsurePdhMatchRpcResponse> {
  return callNakamaRpc<EnsurePdhMatchRpcResponse>(PDH_RPC_ENSURE_MATCH, input);
}

export async function ensureNakamaReady() {
  const session = await ensureNakamaSession();
  const socket = await ensureNakamaSocket();
  return { session, socket };
}

export async function fetchPlayerAdmin(
  path:
    | '/api/admin/me'
    | '/api/admin/player-analytics'
    | '/api/admin/system-health'
    | `/api/admin/early-access?page=${number}`
    | '/api/admin/report'
    | '/api/admin/campaigns',
  options?: { method: 'POST'; body: unknown },
  otp?: string
) {
  const session = await ensureNakamaSession();
  return fetch(path, {
    method: options?.method || 'GET',
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(otp ? { 'X-Bondi-OTP': otp } : {}),
      ...(options ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });
}

export function formatNakamaError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  if (error && typeof error === 'object') {
    const status = (error as { status?: unknown }).status;
    const statusText = (error as { statusText?: unknown }).statusText;
    if (typeof status === 'number') {
      return `HTTP ${status}${typeof statusText === 'string' && statusText ? ` ${statusText}` : ''}`;
    }

    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }

    const nestedError = (error as { error?: unknown }).error;
    if (typeof nestedError === 'string') {
      return nestedError;
    }
  }

  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export async function signInWithEmail(email: string, password: string, create: boolean) {
  const generation = sessionGeneration;
  const session = await withRetryMessage(
    getNakamaClient().authenticateEmail(email.trim(), password, create)
  );
  if (generation !== sessionGeneration) throw Error('Session ended.');
  socketSingleton?.disconnect(false);
  socketSingleton = null;
  socketConnected = false;
  sessionSingleton = session;
  persistSession(session);
  return session;
}

function forgetPlayer() {
  sessionGeneration++;
  inFlightSessionPromise = null;
  clearSessionCache();
  socketSingleton?.disconnect(false);
  socketSingleton = null;
  socketConnected = false;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== logoutEvent || !event.newValue) return;
    forgetPlayer();
    window.location.reload();
  });
}

async function endAdminSession() {
  const response = await fetch('/api/admin/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Bondi-Logout': '1' },
    redirect: 'error',
    keepalive: true,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || (await response.json()).ok !== true) throw Error('Logout failed');
}

export async function signOutPlayer() {
  const revoked = endAdminSession().then(
    () => true,
    () => false
  );
  const session = sessionSingleton ?? readStoredSession();
  forgetPlayer();
  try {
    window.localStorage.setItem(logoutEvent, String(Date.now()));
  } catch {
    // A full storage quota must not interrupt remote sign-out.
  }
  try {
    if (session)
      await getNakamaClient().sessionLogout(session, session.token, session.refresh_token);
  } catch {
    // Local sign-out must still succeed when Nakama is temporarily unreachable.
  }
  if (!(await revoked))
    throw Error(
      'Local sign-out complete. Admin verification may remain valid for up to 10 minutes. Clear site data before sharing this browser.'
    );
}

export async function changePlayerPassword(currentPassword: string, newPassword: string) {
  if (newPassword.length < 12) throw new Error('Use at least 12 characters for your new password.');
  const client = getNakamaClient();
  const session = await ensureNakamaSession();
  const account = await client.getAccount(session);
  if (!account.email) throw new Error('An email account is required.');
  let verified: Session;
  try {
    verified = await withRetryMessage(
      client.authenticateEmail(account.email, currentPassword, false)
    );
  } catch (error) {
    if (isAuthError(error)) throw new Error('The current password is incorrect.');
    throw error;
  }
  if (verified.user_id !== session.user_id) throw new Error('Account verification failed.');
  await client.linkEmail(session, { email: account.email, password: newPassword });
}

export const getPlayerProfile = (displayName?: string) =>
  callNakamaRpc<PlayerProfile>('pdh_player_profile', { displayName });
export const addFreeChips = (requestId: string) =>
  callNakamaRpc<PlayerProfile>('pdh_free_top_up', { requestId });
export async function getPlayerReport(cursor?: string) {
  const result = await fetchPlayerAdmin('/api/admin/report', { method: 'POST', body: { cursor } });
  if (!result.ok)
    throw Error('Verify your login in Admin Analytics before opening the player report.');
  return result.json() as Promise<{
    players: Array<{ playerId: string; profile: PlayerProfile }>;
    cursor?: string;
  }>;
}
export interface PlayerProfile {
  displayName: string;
  availableChips: number;
  freeTopUps: number;
  freeChipsGranted: number;
  tableSessions: number;
  handsStarted: number;
  handsCompleted: number;
  handsWon: number;
  tableRebuys: number;
  netWinnings: number;
  allocation: { tableId: string; chips: number } | null;
}
