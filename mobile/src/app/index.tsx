import { Redirect } from "expo-router";

import { ErrorState, LoadingState } from "@/components/ui";
import { useAuth } from "@/lib/auth";

/** Start: restore the stored sign-in, then go to the dashboard or the sign-in screen. */
export default function Index() {
  const { status, t, retry } = useAuth();
  if (status === "loading") return <LoadingState label={t("common.loading")} />;
  if (status === "unreachable") {
    return <ErrorState message={t("common.offline")} retryLabel={t("common.retry")} onRetry={retry} />;
  }
  return <Redirect href={status === "signedIn" ? "/dashboard" : "/login"} />;
}
