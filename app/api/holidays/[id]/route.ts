import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { removeHoliday } from "@/lib/db/repositories";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const db = getDb();
    const res = await removeHoliday(db, auth.userId, id);
    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
