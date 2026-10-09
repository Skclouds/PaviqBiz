import { Boxes, IndianRupee, ListChecks, ReceiptText, ShoppingCart, Users } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";

const features = [
  {
    icon: Users,
    title: "Customers",
    body: "Every customer's contact details, purchases and pending dues in one place.",
  },
  {
    icon: ShoppingCart,
    title: "Sales",
    body: "Create a sale in seconds with products, quantities and automatic totals.",
  },
  {
    icon: IndianRupee,
    title: "Payments",
    body: "Record full or partial payments and see exactly who still owes you.",
  },
  {
    icon: ReceiptText,
    title: "Expenses",
    body: "Log rent, salaries and purchases by category to know where money goes.",
  },
  {
    icon: ListChecks,
    title: "Tasks",
    body: "Assign work to staff with due dates and priorities so nothing slips.",
  },
  {
    icon: Boxes,
    title: "Inventory",
    body: "Track stock levels and get alerted before your best sellers run out.",
  },
];

export function FeatureGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {features.map(({ icon: Icon, title, body }) => (
        <Card key={title} className="gap-0 py-6 transition-shadow hover:shadow-md">
          <CardContent className="space-y-3 px-6">
            <span className="flex size-10 items-center justify-center rounded-xl bg-brand-tint text-brand-blue">
              <Icon className="size-5" aria-hidden />
            </span>
            <h3 className="font-semibold text-brand-navy">{title}</h3>
            <p className="text-sm text-muted-foreground">{body}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
