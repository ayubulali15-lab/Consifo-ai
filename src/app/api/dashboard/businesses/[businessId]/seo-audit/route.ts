import { cookies } from "next/headers";
import { AuditLimitError, beginCustomerSeoAudit, consumeCustomerRateLimit, failCustomerSeoAudit, finishCustomerSeoAudit, getCustomerAuditReport, updateCustomerSeoAuditProgress, verifySessionCookie } from "@/lib/firebase/admin";
import { isUuid, rateLimitResponse, readJsonObject } from "@/lib/api/security";
import { buildSeoReport } from "@/lib/seo/checks";
import { crawlWebsite } from "@/lib/seo/crawler";
import { generateAIAnalysis } from "@/lib/seo/ai";
import { runPageSpeedAudit } from "@/lib/seo/pagespeed";

export const maxDuration = 300;

async function authenticatedUid() {
  const session = (await cookies()).get("__session")?.value;
  if (!session) return null;
  try { return (await verifySessionCookie(session)).uid; } catch { return null; }
}

export async function GET(_request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const uid = await authenticatedUid();
  if (!uid) return Response.json({ error: "Login required." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { businessId } = await params;
  const reportId = new URL(_request.url).searchParams.get("auditId");
  if (!isUuid(reportId)) return Response.json({ error: "Audit ID invalid hai." }, { status: 400 });
  const report = await getCustomerAuditReport(uid, reportId);
  if (!report || report.businessId !== businessId) return Response.json({ error: "Audit report nahi mili." }, { status: 404 });
  return Response.json(report, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const uid = await authenticatedUid();
  if (!uid) return Response.json({ error: "Login required." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { businessId } = await params;
  const parsed = await readJsonObject(request, 2_048);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: parsed.status });
  const auditId = parsed.value.auditId;
  if (!isUuid(auditId)) return Response.json({ error: "Audit request ID invalid hai." }, { status: 400 });
  if (parsed.value.freeTierAiConsent !== true) return Response.json({ error: "Gemini Free Tier data notice ko accept karke audit start karein." }, { status: 400 });

  const rate = await consumeCustomerRateLimit(uid, "audit-run", 2, 5 * 60_000);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfterSeconds);

  let start;
  try { start = await beginCustomerSeoAudit(uid, businessId, auditId); }
  catch { return Response.json({ error: "Audit start nahi ho paya. Thodi der baad try karein." }, { status: 503 }); }
  if (start.state === "not-found") return Response.json({ error: "Business aapke account mein nahi mila." }, { status: 404 });
  if (start.state === "website-required") return Response.json({ error: "Pehle business ke liye website URL save karein." }, { status: 400 });
  if (start.state === "limit") return Response.json({ error: "Is calendar month ke 4 completed audits use ho chuke hain.", usage: { used: start.used, limit: 4, remaining: 0, resetAt: start.resetAt } }, { status: 429 });
  if (start.state === "running") return Response.json({ auditId, status: "running", message: "Audit pehle se chal raha hai; report status check karein." }, { status: 202, headers: { "Cache-Control": "no-store" } });
  if (start.state === "completed") return Response.json({ auditId, status: "completed", report: start.report }, { headers: { "Cache-Control": "no-store" } });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (payload: Record<string, unknown>) => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`)); }
        catch { closed = true; }
      };
      void (async () => {
        const beganAt = new Date().toISOString();
        try {
          send({ type: "progress", stage: "crawling", message: "Robots rules aur public pages check ho rahe hain.", attempted: 0, limit: 20 });
          const crawl = await crawlWebsite(start.websiteUrl, {
            onProgress: async progress => {
              await updateCustomerSeoAuditProgress(uid, auditId, progress);
              send({ type: "progress", stage: "crawling", message: `${progress.attempted}/${progress.limit} pages check hue.`, ...progress });
            },
          });
          const completedAt = new Date().toISOString();
          const seo = buildSeoReport({
            requestedUrl: crawl.requestedUrl, finalUrl: crawl.finalUrl,
            startedAt: crawl.startedAt || beganAt, completedAt,
            pages: crawl.pages, maxPages: 20, scanLimitReached: crawl.scanLimitReached,
            robots: crawl.robots, sitemap: crawl.sitemap, crawlErrors: crawl.crawlErrors, status: crawl.status,
          });
          send({ type: "progress", stage: "providers", message: "PageSpeed aur available recommendations check ho rahe hain." });
          const shouldRunProviders = crawl.pages.some(page => page.page) && Boolean(crawl.finalUrl);
          const [pageSpeed, ai] = shouldRunProviders
            ? await Promise.all([runPageSpeedAudit(crawl.finalUrl!), generateAIAnalysis(seo.findings, parsed.value.freeTierAiConsent === true)])
            : [null, null];
          const finished = await finishCustomerSeoAudit(uid, auditId, {
            status: crawl.status,
            seo,
            pageSpeed,
            ai,
            ...(crawl.status === "failed" ? { error: seo.crawlErrors[0] ?? "Website could not be scanned." } : {}),
          });
          if (finished.state === "limit") {
            send({ type: "error", code: "audit_limit", message: "Audit complete hua, lekin isi dauran monthly limit bhar gayi. Is result ko monthly completed-audit count mein add nahi kiya gaya.", usage: { used: finished.used, limit: 4, remaining: 0, resetAt: finished.resetAt } });
          } else if (finished.state === "completed" || finished.state === "duplicate") {
            send({ type: "complete", auditId, report: finished.state === "duplicate" ? finished.report : {
              businessId, businessName: start.businessName, websiteUrl: start.websiteUrl,
              auditType: "website-seo", status: "completed", seo, pageSpeed, ai,
              score: seo.score, usage: { used: finished.used, limit: 4, remaining: 4 - finished.used, resetAt: finished.resetAt },
            } });
          } else {
            send({ type: "incomplete", auditId, status: finished.state, message: "Scan adhoora raha. Is audit ko monthly limit mein count nahi kiya." });
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Website audit temporarily unavailable.";
          await failCustomerSeoAudit(uid, auditId, message).catch(() => undefined);
          send({ type: "error", code: error instanceof AuditLimitError ? "audit_limit" : "audit_failed", message: error instanceof AuditLimitError ? "Monthly audit limit reached." : "Audit fail hua. Aapka monthly audit count nahi badla." });
        } finally {
          if (!closed) {
            try { controller.close(); } catch { closed = true; }
          }
        }
      })();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Content-Type-Options": "nosniff" },
  });
}
