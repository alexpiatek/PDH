// Nakama's SDK rejects HTTP requests with a Response. Only surface the bounded
// retry interval, never raw runtime errors or arbitrary upstream text.
export async function withRetryMessage<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (failure) {
    if (!(failure instanceof Response) || failure.status !== 429) throw failure;
    let seconds = 0;
    try {
      const body = await failure.json();
      const match = /^Too many attempts\. Try again in ([1-9]\d{0,2}) seconds?\.$/.exec(
        body?.message
      );
      if (match) seconds = Number(match[1]);
    } catch {
      // A proxy may supply a non-JSON response.
    }
    throw new Error(
      seconds && seconds <= 180
        ? `Too many attempts. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`
        : 'Too many attempts. Please wait before trying again.'
    );
  }
}
