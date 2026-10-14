import Image from "next/image";
import Link from "next/link";

import { cn } from "@/lib/utils";

interface LogoProps {
  href?: string;
  /** "light" for navy backgrounds (sidebar), "dark" for white backgrounds. */
  variant?: "dark" | "light";
  /** "md" in headers and menus, "lg" for standalone pages (sign-in, not found). */
  size?: "md" | "lg";
  className?: string;
}

/**
 * The PaviqBiz logo (PaviqLabs artwork in public/brand). The light variant has white text for
 * the navy sidebar; the gold accents are the same in both.
 */
export function Logo({ href = "/", variant = "dark", size = "md", className }: LogoProps) {
  return (
    <Link
      href={href}
      className={cn("inline-flex shrink-0 items-center", className)}
      aria-label="PaviqBiz home"
    >
      <Image
        src={
          variant === "light" ? "/brand/paviqbiz-logo-light-96.png" : "/brand/paviqbiz-logo-96.png"
        }
        alt="PaviqBiz"
        width={337}
        height={96}
        priority
        unoptimized // already sized for 1x/2x screens
        className={cn("w-auto", size === "lg" ? "h-11" : "h-8")}
      />
    </Link>
  );
}
