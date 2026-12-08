"use client";

import { createAuthClient } from "@neon/auth/next";
import { readApplicationSession } from "@/lib/auth/browser-session";

export const authClient = createAuthClient();
// Opt in only after all complete files and the database target have been verified.
export const AUTH_PREVIEW_ONLY = process.env.NEXT_PUBLIC_NEON_APP_ENABLED !== "true";
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const OTP_RESEND_SECONDS = 60;
const VERIFICATION_EMAIL_KEY = "study-management-verification-email";
const VERIFICATION_DEADLINE_KEY = "study-management-verification-deadline";
const VERIFICATION_EVENT = "study-management:verification-changed";

export function normalizeEmail(email: string): string { return email.trim().toLowerCase(); }

export function rememberVerificationEmail(email: string, otpSent = true): void {
  try {
    sessionStorage.setItem(VERIFICATION_EMAIL_KEY, normalizeEmail(email));
    if (otpSent) sessionStorage.setItem(VERIFICATION_DEADLINE_KEY, String(Date.now() + OTP_RESEND_SECONDS * 1000));
    else sessionStorage.removeItem(VERIFICATION_DEADLINE_KEY);
  } catch { /* Manual entry remains available. */ }
  window.dispatchEvent(new Event(VERIFICATION_EVENT));
}
export function readVerificationEmail(): string {
  try { return sessionStorage.getItem(VERIFICATION_EMAIL_KEY) ?? ""; }
  catch { return ""; }
}
export function readVerificationDeadline(): number {
  try {
    const deadline = Number(sessionStorage.getItem(VERIFICATION_DEADLINE_KEY) ?? 0);
    return Number.isFinite(deadline) ? deadline : 0;
  } catch { return 0; }
}
export function subscribeVerification(onChange: () => void) {
  window.addEventListener(VERIFICATION_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(VERIFICATION_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
export function clearVerificationEmail(): void {
  try {
    sessionStorage.removeItem(VERIFICATION_EMAIL_KEY);
    sessionStorage.removeItem(VERIFICATION_DEADLINE_KEY);
  } catch { /* Storage may be unavailable. */ }
  window.dispatchEvent(new Event(VERIFICATION_EVENT));
}
export function isEmailVerificationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as Record<string, unknown>;
  const code = String(record.code ?? "").toUpperCase();
  const message = String(record.message ?? "").toLowerCase();
  return code === "EMAIL_NOT_VERIFIED" || code === "EMAIL_NOT_CONFIRMED"
    || message.includes("email not verified") || message.includes("email not confirmed");
}
export async function getVerifiedNeonUser() { return readApplicationSession(); }
