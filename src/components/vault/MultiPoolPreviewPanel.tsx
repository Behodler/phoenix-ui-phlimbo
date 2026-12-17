import { formatUnits } from 'viem';
import { useContractAddresses } from '../../contexts/ContractAddressContext';
import { useUniboostAutofill, type UseUniboostAutofillResult } from '../../hooks/useUniboostAutofill';
import {
  useWbtcAccumulatorPreview,
  WBTC_BUY_MIN_USDC,
  WBTC_BUY_TOLERANCE_BPS,
} from '../../hooks/useWbtcAccumulatorPreview';
import { formatTokenAmount2dp } from '../../lib/formatTokenAmount2dp';
import { fmtLp } from '../../lib/fmtLp';
import { liveAddress } from '../../lib/liveAddress';
import { TOL_PCT_LABEL } from '../../lib/uniboostPoolMath';

// The three Uniboost dispatchers in the multipool batch, keyed to ContractAddresses.
export const UNIBOOST_ROWS = [
  { label: 'EYE', addressKey: 'UniboostEYE' },
  { label: 'SCX', addressKey: 'UniboostSCX' },
  { label: 'FLX', addressKey: 'UniboostFLX' },
] as const;

type UniboostLabel = (typeof UNIBOOST_ROWS)[number]['label'];

const USDC_DECIMALS = 6;
const WBTC_DECIMALS = 8;

const VALUE = 'font-mono text-foreground';
const MUTED = 'font-mono text-muted-foreground';
const WAITING = 'font-mono font-semibold text-accent';

const fmtWbtc = (raw: bigint): string => formatUnits(raw, WBTC_DECIMALS);

const BTC_TOL_LABEL = `${Number(WBTC_BUY_TOLERANCE_BPS) / 100}%`;
const BTC_MIN_LABEL = `${formatTokenAmount2dp(WBTC_BUY_MIN_USDC, USDC_DECIMALS)} USDC`;

/** Full-precision decimal for floors (e.g. "0.00123456"), trailing zeros trimmed. */
const fmtExact = (value: string): string => (value.includes('.') ? value.replace(/\.?0+$/, '') : value);

/**
 * Admin-only, read-only preview of the phStaging2 `uniboost:multipool:*` batch
 * (MultiPoolerV2): one row per Uniboost dispatcher plus the Bitcoin Buildup buy
 * row. The owner runs the script (alone, or as the last step of
 * `pool-and-buyback:*`), which quotes its own floors and records the tx in the
 * tax ledger, so this panel has no inputs or buttons. It flags funds waiting
 * per row and in total, and shows floors at the script's default tolerance.
 */
export default function MultiPoolPreviewPanel() {
  const { addresses } = useContractAddresses();

  // One hook per dispatcher, unrolled (never in a loop) to keep hook order stable.
  const eye = useUniboostAutofill(addresses?.UniboostEYE as `0x${string}` | undefined);
  const scx = useUniboostAutofill(addresses?.UniboostSCX as `0x${string}` | undefined);
  const flx = useUniboostAutofill(addresses?.UniboostFLX as `0x${string}` | undefined);
  const rows: Record<UniboostLabel, UseUniboostAutofillResult> = { EYE: eye, SCX: scx, FLX: flx };

  const btc = useWbtcAccumulatorPreview();
  const usdc = liveAddress(addresses?.USDC)?.toLowerCase();

  // Panel-level total of USDC waiting across every row. Only USDC-prime rows are
  // summed (every live Uniboost is USDC-prime); anything else shows on its row.
  let totalUsdcWaiting = 0n;
  let actionable = false;
  for (const { label } of UNIBOOST_ROWS) {
    const r = rows[label];
    if (typeof r.primeBal !== 'bigint' || r.primeBal === 0n) continue;
    actionable = true;
    if (usdc && r.primeToken?.toLowerCase() === usdc) totalUsdcWaiting += r.primeBal;
  }
  if (btc.active && typeof btc.usdcBalance === 'bigint' && btc.usdcBalance > 0n) {
    totalUsdcWaiting += btc.usdcBalance;
    if (!btc.belowThreshold) actionable = true;
  }

  const refreshAll = () => {
    eye.refetch();
    scx.refetch();
    flx.refetch();
    btc.refetch();
  };

  return (
    <div className="bg-card border border-border rounded-lg p-4 mb-6">
      <h3 className="text-sm font-semibold text-foreground mb-3">Uniboost + Bitcoin Buildup — Multipool Preview</h3>

      <div data-testid="multipool-waiting-summary" className="mb-3 rounded-md border border-border px-3 py-2 text-sm">
        {totalUsdcWaiting > 0n || actionable ? (
          <span className="text-foreground">
            <span className={'text-base ' + WAITING}>{formatTokenAmount2dp(totalUsdcWaiting, USDC_DECIMALS)} USDC</span>{' '}
            waiting across the rows below
            {actionable ? (
              <>
                {' '}— run <code>uniboost:multipool:broadcast</code> (or <code>pool-and-buyback:broadcast</code>) in
                phStaging2.
              </>
            ) : (
              <> — all below the Bitcoin Buildup threshold; the script would skip it.</>
            )}
          </span>
        ) : (
          <span className={MUTED}>Nothing waiting to be pooled</span>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground border-b border-border">
              <th className="py-2 pr-2 font-medium">Row</th>
              <th className="py-2 px-2 font-medium">Waiting</th>
              <th className="py-2 px-2 font-medium">minPairOut</th>
              <th className="py-2 px-2 font-medium">minTargetOut</th>
              <th className="py-2 pl-2 font-medium">minLP</th>
            </tr>
          </thead>
          <tbody>
            {UNIBOOST_ROWS.map(({ label, addressKey }) => {
              const missing = !liveAddress(addresses?.[addressKey]);
              const r = rows[label];
              const s = r.suggestion;
              let waiting;
              if (missing) waiting = <span className="text-[11px] text-red-500">address missing</span>;
              else if (r.primeBal === undefined) waiting = <span className={MUTED}>…</span>;
              else if (r.primeBal === 0n) waiting = <span className={MUTED}>Nothing waiting</span>;
              else
                waiting = (
                  <span className={WAITING}>
                    {formatTokenAmount2dp(r.primeBal, r.decimals.amountIn)} {r.primeSymbol ?? ''}
                  </span>
                );
              return (
                <tr key={label} data-testid={`multipool-row-${label}`} className="border-b border-border">
                  <td className="py-2 pr-2 font-mono text-foreground">{label}</td>
                  <td className="py-2 px-2">{waiting}</td>
                  <td className={'py-2 px-2 ' + (s ? VALUE : MUTED)}>{s ? fmtExact(s.minPairOut) : '—'}</td>
                  <td className={'py-2 px-2 ' + (s ? VALUE : MUTED)}>{s ? fmtExact(s.minTargetOut) : '—'}</td>
                  <td className={'py-2 pl-2 ' + (s ? VALUE : MUTED)}>{s ? fmtExact(s.minLP) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bitcoin Buildup buy row: USDC -> WBTC on Uniswap V3, WBTC stays on the accumulator. */}
      <div data-testid="multipool-row-BTC" className="mt-4 pt-4 border-t border-border space-y-2 text-sm">
        <div className="text-xs font-medium text-muted-foreground">Bitcoin Buildup — WBTC buy</div>
        {!btc.active ? (
          <p className={MUTED}>Unavailable — UsdcToWbtcAccumulator is not deployed on this chain.</p>
        ) : (
          <>
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">USDC waiting (accumulator):</span>
              {btc.usdcBalance === undefined ? (
                <span className={MUTED}>{btc.isError ? 'Unavailable' : '…'}</span>
              ) : btc.usdcBalance === 0n ? (
                <span className={MUTED}>Nothing waiting</span>
              ) : (
                <span className={WAITING}>{formatTokenAmount2dp(btc.usdcBalance, USDC_DECIMALS)} USDC</span>
              )}
            </div>
            {btc.belowThreshold && (
              <p data-testid="btc-below-threshold" className="text-xs text-muted-foreground">
                Below the {BTC_MIN_LABEL} threshold — the script will skip it.
              </p>
            )}
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Quoted WBTC out (Uniswap V3):</span>
              <span data-testid="btc-quote" className={btc.quotedWbtc !== undefined ? VALUE : MUTED}>
                {!btc.quoterLive || btc.quoteError
                  ? 'Unavailable'
                  : btc.quotedWbtc !== undefined
                    ? `${fmtExact(fmtWbtc(btc.quotedWbtc))} WBTC`
                    : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">minWbtcOut ({BTC_TOL_LABEL}, script default):</span>
              <span className={btc.minWbtcOut !== undefined ? VALUE : MUTED}>
                {btc.minWbtcOut !== undefined && btc.quoterLive && !btc.quoteError
                  ? `${fmtExact(fmtWbtc(btc.minWbtcOut))} WBTC`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">WBTC accumulated:</span>
              <span className={VALUE}>
                {btc.wbtcAccumulated === undefined ? '—' : `${fmtExact(fmtWbtc(btc.wbtcAccumulated))} WBTC`}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Protocol-owned LP: each pool() mints the target UniV2 pair's LP to its dispatcher. */}
      <div className="mt-4 pt-4 border-t border-border">
        <div className="text-xs font-medium text-muted-foreground mb-2">Protocol-owned LP</div>
        <div className="space-y-1">
          {UNIBOOST_ROWS.map(({ label, addressKey }) => {
            const missing = !liveAddress(addresses?.[addressKey]);
            const lpOwned = rows[label].lpOwned;
            return (
              <div key={label} className="flex justify-between items-center text-sm">
                <span className="font-mono text-muted-foreground">{label}</span>
                <span className="font-mono text-foreground">
                  {missing ? (
                    <span className="text-muted-foreground">—</span>
                  ) : lpOwned === undefined ? (
                    <span className="text-muted-foreground">…</span>
                  ) : (
                    <>
                      {fmtLp(lpOwned)} <span className="text-muted-foreground">LP</span>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-border">
        <button type="button" onClick={refreshAll} className="text-xs text-accent hover:text-accent/80 underline">
          Refresh
        </button>
      </div>
      <p className="text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
        <strong>Note:</strong> Read-only. Pool from phStaging2 with <code>uniboost:multipool:broadcast</code> (also the
        last step of <code>pool-and-buyback:broadcast</code>): one MultiPoolerV2 tx pools every Uniboost with funds
        waiting and buys WBTC with the Bitcoin Buildup accumulator's USDC, quoting its own floors and recording the
        tx in the tax ledger. Floors here are previews at {TOL_PCT_LABEL} (Uniboost, worst-case per leg) and{' '}
        {BTC_TOL_LABEL} (Bitcoin Buildup), the script's default tolerance. The script skips a Bitcoin Buildup balance
        below {BTC_MIN_LABEL}.
      </p>
    </div>
  );
}
