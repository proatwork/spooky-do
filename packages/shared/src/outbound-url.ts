/**
 * The SSRF guard (feature 012 research R7; constitution XIV "Network"): whether a URL an admin
 * entered may receive requests from the deployment. The core runs it when a `url` setting is
 * saved, and plugins run it again before every request.
 *
 * Hosts are checked after WHATWG URL parsing, which already turns every IPv4 notation (decimal,
 * octal, hex, short forms) into dotted decimal and compresses IPv6. Names that resolve to private
 * addresses can't be caught here (Workers can't resolve first), but Workers can't reach private
 * networks either.
 */

export type UnsafeUrlReason = "invalid" | "scheme" | "credentials" | "host";

/** Name suffixes that are never public. */
const PRIVATE_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
  ".home.arpa",
  ".lan",
  ".intranet",
  ".corp",
] as const;

/** IPv4 ranges that are never a public receiver: [first octets as a number, prefix length]. */
const PRIVATE_V4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved and broadcast
];

const V4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function v4ToNumber(text: string): number | null {
  const m = V4_PATTERN.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0] as number) * 2 ** 24 +
    ((parts[1] as number) << 16) +
    ((parts[2] as number) << 8) +
    (parts[3] as number)) as number;
}

const V4_RANGES = PRIVATE_V4.map(([base, bits]) => {
  const size = 2 ** (32 - bits);
  const start = v4ToNumber(base) as number;
  return { start, end: start + size - 1 };
});

function isPrivateV4(n: number): boolean {
  return V4_RANGES.some((r) => n >= r.start && n <= r.end);
}

/** An IPv6 address as 8 numbers, or null when it isn't one. Expects URL-normalized text. */
function v6Hextets(text: string): number[] | null {
  let body = text;
  // A trailing dotted IPv4 (URL parsing normally rewrites it, but be safe).
  const tail = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(body);
  if (tail) {
    const n = v4ToNumber(tail[1] as string);
    if (n === null) return null;
    body = `${body.slice(0, tail.index)}:${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = body.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s === "" ? [] : s.split(":"));
  const head = parse(halves[0] as string);
  const rest = halves.length === 2 ? parse(halves[1] as string) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const out: number[] = [];
  for (const h of all) {
    if (!/^[0-9a-f]{1,4}$/i.test(h)) return null;
    out.push(Number.parseInt(h, 16));
  }
  return out;
}

function isPrivateV6(h: number[]): boolean {
  const [a = 0, b = 0, , , , f = 0, g = 0, k = 0] = h;
  const embeddedV4 = g * 65_536 + k; // the last 32 bits
  const zeroThrough = (n: number) => h.slice(0, n).every((x) => x === 0);
  if (zeroThrough(8)) return true; // ::
  if (zeroThrough(7) && k === 1) return true; // ::1
  if (zeroThrough(5) && f === 0xffff) return true; // IPv4-mapped: enter the IPv4 itself
  if (zeroThrough(6)) return true; // IPv4-compatible (deprecated)
  if (a === 0x64 && b === 0xff9b) return isPrivateV4(embeddedV4); // NAT64
  if (a === 0x2002) return isPrivateV4(b * 65_536 + (h[2] ?? 0)); // 6to4
  if (a === 0x100 && b === 0 && h[2] === 0 && h[3] === 0) return true; // discard-only 100::/64
  if (a === 0x2001 && b < 0x200) return true; // IETF special-purpose 2001::/23, Teredo included
  if (a === 0x2001 && b === 0xdb8) return true; // documentation
  if ((a & 0xfe00) === 0xfc00) return true; // unique local
  if ((a & 0xffc0) === 0xfe80) return true; // link-local
  if ((a & 0xffc0) === 0xfec0) return true; // site-local (deprecated)
  if ((a & 0xff00) === 0xff00) return true; // multicast
  return false;
}

function isUnsafeHost(hostname: string): boolean {
  // Any number of trailing dots, and no empty labels (review finding).
  const host = hostname.replace(/\.+$/, "").toLowerCase();
  if (host === "" || host.includes("..")) return true;
  if (host.startsWith("[") && host.endsWith("]")) {
    const hextets = v6Hextets(host.slice(1, -1));
    return hextets === null || isPrivateV6(hextets);
  }
  const v4 = v4ToNumber(host);
  if (v4 !== null) return isPrivateV4(v4);
  // A single label (`localhost`, `metadata`, `instance-data`) is never a public name.
  if (!host.includes(".")) return true;
  return PRIVATE_SUFFIXES.some((s) => host.endsWith(s));
}

/** Why `url` can't receive requests from the deployment, or null when it can. */
export function checkOutboundUrl(url: string): UnsafeUrlReason | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "invalid";
  }
  if (parsed.protocol !== "https:") return "scheme";
  if (parsed.username !== "" || parsed.password !== "") return "credentials";
  return isUnsafeHost(parsed.hostname) ? "host" : null;
}
