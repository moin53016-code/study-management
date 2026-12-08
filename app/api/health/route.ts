import { NextResponse } from "next/server";
import { isSupabaseServerConfigured } from "@/lib/auth/supabase-server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "study-management",
    timestamp: new Date().toISOString(),
    integrations: {
      supabaseConfigured: isSupabaseServerConfigured(),
      databaseConfigured: Boolean(process.env.DATABASE_URL),
      vapidConfigured: Boolean(
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ),
      ocrProvider: process.env.TIMETABLE_OCR_PROVIDER ?? "none",
      holidayProvider: process.env.HOLIDAY_PROVIDER ?? "none",
    },
  });
}
