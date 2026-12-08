import { NextRequest, NextResponse } from "next/server";

/** Do not redirect offline app shells here. Protected API routes enforce authentication. */
export function proxy(req: NextRequest) {
  const response = NextResponse.next();
  const pathname = req.nextUrl.pathname.replace(/\/+$/, "") || "/";
  if (["/login", "/signup", "/verify-email", "/forgot-password", "/reset-password", "/onboarding"].includes(pathname)
      || pathname.startsWith("/api/") || pathname.startsWith("/auth/")) {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|icons/.*).*)"],
};
