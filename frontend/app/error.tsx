"use client";

import { useEffect } from "react";

import { ErrorState } from "@/components/common/error-state";

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Technical details stay in the console / server logs, never in the UI.
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <ErrorState className="w-full max-w-md" onRetry={reset} />
    </div>
  );
}
