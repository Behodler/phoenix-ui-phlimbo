import { useEffect, useState, type ReactNode } from 'react';
import { useToast } from '../../ui/ToastProvider';
import SegmentedControl from '../../ui/SegmentedControl';
import {
  COOLDOWN_ELAPSED_SECS,
  DEFAULT_COOLDOWN_HOURS,
  DEFAULT_HELD,
  DEFAULT_OWED,
  DEFAULT_RESERVED,
  DEFAULT_SECS_TO_NEXT_STEP,
  DEFAULT_SELECTION,
  DEFAULT_STEPS_ARRIVED,
  EXTEND_SELECTION,
  MAX_MOCK_STEPS_ARRIVED,
  MAX_RESERVED_STEPS,
  MOCK_OTHER_LOCKER,
  STEP_INTERVAL_SECS,
  STEP_LOCK_KINDS,
  STEP_LOCK_MOCK_TOAST,
  type KindCounts,
} from '../../../data/stepLockMockData';
import {
  buildTiles,
  cheapestSelectedKind,
  cooldownText,
  eta,
  listOf,
  pl,
  sumCounts,
  untilFill,
  type StepTile,
} from './stepLockMath';

export type StepLockScenario = 'unlocked' | 'cooldown' | 'mine' | 'other' | 'lapsed';

const EMPTY: KindCounts = { EYE: 0, SCX: 0, FLX: 0 };

// Panel-local colours (from the design canvas). Literal values on purpose:
// Tailwind opacity modifiers on pxusd-* tokens emit no CSS.
const C = {
  text: '#e6f1f5',
  body: '#a9bcc8',
  muted: '#8aa1b1',
  orange: '#f0a24a',
  amber: '#f6c48a',
  orangeFill: '#2a1a08',
  box: '#0A1C28',
  boxBorder: '#163343',
  line: '#1b3c4d',
  green: '#3fae7a',
  greenFill: '#0f2c1f',
  arrivedFill: '#1a252c',
  arrivedBorder: '#3a4b55',
  whale: 'oklch(78% 0.13 220)',
};

const SCENARIO_OPTIONS: { value: StepLockScenario; label: string }[] = [
  { value: 'unlocked', label: 'Unlocked' },
  { value: 'cooldown', label: 'Cooldown' },
  { value: 'mine', label: 'Your lock' },
  { value: 'other', label: "Someone else's lock" },
  { value: 'lapsed', label: 'Lapsed lock' },
];

const eyebrow = 'text-[10px] font-semibold uppercase tracking-[0.18em]';
const sectionLabel = 'text-[11px] font-bold uppercase tracking-[0.12em]';

function Tiles({ tiles }: { tiles: StepTile[] }) {
  return (
    <ol className="flex flex-wrap gap-1.5 list-none m-0 p-0" data-testid="step-lock-tiles">
      {tiles.map((t) => {
        const style =
          t.kind === 'arrived'
            ? { background: C.arrivedFill, border: `1px solid ${C.arrivedBorder}`, color: C.muted }
            : t.kind === 'pending'
              ? { background: C.box, border: `1px dashed ${C.whale}`, color: '#c4d6e0' }
              : { background: C.orangeFill, border: `1px solid ${C.orange}`, color: C.orange };
        return (
          <li
            key={t.n}
            data-testid={`step-tile-${t.n}`}
            data-kind={t.kind}
            className="w-[92px] h-[72px] box-border rounded-lg flex flex-col items-center justify-center gap-0.5"
            style={style}
          >
            <span className="font-mono tabular-nums text-[13px] font-semibold">Step {t.n}</span>
            <span className="text-[10px] uppercase tracking-[0.04em]">{t.label}</span>
            <span className="font-mono tabular-nums text-xs">{t.eta}</span>
          </li>
        );
      })}
    </ol>
  );
}

function SideBox({ children }: { children: ReactNode }) {
  return (
    <div
      className="self-start rounded-[10px] p-[18px] flex flex-col gap-3.5"
      style={{ background: C.box, border: `1px solid ${C.boxBorder}` }}
    >
      {children}
    </div>
  );
}

/**
 * MOCK: Step Lock panel (story 106). Admin-only preview of the nft-staking
 * `StepLockGate` flow, shown under the Whale mint panel. Every figure comes from
 * `src/data/stepLockMockData.ts` and local state; no action ever reaches a
 * contract — each one updates local state and shows a "mocked" toast.
 */
export default function StepLockPanelMock() {
  const { addToast } = useToast();

  const [scenario, setScenario] = useState<StepLockScenario>('unlocked');
  const [selection, setSelection] = useState<KindCounts>(DEFAULT_SELECTION);
  const [reserved, setReserved] = useState(DEFAULT_RESERVED);
  const [held, setHeld] = useState<KindCounts>(DEFAULT_HELD);
  const [stepsArrived, setStepsArrived] = useState(DEFAULT_STEPS_ARRIVED);
  const [owed, setOwed] = useState<KindCounts>(EMPTY);
  const [extending, setExtending] = useState(false);
  const [secsToNextStep, setSecsToNextStep] = useState(DEFAULT_SECS_TO_NEXT_STEP);
  const cdHours = Math.max(1, DEFAULT_COOLDOWN_HOURS);
  const [cooldownSecsLeft, setCooldownSecsLeft] = useState(cdHours * 3600 - COOLDOWN_ELAPSED_SECS);

  // Client-side clocks: next-step ETA (wraps to a full interval) and the cooldown.
  useEffect(() => {
    const t = setInterval(() => {
      setSecsToNextStep((s) => (s > 0 ? s - 1 : STEP_INTERVAL_SECS));
      setCooldownSecsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const mockToast = () =>
    addToast({ type: 'info', title: 'Mock only', description: STEP_LOCK_MOCK_TOAST, duration: 8000 });

  // ---- derived values (mirror the canvas renderVals) ----
  const isLapsed = scenario === 'lapsed';
  // A lapsed lock means step reserved+1 has arrived.
  const filled = isLapsed ? Math.max(stepsArrived, reserved + 1) : stepsArrived;
  const cdLeft = cooldownSecsLeft;
  const inCooldown = scenario === 'cooldown' && cdLeft > 0;
  const ext = scenario === 'mine' && extending;
  const showForm = scenario === 'unlocked' || scenario === 'cooldown' || isLapsed || ext;
  const isMine = scenario === 'mine' && !ext;
  const isOther = scenario === 'other';

  const counts: KindCounts = { ...EMPTY };
  STEP_LOCK_KINDS.forEach((k) => {
    counts[k.id] = Math.min(selection[k.id], k.bal);
  });
  const total = sumCounts(counts);
  const minTotal = ext ? 1 : Math.max(1, filled);
  const maxTotal = MAX_RESERVED_STEPS - (ext ? reserved : 0);
  const afterTotal = (ext ? reserved : 0) + total;
  const tooMany = total > maxTotal;
  const tooFew = total < minTotal;

  let totalHint: string;
  if (isLapsed) totalHint = 'Pick now; locking reopens after the next mint and the cooldown.';
  else if (tooMany)
    totalHint = `Too many: ${maxTotal} at most` + (ext ? ` (a lock holds up to ${MAX_RESERVED_STEPS} steps).` : ' per lock.');
  else if (tooFew && !ext && filled > 1) totalHint = `Lock at least ${minTotal}: ${filled} steps have already arrived.`;
  else if (ext) totalHint = `Your lock grows from ${reserved} to ${afterTotal} steps.`;
  else totalHint = `Up to ${MAX_RESERVED_STEPS} steps per lock.`;
  const totalHintColor = tooMany || (tooFew && !ext) ? C.amber : C.muted;

  const nSlots = Math.max(afterTotal, ext ? reserved : minTotal);
  const formTiles = buildTiles(nSlots, 'to lock', filled, secsToNextStep);
  const mineTiles = buildTiles(reserved, 'locked', filled, secsToNextStep);

  const lockDisabled = total === 0 || tooMany || tooFew || inCooldown || isLapsed;
  const lockLabel = isLapsed
    ? 'Locking reopens after the next mint'
    : total === 0
      ? 'Choose protocol NFTs'
      : `Lock up to ${afterTotal} step${pl(afterTotal)}`;

  const heldTotal = sumCounts(held);
  const owedTotal = sumCounts(owed);
  const expiryN = reserved + 1;
  const expiryEta = eta(untilFill(reserved + 1, filled, secsToNextStep));
  const cdHoursText = `${cdHours} hour${pl(cdHours)}`;

  const early = filled > 0 && filled < reserved;
  let mineText: string;
  if (filled === 0) mineText = `No steps have arrived yet. Wait for step ${reserved} to take all ${reserved} free LSPs.`;
  else if (early)
    mineText =
      `Mint now to take ${filled} free LSP${pl(filled)}: ${filled} protocol NFT${pl(filled)} burned in all ` +
      `(the first one included) and the other ${reserved - filled} come back to you. ` +
      `Or wait for step ${reserved} to take all ${reserved}.`;
  else
    mineText = `All ${reserved} steps have arrived. Mint now to take ${reserved} free LSPs; ${reserved} protocol NFTs are burned in all.`;

  // ---- actions (local state + toast only) ----
  const changeScenario = (s: StepLockScenario) => {
    setScenario(s);
    setExtending(false);
    if (s === 'cooldown') setCooldownSecsLeft(cdHours * 3600 - COOLDOWN_ELAPSED_SECS);
  };

  const lock = () => {
    if (lockDisabled) return;
    if (ext) {
      const nh = { ...held };
      STEP_LOCK_KINDS.forEach((k) => {
        nh[k.id] += counts[k.id];
      });
      setHeld(nh);
      setReserved(afterTotal);
      setExtending(false);
    } else {
      const burn = cheapestSelectedKind(counts);
      const nh = { ...counts };
      if (burn) nh[burn.id] -= 1;
      setHeld(nh);
      setReserved(total);
      setScenario('mine');
      setExtending(false);
    }
    mockToast();
  };

  const withdraw = () => {
    setOwed(EMPTY);
    mockToast();
  };

  const startExtend = () => {
    setExtending(true);
    setSelection(EXTEND_SELECTION);
  };

  const nextStep = () => {
    setStepsArrived(Math.min(filled + 1, MAX_MOCK_STEPS_ARRIVED));
    setSecsToNextStep(STEP_INTERVAL_SECS);
  };

  const setCount = (id: keyof KindCounts, value: number) => setSelection({ ...counts, [id]: value });

  return (
    <section
      aria-labelledby="step-lock-title"
      data-testid="step-lock-panel-mock"
      className="mt-3 bg-pxusd-teal-700 border border-pxusd-teal-600 rounded-lg overflow-hidden"
    >
      {/* Mock-only controls (admin preview). */}
      <div
        className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6"
        style={{ borderBottom: `1px dashed ${C.line}` }}
      >
        <SegmentedControl
          ariaLabel="Step lock mock scenario"
          value={scenario}
          onChange={changeScenario}
          options={SCENARIO_OPTIONS}
          className="flex-wrap"
        />
        <label className="flex items-center gap-2 text-xs" style={{ color: C.body }}>
          <input
            type="checkbox"
            checked={owedTotal > 0}
            onChange={(e) => setOwed(e.target.checked ? DEFAULT_OWED : EMPTY)}
          />
          Has NFTs to collect
        </label>
        <button
          type="button"
          onClick={nextStep}
          className="h-8 px-3 rounded-full text-xs bg-transparent"
          style={{ border: `1px dashed ${C.line}`, color: C.muted }}
        >
          Mock: next step arrives
        </button>
      </div>

      <div className="p-4 sm:p-6 flex flex-col gap-5" style={{ color: C.text }}>
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-4 sm:gap-6">
          <div className="flex flex-col gap-1.5 max-w-[680px]">
            <span className="flex items-center gap-2">
              <span className={eyebrow} style={{ color: C.orange }}>
                ● Step lock
              </span>
              <span
                className="rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.1em]"
                style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', color: C.body }}
              >
                Mock
              </span>
            </span>
            <h2 id="step-lock-title" className="m-0 text-xl font-bold">
              Lock the discount batch for yourself
            </h2>
            <p className="m-0 text-sm leading-relaxed" style={{ color: C.body }}>
              The discount batch gains free Liquid Sky Phoenix NFTs (LSPs) one at a time. Each one that arrives is a{' '}
              <strong style={{ color: C.text }}>step</strong>. Lock upcoming steps with your protocol NFTs,{' '}
              <strong style={{ color: C.text }}>one protocol NFT per step</strong>. While your lock holds, nobody else
              can mint the batch.
            </p>
            <p className="m-0 text-sm leading-relaxed" style={{ color: C.body }}>
              A lock only shuts others out. It does not add free LSPs: you mint whatever has arrived.
            </p>
          </div>
          <div className="flex-none sm:text-right flex flex-col gap-1">
            <span className={eyebrow} style={{ color: C.muted }}>
              Steps arrived
            </span>
            <span className="font-mono tabular-nums text-[22px] font-semibold" data-testid="steps-arrived">
              {filled}
            </span>
          </div>
        </div>

        {/* Owed strip */}
        {owedTotal > 0 && (
          <div
            data-testid="step-lock-owed"
            className="rounded-[10px] px-[18px] py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            style={{ background: C.greenFill, border: `1px solid ${C.green}` }}
          >
            <div className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold">
                You have {owedTotal} protocol NFT{pl(owedTotal)} to collect
              </span>
              <span className="text-[13px]" style={{ color: C.body }}>
                Returned when you minted before your lock ran out: {listOf(owed)}.
              </span>
            </div>
            <button type="button" onClick={withdraw} className="phoenix-btn-secondary flex-none h-11 px-[18px]">
              Withdraw {owedTotal}
            </button>
          </div>
        )}

        {/* Form: new lock, or the holder adding steps */}
        {showForm && (
          <div className="flex flex-col gap-5" data-testid="step-lock-form">
            {inCooldown && (
              <div
                data-testid="step-lock-cooldown"
                className="rounded-[10px] px-[18px] py-3.5 flex flex-col gap-1"
                style={{ background: C.orangeFill, border: `1px solid ${C.orange}` }}
              >
                <span className="text-[15px] font-semibold" style={{ color: C.amber }}>
                  Locking reopens in <span className="font-mono tabular-nums">{cooldownText(cdLeft)}</span>
                </span>
                <span className="text-[13px] leading-normal" style={{ color: '#d9c3a6' }}>
                  After a lock ends, nobody can start a new one for {cdHoursText}. This stops one wallet from
                  relocking the moment it mints. Anyone can still mint the batch.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6">
              <div className="flex flex-col gap-5 min-w-0">
                <fieldset className="border-0 m-0 p-0 flex flex-col gap-2.5 min-w-0">
                  <legend className={`${sectionLabel} p-0 mb-2.5`} style={{ color: C.muted }}>
                    {ext ? 'Protocol NFTs to add' : 'Protocol NFTs to lock'}{' '}
                    <span className="normal-case tracking-normal font-medium">(mix any kinds)</span>
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {STEP_LOCK_KINDS.map((k) => {
                      const c = counts[k.id];
                      const selected = c > 0;
                      return (
                        <div
                          key={k.id}
                          data-testid={`step-lock-kind-${k.id}`}
                          className="p-3 rounded-[10px] flex flex-col gap-3 min-w-0"
                          style={
                            selected
                              ? { background: C.orangeFill, border: `2px solid ${C.orange}` }
                              : { background: C.box, border: `1px solid ${C.line}`, opacity: k.bal === 0 ? 0.5 : 1 }
                          }
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={k.image}
                              alt=""
                              className="w-[52px] h-[52px] flex-none rounded-lg object-cover bg-[#050a14]"
                            />
                            <span className="flex flex-col items-start gap-[3px] min-w-0">
                              <span className="text-sm font-semibold">{k.name}</span>
                              <span className="text-xs" style={{ color: C.body }}>
                                You hold {k.bal}
                              </span>
                              <span className="text-[11px]" style={{ color: C.muted }}>
                                Current mint price{' '}
                                <span className="font-mono tabular-nums" style={{ color: C.body }}>
                                  ${k.price.toFixed(2)}
                                </span>
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={`One fewer ${k.name}`}
                              disabled={c <= 0}
                              onClick={() => setCount(k.id, c - 1)}
                              className="w-11 h-11 rounded-lg text-xl disabled:opacity-40 disabled:cursor-not-allowed"
                              style={{ border: `1px solid ${C.line}`, background: '#0d2532', color: C.text }}
                            >
                              −
                            </button>
                            <span
                              className="font-mono tabular-nums min-w-[36px] text-center text-lg font-semibold"
                              aria-live="polite"
                            >
                              {c}
                            </span>
                            <button
                              type="button"
                              aria-label={`One more ${k.name}`}
                              disabled={c >= k.bal || total >= maxTotal}
                              onClick={() => setCount(k.id, c + 1)}
                              className="w-11 h-11 rounded-lg text-xl disabled:opacity-40 disabled:cursor-not-allowed"
                              style={{ border: `1px solid ${C.line}`, background: '#0d2532', color: C.text }}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold">
                      Total NFTs to lock: <span className="font-mono tabular-nums">{total}</span>
                    </span>
                    <span className="text-xs" style={{ color: totalHintColor }} data-testid="step-lock-total-hint">
                      {totalHint}
                    </span>
                  </div>
                </fieldset>

                <div className="flex flex-col gap-2.5">
                  <span className={sectionLabel} style={{ color: C.muted }}>
                    Your lock, step by step
                  </span>
                  <Tiles tiles={formTiles} />
                  <span className="text-sm font-semibold">
                    Total: <span className="font-mono tabular-nums">{afterTotal}</span> step{pl(afterTotal)}
                  </span>
                </div>
              </div>

              <SideBox>
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between gap-3 text-[13px]">
                    <span style={{ color: C.muted }}>Protocol NFTs locked</span>
                    <span className="font-mono tabular-nums font-semibold text-right" data-testid="step-lock-sum">
                      {ext ? `${afterTotal} (+${total})` : String(total)}
                    </span>
                  </div>
                  <span className="text-xs leading-snug" style={{ color: C.amber }}>
                    {ext ? 'Adding NFTs burns nothing extra.' : 'At least 1 is always burned, to prevent griefing.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={lock}
                  disabled={lockDisabled}
                  className="phoenix-btn-primary h-12 w-full"
                >
                  {lockLabel}
                </button>
                <p className="m-0 text-xs leading-normal" style={{ color: C.body }}>
                  Claiming after {afterTotal} step{pl(afterTotal)} or neglecting to claim burns all locked protocol
                  NFTs. Claiming early burns only for the steps up to the claim.
                </p>
                {ext && (
                  <button type="button" onClick={() => setExtending(false)} className="phoenix-btn-secondary h-11 w-full">
                    Cancel
                  </button>
                )}
              </SideBox>
            </div>
          </div>
        )}

        {/* Mine: you hold the lock */}
        {isMine && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6" data-testid="step-lock-mine">
            <div className="flex flex-col gap-3 min-w-0">
              <span className="text-base font-semibold">
                You've locked {reserved} steps · {filled} arrived
              </span>
              <Tiles tiles={mineTiles} />
              <p className="m-0 text-[13px] leading-relaxed" style={{ color: C.body }}>
                {mineText}
              </p>
              <p className="m-0 text-[13px] leading-relaxed" style={{ color: C.amber }}>
                If step {expiryN} arrives ({expiryEta}) before you mint, your lock lapses: anyone can mint the batch,
                and all {heldTotal} protocol NFTs held for you are burned.
              </p>
              <span className="text-xs" style={{ color: C.muted }}>
                Held for you: {listOf(held) || 'none'}
              </span>
            </div>
            <SideBox>
              <p className="m-0 text-[13px] leading-normal" style={{ color: '#c4d6e0' }}>
                Mint with the Whale mint button above. Only you can use it while your lock holds.
              </p>
              <button
                type="button"
                onClick={startExtend}
                disabled={reserved >= MAX_RESERVED_STEPS}
                className="phoenix-btn-secondary h-11 w-full"
              >
                Lock more steps
              </button>
              <p className="m-0 text-xs leading-normal" style={{ color: C.body }}>
                Adding steps burns nothing now and is never blocked by the cooldown.
              </p>
            </SideBox>
          </div>
        )}

        {/* Other: someone else holds the lock */}
        {isOther && (
          <div
            data-testid="step-lock-other"
            className="rounded-[10px] p-[18px] flex flex-col gap-2"
            style={{ background: C.box, border: `1px solid ${C.boxBorder}` }}
          >
            <span className="text-[15px] font-semibold">
              <span className="font-mono">{MOCK_OTHER_LOCKER}</span> has locked the next {reserved} steps
            </span>
            <p className="m-0 text-[13px] leading-relaxed" style={{ color: C.body }}>
              Only they can mint the discount batch right now. If step {expiryN} arrives ({expiryEta}) before they
              mint, their lock lapses and anyone can mint. Once a lock ends, nobody can start a new one for{' '}
              {cdHoursText}.
            </p>
          </div>
        )}

        {/* Lapsed: looks open; a quiet footer for a holder wondering where their lock went. */}
        {isLapsed && (
          <p data-testid="step-lock-lapsed-footer" className="m-0 text-xs leading-normal" style={{ color: C.muted }}>
            The previous lock by <span className="font-mono">{MOCK_OTHER_LOCKER}</span> lapsed: step {reserved + 1}{' '}
            arrived before it was used. If that's your wallet, the {reserved - 1} protocol NFTs it held are burned
            when the batch is next minted.
          </p>
        )}
      </div>
    </section>
  );
}
