import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildSeoReport, parsePageEvidence } from "../src/lib/seo/checks.ts";
import { crawlWebsite } from "../src/lib/seo/crawler.ts";
import { extractSitemapUrls, parseRobotsTxt } from "../src/lib/seo/robots.ts";
import { fetchPublicResource, isPublicIpAddress, resolvePublicUrl } from "../src/lib/seo/safe-fetch.ts";
import { decideAuditCompletion, getRateLimitWindow, getUtcAuditPeriod } from "../src/lib/audit-usage.ts";
import { estimateGeminiCost, generateAIAnalysis } from "../src/lib/seo/ai.ts";
import { runPageSpeedAudit } from "../src/lib/seo/pagespeed.ts";
import { getGoogleBusinessProfileKey, normalizeGoogleBusinessProfileUrl, validateGoogleBusinessProfileUrl } from "../src/lib/gbp/url.ts";
import { buildGbpAvailability } from "../src/lib/gbp/availability.ts";

test("private, loopback, link-local and documentation IPs are rejected", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.2.1", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "2001:db8::1"]) {
    assert.equal(isPublicIpAddress(ip), false, ip);
  }
  for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"]) assert.equal(isPublicIpAddress(ip), true, ip);
});

test("public URL validation blocks unsafe protocol, credentials, ports and mixed DNS answers", async () => {
  await assert.rejects(resolvePublicUrl("file:///etc/passwd"));
  await assert.rejects(resolvePublicUrl("https://user:pass@example.com/"));
  await assert.rejects(resolvePublicUrl("https://example.com:8080/"));
  await assert.rejects(resolvePublicUrl("https://example.com/", async () => [
    { address: "93.184.216.34", family: 4 }, { address: "127.0.0.1", family: 4 },
  ]));
  const result = await resolvePublicUrl("https://example.com/path#section", async () => [{ address: "93.184.216.34", family: 4 }]);
  assert.equal(result.url.hash, "");
});

test("same-domain redirect policy blocks before requesting a second host", async () => {
  let calls = 0;
  await assert.rejects(fetchPublicResource("https://example.com/", {
    lookupHost: async () => [{ address: "93.184.216.34", family: 4 }],
    allowHostname: host => host === "example.com",
    requestOnce: async () => { calls += 1; return { statusCode: 302, headers: { location: "https://other.example/path" }, body: Buffer.alloc(0) }; },
  }), /Cross-domain redirect/);
  assert.equal(calls, 1);
});

test("robots rules honor disallow, more-specific allow and crawl delay", () => {
  const robots = parseRobotsTxt("User-agent: *\nDisallow: /private\nAllow: /private/public\nCrawl-delay: 2\nSitemap: https://example.com/sitemap.xml");
  assert.equal(robots.allowed(new URL("https://example.com/private")), false);
  assert.equal(robots.allowed(new URL("https://example.com/private/public")), true);
  assert.equal(robots.allowed(new URL("https://example.com/about")), true);
  assert.equal(robots.crawlDelaySeconds, 2);
  assert.deepEqual(robots.sitemapUrls, ["https://example.com/sitemap.xml"]);
});

test("sitemap URLs are parsed, deduplicated and XML entities decoded", () => {
  const result = extractSitemapUrls("<urlset><url><loc>https://example.com/a?x=1&amp;y=2</loc></url><url><loc>https://example.com/a?x=1&amp;y=2</loc></url></urlset>", "https://example.com/sitemap.xml");
  assert.deepEqual(result.urls, ["https://example.com/a?x=1&y=2"]);
  assert.deepEqual(result.sitemapLocations, []);
});

test("HTML parser extracts real page evidence", () => {
  const page = parsePageEvidence("https://example.com/a", `<!doctype html><html><head><title>Service page</title><meta name="description" content="A clear summary"><link rel="canonical" href="/a"><meta property="og:title" content="Service"><meta property="og:description" content="Summary"><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@type":"LocalBusiness"}</script></head><body><h1>Main</h1><h2>Details</h2><img src="/one.jpg" alt="Front desk"><a href="/contact">Contact</a></body></html>`);
  assert.equal(page.title, "Service page");
  assert.deepEqual(page.h1, ["Main"]);
  assert.equal(page.images[0].hasAlt, true);
  assert.equal(page.canonical, "/a");
  assert.equal(page.structuredData.valid, true);
  assert.equal(page.structuredData.types.includes("LocalBusiness"), true);
  assert.equal(page.hasViewport, true);
});

test("crawler respects robots, avoids duplicate URLs and caps same-domain pages", async () => {
  const requested = [];
  const request = async url => {
    const parsed = new URL(url);
    requested.push(parsed.pathname);
    if (parsed.pathname === "/robots.txt") return { url, statusCode: 200, headers: { "content-type": "text/plain" }, body: Buffer.from("User-agent: *\nDisallow: /"), redirects: [] };
    return { url, statusCode: 404, headers: {}, body: Buffer.alloc(0), redirects: [] };
  };
  const blocked = await crawlWebsite("https://example.com/", { request, sleep: async () => undefined });
  assert.equal(blocked.status, "partial");
  assert.equal(blocked.pages.length, 0);
  assert.deepEqual(requested, ["/robots.txt"]);

  const pagesRequested = [];
  const crawlRequest = async url => {
    const parsed = new URL(url);
    pagesRequested.push(parsed.pathname);
    if (parsed.pathname === "/robots.txt") return { url, statusCode: 200, headers: { "content-type": "text/plain" }, body: Buffer.from("User-agent: *\nAllow: /\nCrawl-delay: 0"), redirects: [] };
    if (parsed.pathname === "/sitemap.xml") return { url, statusCode: 404, headers: {}, body: Buffer.alloc(0), redirects: [] };
    const path = parsed.pathname;
    const html = path === "/" ? '<title>Home</title><meta name="description" content="Home"><h1>Home</h1><meta name="viewport" content="width=device-width"><a href="/one">One</a><a href="/one#fragment">Same</a><a href="https://outside.invalid/">Outside</a>' : '<title>Page</title><meta name="description" content="Page"><h1>Page</h1><meta name="viewport" content="width=device-width">';
    return { url, statusCode: 200, headers: { "content-type": "text/html" }, body: Buffer.from(html), redirects: [] };
  };
  const scanned = await crawlWebsite("https://example.com/", { request: crawlRequest, sleep: async () => undefined });
  assert.equal(scanned.status, "completed");
  assert.deepEqual(pagesRequested.filter(path => path === "/one"), ["/one"]);
  assert.equal(scanned.pages.length, 2);
  assert.equal(pagesRequested.includes("/"), true);
  assert.equal(pagesRequested.some(path => path.includes("outside")), false);
});

test("SEO report identifies broken internal pages and does not pass untested checks", () => {
  const page = parsePageEvidence("https://example.com/", '<title>Home</title><meta name="description" content="Home"><h1>Home</h1><meta name="viewport" content="width=device-width"><a href="/missing">Missing</a>');
  const report = buildSeoReport({
    requestedUrl: "https://example.com/", finalUrl: "https://example.com/", startedAt: new Date().toISOString(), completedAt: new Date().toISOString(), maxPages: 20,
    pages: [
      { requestedUrl: "https://example.com/", finalUrl: "https://example.com/", statusCode: 200, headers: {}, redirects: [], page },
      { requestedUrl: "https://example.com/missing", finalUrl: "https://example.com/missing", statusCode: 404, headers: {}, redirects: [], page: null, error: "HTTP 404" },
    ],
    scanLimitReached: false, robots: { statusCode: 404, allowedStartPage: true, crawlDelaySeconds: 1 },
    sitemap: { statusCode: 404, urlsFound: 0, sourceUrl: null }, crawlErrors: [], status: "completed",
  });
  assert.equal(report.findings.some(item => item.checkId === "broken-internal-links"), true);
  assert.equal(report.checks.find(item => item.id === "duplicate-titles").status, "not_tested");
  assert.equal(report.passedChecks.some(item => item.id === "duplicate-titles"), false);
  assert.equal(report.scoreExplanation.includes("1/"), true);
});

test("rate limiter and monthly usage decisions are deterministic and idempotent", () => {
  const start = Date.UTC(2026, 11, 10);
  assert.deepEqual(getRateLimitWindow({ storedStart: start, storedCount: 2, now: start + 1000, limit: 2, windowMs: 60_000 }), {
    allowed: false, windowStartMs: start, count: 2, retryAfterSeconds: 59,
  });
  assert.equal(getRateLimitWindow({ storedStart: start, storedCount: 2, now: start + 60_000, limit: 2, windowMs: 60_000 }).count, 1);
  assert.equal(decideAuditCompletion("completed", 3), "duplicate");
  assert.equal(decideAuditCompletion("running", 4), "limit");
  assert.equal(decideAuditCompletion("failed", 3), "complete");
  assert.deepEqual(getUtcAuditPeriod(new Date("2026-12-31T23:59:59.000Z")), { periodId: "2026-12", resetAt: "2027-01-01T00:00:00.000Z" });
});

test("PageSpeed quota failure is shown as unavailable, not as a fake score", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: { code: 429, message: "quota" } }, { status: 429 });
  try {
    const result = await runPageSpeedAudit("https://example.com/");
    assert.equal(result.mobile.status, "unavailable");
    assert.equal(result.mobile.scores.performance, null);
    assert.equal(result.desktop.status, "unavailable");
  } finally { globalThis.fetch = original; }
});

test("Gemini remains unavailable without a server key when Free Tier is enabled", async () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldFreeTier = process.env.GEMINI_FREE_TIER_ENABLED;
  delete process.env.GEMINI_API_KEY;
  process.env.GEMINI_FREE_TIER_ENABLED = "true";
  try {
    const result = await generateAIAnalysis([], true);
    assert.equal(result.status, "unavailable");
    assert.match(result.message, /Free Tier is not configured/);
  } finally {
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
    if (oldFreeTier === undefined) delete process.env.GEMINI_FREE_TIER_ENABLED; else process.env.GEMINI_FREE_TIER_ENABLED = oldFreeTier;
  }
});

test("Gemini only sends after Free Tier is enabled and customer consent is true; paid confirmation is not required", async () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldConfirmation = process.env.GEMINI_PAID_SERVICE_CONFIRMED;
  const oldFreeTier = process.env.GEMINI_FREE_TIER_ENABLED;
  const oldFetch = globalThis.fetch;
  let calls = 0;
  let requestBody = "";
  process.env.GEMINI_API_KEY = "test-key-not-a-real-credential";
  delete process.env.GEMINI_PAID_SERVICE_CONFIRMED;
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    requestBody = String(init?.body ?? "");
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify([{ findingId: "finding", priority: "high", title: "Add a page title", explanation: "A descriptive title helps users understand the page.", steps: ["Add one concise title."] }]) }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 15, totalTokenCount: 25 },
    });
  };
  const finding = { id: "finding", checkId: "title", priority: "high", title: "Missing title", whyItMatters: "Generic", recommendation: "Add one", evidence: ["Sensitive text"], affectedUrls: ["https://private.example/path"] };
  try {
    process.env.GEMINI_FREE_TIER_ENABLED = "false";
    assert.equal((await generateAIAnalysis([finding], true)).status, "unavailable");
    assert.equal((await generateAIAnalysis([finding], false)).status, "unavailable");
    assert.equal(calls, 0);
    process.env.GEMINI_FREE_TIER_ENABLED = "true";
    const result = await generateAIAnalysis([finding], true);
    assert.equal(result.status, "available");
    assert.equal(result.usage?.estimatedCostUsd, 0);
    assert.equal(calls, 1);
    assert.equal(requestBody.includes("Sensitive text"), false);
    assert.equal(requestBody.includes("private.example"), false);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
    if (oldConfirmation === undefined) delete process.env.GEMINI_PAID_SERVICE_CONFIRMED; else process.env.GEMINI_PAID_SERVICE_CONFIRMED = oldConfirmation;
    if (oldFreeTier === undefined) delete process.env.GEMINI_FREE_TIER_ENABLED; else process.env.GEMINI_FREE_TIER_ENABLED = oldFreeTier;
  }
});

test("Gemini Free Tier report cost stays zero and never infers paid model prices", () => {
  const before = process.env.GEMINI_PAID_SERVICE_CONFIRMED;
  const freeTierBefore = process.env.GEMINI_FREE_TIER_ENABLED;
  process.env.GEMINI_PAID_SERVICE_CONFIRMED = "false";
  process.env.GEMINI_FREE_TIER_ENABLED = "true";
  try { assert.equal(estimateGeminiCost(1_000_000, 1_000_000, "gemini-3.5-flash-lite"), 0); }
  finally {
    if (before === undefined) delete process.env.GEMINI_PAID_SERVICE_CONFIRMED; else process.env.GEMINI_PAID_SERVICE_CONFIRMED = before;
    if (freeTierBefore === undefined) delete process.env.GEMINI_FREE_TIER_ENABLED; else process.env.GEMINI_FREE_TIER_ENABLED = freeTierBefore;
  }
});

test("GBP URL validation accepts Maps share URLs and rejects unrelated Google pages", () => {
  assert.equal(validateGoogleBusinessProfileUrl("https://maps.app.goo.gl/abc").ok, true);
  assert.equal(validateGoogleBusinessProfileUrl("https://www.google.com/maps/place/Example").ok, true);
  assert.equal(validateGoogleBusinessProfileUrl("https://www.google.com/search?q=business").ok, false);
  assert.equal(validateGoogleBusinessProfileUrl("https://google.com/").ok, false);
  assert.equal(validateGoogleBusinessProfileUrl("https://fake.maps.app.goo.gl/abc").ok, false);
  assert.equal(validateGoogleBusinessProfileUrl("https://www.goo.gl/abc").ok, false);
  assert.equal(validateGoogleBusinessProfileUrl("http://maps.app.goo.gl/abc").ok, false);
  assert.equal(buildGbpAvailability().fields.every(field => field.status === "unavailable"), true);
});

test("repeat GBP URL variants normalize to one stable customer business key", () => {
  const first = "https://www.google.com/maps/place/Example/?hl=en&utm_source=share&cid=123#details";
  const second = "https://www.google.com/maps/place/Example?cid=123&hl=fr";
  assert.equal(normalizeGoogleBusinessProfileUrl(first), normalizeGoogleBusinessProfileUrl(second));
  assert.equal(getGoogleBusinessProfileKey(first), getGoogleBusinessProfileKey(second));
  assert.equal(getGoogleBusinessProfileKey(first).length, 40);
});

test("dashboard uses one GBP URL input and consolidated report tabs; unavailable sources stay explicit", async () => {
  const dashboard = await readFile(new URL("../src/app/dashboard/dashboard-client.tsx", import.meta.url), "utf8");
  const launcher = await readFile(new URL("../src/app/dashboard/automatic-audit-launcher.tsx", import.meta.url), "utf8");
  const report = await readFile(new URL("../src/app/dashboard/audits/[auditId]/gbp-report-client.tsx", import.meta.url), "utf8");
  const admin = await readFile(new URL("../src/lib/firebase/admin.ts", import.meta.url), "utf8");
  assert.match(launcher, /Paste your Google Business Profile link here/);
  assert.match(launcher, /Analyze My Business/);
  assert.doesNotMatch(dashboard + launcher, /Target keyword|Target service area|Business city|name="websiteUrl"/i);
  for (const tab of ["Overview", "GBP Audit", "Website SEO Audit", "Local Rankings", "Competitors", "AI Recommendations"]) assert.ok(report.includes(`"${tab}"`));
  assert.match(report, /authorized ranking data source connected nahi hai/);
  assert.match(report, /GBP authorization or a permitted data source is not connected/);
  assert.match(admin, /normalizeGoogleBusinessProfileUrl\(savedUrl\) === profileUrl/);
  assert.match(admin, /getGoogleBusinessProfileKey\(profileUrl\)/);
});

test("customer business and audit APIs use verified session uid and Firestore rules isolate owners", async () => {
  const businessRoute = await readFile(new URL("../src/app/api/dashboard/businesses/route.ts", import.meta.url), "utf8");
  const seoRoute = await readFile(new URL("../src/app/api/dashboard/businesses/[businessId]/seo-audit/route.ts", import.meta.url), "utf8");
  const gbpRoute = await readFile(new URL("../src/app/api/dashboard/businesses/[businessId]/audit/route.ts", import.meta.url), "utf8");
  const manualChecklist = await readFile(new URL("../src/lib/local-audit.ts", import.meta.url), "utf8").catch(() => null);
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(businessRoute, /verifySessionCookie\(session\)/);
  assert.match(businessRoute, /createCustomerBusiness\(user\.uid/);
  assert.match(businessRoute, /reused: business\.reused/);
  assert.doesNotMatch(businessRoute, /body\??\.uid|body\??\.userId/);
  assert.match(seoRoute, /verifySessionCookie\(session\)/);
  assert.match(seoRoute, /beginCustomerSeoAudit\(uid,/);
  assert.match(gbpRoute, /verifySessionCookie\(session\)/);
  assert.match(gbpRoute, /beginCustomerGbpAudit\(uid,/);
  assert.match(gbpRoute, /freeTierAiConsent/);
  assert.doesNotMatch(gbpRoute, /buildLocalProfileAudit|localProfileCriteria/);
  assert.equal(manualChecklist, null);
  assert.doesNotMatch(seoRoute, /parsed\.value\.uid|parsed\.value\.userId/);
  assert.match(rules, /request\.auth\.uid\s*==\s*userId/);
  assert.match(rules, /allow read, write:\s*if false/);
});
