/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { sign, verify } from "./lib/signing";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.{js,ts}", "!./**/*.test.ts"]);
const OUT = "secret-for-convex-to-n8n";
const IN = "secret-for-n8n-to-convex";
const START = new Date("2027-03-10T12:00:00Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.test/webhook");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", OUT);
  vi.stubEnv("N8N_TO_CONVEX_SECRET", IN);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const join = async (name: string) => {
    const as = t.withIdentity({ name, subject: name });
    return { as, id: await as.mutation(api.users.ensure, {}) };
  };
  const olive = await join("Olive");
  const ben = await join("Ben");
  const ada = await join("Ada");
  await t.mutation(internal.users.setRole, { userId: ada.id, role: "admin" });
  const toolId = await olive.as.mutation(api.tools.create, {
    name: "Drill",
    category: "power_tools",
    condition: "good",
    description: "Private details",
  });
  const request = () =>
    ben.as.mutation(api.loans.request, {
      toolId,
      startDate: "2027-03-10",
      endDate: "2027-03-11",
    });
  const notes = () => t.run((ctx) => ctx.db.query("notifications").collect());
  const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  /** Calls an endpoint the way n8n does. */
  const n8n = async (
    method: string,
    path: string,
    data?: object,
    change: { secret?: string; signPath?: string; age?: number } = {},
  ) => {
    const body = data ? JSON.stringify(data) : "";
    const timestamp = String(Date.now() - (change.age ?? 0));
    const signature = await sign(
      change.secret ?? IN,
      `${timestamp}.${method}.${change.signPath ?? path}.${body}`,
    );
    return await t.fetch(path, {
      method,
      headers: {
        "x-lendloop-timestamp": timestamp,
        "x-lendloop-signature": signature,
      },
      ...(data ? { body } : {}),
    });
  };
  return { t, olive, ben, ada, toolId, request, notes, settle, n8n };
}

/** Ben's approved loan, ten days later and never returned. */
async function setupOverdue() {
  const s = await setup();
  vi.stubGlobal("fetch", async () => new Response(null, { status: 202 }));
  const loanId = await s.request();
  await s.olive.as.mutation(api.loans.respond, { loanId, approve: true });
  await s.settle();
  vi.setSystemTime(new Date("2027-03-20T09:00:00Z"));
  return { ...s, loanId, key: `overdue:${loanId}:2027-03-20` };
}

describe("Convex to n8n", () => {
  test("a request sends one signed message with only the needed fields", async () => {
    const { request, settle, notes } = await setup();
    const calls: Request[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push(new Request(url, init));
      return new Response(null, { status: 202 });
    });
    const loanId = await request();
    await settle();
    expect(calls).toHaveLength(1);
    const body = await calls[0].text();
    const timestamp = calls[0].headers.get("x-lendloop-timestamp") ?? "";
    const signature = calls[0].headers.get("x-lendloop-signature") ?? "";
    expect(await verify(OUT, `${timestamp}.${body}`, signature)).toBe(true);
    expect(await verify(OUT, `${timestamp}.${body} `, signature)).toBe(false);
    expect(JSON.parse(body)).toEqual({
      key: `loan:${loanId}:pending`,
      status: "pending",
      recipientName: "Olive",
      toolName: "Drill",
      startDate: "2027-03-10",
      endDate: "2027-03-11",
    });
    expect((await notes())[0].state).toBe("queued");
  });

  test("every status change notifies the right person", async () => {
    const { olive, ben, toolId, request, notes } = await setup();
    const first = await request();
    await ben.as.mutation(api.loans.cancel, { loanId: first });
    const second = await request();
    await olive.as.mutation(api.loans.respond, {
      loanId: second,
      approve: true,
    });
    await olive.as.mutation(api.loans.markReturned, { loanId: second });
    await request();
    await olive.as.mutation(api.tools.remove, { toolId });
    const sent = (await notes()).map((n) => [
      n.loanStatus,
      n.recipientId === olive.id ? "owner" : "borrower",
    ]);
    expect(sent).toEqual([
      ["pending", "owner"],
      ["cancelled", "owner"],
      ["pending", "owner"],
      ["approved", "borrower"],
      ["returned", "borrower"],
      ["pending", "owner"],
      ["declined", "borrower"],
    ]);
  });

  test("a failing n8n is retried until it answers", async () => {
    const { request, settle, notes } = await setup();
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls += 1;
      if (calls === 1) throw new Error("connection refused");
      return new Response(null, { status: calls === 2 ? 500 : 202 });
    });
    await request();
    await settle();
    expect(calls).toBe(3);
    expect((await notes())[0].state).toBe("queued");
  });

  test("after six tries it is marked failed, and an admin can retry", async () => {
    const { ben, ada, request, settle, notes } = await setup();
    let calls = 0;
    let up = false;
    vi.stubGlobal("fetch", async () => {
      calls += 1;
      return new Response(null, { status: up ? 202 : 503 });
    });
    await request();
    await settle();
    expect(calls).toBe(6);
    const [note] = await notes();
    expect(note).toMatchObject({ state: "failed", error: "n8n answered 503" });

    await expect(
      ben.as.query(api.notifications.problems, {}),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(
      ben.as.mutation(api.notifications.retry, { id: note._id }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    const problems = await ada.as.query(api.notifications.problems, {});
    expect(problems.failed).toHaveLength(1);

    up = true;
    await ada.as.mutation(api.notifications.retry, { id: note._id });
    await settle();
    expect(calls).toBe(7);
    expect((await notes())[0].state).toBe("queued");
  });

  test("without n8n settings the loan still works", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", undefined);
    const { ben, request, settle } = await setup();
    await request();
    await settle();
    const [loan] = await ben.as.query(api.loans.myRequests, {});
    expect(loan).toMatchObject({
      status: "pending",
      activity: { state: "failed" },
    });
  });
});

describe("n8n to Convex", () => {
  test("bad, old, moved and missing signatures are refused", async () => {
    const { t, n8n } = await setup();
    const data = { key: "k", runId: "1" };
    const statuses = await Promise.all([
      n8n("POST", "/n8n/claim", data, { secret: OUT }),
      n8n("POST", "/n8n/claim", data, { age: 6 * 60 * 1000 }),
      n8n("POST", "/n8n/claim", data, { age: -6 * 60 * 1000 }),
      n8n("POST", "/n8n/claim", data, { signPath: "/n8n/complete" }),
      t.fetch("/n8n/overdue", { method: "GET" }),
      t.fetch("/n8n/error", { method: "POST", body: "{}" }),
    ]);
    expect(statuses.map((r) => r.status)).toEqual(Array(6).fill(401));
    expect((await n8n("GET", "/n8n/overdue")).status).toBe(200);
  });

  test("nothing is accepted while the secret is not set", async () => {
    vi.stubEnv("N8N_TO_CONVEX_SECRET", undefined);
    const { n8n } = await setup();
    expect((await n8n("GET", "/n8n/overdue")).status).toBe(503);
  });

  test("malformed bodies are refused", async () => {
    const { n8n } = await setup();
    for (const bad of [{}, { key: "k" }, { key: 1, runId: "1" }]) {
      expect((await n8n("POST", "/n8n/claim", bad)).status).toBe(400);
    }
  });

  test("only one run may send a message", async () => {
    const { request, notes, n8n } = await setup();
    await request();
    const [{ key }] = await notes();
    const claim = async (runId: string) =>
      (await n8n("POST", "/n8n/claim", { key, runId })).json();
    expect(await claim("run1")).toEqual({ send: true });
    expect(await claim("run2")).toEqual({ send: false });
    expect(await claim("run1")).toEqual({ send: true }); // lost answer
    const complete = async (runId: string) =>
      (await n8n("POST", "/n8n/complete", { key, runId })).json();
    expect(await complete("run2")).toEqual({ recorded: false });
    expect(await complete("run1")).toEqual({ recorded: true });
    expect(await complete("run1")).toEqual({ recorded: true });
    expect(await claim("run1")).toEqual({ send: false }); // already sent
    expect(await notes()).toHaveLength(1);
  });

  test("an overdue loan gets one reminder a day until it is returned", async () => {
    const { olive, loanId, key, n8n, notes } = await setupOverdue();
    const due = async () =>
      (await (await n8n("GET", "/n8n/overdue")).json()).loans;
    expect(await due()).toEqual([
      { key, recipientName: "Ben", toolName: "Drill", endDate: "2027-03-11" },
    ]);
    for (let i = 0; i < 2; i++) {
      await n8n("POST", "/n8n/claim", { key, runId: "9" });
      await n8n("POST", "/n8n/complete", { key, runId: "9" });
    }
    expect(await due()).toEqual([]);
    const reminders = (await notes()).filter(
      (n) => n.kind === "overdue_reminder",
    );
    expect(reminders).toHaveLength(1);
    const [loan] = await olive.as.query(api.loans.incoming, {});
    expect(loan.activity).toMatchObject({
      kind: "overdue_reminder",
      state: "sent",
    });

    vi.setSystemTime(new Date("2027-03-21T09:00:00Z"));
    expect(await due()).toHaveLength(1);
    await olive.as.mutation(api.loans.markReturned, { loanId });
    expect(await due()).toEqual([]);
  });

  test("reminders that are not due cannot be claimed", async () => {
    const { olive, loanId, key, n8n } = await setupOverdue();
    const claim = async (k: string) =>
      (await n8n("POST", "/n8n/claim", { key: k, runId: "9" })).json();
    for (const bad of [
      `overdue:${loanId}:2027-03-19`,
      "overdue:nonsense:2027-03-20",
      "made-up",
    ]) {
      expect(await claim(bad)).toEqual({ send: false });
    }
    await olive.as.mutation(api.loans.markReturned, { loanId });
    expect(await claim(key)).toEqual({ send: false });
  });

  test("a failed run is visible to admins and frees its message", async () => {
    const { ada, key, n8n } = await setupOverdue();
    await n8n("POST", "/n8n/claim", { key, runId: "9" });
    const report = { runId: "9", workflow: "Reminders", message: "Boom" };
    await n8n("POST", "/n8n/error", report);
    await n8n("POST", "/n8n/error", report);
    const problems = await ada.as.query(api.notifications.problems, {});
    expect(problems.errors).toHaveLength(1);
    expect(problems.failed).toHaveLength(1);
    const { loans } = await (await n8n("GET", "/n8n/overdue")).json();
    expect(loans).toHaveLength(1);
  });

  test("a run that dies silently is marked failed", async () => {
    const { t, key, n8n, notes } = await setupOverdue();
    await n8n("POST", "/n8n/claim", { key, runId: "9" });
    const state = async () =>
      (await notes()).find((n) => n.key === key)?.state;
    await t.mutation(internal.notifications.failStuck, {});
    expect(await state()).toBe("sending");
    vi.setSystemTime(new Date("2027-03-20T09:16:00Z"));
    await t.mutation(internal.notifications.failStuck, {});
    expect(await state()).toBe("failed");
  });
});
