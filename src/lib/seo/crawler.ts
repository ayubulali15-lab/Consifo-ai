import { parsePageEvidence } from "./checks";
import { fetchPublicResource, type SafeResponse } from "./safe-fetch";
import { extractSitemapUrls, parseRobotsTxt } from "./robots";
import type { PageScan, WebsiteAuditResult } from "./types";

export const MAX_AUDIT_PAGES = 20;
const MAX_CRAWL_DURATION_MS = 145_000;
const MAX_DISCOVERED_URLS = 300;
const MAX_HTML_BYTES = 1_500_000;
const MAX_SITEMAP_BYTES = 600_000;

export type CrawlProgress = { attempted: number; limit: number; url: string; statusCode: number | null; scanned: boolean };
export type WebsiteCrawl = {
  startedAt: string;
  completedAt: string;
  requestedUrl: string;
  finalUrl: string | null;
  status: WebsiteAuditResult["status"];
  pages: PageScan[];
  scanLimitReached: boolean;
  crawlErrors: string[];
  robots: WebsiteAuditResult["robots"];
  sitemap: WebsiteAuditResult["sitemap"];
};

type CrawlOptions = {
  request?: typeof fetchPublicResource;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  onProgress?: (progress: CrawlProgress) => void | Promise<void>;
};

function sleep(milliseconds: number) { return new Promise<void>(resolve => setTimeout(resolve, milliseconds)); }

function getSiteRoot(hostname: string) { return hostname.toLowerCase().replace(/^www\./, ""); }
function isSameSite(hostname: string, root: string) {
  const host = hostname.toLowerCase();
  return getSiteRoot(host) === root;
}

function normalizePageUrl(value: string, base: string): URL | null {
  try {
    const url = new URL(value, base);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    // Strip tracking parameters to avoid unbounded duplicate URL discovery.
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|gclid$|fbclid$|msclkid$)/i.test(key)) url.searchParams.delete(key);
    return url;
  } catch { return null; }
}

function isHtml(response: SafeResponse) {
  const type = response.headers["content-type"]?.toLowerCase() ?? "";
  return type.includes("text/html") || type.includes("application/xhtml+xml") || !type;
}

async function getResource(request: typeof fetchPublicResource, url: string, limit: number) {
  return request(url, { maxBytes: limit });
}

export async function crawlWebsite(value: string, options: CrawlOptions = {}): Promise<WebsiteCrawl> {
  const startedAt = new Date().toISOString();
  const startedMs = (options.now ?? Date.now)();
  const request = options.request ?? fetchPublicResource;
  const wait = options.sleep ?? sleep;
  const requestedUrl = new URL(value).toString();
  const requestedHost = new URL(requestedUrl).hostname;
  const root = getSiteRoot(requestedHost);
  const crawlErrors: string[] = [];
  const pages: PageScan[] = [];
  let finalUrl: string | null = null;
  let robotsStatus: number | null = null;
  let sitemapStatus: number | null = null;
  let sitemapSource: string | null = null;
  let sitemapUrlCount = 0;
  let delaySeconds = 1;
  let allowedStartPage: boolean | null = null;
  let robotsRules: ReturnType<typeof parseRobotsTxt> | null = null;
  let status: WebsiteCrawl["status"] = "completed";
  let scanLimitReached = false;

  const safeRequest: typeof fetchPublicResource = async (url, requestOptions = {}) => {
    const requested = new URL(url);
    if (!isSameSite(requested.hostname, root)) throw new Error("Cross-domain request was blocked by the same-domain crawl limit.");
    const response = await request(url, {
      ...requestOptions,
      allowHostname: host => isSameSite(host, root),
      allowUrl: target => !robotsRules || robotsRules.allowed(target),
    });
    if (!isSameSite(new URL(response.url).hostname, root)) throw new Error("Cross-domain redirect was blocked by the same-domain crawl limit.");
    return response;
  };

  try {
    finalUrl = requestedUrl;
    const finalSite = new URL(finalUrl);
    const robotsUrl = new URL("/robots.txt", finalSite).toString();
    try {
      const robotsResponse = await getResource(safeRequest, robotsUrl, 250_000);
      robotsStatus = robotsResponse.statusCode;
      if (robotsStatus === 200) {
        robotsRules = parseRobotsTxt(robotsResponse.body.toString("utf8"));
        delaySeconds = Math.max(1, robotsRules.crawlDelaySeconds);
      }
    } catch (error) {
      crawlErrors.push(`robots.txt could not be read: ${error instanceof Error ? error.message : "request failed"}`);
      status = "partial";
    }

    const startPageUrl = normalizePageUrl(finalUrl, finalUrl)!;
    allowedStartPage = robotsRules ? robotsRules.allowed(startPageUrl) : robotsStatus === 404;
    if (robotsStatus !== 200 && robotsStatus !== 404) allowedStartPage = false;

    const candidateSitemaps = [...(robotsRules?.sitemapUrls ?? []), new URL("/sitemap.xml", finalSite).toString()];
    const sitemapSeen = new Set<string>();
    for (const sitemapCandidate of candidateSitemaps.slice(0, 6)) {
      const candidate = normalizePageUrl(sitemapCandidate, finalUrl);
      if (!candidate || !isSameSite(candidate.hostname, root) || sitemapSeen.has(candidate.toString())) continue;
      if (robotsRules && !robotsRules.allowed(candidate)) continue;
      sitemapSeen.add(candidate.toString());
      try {
        const response = await getResource(safeRequest, candidate.toString(), MAX_SITEMAP_BYTES);
        if (response.statusCode === 404) continue;
        sitemapStatus = response.statusCode;
        sitemapSource = response.url;
        if (response.statusCode !== 200) break;
        const extracted = extractSitemapUrls(response.body.toString("utf8"), response.url, MAX_DISCOVERED_URLS);
        const discoveredSitemaps = extracted.sitemapLocations;
        for (const nested of discoveredSitemaps.slice(0, 5)) {
          const nestedUrl = normalizePageUrl(nested, response.url);
          if (!nestedUrl || !isSameSite(nestedUrl.hostname, root)) continue;
          const nestedResponse = await getResource(safeRequest, nestedUrl.toString(), MAX_SITEMAP_BYTES).catch(() => null);
          if (nestedResponse?.statusCode === 200) extracted.urls.push(...extractSitemapUrls(nestedResponse.body.toString("utf8"), nestedResponse.url, MAX_DISCOVERED_URLS).urls);
        }
        sitemapUrlCount = [...new Set(extracted.urls)].filter(url => {
          try { return isSameSite(new URL(url).hostname, root); } catch { return false; }
        }).length;
        break;
      } catch (error) {
        crawlErrors.push(`Sitemap request failed: ${error instanceof Error ? error.message : "request failed"}`);
      }
    }
    if (sitemapStatus === null && sitemapSource === null) sitemapStatus = 404;

    if (!allowedStartPage) {
      crawlErrors.push("The submitted start page is disallowed by robots.txt; the crawler did not fetch it.");
      status = "partial";
      return {
        startedAt, completedAt: new Date().toISOString(), requestedUrl, finalUrl, status,
        pages, scanLimitReached, crawlErrors,
        robots: { statusCode: robotsStatus, allowedStartPage, crawlDelaySeconds: delaySeconds },
        sitemap: { statusCode: sitemapStatus, urlsFound: sitemapUrlCount, sourceUrl: sitemapSource },
      };
    }

    const queue: string[] = [finalUrl];
    const queued = new Set(queue);
    let lastRequestAt = 0;
    let attempted = 0;
    while (queue.length && attempted < MAX_AUDIT_PAGES) {
      if ((options.now ?? Date.now)() - startedMs >= MAX_CRAWL_DURATION_MS) {
        crawlErrors.push("The maximum crawl duration was reached; remaining queued pages were not tested.");
        status = "partial";
        break;
      }
      const target = queue.shift()!;
      let url: URL;
      try { url = new URL(target); } catch { continue; }
      if (robotsRules && !robotsRules.allowed(url)) continue;
      const elapsed = (options.now ?? Date.now)() - lastRequestAt;
      const waitFor = lastRequestAt ? Math.max(0, delaySeconds * 1000 - elapsed) : Math.min(delaySeconds * 1000, 1000);
      if (waitFor) await wait(waitFor);
      lastRequestAt = (options.now ?? Date.now)();
      attempted += 1;

      try {
        const response = await getResource(safeRequest, target, MAX_HTML_BYTES);
        const pageUrl = response.url;
        const sameSite = isSameSite(new URL(pageUrl).hostname, root);
        if (!sameSite) throw new Error("Cross-domain redirect was blocked.");
        let page = null;
        let error: string | undefined;
        if (response.statusCode >= 200 && response.statusCode < 400 && isHtml(response)) {
          page = parsePageEvidence(pageUrl, response.body.toString("utf8"));
          for (const href of page.links) {
            const link = normalizePageUrl(href, pageUrl);
            if (!link || !isSameSite(link.hostname, root)) continue;
            const normalized = link.toString();
            if (!queued.has(normalized) && queued.size < MAX_DISCOVERED_URLS) {
              queued.add(normalized);
              queue.push(normalized);
            }
          }
        } else if (response.statusCode >= 200 && response.statusCode < 400) {
          error = `Target did not return HTML (${response.headers["content-type"] ?? "content type missing"}).`;
        } else {
          error = `HTTP ${response.statusCode}`;
        }
        pages.push({ requestedUrl: target, finalUrl: pageUrl, statusCode: response.statusCode, headers: response.headers, redirects: response.redirects, page, ...(error ? { error } : {}) });
        await options.onProgress?.({ attempted, limit: MAX_AUDIT_PAGES, url: pageUrl, statusCode: response.statusCode, scanned: Boolean(page) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "request failed";
        crawlErrors.push(`${target}: ${message}`);
        pages.push({ requestedUrl: target, finalUrl: target, statusCode: null, headers: {}, redirects: [], page: null, error: message });
        await options.onProgress?.({ attempted, limit: MAX_AUDIT_PAGES, url: target, statusCode: null, scanned: false });
      }
    }
    scanLimitReached = queue.length > 0 && attempted >= MAX_AUDIT_PAGES;
      if (pages.some(page => page.statusCode === null)) status = "partial";
  } catch (error) {
    status = "failed";
    crawlErrors.push(error instanceof Error ? error.message : "Website request failed.");
  }

  if (!pages.some(page => page.page)) status = status === "failed" ? "failed" : "partial";
  return {
    startedAt,
    completedAt: new Date().toISOString(),
    requestedUrl,
    finalUrl,
    status,
    pages,
    scanLimitReached,
    crawlErrors,
    robots: { statusCode: robotsStatus, allowedStartPage, crawlDelaySeconds: delaySeconds },
    sitemap: { statusCode: sitemapStatus, urlsFound: sitemapUrlCount, sourceUrl: sitemapSource },
  };
}
