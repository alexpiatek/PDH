// A socket join acknowledgement can precede the authoritative matchJoin callback.
export function matchReady() {
  const seen = new Set<string>();
  let closed = false;
  let pending: { id: string; finish: (ready: boolean) => void } | undefined;
  return {
    snapshot(id: string) {
      if (closed) return;
      seen.add(id);
      if (pending?.id === id) pending.finish(true);
    },
    wait(id: string, timeout = 15000): Promise<boolean> {
      if (closed || seen.has(id)) return Promise.resolve(!closed);
      return new Promise((resolve) => {
        const timer = setTimeout(() => pending?.finish(false), timeout);
        pending = {
          id,
          finish(ready) {
            clearTimeout(timer);
            pending = undefined;
            resolve(ready);
          },
        };
      });
    },
    close() {
      closed = true;
      pending?.finish(false);
    },
  };
}
