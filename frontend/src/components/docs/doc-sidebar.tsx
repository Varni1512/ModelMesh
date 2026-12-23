import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import type { DocCategory } from "./docs-types";

export function DocSidebar({
  categories,
  activeSlug,
  onNavigate,
}: {
  categories: DocCategory[];
  activeSlug: string;
  onNavigate?: () => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggleCategory = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <nav aria-label="Documentation navigation" className="space-y-5 py-2">
      {categories.map((cat) => {
        const isCollapsed = Boolean(collapsed[cat.id]);
        return (
          <div key={cat.id} className="space-y-1">
            <button
              type="button"
              onClick={() => toggleCategory(cat.id)}
              className="flex w-full items-center justify-between rounded px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <span>{cat.title}</span>
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {!isCollapsed && (
              <ul className="space-y-0.5 pl-1">
                {cat.items.map((item) => {
                  const active = item.slug === activeSlug;
                  return (
                    <li key={item.slug}>
                      <Link
                        to={`/docs/${item.slug}`}
                        onClick={onNavigate}
                        className={cn(
                          "block rounded-md px-2.5 py-1.5 text-[13px] transition-colors",
                          active
                            ? "bg-primary/15 font-semibold text-primary"
                            : "font-medium text-foreground/80 hover:bg-secondary hover:text-foreground"
                        )}
                      >
                        {item.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
