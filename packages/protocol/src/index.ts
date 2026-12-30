import { z } from 'zod';

export const PDH_PROTOCOL_VERSION = 1 as const;
export const TABLE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' as const;
export const TABLE_CODE_LENGTH = 6 as const;
const TABLE_CODE_REGEX = new RegExp(`^[${TABLE_CODE_ALPHABET}]{${TABLE_CODE_LENGTH}}$`);

export function normalizeTableCode(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidTableCodeFormat(code: string): boolean {
  return TABLE_CODE_REGEX.test(code);
}

export function generateTableCode(random: () => number = Math.random): string {
  let value = '';
  for (let i = 0; i < TABLE_CODE_LENGTH; i += 1) {
    const raw = random();
    const normalized = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
    const index = Math.floor(normalized * TABLE_CODE_ALPHABET.length);
    value += TABLE_CODE_ALPHABET[index];
  }
  return value;
}

export enum MatchOpCode {
  ClientMessage = 1,
  ServerMessage = 2,
}

export const TABLE_REACTIONS = ['gg', 'wow', 'nice', 'oops', 'fire'] as const;
export const TABLE_CHAT_MAX_LENGTH = 140 as const;

const clientActionSchema = z.enum(['fold', 'check', 'call', 'bet', 'raise', 'allIn']);
const tableReactionSchema = z.enum(TABLE_REACTIONS);
const seqSchema = z.number().int().positive();
const playerConnectionStatusSchema = z.enum(['connected', 'reconnecting', 'disconnected']);
const legalActionsReasonSchema = z.enum([
  'not_your_turn',
  'waiting_for_players',
  'between_hands',
  'showdown',
  'sitting_out',
  'disconnected',
  'busted',
  'folded',
  'all_in',
  'not_seated',
  'waiting_for_next_phase',
]);
const legalBettingActionsSchema = z
  .object({
    canFold: z.boolean(),
    canCheck: z.boolean(),
    canCall: z.boolean(),
    callAmount: z.number().int().nonnegative(),
    canBet: z.boolean(),
    minBet: z.number().int().nonnegative().nullable(),
    maxBet: z.number().int().nonnegative().nullable(),
    canRaise: z.boolean(),
    minRaiseTo: z.number().int().nonnegative().nullable(),
    maxRaiseTo: z.number().int().nonnegative().nullable(),
    canAllIn: z.boolean(),
    allInAmount: z.number().int().nonnegative(),
    stack: z.number().int().nonnegative(),
    committedThisStreet: z.number().int().nonnegative(),
    currentBet: z.number().int().nonnegative(),
  })
  .strict();
const legalDiscardActionsSchema = z
  .object({
    required: z.boolean(),
    count: z.number().int().nonnegative(),
    validIndexes: z.array(z.number().int().nonnegative()),
    deadlineMs: z.number().int().nonnegative().nullable(),
  })
  .strict();
export const legalActionsSchema = z
  .object({
    phase: z.enum(['betting', 'discard', 'waiting', 'between_hands', 'showdown']),
    isActor: z.boolean(),
    reason: legalActionsReasonSchema.optional(),
    betting: legalBettingActionsSchema.optional(),
    discard: legalDiscardActionsSchema.optional(),
  })
  .strict();

const versionedMessage = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({
      v: z.literal(PDH_PROTOCOL_VERSION).optional(),
      ...shape,
    })
    .strict();

const joinClientMessageSchema = versionedMessage({
  type: z.literal('join'),
  name: z.string().trim().min(1),
  seat: z.number().int().min(0).optional(),
  buyIn: z.number().int().positive(),
});

const reconnectClientMessageSchema = versionedMessage({
  type: z.literal('reconnect'),
  playerId: z.string().min(1),
});

const actionClientMessageSchema = versionedMessage({
  type: z.literal('action'),
  action: clientActionSchema,
  amount: z.number().int().nonnegative().optional(),
  seq: seqSchema.optional(),
});

const discardClientMessageSchema = versionedMessage({
  type: z.literal('discard'),
  index: z.number().int().min(0),
  seq: seqSchema.optional(),
});

const nextHandClientMessageSchema = versionedMessage({
  type: z.literal('nextHand'),
  seq: seqSchema.optional(),
});

const rebuyClientMessageSchema = versionedMessage({
  type: z.literal('rebuy'),
  amount: z.number().int().positive().optional(),
  seq: seqSchema.optional(),
});

const sitOutClientMessageSchema = versionedMessage({
  type: z.literal('sitOut'),
  seq: seqSchema.optional(),
});

const readyForHandClientMessageSchema = versionedMessage({
  type: z.literal('readyForHand'),
  ready: z.boolean(),
});

const readyForNextHandClientMessageSchema = versionedMessage({
  type: z.literal('readyForNextHand'),
  ready: z.boolean(),
});

const reactionClientMessageSchema = versionedMessage({
  type: z.literal('reaction'),
  emoji: tableReactionSchema,
});

const chatClientMessageSchema = versionedMessage({
  type: z.literal('chat'),
  message: z.string().trim().min(1).max(TABLE_CHAT_MAX_LENGTH),
});

const requestStateClientMessageSchema = versionedMessage({
  type: z.literal('requestState'),
});

export const clientMessageSchema = z.discriminatedUnion('type', [
  joinClientMessageSchema,
  reconnectClientMessageSchema,
  actionClientMessageSchema,
  discardClientMessageSchema,
  nextHandClientMessageSchema,
  rebuyClientMessageSchema,
  sitOutClientMessageSchema,
  readyForHandClientMessageSchema,
  readyForNextHandClientMessageSchema,
  reactionClientMessageSchema,
  chatClientMessageSchema,
  requestStateClientMessageSchema,
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type MutatingClientMessage = Extract<
  ClientMessage,
  { type: 'action' | 'discard' | 'nextHand' | 'rebuy' | 'sitOut' }
>;

const publicStateSchema = z
  .object({
    id: z.string().min(1),
    seats: z.array(z.any().nullable()),
    buttonSeat: z.number().int(),
    startGate: z
      .object({
        openedAt: z.number().int().nonnegative(),
        startsAt: z.number().int().nonnegative(),
        earlyStartAt: z.number().int().nonnegative(),
        minPlayers: z.number().int().positive(),
        readyPlayerIds: z.array(z.string().min(1)),
      })
      .nullable(),
    hand: z.any().nullable(),
    log: z.array(z.any()),
    connections: z
      .record(
        z.string(),
        z.object({
          status: playerConnectionStatusSchema,
          graceDeadlineMs: z.number().int().nonnegative().nullable().optional(),
          lastSeenMs: z.number().int().nonnegative().nullable().optional(),
        })
      )
      .optional(),
    stateVersion: z.number().int().nonnegative().optional(),
    serverTimeMs: z.number().int().nonnegative().optional(),
    betweenHandStartedAtMs: z.number().int().nonnegative().nullable().optional(),
    betweenHandMinUntilMs: z.number().int().nonnegative().nullable().optional(),
    betweenHandAutoStartAtMs: z.number().int().nonnegative().nullable().optional(),
    readyForNextHandPlayerIds: z.array(z.string().min(1)).optional(),
    legalActions: legalActionsSchema.optional(),
    you: z.object({
      playerId: z.string().min(1),
    }),
  })
  .strict();

export type PublicState = z.infer<typeof publicStateSchema>;
export type LegalActions = z.infer<typeof legalActionsSchema>;

const welcomeServerMessageSchema = versionedMessage({
  type: z.literal('welcome'),
  playerId: z.string().min(1),
  tableId: z.string().min(1),
});

const stateServerMessageSchema = versionedMessage({
  type: z.literal('state'),
  state: publicStateSchema,
});

const errorServerMessageSchema = versionedMessage({
  type: z.literal('error'),
  message: z.string().min(1),
});

const reactionServerMessageSchema = versionedMessage({
  type: z.literal('reaction'),
  playerId: z.string().min(1),
  emoji: tableReactionSchema,
  ts: z.number().int().nonnegative(),
});

const chatServerMessageSchema = versionedMessage({
  type: z.literal('chat'),
  playerId: z.string().min(1),
  message: z.string().trim().min(1).max(TABLE_CHAT_MAX_LENGTH),
  ts: z.number().int().nonnegative(),
});

export const serverMessageSchema = z.discriminatedUnion('type', [
  welcomeServerMessageSchema,
  stateServerMessageSchema,
  errorServerMessageSchema,
  reactionServerMessageSchema,
  chatServerMessageSchema,
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;

type VersionedMessage = { v?: number };

export function withProtocolVersion<T extends VersionedMessage>(message: T): T & { v: number } {
  if (message.v === undefined) {
    return { ...message, v: PDH_PROTOCOL_VERSION };
  }
  return message as T & { v: number };
}

function formatSchemaError(error: z.ZodError) {
  return error.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'root';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

export function parseClientMessagePayload(value: unknown): ClientMessage {
  const parsed = clientMessageSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid client message: ${formatSchemaError(parsed.error)}`);
  }
  return withProtocolVersion(parsed.data);
}

export function parseServerMessagePayload(value: unknown): ServerMessage {
  const parsed = serverMessageSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid server message: ${formatSchemaError(parsed.error)}`);
  }
  return withProtocolVersion(parsed.data);
}

export function isClientMessage(value: unknown): value is ClientMessage {
  return clientMessageSchema.safeParse(value).success;
}

export function isServerMessage(value: unknown): value is ServerMessage {
  return serverMessageSchema.safeParse(value).success;
}

export function isMutatingClientMessage(message: ClientMessage): message is MutatingClientMessage {
  return (
    message.type === 'action' ||
    message.type === 'discard' ||
    message.type === 'nextHand' ||
    message.type === 'rebuy' ||
    message.type === 'sitOut'
  );
}
