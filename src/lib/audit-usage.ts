export type AuditCompletionDecision = "complete" | "duplicate" | "limit";

export function getUtcAuditPeriod(date = new Date()) {
  const year = date.getUTCFullYear();
  const monthIndex = date.getUTCMonth();
  return {
    periodId: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
    resetAt: new Date(Date.UTC(year, monthIndex + 1, 1)).toISOString(),
  };
}

export function decideAuditCompletion(existingStatus: unknown, completedCount: number, limit = 4): AuditCompletionDecision {
  if (existingStatus === "completed") return "duplicate";
  return completedCount >= limit ? "limit" : "complete";
}

export function getRateLimitWindow(input: { storedStart: unknown; storedCount: unknown; now: number; limit: number; windowMs: number }) {
  const active = typeof input.storedStart === "number" && input.now >= input.storedStart && input.now - input.storedStart < input.windowMs;
  const windowStartMs = active ? input.storedStart as number : input.now;
  const count = active && typeof input.storedCount === "number" ? input.storedCount : 0;
  return count >= input.limit
    ? { allowed: false as const, windowStartMs, count, retryAfterSeconds: Math.max(1, Math.ceil((windowStartMs + input.windowMs - input.now) / 1000)) }
    : { allowed: true as const, windowStartMs, count: count + 1, retryAfterSeconds: 0 };
}
