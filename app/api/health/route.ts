import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function isNeonAuthConfigured(): boolean {
  const baseUrl =
    process.env.NEON_AUTH_BASE_URL?.trim();

  const cookieSecret =
    process.env.NEON_AUTH_COOKIE_SECRET?.trim();

  if (
    !baseUrl ||
    !cookieSecret ||
    cookieSecret.length < 32
  ) {
    return false;
  }

  try {
    const url = new URL(baseUrl);

    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export async function GET() {
  const neonAuthConfigured =
    isNeonAuthConfigured();

  const databaseConfigured = Boolean(
    process.env.DATABASE_URL?.trim()
  );

  const configured =
    neonAuthConfigured &&
    databaseConfigured;

  return NextResponse.json(
    {
      ok: configured,

      service: "study-management",

      timestamp: new Date().toISOString(),

      authentication: {
        activeProvider: "neon",

        dashboardCutoverEnabled:
          process.env.NEXT_PUBLIC_NEON_APP_ENABLED ===
          "true",

        emailPasswordEnabled: true,

        accountDeletionEnabled: false,
      },

      integrations: {
        neonAuthConfigured,

        databaseConfigured,

        vapidConfigured: Boolean(
          process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY &&
          process.env.VAPID_PRIVATE_KEY
        ),

        schedulerConfigured: Boolean(
          process.env.SCHEDULER_SECRET
        ),

        officialTimetableConfigured: Boolean(
          process.env.OFFICIAL_TIMETABLE_DATABASE_URL?.trim()
        ),

        holidayProvider:
          process.env.HOLIDAY_PROVIDER ??
          "none",
      },

      verification: {
        configurationChecked: true,

        liveConnectivityChecked: false,
      },
    },
    {
      status: configured ? 200 : 503,

      headers: {
        "Cache-Control": "private, no-store",
      },
    }
  );
}