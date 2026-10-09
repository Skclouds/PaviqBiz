"use client";

import { MoreHorizontal, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { roleLabel } from "@/features/auth/components/user-menu";
import { useSession } from "@/features/auth/session-provider";
import { InviteMemberDialog } from "@/features/organization/components/invite-member-dialog";
import { PendingInvitations } from "@/features/organization/components/pending-invitations";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { invitationService } from "@/services/invitation-service";
import { organizationService } from "@/services/organization-service";
import type { Invitation, Member, Role } from "@/types/auth";
import { formatDate, initials } from "@/utils/format";

export function TeamSettings() {
  const { session, can, reload: reloadSession } = useSession();
  const { data: members, error, loading, reload } = useApiResource(organizationService.listMembers);
  const [busyId, setBusyId] = useState<string | null>(null);
  const canManage = can("members:manage");
  const invitations = useApiResource(canManage ? invitationService.list : noInvitations);
  const refresh = () => {
    reload();
    invitations.reload();
  };

  const run = async (member: Member, action: () => Promise<void>, success: string) => {
    setBusyId(member.id);
    try {
      await action();
      toast.success(success);
      // Changing your own membership changes what you can see.
      if (member.user_id === session.user.id) await reloadSession();
      else reload();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Something went wrong. Please try again.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const changeRole = (member: Member, role: Role) =>
    run(
      member,
      () => organizationService.changeRole(member.id, role).then(() => undefined),
      `${member.full_name} is now ${roleLabel[role].toLowerCase()}`,
    );

  const remove = (member: Member) =>
    run(member, () => organizationService.removeMember(member.id), `${member.full_name} removed`);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="text-brand-navy">Team</CardTitle>
          <CardDescription>
            Owners can change everything. Staff can work in the business but can&apos;t manage
            settings or people.
          </CardDescription>
        </div>
        {canManage ? (
          <InviteMemberDialog
            onInvited={invitations.reload}
            disabledReason={
              session.user.email_verified
                ? undefined
                : `To protect your team from spam, confirm ${session.user.email} first. Use the link we emailed you, or resend it from the banner at the top of the page.`
            }
          />
        ) : null}
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState onRetry={reload} />
        ) : loading && !members ? (
          <div className="grid gap-3">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : !members?.length ? (
          <EmptyState icon={Users} title="No team members yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="hidden md:table-cell">Joined</TableHead>
                {canManage ? (
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
                <TableRow key={member.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8">
                        <AvatarFallback className="bg-brand-tint text-xs text-brand-navy">
                          {initials(member.full_name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {member.full_name}
                          {member.user_id === session.user.id ? (
                            <span className="text-muted-foreground"> (you)</span>
                          ) : null}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={member.role === "OWNER" ? "default" : "secondary"}>
                      {roleLabel[member.role]}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {formatDate(member.joined_at)}
                  </TableCell>
                  {canManage ? (
                    <TableCell>
                      <MemberActions
                        member={member}
                        disabled={busyId === member.id}
                        onChangeRole={(role) => void changeRole(member, role)}
                        onRemove={() => remove(member)}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {canManage && invitations.data ? (
          <PendingInvitations invitations={invitations.data} onChanged={refresh} />
        ) : null}
      </CardContent>
    </Card>
  );
}

const noInvitations = async () => [] as Invitation[];

function MemberActions({
  member,
  disabled,
  onChangeRole,
  onRemove,
}: {
  member: Member;
  disabled: boolean;
  onChangeRole: (role: Role) => void;
  onRemove: () => Promise<void>;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const nextRole: Role = member.role === "OWNER" ? "STAFF" : "OWNER";
  return (
    <div className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={`Actions for ${member.full_name}`}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onChangeRole(nextRole)}>
            Make {roleLabel[nextRole].toLowerCase()}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
            Remove from team
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={`Remove ${member.full_name}?`}
        description="They will immediately lose access to this business. Their account is not deleted."
        confirmLabel="Remove"
        destructive
        onConfirm={onRemove}
      />
    </div>
  );
}
