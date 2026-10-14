import { ApiError } from "@/lib/api";

/** Retries only problems that can go away (network, server errors); never 4xx answers. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 2;
}
