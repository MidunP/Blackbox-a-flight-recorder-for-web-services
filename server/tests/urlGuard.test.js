import { describe, expect, it } from 'vitest';
import {
  createPinnedLookup,
  isBlockedIp,
  parseTargetUrl,
  resolveAndValidateTarget,
} from '../src/lib/urlGuard.js';

describe('isBlockedIp', () => {
  it('blocks private, loopback, link-local, CGNAT, and metadata IPv4 ranges', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
    ];
    for (const ip of blocked) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('permits public IPv4 addresses and rejects near-boundary private edges', () => {
    expect(isBlockedIp('8.8.8.8')).toBe(false);
    expect(isBlockedIp('1.1.1.1')).toBe(false);
    expect(isBlockedIp('172.15.255.255')).toBe(false);
    expect(isBlockedIp('172.32.0.1')).toBe(false);
    expect(isBlockedIp('100.63.255.255')).toBe(false);
    expect(isBlockedIp('100.128.0.1')).toBe(false);
    expect(isBlockedIp('192.169.0.1')).toBe(false);
  });

  it('blocks IPv6 loopback, ULA, link-local, zone IDs, and IPv4-mapped private addresses', () => {
    const blocked = [
      '::',
      '::1',
      '[::1]',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fe80::1%eth0',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '64:ff9b::10.0.0.1',
    ];
    for (const ip of blocked) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedIp('::ffff:8.8.8.8')).toBe(false);
  });
});

describe('parseTargetUrl', () => {
  it('accepts valid http and https URLs', () => {
    expect(parseTargetUrl('https://api.example.com/health').hostname).toBe('api.example.com');
    expect(parseTargetUrl('http://example.com:8080/status').port).toBe('8080');
  });

  it('rejects non-http protocols, malformed URLs, and embedded credentials', () => {
    expect(() => parseTargetUrl('not-a-url')).toThrow();
    expect(() => parseTargetUrl('file:///etc/passwd')).toThrow();
    expect(() => parseTargetUrl('ftp://example.com/file')).toThrow();
    expect(() => parseTargetUrl('https://user:pass@example.com/health')).toThrow();
  });
});

describe('resolveAndValidateTarget', () => {
  it('blocks DNS records that resolve to private or split-record internal IPs', async () => {
    const splitDnsLookup = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ];

    await expect(
      resolveAndValidateTarget('https://rebind.example.com/health', {
        allowPrivateTargets: false,
        lookupFn: splitDnsLookup,
      }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED', statusCode: 400 });
  });

  it('returns pinned public IP and supports both single and autoSelectFamily lookup modes', async () => {
    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    const resolved = await resolveAndValidateTarget('https://example.com/health', {
      allowPrivateTargets: false,
      lookupFn: publicLookup,
    });

    expect(resolved.address).toBe('93.184.216.34');
    expect(resolved.family).toBe(4);

    const pinned = createPinnedLookup(resolved.address, resolved.family);
    const single = await new Promise((resolve) =>
      pinned('example.com', (err, addr, fam) => resolve({ err, addr, fam })),
    );
    expect(single).toEqual({ err: null, addr: '93.184.216.34', fam: 4 });

    const all = await new Promise((resolve) =>
      pinned('example.com', { all: true }, (err, list) => resolve({ err, list })),
    );
    expect(all).toEqual({ err: null, list: [{ address: '93.184.216.34', family: 4 }] });
  });

  it('permits loopback and private addresses only when allowPrivateTargets is true', async () => {
    await expect(
      resolveAndValidateTarget('http://127.0.0.1:4000/health', { allowPrivateTargets: false }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    const allowed = await resolveAndValidateTarget('http://127.0.0.1:4000/health', {
      allowPrivateTargets: true,
    });
    expect(allowed.address).toBe('127.0.0.1');
    expect(allowed.family).toBe(4);
  });
});
