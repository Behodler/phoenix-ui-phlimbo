import { MAX_TICK, MIN_TICK, farmYieldAt, tickPrice } from '../../../lib/buyOrders';
import type { RewardStream } from '../../../lib/earnings';
import { fmt } from '../../../lib/uniV2Math';

const [W, H, PAD, BASE] = [420, 150, 8, 122];
const HIGH = (MAX_TICK + 1) / 100;

/** Farm yield against the phUSD price, falling from left to right, with "now" and the chosen limit marked. */
export default function YieldCurve({ farm, price, limit }: { farm: RewardStream; price: number; limit: number }) {
  // The yield climbs so steeply near zero that a full-range chart would look flat. Show $1.00 to $0.50, and further
  // down only when the limit or the market is there.
  const low = Math.max(tickPrice(MIN_TICK), Math.min(0.5, Math.floor(Math.min(limit, price) * 10 + 1e-9) / 10));
  const top = farmYieldAt(farm, low);
  const bottom = farmYieldAt(farm, HIGH);
  if (top === undefined || bottom === undefined || !(top > bottom)) return null;

  const point = (p: number) => {
    const at = Math.min(HIGH, Math.max(low, p));
    const y = farmYieldAt(farm, at) ?? bottom;
    return { x: PAD + ((HIGH - at) / (HIGH - low)) * (W - 2 * PAD), y: BASE - ((y - bottom) / (top - bottom)) * (BASE - 34) };
  };
  const line = Array.from({ length: 101 }, (_, i) => point(HIGH - (i * (HIGH - low)) / 100))
    .map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('');
  const now = point(price);
  const pick = point(limit);
  const text = 'fill-[rgba(240,245,248,0.7)] text-[13px]';

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Farm yield rises as the phUSD price falls: ${fmt(bottom * 100, 1)}% at $${fmt(HIGH, 2)} and ${fmt(top * 100, 1)}% at $${fmt(low, 2)}`}
      className="block h-auto w-full"
    >
      <path d={`${line}L${W - PAD} ${BASE}L${PAD} ${BASE}Z`} fill="var(--pxusd-orange-400)" opacity="0.14" />
      <path d={line} fill="none" stroke="var(--pxusd-orange-400)" strokeWidth="3" />
      <line x1={pick.x} x2={pick.x} y1={pick.y} y2={BASE} stroke="var(--pxusd-orange-300)" strokeDasharray="3 3" />
      <circle cx={now.x} cy={now.y} r="5" fill="#fff" />
      {Math.abs(now.x - pick.x) > 105 && (
        <text x={Math.min(W - 20, Math.max(20, now.x))} y={now.y - 12} textAnchor="middle" className="fill-white text-[13px]">Now</text>
      )}
      <circle cx={pick.x} cy={pick.y} r="7" fill="var(--pxusd-orange-300)" stroke="var(--pxusd-teal-800)" strokeWidth="2" />
      <text
        x={Math.max(96, pick.x)}
        y={pick.y - 14}
        textAnchor="end"
        className="fill-pxusd-orange-300 text-[13px] font-bold"
      >
        {fmt((farmYieldAt(farm, limit) ?? 0) * 100, 1)}% yield
      </text>
      <text x={PAD} y={H - 6} className={text}>${fmt(HIGH, 2)}</text>
      <text x={W / 2} y={H - 6} textAnchor="middle" className={text}>phUSD price</text>
      <text x={W - PAD} y={H - 6} textAnchor="end" className={text}>${fmt(low, 2)}</text>
    </svg>
  );
}
