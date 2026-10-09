import { LinkIcon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Shown when an emailed link is missing, broken, expired or already used. */
export function LinkProblem({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action: { href: string; label: string };
}) {
  return (
    <Card>
      <CardHeader>
        <LinkIcon className="size-8 text-muted-foreground" aria-hidden />
        <CardTitle className="text-xl text-brand-navy">{title}</CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild className="w-full">
          <Link href={action.href}>{action.label}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export const INCOMPLETE_LINK =
  "This link is incomplete. Open it straight from the email, or copy the whole link.";
