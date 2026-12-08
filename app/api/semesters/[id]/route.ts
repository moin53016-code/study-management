import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { getSemesterBundle } from "@/lib/db/repositories";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const { id } = await context.params;
    const db = getDb();
    const bundle = await getSemesterBundle(db, auth.userId, id);
    return NextResponse.json(bundle);
  } catch (err) {
    return handleApiError(err);
  }
}
