import { describe, expect, it } from "vitest";
import { ACCOUNT_HEADER, accountHeaders, accountMatches, privateHeaders } from "@/lib/auth/account-binding";
import { NextRequest } from "next/server";
import { requireExpectedAccount, verifyMutationOrigin } from "@/lib/auth/require-user";
import { vi, afterEach } from "vitest";

vi.mock("@/lib/auth/neon-session", () => ({ requireNeonAuthenticatedUser: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

describe("Phase 5 account binding", () => {
  it("matches only the encoded opaque user ID", () => {
    const owner = "neon-user/123";
    expect(accountMatches(accountHeaders(owner).get(ACCOUNT_HEADER), owner)).toBe(true);
    expect(accountMatches(accountHeaders(owner).get(ACCOUNT_HEADER), "other-user")).toBe(false);
    expect(accountMatches(null, owner)).toBe(false);
  });
  it("rejects missing or stale expected identity", () => {
    const missing = new NextRequest("http://localhost:3000/api/sync", { method: "POST" });
    const stale = new NextRequest("http://localhost:3000/api/sync", { method: "POST", headers: accountHeaders("user-a") });
    expect(() => requireExpectedAccount(missing, "user-b")).toThrow(expect.objectContaining({ statusCode: 409 }));
    expect(() => requireExpectedAccount(stale, "user-b")).toThrow(expect.objectContaining({ statusCode: 409 }));
    expect(() => requireExpectedAccount(stale, "user-a")).not.toThrow();
  });
  it("does not cache authenticated responses", () => {
    expect(privateHeaders("user-a").get("cache-control")).toContain("no-store");
    expect(privateHeaders("user-a").get(ACCOUNT_HEADER)).toBe("user-a");
  });
  it("rejects cross-origin mutations", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    const request = (origin?: string) => new NextRequest("http://localhost:3000/api/profile", {
      method: "PATCH", headers: origin ? { origin } : {},
    });
    expect(() => verifyMutationOrigin(request("https://example.org"))).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(() => verifyMutationOrigin(request())).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(() => verifyMutationOrigin(request("http://localhost:3000"))).not.toThrow();
  });
});
