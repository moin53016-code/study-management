import { NextRequest, NextResponse } from "next/server";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/client";
import { processSyncBatch } from "@/lib/sync/processor";
import { syncBatchSchema } from "@/lib/validation/schemas";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    const parsed = syncBatchSchema.parse(await req.json());
    const db = getDb();
    const result = await processSyncBatch(db, auth.userId, parsed.mutations);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
