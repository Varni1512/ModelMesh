import { ArrowLeft, ArrowRight, Menu, Moon, Sun, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTheme } from "@/components/theme-provider";
import { useAuthStore } from "@/stores/auth.store";
import { DocSearch } from "./doc-search";
import { DocSidebar } from "./doc-sidebar";
import { DocToc } from "./doc-toc";
import type { DocCategory, DocPage } from "./docs-types";

export function DocsLayout({
  categories,
  pages,
  activePage,
  prevPage,
  nextPage,
  children,
}: {
  categories: DocCategory[];
  pages: DocPage[];
  activePage: DocPage;
  prevPage?: DocPage;
  nextPage?: DocPage;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const isAuthenticated = useAuthStore((s) => Boolean(s.accessToken));

  const toggleTheme = () => setTheme(theme === "light" ? "dark" : "light");

  return (
    <div className="min-h-screen bg-background text-foreground antialiased">
      {/* Dedicated Documentation Top Header */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-secondary lg:hidden"
              aria-label="Toggle documentation menu"
              onClick={() => setMobileOpen((o) => !o)}
            >
              {mobileOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </button>

            <Link to="/docs" className="flex items-center gap-2 font-bold">
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary font-mono text-xs text-primary-foreground">
                M
              </span>
              <span className="text-sm tracking-tight text-foreground">
                ModelMesh
              </span>
              <span className="hidden rounded border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex">
                Docs
              </span>
            </Link>
          </div>

          <div className="flex flex-1 justify-center px-2">
            <DocSearch pages={pages} />
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary md:inline-flex">
              Free Beta
            </span>
            <Link
              to="/docs/api-reference"
              className="hidden text-xs font-medium text-muted-foreground hover:text-primary sm:inline-block"
            >
              API Reference
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch theme (current: ${theme})`}
              title={`Theme: ${theme === "light" ? "Light" : "Dark"}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary cursor-pointer"
            >
              {theme === "dark" ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {theme === "light" ? "Light" : "Dark"}
              </span>
            </button>
            <Link
              to={isAuthenticated ? "/api-keys" : "/login"}
              className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {isAuthenticated ? "Dashboard" : "Sign In"}
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 top-14 z-30 overflow-y-auto bg-background p-4 lg:hidden">
          <DocSidebar
            categories={categories}
            activeSlug={activePage.slug}
            onNavigate={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* 3-Column Portal Body */}
      <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-8 px-4 py-8 lg:grid-cols-[250px_minmax(0,1fr)] lg:px-6 xl:grid-cols-[250px_minmax(0,1fr)_210px]">
        <aside className="hidden lg:block">
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-2">
            <DocSidebar
              categories={categories}
              activeSlug={activePage.slug}
            />
          </div>
        </aside>

        <main className="min-w-0">
          <article className="mx-auto max-w-3xl rounded-xl border border-border bg-card px-6 py-8 sm:px-10">
            <div className="mb-6 border-b border-border pb-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                {activePage.category}
              </p>
              <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-foreground">
                {activePage.title}
              </h1>
              <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                {activePage.description}
              </p>
            </div>

            {children}

            {/* Previous / Next Navigation */}
            <nav
              aria-label="Article pagination"
              className="mt-12 grid gap-4 border-t border-border pt-6 sm:grid-cols-2"
            >
              <div>
                {prevPage && (
                  <Link
                    to={`/docs/${prevPage.slug}`}
                    className="flex items-center gap-2.5 rounded-lg border border-border bg-background p-3.5 text-left transition-colors hover:border-primary"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Previous
                      </div>
                      <div className="truncate text-sm font-semibold text-foreground">
                        {prevPage.title}
                      </div>
                    </div>
                  </Link>
                )}
              </div>
              <div>
                {nextPage && (
                  <Link
                    to={`/docs/${nextPage.slug}`}
                    className="flex items-center justify-end gap-2.5 rounded-lg border border-border bg-background p-3.5 text-right transition-colors hover:border-primary"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Next
                      </div>
                      <div className="truncate text-sm font-semibold text-foreground">
                        {nextPage.title}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
                  </Link>
                )}
              </div>
            </nav>
          </article>
        </main>

        <DocToc blocks={activePage.blocks} />
      </div>
    </div>
  );
}
