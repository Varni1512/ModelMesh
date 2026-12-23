import { FileText, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import type { DocPage } from "./docs-types";

export interface SearchHit {
  slug: string;
  pageTitle: string;
  category: string;
  sectionId?: string;
  heading?: string;
  snippet: string;
}

function buildSearchHits(pages: DocPage[], rawQuery: string): SearchHit[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const hits: SearchHit[] = [];

  for (const page of pages) {
    let currentHeadingId: string | undefined;
    let currentHeadingText: string | undefined;

    if (
      page.title.toLowerCase().includes(query) ||
      page.description.toLowerCase().includes(query)
    ) {
      hits.push({
        slug: page.slug,
        pageTitle: page.title,
        category: page.category,
        snippet: page.description,
      });
    }

    for (const block of page.blocks) {
      if (block.type === "heading") {
        currentHeadingId = block.id;
        currentHeadingText = block.text;
        if (block.text.toLowerCase().includes(query)) {
          hits.push({
            slug: page.slug,
            pageTitle: page.title,
            category: page.category,
            sectionId: block.id,
            heading: block.text,
            snippet: `Section in ${page.title}`,
          });
        }
      } else if (block.type === "paragraph" || block.type === "callout") {
        if (block.text.toLowerCase().includes(query)) {
          hits.push({
            slug: page.slug,
            pageTitle: page.title,
            category: page.category,
            sectionId: currentHeadingId,
            heading: currentHeadingText,
            snippet:
              block.text.length > 130
                ? `${block.text.slice(0, 127)}...`
                : block.text,
          });
        }
      } else if (block.type === "list") {
        const match = block.items.find((i) => i.toLowerCase().includes(query));
        if (match) {
          hits.push({
            slug: page.slug,
            pageTitle: page.title,
            category: page.category,
            sectionId: currentHeadingId,
            heading: currentHeadingText,
            snippet: match.length > 130 ? `${match.slice(0, 127)}...` : match,
          });
        }
      }
      if (hits.length >= 16) break;
    }
    if (hits.length >= 16) break;
  }

  return hits;
}

export function DocSearch({ pages }: { pages: DocPage[] }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const hits = useMemo(() => buildSearchHits(pages, query), [pages, query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const selectHit = (hit: SearchHit) => {
    const target = hit.sectionId
      ? `/docs/${hit.slug}#${hit.sectionId}`
      : `/docs/${hit.slug}`;
    setOpen(false);
    setQuery("");
    navigate(target);
  };

  return (
    <div ref={containerRef} className="relative w-full max-w-md">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-label="Search documentation"
          placeholder="Search docs (e.g. Groq, BYOK, 429, Python)..."
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(i + 1, Math.max(0, hits.length - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && hits[activeIndex]) {
              e.preventDefault();
              selectHit(hits[activeIndex]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="h-9 w-full rounded-md border border-border bg-card pl-8 pr-14 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2 hidden rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
            ⌘K
          </kbd>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-11 z-50 max-h-96 overflow-y-auto rounded-lg border border-border bg-card p-1.5 shadow-lg"
        >
          {hits.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-muted-foreground">
              No documentation matches &ldquo;{query}&rdquo;. Try searching for{" "}
              <span className="font-mono">quickstart</span>,{" "}
              <span className="font-mono">byok</span>,{" "}
              <span className="font-mono">groq</span>, or{" "}
              <span className="font-mono">completions</span>.
            </div>
          ) : (
            hits.map((hit, idx) => (
              <button
                key={`${hit.slug}-${hit.sectionId ?? "top"}-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => selectHit(hit)}
                className={cn(
                  "flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                  idx === activeIndex
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-secondary"
                )}
              >
                <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span className="truncate">{hit.pageTitle}</span>
                    {hit.heading && (
                      <span className="truncate opacity-80">
                        › {hit.heading}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] opacity-80">
                    {hit.snippet}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
