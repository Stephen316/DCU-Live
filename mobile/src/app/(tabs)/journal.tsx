import { lazy, Suspense } from 'react';
import { loadJournal } from '../../features/journal/loadJournal';
import { LoadingScreen } from '../../ui/LoadingScreen';

const JournalScreen = lazy(() => loadJournal().then((module) => ({ default: module.JournalScreen })));

export default function JournalRoute() {
  return <Suspense fallback={<LoadingScreen />}><JournalScreen /></Suspense>;
}
