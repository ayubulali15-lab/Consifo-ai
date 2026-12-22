export type PageSpeedStrategy = "mobile" | "desktop";
export type PageSpeedStrategyResult = {
  status: "available" | "unavailable";
  strategy: PageSpeedStrategy;
  checkedAt: string;
  source: "Google PageSpeed Insights API";
  scores: { performance: number | null; accessibility: number | null; bestPractices: number | null; seo: number | null };
  metrics: Record<string, { value: number; unit: string; source: "field" | "lighthouse" }>;
  fieldDataAvailable: boolean;
  error?: string;
};

export type PageSpeedAudit = {
  source: "Google PageSpeed Insights API";
  requestedAt: string;
  mobile: PageSpeedStrategyResult;
  desktop: PageSpeedStrategyResult;
};

type PSiResponse = {
  lighthouseResult?: {
    categories?: Record<string, { score?: number | null }>;
    audits?: Record<string, { numericValue?: number; numericUnit?: string }>;
  };
  loadingExperience?: { metrics?: Record<string, { percentile?: number }> };
  error?: { code?: number; message?: string };
};

function metricValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

function unavailable(strategy: PageSpeedStrategy, message: string): PageSpeedStrategyResult {
  return {
    status: "unavailable", strategy, checkedAt: new Date().toISOString(), source: "Google PageSpeed Insights API",
    scores: { performance: null, accessibility: null, bestPractices: null, seo: null },
    metrics: {}, fieldDataAvailable: false, error: message.slice(0, 240),
  };
}

async function runStrategy(url: string, strategy: PageSpeedStrategy): Promise<PageSpeedStrategyResult> {
  const checkedAt = new Date().toISOString();
  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", url);
  endpoint.searchParams.set("strategy", strategy);
  for (const category of ["performance", "accessibility", "best-practices", "seo"]) endpoint.searchParams.append("category", category);
  if (process.env.PAGESPEED_API_KEY) endpoint.searchParams.set("key", process.env.PAGESPEED_API_KEY);

  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(95_000), cache: "no-store" });
    const data = await response.json().catch(() => null) as PSiResponse | null;
    if (!response.ok || !data) {
      const code = data?.error?.code ?? response.status;
      const message = code === 429 ? "PageSpeed API quota limit reached. Try again later." : `PageSpeed API returned HTTP ${code}.`;
      return unavailable(strategy, message);
    }
    if (data.error) return unavailable(strategy, data.error.message ?? "PageSpeed API could not analyze this URL.");
    const lighthouse = data.lighthouseResult;
    if (!lighthouse) return unavailable(strategy, "PageSpeed did not return Lighthouse analysis for this URL.");

    const categoryScore = (id: string) => {
      const score = lighthouse.categories?.[id]?.score;
      return typeof score === "number" && Number.isFinite(score) ? Math.round(score * 100) : null;
    };
    const metrics: PageSpeedStrategyResult["metrics"] = {};
    const field = data.loadingExperience?.metrics;
    const fieldKeys: Array<[string, string, string]> = [
      ["LARGEST_CONTENTFUL_PAINT_MS", "LCP", "ms"],
      ["INTERACTION_TO_NEXT_PAINT", "INP", "ms"],
      ["CUMULATIVE_LAYOUT_SHIFT_SCORE", "CLS", "score"],
      ["FIRST_CONTENTFUL_PAINT_MS", "FCP", "ms"],
      ["EXPERIMENTAL_TIME_TO_FIRST_BYTE", "TTFB", "ms"],
    ];
    for (const [key, label, unit] of fieldKeys) {
      const percentile = metricValue(field?.[key]?.percentile);
      if (percentile !== null) metrics[label] = { value: key === "CUMULATIVE_LAYOUT_SHIFT_SCORE" ? percentile / 100 : percentile, unit, source: "field" };
    }
    const lighthouseKeys: Array<[string, string, string]> = [
      ["largest-contentful-paint", "LCP (lab)", "ms"], ["interaction-to-next-paint", "INP (lab)", "ms"],
      ["cumulative-layout-shift", "CLS (lab)", "score"], ["first-contentful-paint", "FCP (lab)", "ms"],
      ["speed-index", "Speed Index", "ms"], ["total-blocking-time", "Total Blocking Time", "ms"],
      ["server-response-time", "Server Response Time", "ms"],
    ];
    for (const [key, label, unit] of lighthouseKeys) {
      const value = metricValue(lighthouse.audits?.[key]?.numericValue);
      if (value !== null && !metrics[label]) metrics[label] = { value, unit, source: "lighthouse" };
    }
    return {
      status: "available", strategy, checkedAt, source: "Google PageSpeed Insights API",
      scores: { performance: categoryScore("performance"), accessibility: categoryScore("accessibility"), bestPractices: categoryScore("best-practices"), seo: categoryScore("seo") },
      metrics, fieldDataAvailable: Object.values(metrics).some(metric => metric.source === "field"),
    };
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "PageSpeed analysis timed out. Technical website audit was kept."
      : "PageSpeed analysis is temporarily unavailable. Technical website audit was kept.";
    return unavailable(strategy, message);
  }
}

export async function runPageSpeedAudit(url: string): Promise<PageSpeedAudit> {
  const requestedAt = new Date().toISOString();
  const [mobile, desktop] = await Promise.all([runStrategy(url, "mobile"), runStrategy(url, "desktop")]);
  return { source: "Google PageSpeed Insights API", requestedAt, mobile, desktop };
}
