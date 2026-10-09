"use client";

import { Archive, ArchiveRestore, Check, Pencil, Plus, Tags, X } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiResource } from "@/hooks/use-api-resource";
import { ApiError } from "@/services/api-client";
import { expenseService } from "@/services/expense-service";
import type { ExpenseCategory } from "@/types/expense";

/** Owner-only: add, rename, archive and restore expense categories. */
export function ManageCategoriesDialog({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const fetchAll = useCallback(
    (signal: AbortSignal) => (open ? expenseService.categories(signal, true) : Promise.resolve([])),
    [open],
  );
  const list = useApiResource(fetchAll);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      toast.success(success);
      list.reload();
      onChanged();
      return true;
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Something went wrong.");
      return false;
    }
  };

  const add = async () => {
    const name = newName.trim();
    if (name.length < 2) return;
    if (await run(() => expenseService.createCategory(name), `${name} added`)) setNewName("");
  };

  const rename = async () => {
    if (!editing || editing.name.trim().length < 2) return;
    if (
      await run(
        () => expenseService.renameCategory(editing.id, editing.name.trim()),
        "Category renamed",
      )
    ) {
      setEditing(null);
    }
  };

  const toggle = (c: ExpenseCategory) =>
    run(
      () =>
        c.is_archived ? expenseService.restoreCategory(c.id) : expenseService.archiveCategory(c.id),
      c.is_archived ? `${c.name} restored` : `${c.name} archived`,
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Tags /> Categories
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Expense categories</DialogTitle>
          <DialogDescription>
            Archived categories stay on past expenses but can&apos;t be picked for new ones.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New category, e.g. Packaging"
            aria-label="New category name"
            maxLength={60}
          />
          <Button type="submit" disabled={newName.trim().length < 2}>
            <Plus /> Add
          </Button>
        </form>

        {!list.data ? (
          <Skeleton className="h-40" />
        ) : (
          <ul className="divide-y">
            {list.data.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
                {editing?.id === c.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void rename();
                    }}
                  >
                    <Input
                      value={editing.name}
                      onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                      aria-label={`New name for ${c.name}`}
                      autoFocus
                      maxLength={60}
                    />
                    <Button type="submit" size="icon" aria-label="Save name">
                      <Check />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => setEditing(null)}
                      aria-label="Cancel rename"
                    >
                      <X />
                    </Button>
                  </form>
                ) : (
                  <>
                    <span className={c.is_archived ? "flex-1 text-muted-foreground" : "flex-1"}>
                      {c.name}
                      {c.is_archived ? (
                        <Badge variant="outline" className="ml-2">
                          Archived
                        </Badge>
                      ) : null}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setEditing({ id: c.id, name: c.name })}
                      aria-label={`Rename ${c.name}`}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void toggle(c)}
                      aria-label={c.is_archived ? `Restore ${c.name}` : `Archive ${c.name}`}
                    >
                      {c.is_archived ? <ArchiveRestore /> : <Archive />}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
