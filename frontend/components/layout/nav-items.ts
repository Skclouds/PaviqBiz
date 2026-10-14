import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Boxes,
  HandCoins,
  IndianRupee,
  LayoutDashboard,
  ListChecks,
  Package,
  ReceiptText,
  Send,
  Settings,
  Sparkles,
  ShoppingCart,
  Truck,
  Users,
  Warehouse,
} from "lucide-react";

import type { Key } from "@/lib/i18n";
import type { Permission } from "@/types/auth";

export interface NavItem {
  label: string;
  /** Translated label (Phase 18). */
  labelKey: Key;
  href: string;
  icon: LucideIcon;
  /** Not built yet: rendered as a disabled "Soon" item. */
  comingSoon?: boolean;
  /** Hidden from people without this permission (the page and API also refuse them). */
  permission?: Permission;
}

export const dashboardNav: NavItem[] = [
  { label: "Dashboard", labelKey: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard },
  {
    label: "Assistant",
    labelKey: "nav.assistant",
    href: "/assistant",
    icon: Sparkles,
    permission: "assistant:use",
  },
  { label: "Customers", labelKey: "nav.customers", href: "/customers", icon: Users },
  { label: "Sales", labelKey: "nav.sales", href: "/sales", icon: ShoppingCart },
  { label: "Products", labelKey: "nav.products", href: "/products", icon: Package },
  { label: "Payments", labelKey: "nav.payments", href: "/payments", icon: IndianRupee },
  {
    label: "Collections",
    labelKey: "nav.collections",
    href: "/collections",
    icon: HandCoins,
    permission: "collections:view",
  },
  {
    label: "Messages",
    labelKey: "nav.messages",
    href: "/messages",
    icon: Send,
    permission: "messages:view",
  },
  { label: "Expenses", labelKey: "nav.expenses", href: "/expenses", icon: ReceiptText },
  { label: "Tasks", labelKey: "nav.tasks", href: "/tasks", icon: ListChecks },
  { label: "Inventory", labelKey: "nav.inventory", href: "/inventory", icon: Boxes },
  {
    label: "Purchases",
    labelKey: "nav.purchases",
    href: "/purchases",
    icon: Warehouse,
    permission: "purchases:view",
  },
  {
    label: "Suppliers",
    labelKey: "nav.suppliers",
    href: "/suppliers",
    icon: Truck,
    permission: "suppliers:view",
  },
  { label: "Reports", labelKey: "nav.reports", href: "/reports", icon: BarChart3 },
  { label: "Settings", labelKey: "nav.settings", href: "/settings", icon: Settings },
];
