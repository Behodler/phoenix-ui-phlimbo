import { createContext, useContext } from 'react';
import type { WhatsNewItem } from './whatsNewLogic';

export interface WhatsNewContextValue {
  /** Items to show now. Empty while loading, suppressed, or when nothing is unacknowledged. */
  items: WhatsNewItem[];
  /** True when the card is open (not snoozed for this visit). */
  isOpen: boolean;
  ack: (id: string) => void;
  ackAll: () => void;
  /** Hide the card until the next visit (sessionStorage). */
  snooze: () => void;
  /** Reopen the card and clear the snooze. */
  reopen: () => void;
}

export const WhatsNewContext = createContext<WhatsNewContextValue | null>(null);

/** Returns null outside a provider, so consumers degrade to rendering nothing. */
export function useWhatsNewContext(): WhatsNewContextValue | null {
  return useContext(WhatsNewContext);
}
