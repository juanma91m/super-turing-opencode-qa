// In-memory transport double. An abort is an observation, not a release:
// a producer can still complete after its consumer has changed context.
export function controlledResponses() {
  const calls = new Map();
  let closed = false;
  function request(key, signal) {
    if (closed || typeof key !== 'string' || !key || !(signal instanceof AbortSignal))
      throw Error('Unverifiable request');
    const attempts = calls.get(key) ?? [];
    const result = Promise.withResolvers();
    // The consumer can abort during backoff, after the first rejection.
    const call = { signal, settled: false };
    call.finish = (value, failed) => {
      if (call.settled) throw Error('Already settled');
      call.settled = true;
      if (failed) result.reject(value);
      else result.resolve(value);
    };
    attempts.push(call);
    calls.set(key, attempts);
    return result.promise;
  }
  function at(key, attempt) {
    const call = calls.get(key)?.[attempt - 1];
    if (!Number.isSafeInteger(attempt) || !call) throw Error('No such request');
    return call;
  }
  return {
    request,
    count: key => calls.get(key)?.length ?? 0,
    state(key, attempt = 1) {
      const { signal, settled } = at(key, attempt);
      return { aborted:signal.aborted, settled };
    },
    release(key, value, attempt = 1) { at(key, attempt).finish(value, false); },
    fail(key, error, attempt = 1) { at(key, attempt).finish(error, true); },
    close() {
      closed = true;
      for (const attempts of calls.values())
        for (const call of attempts)
          if (!call.settled) call.finish(new Error('Control closed'), true);
    },
  };
}
