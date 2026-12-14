import { useNavigate } from 'react-router-dom';
import { useWhatsNewContext } from './whatsNewContext';
import { isInternalHref, parsePublishedAt, type WhatsNewItem } from './whatsNewLogic';

// Colours are literal rgba/hex: Tailwind opacity modifiers on the bare-var `pxusd-*` tokens
// emit no CSS (see repo CLAUDE.md, "Things that are easy to get wrong").
const ORANGE = '#FF8C42';
const MUTED = 'rgba(240,245,248,0.72)';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateLabel(publishedAt: string): string {
  const t = parsePublishedAt(publishedAt);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    </svg>
  );
}

interface ItemRowProps {
  item: WhatsNewItem;
  onAck: (id: string) => void;
  onCta: (item: WhatsNewItem) => void;
}

function ItemRow({ item, onAck, onCta }: ItemRowProps) {
  // Defence in depth: parseWhatsNew already strips non-internal CTAs.
  const cta = item.cta && isInternalHref(item.cta.href) ? item.cta : undefined;
  return (
    <article
      data-testid={`whats-new-item-${item.id}`}
      className="flex gap-3.5 rounded-xl p-4 animate-fade-in"
      style={{ background: '#102736', border: '1px solid rgba(255,255,255,0.08)' }}
    >
      <div
        className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px]"
        style={{ background: 'rgba(255,140,66,0.14)', color: ORANGE }}
      >
        <SparkIcon />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="text-xs" style={{ color: 'rgba(240,245,248,0.65)' }}>
          {dateLabel(item.publishedAt)}
        </div>
        <h3 className="m-0 text-[15px] font-semibold leading-snug text-pxusd-white">{item.title}</h3>
        <p className="m-0 text-[13px] leading-relaxed" style={{ color: 'rgba(240,245,248,0.78)' }}>
          {item.body}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {cta && (
            <button
              type="button"
              onClick={() => onCta(item)}
              className="min-h-[44px] sm:min-h-[32px] rounded-lg px-3 text-[13px] font-semibold transition hover:brightness-110"
              style={{ background: ORANGE, color: '#03080C' }}
            >
              {cta.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => onAck(item.id)}
            className="min-h-[44px] sm:min-h-[32px] rounded-lg px-3 text-[13px] font-medium text-pxusd-white transition hover:bg-[rgba(255,255,255,0.08)]"
            style={{ border: '1px solid rgba(255,255,255,0.18)' }}
          >
            Got it
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Non-modal "What's new" corner card. No backdrop, no focus trap, no scroll lock. Sits above
 * the EmergencyPauseFooter (fixed bottom-0, ~56px) and below every modal layer and the toasts.
 *
 * CTAs are navigation only: the handler acknowledges the item and calls navigate(href), and
 * nothing else. No wallet, wagmi or contract code is reachable from here.
 */
export default function WhatsNewCard() {
  const ctx = useWhatsNewContext();
  const navigate = useNavigate();

  if (!ctx || !ctx.isOpen || ctx.items.length === 0) return null;
  const { items, ack, ackAll, snooze } = ctx;

  const handleCta = (item: WhatsNewItem) => {
    const href = item.cta?.href;
    if (!isInternalHref(href)) return;
    ack(item.id);
    navigate(href);
  };

  const subtitle = items.length === 1 ? '1 update you may have missed' : `${items.length} updates you may have missed`;

  return (
    <section
      aria-label="What's new in Phoenix"
      className="fixed bottom-20 left-3 right-3 z-[45] flex max-h-[calc(100vh-7rem)] flex-col rounded-2xl animate-slide-in-right sm:left-auto sm:right-6 sm:w-[380px]"
      style={{
        background: '#0A1C28',
        border: '1px solid rgba(255,255,255,0.12)',
        boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
      }}
    >
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-[18px]">
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 text-lg font-semibold text-pxusd-white">What's new in Phoenix</h2>
          <div className="text-[13px]" style={{ color: MUTED }}>
            {subtitle}
          </div>
        </div>
        <button
          type="button"
          onClick={snooze}
          aria-label="Hide until next visit"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-lg transition hover:bg-[rgba(255,255,255,0.08)] sm:h-8 sm:w-8"
          style={{ color: MUTED }}
        >
          <CloseIcon />
        </button>
      </div>
      <div className="flex min-h-0 flex-col gap-2.5 overflow-y-auto px-3">
        {items.map((item) => (
          <ItemRow key={item.id} item={item} onAck={ack} onCta={handleCta} />
        ))}
      </div>
      <div className="flex items-center justify-between px-5 pb-4 pt-3">
        <button
          type="button"
          onClick={ackAll}
          className="min-h-[44px] sm:min-h-0 py-1.5 text-[13px] font-medium transition hover:text-white"
          style={{ color: MUTED }}
        >
          Dismiss all
        </button>
        <button
          type="button"
          onClick={snooze}
          className="min-h-[44px] sm:min-h-0 py-1.5 text-[13px] font-medium transition hover:text-white"
          style={{ color: MUTED }}
        >
          Remind me later
        </button>
      </div>
    </section>
  );
}

export { WhatsNewCard };
