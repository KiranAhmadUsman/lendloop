import { ConvexError } from "convex/values";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID"
  | "CONFLICT";

/** An error whose code and message are safe to show to the user. */
export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
