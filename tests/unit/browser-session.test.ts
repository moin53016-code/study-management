import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountDeactivatedError, readApplicationSession } from "@/lib/auth/browser-session";

afterEach(() => vi.unstubAllGlobals());

describe("browser session account status", () => {
  it("distinguishes deactivated accounts from signed-out sessions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ code: "ACCOUNT_DEACTIVATED" }, { status: 403 })));
    await expect(readApplicationSession()).rejects.toBeInstanceOf(AccountDeactivatedError);
  });
  it.each([401, 403])("keeps ordinary HTTP %i rejection signed out", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ code: "UNAUTHORIZED" }, { status })));
    await expect(readApplicationSession()).resolves.toBeNull();
  });
  it("still verifies account binding for successful sessions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ id: "student-1", email: "test@example.com", name: "Test" })));
    await expect(readApplicationSession()).rejects.toThrow("Invalid session response");
  });
});
