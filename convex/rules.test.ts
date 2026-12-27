/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.{js,ts}", "!./**/*.test.ts"]);
const TODAY = "2027-03-10";
const drill = {
  name: "Drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "Cordless, two batteries",
};
const page = { numItems: 20, cursor: null };
const code = (c: string) => ({ data: { code: c } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});
afterEach(() => vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const join = async (name: string) => {
    const as = t.withIdentity({ name, subject: name });
    return { as, id: await as.mutation(api.users.ensure, {}) };
  };
  const olive = await join("Olive"); // owns the drill
  const ben = await join("Ben"); // borrows it
  const sam = await join("Sam"); // unrelated neighbour
  const ada = await join("Ada"); // admin
  await t.mutation(internal.users.setRole, { userId: ada.id, role: "admin" });
  const toolId = await olive.as.mutation(api.tools.create, drill);
  const ask = (who: typeof ben, startDate: string, endDate: string) =>
    who.as.mutation(api.loans.request, { toolId, startDate, endDate });
  const approve = (loanId: Awaited<ReturnType<typeof ask>>) =>
    olive.as.mutation(api.loans.respond, { loanId, approve: true });
  return { t, olive, ben, sam, ada, toolId, ask, approve };
}

describe("signed out", () => {
  test("the public list shows name and category only", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.listPublic, {})).toEqual([
      { name: "Drill", category: "power_tools" },
    ]);
  });

  test("everything else is refused", async () => {
    const { t, toolId, ben, ask } = await setup();
    const loanId = await ask(ben, "2027-03-11", "2027-03-12");
    const no = code("UNAUTHENTICATED");
    const today = TODAY;
    const calls = [
      t.query(api.tools.browse, { today, paginationOpts: page }),
      t.query(api.tools.myListings, { today }),
      t.query(api.loans.myRequests, {}),
      t.query(api.loans.incoming, {}),
      t.query(api.loans.listAll, { paginationOpts: page }),
      t.mutation(api.users.ensure, {}),
      t.mutation(api.users.setTrustedLender, { userId: ben.id, trusted: true }),
      t.mutation(api.tools.create, drill),
      t.mutation(api.tools.update, { toolId, ...drill }),
      t.mutation(api.tools.remove, { toolId }),
      t.mutation(api.loans.request, {
        toolId,
        startDate: "2027-03-11",
        endDate: "2027-03-12",
      }),
      t.mutation(api.loans.respond, { loanId, approve: true }),
      t.mutation(api.loans.markReturned, { loanId }),
      t.mutation(api.loans.cancel, { loanId }),
    ];
    for (const call of calls) await expect(call).rejects.toMatchObject(no);
  });
});

describe("listings", () => {
  test("only the owner can edit, not even an admin", async () => {
    const { olive, sam, ada, toolId } = await setup();
    const edit = { toolId, ...drill, name: "Hammer drill" };
    for (const who of [sam, ada]) {
      await expect(
        who.as.mutation(api.tools.update, edit),
      ).rejects.toMatchObject(code("FORBIDDEN"));
    }
    await olive.as.mutation(api.tools.update, edit);
    const mine = await olive.as.query(api.tools.myListings, { today: TODAY });
    expect(mine[0].name).toBe("Hammer drill");
  });

  test("a neighbour cannot remove it; the owner and an admin can", async () => {
    const { t, olive, sam, ada, toolId } = await setup();
    await expect(
      sam.as.mutation(api.tools.remove, { toolId }),
    ).rejects.toMatchObject(code("FORBIDDEN"));
    await ada.as.mutation(api.tools.remove, { toolId });
    const second = await olive.as.mutation(api.tools.create, drill);
    await olive.as.mutation(api.tools.remove, { toolId: second });
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  test("removing a tool declines its open requests", async () => {
    const { olive, ben, toolId, ask } = await setup();
    await ask(ben, "2027-03-11", "2027-03-12");
    await olive.as.mutation(api.tools.remove, { toolId });
    const [loan] = await ben.as.query(api.loans.myRequests, {});
    expect(loan.status).toBe("declined");
  });

  test("blank and overlong text is refused", async () => {
    const { olive } = await setup();
    for (const bad of [{ name: "  " }, { description: "x".repeat(501) }]) {
      await expect(
        olive.as.mutation(api.tools.create, { ...drill, ...bad }),
      ).rejects.toMatchObject(code("INVALID"));
    }
  });

  test("browse filters by category and shows availability", async () => {
    const { ben, ask, approve } = await setup();
    const browse = (category?: "garden" | "power_tools") =>
      ben.as.query(api.tools.browse, {
        today: TODAY,
        category,
        paginationOpts: page,
      });
    expect((await browse("garden")).page).toEqual([]);
    expect((await browse("power_tools")).page[0].available).toBe(true);
    await approve(await ask(ben, TODAY, "2027-03-12"));
    expect((await browse()).page[0].available).toBe(false);
  });
});

describe("loans", () => {
  test("only the owner can approve, decline or mark returned", async () => {
    const { olive, ben, sam, ada, ask, approve } = await setup();
    const loanId = await ask(ben, "2027-03-11", "2027-03-12");
    for (const who of [ben, sam, ada]) {
      for (const yes of [true, false]) {
        await expect(
          who.as.mutation(api.loans.respond, { loanId, approve: yes }),
        ).rejects.toMatchObject(code("FORBIDDEN"));
      }
    }
    await approve(loanId);
    for (const who of [ben, sam, ada]) {
      await expect(
        who.as.mutation(api.loans.markReturned, { loanId }),
      ).rejects.toMatchObject(code("FORBIDDEN"));
    }
    await olive.as.mutation(api.loans.markReturned, { loanId });
    const [loan] = await ben.as.query(api.loans.myRequests, {});
    expect(loan.status).toBe("returned");
  });

  test("only the borrower can cancel, and only while pending", async () => {
    const { olive, ben, sam, ask, approve } = await setup();
    const first = await ask(ben, "2027-03-11", "2027-03-12");
    for (const who of [olive, sam]) {
      await expect(
        who.as.mutation(api.loans.cancel, { loanId: first }),
      ).rejects.toMatchObject(code("FORBIDDEN"));
    }
    await ben.as.mutation(api.loans.cancel, { loanId: first });
    const second = await ask(ben, "2027-03-11", "2027-03-12");
    await approve(second);
    await expect(
      ben.as.mutation(api.loans.cancel, { loanId: second }),
    ).rejects.toMatchObject(code("CONFLICT"));
  });

  test("each person sees only their own loans", async () => {
    const { olive, ben, sam, ask } = await setup();
    await ask(ben, "2027-03-11", "2027-03-12");
    expect(await ben.as.query(api.loans.myRequests, {})).toHaveLength(1);
    expect(await olive.as.query(api.loans.incoming, {})).toHaveLength(1);
    expect(await sam.as.query(api.loans.myRequests, {})).toEqual([]);
    expect(await sam.as.query(api.loans.incoming, {})).toEqual([]);
  });

  test("you cannot borrow your own tool or ask twice", async () => {
    const { olive, ben, ask } = await setup();
    await expect(
      ask(olive, "2027-03-11", "2027-03-12"),
    ).rejects.toMatchObject(code("INVALID"));
    await ask(ben, "2027-03-11", "2027-03-12");
    await expect(
      ask(ben, "2027-03-20", "2027-03-21"),
    ).rejects.toMatchObject(code("CONFLICT"));
  });

  test.each([
    ["2027-03-12", "2027-03-11"], // ends before it starts
    ["2027-03-01", "2027-03-12"], // in the past
    ["2027-03-11", "2027-04-10"], // 31 days
    ["2027-02-30", "2027-03-12"], // not a real day
    ["tomorrow", "2027-03-12"],
  ])("dates %s to %s are refused", async (start, end) => {
    const { ben, ask } = await setup();
    await expect(ask(ben, start, end)).rejects.toMatchObject(code("INVALID"));
  });

  test("approved loans cannot share a day", async () => {
    const { ben, sam, ask, approve } = await setup();
    const a = await ask(ben, "2027-03-11", "2027-03-14");
    const b = await ask(sam, "2027-03-14", "2027-03-16");
    await approve(a);
    await expect(approve(b)).rejects.toMatchObject(code("CONFLICT"));
    await sam.as.mutation(api.loans.cancel, { loanId: b });
    await approve(await ask(sam, "2027-03-15", "2027-03-16"));
  });

  test("an overdue tool stays unavailable until it is returned", async () => {
    const { olive, ben, sam, ask, approve } = await setup();
    const loanId = await ask(ben, "2027-03-10", "2027-03-11");
    await approve(loanId);
    vi.setSystemTime(new Date("2027-03-20T12:00:00Z"));
    await expect(
      ask(sam, "2027-03-21", "2027-03-22"),
    ).rejects.toMatchObject(code("CONFLICT"));
    await olive.as.mutation(api.loans.markReturned, { loanId });
    await ask(sam, "2027-03-21", "2027-03-22");
  });
});

describe("admin", () => {
  test("only an admin sees all loans and marks trusted lenders", async () => {
    const { olive, ben, ada, ask } = await setup();
    await ask(ben, "2027-03-11", "2027-03-12");
    const trust = { userId: olive.id, trusted: true };
    await expect(
      olive.as.query(api.loans.listAll, { paginationOpts: page }),
    ).rejects.toMatchObject(code("FORBIDDEN"));
    await expect(
      olive.as.mutation(api.users.setTrustedLender, trust),
    ).rejects.toMatchObject(code("FORBIDDEN"));
    const all = await ada.as.query(api.loans.listAll, { paginationOpts: page });
    expect(all.page).toHaveLength(1);
    await ada.as.mutation(api.users.setTrustedLender, trust);
    expect(await olive.as.query(api.users.me, {})).toMatchObject({
      trustedLender: true,
    });
  });

  test("signing in again does not change a role or add a user", async () => {
    const { ada } = await setup();
    expect(await ada.as.mutation(api.users.ensure, {})).toBe(ada.id);
    expect(await ada.as.query(api.users.me, {})).toMatchObject({
      role: "admin",
    });
  });
});

test("sample data can be added twice without duplicates", async () => {
  const t = convexTest(schema, modules);
  expect(await t.mutation(internal.sample.add, {})).toEqual({ added: 4 });
  expect(await t.mutation(internal.sample.add, {})).toEqual({ added: 0 });
  expect(await t.query(api.tools.listPublic, {})).toHaveLength(4);
});
