import { test, expect, type Browser, type Page } from "@playwright/test";
const origin = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4187";
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
async function players(browser: Browser, n: number) {
  const contexts = await Promise.all(
    Array.from({ length: n }, (_, i) =>
      browser.newContext({
        baseURL: origin,
        locale: "ko-KR",
        viewport: { width: i === 1 ? 320 : 1280, height: 900 },
      }),
    ),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  for (const p of pages)
    await p.addInitScript(() => {
      new MutationObserver((records) => {
        for (const rec of records)
          for (const node of rec.addedNodes)
            if (node instanceof HTMLElement && node.dataset.effect) {
              document.documentElement.setAttribute("data-seen-" + node.dataset.effect, "yes");
            }
      }).observe(document, { subtree: true, childList: true });
    });
  const errors: string[] = [];
  pages.forEach((p) => p.on("pageerror", (e) => errors.push(e.message)));
  await Promise.all(pages.map((p) => p.goto("/")));
  return { pages, errors, close: () => Promise.all(contexts.map((c) => c.close())) };
}
async function setup(
  pages: Page[],
  size: number,
  bot = false,
  series: boolean | "experimental" = false,
) {
  const [host] = pages;
  await host.getByRole("button", { name: bot ? /봇과 연습/ : /방 만들기/ }).click();
  await host
    .getByLabel("경기 방식")
    .selectOption(series === "experimental" ? "0.3.0" : series ? "0.2.0" : "0.1.0");
  await host.getByLabel("플레이어 이름").fill("호스트");
  await host.getByRole("combobox", { name: "인원", exact: true }).selectOption(String(size));
  await button(host, "로비 열기").click();
  const code = await host.getByTestId("room-code").innerText();
  for (const [i, p] of pages.slice(1).entries()) {
    await p.getByRole("button", { name: /코드로 입장/ }).click();
    await p.getByLabel("플레이어 이름").fill("친구" + (i + 1));
    await p.getByLabel("초대 코드").fill(code);
    await button(p, "방 입장").click();
    await expect(p.getByRole("heading", { name: "대기실" })).toBeVisible();
  }
  for (const p of pages) await button(p, "준비하기").click();
  await button(host, "경기 시작").click();
  await Promise.all(
    pages.map((p) =>
      expect(p.getByRole("heading", { name: "카드 교환", exact: true })).toBeVisible(),
    ),
  );
}
async function lock(p: Page) {
  const first = await p.locator(".number-card").first().innerText();
  await button(p, "규칙 작성실 열기").click();
  await p.getByLabel("일반항 수식").fill(first);
  await button(p, "규칙 잠금").click();
  await button(p, "잠금 확정").click();
  return first;
}
async function active(pages: Page[], pattern: RegExp) {
  await expect
    .poll(async () =>
      Promise.all(pages.map((p) => p.getByRole("button", { name: pattern }).count())).then((ns) =>
        ns.some((n) => n > 0),
      ),
    )
    .toBe(true);
  for (const p of pages) if (await p.getByRole("button", { name: pattern }).count()) return p;
  throw new Error("차례 좌석 없음");
}
for (const count of [2, 3, 4])
  test(`${count}인 초대·예측·최종 추론·재대전`, async ({ browser }, info) => {
    const { pages, errors, close } = await players(browser, count);
    try {
      if (count === 3) await pages[0].emulateMedia({ reducedMotion: "reduce" });
      await setup(pages, count);
      if (count === 3) await expect(pages[0].locator(".flight")).toHaveCount(0);
      const host = pages[0];
      await host.locator(".number-card").first().click();
      await button(host, "선택 카드 교환").click();
      await expect(host.locator(".score").first()).toContainText("교환 1장");
      for (const p of pages) await button(p, "교환 완료").click();
      const values: string[] = [];
      for (const p of pages) values.push(await lock(p));
      const current = await active(pages, /^카드 \d+ 공개$/);
      await current.getByRole("button", { name: /^카드 \d+ 공개$/ }).click();
      const others = pages.filter((p) => p !== current),
        actual = Number(values[pages.indexOf(current)]);
      for (const [i, p] of others.entries()) {
        if (i === 0 && count === 4) {
          await p.reload();
          await expect(p.locator(".community")).toBeVisible();
          await expect(p.locator(".flight")).toHaveCount(0);
          await expect(p.getByLabel("예측할 숫자")).toBeVisible();
        }
        await p
          .getByLabel("예측할 숫자")
          .fill(String(i === 0 && count !== 4 ? (actual + 1) % 100 : actual));
        await button(p, "예측 제출").click();
      }
      await expect(
        current.locator(".score").nth(pages.indexOf(current)).locator(".terms"),
      ).toContainText(String(actual));
      if (count === 2) {
        await expect(current.locator("html")).toHaveAttribute("data-seen-penalty", "yes");
        await expect(current.locator("html")).toHaveAttribute("data-seen-normal", "yes");
      }
      if (count === 4) {
        await expect(current.locator("html")).toHaveAttribute("data-seen-transfer", "yes");
        await expect(pages[1].locator(".transfer-receipt span")).toHaveCount(3);
        await expect(pages[1].locator(".transfer-receipt")).toContainText("점 이동");
        for (const other of others) {
          await current.locator(".score").nth(pages.indexOf(other)).click();
          await expect(current.getByRole("dialog")).toContainText("예측 적중 1");
          await button(current, "닫기").click();
        }
        await host.screenshot({ path: info.outputPath("desktop-table.png"), fullPage: true });
        await pages[1].screenshot({ path: info.outputPath("mobile-match.png"), fullPage: true });
      } else {
        await current.locator(".score").nth(pages.indexOf(others[0])).click();
        await expect(current.getByRole("dialog")).toContainText("무득점 1");
        await button(current, "닫기").click();
      }
      const skipper = await active(pages, /^항 생략/);
      await skipper.getByRole("button", { name: /^항 생략/ }).click();
      await Promise.all(
        pages.map((p) =>
          expect(p.locator(".score").nth(pages.indexOf(skipper)).locator(".terms")).toContainText(
            "생략",
          ),
        ),
      );
      for (let i = 0; i < count; i++) {
        const p = await active(pages, /^수열 종료$/);
        await button(p, "수열 종료").click();
        await button(p, "종료 확정").click();
        await Promise.all(
          pages.map((other) =>
            expect(other.locator(".score").nth(pages.indexOf(p))).toContainText("수열 종료"),
          ),
        );
      }
      if (count === 2) {
        await button(host, "규칙 추론").click();
        await host.getByLabel("가설 수식").fill("formula=" + values[1]);
        await host.getByRole("checkbox").check();
        await button(host, "추론 제출").click();
        await expect(host.getByText("제출 완료", { exact: true })).toBeVisible();
      }
      for (const p of count === 2 ? pages.slice(1) : pages)
        await button(p, "최종 추론 포기").click();
      await expect(host.getByRole("heading", { name: "경기 결과" })).toBeVisible();
      if (count === 2)
        await expect(host.getByRole("heading", { name: "호스트 우승" })).toBeVisible();
      await button(host, "리플레이 보기").click();
      await expect(
        host
          .getByRole("dialog")
          .getByText(/예측 ·/)
          .first(),
      ).toBeVisible();
      await button(host, "닫기").click();
      await button(host, "재대전 로비로").click();
      for (const p of pages) await button(p, "준비하기").click();
      await button(host, "경기 시작").click();
      await expect(host.locator(".number-card")).toHaveCount(20);
      await expect(host.locator(".score").first()).toContainText("교환 0장");
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });
for (const size of [2, 4])
  test(`사람 1명과 봇 ${size - 1}명 완주`, async ({ browser }) => {
    const {
      pages: [p],
      errors,
      close,
    } = await players(browser, 1);
    try {
      await setup([p], size, true);
      await button(p, "교환 완료").click();
      await lock(p);
      await expect(async () => {
        if (await button(p, "예측 포기").isVisible()) await button(p, "예측 포기").click();
        if (await button(p, "수열 종료").isVisible()) {
          await button(p, "수열 종료").click();
          await button(p, "종료 확정").click();
        }
        if (await button(p, "최종 추론 포기").isVisible())
          await button(p, "최종 추론 포기").click();
        await expect(p.getByRole("heading", { name: "경기 결과" })).toBeVisible({ timeout: 350 });
      }).toPass({ timeout: 65000, intervals: [100] });
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });
test("홈 반응형·키보드 규칙 열람", async ({ page }, info) => {
  await page.goto("/");
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 860 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: info.outputPath("home-" + width + ".png"), fullPage: true });
  }
  const rules = page.getByRole("navigation").getByRole("button", { name: "게임 규칙" });
  await rules.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rules).toBeFocused();
});
test("점화식 편집과 즉시 규칙 추론", async ({ browser }) => {
  const { pages, close } = await players(browser, 2);
  try {
    await setup(pages, 2);
    for (const p of pages) await button(p, "교환 완료").click();
    const [host, friend] = pages;
    await button(friend, "규칙 작성실 열기").click();
    await button(friend, "점화식").click();
    await friend.getByLabel("다음 항 수식").fill("prev/0");
    await expect(friend.getByRole("status")).toContainText("번째 문자");
    await expect(button(friend, "규칙 잠금")).toBeDisabled();
    await friend.getByLabel("다음 항 수식").fill("prev");
    const value = await friend.getByLabel("초기값").inputValue();
    expect(await friend.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await button(friend, "규칙 잠금").click();
    await button(friend, "잠금 확정").click();
    await lock(host);
    await button(host, "규칙 추론").click();
    await host.getByLabel("가설 수식").fill("formula=" + value);
    await host.getByRole("checkbox").check();
    await button(host, "추론 제출").click();
    await expect(friend.getByRole("heading", { name: "호스트 우승" })).toBeVisible();
    await expect(friend.locator("html")).toHaveAttribute("data-seen-deduction", "yes");
    await expect(friend.locator("html")).toHaveAttribute("data-seen-elimination", "yes");
  } finally {
    await close();
  }
});

test("세트전 · 4세트 유지, 재접속, 누적 순위와 전체 리플레이", async ({ browser }, info) => {
  const { pages, close, errors } = await players(browser, 2);
  try {
    await setup(pages, 2, false, true);
    await pages[0].locator(".playtest summary").click();
    await button(pages[0], "시간 기록 시작").click();
    for (let set = 1; set <= 4; set++) {
      for (const p of pages) {
        await expect(p.locator(".number-card")).toHaveCount(20);
        await button(p, "교환 완료").click();
      }
      for (const p of pages) await lock(p);
      for (let i = 0; i < 2; i++) {
        const p = await active(pages, /^수열 종료$/);
        await button(p, "수열 종료").click();
        await button(p, "종료 확정").click();
        await expect(button(p, "수열 종료")).toHaveCount(0);
      }
      for (const p of pages) await button(p, "최종 추론 포기").click();
      if (set === 4) break;
      const [host, friend] = pages;
      await expect(host.getByRole("heading", { name: "카드 유지" })).toBeVisible();
      await host.locator(".number-card").first().click();
      await button(host, "1장 유지 후 보충").click();
      await expect(host.getByText(/다른 참가자의 선택/)).toBeVisible();
      if (set === 1) {
        await host.reload();
        await expect(host.getByText(/다른 참가자의 선택/)).toBeVisible();
        await friend.screenshot({ path: info.outputPath("keep.png"), fullPage: true });
      }
      await button(friend, "모두 반환 후 보충").click();
    }
    await expect(pages[0].getByText(/4세트 완료/)).toBeVisible();
    const panel = pages[0].locator(".playtest");
    if ((await panel.getAttribute("open")) === null) await panel.locator("summary").click();
    await panel.getByLabel("재경기 의향").selectOption("5");
    const saved = pages[0].waitForEvent("download");
    await button(pages[0], "평가와 시간 기록 저장").click();
    const stream = await (await saved).createReadStream();
    let raw = "";
    for await (const chunk of stream) raw += chunk;
    expect(JSON.parse(raw).ratings["재경기 의향"]).toBe(5);
    expect(JSON.parse(raw).samples.length).toBeGreaterThan(0);
    expect(raw).not.toMatch(/formula|hand|matchId|source/);
    await button(pages[0], "리플레이 보기").click();
    await expect(pages[0].getByRole("dialog").getByText(/세트 종료/)).toHaveCount(4);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

test("v0.3 실험 세트전 · 상수식 정상 공개와 8점 탈취", async ({ browser }) => {
  const { pages, errors, close } = await players(browser, 2);
  try {
    await setup(pages, 2, false, "experimental");
    for (const p of pages) {
      await expect(p.locator(".room-code")).toContainText("v0.3");
      await button(p, "교환 완료").click();
    }
    const values = [];
    for (const p of pages) values.push(await lock(p));
    const owner = await active(pages, /^카드 \d+ 공개$/);
    const other = pages[1 - pages.indexOf(owner)];
    await owner.getByRole("button", { name: /^카드 \d+ 공개$/ }).click();
    await other.getByLabel("예측할 숫자").fill(values[pages.indexOf(owner)]);
    await button(other, "예측 제출").click();
    for (const p of pages) await expect(p.locator(".transfer-receipt")).toContainText("8점 이동");
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});
