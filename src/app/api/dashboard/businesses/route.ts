import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createCustomerBusiness, verifySessionCookie } from "@/lib/firebase/admin";

function isGoogleBusinessUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (
      host === "google.com" || host.endsWith(".google.com") ||
      host === "g.page" || host === "maps.app.goo.gl" || host === "share.google"
    );
  } catch {
    return false;
  }
}

function optionalWebsiteUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) return NextResponse.json({ error: "Login required." }, { status: 401 });

  let user;
  try {
    user = await verifySessionCookie(session);
  } catch {
    return NextResponse.json({ error: "Session expired. Please login again." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const businessName = typeof body?.businessName === "string" ? body.businessName.trim() : "";
  const profileUrl = typeof body?.profileUrl === "string" ? body.profileUrl.trim() : "";
  const location = typeof body?.location === "string" ? body.location.trim() : "";
  const websiteUrl = optionalWebsiteUrl(body?.websiteUrl);
  const targetKeywords = typeof body?.targetKeywords === "string"
    ? [...new Set(body.targetKeywords.split(",").map(keyword => keyword.trim()).filter(Boolean))]
    : [];
  const serviceArea = typeof body?.serviceArea === "string" ? body.serviceArea.trim() : "";

  if (businessName.length < 2 || businessName.length > 120) {
    return NextResponse.json({ error: "Business name 2 se 120 characters ke beech hona chahiye." }, { status: 400 });
  }
  if (!isGoogleBusinessUrl(profileUrl)) {
    return NextResponse.json({ error: "Valid HTTPS Google Business Profile/Google Maps link enter karein." }, { status: 400 });
  }
  if (location.length < 2 || location.length > 160) {
    return NextResponse.json({ error: "Business location enter karein (2–160 characters)." }, { status: 400 });
  }
  if (websiteUrl === undefined) {
    return NextResponse.json({ error: "Website URL valid http ya https link hona chahiye." }, { status: 400 });
  }
  if (targetKeywords.length > 20 || targetKeywords.some(keyword => keyword.length > 100)) {
    return NextResponse.json({ error: "Maximum 20 keywords, har ek 100 characters tak." }, { status: 400 });
  }
  if (serviceArea.length > 240) {
    return NextResponse.json({ error: "Target service area 240 characters tak rakhein." }, { status: 400 });
  }

  try {
    const id = await createCustomerBusiness(user.uid, {
      businessName,
      profileUrl,
      location,
      websiteUrl,
      targetKeywords,
      serviceArea,
    });
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Profile save nahi hua. Firebase database connection check karein." }, { status: 503 });
  }
}
