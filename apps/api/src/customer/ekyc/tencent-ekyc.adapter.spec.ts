import { ProviderUnavailableError } from '@whitebank/contracts';
import { TencentEkycAdapter, TencentEkycError, tencentEkycConfig } from './tencent-ekyc.adapter';
import { tc3Headers } from './tc3';
import { providerProblem } from '../customer.service';

const cfg = { secretId: 'AKIDtest', secretKey: 'secret', region: 'ap-singapore', idCardType: 'InternationalIDPassport' };
const reply = (body: unknown, status = 200) => jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('tc3Headers', () => {
  it('signs with the faceid service scope and the documented headers', () => {
    const h = tc3Headers({ ...cfg, host: 'faceid.intl.tencentcloudapi.com', service: 'faceid', action: 'GetWebVerificationResultIntl', version: '2018-03-01', payload: '{}', timestamp: 1764547200 });
    expect(h.Authorization).toMatch(/^TC3-HMAC-SHA256 Credential=AKIDtest\/2025-12-01\/faceid\/tc3_request, SignedHeaders=content-type;host, Signature=[0-9a-f]{64}$/);
    expect(h).toMatchObject({ 'X-TC-Action': 'GetWebVerificationResultIntl', 'X-TC-Version': '2018-03-01', 'X-TC-Region': 'ap-singapore', 'X-TC-Timestamp': '1764547200' });
  });
  it('changes the signature when the payload changes', () => {
    const base = { ...cfg, host: 'h', service: 'faceid', action: 'A', version: 'v', timestamp: 1 };
    expect(tc3Headers({ ...base, payload: 'a' }).Authorization).not.toBe(tc3Headers({ ...base, payload: 'b' }).Authorization);
  });
});

describe('tencentEkycConfig', () => {
  const keys = { TENCENT_SECRET_ID: 'x', TENCENT_SECRET_KEY: 'y' };
  it('is opt-in: null unless EKYC_PROVIDER=tencent, even with keys set', () => {
    expect(tencentEkycConfig({})).toBeNull();
    expect(tencentEkycConfig(keys)).toBeNull();
    expect(tencentEkycConfig({ ...keys, EKYC_PROVIDER: 'simulated' })).toBeNull();
  });
  it('needs both credentials and defaults the region and ID document', () => {
    expect(tencentEkycConfig({ EKYC_PROVIDER: 'tencent', TENCENT_SECRET_ID: 'x' })).toBeNull();
    expect(tencentEkycConfig({ ...keys, EKYC_PROVIDER: 'Tencent' })).toMatchObject({ region: 'ap-singapore', idCardType: 'InternationalIDPassport' });
    expect(tencentEkycConfig({ ...keys, EKYC_PROVIDER: 'tencent', TENCENT_EKYC_ID_CARD_TYPE: 'PhilippinesUMID' })?.idCardType).toBe('PhilippinesUMID');
  });
});

describe('TencentEkycAdapter', () => {
  it('starts a web session with OCR + liveness + face match and returns the token and URL', async () => {
    const http = reply({ Response: { BizToken: 'tok', VerificationURL: 'https://sg.faceid.qq.com/x', RequestId: 'r' } });
    const s = await new TencentEkycAdapter({ ...cfg, ruleId: '7' }, http).start({ applicantId: 'a', redirectUrl: 'https://api/x', extra: 'acct' });
    expect(s).toEqual({ bizToken: 'tok', verificationUrl: 'https://sg.faceid.qq.com/x', source: 'TENCENT_EKYC' });
    const [url, init] = http.mock.calls[0];
    expect(url).toBe('https://faceid.intl.tencentcloudapi.com/');
    expect(JSON.parse(init.body)).toEqual({ RedirectURL: 'https://api/x', Extra: 'acct', Config: { CheckMode: 1, IDCardType: 'InternationalIDPassport' }, RuleId: '7' });
    expect(init.headers['X-TC-Action']).toBe('ApplyWebVerificationBizTokenIntl');
  });

  it('maps a pass, a failure and an unfinished session', async () => {
    const pass = await new TencentEkycAdapter(cfg, reply({ Response: { ErrorCode: 0, ErrorMsg: 'ok', VerificationDetailList: [{ Similarity: 60 }, { Similarity: 88.5 }], OCRResult: [{ IsPass: true }], VideoBase64: 'xx' } })).result('tok');
    expect(pass).toEqual({ pending: false, passed: true, errorCode: 0, errorMessage: 'ok', similarity: 88.5, documentPassed: true, attempts: 2, source: 'TENCENT_EKYC' });
    const fail = await new TencentEkycAdapter(cfg, reply({ Response: { ErrorCode: 1001, ErrorMsg: 'mismatch' } })).result('tok');
    expect(fail).toMatchObject({ passed: false, pending: false, errorCode: 1001, similarity: null, documentPassed: null });
    const pending = await new TencentEkycAdapter(cfg, reply({ Response: { ErrorCode: null, ErrorMsg: null } })).result('tok');
    expect(pending.pending).toBe(true);
  });

  it('raises Tencent API errors and treats network failures as an outage', async () => {
    await expect(new TencentEkycAdapter(cfg, reply({ Response: { Error: { Code: 'AuthFailure.SignatureFailure', Message: 'bad' } } })).result('t')).rejects.toBeInstanceOf(TencentEkycError);
    await expect(new TencentEkycAdapter(cfg, jest.fn().mockRejectedValue(new TypeError('fetch failed'))).result('t')).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(new TencentEkycAdapter(cfg, reply({}, 500)).result('t')).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});

describe('providerProblem', () => {
  it('adds the Tencent error code and a short message only in demo mode', () => {
    const e = new TencentEkycError('InvalidParameterValue', 'IDCardType is required');
    expect((providerProblem(e, true) as Error).message).toMatch(/\(Tencent: InvalidParameterValue: IDCardType is required\)$/);
    expect((providerProblem(new TencentEkycError('X', 'y'.repeat(500)), true) as Error).message.length).toBeLessThan(330);
    expect((providerProblem(e, false) as Error).message).not.toContain('Tencent');
    expect((providerProblem(e, false) as Error).message).not.toContain('IDCardType');
    expect((providerProblem(new ProviderUnavailableError('ekyc', 'timeout'), true) as Error).message).toContain('(ekyc timeout)');
  });
});
