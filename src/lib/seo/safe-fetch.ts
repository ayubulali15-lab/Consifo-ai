import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { IncomingHttpHeaders } from "node:http";

export const MAX_RESPONSE_BYTES = 1_500_000;
export const REQUEST_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;
const DNS_TIMEOUT_MS = 5_000;
type LookupFunction = NonNullable<RequestOptions["lookup"]>;

export type SafeResponse = {
  url: string;
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  redirects: string[];
};

type LookupHost = (hostname: string) => Promise<LookupAddress[]>;
type RequestOnce = (url: URL, records: LookupAddress[], maxBytes: number, timeoutMs: number) => Promise<Omit<SafeResponse, "url" | "redirects">>;

const lookupPublicHost: LookupHost = host => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error("Website DNS lookup timed out.")), DNS_TIMEOUT_MS);
  dnsLookup(host, { all: true, verbatim: true }, (error, addresses) => {
    clearTimeout(timeout);
    if (error) reject(error);
    else resolve(addresses);
  });
});

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return parts;
}

function inIpv4Range(parts: number[], base: number[], prefix: number) {
  const wholeBytes = Math.floor(prefix / 8);
  const remainingBits = prefix % 8;
  for (let index = 0; index < wholeBytes; index += 1) if (parts[index] !== base[index]) return false;
  if (!remainingBits) return true;
  const mask = 0xff << (8 - remainingBits) & 0xff;
  return (parts[wholeBytes] & mask) === (base[wholeBytes] & mask);
}

export function isPublicIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const parts = ipv4Parts(ip);
    if (!parts) return false;
    const denied: Array<[number[], number]> = [
      [[0, 0, 0, 0], 8], [[10, 0, 0, 0], 8], [[100, 64, 0, 0], 10],
      [[127, 0, 0, 0], 8], [[169, 254, 0, 0], 16], [[172, 16, 0, 0], 12],
      [[192, 0, 0, 0], 24], [[192, 0, 2, 0], 24], [[192, 88, 99, 0], 24],
      [[192, 168, 0, 0], 16], [[198, 18, 0, 0], 15], [[198, 51, 100, 0], 24],
      [[203, 0, 113, 0], 24], [[224, 0, 0, 0], 4], [[240, 0, 0, 0], 4],
    ];
    return !denied.some(([base, prefix]) => inIpv4Range(parts, base, prefix));
  }
  if (version !== 6) return false;

  const normalized = ip.toLowerCase().split("%", 1)[0];
  if (normalized === "::" || normalized === "::1" || normalized.startsWith("::ffff:")) return false;
  // Internet-routable IPv6 unicast currently uses 2000::/3. This blocks
  // loopback, link-local, unique-local and multicast ranges by default.
  if (!/^[23][0-9a-f]{0,3}:/i.test(normalized)) return false;
  if (/^2001:(?:0db8|db8|0000|0):/i.test(normalized)) return false;
  return true;
}

function isBlockedHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
    || host.endsWith(".internal") || host === "metadata" || host === "metadata.google.internal";
}

export async function resolvePublicUrl(value: string, lookupHost: LookupHost = lookupPublicHost): Promise<{ url: URL; addresses: LookupAddress[] }> {
  if (typeof value !== "string" || value.length > 2048) throw new Error("URL is invalid or too long.");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Enter a valid website URL."); }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) {
    throw new Error("Only public HTTP or HTTPS website URLs are allowed.");
  }
  if (isBlockedHostname(url.hostname)) throw new Error("Local and internal website addresses are blocked.");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("Website URLs on custom ports are not supported.");

  const literalVersion = isIP(url.hostname);
  const addresses = literalVersion
    ? [{ address: url.hostname, family: literalVersion }]
    : await lookupHost(url.hostname);
  if (!addresses.length || addresses.some(item => !isPublicIpAddress(item.address))) {
    throw new Error("Website hostname must resolve only to public IP addresses.");
  }
  url.hash = "";
  return { url, addresses };
}

function headersToRecord(headers: IncomingHttpHeaders): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") result[key.toLowerCase()] = value;
    else if (Array.isArray(value)) result[key.toLowerCase()] = value.join(", ");
  }
  return result;
}

async function requestOnce(url: URL, records: LookupAddress[], maxBytes: number, timeoutMs: number) {
  return new Promise<Omit<SafeResponse, "url" | "redirects">>((resolve, reject) => {
    const client = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = client(url, {
      method: "GET",
      headers: {
        "user-agent": "ConsifoAI-WebsiteAudit/1.0 (+https://consifo.ai/audit-crawler)",
        accept: "text/html,application/xhtml+xml,application/xml,text/plain;q=0.8,*/*;q=0.2",
        "accept-encoding": "identity",
        connection: "close",
      },
      ...(url.protocol === "https:" ? { servername: url.hostname } : {}),
      lookup: ((hostname, options, callback) => {
        const record = records[0];
        if (hostname.toLowerCase() !== url.hostname.toLowerCase() || !record) {
          callback(Object.assign(new Error("Pinned DNS resolution failed."), { code: "ENOTFOUND" }), "", 0);
          return;
        }
        if (typeof options === "object" && options.all) {
          (callback as (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(null, records);
        } else {
          (callback as (error: NodeJS.ErrnoException | null, address: string, family: number) => void)(null, record.address, record.family);
        }
      }) as LookupFunction,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    request.setTimeout(timeoutMs, () => request.destroy(new Error("Website request timed out.")));
    request.on("response", response => {
      response.on("data", (chunk: Buffer | string) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > maxBytes) {
          request.destroy(new Error("Website response exceeded the page-size limit."));
          return;
        }
        chunks.push(bytes);
      });
      response.on("error", error => { if (!settled) { settled = true; reject(error); } });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        resolve({ statusCode: response.statusCode ?? 0, headers: headersToRecord(response.headers), body: Buffer.concat(chunks) });
      });
    });
    request.on("error", error => { if (!settled) { settled = true; reject(error); } });
    request.end();
  });
}

export async function fetchPublicResource(
  value: string,
  options: {
    maxBytes?: number;
    timeoutMs?: number;
    lookupHost?: LookupHost;
    requestOnce?: RequestOnce;
    allowHostname?: (hostname: string) => boolean;
    allowUrl?: (url: URL) => boolean;
  } = {},
): Promise<SafeResponse> {
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const lookupHost = options.lookupHost ?? lookupPublicHost;
  const request = options.requestOnce ?? requestOnce;
  let current = value;
  const redirects: string[] = [];
  for (let count = 0; count <= MAX_REDIRECTS; count += 1) {
    const resolved = await resolvePublicUrl(current, lookupHost);
    if (options.allowHostname && !options.allowHostname(resolved.url.hostname)) {
      throw new Error("Cross-domain redirect was blocked by the same-domain crawl limit.");
    }
    if (options.allowUrl && !options.allowUrl(resolved.url)) throw new Error("Page fetch was blocked by robots.txt.");
    const response = await request(resolved.url, resolved.addresses, maxBytes, timeoutMs);
    const location = response.headers.location;
    if (![301, 302, 303, 307, 308].includes(response.statusCode) || !location) {
      return { ...response, url: resolved.url.toString(), redirects };
    }
    if (count === MAX_REDIRECTS) throw new Error("Website redirected too many times.");
    const next = new URL(location, resolved.url);
    if (options.allowHostname && !options.allowHostname(next.hostname)) {
      throw new Error("Cross-domain redirect was blocked by the same-domain crawl limit.");
    }
    if (options.allowUrl && !options.allowUrl(next)) throw new Error("Redirect target was blocked by robots.txt.");
    redirects.push(next.toString());
    current = next.toString();
  }
  throw new Error("Website redirect limit reached.");
}
