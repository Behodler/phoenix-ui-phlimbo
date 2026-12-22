import type { Milestone } from './milestones';
import { milestoneNumber } from './milestones';
import { formatDay } from './tvlFormat';

interface Props {
  milestones: Milestone[];
  /** First and last date on the chart; milestones outside are not listed. */
  from?: string;
  to?: string;
  active: string | null;
  onToggle: (id: string) => void;
}

/** The numbered key to the chart's milestone markers. Tapping one opens what happened that day. */
export default function MilestoneList({ milestones, from, to, active, onToggle }: Props) {
  if (!from || !to) return null;
  const shown = milestones.filter((m) => m.date >= from && m.date <= to);
  if (!shown.length) return null;
  const open = shown.find((m) => m.id === active);
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-x-2 gap-y-1.5 text-xs" role="group" aria-label="Milestones">
        {shown.map((m) => {
          const on = m.id === active;
          return (
            <button
              key={m.id}
              type="button"
              aria-expanded={on}
              onClick={() => onToggle(m.id)}
              className={[
                'flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors',
                on ? 'border-pxusd-orange-400 text-foreground' : 'border-border text-muted-foreground hover:text-foreground',
              ].join(' ')}
            >
              <span className="font-bold text-pxusd-orange-300">{milestoneNumber(m.id)}</span>
              {m.title}
            </button>
          );
        })}
      </div>
      {open && (
        <div className="mt-2 rounded-lg border border-border px-3 py-2 text-xs" data-testid="milestone-detail">
          <span className="font-semibold text-foreground">{open.title}</span>
          <span className="text-muted-foreground"> · {formatDay(open.date)}</span>
          <p className="mt-0.5 text-muted-foreground">{open.blurb}</p>
        </div>
      )}
    </div>
  );
}
