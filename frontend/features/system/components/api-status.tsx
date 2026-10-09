"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { systemService } from "@/services/system-service";

type Status = "checking" | "online" | "offline";

const labels: Record<Status, string> = {
  checking: "Checking API…",
  online: "API online",
  offline: "API unreachable",
};

/** Small footer pill that proves the browser → FastAPI connection works. */
export function ApiStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const controller = new AbortController();
    systemService
      .getHealth(controller.signal)
      .then(() => setStatus("online"))
      .catch(() => {
        if (!controller.signal.aborted) setStatus("offline");
      });
    return () => controller.abort();
  }, []);

  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium"
    >
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full",
          status === "online" && "bg-success",
          status === "offline" && "bg-destructive",
          status === "checking" && "animate-pulse bg-muted-foreground",
        )}
      />
      {labels[status]}
    </span>
  );
}
