import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "border border-border bg-primary text-primary-foreground shadow-[3px_3px_0px_0px_var(--shadow)] hover:bg-[var(--primary-hover)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_0px_var(--shadow)]",
        secondary:
          "border border-border bg-secondary text-secondary-foreground shadow-[3px_3px_0px_0px_var(--shadow)] hover:bg-secondary/80 active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_0px_var(--shadow)]",
        outline:
          "border border-border bg-card text-foreground shadow-[3px_3px_0px_0px_var(--shadow)] hover:bg-secondary active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_0px_var(--shadow)]",
        ghost: "hover:bg-secondary text-foreground",
        destructive:
          "border border-border bg-destructive text-destructive-foreground shadow-[3px_3px_0px_0px_var(--shadow)] hover:opacity-90 active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_0px_var(--shadow)]",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 px-3 text-xs",
        lg: "h-10 px-5",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
