import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, View } from 'react-native';

/** Keep the pager and its grid mounted while the browser hides an inactive tab. */
export function useTimetableWidth() {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState(0);

  // Web's first onLayout arrives after paint. Measure both levels before showing the tab.
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const element = ref.current as unknown as HTMLElement | null;
    const initial = element?.getBoundingClientRect().width;
    if (initial) setWidth(initial);
  }, []);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    // display: none reports zero. The next visible layout will pick up any resize.
    if (next > 0 || Platform.OS !== 'web') setWidth(next);
  }, []);

  return { ref, width, onLayout };
}
