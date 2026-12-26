import { randomInt, randomUUID } from "node:crypto";
import { createMatch, defaults, type Config } from "./model.ts";
export function deal(count: number, now: number, config: Config = defaults) {
  const deck = Array.from({ length: 200 }, (_, i) => ({ id: randomUUID(), value: i % 100 }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const orders = Array.from({ length: (config.series?.sets ?? 1) - 1 }, () => {
    const order = deck.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  });
  return createMatch(deck, count, randomInt(count), now, config, orders);
}
