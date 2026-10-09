"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, UserPlus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { FormAlert } from "@/components/forms/form-alert";
import { FormField, fieldAria } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { inviteMemberSchema, type InviteMemberValues } from "@/features/organization/schemas";
import { applyApiErrors } from "@/lib/form-errors";
import { invitationService } from "@/services/invitation-service";

/** Invite someone by email. They join by opening the link, with or without an account. */
export function InviteMemberDialog({
  onInvited,
  disabledReason,
}: {
  onInvited: () => void;
  /** Shown instead of the form, e.g. until the owner's own email is confirmed. */
  disabledReason?: string;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteMemberValues>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: "", role: "STAFF" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await invitationService.create(values.email, values.role);
      // The API says whether the email really went out; never claim it did if it didn't.
      if (result.data.email_status === "SENT") toast.success(result.message);
      else toast.warning(result.message);
      reset();
      setOpen(false);
      onInvited();
    } catch (error) {
      setFormError(applyApiErrors(error, setError, ["email", "role"]));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          reset();
          setFormError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlus /> Invite member
        </Button>
      </DialogTrigger>
      <DialogContent>
        {disabledReason ? (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Confirm your email first</DialogTitle>
              <DialogDescription>{disabledReason}</DialogDescription>
            </DialogHeader>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Invite a team member</DialogTitle>
              <DialogDescription>
                We&apos;ll email them a link to join. It works for 7 days, and they can create their
                account from it if they don&apos;t have one.
              </DialogDescription>
            </DialogHeader>
            <FormAlert message={formError} />
            <FormField id="invite-email" label="Email" error={errors.email?.message}>
              <Input
                id="invite-email"
                type="email"
                inputMode="email"
                autoComplete="off"
                autoFocus
                {...fieldAria("invite-email", errors.email?.message)}
                {...register("email")}
              />
            </FormField>
            <FormField id="invite-role" label="Role" error={errors.role?.message}>
              <Controller
                control={control}
                name="role"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="invite-role" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="STAFF">Staff — day-to-day work</SelectItem>
                      <SelectItem value="OWNER">Owner — full control</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <DialogFooter>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : null}
                Send invitation
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
