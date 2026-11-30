import { Injectable, Logger } from '@nestjs/common';
import {
  IdentityVerificationPort, IdentityVerificationResult, IdentityVerificationSession, IdentityVerificationStart, ProviderUnavailableError,
} from '@whitebank/contracts';
import { tc3Headers } from './tc3';

const HOST = 'faceid.intl.tencentcloudapi.com';
const VERSION = '2018-03-01';
const TIMEOUT_MS = 15_000;

/** ID document Tencent asks the borrower to scan when none is configured (accepted for any nationality). */
export const DEFAULT_ID_CARD_TYPE = 'InternationalIDPassport';

export interface TencentEkycConfig { secretId: string; secretKey: string; region: string; ruleId?: string; idCardType: string }

/**
 * Reads the Tencent eKYC settings from the environment. Tencent is opt-in: null (so the simulated eKYC is used)
 * unless EKYC_PROVIDER=tencent and both credentials are set. Keys can stay configured while Tencent is switched off.
 */
export function tencentEkycConfig(env: NodeJS.ProcessEnv = process.env): TencentEkycConfig | null {
  if (env.EKYC_PROVIDER?.trim().toLowerCase() !== 'tencent') return null;
  const secretId = env.TENCENT_SECRET_ID?.trim();
  const secretKey = env.TENCENT_SECRET_KEY?.trim();
  if (!secretId || !secretKey) return null;
  return {
    secretId, secretKey, region: env.TENCENT_EKYC_REGION?.trim() || 'ap-singapore',
    ruleId: env.TENCENT_EKYC_RULE_ID?.trim() || undefined, idCardType: env.TENCENT_EKYC_ID_CARD_TYPE?.trim() || DEFAULT_ID_CARD_TYPE,
  };
}

type TencentError = { Code: string; Message: string };
type ApplyResponse = { BizToken: string; VerificationURL?: string; VerificationUrl?: string; Error?: TencentError };
type ResultResponse = {
  ErrorCode: number | null; ErrorMsg: string | null; Error?: TencentError;
  VerificationDetailList?: Array<{ Similarity?: number | null }> | null;
  OCRResult?: Array<{ IsPass?: boolean | null }> | null;
};

/**
 * Tencent Cloud eKYC, web flow (ApplyWebVerificationBizTokenIntl → hosted page → GetWebVerificationResultIntl).
 * Only the outcome, the face-match score and whether the document check passed are kept; the selfie video,
 * photos and card images Tencent returns are never stored or logged.
 */
@Injectable()
export class TencentEkycAdapter implements IdentityVerificationPort {
  private readonly log = new Logger('TencentEkyc');
  constructor(private readonly cfg: TencentEkycConfig, private readonly http: typeof fetch = fetch) {}

  async start(req: IdentityVerificationStart): Promise<IdentityVerificationSession> {
    const body: Record<string, unknown> = {
      RedirectURL: req.redirectUrl, Extra: req.extra,
      // 1 = document OCR + liveness + face comparison against the document photo; Tencent requires the document type.
      Config: { CheckMode: 1, IDCardType: this.cfg.idCardType },
      ...(this.cfg.ruleId ? { RuleId: this.cfg.ruleId } : {}),
    };
    const r = await this.call<ApplyResponse>('ApplyWebVerificationBizTokenIntl', body);
    const url = r.VerificationURL ?? r.VerificationUrl;
    if (!r.BizToken || !url) throw new ProviderUnavailableError('ekyc', 'outage');
    return { bizToken: r.BizToken, verificationUrl: url, source: 'TENCENT_EKYC' };
  }

  async result(bizToken: string): Promise<IdentityVerificationResult> {
    const r = await this.call<ResultResponse>('GetWebVerificationResultIntl', { BizToken: bizToken });
    const attempts = r.VerificationDetailList ?? [];
    const last = attempts.at(-1);
    const ocr = r.OCRResult?.[0];
    return {
      // No final code yet means the borrower hasn't finished on Tencent's page.
      pending: r.ErrorCode === null || r.ErrorCode === undefined,
      passed: r.ErrorCode === 0,
      errorCode: r.ErrorCode ?? null,
      errorMessage: r.ErrorMsg ?? null,
      similarity: typeof last?.Similarity === 'number' ? last.Similarity : null,
      documentPassed: typeof ocr?.IsPass === 'boolean' ? ocr.IsPass : null,
      attempts: attempts.length,
      source: 'TENCENT_EKYC',
    };
  }

  private async call<T extends { Error?: TencentError }>(action: string, body: Record<string, unknown>): Promise<T> {
    const payload = JSON.stringify(body);
    const headers = tc3Headers({
      secretId: this.cfg.secretId, secretKey: this.cfg.secretKey, host: HOST, service: 'faceid',
      action, version: VERSION, region: this.cfg.region, payload, timestamp: Math.floor(Date.now() / 1000),
    });
    let res: Response;
    try {
      res = await this.http(`https://${HOST}/`, { method: 'POST', headers, body: payload, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw new ProviderUnavailableError('ekyc', (e as Error).name === 'TimeoutError' ? 'timeout' : 'outage');
    }
    const json = (await res.json().catch(() => null)) as { Response?: T } | null;
    const out = json?.Response;
    if (!res.ok || !out) throw new ProviderUnavailableError('ekyc', 'outage');
    if (out.Error) {
      // Codes only: Tencent's message can echo request details.
      this.log.warn(`${action} failed: ${out.Error.Code}`);
      throw new TencentEkycError(out.Error.Code, out.Error.Message);
    }
    return out;
  }
}

/** A request Tencent rejected (bad credentials, expired token, invalid parameter). */
export class TencentEkycError extends Error {
  constructor(public readonly code: string, public readonly detail: string) { super(`Tencent eKYC: ${code} — ${detail}`); }
}
