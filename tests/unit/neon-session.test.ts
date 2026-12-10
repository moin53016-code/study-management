import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  requireNeonAuthenticatedUser,
  validateNeonSession,
} from "@/lib/auth/neon-session";

import {
  formatAuthErrorMessage,
} from "@/lib/auth/errors";

import {
  readFreshNeonSession,
} from "@/lib/auth/server";

vi.mock("@/lib/auth/server", () => ({
  readFreshNeonSession: vi.fn(),
}));

const mockReadSession =
  vi.mocked(readFreshNeonSession);

const { mockProfileQuery } = vi.hoisted(() => ({
  mockProfileQuery: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  getDb: () => ({ query: mockProfileQuery }),
}));

const NOW = new Date(
  "2026-01-01T10:00:00.000Z"
);

function createValidSession() {
  return {
    user: {
      id: "neon-user-123",
      email: "student@example.com",
      name: "Test Student",
      emailVerified: true,
    },

    session: {
      userId: "neon-user-123",
      expiresAt: "2099-01-01T11:00:00.000Z",
    },
  };
}

describe("Neon session validation", () => {
  it("accepts a verified valid session", () => {
    const result = validateNeonSession(
      createValidSession(),
      NOW
    );

    expect(result).toEqual({
      userId: "neon-user-123",
      email: "student@example.com",

      user: {
        id: "neon-user-123",
        email: "student@example.com",
        name: "Test Student",
        emailVerified: true,
      },
    });
  });

  it("supports non-UUID user IDs", () => {
    const session = createValidSession();

    session.user.id = "custom-user-id";
    session.session.userId = "custom-user-id";

    const result = validateNeonSession(
      session,
      NOW
    );

    expect(result.userId).toBe(
      "custom-user-id"
    );
  });

  it("supports UUID user IDs", () => {
    const session = createValidSession();

    const uuid =
      "11111111-1111-4111-8111-111111111111";

    session.user.id = uuid;
    session.session.userId = uuid;

    const result = validateNeonSession(
      session,
      NOW
    );

    expect(result.userId).toBe(uuid);
  });

  it("rejects a missing session", () => {
    expect(() =>
      validateNeonSession(null, NOW)
    ).toThrow(
      expect.objectContaining({
        statusCode: 401,
        code: "UNAUTHORIZED",
      })
    );
  });

  it("rejects expired sessions", () => {
    const session = createValidSession();

    session.session.expiresAt =
      "2026-01-01T09:00:00.000Z";

    expect(() =>
      validateNeonSession(session, NOW)
    ).toThrow(
      expect.objectContaining({
        statusCode: 401,
        code: "UNAUTHORIZED",
      })
    );
  });

  it("rejects sessions expiring at the current time", () => {
    const session = createValidSession();

    session.session.expiresAt =
      NOW.toISOString();

    expect(() =>
      validateNeonSession(session, NOW)
    ).toThrow(
      expect.objectContaining({
        statusCode: 401,
      })
    );
  });

  it("rejects unverified email addresses", () => {
    const session = createValidSession();

    session.user.emailVerified = false;

    expect(() =>
      validateNeonSession(session, NOW)
    ).toThrow(
      expect.objectContaining({
        statusCode: 403,
        code: "EMAIL_NOT_VERIFIED",
      })
    );
  });

  it("rejects mismatched user identities", () => {
    const session = createValidSession();

    session.session.userId =
      "different-user";

    expect(() =>
      validateNeonSession(session, NOW)
    ).toThrow(
      expect.objectContaining({
        statusCode: 401,
        code: "UNAUTHORIZED",
      })
    );
  });

  it("rejects malformed session data", () => {
    expect(() =>
      validateNeonSession(
        {
          user: {
            id: "test-user",
          },
        },
        NOW
      )
    ).toThrow(
      expect.objectContaining({
        statusCode: 503,
        code: "AUTH_UNAVAILABLE",
      })
    );
  });

  it("rejects invalid expiration timestamps", () => {
    const session = createValidSession();

    session.session.expiresAt =
      "invalid-date";

    expect(() =>
      validateNeonSession(session, NOW)
    ).toThrow(
      expect.objectContaining({
        statusCode: 503,
        code: "AUTH_UNAVAILABLE",
      })
    );
  });

  it("does not expose session tokens", () => {
    const session = {
      ...createValidSession(),

      session: {
        ...createValidSession().session,
        token: "private-session-token",
      },
    };

    const result = validateNeonSession(
      session,
      NOW
    );

    expect(
      JSON.stringify(result)
    ).not.toContain(
      "private-session-token"
    );
  });
});

describe("Neon server authentication guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockProfileQuery.mockResolvedValue({ rows: [{ enabled: true }] });

    vi.stubEnv(
      "NEON_AUTH_BASE_URL",
      "https://auth.example.com/neondb/auth"
    );

    vi.stubEnv(
      "NEON_AUTH_COOKIE_SECRET",
      "a".repeat(44)
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts a valid server-verified session", async () => {
    mockReadSession.mockResolvedValue({
      data: createValidSession(),
      error: null,
    } as unknown as Awaited<
      ReturnType<typeof readFreshNeonSession>
    >);

    const result =
      await requireNeonAuthenticatedUser();

    expect(result.userId).toBe(
      "neon-user-123"
    );

    expect(
      mockReadSession
    ).toHaveBeenCalledTimes(1);
    expect(mockProfileQuery).toHaveBeenCalledTimes(1);
    expect(mockProfileQuery).toHaveBeenCalledWith(
      "SELECT enabled FROM profiles WHERE auth_user_id=$1",
      ["neon-user-123"]
    );
  });

  it("rejects a deactivated student with a valid session", async () => {
    mockReadSession.mockResolvedValue({
      data: createValidSession(),
      error: null,
    } as unknown as Awaited<ReturnType<typeof readFreshNeonSession>>);
    mockProfileQuery.mockResolvedValueOnce({ rows: [{ enabled: false }] });

    await expect(requireNeonAuthenticatedUser()).rejects.toMatchObject({
      statusCode: 403,
      code: "ACCOUNT_DEACTIVATED",
    });
    expect(mockProfileQuery).toHaveBeenCalledTimes(1);
  });

  it("allows a verified new student without a profile", async () => {
    mockReadSession.mockResolvedValue({
      data: createValidSession(),
      error: null,
    } as unknown as Awaited<ReturnType<typeof readFreshNeonSession>>);
    mockProfileQuery.mockResolvedValueOnce({ rows: [] });

    await expect(requireNeonAuthenticatedUser()).resolves.toMatchObject({
      userId: "neon-user-123",
    });
    expect(mockProfileQuery).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the profile database is unavailable", async () => {
    mockReadSession.mockResolvedValue({
      data: createValidSession(),
      error: null,
    } as unknown as Awaited<ReturnType<typeof readFreshNeonSession>>);
    const databaseError = new Error("Profile database unavailable");
    mockProfileQuery.mockRejectedValueOnce(databaseError);

    await expect(requireNeonAuthenticatedUser()).rejects.toBe(databaseError);
    expect(mockProfileQuery).toHaveBeenCalledTimes(1);
  });

  it("rejects an unauthenticated request", async () => {
    mockReadSession.mockResolvedValue({
      data: null,
      error: null,
    } as unknown as Awaited<
      ReturnType<typeof readFreshNeonSession>
    >);

    await expect(
      requireNeonAuthenticatedUser()
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });
    expect(mockProfileQuery).not.toHaveBeenCalled();
  });

  it("rejects an unconfigured auth service", async () => {
    vi.stubEnv(
      "NEON_AUTH_BASE_URL",
      ""
    );

    await expect(
      requireNeonAuthenticatedUser()
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "AUTH_UNCONFIGURED",
    });

    expect(
      mockReadSession
    ).not.toHaveBeenCalled();
  });

  it("handles revoked or invalid sessions", async () => {
    mockReadSession.mockResolvedValue({
      data: null,

      error: {
        status: 401,
        code: "INVALID_SESSION",
      },
    } as unknown as Awaited<
      ReturnType<typeof readFreshNeonSession>
    >);

    await expect(
      requireNeonAuthenticatedUser()
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });
    expect(mockProfileQuery).not.toHaveBeenCalled();
  });

  it("handles authentication service failures", async () => {
    mockReadSession.mockRejectedValue(
      new Error("Network request failed")
    );

    await expect(
      requireNeonAuthenticatedUser()
    ).rejects.toMatchObject({
      statusCode: 503,
      code: "AUTH_UNAVAILABLE",
    });
  });

  it("does not expose private upstream errors", async () => {
    mockReadSession.mockRejectedValue(
      new Error(
        "Private upstream authentication details"
      )
    );

    await expect(
      requireNeonAuthenticatedUser()
    ).rejects.toMatchObject({
      message:
        "Authentication service is temporarily unavailable.",
    });
  });
});

describe("Authentication error formatting", () => {
  it("formats invalid credentials", () => {
    expect(
      formatAuthErrorMessage({
        code: "INVALID_EMAIL_OR_PASSWORD",
      })
    ).toContain(
      "Incorrect email or password"
    );
  });

  it("formats expired OTP codes", () => {
    expect(
      formatAuthErrorMessage({
        code: "OTP_EXPIRED",
      })
    ).toContain(
      "verification code has expired"
    );
  });

  it("formats unverified email errors", () => {
    expect(
      formatAuthErrorMessage({
        code: "EMAIL_NOT_VERIFIED",
      })
    ).toContain(
      "not verified yet"
    );
  });

  it("formats rate-limit errors", () => {
    expect(
      formatAuthErrorMessage({
        status: 429,
      })
    ).toContain(
      "Too many verification attempts"
    );
  });

  it("does not leak unknown technical errors", () => {
    expect(
      formatAuthErrorMessage(
        new Error(
          "Internal private authentication details"
        )
      )
    ).toBe(
      "Authentication failed. Please try again."
    );
  });
});
