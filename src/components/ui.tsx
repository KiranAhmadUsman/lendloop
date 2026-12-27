"use client";

import { useState, type ComponentProps, type ReactNode } from "react";

const buttonStyles = {
  primary: "bg-accent text-white hover:bg-accent-strong",
  secondary: "border border-line hover:border-foreground",
  danger: "border border-line text-danger hover:border-danger",
};

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      type="button"
      className={`rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50 ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

/** Asks once more before something that cannot be undone. */
export function ConfirmButton({
  children,
  confirmLabel,
  disabled,
  onConfirm,
}: {
  children: ReactNode;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button variant="danger" disabled={disabled} onClick={() => setAsking(true)}>
        {children}
      </Button>
    );
  }
  return (
    <span className="flex flex-wrap gap-2">
      <Button
        variant="danger"
        disabled={disabled}
        autoFocus
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
      <Button onClick={() => setAsking(false)}>Keep</Button>
    </span>
  );
}

export const inputStyle =
  "mt-1 block w-full rounded-lg border border-line bg-background px-3 py-2 text-base font-normal";

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-3 text-sm font-medium text-danger">
      {children}
    </p>
  );
}

export function PageTitle({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {action}
    </div>
  );
}

export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-line border-y border-line">{children}</ul>
  );
}
