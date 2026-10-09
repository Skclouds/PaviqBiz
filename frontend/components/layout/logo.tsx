import Link from "next/link";

import { cn } from "@/lib/utils";

interface LogoProps {
  href?: string;
  /** "light" for navy backgrounds (sidebar), "dark" for white backgrounds. */
  variant?: "dark" | "light";
  className?: string;
}

export function Logo({ href = "/", variant = "dark", className }: LogoProps) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}
      aria-label="PaviqBiz home"
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-blue to-brand-navy text-sm font-bold text-white shadow-sm">
        P
      </span>
      <span className={cn("text-lg", variant === "light" ? "text-white" : "text-brand-navy")}>
        Paviq<span className={variant === "light" ? "text-brand-sky" : "text-brand-blue"}>Biz</span>
      </span>
    </Link>
  );
}
