import { load } from "cheerio";
import type { PageEvidence, PageScan, SeoCheck, SeoFinding, WebsiteAuditResult } from "./types";

export const SEO_CHECKS = [
  ["http-status", "HTTP status and redirects"], ["https", "HTTPS availability"], ["title", "Page title and length"],
  ["meta-description", "Meta description and length"], ["h1", "H1 heading"], ["heading-hierarchy", "Heading hierarchy"],
  ["image-alt", "Image alternative text"], ["canonical", "Canonical URL"], ["indexability", "Indexability directives"],
  ["robots-txt", "robots.txt access"], ["sitemap", "XML sitemap discovery"], ["internal-links", "Internal links"],
  ["broken-internal-links", "Broken internal links"], ["duplicate-titles", "Duplicate page titles"],
  ["duplicate-descriptions", "Duplicate meta descriptions"], ["open-graph", "Open Graph metadata"],
  ["structured-data", "Schema.org structured data"], ["mobile-viewport", "Mobile viewport metadata"],
  ["url-structure", "Page URL structure"], ["crawl-coverage", "Crawl coverage"],
] as const;

export function parsePageEvidence(url: string, html: string): PageEvidence {
  const $ = load(html);
  const h1 = $("h1").toArray().map(node => $(node).text().replace(/\s+/g, " ").trim()).filter(Boolean);
  const headingLevels = $("h1,h2,h3,h4,h5,h6").toArray().map(node => Number(node.tagName.slice(1)));
  const images = $("img").toArray().map(node => ({
    src: $(node).attr("src") ?? $(node).attr("data-src") ?? "(source not provided)",
    hasAlt: $(node).attr("alt") !== undefined && $(node).attr("alt")!.trim().length > 0,
  }));
  const links = $("a[href]").toArray().map(node => $(node).attr("href")!.trim()).filter(Boolean);
  const structuredTypes = new Set<string>();
  let structuredValid = true;
  $("script[type='application/ld+json']").each((_index, node) => {
    const raw = $(node).contents().text().trim();
    if (!raw) { structuredValid = false; return; }
    try {
      const value: unknown = JSON.parse(raw);
      const findTypes = (item: unknown) => {
        if (Array.isArray(item)) item.forEach(findTypes);
        else if (item && typeof item === "object") {
          const record = item as Record<string, unknown>;
          if (typeof record["@type"] === "string") structuredTypes.add(record["@type"]);
          if (Array.isArray(record["@type"])) record["@type"].filter((type): type is string => typeof type === "string").forEach(type => structuredTypes.add(type));
          if (record["@graph"]) findTypes(record["@graph"]);
        }
      };
      findTypes(value);
    } catch { structuredValid = false; }
  });

  const meta = (name: string) => $(`meta[name="${name}"]`).first().attr("content")?.trim() ?? "";
  const property = (name: string) => $(`meta[property="${name}"]`).first().attr("content")?.trim() ?? "";
  return {
    url,
    title: $("title").first().text().replace(/\s+/g, " ").trim(),
    description: meta("description"),
    h1,
    headingLevels,
    images,
    canonical: $("link[rel~='canonical']").first().attr("href")?.trim() ?? null,
    robotsMeta: [meta("robots"), meta("googlebot"), meta("bingbot")].filter(Boolean),
    links,
    openGraph: {
      title: property("og:title") || null,
      description: property("og:description") || null,
      image: property("og:image") || null,
    },
    structuredData: { found: $("script[type='application/ld+json']").length > 0, valid: structuredValid, types: [...structuredTypes] },
    hasViewport: $("meta[name='viewport']").length > 0,
  };
}

type FindingDraft = Omit<SeoFinding, "id">;

function addFinding(findings: FindingDraft[], checkId: string, title: string, priority: SeoFinding["priority"], urls: string[], evidence: string[], whyItMatters: string, recommendation: string) {
  findings.push({ checkId, title, priority, affectedUrls: [...new Set(urls)].slice(0, 20), evidence: evidence.slice(0, 5), whyItMatters, recommendation });
}

function titleLength(title: string) { return title.trim().length; }
function descriptionLength(description: string) { return description.trim().length; }

export function buildSeoReport(input: {
  requestedUrl: string;
  finalUrl: string | null;
  startedAt: string;
  completedAt: string;
  pages: PageScan[];
  maxPages: number;
  scanLimitReached: boolean;
  robots: WebsiteAuditResult["robots"];
  sitemap: WebsiteAuditResult["sitemap"];
  crawlErrors: string[];
  status: WebsiteAuditResult["status"];
}): WebsiteAuditResult {
  const pages = input.pages;
  const successful = pages.filter(page => page.page && page.statusCode !== null && page.statusCode >= 200 && page.statusCode < 400);
  const findings: FindingDraft[] = [];
  const checks = new Map<string, SeoCheck>(SEO_CHECKS.map(([id, label]) => [id, { id, label, status: "not_tested", evidence: "Check run nahi ho saka." }]));
  const setCheck = (id: string, status: SeoCheck["status"], evidence: string) => checks.set(id, { id, label: SEO_CHECKS.find(([checkId]) => checkId === id)?.[1] ?? id, status, evidence: evidence.slice(0, 500) });

  const failedPages = pages.filter(page => page.statusCode !== null && (page.statusCode < 200 || page.statusCode >= 400));
  if (pages.length) {
    if (failedPages.length) {
      setCheck("http-status", "issue", `${failedPages.length} scanned target(s) returned an unsuccessful HTTP status.`);
      addFinding(findings, "http-status", "Some internal pages return an unsuccessful HTTP status", "high", failedPages.map(page => page.finalUrl), failedPages.slice(0, 5).map(page => `HTTP ${page.statusCode} — ${page.finalUrl}`), "Search crawlers and visitors may not be able to open these internal destinations.", "Fix the URL, redirect it to the correct page, or restore the missing page. Retest each affected URL.");
    } else setCheck("http-status", "passed", `${pages.length} requested page URL(s) returned HTTP 2xx or 3xx.`);

    const insecure = successful.filter(page => new URL(page.finalUrl).protocol !== "https:");
    if (insecure.length) {
      setCheck("https", "issue", `${insecure.length} successful page(s) ended on HTTP.`);
      addFinding(findings, "https", "A page is not served over HTTPS", "high", insecure.map(page => page.finalUrl), insecure.slice(0, 5).map(page => `Final URL uses HTTP: ${page.finalUrl}`), "Unencrypted pages can expose visitor connections and may create browser trust warnings.", "Install a valid TLS certificate, redirect HTTP to HTTPS, and update internal links and canonical URLs.");
    } else if (successful.length) setCheck("https", "passed", "All successfully scanned pages ended on HTTPS.");

    const missingTitle = successful.filter(page => !page.page!.title);
    const longTitle = successful.filter(page => page.page!.title && titleLength(page.page!.title) > 70);
    if (missingTitle.length || longTitle.length) {
      setCheck("title", "issue", `${missingTitle.length} missing; ${longTitle.length} over 70 characters.`);
      if (missingTitle.length) addFinding(findings, "title", "Page title is missing", "high", missingTitle.map(page => page.finalUrl), missingTitle.slice(0, 5).map(() => "No <title> element or it is empty."), "The title helps people and search systems understand a page topic.", "Add one clear, page-specific title that accurately describes the visible content.");
      if (longTitle.length) addFinding(findings, "title", "Page title is unusually long", "medium", longTitle.map(page => page.finalUrl), longTitle.slice(0, 5).map(page => `Title is ${titleLength(page.page!.title)} characters.`), "Long titles may be shortened in search results; this length check is a practical heuristic, not a ranking rule.", "Shorten the title while keeping the page topic and business name clear.");
    } else if (successful.length) setCheck("title", "passed", "Every scanned HTML page has a title of 1–70 characters.");

    const missingDescription = successful.filter(page => !page.page!.description);
    const longDescription = successful.filter(page => page.page!.description && descriptionLength(page.page!.description) > 180);
    if (missingDescription.length || longDescription.length) {
      setCheck("meta-description", "issue", `${missingDescription.length} missing; ${longDescription.length} over 180 characters.`);
      if (missingDescription.length) addFinding(findings, "meta-description", "Meta description is missing", "medium", missingDescription.map(page => page.finalUrl), missingDescription.slice(0, 5).map(() => "No non-empty meta description was found."), "A useful summary can help a searcher understand the page before opening it.", "Write a concise, accurate description specific to this page. It is not a guaranteed search ranking factor.");
      if (longDescription.length) addFinding(findings, "meta-description", "Meta description is unusually long", "low", longDescription.map(page => page.finalUrl), longDescription.slice(0, 5).map(page => `Description is ${descriptionLength(page.page!.description)} characters.`), "Search snippets may be shortened; this is a display heuristic, not a ranking rule.", "Keep the most useful page-specific summary near the beginning and remove repetition.");
    } else if (successful.length) setCheck("meta-description", "passed", "Every scanned HTML page has a non-empty description up to 180 characters.");

    const h1Issues = successful.filter(page => page.page!.h1.length !== 1);
    if (h1Issues.length) {
      setCheck("h1", "issue", `${h1Issues.length} scanned page(s) do not have exactly one non-empty H1.`);
      addFinding(findings, "h1", "Page should have one clear main heading", "medium", h1Issues.map(page => page.finalUrl), h1Issues.slice(0, 5).map(page => `${page.page!.h1.length} non-empty H1 heading(s) found.`), "A clear main heading helps visitors understand the page structure. This audit check is a content clarity check, not a promise of ranking impact.", "Add one descriptive H1 that matches the main subject of the page.");
    } else if (successful.length) setCheck("h1", "passed", "Every scanned HTML page has exactly one non-empty H1.");

    const hierarchyIssues = successful.filter(page => page.page!.headingLevels.some((level, index, levels) => index > 0 && level > levels[index - 1] + 1));
    if (hierarchyIssues.length) {
      setCheck("heading-hierarchy", "issue", `${hierarchyIssues.length} page(s) skip one or more heading levels.`);
      addFinding(findings, "heading-hierarchy", "Heading levels are skipped", "low", hierarchyIssues.map(page => page.finalUrl), hierarchyIssues.slice(0, 5).map(page => `${page.page!.headingLevels.map(level => `H${level}`).join(" → ")}`), "Skipped levels can make the page outline harder to follow, including for assistive technology.", "Arrange headings in a logical order and use levels to show section nesting.");
    } else if (successful.length) setCheck("heading-hierarchy", "passed", "No forward heading-level jumps were found on scanned pages.");

    const imagePages = successful.filter(page => page.page!.images.length);
    const missingAlt = imagePages.flatMap(page => page.page!.images.filter(image => !image.hasAlt).map(image => ({ page, image })));
    if (missingAlt.length) {
      setCheck("image-alt", "issue", `${missingAlt.length} of ${imagePages.reduce((sum, page) => sum + page.page!.images.length, 0)} scanned images have no useful alt text.`);
      addFinding(findings, "image-alt", "Some images have missing or empty alt text", "medium", missingAlt.map(item => item.page.finalUrl), missingAlt.slice(0, 5).map(item => `Image ${item.image.src.slice(0, 180)} has no non-empty alt attribute.`), "Meaningful alt text helps people using screen readers understand informative images.", "Add a short, accurate description to informative images. Keep decorative images with empty alt text when that is intentional.");
    } else if (imagePages.length) setCheck("image-alt", "passed", "All image elements on scanned pages include non-empty alt text.");

    const missingCanonical = successful.filter(page => !page.page!.canonical);
    const invalidCanonical = successful.filter(page => page.page!.canonical && (() => { try { return !["http:", "https:"].includes(new URL(page.page!.canonical!, page.finalUrl).protocol); } catch { return true; } })());
    if (missingCanonical.length || invalidCanonical.length) {
      setCheck("canonical", "issue", `${missingCanonical.length} missing; ${invalidCanonical.length} invalid.`);
      if (missingCanonical.length) addFinding(findings, "canonical", "Canonical URL is not declared", "low", missingCanonical.map(page => page.finalUrl), missingCanonical.slice(0, 5).map(() => "No rel=canonical link was found."), "A canonical link can clarify the preferred URL when similar or duplicate URLs exist; it is not required on every simple site.", "If the page has duplicate or parameterized versions, set a canonical URL that points to the preferred accessible page.");
      if (invalidCanonical.length) addFinding(findings, "canonical", "Canonical URL is invalid", "high", invalidCanonical.map(page => page.finalUrl), invalidCanonical.slice(0, 5).map(page => `Invalid canonical: ${page.page!.canonical}`), "An invalid canonical target may not identify the intended page reliably.", "Set a valid absolute or relative HTTP(S) canonical URL to the preferred page.");
    } else if (successful.length) setCheck("canonical", "passed", "All scanned pages contain a parseable HTTP(S) canonical URL.");

    const noindexPages = successful.filter(page => [...page.page!.robotsMeta, page.headers["x-robots-tag"] ?? ""].some(value => /\bnoindex\b/i.test(value)));
    if (noindexPages.length) {
      setCheck("indexability", "issue", `${noindexPages.length} scanned page(s) explicitly contain noindex.`);
      addFinding(findings, "indexability", "A page is marked noindex", "critical", noindexPages.map(page => page.finalUrl), noindexPages.slice(0, 5).map(page => `robots directive: ${[...page.page!.robotsMeta, page.headers["x-robots-tag"] ?? ""].filter(value => /noindex/i.test(value)).join("; ")}`), "Search engines are asked not to include these pages in search results.", "Remove noindex only from pages that should be publicly indexed. Keep it on private, duplicate or staging pages as intended.");
    } else if (successful.length) setCheck("indexability", "passed", "No noindex directive was found in HTML meta tags or X-Robots-Tag headers.");

    const robotsStatus = input.robots.statusCode;
    if (robotsStatus === 200) setCheck("robots-txt", "passed", "robots.txt returned HTTP 200; crawl rules were parsed.");
    else if (robotsStatus === 404) setCheck("robots-txt", "passed", "robots.txt returned HTTP 404; no robots.txt rules were found, so the crawler treated pages as allowed.");
    else if (robotsStatus !== null) {
      setCheck("robots-txt", "issue", `robots.txt returned HTTP ${robotsStatus}.`);
      addFinding(findings, "robots-txt", "robots.txt could not be read successfully", "medium", [new URL("/robots.txt", input.finalUrl ?? input.requestedUrl).toString()], [`HTTP ${robotsStatus}`], "Search crawlers may not be able to read crawl guidance from this response.", "Return a valid robots.txt response and confirm it does not unintentionally block public pages.");
    }
    if (input.robots.allowedStartPage === false) {
      setCheck("robots-txt", "issue", "robots.txt disallows the submitted start page; the crawler respected the rule and stopped.");
      addFinding(findings, "robots-txt", "robots.txt blocks the submitted website page", "high", [input.finalUrl ?? input.requestedUrl], ["The audit crawler did not fetch the disallowed page."], "A disallowed page may not be crawled by compliant search crawlers.", "If the page should be crawled, review the matching robots.txt rule. The audit did not ignore the rule.");
    }

    if (input.sitemap.statusCode === 200) setCheck("sitemap", "passed", `Sitemap returned HTTP 200; ${input.sitemap.urlsFound} page location(s) were parsed.`);
    else if (input.sitemap.statusCode === 404 || input.sitemap.statusCode === null) {
      setCheck("sitemap", "issue", "No sitemap was found at the discovered sitemap URL or the common fallback path.");
      addFinding(findings, "sitemap", "No XML sitemap was found", "low", [new URL("/sitemap.xml", input.finalUrl ?? input.requestedUrl).toString()], ["Discovered sitemap URL returned HTTP 404 or was not declared; /sitemap.xml fallback was also unavailable."], "A sitemap can help discovery of important URLs, especially on larger sites. Its absence alone does not prevent indexing.", "If the site has multiple important pages, publish an XML sitemap and reference it in robots.txt or Search Console.");
    } else {
      setCheck("sitemap", "issue", `Sitemap request returned HTTP ${input.sitemap.statusCode}.`);
      addFinding(findings, "sitemap", "Sitemap could not be read successfully", "medium", input.sitemap.sourceUrl ? [input.sitemap.sourceUrl] : [], [`HTTP ${input.sitemap.statusCode}`], "Search crawlers may not be able to use the sitemap response.", "Serve valid XML with HTTP 200 and verify listed URLs are canonical and accessible.");
    }

    const allLinks = successful.flatMap(page => page.page!.links.map(href => {
      try { return new URL(href, page.finalUrl); } catch { return null; }
    })).filter((url): url is URL => !!url && ["http:", "https:"].includes(url.protocol) && url.hostname === new URL(input.finalUrl ?? input.requestedUrl).hostname);
    const brokenLinks = pages.filter(page => page.statusCode !== null && (page.statusCode >= 400 || page.statusCode < 200));
    if (allLinks.length) setCheck("internal-links", "passed", `${allLinks.length} internal links were discovered on scanned pages.`);
    else if (successful.length) {
      setCheck("internal-links", "issue", "No internal links were discovered on successfully scanned pages.");
      addFinding(findings, "internal-links", "No internal links were found in scanned HTML", "low", successful.map(page => page.finalUrl), ["No same-host anchor links were parsed."], "Visitors and crawlers may have fewer paths to discover other site pages from this page.", "Add useful links to important related pages and keep navigation reachable in HTML.");
    }
    if (brokenLinks.length) {
      setCheck("broken-internal-links", "issue", `${brokenLinks.length} internal page target(s) checked by the crawl returned an unsuccessful status.`);
      addFinding(findings, "broken-internal-links", "An internal page target returned an unsuccessful status", "high", brokenLinks.map(page => page.finalUrl), brokenLinks.slice(0, 5).map(page => `HTTP ${page.statusCode} — ${page.finalUrl}`), "Broken internal destinations interrupt visitors and waste crawler requests.", "Update or remove the link, restore the destination, or redirect it to the closest relevant page.");
    } else if (allLinks.length) setCheck("broken-internal-links", "passed", "Every internal URL fetched within the 20-page crawl returned HTTP 2xx or 3xx.");
    else setCheck("broken-internal-links", "not_tested", "No eligible internal link target was available to check.");

    const duplicateGroups = (field: "title" | "description") => {
      const grouped = new Map<string, string[]>();
      for (const page of successful) {
        const value = page.page![field].toLowerCase().replace(/\s+/g, " ").trim();
        if (!value) continue;
        grouped.set(value, [...(grouped.get(value) ?? []), page.finalUrl]);
      }
      return [...grouped.values()].filter(urls => urls.length > 1);
    };
    const duplicateTitles = duplicateGroups("title");
    const duplicateDescriptions = duplicateGroups("description");
    if (successful.length > 1) {
      setCheck("duplicate-titles", duplicateTitles.length ? "issue" : "passed", duplicateTitles.length ? `${duplicateTitles.length} duplicate title group(s) found.` : "No duplicate non-empty titles found in scanned pages.");
      if (duplicateTitles.length) addFinding(findings, "duplicate-titles", "Some pages share the same title", "medium", duplicateTitles.flat(), duplicateTitles.slice(0, 5).map(urls => `Same title on: ${urls.join(", ")}`), "Repeated titles make it harder to distinguish pages in tabs and search snippets.", "Give each important page a unique title that reflects its own content.");
      setCheck("duplicate-descriptions", duplicateDescriptions.length ? "issue" : "passed", duplicateDescriptions.length ? `${duplicateDescriptions.length} duplicate description group(s) found.` : "No duplicate non-empty meta descriptions found in scanned pages.");
      if (duplicateDescriptions.length) addFinding(findings, "duplicate-descriptions", "Some pages share the same meta description", "low", duplicateDescriptions.flat(), duplicateDescriptions.slice(0, 5).map(urls => `Same description on: ${urls.join(", ")}`), "Repeated summaries may not explain the distinct value of each page.", "Write a concise description that matches the content of each page.");
    }

    const missingOg = successful.filter(page => !page.page!.openGraph.title || !page.page!.openGraph.description);
    if (missingOg.length) {
      setCheck("open-graph", "issue", `${missingOg.length} page(s) are missing og:title or og:description.`);
      addFinding(findings, "open-graph", "Open Graph title or description is missing", "low", missingOg.map(page => page.finalUrl), missingOg.slice(0, 5).map(page => `og:title=${Boolean(page.page!.openGraph.title)}, og:description=${Boolean(page.page!.openGraph.description)}, og:image=${Boolean(page.page!.openGraph.image)}.`), "Social platforms may have less control over the title and summary shown when a page is shared.", "Add page-specific og:title and og:description values; add a representative og:image where appropriate.");
    } else if (successful.length) setCheck("open-graph", "passed", "Scanned pages include og:title and og:description.");

    const invalidSchema = successful.filter(page => page.page!.structuredData.found && !page.page!.structuredData.valid);
    const schemaPages = successful.filter(page => page.page!.structuredData.found);
    if (invalidSchema.length) {
      setCheck("structured-data", "issue", `${invalidSchema.length} page(s) contain JSON-LD that could not be parsed.`);
      addFinding(findings, "structured-data", "Structured data JSON-LD is invalid", "medium", invalidSchema.map(page => page.finalUrl), invalidSchema.slice(0, 5).map(() => "JSON.parse failed for an application/ld+json script."), "Invalid JSON cannot be reliably processed as structured data.", "Validate the JSON syntax, then check the markup against the relevant Schema.org type and search feature guidelines.");
    } else if (schemaPages.length) setCheck("structured-data", "passed", `${schemaPages.length} page(s) contain parseable JSON-LD.`);
    else if (successful.length) {
      setCheck("structured-data", "issue", "No JSON-LD structured data was found on scanned pages.");
      addFinding(findings, "structured-data", "No JSON-LD structured data found", "low", successful.map(page => page.finalUrl), ["No application/ld+json script was present."], "Structured data can describe eligible content to search engines but is optional and does not guarantee a rich result.", "Add only accurate structured data that matches visible page content, then validate it with an appropriate official testing tool.");
    }

    const noViewport = successful.filter(page => !page.page!.hasViewport);
    if (noViewport.length) {
      setCheck("mobile-viewport", "issue", `${noViewport.length} scanned page(s) have no viewport meta tag.`);
      addFinding(findings, "mobile-viewport", "Mobile viewport metadata is missing", "high", noViewport.map(page => page.finalUrl), noViewport.slice(0, 5).map(() => "No meta name=viewport element was found."), "Without a viewport declaration, mobile browsers may render the layout at a desktop-sized width.", "Add a responsive viewport declaration and test the actual page at common mobile widths.");
    } else if (successful.length) setCheck("mobile-viewport", "passed", "All scanned pages include a viewport meta tag.");

    const awkwardUrls = successful.filter(page => {
      const url = new URL(page.finalUrl);
      return url.pathname.length > 100 || /[A-Z]/.test(url.pathname) || url.pathname.includes("_") || Boolean(url.search);
    });
    if (awkwardUrls.length) {
      setCheck("url-structure", "issue", `${awkwardUrls.length} URL(s) have a long, uppercase, underscored or query-based path.`);
      addFinding(findings, "url-structure", "Some page URLs may be harder to read", "low", awkwardUrls.map(page => page.finalUrl), awkwardUrls.slice(0, 5).map(page => new URL(page.finalUrl).pathname + new URL(page.finalUrl).search), "Clear URLs can make pages easier for people to recognize and share; this is a readability heuristic.", "Where practical, use short descriptive paths and avoid unnecessary parameters or inconsistent casing.");
    } else if (successful.length) setCheck("url-structure", "passed", "Scanned URLs use readable path patterns under this audit heuristic.");

    const coverageEvidence = input.scanLimitReached ? `20-page limit reached; ${successful.length} HTML page(s) were scanned.` : `${successful.length} HTML page(s) scanned; ${input.crawlErrors.length} crawl error(s) recorded.`;
    setCheck("crawl-coverage", input.crawlErrors.length || input.scanLimitReached ? "issue" : "passed", coverageEvidence);
    if (input.crawlErrors.length || input.scanLimitReached) addFinding(findings, "crawl-coverage", "Crawl coverage is limited", "medium", pages.map(page => page.finalUrl), [coverageEvidence, ...input.crawlErrors.slice(0, 3)], "Findings only describe pages and resources that were actually reached within the configured limits.", "Review blocked or failed requests and rerun after resolving them. This audit checks up to 20 same-domain pages.");
  }

  const completedChecks = [...checks.values()].filter(check => check.status !== "not_tested");
  const passedChecks = completedChecks.filter(check => check.status === "passed");
  const score = completedChecks.length ? Math.round(passedChecks.length / completedChecks.length * 100) : null;
  const pagesScanned = successful.length;
  return {
    status: input.status,
    requestedUrl: input.requestedUrl,
    finalUrl: input.finalUrl,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    maxPages: input.maxPages,
    pagesAttempted: pages.length,
    pagesScanned,
    scanLimitReached: input.scanLimitReached,
    checks: [...checks.values()],
    score,
    scoreExplanation: score === null
      ? "Score nahi diya gaya kyunki koi check complete nahi hua. Untested checks ko pass nahi maana gaya."
      : `Score = passed checks ÷ tested checks (${passedChecks.length}/${completedChecks.length}). Untested checks denominator mein nahi hain. Yeh Consifo technical checklist score hai, Google score ya ranking nahi.`,
    findings: findings.map((finding, index) => ({ id: `${finding.checkId}-${index + 1}`, ...finding })),
    passedChecks,
    pages: pages.map(page => ({
      url: page.finalUrl,
      statusCode: page.statusCode,
      scanned: Boolean(page.page),
      ...(page.error ? { error: page.error.slice(0, 240) } : {}),
      ...(page.page ? {
        title: page.page.title.slice(0, 180), description: page.page.description.slice(0, 220),
        h1Count: page.page.h1.length, internalLinkCount: page.page.links.length,
      } : {}),
    })),
    crawlErrors: input.crawlErrors.slice(0, 30).map(error => error.slice(0, 300)),
    robots: input.robots,
    sitemap: input.sitemap,
  };
}
