export const GBP_PROFILE_FIELDS = [
  ["Business name", "business name"],
  ["Primary and secondary categories", "categories"],
  ["Address or service area", "address or service area"],
  ["Phone number", "phone number"],
  ["Website URL", "website URL"],
  ["Opening hours", "opening hours"],
  ["Business description", "business description"],
  ["Services and products", "services and products"],
  ["Rating and review count", "rating and review count"],
  ["Review response coverage", "review responses"],
  ["Profile completeness", "profile completeness"],
] as const;

export function buildGbpAvailability() {
  return {
    status: "unavailable" as const,
    source: null,
    checkedAt: new Date().toISOString(),
    explanation: "Official Google Business Profile API access and customer OAuth are not configured. Gemini cannot access private GBP data, and Consifo did not fetch or scrape Google Maps.",
    fields: GBP_PROFILE_FIELDS.map(([label, key]) => ({ label, key, status: "unavailable" as const })),
  };
}
