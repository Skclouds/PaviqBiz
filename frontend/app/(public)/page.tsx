import { ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { FeatureGrid } from "@/features/marketing/components/feature-grid";
import { HeroPreview } from "@/features/marketing/components/hero-preview";

const highlights = ["Works on any phone", "Rupee-first, GST-ready", "Your data stays private"];

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-b from-brand-tint via-background to-background"
        />
        <div
          aria-hidden
          className="absolute -top-32 -right-32 -z-10 size-96 rounded-full bg-brand-sky/20 blur-3xl"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-2">
          <div className="space-y-6">
            <span className="inline-flex items-center rounded-full border bg-card px-3 py-1 text-xs font-medium text-brand-blue">
              Built for small Indian businesses
            </span>
            <h1 className="text-4xl font-bold tracking-tight text-balance text-brand-navy sm:text-5xl">
              Run your whole business from one simple app.
            </h1>
            <p className="max-w-xl text-lg text-pretty text-muted-foreground">
              Track customers, sales, payments, expenses, tasks and stock — without spreadsheets or
              notebooks. Know who owes you money and what needs doing today.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/signup">
                  Start free <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/login">I already have an account</Link>
              </Button>
            </div>
            <ul className="flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:gap-5">
              {highlights.map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <HeroPreview />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 max-w-2xl space-y-2">
          <h2 className="text-3xl font-semibold tracking-tight text-brand-navy">
            Everything your business runs on
          </h2>
          <p className="text-muted-foreground">
            Six simple modules that work together, so your dashboard always shows the real picture.
          </p>
        </div>
        <FeatureGrid />
      </section>
    </>
  );
}
