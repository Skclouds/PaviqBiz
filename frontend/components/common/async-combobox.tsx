"use client";

import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";

export interface ComboboxOption<T> {
  id: string;
  label: string;
  description?: string;
  value: T;
}

interface AsyncComboboxProps<T> {
  id?: string;
  /** Currently selected option (label shown on the button). */
  selected: { id: string; label: string } | null;
  onSelect: (option: ComboboxOption<T> | null) => void;
  /** Called (debounced) as the user types; must respect the AbortSignal. */
  search: (query: string, signal: AbortSignal) => Promise<ComboboxOption<T>[]>;
  placeholder: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
  /** Extra content at the bottom of the list. */
  footer?: ReactNode;
  /** Offers "Add “<typed text>”" as the last option, e.g. to create a customer or custom line. */
  onCreate?: (query: string) => void;
  createLabel?: (query: string) => string;
  "aria-invalid"?: boolean;
}

/** A searchable picker backed by an API search (results are not filtered client-side). */
export function AsyncCombobox<T>({
  id,
  selected,
  onSelect,
  search,
  placeholder,
  searchPlaceholder = "Type to search…",
  emptyText = "No matches",
  clearable = false,
  disabled,
  className,
  footer,
  onCreate,
  createLabel = (q) => `Add “${q}”`,
  "aria-invalid": ariaInvalid,
}: AsyncComboboxProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 250);
  const [results, setResults] = useState<ComboboxOption<T>[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    search(debouncedQuery.trim(), controller.signal).then(
      (options) => {
        setResults(options);
        setLoading(false);
      },
      () => {
        if (!controller.signal.aborted) setLoading(false);
      },
    );
    return () => controller.abort();
  }, [open, debouncedQuery, search]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setLoading(true);
        else setQuery("");
      }}
    >
      <div className={cn("relative", className)}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={ariaInvalid}
            disabled={disabled}
            className={cn(
              "w-full justify-between font-normal",
              !selected && "text-muted-foreground",
              clearable && selected && "pr-9",
            )}
          >
            <span className="truncate">{selected?.label ?? placeholder}</span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        {clearable && selected && !disabled ? (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="absolute top-1/2 right-8 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            aria-label="Clear selection"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={searchPlaceholder} value={query} onValueChange={setQuery} />
          <CommandList>
            {loading ? (
              <div className="flex items-center justify-center py-6" role="status">
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
                <span className="sr-only">Searching…</span>
              </div>
            ) : (
              <>
                {onCreate && query.trim() ? null : <CommandEmpty>{emptyText}</CommandEmpty>}
                <CommandGroup>
                  {results.map((option) => (
                    <CommandItem
                      key={option.id}
                      value={option.id}
                      onSelect={() => {
                        onSelect(option);
                        setOpen(false);
                        setQuery("");
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{option.label}</p>
                        {option.description ? (
                          <p className="truncate text-xs text-muted-foreground">
                            {option.description}
                          </p>
                        ) : null}
                      </div>
                      {selected?.id === option.id ? <Check className="text-brand-blue" /> : null}
                    </CommandItem>
                  ))}
                  {onCreate && query.trim() ? (
                    <CommandItem
                      value="__create__"
                      onSelect={() => {
                        onCreate(query.trim());
                        setOpen(false);
                        setQuery("");
                      }}
                    >
                      <Plus className="text-brand-blue" />
                      <span className="truncate">{createLabel(query.trim())}</span>
                    </CommandItem>
                  ) : null}
                </CommandGroup>
              </>
            )}
          </CommandList>
          {footer ? <div className="border-t p-1">{footer}</div> : null}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
