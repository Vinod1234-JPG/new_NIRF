import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--r-sm)] text-sm font-semibold transition-all disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "bg-accent text-accent-ink hover:shadow-glow active:scale-[0.97]",
        accent:
          "bg-accent text-accent-ink hover:shadow-glow active:scale-[0.97]",
        destructive:
          "border border-semantic-error-border bg-semantic-error-bg text-semantic-error hover:opacity-90",
        outline:
          "border border-border-strong bg-panel-2 hover:bg-row-hover text-text-primary",
        secondary:
          "border border-border-strong bg-panel-2 text-accent-text hover:shadow-glow",
        ghost:
          "hover:bg-row-hover text-text-primary",
        link:
          "text-accent-text underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-[44px] px-4 py-2",
        sm: "min-h-[38px] px-3 text-xs",
        lg: "min-h-[48px] px-6 text-base",
        icon: "min-h-[44px] min-w-[44px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
