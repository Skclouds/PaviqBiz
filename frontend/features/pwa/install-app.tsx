"use client";

import { Download, Share } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  installState,
  promptInstall,
  serverInstallState,
  subscribeInstall,
} from "@/features/pwa/install-store";
import { useT } from "@/lib/i18n";

export function useInstallState() {
  return useSyncExternalStore(subscribeInstall, installState, serverInstallState);
}

/** "Install app" in the account menu: the browser's prompt, or the iPhone steps. Hidden when
 * already installed or when the browser can't install apps. */
export function InstallAppMenuItem() {
  const { t } = useT();
  const state = useInstallState();
  const [showIos, setShowIos] = useState(false);
  if (state === "installed" || state === "unavailable") return null;
  return (
    <>
      <DropdownMenuItem
        onSelect={() => {
          if (state === "prompt") void promptInstall();
          else setShowIos(true);
        }}
      >
        <Download /> {t("pwa.install")}
      </DropdownMenuItem>
      <IosInstallDialog open={showIos} onOpenChange={setShowIos} />
    </>
  );
}

export function IosInstallDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("pwa.installTitle")}</DialogTitle>
          <DialogDescription>{t("pwa.installDescription")}</DialogDescription>
        </DialogHeader>
        <p className="flex items-start gap-2 text-sm">
          <Share className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
          {t("pwa.iosSteps")}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("pwa.notNow")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
