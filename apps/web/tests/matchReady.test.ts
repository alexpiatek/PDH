import { expect, it } from 'vitest';
import { matchReady } from '../lib/matchReady';
it('holds sends until the joined table publishes its state', async () => {
  const gate = matchReady();
  let sends = 0;
  const result = gate.wait('a').then((ok) => {
    if (ok) sends++;
  });
  gate.snapshot('b');
  await Promise.resolve();
  expect(sends).toBe(0);
  gate.snapshot('a');
  gate.snapshot('a');
  await result;
  expect(sends).toBe(1);
});
it('accepts a snapshot before the acknowledgement', async () => {
  const gate = matchReady();
  gate.snapshot('a');
  expect(await gate.wait('a')).toBe(true);
});
it('cancels on disposal and ignores late state', async () => {
  const gate = matchReady();
  const result = gate.wait('a');
  gate.close();
  gate.snapshot('a');
  expect(await result).toBe(false);
  expect(await gate.wait('a')).toBe(false);
});
it('fails closed on timeout', async () => {
  expect(await matchReady().wait('a', 5)).toBe(false);
});
