import { randomInt, randomUUID } from "node:crypto";
import { createMatch, defaults } from "./model.ts";
export function deal(count: number, now: number, config = defaults) {
  const deck = Array.from({ length: 200 }, (_, i) => ({ id: randomUUID(), value: i % 100 }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return createMatch(deck, count, randomInt(count), now, config);
}
