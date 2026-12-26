export class RuleError extends Error {
  readonly code: string;
  readonly position: number;
  constructor(code: string, position: number) {
    super(code);
    this.code = code;
    this.position = position;
  }
}
export function fail(code: string, position: number): never {
  throw new RuleError(code, position);
}

export interface Expr {
  op: string;
  position: number;
  args: Expr[];
  value?: bigint;
}
export interface Rule {
  initial: number[];
  expression: Expr;
}
const calls = new Set(
  "abs floor ceil sqrt digitSum digitCount reverseDigits prime divisorCount isPrime isEven isOdd".split(
    " ",
  ),
);
const precedence: Record<string, number> = Object.assign(Object.create(null), {
  or: 1,
  and: 2,
  "==": 3,
  "!=": 3,
  "<": 3,
  ">": 3,
  "<=": 3,
  ">=": 3,
  "+": 4,
  "-": 4,
  "*": 5,
  "/": 5,
  "%": 5,
  "^": 6,
});

export function parseRule(source: string): Rule {
  if (
    typeof source !== "string" ||
    source.length > 4096 ||
    new TextEncoder().encode(source).length > 4096
  )
    fail("SOURCE_LIMIT", 0);
  const tokens: { text: string; pos: number }[] = [];
  const lexer = /\s+|[a-zA-Z][a-zA-Z0-9]*|[0-9]+|==|!=|<=|>=|[-+*/%^=()[\],<>]/gy;
  let offset = 0;
  while (offset < source.length) {
    const match = lexer.exec(source);
    if (!match) fail("TOKEN", offset);
    if (match[0].trim()) tokens.push({ text: match[0], pos: offset });
    offset = lexer.lastIndex;
  }
  tokens.push({ text: "", pos: source.length });
  let cursor = 0,
    nodes = 0;
  const peek = () => tokens[cursor].text;
  const pos = () => tokens[cursor].pos;
  function take(text: string) {
    if (peek() !== text) fail("SYNTAX", pos());
    cursor++;
  }
  function literal(): bigint {
    if (!/^\d+$/.test(peek())) fail("LITERAL", pos());
    const p = pos(),
      value = BigInt(tokens[cursor++].text);
    if (value > 99n) fail("LITERAL_LIMIT", p);
    return value;
  }
  function node(op: string, position: number, args: Expr[] = [], value?: bigint): Expr {
    if (++nodes > 128) fail("NODE_LIMIT", position);
    return { op, position, args, value };
  }
  function expression(min = 0, depth = 0): Expr {
    const p = pos(),
      word = peek();
    if (depth > 64) fail("DEPTH_LIMIT", p);
    let left: Expr;
    if (/^\d+$/.test(word)) left = node("literal", p, [], literal());
    else if (word === "-") {
      take("-");
      left = /^\d+$/.test(peek())
        ? node("literal", p, [], -literal())
        : node("neg", p, [expression(7, depth + 1)]);
    } else if (word === "(") {
      take("(");
      left = expression(0, depth + 1);
      take(")");
    } else if (word === "if" && min === 0) {
      take("if");
      const condition = expression(0, depth + 1);
      take("then");
      const yes = expression(0, depth + 1);
      take("else");
      left = node("if", p, [condition, yes, expression(0, depth + 1)]);
    } else if (word === "not" && min <= 3) {
      take(word);
      left = node(word, p, [expression(3, depth + 1)]);
    } else if (calls.has(word)) {
      take(word);
      take("(");
      left = node(word, p, [expression(0, depth + 1)]);
      take(")");
    } else if (["n", "prev", "prev2"].includes(word)) {
      take(word);
      left = node(word, p);
    } else fail("SYNTAX", p);
    let powered = false;
    while (precedence[peek()] >= min) {
      const op = peek(),
        at = pos(),
        priority = precedence[op];
      take(op);
      if (op === "^") {
        if (powered) fail("POWER_CHAIN", at);
        const ep = pos(),
          exponent = literal();
        if (exponent > 8n) fail("EXPONENT_LIMIT", ep);
        left = node(op, at, [left, node("literal", ep, [], exponent)]);
        powered = true;
      } else left = node(op, at, [left, expression(priority + 1, depth + 1)]);
    }
    return left;
  }
  const initial: number[] = [];
  if (peek() === "formula") {
    take("formula");
    take("=");
  } else {
    take("initial");
    take("=");
    function seed() {
      const negative = peek() === "-";
      if (negative) take("-");
      const p = pos(),
        val = Number(literal());
      if (negative && val !== 0) fail("INITIAL_RANGE", p);
      initial.push(val);
    }
    if (peek() === "[") {
      take("[");
      seed();
      take(",");
      seed();
      take("]");
    } else seed();
    const last = tokens[cursor - 1];
    if (!/[\r\n]/.test(source.slice(last.pos + last.text.length, pos()))) fail("NEWLINE", pos());
    take("next");
    take("=");
  }
  const result = expression();
  if (peek() !== "") fail("SYNTAX", pos());
  return { initial, expression: result };
}

export const predicates = ["isPrime", "isEven", "isOdd"];
export const comparisons = ["==", "!=", "<", "<=", ">", ">="];
export const defaultPolicy = {
  maxCost: 12,
  rewardBands: [
    [2, 5],
    [4, 4],
    [7, 3],
    [10, 2],
    [12, 1],
  ] as readonly (readonly [number, number])[],
};
export function complexity(rule: Rule): number {
  const literals = new Set<bigint>();
  function cost(expr: Expr): number {
    if (expr.op === "literal") {
      if (expr.value === undefined) fail("LITERAL", expr.position);
      literals.add(expr.value);
      return 0;
    }
    const weight =
      expr.op === "n"
        ? 0
        : [...predicates, "prime", "divisorCount"].includes(expr.op)
          ? 3
          : [
                "%",
                "^",
                "sqrt",
                "floor",
                "ceil",
                "digitSum",
                "digitCount",
                "reverseDigits",
                "if",
              ].includes(expr.op)
            ? 2
            : 1;
    return expr.args.reduce((sum, arg) => sum + cost(arg), weight);
  }
  return cost(rule.expression) + literals.size;
}
export function validateAst(
  rule: Rule,
  mode: "REGISTER" | "GUESS" = "REGISTER",
  maxCost = defaultPolicy.maxCost,
) {
  if (
    !Array.isArray(rule.initial) ||
    rule.initial.length > 2 ||
    !rule.initial.every((n) => Number.isInteger(n) && n >= 0 && n <= 99)
  )
    fail("INITIAL_RANGE", 0);
  let branches = 0,
    nodes = 0;
  function visit(e: Expr, depth: number): boolean {
    if (++nodes > 128 || depth > 24) fail("AST_LIMIT", e.position);
    const leaf = ["literal", "n", "prev", "prev2"].includes(e.op);
    const unary = calls.has(e.op) || e.op === "neg" || e.op === "not";
    const arity = leaf ? 0 : unary ? 1 : e.op === "if" ? 3 : e.op in precedence ? 2 : -1;
    if (!Array.isArray(e.args) || e.args.length !== arity) fail("SYNTAX", e.position);
    if (e.op === "literal" && (typeof e.value !== "bigint" || e.value < -99n || e.value > 99n))
      fail("LITERAL_LIMIT", e.position);
    if (e.op === "^") {
      const exponent = e.args[1];
      if (
        exponent.op !== "literal" ||
        exponent.value === undefined ||
        exponent.value < 0n ||
        exponent.value > 8n
      )
        fail("EXPONENT_LIMIT", e.position);
    }
    const types = e.args.map((a) => visit(a, depth + 1));
    if (
      (e.op === "prev" && !rule.initial.length) ||
      (e.op === "prev2" && rule.initial.length !== 2)
    )
      fail("REFERENCE", e.position);
    if (e.op === "if") {
      if (++branches > (mode === "REGISTER" ? 1 : 2)) fail("BRANCH_LIMIT", e.position);
      if (!types[0] || types[1] || types[2]) fail("TYPE", e.position);
      return false;
    }
    if (["not", "and", "or"].includes(e.op)) {
      if (!types.every(Boolean)) fail("TYPE", e.position);
      return true;
    }
    if (types.some(Boolean)) fail("TYPE", e.position);
    if (comparisons.includes(e.op)) {
      if (e.args.some((a) => a.op === "n") && e.args.some((a) => a.op === "literal"))
        fail("INDEX_TEST", e.position);
      return true;
    }
    return predicates.includes(e.op);
  }
  if (visit(rule.expression, 1)) fail("TYPE", rule.expression.position);
  const cost = complexity(rule);
  if (mode === "REGISTER" && cost > maxCost) fail("COST_LIMIT", rule.expression.position);
  return cost;
}
