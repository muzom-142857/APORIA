import { parseRule, evaluate, registrationCost, RuleError } from "@aporia/sequence";
export type Entry = {
  source: string;
  kind: string;
  key: string;
  values: number[];
  cost: number;
  distinct: number;
  exposure: number;
  index: number;
};
// One stratum per parameter family, all 100 initial values before advancing.
export function designSource(x: number, j: number) {
  const d = Math.ceil(j / 12) * (j % 2 ? 1 : -1),
    m = 3 + Math.floor(j / 12),
    r = "initial=" + x + "\nnext=";
  if (!j) return ["constant", "formula=" + x];
  const k = (j - 1) % 12;
  return [
    ["arithmetic", r + "prev+" + d],
    ["arithmetic", r + "prev+" + d],
    ["geometric", r + "prev*" + m],
    ["quadratic", "formula=" + x + "+(n-1)^2*" + d],
    ["polynomial", "formula=" + x + "+(n-1)^3*" + d],
    ["modular", r + "(prev+" + m + ")%97"],
    ["alternating", "formula=" + x + "+((n-1)%2)*" + m],
    ["periodic", "formula=" + x + "+(n-1)%" + m],
    ["nonlinear", r + "(prev*prev+" + m + ")%99"],
    ["branch", r + "if isEven(n) then prev+" + m + " else prev"],
    ["digits", r + "reverseDigits(prev)+" + m],
    ["compound", r + "(prev*" + m + "+digitSum(n)+2)%99"],
  ][k];
}
// Independent hypothesis grammar. Neither calls the generator nor consumes its selected vectors.
export function inverseSource(x: number, j: number) {
  const a = Math.floor(j / 8) + 1,
    b = j % 8,
    r = "initial=" + x + "\nnext=";
  if (!j) return "formula=" + x;
  return [
    r + "prev-" + a,
    r + "prev+" + a,
    "formula=" + x + "+((n-1)%" + (a + 1) + ")",
    r + "prev*" + a,
    r + "(prev+" + a + ")%97",
    r + "if isEven(n) then prev+" + a + " else prev",
    "formula=" + x + "+(n-1)^2*" + a,
    "formula=" + x + "+((n-1)%2)*" + a,
  ][b];
}
const caches = new Map<string, Entry[][]>();
export function library(terms: number, inverse = false) {
  const id = terms + ":" + inverse;
  if (caches.has(id)) return caches.get(id)!;
  const buckets = Array.from({ length: 100 }, (): Entry[] => []);
  for (let index = 0; index < 20000; index++) {
    const x = index % 100,
      j = Math.floor(index / 100);
    const [kind, source] = inverse
      ? ["hypothesis", inverseSource(x, j)]
      : designSource(
          x,
          j === 0 ? 0 : 1 + ((j - 1 + (x % 12)) % 12) + 12 * Math.floor((j - 1) / 12),
        );
    try {
      const rule = parseRule(source),
        cost = registrationCost(rule, { maxCost: 12 });
      const vector = evaluate(rule, terms),
        values = vector.map((v) => Number(v));
      const distinct = new Set(vector.slice(0, 8)).size;
      const steps = new Set(values.slice(1, 8).map((n, i) => n - values[i])).size;
      buckets[x].push({
        kind,
        source,
        cost,
        values,
        key: vector.join(","),
        distinct,
        index,
        exposure: 1 / (1 + Math.log2(steps) + Math.min(1, distinct - 1) * 0.5),
      });
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
    }
  }
  caches.set(id, buckets);
  return buckets;
}
export function pathStats(values: number[], counts: Uint8Array, limit: number, skips: number) {
  let played = 0,
    spent = 0,
    required = 0,
    carry = 0;
  for (let i = 0; i < limit; i++) {
    const x = values[i];
    if (counts[x]) {
      counts[x]--;
      played++;
      required = spent;
      carry += Number(!!counts[x - 1]) + Number(!!counts[x + 1]);
    } else if (++spent > skips) break;
  }
  return { played, required, carry };
}
