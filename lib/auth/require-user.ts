import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { DomainError } from "@/lib/db/repositories";
import { requireNeonAuthenticatedUser, type NeonAuthenticatedContext } from "@/lib/auth/neon-session";
import { ACCOUNT_HEADER, accountMatches, privateHeaders } from "@/lib/auth/account-binding";

export type AuthenticatedContext = NeonAuthenticatedContext;
export { formatAuthErrorMessage } from "@/lib/auth/errors";

/** Reject stale account-bound requests before any application data changes. */
export function requireExpectedAccount(req: NextRequest, userId: string): void {
  if (!accountMatches(req.headers.get(ACCOUNT_HEADER), userId)) {
    throw new DomainError("Your signed-in account changed. Reload and try again.", 409, "ACCOUNT_MISMATCH");
  }
}

/** Browser mutations must be same-origin. Configure NEXT_PUBLIC_APP_URL accurately. */
export function verifyMutationOrigin(req: NextRequest): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  let expected: string;
  try {
    expected = new URL(process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).origin;
  } catch {
    throw new DomainError("Application origin is not configured correctly.", 503, "APP_ORIGIN_UNCONFIGURED");
  }
  if (req.headers.get("origin") !== expected || req.headers.get("sec-fetch-site") === "cross-site") {
    throw new DomainError("Request origin is not allowed.", 403, "ORIGIN_FORBIDDEN");
  }
}

export async function requireAuthenticatedUser(req?: NextRequest): Promise<AuthenticatedContext> {
  const identity = await requireNeonAuthenticatedUser();
  if (req) {
    verifyMutationOrigin(req);
    if (req.headers.has(ACCOUNT_HEADER) || !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      requireExpectedAccount(req, identity.userId);
    }
  }
  return identity;
}

export function handleApiError(err: unknown): NextResponse {
  const headers = privateHeaders();
  if (err instanceof DomainError) {
    return NextResponse.json({
      error: err.statusCode >= 500 ? "The service is temporarily unavailable. Please try again." : err.message,
      code: err.code,
      ...(err.statusCode < 500 ? { details: err.details } : {}),
    }, { status: err.statusCode, headers });
  }
  if (err instanceof ZodError) {
    return NextResponse.json({
      error: err.issues[0]?.message ?? "Invalid input data.",
      code: "VALIDATION_ERROR",
      details: err.flatten(),
    }, { status: 400, headers });
  }
  // Do not log request bodies, tokens or upstream connection details.
  console.error("Study Management API request failed.");
  return NextResponse.json({ error: "An unexpected error occurred.", code: "INTERNAL_ERROR" }, { status: 500, headers });
}
