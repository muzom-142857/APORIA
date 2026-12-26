import { type Expr, type Rule, fail, validateAst } from "./parser.ts";
type Q = readonly [bigint, bigint];
const abs = (x: bigint) => (x < 0n ? -x : x);
function rational(a: bigint, b: bigint, p: number): Q {
  if (!b) fail("DIV_ZERO", p);
  let x = abs(a),
    y = abs(b);
  while (y) [x, y] = [y, x % y];
  const gcd = b < 0n ? -x : x;
  const result = [a / gcd, b / gcd] as const;
  if (result.some((v) => abs(v).toString(2).length > 256)) fail("BIT_LIMIT", p);
  return result;
}
function root(x: bigint, p: number) {
  if (x < 0n) fail("SQRT", p);
  if (!x) return 0n;
  let r = x,
    next = (r + 1n) / 2n;
  while (next < r) {
    r = next;
    next = (r + x / r) / 2n;
  }
  if (r * r !== x) fail("SQRT", p);
  return r;
}
function isPrime(x: bigint, step?: () => void): boolean {
  if (x < 2n) return false;
  for (let i = 2n; i * i <= x; i++) {
    step?.();
    if (x % i === 0n) return false;
  }
  return true;
}
const primes: bigint[] = [];
for (let k = 2n; primes.length < 1000; k++) if (isPrime(k)) primes.push(k);

export function evaluate(rule: Rule, length = 23): string[] {
  validateAst(rule, "GUESS");
  if (!Number.isInteger(length) || length < 1 || length > 23) fail("LENGTH", 0);
  const terms = rule.initial.slice(0, length).map(BigInt);
  let steps = 0;
  function run(e: Expr): Q {
    const p = e.position,
      op = e.op;
    const step = () => {
      if (++steps > 10000) fail("STEP_LIMIT", p);
    };
    step();
    if (op === "literal" && e.value !== undefined) return [e.value, 1n];
    if (op === "n") return [BigInt(terms.length + 1), 1n];
    if (op === "prev" || op === "prev2") return [terms[terms.length - (op === "prev" ? 1 : 2)], 1n];
    const [a, b] = run(e.args[0]);
    if (op === "if") return run(e.args[a !== 0n ? 1 : 2]);
    if (op === "not") return [a ? 0n : 1n, 1n];
    if (op === "and") return a ? run(e.args[1]) : [0n, 1n];
    if (op === "or") return a ? [1n, 1n] : run(e.args[1]);
    if (e.args.length === 2) {
      const [c, d] = run(e.args[1]);
      switch (op) {
        case "+":
          return rational(a * d + b * c, b * d, p);
        case "-":
          return rational(a * d - b * c, b * d, p);
        case "*":
          return rational(a * c, b * d, p);
        case "/":
          return rational(a * d, b * c, p);
        case "%":
          if (b !== 1n || d !== 1n || c <= 0n) fail("MOD_DOMAIN", p);
          return [((a % c) + c) % c, 1n];
        case "^":
          if (!a && !c) fail("ZERO_POWER", p);
          return rational(a ** c, b ** c, p);
        case "==":
          return [BigInt(a * d === c * b), 1n];
        case "!=":
          return [BigInt(a * d !== c * b), 1n];
        case "<":
          return [BigInt(a * d < c * b), 1n];
        case "<=":
          return [BigInt(a * d <= c * b), 1n];
        case ">":
          return [BigInt(a * d > c * b), 1n];
        case ">=":
          return [BigInt(a * d >= c * b), 1n];
      }
    }
    switch (op) {
      case "neg":
        return [-a, b];
      case "abs":
        return [abs(a), b];
      case "sqrt":
        return [root(a, p), root(b, p)];
      case "floor":
        return [a / b - (a < 0n && a % b !== 0n ? 1n : 0n), 1n];
      case "ceil":
        return [a / b + (a > 0n && a % b !== 0n ? 1n : 0n), 1n];
    }
    if (b !== 1n) fail("INTEGER_REQUIRED", p);
    if (op === "isEven" || op === "isOdd")
      return [BigInt((a % 2n === 0n) === (op === "isEven")), 1n];
    if (op === "isPrime") {
      if (a > 1000000n) fail("DOMAIN", p);
      return [BigInt(isPrime(a, step)), 1n];
    }
    if (op === "prime") {
      if (a < 1n || a > 1000n) fail("DOMAIN", p);
      return [primes[Number(a) - 1], 1n];
    }
    if (op === "divisorCount") {
      if (a < 1n || a > 1000000n) fail("DOMAIN", p);
      let count = 0n;
      for (let i = 1n; i * i <= a; i++) {
        step();
        if (a % i === 0n) count += i * i === a ? 1n : 2n;
      }
      return [count, 1n];
    }
    if (a < 0n) fail("DOMAIN", p);
    const digits = a.toString().split("");
    switch (op) {
      case "digitCount":
        return [BigInt(digits.length), 1n];
      case "digitSum":
        return [digits.reduce((s, d) => s + BigInt(d), 0n), 1n];
      case "reverseDigits":
        return rational(BigInt(digits.reverse().join("")), 1n, p);
      default:
        return fail("SYNTAX", p);
    }
  }
  while (terms.length < length) {
    const [a, b] = run(rule.expression);
    if (b !== 1n) fail("NON_INTEGER_TERM", rule.expression.position);
    terms.push(a);
  }
  return terms.map(String);
}
