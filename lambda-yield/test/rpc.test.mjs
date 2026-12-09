// @vitest-environment node
import { ContractFunctionExecutionError, ContractFunctionRevertedError, HttpRequestError } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { isNotRegistered, makeChain } from '../lib/chain.mjs';
import { FALLBACK_RPC_URLS, SYA_ABI } from '../lib/config.mjs';
import { hostOf, makeSafeLog, makeSanitizer, parseFallbacks, REDACTED, resolveRpcUrls, sanitizeError } from '../lib/rpc.mjs';

const SECRET = 'https://eth-mainnet.example-rpc.io/v2/sk_live_DO_NOT_LEAK_123456';
const KEY = 'sk_live_DO_NOT_LEAK_123456';

describe('resolveRpcUrls', () => {
  it('SSM success puts the secret URL first, ahead of the fallbacks, and logs its hostname only', async () => {
    const logs = [];
    const getParameter = vi.fn(async () => SECRET);
    const res = await resolveRpcUrls({ getParameter, paramName: '/phoenix/phusd-yield/rpc-url', fallbacks: FALLBACK_RPC_URLS, log: (m) => logs.push(m) });
    expect(getParameter).toHaveBeenCalledWith('/phoenix/phusd-yield/rpc-url');
    expect(res.urls).toEqual([SECRET, ...FALLBACK_RPC_URLS]);
    expect(res.secret).toBe(SECRET);
    const out = logs.join('\n');
    expect(out).toContain('eth-mainnet.example-rpc.io');
    expect(out).not.toContain(KEY);
    expect(out).not.toContain('/v2/');
  });

  it('SSM failure means fallbacks only, plus a warning', async () => {
    const logs = [];
    const err = Object.assign(new Error('Parameter /phoenix/phusd-yield/rpc-url not found.'), { name: 'ParameterNotFound' });
    const res = await resolveRpcUrls({
      getParameter: async () => {
        throw err;
      },
      paramName: '/phoenix/phusd-yield/rpc-url',
      fallbacks: FALLBACK_RPC_URLS,
      log: (m) => logs.push(m),
    });
    expect(res).toEqual({ urls: FALLBACK_RPC_URLS, secret: null });
    expect(logs.some((m) => m.startsWith('WARN') && m.includes('ParameterNotFound') && m.includes('fallback'))).toBe(true);
  });

  it('an empty parameter value is treated as missing', async () => {
    const logs = [];
    const res = await resolveRpcUrls({ getParameter: async () => '  ', paramName: '/p', fallbacks: ['https://a.example'], log: (m) => logs.push(m) });
    expect(res).toEqual({ urls: ['https://a.example'], secret: null });
    expect(logs[0]).toMatch(/^WARN/);
  });

  it('fallback order is tenderly → drpc → publicnode, and RPC_URLS overrides the fallbacks only', () => {
    expect(FALLBACK_RPC_URLS.map(hostOf)).toEqual(['mainnet.gateway.tenderly.co', 'eth.drpc.org', 'ethereum-rpc.publicnode.com']);
    expect(parseFallbacks(undefined)).toEqual(FALLBACK_RPC_URLS);
    expect(parseFallbacks('')).toEqual(FALLBACK_RPC_URLS);
    expect(parseFallbacks(' https://a.example , https://b.example,')).toEqual(['https://a.example', 'https://b.example']);
  });
});

describe('secret never appears in logs or errors', () => {
  it('sanitises a real viem HttpRequestError on the log path and on the rethrow path', () => {
    const sanitize = makeSanitizer([SECRET]);
    const captured = [];
    const log = makeSafeLog((m) => captured.push(m), sanitize);
    const viemErr = new HttpRequestError({ url: SECRET, status: 429, body: { method: 'eth_getLogs' }, details: 'Too Many Requests' });
    // viem really does embed the URL: the test is meaningful.
    expect(viemErr.message).toContain(KEY);

    log(`[USDC] error at 1-2: ${viemErr.message}`);
    log(viemErr.shortMessage);
    const safe = sanitizeError(new Error('wrapped', { cause: viemErr }), sanitize);
    log(`ERROR ${safe.message}`);

    const out = captured.join('\n');
    expect(out).not.toContain(KEY);
    expect(out).not.toContain(SECRET);
    expect(out).toContain(REDACTED);
    expect(safe.message).not.toContain(KEY);
    expect(JSON.stringify(safe)).not.toContain(KEY);
    expect(safe.cause).toBeUndefined();
  });

  it('redacts the URL in its normalised and trailing-slash forms too', () => {
    const sanitize = makeSanitizer(['https://Host.Example/key123/']);
    expect(sanitize('a https://host.example/key123/ b https://Host.Example/key123 c')).toBe(`a ${REDACTED} b ${REDACTED} c`);
  });

  it('with no secret configured the sanitiser is the identity', () => {
    expect(makeSanitizer([])('https://eth.drpc.org failed')).toBe('https://eth.drpc.org failed');
  });

  it('hostOf never returns a path or query', () => {
    expect(hostOf(SECRET)).toBe('eth-mainnet.example-rpc.io');
    expect(hostOf('not a url')).toBe('<invalid-url>');
  });
});

describe('chain adapter', () => {
  const revert = (data) =>
    new ContractFunctionExecutionError(new ContractFunctionRevertedError({ abi: SYA_ABI, data, functionName: 'getYield' }), {
      abi: SYA_ABI,
      functionName: 'getYield',
      args: ['0x0000000000000000000000000000000000000001'],
    });

  it('detects the StrategyNotRegistered revert', () => {
    expect(isNotRegistered(revert('0x4f343756'))).toBe(true);
    expect(isNotRegistered(revert('0x12345678'))).toBe(false);
    expect(isNotRegistered(new Error('timeout'))).toBe(false);
  });

  it('getYield returns null for StrategyNotRegistered and rethrows anything else', async () => {
    const readContract = vi.fn();
    const chain = makeChain({ readContract });
    readContract.mockRejectedValueOnce(revert('0x4f343756'));
    await expect(chain.getYield('0x0000000000000000000000000000000000000001', 5)).resolves.toBeNull();
    readContract.mockRejectedValueOnce(new Error('timeout'));
    await expect(chain.getYield('0x0000000000000000000000000000000000000001', 5)).rejects.toThrow('timeout');
    readContract.mockResolvedValueOnce(42n);
    await expect(chain.getYield('0x0000000000000000000000000000000000000001', 5)).resolves.toBe(42n);
    expect(readContract.mock.calls.at(-1)[0]).toMatchObject({ functionName: 'getYield', blockNumber: 5n });
  });
});
