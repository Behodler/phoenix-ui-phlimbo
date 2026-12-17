import { erc20Abi } from 'viem';
import { useReadContract, useReadContracts } from 'wagmi';
import { uniPoolerV2Abi } from '@behodler/phase2-wagmi-hooks';
import { useContractAddresses } from '../../contexts/ContractAddressContext';
import { usePolling } from '../../contexts/PollingContext';
import { liveAddress } from '../../lib/liveAddress';
import { formatTokenAmount2dp } from '../../lib/formatTokenAmount2dp';
import { fmtLp } from '../../lib/fmtLp';

/** Same 12 s heartbeat as the other admin read-only panels, gated on real-time updates. */
const UNIPOOLER_REFRESH_INTERVAL_MS = 12_000;

const VALUE = 'text-sm font-mono text-foreground';
const MUTED = 'text-sm font-mono text-muted-foreground';
const WAITING = 'text-base font-mono font-semibold text-accent';

/**
 * Admin-only, read-only view of the live index-4 UniPoolerV2 dispatcher. The
 * owner pools it with phStaging2's `unipooler:pool:quoted:*` (or the
 * `pool-and-buyback:*` chain), which records each tx in the tax ledger, so this
 * panel has no inputs or buttons: it shows what is waiting and what the pool
 * would produce (`quotePool`).
 */
export default function UniPoolerPendingPanel() {
  const { addresses } = useContractAddresses();
  const { isPollingEnabled } = usePolling();
  const refetchInterval = isPollingEnabled ? UNIPOOLER_REFRESH_INTERVAL_MS : false;

  const uniPooler = liveAddress(addresses?.UniPooler);
  const susds = liveAddress(addresses?.SUSDS);
  const usds = liveAddress(addresses?.USDS);
  const deployed = !!uniPooler;

  const stats = useReadContracts({
    contracts: [
      { address: susds, abi: erc20Abi, functionName: 'balanceOf', args: uniPooler ? [uniPooler] : undefined },
      // Raw USDS parked by a skipped PSM donation (DonationSkipped); the next dispatch re-sweeps it.
      { address: usds, abi: erc20Abi, functionName: 'balanceOf', args: uniPooler ? [uniPooler] : undefined },
      { address: uniPooler, abi: uniPoolerV2Abi, functionName: 'paused' },
      { address: uniPooler, abi: uniPoolerV2Abi, functionName: 'batchDonationSize' },
      { address: uniPooler, abi: uniPoolerV2Abi, functionName: 'pair' },
    ],
    allowFailure: false,
    query: { enabled: deployed && !!susds && !!usds, refetchInterval },
  });

  const [susdsBalance, parkedUsds, paused, batchDonationSize, pairAddress] = (stats.data ?? []) as readonly [
    bigint | undefined,
    bigint | undefined,
    boolean | undefined,
    bigint | undefined,
    `0x${string}` | undefined,
  ];
  const pair = liveAddress(pairAddress);

  const lpRead = useReadContract({
    address: pair,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: uniPooler ? [uniPooler] : undefined,
    query: { enabled: deployed && !!pair, refetchInterval },
  });
  const lpBalance = typeof lpRead.data === 'bigint' ? lpRead.data : undefined;

  // quotePool reverts on a zero amount, so only quote once something is waiting.
  const quoteEnabled = deployed && typeof susdsBalance === 'bigint' && susdsBalance > 0n;
  const quoteRead = useReadContract({
    address: uniPooler,
    abi: uniPoolerV2Abi,
    functionName: 'quotePool',
    args: typeof susdsBalance === 'bigint' ? [susdsBalance] : undefined,
    query: { enabled: quoteEnabled, refetchInterval },
  });
  const quote = quoteEnabled && quoteRead.data
    ? { swapIn: quoteRead.data[0], phusdOut: quoteRead.data[1], expectedLP: quoteRead.data[2] }
    : null;

  const refetch = () => {
    void stats.refetch();
    void lpRead.refetch();
    if (quoteEnabled) void quoteRead.refetch();
  };

  const placeholder = stats.isError ? 'Unavailable' : stats.isLoading ? 'Loading…' : '—';
  const susdsWaiting = typeof susdsBalance === 'bigint' && susdsBalance > 0n;
  const usdsWaiting = typeof parkedUsds === 'bigint' && parkedUsds > 0n;

  return (
    <div className="bg-card border border-border rounded-lg p-4 mb-6">
      <h3 className="text-sm font-semibold text-foreground mb-3">UniPoolerV2 — Pending Dispatch</h3>
      {!deployed ? (
        <p className="text-sm text-muted-foreground">UniPoolerV2 not deployed on this chain.</p>
      ) : (
        <>
          <div
            data-testid="unipooler-waiting-summary"
            className="mb-3 rounded-md border border-border px-3 py-2 text-sm"
          >
            {susdsBalance === undefined ? (
              <span className={MUTED}>{placeholder}</span>
            ) : susdsWaiting ? (
              <span className="text-foreground">
                <span className={WAITING}>{formatTokenAmount2dp(susdsBalance, 18)} sUSDS</span> waiting to be pooled —
                run <code>unipooler:pool:quoted:broadcast</code> (or <code>pool-and-buyback:broadcast</code>) in
                phStaging2.
              </span>
            ) : (
              <span className={MUTED}>Nothing waiting to be pooled</span>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">sUSDS Balance (dispatcher):</span>
              {susdsBalance === undefined ? (
                <span className={MUTED}>{placeholder}</span>
              ) : susdsWaiting ? (
                <span className={WAITING}>{formatTokenAmount2dp(susdsBalance, 18)} sUSDS</span>
              ) : (
                <span className={MUTED}>Nothing to pool</span>
              )}
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">USDS parked (skipped donation):</span>
              {parkedUsds === undefined ? (
                <span className={MUTED}>{placeholder}</span>
              ) : usdsWaiting ? (
                <span className={WAITING}>{formatTokenAmount2dp(parkedUsds, 18)} USDS</span>
              ) : (
                <span className={MUTED}>None parked</span>
              )}
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">V2 LP held by dispatcher:</span>
              <span className={VALUE}>{lpBalance === undefined ? '—' : `${fmtLp(lpBalance)} LP`}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Nudge donation (at dispatch):</span>
              <span className={VALUE}>
                {batchDonationSize === undefined
                  ? '—'
                  : batchDonationSize === 0n
                    ? 'disabled'
                    : `${batchDonationSize.toString()}%`}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Quoted swap leg (sUSDS → phUSD):</span>
              <span className={VALUE}>
                {quote !== null
                  ? `${formatTokenAmount2dp(quote.swapIn, 18)} → ${formatTokenAmount2dp(quote.phusdOut, 18)}`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Estimated LP out (quotePool):</span>
              <span className={VALUE}>{quote !== null ? `${fmtLp(quote.expectedLP)} LP` : '—'}</span>
            </div>
            {quoteEnabled && quoteRead.isError && (
              <p className="text-xs text-red-500">Could not quote the pool — refresh to retry.</p>
            )}
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Paused:</span>
              <span className={'text-sm font-mono ' + (paused ? 'text-red-500' : 'text-foreground')}>
                {paused === undefined ? '—' : paused ? 'yes' : 'no'}
              </span>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={refetch}
              className="text-xs text-accent hover:text-accent/80 underline"
            >
              Refresh Dispatcher Stats
            </button>
          </div>
          <p className="text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
            <strong>Note:</strong> Read-only. Pooling zaps the dispatcher's whole sUSDS balance into the
            phUSD/sUSDS Uniswap V2 pair and keeps the LP on the dispatcher. Pool from phStaging2 with
            <code> unipooler:pool:quoted:broadcast</code> (or the <code>pool-and-buyback:broadcast</code> chain),
            which quotes its own floors and records the tx in the tax ledger.
          </p>
        </>
      )}
    </div>
  );
}
