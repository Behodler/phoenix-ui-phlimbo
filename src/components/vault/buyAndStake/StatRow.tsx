import type { ReactNode } from 'react';
import type { StatTone } from '../../../lib/uniV2Math';

const TONE: Record<StatTone, string> = {
  default: 'text-foreground',
  approve: 'text-foreground',
  warn: 'text-pxusd-yellow-400',
  danger: 'text-pxusd-pink-400',
};

export default function StatRow({ label, tone = 'default', children }: { label: string; tone?: StatTone; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 text-[12.5px]">
      <span className="text-muted-foreground">{label}</span>
      <span className={`text-right font-mono font-medium ${TONE[tone]}`}>{children}</span>
    </div>
  );
}
