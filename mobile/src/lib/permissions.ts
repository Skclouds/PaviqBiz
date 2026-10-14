import { useAuth } from "@/lib/auth";

/** UI hint only: the API checks every permission again on each request. */
export function useCan(): (permission: string) => boolean {
  const { session } = useAuth();
  const granted = session?.organization?.permissions ?? [];
  return (permission) => granted.includes(permission);
}

/** Query keys start with the business id, so one business's data can never answer another's. */
export function useOrgKey(): (...parts: unknown[]) => unknown[] {
  const { session } = useAuth();
  const orgId = session?.organization?.id ?? "none";
  return (...parts) => [orgId, ...parts];
}
