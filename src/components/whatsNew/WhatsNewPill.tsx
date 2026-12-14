import { useWhatsNewContext } from './whatsNewContext';

const ORANGE = '#FF8C42';

/**
 * Header pill: "What's new" plus the count of visible items. Rendered only when items are
 * visible and the card is closed; clicking it reopens the card and clears the snooze.
 */
export default function WhatsNewPill() {
  const ctx = useWhatsNewContext();
  if (!ctx || ctx.isOpen || ctx.items.length === 0) return null;
  const count = ctx.items.length;

  return (
    <button
      type="button"
      onClick={ctx.reopen}
      aria-label={`What's new: ${count} ${count === 1 ? 'update' : 'updates'}`}
      className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full px-2 sm:px-3 text-[13px] font-medium text-pxusd-white transition animate-fade-in hover:bg-[rgba(255,255,255,0.08)] sm:min-h-[36px]"
      style={{ border: '1px solid rgba(255,140,66,0.45)' }}
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: ORANGE }} />
      <span className="hidden sm:inline">What's new</span>
      <span
        aria-hidden="true"
        className="flex h-5 min-w-[20px] items-center justify-center rounded-[10px] px-1 text-xs font-semibold"
        style={{ background: ORANGE, color: '#03080C' }}
      >
        {count}
      </span>
    </button>
  );
}

export { WhatsNewPill };
