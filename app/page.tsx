import { redirect } from "next/navigation";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/auth/supabase-server";
import { getDb } from "@/lib/db/client";
import { getProfile } from "@/lib/db/repositories";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!isSupabaseServerConfigured()) {
    redirect("/login");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      redirect("/login");
    }

    if (process.env.DATABASE_URL) {
      const profile = await getProfile(getDb(), data.user.id);
      if (!profile || profile.onboardingStep !== "completed") {
        redirect("/onboarding");
      }
    }
    redirect("/today");
  } catch {
    redirect("/login");
  }
}
