"use client";

import { ACCOUNT_HEADER, accountMatches } from "@/lib/auth/account-binding";

export interface BrowserIdentity {
  id: string;
  email: string;
  name: string;
}

export const DEACTIVATED_MESSAGE = "Your account has been deactivated by your administrator.";
export class AccountDeactivatedError extends Error {
  constructor() { super(DEACTIVATED_MESSAGE); this.name = "AccountDeactivatedError"; }
}

export const SESSION_EVENT = "study-management:session-changed";
export const SESSION_STORAGE_KEY = "study-management:session-event";

/** Broadcast only a change notification, never a user ID, password or token. */
export function notifyAuthSessionChanged() {
  window.dispatchEvent(new Event(SESSION_EVENT));
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, `${Date.now()}-${Math.random()}`);
  } catch { /* Other tabs will revalidate on focus. */ }
}

/** No SDK client cache: read identity through the application's server guard. */
export async function readApplicationSession(signal?: AbortSignal): Promise<BrowserIdentity | null> {
  const response = await fetch("/api/session", {
    credentials: "same-origin", cache: "no-store", signal,
  });
  if (response.status === 403) {
    const body = await response.json().catch(() => null);
    if (body?.code === "ACCOUNT_DEACTIVATED") throw new AccountDeactivatedError();
    return null;
  }
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Authentication service is unavailable. Please try again.");
  const value: unknown = await response.json();
  if (!value || typeof value !== "object") throw new Error("Invalid session response.");
  const user = value as Record<string, unknown>;
  if (typeof user.id !== "string" || !user.id || typeof user.email !== "string" || typeof user.name !== "string"
      || !accountMatches(response.headers.get(ACCOUNT_HEADER), user.id)) {
    throw new Error("Invalid session response.");
  }
  return { id: user.id, email: user.email, name: user.name };
}

export function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}
export const onlineSnapshot = () => navigator.onLine;
export const serverOnlineSnapshot = () => true;
