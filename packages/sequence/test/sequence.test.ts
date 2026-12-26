import { describe, it, expect } from "vitest";
import {
  commit,
  complexity,
  equivalent,
  evaluate,
  hypothesis,
  parseRule,
  preview,
  RuleError,
  validateAst,
} from "../src/index.ts";
const f = (s: string) => hypothesis(`formula=${s}`);
describe("수열 v0.1", () => {
  it.each([
    ["formula=n", 0, 5],
    ["formula=2*n+1", 4, 4],
    ["initial=3\nnext=prev+2", 3, 4],
    ["formula=n^2", 3, 4],
    ["initial=16\nnext=prev+5+2*(n-1)", 8, 2],
    ["initial=12\nnext=prev+digitSum(prev)", 5, 3],
  ] as const)("비용과 보상 %s", (s, c, r) => {
    const a = parseRule(s);
    expect(complexity(a)).toBe(c);
    expect(preview(a, []).rate).toBe(r);
  });
  it("정확한 23항과 점화식 동치", () => {
    const n = Array.from({ length: 23 }, (_, i) => String(i + 1));
    expect(f("n")).toEqual(n);
    expect(f("(n/2)*2")).toEqual(n);
    const odd = f("2*n+1");
    expect(odd.at(-1)).toBe("47");
    expect(equivalent(odd, hypothesis("initial=3\nnext=prev+2"))).toBe(true);
    expect(equivalent(n, f("n+(n-1)*(n-2)*(n-3)"))).toBe(false);
    expect(equivalent(n, f("n+floor(n/24)"))).toBe(true);
    expect(equivalent(n.slice(0, 3), n.slice(0, 3))).toBe(false);
    expect(hypothesis("initial=[1,1]\nnext=prev+prev2").at(-1)).toBe("28657");
  });
  it.each([
    ["-3%5", "2"],
    ["sqrt(9)", "3"],
    ["sqrt(9/4)*2", "3"],
    ["-2^2", "4"],
    ["digitSum(12)", "3"],
    ["reverseDigits(10)", "1"],
    ["digitCount(0)", "1"],
    ["prime(n)", "83"],
    ["floor(-3/2)", "-2"],
    ["ceil(-3/2)", "-1"],
    ["divisorCount(36)", "9"],
    ["if (n%2)==0 then n+1 else n-1", "22"],
    ["if not isEven(1) or isOdd(1/0) then 1 else 1/0", "1"],
  ])("정확 평가 %s", (s, v) => expect(f(s).at(-1)).toBe(v));
  it.each([
    "n/2",
    "sqrt(2)",
    "0/0",
    "0^0",
    "prev",
    "if 7>=n then 0 else 1",
    "eval(0)",
    "'x'",
    "n.constructor",
    "while(true)",
    "2^n",
    "2^9",
    "2^2^2",
    "100",
    "prime(0)",
    "divisorCount(0)",
    "if isEven(1/2) then n else n",
    "9".repeat(4097),
    `${"(".repeat(500)}1${")".repeat(500)}`,
    `${"n+".repeat(140)}n`,
    `${"n+".repeat(30)}n`,
    "((99^8)^8)^8",
  ])("잘못된 수식 %s", (s) => expect(() => f(s)).toThrow(RuleError));
  it("등록과 가설의 제한", () => {
    const a = parseRule("initial=6\nnext=if prev%2==0 then prev/2 else 3*prev+1");
    expect(complexity(a)).toBe(15);
    expect(() => validateAst(a)).toThrow();
    expect(evaluate(a)).toHaveLength(23);
    for (const count of [12, 13]) {
      const r = parseRule(`formula=n${"+n".repeat(count)}`);
      if (count === 12) expect(validateAst(r)).toBe(12);
      else expect(() => validateAst(r)).toThrow();
      expect(validateAst(r, "GUESS")).toBe(count);
    }
    expect(() => hypothesis("initial=1\nnext=prev2")).toThrow();
    expect(() => commit("formula=n", [2])).toThrow("FIRST_CARD");
    expect(preview(parseRule("formula=n"), [1, 2, 4])).toMatchObject({
      playablePrefix: 2,
      skipPlan: [3],
    });
    expect(complexity(parseRule("formula=-(3)+-3"))).toBe(4);
  });
  it("고정 시드 생성식과 임의 토큰", () => {
    let seed = 193;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 300; i++) {
      const k = (rand() % 98) + 1;
      expect(f(`n/${k}*${k}`)).toEqual(f("n"));
      const source = Array.from({ length: rand() % 48 }, () => "n+-*()^;12"[rand() % 10]).join("");
      try {
        f(source);
      } catch (error) {
        expect(error).toBeInstanceOf(RuleError);
      }
    }
  });
});
it("소수·약수 탐색에도 규칙 전체 연산 한도 적용", () => {
  expect(() => hypothesis("formula=divisorCount(10^6)")).toThrow("STEP_LIMIT");
});
it("선택되지 않은 분기는 평가하지 않고 등록 분기 수는 제한", () => {
  const ast = parseRule("formula=if isOdd(1) then n else if isEven(0) then 0/0 else 0");
  expect(evaluate(ast)).toEqual(f("n"));
  expect(() => validateAst(ast)).toThrow("BRANCH_LIMIT");
});
