import { cookies } from "next/headers";
import { beginCustomerGbpAudit, consumeCustomerRateLimit, failCustomerSeoAudit, finishCustomerGbpAudit, getCustomerAuditReport, updateCustomerGbpAuditProgress, verifySessionCookie } from "@/lib/firebase/admin";
import { isUuid, rateLimitResponse, readJsonObject } from "@/lib/api/security";
import { normalizeGoogleBusinessProfileUrl, validateGoogleBusinessProfileUrl } from "@/lib/gbp/url";
import { buildGbpAvailability } from "@/lib/gbp/availability";
import { buildSeoReport } from "@/lib/seo/checks";
import { crawlWebsite } from "@/lib/seo/crawler";
import { generateAIAnalysis } from "@/lib/seo/ai";

export const maxDuration = 300;

async function authenticatedUid() {
  const session = (await cookies()).get("__session")?.value;
  if (!session) return null;
  try { return (await verifySessionCookie(session)).uid; } catch { return null; }
}

export async function GET(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const uid = await authenticatedUid();
  if (!uid) return Response.json({ error: "Login required." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { businessId } = await params;
  const auditId = new URL(request.url).searchParams.get("auditId");
  if (!isUuid(auditId)) return Response.json({ error: "Audit ID invalid hai." }, { status: 400 });
  const report = await getCustomerAuditReport(uid, auditId);
  if (!report || report.businessId !== businessId || report.auditType !== "google-business-profile") {
    return Response.json({ error: "Audit report nahi mili." }, { status: 404 });
  }
  return Response.json(report, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const uid = await authenticatedUid();
  if (!uid) return Response.json({ error: "Login required." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const parsed = await readJsonObject(request, 4_096);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: parsed.status });
  const auditId = parsed.value.auditId;
  if (!isUuid(auditId)) return Response.json({ error: "Audit request ID invalid hai." }, { status: 400 });
  if (parsed.value.freeTierAiConsent !== true) {
    return Response.json({ error: "Gemini Free Tier data notice ko accept karke audit start karein. Consent ke bina Gemini analysis nahi chalega." }, { status: 400 });
  }
  const profile = validateGoogleBusinessProfileUrl(parsed.value.profileUrl);
  if (!profile.ok) return Response.json({ error: profile.message }, { status: 400 });
  const profileUrl = normalizeGoogleBusinessProfileUrl(profile.url);
  const { businessId } = await params;
  const rate = await consumeCustomerRateLimit(uid, "audit-run", 2, 5 * 60_000);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

  let start;
  try { start = await beginCustomerGbpAudit(uid, businessId, auditId, profileUrl); }
  catch { return Response.json({ error: "Audit start nahi ho paya. Thodi der baad try karein." }, { status: 503 }); }
  if (start.state === "not-found") return Response.json({ error: "Business aapke account mein nahi mila." }, { status: 404 });
  if (start.state === "limit") return Response.json({ error: "Is calendar month ke 4 completed audits use ho chuke hain.", usage: { used: start.used, limit: 4, remaining: 0, resetAt: start.resetAt } }, { status: 429 });
  if (start.state === "running") return Response.json({ auditId, status: "running", message: "Audit pehle se chal raha hai." }, { status: 202, headers: { "Cache-Control": "no-store" } });
  if (start.state === "completed") return Response.json({ auditId, status: "completed", report: start.report }, { headers: { "Cache-Control": "no-store" } });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (payload: Record<string, unknown>) => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`)); } catch { closed = true; }
      };
      void (async () => {
        const profileData = buildGbpAvailability();
        try {
          send({ type: "progress", stage: "profile", message: "Profile URL format validate hua. Google Maps page fetch ya scrape nahi kiya." });
          send({ type: "progress", stage: "profile", message: "GBP fields check ho rahe hain: official API/OAuth connection available nahi, isliye fields unavailable mark hongi." });
          let seo = null;
          let ai = null;
          let status: "completed" | "partial" | "failed" = "partial";
          let error: string | undefined;

          if (start.websiteUrl) {
            send({ type: "progress", stage: "website", message: "Saved public website par secure same-domain SEO crawl start ho raha hai.", attempted: 0, limit: 20 });
            const crawl = await crawlWebsite(start.websiteUrl, {
              onProgress: async progress => {
                await updateCustomerGbpAuditProgress(uid, auditId, progress);
                send({ type: "progress", stage: "website", message: `${progress.attempted}/${progress.limit} website pages check hue.`, attempted: progress.attempted, limit: 20 });
              },
            });
            seo = buildSeoReport({
              requestedUrl: crawl.requestedUrl, finalUrl: crawl.finalUrl,
              startedAt: crawl.startedAt, completedAt: crawl.completedAt,
              pages: crawl.pages, maxPages: 20, scanLimitReached: crawl.scanLimitReached,
              robots: crawl.robots, sitemap: crawl.sitemap, crawlErrors: crawl.crawlErrors, status: crawl.status,
            });
            if (crawl.status === "completed" && seo.pagesScanned > 0) {
              status = "completed";
              send({ type: "progress", stage: "ai", message: "Website findings se generic, non-sensitive Gemini recommendations ban rahi hain." });
              ai = await generateAIAnalysis(seo.findings, parsed.value.freeTierAiConsent === true);
            } else {
              status = crawl.pages.length ? "partial" : "failed";
              error = seo.crawlErrors[0] ?? "Website crawl complete nahi hua.";
            }
          } else {
            error = "Website URL kisi permitted source se discover nahi hui; koi website request nahi bheji.";
          }

          const finished = await finishCustomerGbpAudit(uid, auditId, { status, profileData, seo, ai, error });
          if (finished.state === "limit") {
            send({ type: "error", code: "audit_limit", message: "Monthly audit limit is full. Is report ko quota mein count nahi kiya gaya." });
          } else {
            send({ type: "complete", auditId, report: {
              businessId, businessName: start.businessName, profileUrl,
              websiteUrl: start.websiteUrl || null, auditType: "google-business-profile",
              status, profileData, seo, ai,
              score: seo?.score ?? null,
              quotaCounted: status === "completed",
              usage: status === "completed" && "used" in finished && typeof finished.used === "number" ? { used: finished.used, limit: 4, remaining: 4 - finished.used, resetAt: finished.resetAt } : null,
            } });
          }
        } catch {
          await failCustomerSeoAudit(uid, auditId, "Automatic audit temporarily unavailable.").catch(() => undefined);
          send({ type: "error", code: "audit_failed", message: "Audit fail hua. Aapka monthly audit count nahi badla." });
        } finally {
          if (!closed) { try { controller.close(); } catch { closed = true; } }
        }
      })();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Content-Type-Options": "nosniff" } });
}
