import { createHash } from "node:crypto";

const GOOGLE_SHORT_PROFILE_HOSTS = ["g.page", "maps.app.goo.gl", "share.google", "goo.gl"];

function isGoogleHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (GOOGLE_SHORT_PROFILE_HOSTS.includes(host)) return true;
  // Google country domains such as maps.google.co.in and maps.google.co.uk.
  return host === "google.com" || host.endsWith(".google.com") || /(^|\.)google\.(?:co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(host);
}

export function validateGoogleBusinessProfileUrl(value: unknown): { ok: true; url: string } | { ok: false; message: string } {
  if (typeof value !== "string" || value.length > 2048) return { ok: false, message: "Google Business Profile ka valid URL paste karein." };
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password || !isGoogleHost(url.hostname)) {
      return { ok: false, message: "HTTPS Google Business Profile ya Google Maps link paste karein." };
    }
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (host === "goo.gl" && !url.pathname.startsWith("/maps")) {
      return { ok: false, message: "Google Maps short link valid hona chahiye." };
    }
    if (host.endsWith(".goo.gl") && !GOOGLE_SHORT_PROFILE_HOSTS.includes(host)) return { ok: false, message: "Google Maps ka supported share link paste karein." };
    const googleDomain = host === "google.com" || host.endsWith(".google.com") || /(^|\.)google\.(?:co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(host);
    const hasMapsPathOrIdentifier = url.pathname.toLowerCase().startsWith("/maps") || url.searchParams.has("cid");
    if (googleDomain && !hasMapsPathOrIdentifier) return { ok: false, message: "Google Maps ya Business Profile ka share URL paste karein." };
    url.hash = "";
    return { ok: true, url: url.toString() };
  } catch {
    return { ok: false, message: "Google Business Profile ka valid URL paste karein." };
  }
}

/** Canonical URL key for same-account duplicate detection. This does not resolve or fetch the Google URL. */
export function normalizeGoogleBusinessProfileUrl(value: string) {
  const url = new URL(value);
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith("utm_") || ["hl", "gl", "entry", "g_ep", "ved", "usg", "source", "authuser"].includes(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}

export function getGoogleBusinessProfileKey(value: string) {
  return createHash("sha256").update(normalizeGoogleBusinessProfileUrl(value)).digest("hex").slice(0, 40);
}
