import { Link, useParams } from "react-router-dom";

import { Card } from "@/components/Card";
import { LimitsStatement } from "@/components/LimitsStatement";
import { MonoId } from "@/components/MonoId";
import { StatusBadge } from "@/components/StatusBadge";

interface PlaceholderPageProps {
  title: string;
  description: string;
  moduleTag: string;
  showLimits?: boolean;
}

export function PlaceholderPage({
  title,
  description,
  moduleTag,
  showLimits = false,
}: PlaceholderPageProps) {
  const { id } = useParams<{ id: string }>();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
        <StatusBadge status="pending" label="Placeholder route" />
      </div>

      <Card
        title="Route scaffold"
        description={`Module ${moduleTag}`}
        action={id ? <MonoId value={id} /> : undefined}
      >
        <p className="text-sm text-muted-foreground">
          This page shell is wired to React Router and ready for implementation.
        </p>
        {!id && (
          <p className="mt-3 text-xs text-muted-foreground">
            Preview run navigation using a placeholder route:{" "}
            <Link
              to="/runs/run_demo_preview"
              className="font-medium text-primary underline underline-offset-2"
            >
              Open sample run route
            </Link>
          </p>
        )}
      </Card>

      {showLimits && <LimitsStatement />}
    </div>
  );
}
