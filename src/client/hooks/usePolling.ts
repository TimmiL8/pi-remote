import { useEffect, useRef } from "react";

/** Calls `fn` right away and then every `ms`, until the component unmounts or `deps` change. */
export function usePolling(fn: () => unknown, ms: number, deps: unknown[] = []) {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    fnRef.current();
    const timer = setInterval(() => fnRef.current(), ms);
    return () => clearInterval(timer);
  }, [ms, ...deps]);
}
