import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Loader2,
  MinusCircle,
  RefreshCw,
  XCircle,
} from "lucide-react";

import { cn } from "@/lib/utils";

export type StatusKind =
  | "complete"
  | "completed"
  | "accepted"
  | "implemented"
  | "underfilled"
  | "regenerated"
  | "warning"
  | "dropped"
  | "failed"
  | "error"
  | "running"
  | "info"
  | "pending"
  | "not_implemented"
  | "neutral";

interface StatusConfig {
  label: string;
  className: string;
  Icon: typeof CheckCircle2;
  spin?: boolean;
}

const STATUS_MAP: Record<StatusKind, StatusConfig> = {
  complete: {
    label: "Complete",
    className: "bg-status-success-bg text-status-success",
    Icon: CheckCircle2,
  },
  completed: {
    label: "Completed",
    className: "bg-status-success-bg text-status-success",
    Icon: CheckCircle2,
  },
  accepted: {
    label: "Accepted",
    className: "bg-status-success-bg text-status-success",
    Icon: CheckCircle2,
  },
  implemented: {
    label: "Implemented",
    className: "bg-status-success-bg text-status-success",
    Icon: CheckCircle2,
  },
  underfilled: {
    label: "Underfilled",
    className: "bg-status-warning-bg text-status-warning",
    Icon: AlertTriangle,
  },
  regenerated: {
    label: "Regenerated",
    className: "bg-status-warning-bg text-status-warning",
    Icon: RefreshCw,
  },
  warning: {
    label: "Warning",
    className: "bg-status-warning-bg text-status-warning",
    Icon: AlertTriangle,
  },
  dropped: {
    label: "Dropped",
    className: "bg-status-danger-bg text-status-danger",
    Icon: XCircle,
  },
  failed: {
    label: "Failed",
    className: "bg-status-danger-bg text-status-danger",
    Icon: XCircle,
  },
  error: {
    label: "Error",
    className: "bg-status-danger-bg text-status-danger",
    Icon: XCircle,
  },
  running: {
    label: "Running",
    className: "bg-status-info-bg text-status-info",
    Icon: Loader2,
    spin: true,
  },
  info: {
    label: "Info",
    className: "bg-status-info-bg text-status-info",
    Icon: Circle,
  },
  pending: {
    label: "Pending",
    className: "bg-status-neutral-bg text-status-neutral",
    Icon: Circle,
  },
  not_implemented: {
    label: "Not implemented",
    className: "bg-status-neutral-bg text-status-neutral",
    Icon: MinusCircle,
  },
  neutral: {
    label: "Neutral",
    className: "bg-status-neutral-bg text-status-neutral",
    Icon: Circle,
  },
};

export interface StatusBadgeProps {
  status: StatusKind;
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const cfg = STATUS_MAP[status] ?? STATUS_MAP.neutral;
  const Icon = cfg.Icon;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium",
        cfg.className,
        className
      )}
    >
      <Icon
        className={cn("h-3.5 w-3.5 shrink-0", cfg.spin && "animate-spin")}
        aria-hidden="true"
      />
      <span>{label ?? cfg.label}</span>
    </span>
  );
}
