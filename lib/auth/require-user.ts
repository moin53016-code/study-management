import { NextRequest, NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/auth/supabase-server";
import { DomainError } from "@/lib/db/repositories";
import { ZodError } from "zod";

export interface AuthenticatedContext {
  userId: string;
  email: string;
  user: User;
}

/**
 * Verifies the Supabase authentication session on the server.
 * Never trusts client-supplied user_id.
 */
export async function requireAuthenticatedUser(
  req?: NextRequest
): Promise<AuthenticatedContext> {
  if (!isSupabaseServerConfigured()) {
    throw new DomainError(
      "Authentication service is not configured on the server.",
      503,
      "AUTH_UNCONFIGURED"
    );
  }

  const supabase = await createSupabaseServerClient();
  const authHeader = req?.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : undefined;

  const { data, error } = bearerToken
    ? await supabase.auth.getUser(bearerToken)
    : await supabase.auth.getUser();

  if (error || !data.user) {
    throw new DomainError("Authentication required.", 401, "UNAUTHORIZED");
  }

  return {
    userId: data.user.id,
    email: data.user.email ?? "",
    user: data.user,
  };
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof DomainError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        details: err.details,
      },
      { status: err.statusCode }
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: err.issues[0]?.message ?? "Invalid input data.",
        code: "VALIDATION_ERROR",
        details: err.flatten(),
      },
      { status: 400 }
    );
  }
  const message =
    err instanceof Error ? err.message : "An unexpected error occurred.";
  return NextResponse.json(
    { error: message, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}

export function formatAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("over_email_send_rate_limit") || lower.includes("too many requests")) {
    return "Too many verification attempts. Please wait a minute before requesting another code.";
  }
  if (lower.includes("token has expired") || lower.includes("otp") && lower.includes("expired")) {
    return "That verification code has expired. Please request a new 6-digit code.";
  }
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password. Double-check your credentials or reset your password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Your email address is not verified yet. Please verify with your email code.";
  }
  if (lower.includes("weak password") || lower.includes("should be at least")) {
    return "Choose a stronger password (at least 8 characters with letters and numbers).";
  }
  if (lower.includes("user already registered")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  return raw || "Authentication failed. Please try again.";
}
