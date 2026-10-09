"use client";

import {
  Building2,
  Check,
  ChevronsUpDown,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LanguageMenuItems } from "@/components/layout/language-switcher";
import { useSession } from "@/features/auth/session-provider";
import { InstallAppMenuItem } from "@/features/pwa/install-app";
import { useT } from "@/lib/i18n";
import { ApiError } from "@/services/api-client";
import { initials } from "@/utils/format";

export const roleLabel = { OWNER: "Owner", STAFF: "Staff" } as const;

export function UserMenu() {
  const { session, organization, switchOrganization, logout } = useSession();
  const { user, memberships } = session;
  const { t } = useT();

  const onSwitch = async (organizationId: string) => {
    if (organizationId === organization.id) return;
    try {
      await switchOrganization(organizationId);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("account.switchFailed"));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-10 gap-2 px-2" aria-label={t("account.menu")}>
          <Avatar className="size-8">
            <AvatarFallback className="bg-brand-tint text-xs font-semibold text-brand-navy">
              {initials(user.full_name)}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-40 flex-col items-start text-left leading-tight sm:flex">
            <span className="truncate text-sm font-medium">{user.full_name}</span>
            <span className="truncate text-xs text-muted-foreground">{organization.name}</span>
          </span>
          <ChevronsUpDown className="hidden size-4 text-muted-foreground sm:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate font-medium">{user.full_name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          {t("account.businesses")}
        </DropdownMenuLabel>
        <DropdownMenuGroup>
          {memberships.map((m) => (
            <DropdownMenuItem
              key={m.organization_id}
              onSelect={() => void onSwitch(m.organization_id)}
            >
              <Building2 />
              <span className="flex-1 truncate">{m.organization_name}</span>
              {m.organization_id === organization.id ? (
                <Check className="text-brand-blue" aria-label={t("account.currentBusiness")} />
              ) : (
                <Badge variant="outline" className="text-[10px]">
                  {m.role === "OWNER" ? t("account.owner") : t("account.staff")}
                </Badge>
              )}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem asChild>
            <Link href="/onboarding">
              <Plus /> {t("account.addBusiness")}
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <LanguageMenuItems />
        <DropdownMenuSeparator />
        <InstallAppMenuItem />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> {t("account.settings")}
          </Link>
        </DropdownMenuItem>
        {session.platform_role ? (
          <DropdownMenuItem asChild>
            <Link href="/admin">
              <ShieldCheck /> {t("account.adminConsole")}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut /> {t("account.logOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
