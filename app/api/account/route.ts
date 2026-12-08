import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";
import { createSupabaseAdminClient } from "@/lib/auth/supabase-server";
import { getDb } from "@/lib/db/client";
import { deleteAllUserApplicationData } from "@/lib/db/repositories";

const deleteSchema = z.object({
  confirmationText: z.literal("DELETE"),
});

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser(req);
    deleteSchema.parse(await req.json());

    const db = getDb();
    // Step 1: Delete all Neon application data transactionally
    await deleteAllUserApplicationData(db, auth.userId);

    // Step 2: Delete Supabase Auth identity via Admin API
    try {
      const admin = createSupabaseAdminClient();
      const { error } = await admin.auth.admin.deleteUser(auth.userId);
      if (error) {
        return NextResponse.json(
          {
            ok: false,
            partialFailure: true,
            neonDeleted: true,
            authDeleted: false,
            error: `Your Study Management data was deleted, but removing your authentication record failed: ${error.message}. Retry account deletion to finish removing your login.`,
          },
          { status: 502 }
        );
      }
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          partialFailure: true,
          neonDeleted: true,
          authDeleted: false,
          error:
            err instanceof Error
              ? err.message
              : "Failed to remove Supabase Auth user.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      ok: true,
      neonDeleted: true,
      authDeleted: true,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
