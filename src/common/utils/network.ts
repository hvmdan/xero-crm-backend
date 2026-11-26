import type { LookupOptions } from 'dns';
import { lookup as dnsLookup } from 'dns/promises';
import http from 'http';
import https from 'https';
import { isIP } from 'net';

/**
 * Conservative private/reserved address detection. Used both when validating a
 * webhook URL and again at connect time, where the resolved address is pinned.
 */
export function isPrivateIp(address: string): boolean {
  const value = address.toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  const hexMapped = value.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const high = parseInt(hexMapped[1], 16);
    const low = parseInt(hexMapped[2], 16);
    const ipv4 = [high >> 8, high & 255, low >> 8, low & 255].join('.');
    return isPrivateIp(ipv4);
  }

  if (isIP(value) === 4) {
    const octets = value.split('.').map(Number);
    const [a, b] = octets;
    if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && (b === 0 || b === 2)) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 192 && b === 88) return true;
    if (a === 198 && b === 51 && octets[2] === 100) return true;
    if (a === 203 && b === 0 && octets[2] === 113) return true;
    return false;
  }

  if (isIP(value) === 6) {
    if (value === '::' || value === '::1' || value === '::ffff:0:0') return true;
    if (/^f[cd]/.test(value) || /^fe[89ab]/.test(value) || value.startsWith('ff')) return true;
    if (value.startsWith('2001:db8') || value.startsWith('100::')) return true;
    return false;
  }

  return true;
}

export function assertPublicWebhookUrl(rawUrl: string, allowPrivate = false): URL {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Webhook URL must be an http(s) URL without credentials.');
  }
  if (!allowPrivate && isPrivateIp(url.hostname)) {
    throw new Error('Webhook URL must not target private, loopback, link-local or reserved addresses.');
  }
  return url;
}

/** Resolves every address before connecting and pins the socket to a validated one. */
export function createValidatedLookup(allowPrivate: boolean) {
  return (
    hostname: string,
    options: LookupOptions,
    callback: (error: Error | null, address?: string, family?: number) => void,
  ): void => {
    void dnsLookup(hostname, { ...options, all: true })
      .then((addresses) => {
        if (!addresses.length || (!allowPrivate && addresses.some((entry) => isPrivateIp(entry.address)))) {
          callback(new Error('Webhook hostname resolves to a disallowed address.'));
          return;
        }
        callback(null, addresses[0].address, addresses[0].family);
      })
      .catch((error: Error) => callback(error));
  };
}

export interface SafePostResult {
  status: number;
  body: string;
}

/** POSTs a signed payload without following redirects, with a bounded timeout. */
export function postWebhook(
  rawUrl: string,
  options: {
    body: string;
    headers: Record<string, string>;
    allowPrivate?: boolean;
    timeoutMs?: number;
  },
): Promise<SafePostResult> {
  const url = assertPublicWebhookUrl(rawUrl, options.allowPrivate);
  const payload = Buffer.from(options.body);
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      {
        hostname: url.hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: { ...options.headers, Host: url.host, 'Content-Length': payload.length },
        lookup: createValidatedLookup(Boolean(options.allowPrivate)) as never,
        ...(url.protocol === 'https:' ? { servername: url.hostname } : {}),
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          if (body.length < 65_536) body += chunk;
        });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
      },
    );
    request.setTimeout(options.timeoutMs ?? 10_000, () => {
      request.destroy(new Error('Webhook request timed out.'));
    });
    request.on('error', reject);
    request.write(payload);
    request.end();
  });
}
