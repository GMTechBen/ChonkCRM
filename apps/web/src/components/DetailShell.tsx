import { Link } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Layout } from "@/components/Layout";
import { Badge } from "@/components/ui/badge";

export function DetailShell({
  backTo,
  backLabel,
  title,
  subtitle,
  badge,
  actions,
  children,
  loading,
}: {
  backTo: string;
  backLabel: string;
  title: string;
  subtitle?: React.ReactNode;
  badge?: { label: string; variant?: "default" | "secondary" | "success" | "warning" | "muted" | "destructive" | "outline" };
  actions?: React.ReactNode;
  children: React.ReactNode;
  loading?: boolean;
}) {
  return (
    <Layout>
      <Link to={backTo} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> {backLabel}
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{loading ? "…" : title}</h1>
            {badge && <Badge variant={badge.variant ?? "secondary"} dot className="capitalize">{badge.label}</Badge>}
          </div>
          {subtitle && <div className="mt-1 text-sm text-muted-foreground">{subtitle}</div>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </Layout>
  );
}
