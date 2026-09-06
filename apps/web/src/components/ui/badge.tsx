import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Attio-style pills: rounded-full, soft pastel fill, optional leading status dot.
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium leading-5 whitespace-nowrap transition-colors focus:outline-none",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-border bg-muted text-foreground",
        outline: "border-border bg-transparent text-foreground",
        muted: "border-transparent bg-muted text-muted-foreground",
        destructive: "border-transparent bg-rose-50 text-rose-700",
        success: "border-transparent bg-emerald-50 text-emerald-700",
        warning: "border-transparent bg-amber-50 text-amber-700",
        info: "border-transparent bg-blue-50 text-blue-700",
        purple: "border-transparent bg-violet-50 text-violet-700",
      },
    },
    defaultVariants: { variant: "secondary" },
  },
);

const dotColor: Record<string, string> = {
  default: "bg-primary-foreground/70",
  secondary: "bg-muted-foreground/60",
  outline: "bg-muted-foreground/60",
  muted: "bg-muted-foreground/50",
  destructive: "bg-rose-500",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  info: "bg-blue-500",
  purple: "bg-violet-500",
};

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  /** Render a leading status dot in the variant's accent color. */
  dot?: boolean;
}

function Badge({ className, variant, dot, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && (
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotColor[variant ?? "secondary"])} />
      )}
      {children}
    </div>
  );
}

export { Badge, badgeVariants };
