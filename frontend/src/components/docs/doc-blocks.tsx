import { AlertTriangle, Info, Lightbulb, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { DocCodeBlock } from "./code-block";
import type { DocBlock, DocLanguage } from "./docs-types";

function renderInlineFormatted(text: string) {
  const parts = text.split(
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g
  );
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      if (href.startsWith("http")) {
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
          >
            {label}
          </a>
        );
      }
      return (
        <Link
          key={idx}
          to={href}
          className="font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
        >
          {label}
        </Link>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

const CALLOUT_STYLES = {
  note: {
    border: "border-border bg-background",
    icon: Info,
    iconColor: "text-primary",
  },
  tip: {
    border: "border-primary/30 bg-primary/8",
    icon: Lightbulb,
    iconColor: "text-primary",
  },
  warning: {
    border: "border-warning/40 bg-warning/10",
    icon: AlertTriangle,
    iconColor: "text-warning",
  },
  important: {
    border: "border-destructive/40 bg-destructive/10",
    icon: ShieldAlert,
    iconColor: "text-destructive",
  },
};

export function DocBlockRenderer({
  blocks,
  preferredLanguage,
  onSelectLanguage,
}: {
  blocks: DocBlock[];
  preferredLanguage?: DocLanguage;
  onSelectLanguage?: (lang: DocLanguage) => void;
}) {
  return (
    <div className="space-y-4 text-[15px] leading-7 text-foreground/90">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "heading":
            return block.level === 2 ? (
              <h2
                key={index}
                id={block.id}
                className="scroll-mt-24 border-b border-border pb-2 pt-6 text-xl font-semibold tracking-tight text-foreground"
              >
                {block.text}
              </h2>
            ) : (
              <h3
                key={index}
                id={block.id}
                className="scroll-mt-24 pt-4 text-base font-semibold text-foreground"
              >
                {block.text}
              </h3>
            );

          case "paragraph":
            return (
              <p key={index} className="text-foreground/90">
                {renderInlineFormatted(block.text)}
              </p>
            );

          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag
                key={index}
                className={cn(
                  "space-y-2 pl-6",
                  block.ordered ? "list-decimal" : "list-disc"
                )}
              >
                {block.items.map((item, i) => (
                  <li key={i} className="pl-1">
                    {renderInlineFormatted(item)}
                  </li>
                ))}
              </Tag>
            );
          }

          case "callout": {
            const style = CALLOUT_STYLES[block.variant];
            const Icon = style.icon;
            return (
              <div
                key={index}
                className={cn(
                  "my-5 flex gap-3 rounded-lg border p-4 text-sm",
                  style.border
                )}
              >
                <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", style.iconColor)} />
                <div className="space-y-1">
                  <div className="font-semibold text-foreground">
                    {block.title}
                  </div>
                  <div className="leading-6 text-foreground/85">
                    {renderInlineFormatted(block.text)}
                  </div>
                </div>
              </div>
            );
          }

          case "table":
            return (
              <div
                key={index}
                className="my-5 overflow-x-auto rounded-lg border border-border bg-card"
              >
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-border bg-background">
                      {block.headers.map((h, i) => (
                        <th
                          key={i}
                          className="px-3.5 py-2.5 font-semibold text-foreground"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="border-b border-border last:border-b-0 hover:bg-secondary/50"
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-3.5 py-2.5 align-top leading-5 text-foreground/90"
                          >
                            {renderInlineFormatted(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case "code":
            return (
              <DocCodeBlock
                key={index}
                title={block.title}
                snippets={block.snippets}
                showLineNumbers={block.showLineNumbers}
                preferredLanguage={preferredLanguage}
                onSelectLanguage={onSelectLanguage}
              />
            );
        }
      })}
    </div>
  );
}
