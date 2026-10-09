"use client";

import { Loader2, MailWarning, MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { roleLabel } from "@/features/auth/components/user-menu";
import { ApiError } from "@/services/api-client";
import { invitationService } from "@/services/invitation-service";
import type { Invitation } from "@/types/auth";
import { formatDate } from "@/utils/format";

/** Invitations that haven't been accepted yet, with Resend / Cancel. */
export function PendingInvitations({
  invitations,
  onChanged,
}: {
  invitations: Invitation[];
  onChanged: () => void;
}) {
  if (invitations.length === 0) return null;
  return (
    <div className="mt-6 space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">Invitations not yet accepted</h3>
      <ul className="divide-y rounded-xl border">
        {invitations.map((invitation) => (
          <InvitationRow key={invitation.id} invitation={invitation} onChanged={onChanged} />
        ))}
      </ul>
    </div>
  );
}

function InvitationRow({
  invitation,
  onChanged,
}: {
  invitation: Invitation;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const expired = invitation.status === "EXPIRED";
  const failed = invitation.email_status === "FAILED";

  const resend = async () => {
    setBusy(true);
    try {
      const result = await invitationService.resend(invitation.id);
      if (result.data.email_status === "SENT") toast.success(result.message);
      else toast.warning(result.message);
      onChanged();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Couldn't resend. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    try {
      toast.success(await invitationService.revoke(invitation.id));
      onChanged();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Couldn't cancel. Please try again.");
    }
  };

  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="truncate font-medium">{invitation.email}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{roleLabel[invitation.role]}</span>
          <span>·</span>
          {expired ? (
            <span>Expired {formatDate(invitation.expires_at)}</span>
          ) : (
            <span>Link works until {formatDate(invitation.expires_at)}</span>
          )}
          {failed ? (
            <span className="inline-flex items-center gap-1 text-destructive">
              <MailWarning className="size-3.5" aria-hidden /> Email not sent yet, retrying
            </span>
          ) : null}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {expired ? (
          <Badge variant="outline">Expired</Badge>
        ) : (
          <Badge variant="secondary">Pending</Badge>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={`Actions for the invitation to ${invitation.email}`}
            >
              {busy ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void resend()}>Resend invitation</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmCancel(true)}>
              Cancel invitation
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={`Cancel the invitation to ${invitation.email}?`}
        description="The link in their email will stop working. You can invite them again later."
        confirmLabel="Cancel invitation"
        destructive
        onConfirm={cancel}
      />
    </li>
  );
}
