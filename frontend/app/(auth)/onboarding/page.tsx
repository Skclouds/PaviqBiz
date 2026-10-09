import type { Metadata } from "next";

import { OnboardingForm } from "@/features/organization/components/onboarding-form";

export const metadata: Metadata = { title: "Set up your business" };

export default function OnboardingPage() {
  return <OnboardingForm />;
}
