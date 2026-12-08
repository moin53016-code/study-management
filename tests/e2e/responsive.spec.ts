import { expect, test } from "@playwright/test";

test.describe("Study Management responsive & accessibility checks", () => {
  test("login page renders cleanly without horizontal overflow and supports keyboard focus", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { name: "Study Management" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue with Google" })
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();

    // Ensure no horizontal overflow on mobile/tablet/desktop viewports
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    // Keyboard tab navigation reaches an interactive control
    await page.keyboard.press("Tab");
    const focusedTag = await page.evaluate(
      () => document.activeElement?.tagName
    );
    expect(["BUTTON", "INPUT", "A"]).toContain(focusedTag);
  });

  test("signup and forgot-password routes work and manifest/service worker are served", async ({
    page,
    request,
  }) => {
    await page.goto("/signup");
    await expect(
      page.getByRole("heading", { name: "Create your account" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create account", exact: true })
    ).toBeVisible();

    await page.goto("/forgot-password");
    await expect(
      page.getByRole("heading", { name: "Reset your password" })
    ).toBeVisible();

    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe("Study Management");
    expect(manifest.display).toBe("standalone");

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);

    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const health = await healthRes.json();
    expect(health.ok).toBe(true);
  });

  test("private API routes reject unauthenticated access with 401 or 503", async ({
    request,
  }) => {
    const res = await request.get("/api/bootstrap");
    expect([401, 503]).toContain(res.status());

    const cronRes = await request.post("/api/cron/reminders");
    expect(cronRes.status()).toBe(401);
  });

  test("IndexedDB storage isolates user databases and persists across reload", async ({
    page,
  }) => {
    await page.goto("/login");
    const isolationResult = await page.evaluate(async () => {
      const openDb = (name: string) =>
        new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open(name, 1);
          req.onupgradeneeded = () => {
            req.result.createObjectStore("syncQueue", { keyPath: "mutationId" });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });

      const dbA = await openDb("StudyManagement_neon_userA");
      await new Promise<void>((resolve, reject) => {
        const tx = dbA.transaction("syncQueue", "readwrite");
        tx.objectStore("syncQueue").put({
          mutationId: "mut-a-1",
          status: "present",
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      dbA.close();

      const dbB = await openDb("StudyManagement_neon_userB");
      const countB = await new Promise<number>((resolve, reject) => {
        const tx = dbB.transaction("syncQueue", "readonly");
        const req = tx.objectStore("syncQueue").count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      dbB.close();
      return { countB };
    });

    expect(isolationResult.countB).toBe(0);

    // Reload page and confirm User A's offline entry survived refresh
    await page.reload();
    const countAfterReload = await page.evaluate(async () => {
      const dbA = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("StudyManagement_neon_userA", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const count = await new Promise<number>((resolve, reject) => {
        const tx = dbA.transaction("syncQueue", "readonly");
        const req = tx.objectStore("syncQueue").count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      dbA.close();
      indexedDB.deleteDatabase("StudyManagement_neon_userA");
      indexedDB.deleteDatabase("StudyManagement_neon_userB");
      return count;
    });

    expect(countAfterReload).toBe(1);
  });
});
