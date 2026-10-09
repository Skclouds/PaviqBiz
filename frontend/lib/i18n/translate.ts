/** Looking up and filling in messages: "{name}" placeholders and one/other plurals. */

export interface Plural {
  one: string;
  other: string;
}

export type MessageTree = { [key: string]: string | Plural | MessageTree };

/** "a.b.c" for every leaf of the English dictionary (so a typo is a type error). */
export type MessageKey<T> = {
  [K in keyof T & string]: T[K] extends string | Plural ? K : `${K}.${MessageKey<T[K]>}`;
}[keyof T & string];

/** Same shape as the English dictionary, with every leaf a translation. */
export type Translations<T> = {
  [K in keyof T]: T[K] extends string ? string : T[K] extends Plural ? Plural : Translations<T[K]>;
};

export type Vars = Record<string, string | number>;

function isPlural(value: unknown): value is Plural {
  return typeof value === "object" && value !== null && "one" in value && "other" in value;
}

export function lookup(tree: MessageTree, key: string): string | Plural | undefined {
  let node: string | Plural | MessageTree | undefined = tree;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null || isPlural(node)) return undefined;
    node = (node as MessageTree)[part];
  }
  return isPlural(node) || typeof node === "string" ? node : undefined;
}

export function format(
  message: string | Plural,
  vars: Vars | undefined,
  pluralRules: Intl.PluralRules,
): string {
  let text = message;
  if (isPlural(text)) {
    const count = Number(vars?.count ?? 0);
    text = pluralRules.select(count) === "one" ? text.one : text.other;
  }
  return vars
    ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(vars[name] ?? match))
    : text;
}
