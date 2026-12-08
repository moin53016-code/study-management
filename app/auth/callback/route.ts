import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/auth/supabase-server";
import { getDb } from "@/lib/db/client";
import { ensureProfile } from "@/lib/db/repositories";

export async function GET(req: NextRequest) {
  const { searchParams, origin } = req.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/today";

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=missing_oauth_code`);
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      return NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent(error?.message ?? "OAuth sign-in failed")}`
      );
    }

    if (process.env.DATABASE_URL) {
      const displayName = String(
        data.user.user_metadata?.full_name ??
          data.user.user_metadata?.name ??
          ""
      );
      const profile = await ensureProfile(getDb(), {
        authUserId: data.user.id,
        email: data.user.email ?? "",
        displayName,
        initialOnboardingStep: "profile", // Google OAuth skips email OTP & password setup
      });

      if (profile.onboardingStep !== "completed") {
        return NextResponse.redirect(`${origin}/onboarding`);
      }
    }

    return NextResponse.redirect(`${origin}${next}`);
  } catch {
    return NextResponse.redirect(`${origin}/login?error=oauth_callback_error`);
  }
}
