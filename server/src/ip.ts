import { BlockList, isIP } from 'node:net';

/** "::ffff:10.1.2.3" (IPv4 on a dual-stack socket) is the same client as "10.1.2.3". */
export function normalizeIp(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  return mapped ? mapped[1] : ip;
}

/** Validates "10.0.0.0/8", "192.168.1.5", "2001:db8::/32" and builds a matcher. Throws on the first invalid entry. */
export function parseRanges(ranges: string[]): BlockList {
  const list = new BlockList();
  for (const raw of ranges) {
    const entry = raw.trim();
    const [addr, prefixText, extra] = entry.split('/');
    const version = isIP(addr ?? '');
    if (!version || extra !== undefined) throw new Error(`Ungültiger IP-Bereich: ${entry}`);
    const type = version === 4 ? 'ipv4' : 'ipv6';
    const max = version === 4 ? 32 : 128;
    const prefix = prefixText === undefined ? max : Number(prefixText);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > max || (prefixText !== undefined && !/^\d+$/.test(prefixText))) {
      throw new Error(`Ungültiger IP-Bereich: ${entry}`);
    }
    list.addSubnet(addr, prefix, type);
  }
  return list;
}

/** Empty list = no restriction. */
export function ipAllowed(ranges: string[], ip: string): boolean {
  if (ranges.length === 0) return true;
  const addr = normalizeIp(ip);
  const version = isIP(addr);
  if (!version) return false;
  return parseRanges(ranges).check(addr, version === 4 ? 'ipv4' : 'ipv6');
}

/** True when the IP lies in one of the ranges. Empty list = false. */
export function ipInRanges(ranges: string[], ip: string): boolean {
  return ranges.length > 0 && ipAllowed(ranges, ip);
}

/** Visibility of a category or link: in includeRanges (when set) and not in excludeRanges. */
export function visibleFor(item: { includeRanges: string[]; excludeRanges: string[] }, ip: string): boolean {
  return ipAllowed(item.includeRanges, ip) && !ipInRanges(item.excludeRanges, ip);
}
