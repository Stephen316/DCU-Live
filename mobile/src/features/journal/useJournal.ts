import { PrefKey } from '../../data/storage';
import { usePrefJSON } from '../../state/hooks';
import { useRoot } from '../../state/root';
import { StoredJournalItem } from './journalData';

export function useJournal() {
  const { user } = useRoot();
  return usePrefJSON<StoredJournalItem[]>(PrefKey.journalEntries + ':' + (user?.id ?? 'preview'), []);
}
