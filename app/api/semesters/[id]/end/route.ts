import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { endSemester } from "@/lib/db/repositories";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const db = getDb();
    const semester = await endSemester(db, auth.userId, id);
    return NextResponse.json({ semester });
  } catch (err) {
    return handleApiError(err);
  }
}
