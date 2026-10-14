import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { AssistantView } from "@/features/assistant/components/assistant-view";

export const metadata: Metadata = { title: "Assistant" };

// Reads ?q= (a question to start with) and ?c= (a conversation), known only per request.
export default function AssistantPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[32rem]" />}>
      <AssistantView />
    </Suspense>
  );
}
