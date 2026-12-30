const RETRY_DELAY_MS = 500;
/** No single request to IKEA may hang a tool call: give up after this long. */
export const REQUEST_TIMEOUT_MS = 10_000;
/** All the requests of one tool call, with their retries, have to finish within this. */
export const CALL_TIMEOUT_MS = 30_000;

function shouldRetry(status: number): boolean {
  return status === 429 || status >= 500;
}

/** What came of a request to IKEA that failed, in a few words. */
export function failureReason(err: unknown): string {
  const { status } = err as { status?: number };
  if (status !== undefined) return `HTTP ${status}`;
  return err instanceof TypeError || (err as Error).name === "TimeoutError" ? "no response" : "unreadable answer";
}

/** Starts the time of one tool call. The function tells how many milliseconds are left: none once the client has cancelled the call. */
export function startCallTime(cancelled?: AbortSignal): () => number {
  const end = Date.now() + CALL_TIMEOUT_MS;
  return () => (cancelled?.aborted ? 0 : end - Date.now());
}

async function attempt<T>(url: string, headers: Record<string, string>, timeLeft: () => number): Promise<T> {
  const left = timeLeft();
  if (left <= 0) throw new DOMException("The tool call ran out of time", "TimeoutError");
  const res = await fetch(url, {
    headers: { Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, left)),
  });
  if (!res.ok) {
    const err = Object.assign(new Error(`HTTP ${res.status} ${res.statusText}: ${url}`), { status: res.status });
    if (!shouldRetry(res.status)) throw err;
    const retryAfter = Number(res.headers.get("Retry-After") ?? 0) * 1000;
    throw Object.assign(err, { retryable: true, delay: retryAfter > 0 ? retryAfter : RETRY_DELAY_MS });
  }
  return res.json() as Promise<T>;
}

export async function fetchJson<T>(
  url: string,
  headers: Record<string, string> = {},
  timeLeft = startCallTime()
): Promise<T> {
  try {
    return await attempt<T>(url, headers, timeLeft);
  } catch (err) {
    const { retryable, delay = RETRY_DELAY_MS } = err as { retryable?: boolean; delay?: number };
    // Network-level failures (TypeError from fetch) also get one retry.
    if (!retryable && !(err instanceof TypeError)) throw err;
    // Retry-After can ask for a longer wait than the call has left.
    if (delay >= timeLeft()) throw err;
    await new Promise((r) => setTimeout(r, delay));
    return attempt<T>(url, headers, timeLeft);
  }
}

/**
 * Runs tasks with at most `limit` concurrent promises, preserving input order. Starts no more tasks once one has failed.
 */
export async function pMap<T, U>(
  items: T[],
  fn: (item: T) => Promise<U>,
  limit: number
): Promise<U[]> {
  const results: U[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch (err) {
        next = items.length;
        throw err;
      }
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}
