export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
  /** No answer from the server at all: the request may be worth trying again. */
  get offline() { return this.status === 0; }
}
let onSignedOut = () => {};
export const whenSignedOut = (fn: () => void) => { onSignedOut = fn; };

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ApiError("No connection. Check your network and try again.", 0);
  }
  const data = await res.json().catch(() => null);
  // A proxy or captive portal answering in our place counts as no connection.
  if (data === null) throw new ApiError("The server could not be reached. Try again in a moment.", 0);
  if (!res.ok) {
    if (res.status === 401 && path !== "/auth/login") onSignedOut();
    throw new ApiError(data.error ?? "Something went wrong. Try again.", res.status);
  }
  return data as T;
}
