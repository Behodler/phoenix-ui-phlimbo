import { useHappeningNow } from '../../../hooks/useHappeningNow';
import type { HappeningTarget } from '../../../lib/happeningNow';
import antimatterIcon from '../../../assets/antimatter.png';
import ethereumIcon from '../../../assets/Ethereum.png';
import usdeIcon from '../../../assets/USDe.png';
import whaleIcon from '../../../assets/whale-phoenix.png';

const ICONS: Record<HappeningTarget, string> = {
  'whale-discount': whaleIcon,
  bonfire: antimatterIcon,
  annihilate: usdeIcon,
  harvest: ethereumIcon,
};

/** Strip above the tabs: what is open right now, each item leading to its tab. */
export default function HappeningNowStrip({ onOpen }: { onOpen: (target: HappeningTarget) => void }) {
  const items = useHappeningNow();
  if (items.length === 0) return null;
  const anyActive = items.some((i) => i.active);

  return (
    <section aria-label="Happening now" className="phoenix-card mb-6 overflow-hidden p-0">
      <h2 className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-[13.5px] font-semibold text-foreground">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${anyActive ? 'bg-green-400' : 'bg-muted-foreground'}`} />
        {anyActive ? 'Happening now' : 'Coming up'}
      </h2>
      {/* The 1px gaps over the border colour draw the dividers at every column count. */}
      <div className="grid grid-cols-2 gap-px bg-border xl:grid-cols-4">
        {items.map((item, i) => (
          <button
            key={item.target}
            type="button"
            onClick={() => onOpen(item.target)}
            className={`grid grid-cols-[28px_minmax(0,1fr)] content-start gap-x-2.5 gap-y-0.5 bg-card p-3 text-left hover:brightness-110 ${
              items.length % 2 === 1 && i === items.length - 1 ? 'max-xl:col-span-2' : ''
            }`}
          >
            <img src={ICONS[item.target]} alt="" className={`row-span-3 h-7 w-7 rounded-full ${item.active ? '' : 'opacity-60 grayscale'}`} />
            <span className="text-[12px] text-muted-foreground">{item.title}</span>
            <span className={`text-[14px] leading-tight ${item.active ? 'font-bold text-foreground' : 'text-muted-foreground'}`}>{item.text}</span>
            <span className="text-[12.5px] font-semibold text-pxusd-orange-300">{item.target === 'whale-discount' ? 'Open NFT' : 'Open Forge'} →</span>
          </button>
        ))}
      </div>
    </section>
  );
}
