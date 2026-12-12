import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from './errors.js';

/**
 * Strips brackets from an IPv6 URL hostname (e.g. "[::1]" -> "::1").
 * @param {string} hostname
 * @returns {string}
 */
export function normalizeHostname(hostname) {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

/**
 * Converts a dotted IPv4 address string into an unsigned 32-bit integer.
 * @param {string} ip
 * @returns {number | null}
 */
function ipv4ToUint32(ip) {
  if (net.isIPv4(ip) === false) {
    return null;
  }
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/**
 * Checks whether a 32-bit unsigned IPv4 integer belongs to a private, loopback,
 * link-local, carrier-grade NAT, multicast, or reserved network.
 * @param {number} n
 * @returns {boolean}
 */
function isBlockedIpv4Number(n) {
  return (
    n >>> 24 === 0 || // 0.0.0.0/8 ("this network")
    n >>> 24 === 10 || // 10.0.0.0/8 (RFC 1918)
    n >>> 22 === ((100 << 2) | 1) || // 100.64.0.0/10 (CGNAT)
    n >>> 24 === 127 || // 127.0.0.0/8 (loopback)
    n >>> 16 === ((169 << 8) | 254) || // 169.254.0.0/16 (link-local / cloud metadata)
    n >>> 20 === ((172 << 4) | 1) || // 172.16.0.0/12 (RFC 1918)
    n >>> 8 === 192 << 16 || // 192.0.0.0/24 (IETF protocol)
    n >>> 8 === ((192 << 16) | 2) || // 192.0.2.0/24 (TEST-NET-1)
    n >>> 16 === ((192 << 8) | 168) || // 192.168.0.0/16 (RFC 1918)
    n >>> 17 === ((198 << 7) | 9) || // 198.18.0.0/15 (benchmark)
    n >>> 8 === ((198 << 16) | (51 << 8) | 100) || // 198.51.100.0/24 (TEST-NET-2)
    n >>> 8 === ((203 << 16) | 113) || // 203.0.113.0/24 (TEST-NET-3)
    n >>> 28 >= 14 // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved/broadcast)
  );
}

/**
 * Parses an IPv6 address (with optional trailing IPv4 form) into a 128-bit BigInt.
 * Rejects addresses with zone IDs by returning null (treated as blocked).
 * @param {string} ip
 * @returns {bigint | null}
 */
function ipv6ToBigInt(ip) {
  if (ip.includes('%') || net.isIPv6(ip) === false) {
    return null;
  }

  let normalized = ip.toLowerCase();
  const lastColon = normalized.lastIndexOf(':');
  const tail = normalized.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = ipv4ToUint32(tail);
    if (v4 === null) {
      return null;
    }
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) {
    return null;
  }
  if (missing < 0) {
    return null;
  }

  const groups = [...left, ...Array(missing).fill('0'), ...right];
  let result = 0n;
  for (const group of groups) {
    result = (result << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return result;
}

/**
 * Returns true if the IP (IPv4 or IPv6, including IPv4-mapped IPv6) is private,
 * loopback, link-local, or otherwise non-publicly routable.
 * @param {string} rawIp
 * @returns {boolean}
 */
export function isBlockedIp(rawIp) {
  const ip = normalizeHostname(rawIp.trim());
  const family = net.isIP(ip);
  if (family === 4) {
    const num = ipv4ToUint32(ip);
    return num === null || isBlockedIpv4Number(num);
  }
  if (family === 6) {
    const val = ipv6ToBigInt(ip);
    if (val === null) {
      return true;
    }
    if (val === 0n || val === 1n) {
      return true;
    }
    // IPv4-mapped IPv6 (::ffff:0:0/96)
    if (val >> 32n === 0xffffn) {
      return isBlockedIpv4Number(Number(val & 0xffffffffn));
    }
    // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
    if (val >> 32n === 0x0064ff9b_0000_0000_0000_0000n) {
      return isBlockedIpv4Number(Number(val & 0xffffffffn));
    }
    if (val >> 80n === 0x0064ff9b_0001n) {
      return true;
    }
    // Discard-only 100::/64
    if (val >> 64n === 0x0100000000000000n) {
      return true;
    }
    // Unique local fc00::/7
    if (val >> 121n === 0x7en) {
      return true;
    }
    // Link-local fe80::/10
    if (val >> 118n === 0x3fan) {
      return true;
    }
    // Deprecated site-local fec0::/10
    if (val >> 118n === 0x3fbn) {
      return true;
    }
    // Multicast ff00::/8
    if (val >> 120n === 0xffn) {
      return true;
    }
    return false;
  }
  return true;
}

/**
 * Parses and validates syntax and protocol of a monitored target URL.
 * @param {string} rawUrl
 * @returns {URL}
 */
export function parseTargetUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AppError(
      400,
      'INVALID_URL',
      'Enter a full address, such as https://api.example.com/health',
    );
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError(400, 'INVALID_URL', 'Only http and https target URLs are allowed');
  }

  if (url.username || url.password) {
    throw new AppError(400, 'INVALID_URL', 'Target URL must not contain embedded credentials');
  }

  if (!url.hostname) {
    throw new AppError(
      400,
      'INVALID_URL',
      'Enter a full address, such as https://api.example.com/health',
    );
  }

  return url;
}

/**
 * Resolves the target hostname and validates every returned address against SSRF rules.
 * Returns the pinned IP address and family to prevent DNS rebinding on connect.
 * @param {string} rawUrl
 * @param {{ allowPrivateTargets?: boolean, lookupFn?: typeof dns.lookup }} [options]
 * @returns {Promise<{ url: URL, address: string, family: 4 | 6 }>}
 */
export async function resolveAndValidateTarget(rawUrl, options = {}) {
  const { allowPrivateTargets = false, lookupFn = dns.lookup } = options;
  const url = parseTargetUrl(rawUrl);
  const host = normalizeHostname(url.hostname);

  const literalFamily = net.isIP(host);
  if (literalFamily === 4 || literalFamily === 6) {
    if (!allowPrivateTargets && isBlockedIp(host)) {
      throw new AppError(400, 'SSRF_BLOCKED', 'Target IP address is not permitted');
    }
    return { url, address: host, family: literalFamily };
  }

  let records;
  try {
    records = await lookupFn(host, { all: true, verbatim: true });
  } catch {
    throw new AppError(400, 'DNS_LOOKUP_FAILED', `Could not resolve hostname: ${host}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new AppError(400, 'DNS_LOOKUP_FAILED', `Could not resolve hostname: ${host}`);
  }

  for (const record of records) {
    if (!allowPrivateTargets && isBlockedIp(record.address)) {
      throw new AppError(400, 'SSRF_BLOCKED', 'Target hostname resolves to a restricted address');
    }
  }

  const chosen = records[0];
  return {
    url,
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

/**
 * Creates a Node net/http lookup callback pinned to the already-validated IP address.
 * Supports both single-address callbacks and Node 20+ autoSelectFamily `{ all: true }` calls.
 * @param {string} address
 * @param {4 | 6} family
 * @returns {(hostname: string, options: unknown, callback?: Function) => void}
 */
export function createPinnedLookup(address, family) {
  return (_hostname, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' || !options ? {} : options;
    if (opts.all) {
      cb(null, [{ address, family }]);
      return;
    }
    cb(null, address, family);
  };
}
