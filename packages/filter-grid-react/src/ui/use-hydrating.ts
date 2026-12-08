"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";

const subscribeNothing = () => () => undefined;

export function useServerSnapshot(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => false,
    () => true,
  );
}

export function useHydrating(): boolean {
  const server = useServerSnapshot();
  const [hydrated, setHydrated] = useState(false);
  useLayoutEffect(() => {
    if (server) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- React swaps a server snapshot in a passive effect, which can land after paint, and the saved layout must replace the server's before paint.
      setHydrated(true);
    }
  }, [server]);
  return server && !hydrated;
}
