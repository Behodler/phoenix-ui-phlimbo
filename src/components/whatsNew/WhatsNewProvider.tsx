import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { MAINTENANCE_MODE } from '../../config/maintenance';
import { useWhatsNew } from '../../hooks/useWhatsNew';
import {
  addAcked,
  readAcked,
  readDisclaimerAcknowledged,
  readSnoozed,
  visibleItems,
  writeSnoozed,
} from './whatsNewLogic';
import { WhatsNewContext, type WhatsNewContextValue } from './whatsNewContext';

/**
 * How often to re-check the DisclaimerModal's localStorage flag while it is still unset.
 * The modal writes it in this same tab, which fires no `storage` event, and the modal's own
 * behaviour is deliberately left untouched. The poll is a local read and stops once set.
 */
const DISCLAIMER_POLL_MS = 1000;

export interface WhatsNewProviderProps {
  children: ReactNode;
  /** Test seam; defaults to the app's MAINTENANCE_MODE flag. */
  maintenance?: boolean;
  /** Test seam for the age calculation; defaults to Date.now() at render. */
  now?: number;
}

export function WhatsNewProvider({ children, maintenance = MAINTENANCE_MODE, now }: WhatsNewProviderProps) {
  const { items: allItems, isLoading } = useWhatsNew();
  const [acked, setAcked] = useState<string[]>(() => readAcked());
  const [snoozed, setSnoozed] = useState<boolean>(() => readSnoozed());
  const [disclaimerAcked, setDisclaimerAcked] = useState<boolean>(() => readDisclaimerAcknowledged());

  useEffect(() => {
    if (disclaimerAcked) return;
    const check = () => {
      if (readDisclaimerAcknowledged()) setDisclaimerAcked(true);
    };
    const timer = setInterval(check, DISCLAIMER_POLL_MS);
    window.addEventListener('storage', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', check);
    };
  }, [disclaimerAcked]);

  const suppressed = maintenance || !disclaimerAcked || isLoading;

  const items = useMemo(
    () => (suppressed ? [] : visibleItems(allItems, acked, now ?? Date.now())),
    [suppressed, allItems, acked, now],
  );

  const ack = useCallback((id: string) => {
    setAcked(addAcked([id]));
  }, []);

  const ackAll = useCallback(() => {
    setAcked(addAcked(items.map((item) => item.id)));
  }, [items]);

  const snooze = useCallback(() => {
    writeSnoozed(true);
    setSnoozed(true);
  }, []);

  const reopen = useCallback(() => {
    writeSnoozed(false);
    setSnoozed(false);
  }, []);

  const value = useMemo<WhatsNewContextValue>(
    () => ({ items, isOpen: !snoozed, ack, ackAll, snooze, reopen }),
    [items, snoozed, ack, ackAll, snooze, reopen],
  );

  return <WhatsNewContext.Provider value={value}>{children}</WhatsNewContext.Provider>;
}

export default WhatsNewProvider;
