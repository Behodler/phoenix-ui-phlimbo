import { useQuery } from '@tanstack/react-query';
import { log } from '../utils/logger';
import { parseWhatsNew, type WhatsNewItem } from '../components/whatsNew/whatsNewLogic';

/**
 * Root-relative so it resolves on every host CloudFront serves the UI from (and under the
 * router's nested paths). The file lives only in S3, uploaded by hand; under `yarn dev` the
 * vite proxy forwards it to the live copy. See docs/WHATS_NEW.md.
 */
export const WHATS_NEW_URL = '/whats-new.json';

export const WHATS_NEW_QUERY_KEY = ['whats-new'] as const;

/**
 * Fetches and validates the announcements. Every failure mode (network error, non-OK status,
 * non-JSON body, wrong shape) resolves to `[]` so the card silently renders nothing.
 */
export async function fetchWhatsNew(): Promise<WhatsNewItem[]> {
  try {
    const response = await fetch(WHATS_NEW_URL, { headers: { accept: 'application/json' } });
    if (!response.ok) {
      log.warn(`whats-new.json returned ${response.status}: ${response.statusText}`);
      return [];
    }
    const json: unknown = await response.json();
    if (!Array.isArray(json)) {
      log.warn('whats-new.json is not an array; ignoring it');
      return [];
    }
    return parseWhatsNew(json);
  } catch (error) {
    log.warn('Unable to load whats-new.json:', error);
    return [];
  }
}

export interface UseWhatsNewResult {
  items: WhatsNewItem[];
  isLoading: boolean;
}

/** Wallet-free and chain-independent: the announcements are plain static JSON. */
export function useWhatsNew(): UseWhatsNewResult {
  const { data, isLoading } = useQuery({
    queryKey: WHATS_NEW_QUERY_KEY,
    queryFn: fetchWhatsNew,
    staleTime: 5 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return { items: data ?? [], isLoading };
}

export default useWhatsNew;
