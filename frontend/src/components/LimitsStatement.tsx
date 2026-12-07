import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

export const LIMITS_STATEMENT_TEXT =
  "Risk is empirical, not guaranteed. A low score means the attacks we tried failed, not that the data is anonymous.";

export interface LimitsStatementProps {
  className?: string;
}

export function LimitsStatement({ className }: LimitsStatementProps) {
  return (
    <aside
      role="note"
      className={cn(
        "flex items-start gap-2.5 rounded-md border border-border bg-muted/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground",
        className
      )}
    >
      <Info
        className="mt-0.5 h-4 w-4 shrink-0 text-primary"
        aria-hidden="true"
      />
      <p>{LIMITS_STATEMENT_TEXT}</p>
    </aside>
  );
}
