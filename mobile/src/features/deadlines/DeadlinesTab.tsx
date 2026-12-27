import { createContext, ReactNode, useContext, useMemo } from 'react';
import { useWeekModel } from '../../state/root';
import { DeadlinesModel } from './DeadlinesModel';

const Tab = createContext<DeadlinesModel | null>(null);

/** The tab bar and the screen share one request, scoped to this timetable. */
export function DeadlinesProvider({ children }: { children: ReactNode }) {
  const week = useWeekModel();
  const model = useMemo(() => new DeadlinesModel(week.services), [week]);
  return <Tab.Provider value={model}>{children}</Tab.Provider>;
}

export function useDeadlinesTab() {
  const model = useContext(Tab);
  if (!model) throw new Error('Missing DeadlinesProvider');
  return model;
}
