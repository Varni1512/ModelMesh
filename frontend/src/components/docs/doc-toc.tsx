import type { DocBlock } from "./docs-types";

export function DocToc({ blocks }: { blocks: DocBlock[] }) {
  const headings = blocks.filter(
    (b): b is Extract<DocBlock, { type: "heading" }> => b.type === "heading"
  );

  if (headings.length < 2) {
    return null;
  }

  return (
    <aside className="hidden xl:block">
      <div className="sticky top-20 space-y-2.5 border-l border-border pl-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          On this page
        </p>
        <ul className="space-y-1.5 text-xs">
          {headings.map((h) => (
            <li key={h.id} className={h.level === 3 ? "pl-3" : ""}>
              <a
                href={`#${h.id}`}
                className="block text-muted-foreground transition-colors hover:text-primary"
              >
                {h.text}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
