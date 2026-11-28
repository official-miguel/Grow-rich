"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full rounded-full border border-line bg-bg px-4 text-body text-fg placeholder:text-muted/80 transition-colors duration-150 " +
  "hover:border-muted/60 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25 disabled:opacity-50";

export function Field({ label, hint, error, children, htmlFor, className }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-label font-medium text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-label text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-label text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

interface BaseProps {
  label: string;
  hint?: string;
  error?: string;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & BaseProps>(function Input(
  { label, hint, error, wrapperClassName, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const iid = id ?? auto;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={iid} className={wrapperClassName}>
      <input ref={ref} id={iid} aria-invalid={!!error} aria-describedby={error ? iid + "-e" : undefined} className={cn(control, "h-10", error && "border-danger", className)} {...rest} />
    </Field>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & BaseProps>(function Textarea(
  { label, hint, error, wrapperClassName, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const iid = id ?? auto;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={iid} className={wrapperClassName}>
      <textarea ref={ref} id={iid} rows={3} aria-invalid={!!error} className={cn(control, "resize-none rounded-2xl py-2.5", error && "border-danger", className)} {...rest} />
    </Field>
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & BaseProps>(function Select(
  { label, hint, error, wrapperClassName, className, id, children, ...rest },
  ref,
) {
  const auto = useId();
  const iid = id ?? auto;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={iid} className={wrapperClassName}>
      <select ref={ref} id={iid} aria-invalid={!!error} className={cn(control, "h-10 appearance-none bg-no-repeat pr-8", error && "border-danger", className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2386868B' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")", backgroundPosition: "right 12px center" }} {...rest}>
        {children}
      </select>
    </Field>
  );
});

export function Switch({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-body font-medium">
          {label}
        </label>
        {description && <p className="text-label text-muted">{description}</p>}
      </div>
      <button
        id={id}
        role="switch"
        type="button"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200", checked ? "bg-accent" : "bg-line")}
      >
        <span className={cn("absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-200", checked && "translate-x-5")} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; aria?: string }[]; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="hide-scrollbar inline-flex max-w-full overflow-x-auto rounded-full bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.aria}
          onClick={() => onChange(o.value)}
          className={cn(
            "shrink-0 whitespace-nowrap rounded-full font-medium transition-all duration-150",
            size === "sm" ? "px-3 py-1 text-label" : "px-4 py-1.5 text-body",
            value === o.value ? "bg-elevated text-fg shadow-card" : "text-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
