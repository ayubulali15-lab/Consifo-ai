import { NextResponse } from "next/server";
import { createVerifiedSession } from "@/lib/firebase/admin";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { idToken?: unknown } | null;
  if (typeof body?.idToken !== "string" || body.idToken.length > 10_000) {
    return NextResponse.json({ error: "Invalid sign-in request." }, { status: 400 });
  }

  try {
    const session = await createVerifiedSession(body.idToken);
    const response = NextResponse.json({ ok: true, uid: session.uid });
    response.cookies.set("__session", session.sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(session.expiresIn / 1000),
    });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create a secure session.";
    const unavailable = message.includes("not configured") || message.includes("default credentials");
    return NextResponse.json(
      { error: unavailable ? "Secure Firebase server authentication is not configured yet." : message },
      { status: unavailable ? 503 : 401 },
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set("__session", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
