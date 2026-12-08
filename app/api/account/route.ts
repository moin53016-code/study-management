import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function DELETE() {
  return NextResponse.json(
    {
      ok: false,
      code: "ACCOUNT_DELETION_TEMPORARILY_DISABLED",
      error:
        "Account deletion is temporarily unavailable. Your account and application data have not been deleted.",
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store",
      },
    }
  );
}