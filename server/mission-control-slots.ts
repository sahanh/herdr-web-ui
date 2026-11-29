import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { badRequest, jsonResponse } from "./http.ts";

/**
 * Mission control's slots (fork only: sahanh/herdr-web-ui).
 *
 * The launcher's palette pins the few sessions of a sitting to the keys 1 to 9: Cmd+K, then the
 * digit. The launcher keeps them packed: it reorders them, and taking one out moves the ones
 * after it up a key, each as one write of the whole list. Kept in the state dir like the Focus
 * and Watch picks, so every browser and device has the same slots.
 *
 *   GET    /api/mission-control/slots       every slot: { slots: { "1": { id, label } } }
 *   PUT    /api/mission-control/slots       replace them all with { slots: [{ id, label }] }, in key order
 *   PUT    /api/mission-control/slots/<n>   pin { id, label } to slot n
 *   DELETE /api/mission-control/slots/<n>   empty slot n
 *
 * A session sits in one slot at most: pinning it to n takes it out of the slot it was in, and
 * that slot gets n's old session, in one write (a swap). The id is the launcher's
 * machine/workspace/tab (or a group's); the label is its name when pinned, which tells a tab
 * from a later one that reuses its id.
 */
export interface Slot { id: string; label: string }
export type Slots = Record<string, Slot>;

const ROUTE = "/api/mission-control/slots";
const ID_MAX = 256;
const LABEL_MAX = 200;
const isSlot = (n: string) => /^[1-9]$/.test(n);

function sanitizeSlot(raw: unknown): Slot | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, label } = raw as Record<string, unknown>;
  if (typeof id !== "string" || !id || id.length > ID_MAX) return null;
  if (typeof label !== "string" || label.length > LABEL_MAX) return null;
  return { id, label };
}

export class SlotStore {
  constructor(private readonly path: string) {}

  static inStateDir(stateDir: string): SlotStore {
    return new SlotStore(join(stateDir, "mission-control-slots.json"));
  }

  /** What is on disk; a missing or broken file is no slots, never an error. */
  read(): Slots {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(this.path, "utf8")); } catch { return {}; }
    const slots: Slots = {};
    const record = typeof raw === "object" && raw !== null ? (raw as { slots?: unknown }).slots : null;
    if (typeof record !== "object" || record === null) return slots;
    for (const [n, value] of Object.entries(record)) {
      const slot = isSlot(n) ? sanitizeSlot(value) : null;
      if (slot) slots[n] = slot;
    }
    return slots;
  }

  private write(slots: Slots): void {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ slots }), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.path);
  }

  set(n: string, slot: Slot): Slots {
    const slots = this.read();
    const from = Object.keys(slots).find((k) => k !== n && slots[k]!.id === slot.id);
    if (from) {
      if (slots[n]) slots[from] = slots[n]!;
      else delete slots[from];
    }
    slots[n] = slot;
    this.write(slots);
    return slots;
  }

  /** Replaces every slot: the list's first is slot 1. */
  replace(list: Slot[]): Slots {
    const slots: Slots = {};
    list.forEach((slot, i) => { slots[String(i + 1)] = slot; });
    this.write(slots);
    return slots;
  }

  remove(n: string): Slots {
    const slots = this.read();
    if (!(n in slots)) return slots;
    delete slots[n];
    this.write(slots);
    return slots;
  }
}

export function isSlotsPath(pathname: string): boolean {
  return pathname === ROUTE || pathname.startsWith(`${ROUTE}/`);
}

export async function handleSlotsRequest(request: Request, pathname: string, store: SlotStore): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  if (pathname === ROUTE) {
    if (request.method === "GET") return jsonResponse({ slots: store.read() }, 200, headers);
    if (request.method !== "PUT") return jsonResponse({ error: { code: "method_not_allowed", message: "GET or PUT" } }, 405);
    let body: unknown;
    try { body = await request.json(); } catch { return badRequest("invalid_json", "Body must be JSON"); }
    const raw = typeof body === "object" && body !== null ? (body as { slots?: unknown }).slots : null;
    if (!Array.isArray(raw) || raw.length > 9) return badRequest("invalid_slots", "slots must be a list of at most 9");
    const list = raw.map(sanitizeSlot);
    if (list.some((slot) => !slot)) return badRequest("invalid_slot", "id must be 1-256 characters, label a string up to 200");
    const ids = list.map((slot) => slot!.id);
    if (new Set(ids).size !== ids.length) return badRequest("invalid_slots", "a session can hold one slot");
    return jsonResponse({ slots: store.replace(list as Slot[]) }, 200, headers);
  }
  const n = pathname.slice(ROUTE.length + 1);
  if (!isSlot(n)) return badRequest("invalid_slot", "Slot must be 1-9");
  if (request.method === "DELETE") return jsonResponse({ slots: store.remove(n) }, 200, headers);
  if (request.method !== "PUT") return jsonResponse({ error: { code: "method_not_allowed", message: "PUT or DELETE" } }, 405);
  let body: unknown;
  try { body = await request.json(); } catch { return badRequest("invalid_json", "Body must be JSON"); }
  const slot = sanitizeSlot(body);
  if (!slot) return badRequest("invalid_slot", "id must be 1-256 characters, label a string up to 200");
  return jsonResponse({ slots: store.set(n, slot) }, 200, headers);
}
