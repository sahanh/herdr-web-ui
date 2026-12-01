/** herdr's tab.move counts insertion boundaries before removing the source tab. */
export function movedTabOrder(ids: readonly string[], tabId: string, insertIndex: number): string[] | null {
  const source = ids.indexOf(tabId);
  if (source < 0 || !Number.isInteger(insertIndex) || insertIndex < 0 || insertIndex > ids.length) return null;
  const target = insertIndex > source ? insertIndex - 1 : insertIndex;
  if (target === source) return null;
  const order = [...ids];
  order.splice(source, 1);
  order.splice(target, 0, tabId);
  return order;
}

/** One adjacent move, expressed in native insertion-boundary coordinates. */
export function adjacentTabBoundary(ids: readonly string[], tabId: string, direction: -1 | 1): number | null {
  const source = ids.indexOf(tabId);
  if (source < 0 || source + direction < 0 || source + direction >= ids.length) return null;
  return direction < 0 ? source - 1 : source + 2;
}

/** DOM hit rectangles stay in snapshot order, including the source tab. */
export function tabDropBoundary(rects: readonly { left: number; right: number }[], x: number): number {
  const before = rects.findIndex((rect) => x < (rect.left + rect.right) / 2);
  return before < 0 ? rects.length : before;
}

/**
 * A tab group moves as one block: herdr moves one tab at a time, so its tabs go one by one.
 * `anchor` is the first tab outside the block at or after the drop boundary (null: the end).
 * Moving the block's own tabs never shifts the others, so each step can aim at it.
 */
export function blockTarget(ids: readonly string[], members: readonly string[], boundary: number): { order: string[]; block: string[]; anchor: string | null } | null {
  const block = ids.filter((id) => members.includes(id));
  if (!block.length || !Number.isInteger(boundary) || boundary < 0 || boundary > ids.length) return null;
  const anchor = ids.slice(boundary).find((id) => !members.includes(id)) ?? null;
  const rest = ids.filter((id) => !members.includes(id));
  const at = anchor === null ? rest.length : rest.indexOf(anchor);
  return { order: [...rest.slice(0, at), ...block, ...rest.slice(at)], block, anchor };
}

/** The next move toward a block's target, last tab first: each goes just before the one after it
 * in the block (the last, before the anchor), so a placed tab stays placed. null when it's there. */
export function nextBlockMove(ids: readonly string[], block: readonly string[], anchor: string | null): { tabId: string; boundary: number } | null {
  for (let i = block.length - 1; i >= 0; i--) {
    const next = i === block.length - 1 ? anchor : block[i + 1]!;
    const boundary = next === null ? ids.length : ids.indexOf(next);
    if (boundary < 0) return null;
    if (movedTabOrder(ids, block[i]!, boundary)) return { tabId: block[i]!, boundary };
  }
  return null;
}
