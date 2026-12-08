import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { getSemesterOwned, listAuditLogs } from "@/lib/db/repositories";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const db = getDb();
    await getSemesterOwned(db, auth.userId, id);
    const logs = await listAuditLogs(db, auth.userId, id);
    return NextResponse.json({ logs });
  } catch (err) {
    return handleApiError(err);
  }
}
