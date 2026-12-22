import { useState } from 'react';
import { IMPACT_CONFIRM_ABOVE, STEP_LABELS } from '../../../lib/buyAndStake';
import { pct } from '../../../lib/uniV2Math';
import { useBuyAndStakeRun, type BuyAndStake } from '../../../hooks/useBuyAndStake';

export interface BuyAndStakeActionProps {
  state: BuyAndStake;
  /** Button text, e.g. "Buy and stake". */
  verb: string;
  /** Why the button is off, shown on it. Null when it can be pressed. */
  blocked: string | null;
  /** Quieter styling, for an action we are not recommending. */
  muted?: boolean;
}

/**
 * The step list and buttons shared by "Stake from USDC" and "Reinvest".
 *
 * A wallet that can combine the steps gets one confirmation. One that would first
 * upgrade the account to a smart account is told so, and always has the
 * step-by-step button beside it.
 */
export default function BuyAndStakeAction({ state, verb, blocked, muted }: BuyAndStakeActionProps) {
  const runState = useBuyAndStakeRun();
  const running = runState.kind !== null;
  const steps = running ? runState.steps : state.previewSteps;
  const canBundle = state.bundle !== 'none';

  // The tick belongs to one level of price impact: ask again if it gets worse.
  const { impact } = state.quote;
  const [acceptedImpact, setAcceptedImpact] = useState(0);
  const askImpact = !state.impactTooHigh && impact > IMPACT_CONFIRM_ABOVE;
  const impactAccepted = !askImpact || impact <= acceptedImpact;
  const off = blocked !== null || running || !impactAccepted;

  const label = running
    ? runState.mode === 'bundle'
      ? 'Confirm in your wallet…'
      : `${STEP_LABELS[steps[runState.stepIdx]] ?? 'Working'} (${runState.stepIdx + 1} of ${steps.length})`
    : blocked ?? (canBundle ? `${verb} (1 confirmation)` : `${verb} (${steps.length} confirmations)`);

  return (
    <div>
      <ol className="mb-3.5 rounded-xl border border-border text-[13px]" aria-label="Steps">
        {steps.map((step, i) => {
          const done = running && runState.mode === 'steps' && i < runState.stepIdx;
          const now = running && runState.mode === 'steps' && i === runState.stepIdx;
          return (
            <li
              key={step}
              aria-current={now ? 'step' : undefined}
              className={`flex items-center gap-3 px-3.5 py-2.5 ${i > 0 ? 'border-t border-border' : ''}`}
              style={now ? { background: 'rgba(255,140,66,0.09)' } : undefined}
            >
              <span
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px] font-bold ${
                  done ? 'border-green-400 text-green-400' : now ? 'border-pxusd-orange-400 text-pxusd-orange-300' : 'border-pxusd-teal-300 text-pxusd-teal-300'
                }`}
              >
                {done ? '✓' : i + 1}
              </span>
              <span className={now || done ? 'text-pxusd-white' : 'text-muted-foreground'}>{STEP_LABELS[step]}</span>
            </li>
          );
        })}
      </ol>

      {askImpact && (
        <label className="mb-3.5 flex cursor-pointer items-start gap-2.5 rounded-xl border border-pxusd-yellow-400 p-3 text-[12.5px] text-muted-foreground">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={impactAccepted}
            onChange={(e) => setAcceptedImpact(e.target.checked ? impact * 1.05 : 0)}
          />
          <span>This purchase is large for the pool, so it costs {pct(impact)} extra. I want to continue.</span>
        </label>
      )}

      {state.bundle === 'ready' && !running && blocked === null && (
        <p className="mb-3 text-[12.5px] text-muted-foreground">
          For one confirmation, your wallet may first ask to switch this account to a smart account. Your address and
          funds stay the same, and you can switch back in the wallet. If you would rather not, confirm the steps one by one.
        </p>
      )}

      <button
        type="button"
        className={`w-full ${muted ? 'phoenix-btn-ghost' : 'phoenix-btn-primary'} ${off ? 'cursor-not-allowed opacity-50' : ''}`}
        disabled={off}
        onClick={() => void state.run({ bundle: canBundle })}
      >
        {label}
      </button>
      {canBundle && !running && blocked === null && (
        <button
          type="button"
          className={`mt-2 w-full py-2 text-[13px] text-muted-foreground underline hover:text-pxusd-white ${off ? 'cursor-not-allowed opacity-50' : ''}`}
          disabled={off}
          onClick={() => void state.run({ bundle: false })}
        >
          Confirm {steps.length} steps one by one instead
        </button>
      )}
    </div>
  );
}
