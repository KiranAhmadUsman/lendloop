import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction, type ActionCtx } from "./_generated/server";
import { isFresh, verify } from "./lib/signing";
import { toDay } from "./lib/validate";

const MAX_BODY = 10_000;

/** Reads string fields, or returns null if any is missing or not a string. */
function strings<K extends string>(body: string, keys: K[]) {
  try {
    const data: unknown = JSON.parse(body);
    if (typeof data !== "object" || data === null) return null;
    const result = {} as Record<K, string>;
    for (const key of keys) {
      const value = (data as Record<string, unknown>)[key];
      if (typeof value !== "string" || !value) return null;
      result[key] = value;
    }
    return result;
  } catch {
    return null;
  }
}

/**
 * Wraps an endpoint so it only runs for correctly signed, recent calls. The
 * signature covers the method and path too, so it fits one endpoint only.
 */
function signed(
  handler: (ctx: ActionCtx, body: string) => Promise<unknown>,
) {
  return httpAction(async (ctx, request) => {
    const secret = env.N8N_TO_CONVEX_SECRET;
    if (!secret) return new Response("Not configured", { status: 503 });
    const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
    const signature = request.headers.get("x-lendloop-signature") ?? "";
    const body = await request.text();
    if (body.length > MAX_BODY) return new Response("Too big", { status: 413 });
    const { pathname } = new URL(request.url);
    const message = `${timestamp}.${request.method}.${pathname}.${body}`;
    if (
      !isFresh(timestamp, Date.now()) ||
      !(await verify(secret, message, signature))
    ) {
      return new Response("Bad signature", { status: 401 });
    }
    const result = await handler(ctx, body);
    if (result === null) return new Response("Bad request", { status: 400 });
    return Response.json(result);
  });
}

const http = httpRouter();

http.route({
  path: "/n8n/overdue",
  method: "GET",
  handler: signed(async (ctx) => ({
    loans: await ctx.runQuery(internal.notifications.overdue, {
      today: toDay(Date.now()),
    }),
  })),
});

http.route({
  path: "/n8n/claim",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const args = strings(body, ["key", "runId"]);
    return args && (await ctx.runMutation(internal.notifications.claim, args));
  }),
});

http.route({
  path: "/n8n/complete",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const args = strings(body, ["key", "runId"]);
    return (
      args && (await ctx.runMutation(internal.notifications.complete, args))
    );
  }),
});

http.route({
  path: "/n8n/error",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const args = strings(body, ["runId", "workflow", "message"]);
    return (
      args && (await ctx.runMutation(internal.notifications.reportError, args))
    );
  }),
});

export default http;
