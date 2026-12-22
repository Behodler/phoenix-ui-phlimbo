import { useId, useState } from 'react';
import SegmentedControl from '../../ui/SegmentedControl';
import StatRow from '../buyAndStake/StatRow';
import { useEarningsInputs, type EarningsInputs } from '../../../hooks/useEarningsInputs';
import { exitPriceRange, farmOutcome, stakerOutcome } from '../../../lib/earnings';
import { clean, fmt } from '../../../lib/uniV2Math';
import { SECONDS_PER_YEAR } from '../../../utils/stakingMath';
import antimatterIcon from '../../../assets/antimatter.png';
import phUSDIcon from '../../../assets/phUSD.png';

type Period = '3' | '6' | '12';
const PERIODS: { value: Period; label: string }[] = [
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: '1 year' },
];

/** "What could I earn?" on the Stake tab. Closed by default, and it reads nothing until opened. */
export default function EarningsCalculator() {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <section className="mt-6 rounded-[18px] border border-border">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
      >
        <span>
          <span className="block text-[15px] font-bold text-pxusd-white">What could I earn?</span>
          <span className="block text-[12.5px] text-muted-foreground">Compare the phUSD farm with the USDC pool</span>
        </span>
        <span aria-hidden="true" className={`text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && (
        <div id={bodyId} className="border-t border-border p-4">
          <CalculatorBody />
        </div>
      )}
    </section>
  );
}

function CalculatorBody() {
  const inputs = useEarningsInputs();
  if (!inputs) return <p className="text-[13px] text-muted-foreground">Waiting for live rates and the phUSD price…</p>;
  return <Calculator inputs={inputs} />;
}

function Calculator({ inputs }: { inputs: EarningsInputs }) {
  const [amount, setAmount] = useState('1000');
  const [period, setPeriod] = useState<Period>('12');
  /** null follows the live price until the user picks one. */
  const [picked, setPicked] = useState<number | null>(null);
  const amountId = useId();
  const priceId = useId();

  const { min, max } = exitPriceRange(inputs.price);
  const exitPrice = picked ?? inputs.price;
  const usdIn = Number(amount.replace(/,/g, '')) || 0;
  const input = { ...inputs, usdIn, exitPrice, seconds: (SECONDS_PER_YEAR * Number(period)) / 12 };
  const farm = farmOutcome(input);
  const staker = stakerOutcome(input);

  return (
    <div>
      <div className="mb-4">
        <SegmentedControl<Period> ariaLabel="How long" value={period} onChange={setPeriod} options={PERIODS} />
      </div>
      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={amountId} className="mb-1.5 block text-[12.5px] text-muted-foreground">I put in (USDC)</label>
          <input
            id={amountId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(clean(e.target.value))}
            className="w-full rounded-xl border border-input bg-card px-4 py-3 text-card-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <div>
          <label htmlFor={priceId} className="mb-1.5 block text-[12.5px] text-muted-foreground">
            phUSD price when I leave: <span className="font-mono font-semibold text-pxusd-white">${fmt(exitPrice, 2)}</span>
          </label>
          <input
            id={priceId}
            type="range"
            min={min}
            max={max}
            step={0.01}
            value={exitPrice}
            onChange={(e) => setPicked(Number(e.target.value))}
            className="w-full accent-pxusd-orange-400"
          />
          <div className="flex justify-between text-[12px] text-muted-foreground">
            <span>${fmt(min, 2)}</span>
            <button type="button" className="underline hover:text-pxusd-white" onClick={() => setPicked(null)}>
              Price now: ${fmt(inputs.price, 2)}
            </button>
            <span>${fmt(max, 2)}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Outcome icon={phUSDIcon} title="Buy and stake phUSD" total={farm.total} usdIn={usdIn} note="All of your money moves with the phUSD price.">
          <StatRow label="USDC earned">${fmt(farm.usdcEarned, 2)}</StatRow>
          <StatRow label="Your phUSD sells for">${fmt(farm.saleUsd, 2)}</StatRow>
        </Outcome>
        <Outcome
          icon={antimatterIcon}
          title="Stake USDC in Stable Staker"
          total={staker.total}
          usdIn={usdIn}
          note={
            staker.antimatterEarned > 0 && staker.annihilated === 0
              ? 'Annihilating would lose money at this price, so the Antimatter is not counted.'
              : 'Only the Antimatter part moves with the phUSD price.'
          }
        >
          <StatRow label="USDC you withdraw">${fmt(staker.usdcWithdrawn, 2)}</StatRow>
          <StatRow label={`${fmt(staker.annihilated, 2)} Antimatter annihilated, phUSD sells for`}>${fmt(staker.saleUsd, 2)}</StatRow>
        </Outcome>
      </div>

      <p className="mt-4 text-[12px] text-muted-foreground">
        An estimate, not a forecast. It assumes today&apos;s reward rates and deposits stay the same, which they will not
        do exactly. It counts the cost of trading in and out of the phUSD pool, and leaves out gas and any bonus rewards.
      </p>
    </div>
  );
}

function Outcome({ icon, title, total, usdIn, note, children }: {
  icon: string; title: string; total: number; usdIn: number; note: string; children: React.ReactNode;
}) {
  const change = total - usdIn;
  return (
    <div className="rounded-xl border border-border bg-white/[0.02] p-4">
      <h3 className="flex items-center gap-2 text-[14px] font-bold text-pxusd-white">
        <img src={icon} alt="" className="h-6 w-6 rounded-full" /> {title}
      </h3>
      <div className="mt-3 text-[26px] font-bold tabular-nums text-pxusd-white">${fmt(total, 2)}</div>
      <div className={`mb-3 text-[13px] font-semibold ${change >= 0 ? 'text-green-400' : 'text-pxusd-pink-400'}`}>
        {change >= 0 ? '+' : '−'}${fmt(Math.abs(change), 2)} overall
      </div>
      <div className="space-y-1.5">{children}</div>
      <p className="mt-3 text-[12px] text-muted-foreground">{note}</p>
    </div>
  );
}
