import { Logo } from "@/components/layout/logo";
import { ApiStatus } from "@/features/system/components/api-status";

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-1">
          <Logo className="text-base" />
          <p>Business management for small Indian businesses. A PaviqLabs product.</p>
        </div>
        <ApiStatus />
      </div>
    </footer>
  );
}
