export interface Plan {
  gain: number;
  moves: ("play" | "skip")[];
}

/** Memoize by remaining physical cards, position and spent skips. Ending is always available. */
export function plan(
  vector: readonly string[],
  hand: readonly number[],
  rate: number,
  costs: readonly number[],
  start = 0,
  spent = 0,
): Plan {
  const memo = new Map<string, Plan>();
  const cardMasks = new Map<string, number>();
  hand.forEach((value, i) =>
    cardMasks.set(String(value), (cardMasks.get(String(value)) ?? 0) | (1 << i)),
  );
  function visit(index: number, mask: number, used: number): Plan {
    if (!mask || index >= vector.length) return { gain: 0, moves: [] };
    const key = index + "/" + mask + "/" + used;
    const cached = memo.get(key);
    if (cached) return cached;
    let best: Plan = { gain: 0, moves: [] };
    const matches = mask & (cardMasks.get(vector[index]) ?? 0);
    if (matches) {
      const tail = visit(index + 1, mask ^ (matches & -matches), used);
      best = { gain: rate + tail.gain, moves: ["play", ...tail.moves] };
    }
    if (used < costs.length) {
      const tail = visit(index + 1, mask, used + 1);
      if (tail.gain - costs[used] > best.gain)
        best = { gain: tail.gain - costs[used], moves: ["skip", ...tail.moves] };
    }
    memo.set(key, best);
    return best;
  }
  return visit(start, (1 << hand.length) - 1, spent);
}
