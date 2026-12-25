import { Activity, ArrowRight, Menu, Moon, Sun, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useTheme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function LandingNavbar() {
  const { theme, setTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b-2 border-border bg-card">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-primary text-primary-foreground shadow-[2px_2px_0px_0px_var(--shadow)]">
            <Activity className="h-4 w-4" />
          </div>
          <span className="text-base font-bold tracking-tight">ModelMesh</span>
          <Badge variant="default" className="hidden sm:inline-flex">
            FREE BETA
          </Badge>
        </Link>

        <nav
          aria-label="Landing navigation"
          className="hidden items-center gap-6 text-sm font-medium md:flex"
        >
          <a
            href="#providers"
            className="text-muted-foreground hover:text-foreground"
          >
            Providers
          </a>
          <a
            href="#features"
            className="text-muted-foreground hover:text-foreground"
          >
            Features
          </a>
          <a
            href="#architecture"
            className="text-muted-foreground hover:text-foreground"
          >
            Architecture
          </a>
          <a
            href="#faq"
            className="text-muted-foreground hover:text-foreground"
          >
            FAQ
          </a>
          <Link
            to="/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            Docs
          </Link>
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Sun className="h-4 w-4" />
            )}
          </Button>
          <Link to="/login">
            <Button variant="outline" size="sm">
              Login
            </Button>
          </Link>
          <Link to="/register">
            <Button size="sm">
              Get Started
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label="Toggle menu"
          className="rounded-md border border-border bg-background p-2 md:hidden cursor-pointer"
        >
          {mobileMenuOpen ? (
            <X className="h-4 w-4" />
          ) : (
            <Menu className="h-4 w-4" />
          )}
        </button>
      </div>

      {mobileMenuOpen && (
        <div className="border-t-2 border-border bg-card px-4 py-4 md:hidden">
          <div className="flex flex-col space-y-3 text-sm font-medium">
            <a
              href="#providers"
              onClick={() => setMobileMenuOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Providers
            </a>
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Features
            </a>
            <a
              href="#architecture"
              onClick={() => setMobileMenuOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Architecture
            </a>
            <a
              href="#faq"
              onClick={() => setMobileMenuOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              FAQ
            </a>
            <Link
              to="/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground hover:text-foreground"
            >
              Documentation
            </Link>
            <div className="flex flex-wrap gap-2 pt-2">
              <Link to="/login" className="flex-1">
                <Button variant="outline" className="w-full">
                  Login
                </Button>
              </Link>
              <Link to="/register" className="flex-1">
                <Button className="w-full">Get Started</Button>
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
