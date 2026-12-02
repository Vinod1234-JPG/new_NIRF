import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-badge-bg text-badge-fg",
        accent: "border-border-strong bg-panel-2 text-accent-text",
        secondary: "border-border bg-panel-2 text-text-muted",
        success: "border-semantic-success-border bg-semantic-success-bg text-semantic-success",
        warning: "border-semantic-warning-border bg-semantic-warning-bg text-semantic-warning",
        destructive: "border-semantic-error-border bg-semantic-error-bg text-semantic-error",
        info: "border-semantic-info-border bg-semantic-info-bg text-semantic-info",
        outline: "text-text-primary border-border-strong bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
