import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  handleApiError,
  requireAuthenticatedUser,
  requireExpectedAccount,
} from "@/lib/auth/require-user";

import {
  privateHeaders,
} from "@/lib/auth/account-binding";

import { getDb } from "@/lib/db/client";

import {
  processSyncBatch,
} from "@/lib/sync/processor";

import {
  syncBatchSchema,
} from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const auth =
      await requireAuthenticatedUser(req);

    requireExpectedAccount(
      req,
      auth.userId
    );

    const body = await req.json();

    const parsed =
      syncBatchSchema.parse(body);

    const db = getDb();

    const result = await processSyncBatch(
      db,
      auth.userId,
      parsed.mutations
    );

    return NextResponse.json(
      result,
      {
        headers: privateHeaders(auth.userId),
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}