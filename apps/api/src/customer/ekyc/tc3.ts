import { createHash, createHmac } from 'crypto';

/**
 * Tencent Cloud API v3 request signing (TC3-HMAC-SHA256).
 * https://www.tencentcloud.com/document/api/1061/36934 — credential scope is <date>/<service>/tc3_request,
 * and content-type + host are the signed headers.
 */
export interface Tc3Request {
  secretId: string; secretKey: string;
  host: string; service: string; action: string; version: string; region: string;
  payload: string;
  /** Unix seconds. */
  timestamp: number;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s, 'utf8').digest();

export function tc3Headers(r: Tc3Request): Record<string, string> {
  const date = new Date(r.timestamp * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const canonicalHeaders = `content-type:${contentType}\nhost:${r.host}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, sha256(r.payload)].join('\n');
  const scope = `${date}/${r.service}/tc3_request`;
  const stringToSign = ['TC3-HMAC-SHA256', String(r.timestamp), scope, sha256(canonicalRequest)].join('\n');
  const kDate = hmac(`TC3${r.secretKey}`, date);
  const kService = hmac(kDate, r.service);
  const kSigning = hmac(kService, 'tc3_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
  return {
    Authorization: `TC3-HMAC-SHA256 Credential=${r.secretId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'Content-Type': contentType,
    Host: r.host,
    'X-TC-Action': r.action,
    'X-TC-Timestamp': String(r.timestamp),
    'X-TC-Version': r.version,
    'X-TC-Region': r.region,
  };
}
