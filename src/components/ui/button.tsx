"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "ink";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg font-semibold hover:brightness-95 active:brightness-90",
  ink: "bg-fg text-bg font-semibold hover:opacity-90 active:opacity-80",
  secondary: "bg-bg text-fg border border-line hover:border-fg/40",
  ghost: "bg-transparent text-fg hover:bg-surface",
  danger: "bg-danger text-white hover:opacity-90",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5 text-label gap-1.5 rounded-full",
  md: "h-10 px-5 text-body gap-2 rounded-full",
  lg: "h-12 px-7 text-[15px] gap-2 rounded-full",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-[background,opacity,transform] duration-150 select-none",
        "disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] motion-reduce:active:scale-100",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: "sm" | "md";
  active?: boolean;
}

/** Icon-only button. `label` is required: it feeds the accessible name and the native tooltip. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = "md", active, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-surface hover:text-fg disabled:opacity-40",
        size === "sm" ? "h-8 w-8" : "h-10 w-10 md:h-9 md:w-9",
        active && "bg-surface text-fg",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
