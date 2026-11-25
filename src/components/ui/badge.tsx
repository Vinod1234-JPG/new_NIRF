import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-white",
        accent:
          "border-transparent bg-accent text-white",
        secondary:
          "border-transparent bg-accent-subtle text-accent",
        success:
          "border-transparent bg-semantic-success-bg text-semantic-success",
        warning:
          "border-transparent bg-semantic-warning-bg text-semantic-warning",
        destructive:
          "border-transparent bg-semantic-error-bg text-semantic-error",
        outline:
          "text-primary border-border",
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
