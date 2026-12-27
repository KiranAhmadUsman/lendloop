"use client";

import { ConvexError } from "convex/values";
import { useState } from "react";

function messageFrom(error: unknown) {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (data && typeof data === "object" && "message" in data) {
      return String(data.message);
    }
  }
  return "Something went wrong. Please try again.";
}

/** Runs one server change at a time and keeps its error for the screen. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(messageFrom(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, submit };
}
