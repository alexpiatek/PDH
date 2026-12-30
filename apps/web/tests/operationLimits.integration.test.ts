import { Pool } from 'pg';
import { readFileSync } from 'node:fs';
import { it, describe, expect, afterAll, beforeAll } from 'vitest';
const config = process.env.BONDI_DISPOSABLE_DB;
if (
  config &&
  (new URL(config).pathname !== '/pdh_campaign_test_followup' ||
    !/^\/tmp\/bondi-smoke\.[a-zA-Z0-9]+$/.test(new URL(config).searchParams.get('host') || ''))
)
  throw Error('Private disposable socket required');
describe.skipIf(!config)('PostgreSQL operation limits', () => {
  const db = new Pool({ connectionString: config, max: 6 });
  const wait = async (op: string, id: string, refund = false) =>
    (await db.query('SELECT public.bondi_operation_wait($1,$2,$3) AS seconds', [op, id, refund]))
      .rows[0].seconds as number;
  beforeAll(async () => {
    const sql = readFileSync('db/migrations/0008_operation_limits.sql', 'utf8');
    await db.query(sql);
    await db.query(sql);
  });
  afterAll(async () => {
    await db.end();
  });
  it.each([
    ['login', 10, 90],
    ['register', 5, 180],
    ['join', 12, 2],
    ['code', 8, 15],
    ['quick', 10, 3],
    ['create', 5, 30],
  ] as const)(
    'bounds concurrent %s requests, recovery and independent accounts',
    async (op, capacity, seconds) => {
      const key = 'parallel-' + op;
      const values = await Promise.all(Array.from({ length: capacity + 6 }, () => wait(op, key)));
      expect(values.filter((v) => v === 0)).toHaveLength(capacity);
      expect(values.filter((v) => v > 0)).toHaveLength(6);
      const retry = await wait(op, key);
      expect(retry).toBeGreaterThan(0);
      expect(retry).toBeLessThanOrEqual(seconds);
      expect(await wait(op, 'independent')).toBe(0);
      const debt = async () =>
        (
          await db.query(
            "SELECT next_at::text AS due FROM bondi_operation_limits WHERE operation=$1 AND subject_hash=sha256(convert_to($2,'UTF8'))",
            [op, key]
          )
        ).rows[0].due;
      const due = await debt();
      expect(await wait(op, key)).toBeGreaterThan(0);
      expect(await debt()).toBe(due);
      await db.query(
        "UPDATE bondi_operation_limits SET next_at=next_at-make_interval(secs=>$3) WHERE operation=$1 AND subject_hash=sha256(convert_to($2,'UTF8'))",
        [op, key, seconds]
      );
      expect(await wait(op, key)).toBe(0);
      expect(await wait(op, key)).toBeGreaterThan(0);
    }
  );
  it('allows repeated successful logins, preserving earlier failures', async () => {
    for (let i = 0; i < 9; i++) expect(await wait('login', 'mixed')).toBe(0);
    for (let i = 0; i < 15; i++) {
      expect(await wait('login', 'mixed')).toBe(0);
      await wait('login', 'mixed', true);
    }
    expect(await wait('login', 'mixed')).toBe(0);
    expect(await wait('login', 'mixed')).toBeGreaterThan(0);
  });
  it('supports six valid joins interleaved with six quick plays and isolates typo debt', async () => {
    for (let i = 0; i < 6; i++) {
      for (const op of ['quick', 'join', 'code']) expect(await wait(op, 'normal')).toBe(0);
      await wait('code', 'normal', true);
    }
    for (let i = 0; i < 8; i++) expect(await wait('code', 'normal')).toBe(0);
    expect(await wait('code', 'normal')).toBeGreaterThan(0);
    expect(await wait('quick', 'normal')).toBe(0);
  });
  it('rejects unknown operations and disallowed credits', async () => {
    await expect(wait('unknown', 'fixture')).rejects.toThrow('Unknown operation');
    await expect(wait('register', 'fixture', true)).rejects.toThrow('cannot be refunded');
  });
});
