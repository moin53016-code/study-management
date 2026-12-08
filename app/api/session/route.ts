import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  handleApiError,
  requireAuthenticatedUser,
} from "@/lib/auth/require-user";

import {
  privateHeaders,
} from "@/lib/auth/account-binding";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const identity =
      await requireAuthenticatedUser(req);

    return NextResponse.json(
      {
        id: identity.userId,
        email: identity.email,
        name: identity.user.name,
      },
      {
        headers: privateHeaders(identity.userId),
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}