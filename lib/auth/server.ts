import { createNeonAuth } from "@neon/auth/next/server";

function getAuthConfiguration() {
  const baseUrl = process.env.NEON_AUTH_BASE_URL?.trim();

  const cookieSecret =
    process.env.NEON_AUTH_COOKIE_SECRET?.trim();

  if (!baseUrl) {
    throw new Error(
      "NEON_AUTH_BASE_URL is not configured."
    );
  }

  if (!cookieSecret || cookieSecret.length < 32) {
    throw new Error(
      "NEON_AUTH_COOKIE_SECRET must contain at least 32 characters."
    );
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new Error(
      "NEON_AUTH_BASE_URL is not a valid URL."
    );
  }

  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error(
      "NEON_AUTH_BASE_URL must be a valid HTTPS authentication endpoint."
    );
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    cookieSecret,
  };
}

const configuration = getAuthConfiguration();

export const auth = createNeonAuth({
  baseUrl: configuration.baseUrl,

  cookies: {
    secret: configuration.cookieSecret,
  },
});

/**
 * Requests a fresh session from Neon Auth instead of
 * relying on a potentially stale session cache.
 */
export async function readFreshNeonSession() {
  const options = {
    query: {
      disableCookieCache: "true",
    },
  } as unknown as Parameters<typeof auth.getSession>[0];

  return auth.getSession(options);
}