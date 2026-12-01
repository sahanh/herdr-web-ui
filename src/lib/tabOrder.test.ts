import { describe, expect, it } from "bun:test";
import { adjacentTabBoundary, blockTarget, movedTabOrder, nextBlockMove, tabDropBoundary } from "./tabOrder.ts";

describe("native tab insertion boundaries", () => {
  const ids = ["a", "b", "c", "d"];
  it("moves in both directions, including the first and last gaps", () => {
    expect(movedTabOrder(ids, "a", 4)).toEqual(["b", "c", "d", "a"]);
    expect(movedTabOrder(ids, "d", 0)).toEqual(["d", "a", "b", "c"]);
    expect(movedTabOrder(ids, "b", 3)).toEqual(["a", "c", "b", "d"]);
    expect(movedTabOrder(ids, "c", 1)).toEqual(["a", "c", "b", "d"]);
    expect(ids).toEqual(["a", "b", "c", "d"]);
  });
  it("ignores both gaps beside the source and refuses stale sources/invalid boundaries", () => {
    for (const index of [1, 2, -1, 5, 1.5, NaN]) expect(movedTabOrder(ids, "b", index)).toBeNull();
    expect(movedTabOrder(ids, "closed", 0)).toBeNull();
    expect(movedTabOrder([], "a", 0)).toBeNull();
  });
  it("keyboard and touch moves share the native coordinates without wrapping", () => {
    expect(adjacentTabBoundary(ids, "b", -1)).toBe(0);
    expect(adjacentTabBoundary(ids, "b", 1)).toBe(3);
    expect(adjacentTabBoundary(ids, "a", -1)).toBeNull();
    expect(adjacentTabBoundary(ids, "d", 1)).toBeNull();
    expect(adjacentTabBoundary(ids, "closed", 1)).toBeNull();
  });
  it("uses each tab midpoint, including clipped tabs in a scrolled strip", () => {
    const rects = [{ left: -80, right: 20 }, { left: 24, right: 144 }, { left: 148, right: 208 }];
    expect(tabDropBoundary(rects, -90)).toBe(0);
    expect(tabDropBoundary(rects, 0)).toBe(1);
    expect(tabDropBoundary(rects, 85)).toBe(2);
    expect(tabDropBoundary(rects, 208)).toBe(3);
  });
});

describe("a tab group moving as one block", () => {
  // herdr's side: each step is one tab.move, and its answer is the order the next step starts from
  const run = (ids: string[], members: string[], boundary: number) => {
    const target = blockTarget(ids, members, boundary)!;
    let order = ids, steps = 0;
    for (let step = nextBlockMove(order, target.block, target.anchor); step; step = nextBlockMove(order, target.block, target.anchor)) {
      order = movedTabOrder(order, step.tabId, step.boundary)!;
      if (++steps > members.length) throw new Error("did not settle");
    }
    return { order, target: target.order, steps };
  };
  it("lands where it was dropped, its tabs together and in their order", () => {
    const ids = ["a", "g1", "b", "g2", "c", "d"];
    for (let boundary = 0; boundary <= ids.length; boundary++) {
      const { order, target, steps } = run(ids, ["g1", "g2"], boundary);
      expect(order).toEqual(target);
      expect(steps).toBeLessThanOrEqual(2);
    }
    expect(run(ids, ["g1", "g2"], 6).order).toEqual(["a", "b", "c", "d", "g1", "g2"]);
    expect(run(ids, ["g1", "g2"], 0).order).toEqual(["g1", "g2", "a", "b", "c", "d"]);
    expect(run(ids, ["g1", "g2"], 5).order).toEqual(["a", "b", "c", "g1", "g2", "d"]);
  });
  it("makes no move when dropped where it already is", () => {
    const ids = ["a", "g1", "g2", "g3", "b"];
    for (const boundary of [1, 2, 3, 4]) expect(run(ids, ["g1", "g2", "g3"], boundary).steps).toBe(0);
    expect(run(ids, ["g1", "g2", "g3"], 5).order).toEqual(["a", "b", "g1", "g2", "g3"]);
    expect(run(ids, ["g1", "g2", "g3"], 0).order).toEqual(["g1", "g2", "g3", "a", "b"]);
  });
  it("refuses an empty block or a bad boundary", () => {
    expect(blockTarget(["a", "b"], ["x"], 0)).toBeNull();
    expect(blockTarget(["a", "b"], ["a"], 3)).toBeNull();
  });
});
