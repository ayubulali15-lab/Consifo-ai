import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { consumeCustomerRateLimit, createCustomerBusiness, updateCustomerWebsite, verifySessionCookie } from "@/lib/firebase/admin";
import { readJsonObject, rateLimitResponse } from "@/lib/api/security";
import { validateGoogleBusinessProfileUrl } from "@/lib/gbp/url";
import { resolvePublicUrl } from "@/lib/seo/safe-fetch";

async function optionalWebsiteUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try { return (await resolvePublicUrl(value.trim())).url.toString(); }
  catch { return undefined; }
}

export async function POST(request: Request) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) return NextResponse.json({ error: "Login required." }, { status: 401 });
  let user;
  try { user = await verifySessionCookie(session); }
  catch { return NextResponse.json({ error: "Session expired. Please login again." }, { status: 401 }); }

  const rate = await consumeCustomerRateLimit(user.uid, "business-create", 5, 10 * 60_000);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);
  const parsed = await readJsonObject(request, 8_192);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const profile = validateGoogleBusinessProfileUrl(parsed.value.profileUrl);
  if (!profile.ok) return NextResponse.json({ error: profile.message }, { status: 400 });

  try {
    const business = await createCustomerBusiness(user.uid, { profileUrl: profile.url });
    return NextResponse.json({ ok: true, id: business.id, reused: business.reused }, { status: business.reused ? 200 : 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Profile save nahi hua. Firebase database connection check karein." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) return NextResponse.json({ error: "Login required." }, { status: 401 });
  let user;
  try { user = await verifySessionCookie(session); }
  catch { return NextResponse.json({ error: "Session expired. Please login again." }, { status: 401 }); }
  const rate = await consumeCustomerRateLimit(user.uid, "business-create", 5, 10 * 60_000);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);
  const parsed = await readJsonObject(request, 4_096);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const businessId = parsed.value.businessId;
  if (typeof businessId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(businessId)) {
    return NextResponse.json({ error: "Business ID invalid hai." }, { status: 400 });
  }
  const websiteUrl = await optionalWebsiteUrl(parsed.value.websiteUrl);
  if (!websiteUrl) return NextResponse.json({ error: "Website URL public HTTP/HTTPS site hona chahiye. Local/private address allowed nahi." }, { status: 400 });
  try {
    const updated = await updateCustomerWebsite(user.uid, businessId, websiteUrl);
    return updated ? NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json({ error: "Business aapke account mein nahi mila." }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Website save nahi hua. Dobara try karein." }, { status: 503 });
  }
}
