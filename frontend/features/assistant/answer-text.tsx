import { Fragment, type ReactNode } from "react";

/** **bold** only; everything else is plain text (React escapes it, so no HTML gets through). */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
}

/**
 * Renders an assistant answer: paragraphs, "- " bullet lists and **bold**. The assistant is told
 * to write in exactly this simple style; anything else shows as plain text.
 */
export function AnswerText({ text }: { text: string }) {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((block, b) => {
        const lines = block.split("\n");
        const bullets = lines.filter((l) => /^\s*[-•*]\s+/.test(l));
        if (bullets.length && bullets.length === lines.length) {
          return (
            <ul key={b} className="ml-4 list-disc space-y-1">
              {lines.map((l, i) => (
                <li key={i}>{inline(l.replace(/^\s*[-•*]\s+/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <div key={b} className="space-y-1">
            {lines.map((l, i) =>
              /^\s*[-•*]\s+/.test(l) ? (
                <p key={i} className="flex gap-2">
                  <span aria-hidden>•</span>
                  <span>{inline(l.replace(/^\s*[-•*]\s+/, ""))}</span>
                </p>
              ) : (
                <p key={i}>{inline(l)}</p>
              ),
            )}
          </div>
        );
      })}
    </div>
  );
}
