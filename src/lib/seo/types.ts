export type FindingPriority = "critical" | "high" | "medium" | "low";
export type CheckStatus = "passed" | "issue" | "not_tested";

export type SeoFinding = {
  id: string;
  checkId: string;
  title: string;
  priority: FindingPriority;
  affectedUrls: string[];
  evidence: string[];
  whyItMatters: string;
  recommendation: string;
};

export type SeoCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  evidence: string;
};

export type ScannedPage = {
  url: string;
  statusCode: number | null;
  scanned: boolean;
  error?: string;
  title?: string;
  description?: string;
  h1Count?: number;
  internalLinkCount?: number;
};

export type WebsiteAuditResult = {
  status: "completed" | "partial" | "failed";
  requestedUrl: string;
  finalUrl: string | null;
  startedAt: string;
  completedAt: string;
  maxPages: number;
  pagesAttempted: number;
  pagesScanned: number;
  scanLimitReached: boolean;
  checks: SeoCheck[];
  score: number | null;
  scoreExplanation: string;
  findings: SeoFinding[];
  passedChecks: SeoCheck[];
  pages: ScannedPage[];
  crawlErrors: string[];
  robots: { statusCode: number | null; allowedStartPage: boolean | null; crawlDelaySeconds: number };
  sitemap: { statusCode: number | null; urlsFound: number; sourceUrl: string | null };
};

export type PageEvidence = {
  url: string;
  title: string;
  description: string;
  h1: string[];
  headingLevels: number[];
  images: Array<{ src: string; hasAlt: boolean }>;
  canonical: string | null;
  robotsMeta: string[];
  links: string[];
  openGraph: { title: string | null; description: string | null; image: string | null };
  structuredData: { found: boolean; valid: boolean; types: string[] };
  hasViewport: boolean;
};

export type PageScan = {
  requestedUrl: string;
  finalUrl: string;
  statusCode: number | null;
  headers: Record<string, string>;
  redirects: string[];
  page: PageEvidence | null;
  error?: string;
};
