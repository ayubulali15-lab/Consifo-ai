export type RobotsRules = {
  allowed: (url: URL) => boolean;
  crawlDelaySeconds: number;
  sitemapUrls: string[];
};

type Rule = { directive: "allow" | "disallow"; path: string };

function ruleMatches(path: string, pattern: string) {
  if (!pattern) return false;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$");
  try { return new RegExp(`^${escaped}`, "i").test(path); } catch { return false; }
}

export function parseRobotsTxt(text: string, userAgent = "ConsifoAI-WebsiteAudit"): RobotsRules {
  const groups: Array<{ agents: string[]; rules: Rule[]; delay: number | null }> = [];
  let current: { agents: string[]; rules: Rule[]; delay: number | null } | null = null;
  let readingRules = false;
  const sitemapUrls: string[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === "sitemap") {
      if (value) sitemapUrls.push(value);
      continue;
    }
    if (key === "user-agent") {
      if (!current || readingRules) {
        current = { agents: [], rules: [], delay: null };
        groups.push(current);
        readingRules = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      readingRules = true;
      if (value) current.rules.push({ directive: key, path: value });
    }
    if (key === "crawl-delay") {
      readingRules = true;
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) current.delay = seconds;
    }
  }

  const agent = userAgent.toLowerCase();
  const matching = groups.filter(group => group.agents.some(item => item === "*" || agent.includes(item)));
  const bestSpecificity = Math.max(0, ...matching.flatMap(group => group.agents.filter(item => item !== "*").map(item => item.length)));
  const applicable = matching.filter(group => group.agents.includes("*")
    || group.agents.some(item => item.length === bestSpecificity && agent.includes(item)));
  const rules = applicable.flatMap(group => group.rules);
  const delays = applicable.flatMap(group => group.delay === null ? [] : [group.delay]);

  return {
    allowed(url) {
      const target = `${url.pathname}${url.search}`;
      const matchingRules = rules.filter(rule => ruleMatches(target, rule.path));
      if (!matchingRules.length) return true;
      matchingRules.sort((a, b) => b.path.replace(/\*/g, "").length - a.path.replace(/\*/g, "").length
        || Number(b.directive === "allow") - Number(a.directive === "allow"));
      return matchingRules[0].directive === "allow";
    },
    crawlDelaySeconds: delays.length ? Math.max(...delays) : 1,
    sitemapUrls: [...new Set(sitemapUrls)].slice(0, 10),
  };
}

export function extractSitemapUrls(xml: string, baseUrl: string, limit = 200): { urls: string[]; sitemapLocations: string[] } {
  const locations = [...xml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc\s*>/gi)]
    .map(match => match[1].replace(/&amp;/g, "&").trim())
    .filter(Boolean);
  const urls: string[] = [];
  const sitemapLocations: string[] = [];
  for (const location of locations) {
    try {
      const resolved = new URL(location, baseUrl);
      if (!["http:", "https:"].includes(resolved.protocol)) continue;
      if (/\.xml(?:\.gz)?(?:$|\?)/i.test(resolved.pathname)) sitemapLocations.push(resolved.toString());
      else urls.push(resolved.toString());
    } catch { /* malformed sitemap location is ignored and not reported as a scanned page */ }
  }
  return { urls: [...new Set(urls)].slice(0, limit), sitemapLocations: [...new Set(sitemapLocations)].slice(0, 10) };
}
