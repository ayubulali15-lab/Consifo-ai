import type { SeoFinding } from "./types";

export type AIRecommendation = {
  findingId: string;
  priority: SeoFinding["priority"];
  title: string;
  explanation: string;
  steps: string[];
};

export type AIAnalysis = {
  status: "available" | "unavailable";
  provider: "gemini" | null;
  model: string | null;
  checkedAt: string;
  recommendations: AIRecommendation[];
  usage: { inputTokens: number; outputTokens: number; totalTokens: number; estimatedCostUsd: number | null } | null;
  message?: string;
};

export interface AIProvider {
  readonly provider: string;
  readonly model: string;
  analyze(findings: SeoFinding[]): Promise<AIAnalysis>;
}

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
};

function unavailable(message: string, model: string | null = null): AIAnalysis {
  return { status: "unavailable", provider: null, model, checkedAt: new Date().toISOString(), recommendations: [], usage: null, message };
}

export function estimateGeminiCost(inputTokens: number, outputTokens: number, model: string) {
  // This application only reports Free Tier requests. Do not use the paid
  // confirmation flag or paid token rates to authorize or price these calls.
  void inputTokens; void outputTokens; void model;
  return 0;
}

function parseRecommendations(text: string, allowedIds: Set<string>): AIRecommendation[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed) || parsed.length > 12) return null;
    const result: AIRecommendation[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") return null;
      const value = item as Record<string, unknown>;
      const findingId = value.findingId;
      const priority = value.priority;
      const title = value.title;
      const explanation = value.explanation;
      const steps = value.steps;
      if (typeof findingId !== "string" || !allowedIds.has(findingId)
        || !["critical", "high", "medium", "low"].includes(String(priority))
        || typeof title !== "string" || title.length > 140
        || typeof explanation !== "string" || explanation.length > 700
        || !Array.isArray(steps) || steps.length < 1 || steps.length > 5
        || steps.some(step => typeof step !== "string" || step.length > 220)) return null;
      result.push({ findingId, priority: priority as SeoFinding["priority"], title, explanation, steps: steps as string[] });
    }
    return result;
  } catch { return null; }
}

class GeminiProvider implements AIProvider {
  readonly provider = "gemini";
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) { this.apiKey = apiKey; this.model = model; }

  async analyze(findings: SeoFinding[]): Promise<AIAnalysis> {
    const checkedAt = new Date().toISOString();
    if (findings.length === 0) return { status: "available", provider: "gemini", model: this.model, checkedAt, recommendations: [], usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0 } };
    // Only generic check labels and built-in guidance are sent. Do not send
    // customer names, URLs, page text, contact details, or raw crawl evidence.
    const bounded = findings.slice(0, 60).map(({ id, checkId, priority, title, whyItMatters, recommendation }) => ({
      id, checkId, priority, title, whyItMatters, recommendation,
    }));
    const prompt = [
      "You are an SEO coach for a small business. Explain only the supplied audit findings in simple language.",
      "Only explain the supplied generic technical SEO check summaries. They contain no customer or website data.",
      "Do not claim rankings, traffic, backlinks, indexing outcomes or causes that are not present in the supplied checks.",
      "Return JSON array only. Each item keys: findingId, priority, title, explanation, steps.",
      "Use only findingId values from the supplied findings, max 12 items, max 5 concise steps each. Preserve supplied priorities.",
      JSON.stringify(bounded),
    ].join("\n");
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2600, temperature: 0.2 },
        }),
        signal: AbortSignal.timeout(25_000),
        cache: "no-store",
      });
      if (!response.ok) return unavailable(response.status === 429 ? "Gemini quota/rate limit was reached; technical findings are still available." : "Gemini analysis failed; technical findings are still available.", this.model);
      const data = await response.json() as GeminiResponse;
      const text = data.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("") ?? "";
      const allowedIds = new Set(findings.map(item => item.id));
      const recommendations = parseRecommendations(text, allowedIds);
      if (!recommendations) return unavailable("Gemini returned an invalid recommendation format; technical findings are still available.", this.model);
      const inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
      const outputTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
      const totalTokens = data.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens;
      const estimatedCostUsd = estimateGeminiCost(inputTokens, outputTokens, this.model);
      return { status: "available", provider: "gemini", model: this.model, checkedAt, recommendations, usage: { inputTokens, outputTokens, totalTokens, estimatedCostUsd } };
    } catch {
      return unavailable("Gemini did not respond in time; technical findings are still available.", this.model);
    }
  }
}

export function getAIProvider(): AIProvider | null {
  if ((process.env.AI_PROVIDER ?? "gemini") !== "gemini") return null;
  if (process.env.GEMINI_FREE_TIER_ENABLED !== "true") return null;
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  // The customer explicitly approved Free Tier. No Search grounding, URL
  // Context, or other billable tools are used by this text-only request.
  if (!apiKey) return null;
  return new GeminiProvider(apiKey, model);
}

export async function generateAIAnalysis(findings: SeoFinding[], freeTierConsent: boolean): Promise<AIAnalysis> {
  const model = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  if ((process.env.AI_PROVIDER ?? "gemini") !== "gemini") return unavailable("Selected AI provider is not implemented; technical findings are still available.", null);
  if (!freeTierConsent) return unavailable("Customer ne Gemini Free Tier data notice accept nahi ki; AI analysis nahi bheja gaya.", model);
  if (process.env.GEMINI_FREE_TIER_ENABLED !== "true") return unavailable("Gemini Free Tier server setting enabled nahi hai; technical findings are still available.", model);
  const provider = getAIProvider();
  if (!provider) return unavailable("Gemini Free Tier is not configured on the server; rule-based findings remain available.", model);
  return provider.analyze(findings);
}
