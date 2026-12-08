import { redirect } from "next/navigation";

export default function HomePage() {
  const applicationEnabled =
    process.env.NEXT_PUBLIC_NEON_APP_ENABLED ===
    "true";

  if (!applicationEnabled) {
    redirect("/login");
  }

  redirect("/today");
}