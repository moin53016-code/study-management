/** A consistency check, never a substitute for server session verification. */
export const ACCOUNT_HEADER = "x-study-user-id";

export function encodeAccount(userId: string): string {
  return encodeURIComponent(userId);
}

export function accountMatches(header: string | null, userId: string): boolean {
  return header === encodeAccount(userId);
}

export function accountHeaders(userId: string, initial?: HeadersInit): Headers {
  const headers = new Headers(initial);
  headers.set(ACCOUNT_HEADER, encodeAccount(userId));
  return headers;
}

export function privateHeaders(userId?: string): Headers {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (userId !== undefined) headers.set(ACCOUNT_HEADER, encodeAccount(userId));
  return headers;
}
