import { NextResponse } from "next/server";
import { createProfileFromIdToken } from "@/lib/firebase/admin";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { idToken?: unknown } | null;
  if (typeof body?.idToken !== "string" || body.idToken.length > 10_000) {
    return NextResponse.json({ error: "Invalid profile setup request." }, { status: 400 });
  }

  try {
    const uid = await createProfileFromIdToken(body.idToken);
    return NextResponse.json({ ok: true, uid });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create your customer profile.";
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
