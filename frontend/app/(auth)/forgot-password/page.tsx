import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/features/account/components/forgot-password-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function Page() {
  return <ForgotPasswordForm />;
}
