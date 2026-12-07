import { cn } from "@/lib/utils";

export interface MonoIdProps {
  value: string;
  truncate?: boolean;
  className?: string;
}

export function MonoId({ value, truncate = false, className }: MonoIdProps) {
  return (
    <code
      title={value}
      className={cn(
        "inline-block rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground",
        truncate && "max-w-[14rem] truncate align-bottom",
        className
      )}
    >
      {value}
    </code>
  );
}
