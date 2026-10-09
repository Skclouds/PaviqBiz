"use client";

import { useCallback, useEffect, useState } from "react";

interface ResourceState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

/**
 * Loads data from a service function and exposes { data, error, loading, reload }.
 * `fetcher` must be stable (a service method or a useCallback), or it will refetch every render.
 */
export function useApiResource<T>(fetcher: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<ResourceState<T>>({
    data: undefined,
    error: undefined,
    loading: true,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetcher(controller.signal).then(
      (data) => setState({ data, error: undefined, loading: false }),
      (error: unknown) => {
        if (!controller.signal.aborted) setState((s) => ({ ...s, error, loading: false }));
      },
    );
    return () => controller.abort();
  }, [fetcher, version]);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: undefined }));
    setVersion((v) => v + 1);
  }, []);

  return { ...state, reload };
}
