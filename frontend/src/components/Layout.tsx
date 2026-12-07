import { useEffect, useState } from "react";
import { NavLink, Outlet, useMatch } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Database,
  FileBarChart,
  FolderTree,
  GitCompare,
  Moon,
  PlayCircle,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from "lucide-react";

import { MonoId } from "@/components/MonoId";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  path: (runId: string) => string;
  requiresRun: boolean;
  end?: boolean;
  Icon: typeof PlayCircle;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: "Launcher",
    path: () => "/",
    requiresRun: false,
    end: true,
    Icon: PlayCircle,
  },
  {
    label: "Run timeline",
    path: (id) => `/runs/${id}`,
    requiresRun: true,
    end: true,
    Icon: Activity,
  },
  {
    label: "Data and splits",
    path: (id) => `/runs/${id}/data`,
    requiresRun: true,
    Icon: Database,
  },
  {
    label: "Generate, score, release",
    path: (id) => `/runs/${id}/release`,
    requiresRun: true,
    Icon: SlidersHorizontal,
  },
  {
    label: "Baselines",
    path: (id) => `/runs/${id}/baselines`,
    requiresRun: true,
    Icon: GitCompare,
  },
  {
    label: "Audit and utility",
    path: (id) => `/runs/${id}/evaluation`,
    requiresRun: true,
    Icon: Scale,
  },
  {
    label: "Scorecard",
    path: (id) => `/runs/${id}/scorecard`,
    requiresRun: true,
    Icon: FileBarChart,
  },
  {
    label: "Artifacts",
    path: (id) => `/runs/${id}/artifacts`,
    requiresRun: true,
    Icon: FolderTree,
  },
];

const THEME_STORAGE_KEY = "synthguard-theme";

function getInitialDark(): boolean {
  if (typeof window === "undefined") return false;
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "dark") return true;
  if (saved === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function Layout() {
  const [dark, setDark] = useState<boolean>(getInitialDark);
  const runMatch = useMatch("/runs/:id/*");
  const exactRunMatch = useMatch("/runs/:id");
  const currentRunId = runMatch?.params.id ?? exactRunMatch?.params.id ?? null;

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add("dark");
      window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    } else {
      root.classList.remove("dark");
      window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    }
  }, [dark]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Fixed simulation banner required on every page */}
      <div
        role="status"
        className="fixed inset-x-0 top-0 z-50 flex h-9 items-center justify-center gap-2 border-b border-border bg-status-warning-bg px-4 text-xs font-medium text-status-warning"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Simulated output. Not a real experiment.</span>
      </div>

      {/* Top navigation bar below fixed banner */}
      <header className="fixed inset-x-0 top-9 z-40 flex h-14 items-center justify-between border-b border-border bg-card px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-foreground">
              SynthGuard
            </div>
            <div className="text-xs text-muted-foreground">Run Explorer</div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {currentRunId && (
            <div className="hidden items-center gap-2 sm:flex">
              <span className="text-xs text-muted-foreground">Active run</span>
              <MonoId value={currentRunId} />
            </div>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDark((prev) => !prev)}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {dark ? (
              <>
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </Button>
        </div>
      </header>

      {/* Shell below banner (36px) + top bar (56px) = 92px */}
      <div className="flex pt-[92px]">
        <aside className="fixed bottom-0 left-0 top-[92px] z-30 w-60 overflow-y-auto border-r border-border bg-card px-3 py-4">
          <nav aria-label="Pipeline navigation" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.Icon;
              const disabled = item.requiresRun && !currentRunId;

              if (disabled) {
                return (
                  <div
                    key={item.label}
                    aria-disabled="true"
                    title="Select or start a run first"
                    className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground/50"
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              }

              const target = item.path(currentRunId ?? "");
              return (
                <NavLink
                  key={item.label}
                  to={target}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </aside>

        <main className="ml-60 min-h-[calc(100vh-92px)] flex-1 p-6">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
