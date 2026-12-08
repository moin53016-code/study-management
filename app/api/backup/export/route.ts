import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { exportUserBackup } from "@/lib/backup/service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const db = getDb();
    const backup = await exportUserBackup(db, auth.userId);
    return NextResponse.json(backup, {
      headers: {
        "Cache-Control": "no-store, private",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
