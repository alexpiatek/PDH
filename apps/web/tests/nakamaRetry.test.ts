import { it, expect } from 'vitest';
import { withRetryMessage } from '../lib/nakamaRetry';
import { formatNakamaError } from '../lib/nakamaClient';
it.each([1, 3, 15, 90, 180])(
  'renders a safe %i-second wait through the UI formatter',
  async (seconds) => {
    const message =
      'Too many attempts. Try again in ' + seconds + (seconds === 1 ? ' second.' : ' seconds.');
    const error = await withRetryMessage(
      Promise.reject(Response.json({ message, code: 8 }, { status: 429 }))
    ).catch((e) => e);
    expect(formatNakamaError(error)).toBe(message);
  }
);
it.each([
  'not JSON',
  '{"message":"internal details"}',
  '{"message":"Too many attempts. Try again in 999 seconds."}',
])('hides untrusted responses', async (body) => {
  await expect(
    withRetryMessage(Promise.reject(new Response(body, { status: 429 })))
  ).rejects.toThrow('Please wait before trying again.');
});
it('preserves other errors and successful values', async () => {
  const failure = new Response('unauthorized', { status: 401 });
  await expect(withRetryMessage(Promise.reject(failure))).rejects.toBe(failure);
  await expect(withRetryMessage(Promise.resolve(1))).resolves.toBe(1);
});
