import { NextResponse } from "next/server";

import {
  isSupabaseServerConfigured,
} from "@/lib/auth/supabase-server";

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
    const parsed = new URL(baseUrl);

    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

export async function GET() {
  return NextResponse.json(
    {
      ok: true,

      service: "study-management",

      timestamp: new Date().toISOString(),

      authentication: {
        activeProvider: "supabase",
        targetProvider: "neon",
        migrationInProgress: true,
      },

      integrations: {
        neonAuthConfigured:
          isNeonAuthConfigured(),

        supabaseConfigured:
          isSupabaseServerConfigured(),

        databaseConfigured:
          Boolean(
            process.env.DATABASE_URL?.trim()
          ),

        vapidConfigured: Boolean(
          process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY &&
          process.env.VAPID_PRIVATE_KEY
        ),

        ocrProvider:
          process.env.TIMETABLE_OCR_PROVIDER ??
          "none",

        holidayProvider:
          process.env.HOLIDAY_PROVIDER ??
          "none",
      },
    },

    {
      headers: {
        "Cache-Control":
          "no-store, private",
      },
    }
  );
}