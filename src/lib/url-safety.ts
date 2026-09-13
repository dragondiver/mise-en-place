import { lookup } from "node:dns/promises";

// Prevent SSRF: only allow public HTTP/HTTPS URLs; block loopback, private,
// link-local, and cloud metadata ranges. This also resolves the hostname and
// checks the resolved addresses, so a domain that merely *points at* an
// internal IP is rejected too — not just literal IP hosts. A TOCTOU/DNS-rebind
// (the name resolves to a different address by the time the caller's own
// fetch() runs) is a known residual gap; closing it fully would mean fetching
// via the resolved IP directly with a fixed Host header, which is a bigger
// change than this fix covers.
//
// Shared between the recipe-import route (checks the URL the user submits)
// and the scraper (re-checks every redirect hop before following it) — a
// redirect to an internal address must be rejected exactly like a direct one.
function isBlockedIpv4(a: number, b: number): boolean {
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isBlockedIpv6(addr: string): boolean {
  const a = addr.toLowerCase();
  return (
    a === "::" || a === "::1" || a.startsWith("::1") ||
    a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80") ||
    a.startsWith("::ffff:")
  );
}

export async function isPublicUrl(raw: string): Promise<boolean> {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;

  const host = url.hostname.toLowerCase();

  // Reject IPv6 literals directly in the URL
  if (/^\[/.test(host)) {
    const addr = host.slice(1, -1);
    if (isBlockedIpv6(addr)) return false;
  } else {
    // Reject literal IPv4 addresses directly in the URL
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const [, a, b] = ipv4.map(Number);
      if (isBlockedIpv4(a, b)) return false;
    }
  }

  if (host === "localhost") return false;

  // Resolve the hostname and check every address it points to, so a domain
  // name pointing at an internal/metadata IP is caught too.
  let resolved;
  try {
    resolved = await lookup(host, { all: true, verbatim: true });
  } catch {
    return false;
  }
  if (resolved.length === 0) return false;
  for (const { address, family } of resolved) {
    if (family === 4) {
      const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(address);
      if (m && isBlockedIpv4(Number(m[1]), Number(m[2]))) return false;
    } else if (isBlockedIpv6(address)) {
      return false;
    }
  }

  return true;
}
