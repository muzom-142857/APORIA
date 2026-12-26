import { parseRule, validateAst, defaultPolicy, fail, type Rule } from "./parser.ts";
import { evaluate } from "./evaluate.ts";
export { evaluate };
export {
  parseRule,
  validateAst,
  complexity,
  defaultPolicy,
  RuleError,
  type Rule,
  type Expr,
} from "./parser.ts";
export function equivalent(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== 23 || b.length !== 23) return false;
  for (let i = 0; i < 23; i++) {
    if (typeof a[i] !== "string" || !/^(0|-?[1-9]\d*)$/.test(a[i]) || a[i] !== b[i]) return false;
  }
  return true;
}
export function hypothesis(source: string) {
  return evaluate(parseRule(source));
}
export function preview(rule: Rule, hand: readonly number[], policy = defaultPolicy, skips = 3) {
  const cost = validateAst(rule, "REGISTER", policy.maxCost),
    vector = evaluate(rule);
  const rate = policy.rewardBands.find(([max]) => cost <= max)?.[1];
  if (rate === undefined) fail("COST_LIMIT", rule.expression.position);
  const remaining = hand.map(String),
    skipPlan: number[] = [];
  let playablePrefix = 0;
  for (const [i, value] of vector.entries()) {
    const card = remaining.indexOf(value);
    if (card >= 0) {
      remaining.splice(card, 1);
      if (!skipPlan.length) playablePrefix++;
    } else if (skipPlan.length < skips) skipPlan.push(i + 1);
    else break;
    if (!remaining.length) break;
  }
  return { cost, vector, rate, playablePrefix, skipPlan };
}
export function commit(source: string, hand: readonly number[], policy = defaultPolicy, skips = 3) {
  const { vector, cost, rate, playablePrefix } = preview(parseRule(source), hand, policy, skips);
  if (!playablePrefix) fail("FIRST_CARD", 0);
  return { source, astVersion: "0.1.0", vector, cost, rate };
}
