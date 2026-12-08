import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";

const handlers = auth.handler();

function isBlockedDeletionPath(url: string): boolean {
  try {
    const pathname = decodeURIComponent(
      new URL(url).pathname
    ).toLowerCase();

    const segments = pathname.split("/");

    return segments.some(
      (segment) =>
        segment === "delete-user" ||
        segment === "delete-user-callback" ||
        segment === "remove-user"
    );
  } catch {
    return true;
  }
}

function deletionUnavailable() {
  return NextResponse.json(
    {
      code: "ACCOUNT_DELETION_TEMPORARILY_DISABLED",
      message:
        "Account deletion is temporarily unavailable.",
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store",
      },
    }
  );
}

export async function GET(
  ...args: Parameters<typeof handlers.GET>
) {
  if (isBlockedDeletionPath(args[0].url)) {
    return deletionUnavailable();
  }

  return handlers.GET(...args);
}

export async function POST(
  ...args: Parameters<typeof handlers.POST>
) {
  if (isBlockedDeletionPath(args[0].url)) {
    return deletionUnavailable();
  }

  return handlers.POST(...args);
}