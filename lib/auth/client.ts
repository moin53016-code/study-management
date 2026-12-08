"use client";

import { createAuthClient } from "@neon/auth/next";

export const authClient = createAuthClient();

// Temporary safety gate during the migration.
// Enable the application cutover only after Phase 5
// backend and session integration is complete.
export const AUTH_PREVIEW_ONLY = true;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const OTP_RESEND_SECONDS = 60;

const VERIFICATION_EMAIL_KEY =
  "study-management-verification-email";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function rememberVerificationEmail(
  email: string
): void {
  try {
    sessionStorage.setItem(
      VERIFICATION_EMAIL_KEY,
      normalizeEmail(email)
    );
  } catch {
    // Verification remains available through manual email entry.
  }
}

export function readVerificationEmail(): string {
  try {
    return (
      sessionStorage.getItem(
        VERIFICATION_EMAIL_KEY
      ) ?? ""
    );
  } catch {
    return "";
  }
}

export function clearVerificationEmail(): void {
  try {
    sessionStorage.removeItem(
      VERIFICATION_EMAIL_KEY
    );
  } catch {
    // Storage may be unavailable.
  }
}

export function isEmailVerificationError(
  error: unknown
): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = error as Record<string, unknown>;

  const code = String(
    record.code ?? ""
  ).toUpperCase();

  const message = String(
    record.message ?? ""
  ).toLowerCase();

  return (
    code === "EMAIL_NOT_VERIFIED" ||
    code === "EMAIL_NOT_CONFIRMED" ||
    message.includes("email not verified") ||
    message.includes("email not confirmed")
  );
}

export async function getVerifiedNeonUser() {
  const { data, error } =
    await authClient.getSession();

  if (error) {
    throw error;
  }

  if (
    !data?.user?.id ||
    data.user.emailVerified !== true
  ) {
    return null;
  }

  return {
    id: data.user.id,
    email: data.user.email,
    name: data.user.name ?? "",
  };
}