import { afterEach, expect, it } from "bun:test";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { handleSlotsRequest, SlotStore } from "./mission-control-slots.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function store(): { store: SlotStore; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "mission-control-slots-"));
  dirs.push(dir);
  return { store: SlotStore.inStateDir(dir), dir };
}

const route = "/api/mission-control/slots";
const call = (s: SlotStore, method: string, path: string, body?: unknown) =>
  handleSlotsRequest(new Request(`http://app${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), path, s);

it("keeps no slots until one is pinned, and a broken file reads as none", () => {
  const { store: s, dir } = store();
  expect(s.read()).toEqual({});
  writeFileSync(join(dir, "mission-control-slots.json"), "{not json");
  expect(s.read()).toEqual({});
});

it("pins, swaps and empties slots, in a private file", async () => {
  const { store: s, dir } = store();
  const lead = { id: "m1/w2/w2:t7", label: "lead management run" };
  const ship = { id: "m1/w2/w2:t8", label: "ship" };
  expect((await call(s, "PUT", `${route}/1`, lead)).status).toBe(200);
  await call(s, "PUT", `${route}/2`, ship);
  expect(statSync(join(dir, "mission-control-slots.json")).mode & 0o777).toBe(0o600);
  expect(s.read()).toEqual({ "1": lead, "2": ship });

  // a session moves to the slot it's pinned to, and that slot's session takes its old one
  await call(s, "PUT", `${route}/2`, lead);
  expect(s.read()).toEqual({ "1": ship, "2": lead });
  // to an empty slot, it simply moves
  await call(s, "PUT", `${route}/4`, lead);
  expect(s.read()).toEqual({ "1": ship, "4": lead });

  const listed = await (await call(s, "GET", route)).json() as { slots: Record<string, unknown> };
  expect(Object.keys(listed.slots).sort()).toEqual(["1", "4"]);
  await call(s, "DELETE", `${route}/1`);
  expect(s.read()).toEqual({ "4": lead });
});

it("replaces the whole list in one write, packed from 1", async () => {
  const { store: s } = store();
  const a = { id: "m1/w2/w2:t7", label: "lead" };
  const b = { id: "m1/w2/w2:t8", label: "ship" };
  const c = { id: "m2/w1/w1:t1", label: "meals" };
  await call(s, "PUT", `${route}/1`, a);
  await call(s, "PUT", `${route}/4`, b);
  const res = await call(s, "PUT", route, { slots: [b, c, a] });
  expect(res.status).toBe(200);
  expect(s.read()).toEqual({ "1": b, "2": c, "3": a });
  await call(s, "PUT", route, { slots: [b, a] });
  expect(s.read()).toEqual({ "1": b, "2": a });
  await call(s, "PUT", route, { slots: [] });
  expect(s.read()).toEqual({});
});

it("refuses a list it cannot keep", async () => {
  const { store: s } = store();
  const a = { id: "x", label: "a" };
  await call(s, "PUT", `${route}/1`, a);
  expect((await call(s, "PUT", route, { slots: [a, a] })).status).toBe(400);
  expect((await call(s, "PUT", route, { slots: Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, label: "a" })) })).status).toBe(400);
  expect((await call(s, "PUT", route, { slots: [{ id: "" , label: "a" }] })).status).toBe(400);
  expect((await call(s, "PUT", route, { slots: "no" })).status).toBe(400);
  expect(s.read()).toEqual({ "1": a });
});

it("refuses slots it cannot keep", async () => {
  const { store: s } = store();
  const ok = { id: "x", label: "a" };
  expect((await call(s, "PUT", `${route}/0`, ok)).status).toBe(400);
  expect((await call(s, "PUT", `${route}/10`, ok)).status).toBe(400);
  expect((await call(s, "PUT", `${route}/1`, { id: "", label: "a" })).status).toBe(400);
  expect((await call(s, "PUT", `${route}/1`, { id: "x" })).status).toBe(400);
  expect((await call(s, "PUT", `${route}/1`, { id: "x", label: "a".repeat(201) })).status).toBe(400);
  expect((await call(s, "POST", route)).status).toBe(405);
  expect(s.read()).toEqual({});
});
