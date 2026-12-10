import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { DomainError } from "@/lib/db/repositories";

export interface NeonAuthenticatedUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface NeonAuthenticatedContext {
  userId: string;
  email: string;
  user: NeonAuthenticatedUser;
}

const neonSessionSchema = z.object({
  user: z.object({
    id: z.string().min(1),
    email: z.string().email(),
    name: z.string().nullable().optional(),
    emailVerified: z.boolean(),
  }),

  session: z.object({
    userId: z.string().min(1),

    expiresAt: z.union([
      z.string(),
      z.date(),
    ]),
  }),
});

function authenticationRequired(): DomainError {
  return new DomainError(
    "Authentication required.",
    401,
    "UNAUTHORIZED"
  );
}

function authenticationUnavailable(): DomainError {
  return new DomainError(
    "Authentication service is temporarily unavailable.",
    503,
    "AUTH_UNAVAILABLE"
  );
}

function getErrorStatus(error: unknown): number | undefined {
  if (
    !error ||
    typeof error !== "object"
  ) {
    return undefined;
  }

  const record = error as Record<string, unknown>;

  const status =
    record.status ?? record.statusCode;

  if (typeof status === "number") {
    return status;
  }

  if (
    typeof status === "string" &&
    /^\d{3}$/.test(status)
  ) {
    return Number(status);
  }

  return undefined;
}

function getErrorCode(error: unknown): string {
  if (
    !error ||
    typeof error !== "object"
  ) {
    return "";
  }

  const record = error as Record<string, unknown>;

  return typeof record.code === "string"
    ? record.code.toUpperCase()
    : "";
}

function convertSessionError(error: unknown): DomainError {
  const status = getErrorStatus(error);
  const code = getErrorCode(error);

  if (
    code === "EMAIL_NOT_VERIFIED" ||
    code === "EMAIL_NOT_CONFIRMED"
  ) {
    return new DomainError(
      "Verify your email address before continuing.",
      403,
      "EMAIL_NOT_VERIFIED"
    );
  }

  if (
    status === 401 ||
    code === "UNAUTHORIZED" ||
    code === "SESSION_EXPIRED" ||
    code === "INVALID_SESSION"
  ) {
    return authenticationRequired();
  }

  if (status === 403) {
    return new DomainError(
      "Access denied.",
      403,
      "FORBIDDEN"
    );
  }

  return authenticationUnavailable();
}

/**
 * Validates a session obtained from the trusted
 * server-side Neon Auth SDK.
 *
 * Never pass client-supplied session data here.
 */
export function validateNeonSession(
  sessionData: unknown,
  now: Date = new Date()
): NeonAuthenticatedContext {
  if (sessionData == null) {
    throw authenticationRequired();
  }

  const result =
    neonSessionSchema.safeParse(sessionData);

  if (!result.success) {
    throw authenticationUnavailable();
  }

  const { user, session } = result.data;

  // Ensure the session belongs to the returned user.
  if (session.userId !== user.id) {
    throw authenticationRequired();
  }

  const expiresAt =
    session.expiresAt instanceof Date
      ? session.expiresAt.getTime()
      : Date.parse(session.expiresAt);

  if (!Number.isFinite(expiresAt)) {
    throw authenticationUnavailable();
  }

  if (expiresAt <= now.getTime()) {
    throw authenticationRequired();
  }

  if (!user.emailVerified) {
    throw new DomainError(
      "Verify your email address before continuing.",
      403,
      "EMAIL_NOT_VERIFIED"
    );
  }

  return {
    userId: user.id,

    email: user.email,

    user: {
      id: user.id,
      email: user.email,
      name: user.name ?? "",
      emailVerified: user.emailVerified,
    },
  };
}

/**
 * Verifies the current request's Neon Auth session.
 *
 * The user ID is derived only from the trusted
 * authentication server.
 */
export async function requireNeonAuthenticatedUser():
  Promise<NeonAuthenticatedContext> {
  const baseUrl =
    process.env.NEON_AUTH_BASE_URL?.trim();

  const cookieSecret =
    process.env.NEON_AUTH_COOKIE_SECRET?.trim();

  if (
    !baseUrl ||
    !cookieSecret ||
    cookieSecret.length < 32
  ) {
    throw new DomainError(
      "Authentication service is not configured.",
      503,
      "AUTH_UNCONFIGURED"
    );
  }

  let result: Awaited<
    ReturnType<
      typeof import("@/lib/auth/server")
        .readFreshNeonSession
    >
  >;

  try {
    const { readFreshNeonSession } =
      await import("@/lib/auth/server");

    result = await readFreshNeonSession();
  } catch (error) {
    throw convertSessionError(error);
  }

  if (result.error) {
    throw convertSessionError(result.error);
  }

  const identity = validateNeonSession(result.data);
  const status = await getDb().query<{enabled:boolean}>("SELECT enabled FROM profiles WHERE auth_user_id=$1",[identity.userId]);
  if(status.rows[0]?.enabled===false) throw new DomainError("Your account has been deactivated.",403,"ACCOUNT_DEACTIVATED");
  return identity;
}