import { afterEmail, beforeEmail, limitsEnabled } from './security';
import { rpcPlayerProfile, rpcFreeTopUp, rpcPlayerReport, rpcAdminAccess } from './playerProfiles';
import { protectTableStorageRead, protectTableStorageList } from './tableAccess';
import type * as nkruntime from '@heroiclabs/nakama-runtime';
import {
  DEFAULT_MATCH_MODULE,
  PDH_RPC_GET_REPLAY,
  PDH_RPC_ENSURE_MATCH,
  PDH_RPC_TERMINATE_MATCH,
  arePdhAdminRpcsEnabled,
  ensureDefaultMatchAfterAuthenticate,
  pdhMatchHandler,
  rpcGetPdhReplay,
  rpcEnsurePdhMatch,
  rpcTerminatePdhMatch,
} from './pdhMatch';
import {
  SMOKE_MATCH_MODULE,
  SMOKE_RPC_ENSURE_MATCH,
  rpcEnsureSmokeMatch,
  smokeMatchHandler,
} from './smokeMatch';
import {
  POKER_TABLE_MATCH_MODULE,
  RPC_CREATE_TABLE,
  RPC_JOIN_BY_CODE,
  RPC_LIST_TABLES,
  RPC_QUICK_PLAY,
  pokerTableMatchHandler,
  rpcCreateTable,
  rpcJoinByCode,
  rpcListTables,
  rpcQuickPlay,
} from './pokerLobby';

export const InitModule: nkruntime.InitModule = (ctx, logger, nk, initializer) => {
  const maybeRegisterAfterAuthenticateDevice = (
    initializer as unknown as { registerAfterAuthenticateDevice?: (...args: any[]) => void }
  ).registerAfterAuthenticateDevice;

  if (typeof maybeRegisterAfterAuthenticateDevice === 'function') {
    maybeRegisterAfterAuthenticateDevice(ensureDefaultMatchAfterAuthenticate);
  } else {
    logger.warn('registerAfterAuthenticateDevice unavailable; default match auto-create disabled.');
  }

  if (
    limitsEnabled(ctx, 'auth') &&
    (typeof initializer.registerBeforeAuthenticateEmail !== 'function' ||
      typeof initializer.registerAfterAuthenticateEmail !== 'function')
  ) {
    throw Error('Email throttling requires the Nakama email authentication hook.');
  }
  initializer.registerBeforeAuthenticateEmail?.(beforeEmail);
  initializer.registerAfterAuthenticateEmail?.(afterEmail);
  initializer.registerBeforeReadStorageObjects(protectTableStorageRead);
  initializer.registerBeforeListStorageObjects(protectTableStorageList);
  initializer.registerRpc('pdh_player_profile', rpcPlayerProfile);
  initializer.registerRpc('pdh_free_top_up', rpcFreeTopUp);
  initializer.registerRpc('pdh_player_report', rpcPlayerReport);
  initializer.registerRpc('pdh_admin_access', rpcAdminAccess);
  initializer.registerMatch(DEFAULT_MATCH_MODULE, pdhMatchHandler);
  initializer.registerRpc(PDH_RPC_ENSURE_MATCH, rpcEnsurePdhMatch);
  if (arePdhAdminRpcsEnabled(ctx)) {
    initializer.registerRpc(PDH_RPC_GET_REPLAY, rpcGetPdhReplay);
    initializer.registerRpc(PDH_RPC_TERMINATE_MATCH, rpcTerminatePdhMatch);
  } else {
    logger.warn(
      'PDH admin/debug RPCs disabled; set PDH_ENABLE_ADMIN_RPCS and PDH_ADMIN_USER_IDS to enable.'
    );
  }
  initializer.registerMatch(SMOKE_MATCH_MODULE, smokeMatchHandler);
  initializer.registerRpc(SMOKE_RPC_ENSURE_MATCH, rpcEnsureSmokeMatch);
  initializer.registerMatch(POKER_TABLE_MATCH_MODULE, pokerTableMatchHandler);
  initializer.registerRpc(RPC_CREATE_TABLE, rpcCreateTable);
  initializer.registerRpc(RPC_JOIN_BY_CODE, rpcJoinByCode);
  initializer.registerRpc(RPC_QUICK_PLAY, rpcQuickPlay);
  initializer.registerRpc(RPC_LIST_TABLES, rpcListTables);

  logger.info(
    'PDH Nakama module loaded (modules: %v, %v, %v)',
    DEFAULT_MATCH_MODULE,
    SMOKE_MATCH_MODULE,
    POKER_TABLE_MATCH_MODULE
  );
};

globalThis.InitModule = InitModule;
