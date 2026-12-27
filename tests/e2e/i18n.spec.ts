import { test, expect, type Page } from "@playwright/test";
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
async function english(p: Page) {
  await expect(p.locator("html")).toHaveAttribute("lang", "en");
  const issues = await p.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".language").forEach((e) => e.remove());
    const attrs = [...copy.querySelectorAll("[aria-label],[placeholder],[title]")].flatMap((e) =>
      ["aria-label", "placeholder", "title"].map((k) => e.getAttribute(k)),
    );
    const mixed = [copy.textContent, ...attrs].join(" ").match(/.{0,10}[가-힣]+.{0,10}/g);
    const overflow = [
      ...document.querySelectorAll<HTMLElement>(
        "html,dialog[open],button:not(.number-card),.page-title,.dialog-head,.nav",
      ),
    ]
      .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2)
      .map((e) => e.className + " " + e.innerText.slice(0, 40));
    return { mixed, overflow };
  });
  expect(issues).toEqual({ mixed: null, overflow: [] });
}
test("English fallback, persistence and four-seat mobile practice", async ({ browser }, info) => {
  const p = await browser.newPage({
    locale: "fr-FR",
    viewport: { width: 320, height: 780 },
    hasTouch: true,
  });
  try {
    await p.goto("/");
    await expect(button(p, "Practice vs Bots")).toBeVisible();
    await english(p);
    await p.screenshot({ path: info.outputPath("home.png") });
    await button(p, "Change language").tap();
    await p.reload();
    await expect(button(p, "봇과 연습")).toBeVisible();
    await button(p, "언어 변경").tap();
    await button(p, "How to Play").tap();
    await expect(p.getByText("Predict and Steal Points")).toBeVisible();
    await english(p);
    await button(p, "Close").tap();
    await button(p, "Practice vs Bots").tap();
    await p.getByLabel("Player name").fill("Raven");
    await p.getByRole("combobox", { name: "Players", exact: true }).selectOption("4");
    await p.getByLabel("Bot difficulty").selectOption("Easy");
    await english(p);
    await button(p, "Open Lobby").tap();
    await expect(p.getByText("Bot 2", { exact: true })).toBeVisible();
    await english(p);
    await button(p, "Ready Up").tap();
    await button(p, "Start Match").tap();
    await expect(p.locator(".number-card")).toHaveCount(20);
    await english(p);
    await expect(p.locator(".flight")).toHaveCount(0);
    await p.screenshot({ path: info.outputPath("mobile.png"), fullPage: true });
  } finally {
    await p.close();
  }
});
test("English and Korean clients share a full experimental set match", async ({
  browser,
}, info) => {
  const a = await browser.newPage({ locale: "en-US", viewport: { width: 1280, height: 850 } });
  const b = await browser.newPage({ locale: "ko-KR", viewport: { width: 390, height: 800 } });
  try {
    await Promise.all([a.goto("/"), b.goto("/")]);
    await button(a, "Create Room").click();
    await a.getByLabel("Player name").fill("Raven");
    await a.getByLabel("Game mode").selectOption("0.3.0");
    await a.getByRole("combobox", { name: "Players", exact: true }).selectOption("2");
    await button(a, "Open Lobby").click();
    const code = await a.getByTestId("room-code").innerText();
    await button(b, "코드로 입장").click();
    await b.getByLabel("플레이어 이름").fill("Ash");
    await b.getByLabel("초대 코드").fill(code);
    await button(b, "방 입장").click();
    await button(b, "준비하기").click();
    await button(a, "Ready Up").click();
    await button(a, "Start Match").click();
    for (let set = 1; set <= 4; set++) {
      await expect(a.locator(".number-card")).toHaveCount(20);
      if (set === 1) {
        const card = a.locator(".number-card").first();
        await card.click();
        await button(a, "Change language").click();
        await expect(card).toHaveAttribute("aria-pressed", "true");
        await button(a, "언어 변경").click();
        await expect(card).toHaveAttribute("aria-pressed", "true");
        await card.click();
        await english(a);
        await a.screenshot({ path: info.outputPath("table.png"), fullPage: true });
      }
      await button(a, "Done Exchanging").click();
      await button(b, "교환 완료").click();
      const value = await a.locator(".number-card").first().innerText();
      const other = await b.locator(".number-card").first().innerText();
      await button(a, "Build Secret Rule").click();
      if (set === 1) {
        await a.getByLabel("Formula for term n").fill("n/0");
        await expect(a.getByText(/Cannot divide by zero/)).toBeVisible();
        await a.getByRole("dialog").getByRole("button", { name: "Change language" }).click();
        await expect(a.getByLabel("일반항 수식")).toHaveValue("n/0");
        await expect(a.getByText(/0으로 나눌 수 없습니다/)).toBeVisible();
        await a.getByRole("dialog").getByRole("button", { name: "언어 변경" }).click();
        await a.setViewportSize({ width: 320, height: 780 });
        await a.getByText("Syntax and Complexity").click();
        await english(a);
      }
      await a.getByLabel("Formula for term n").fill(value);
      if (set === 1) await a.screenshot({ path: info.outputPath("editor.png") });
      await button(a, "Lock In Rule").click();
      await button(a, "Confirm Rule").click();
      await button(b, "규칙 작성실 열기").click();
      await b.getByLabel("일반항 수식").fill(other);
      await button(b, "규칙 잠금").click();
      await button(b, "잠금 확정").click();
      if (set === 1) {
        await expect
          .poll(
            async () =>
              (await button(a, "Reveal " + value).count()) +
              (await button(b, "카드 " + other + " 공개").count()),
          )
          .toBe(1);
        if (await button(a, "Reveal " + value).count()) {
          await button(a, "Reveal " + value).click();
          await b.getByLabel("예측할 숫자").fill(value);
          await button(b, "예측 제출").click();
        } else {
          await button(b, "카드 " + other + " 공개").click();
          await a.getByLabel("Your prediction").fill(other);
          await button(a, "Predict").click();
        }
        await expect(a.locator(".transfer-receipt")).toContainText("8 pts stolen");
        await english(a);
      }
      for (let j = 0; j < 2; j++) {
        await expect
          .poll(
            async () =>
              (await button(a, "End Sequence").count()) + (await button(b, "수열 종료").count()),
          )
          .toBe(1);
        if (await button(a, "End Sequence").count()) {
          await button(a, "End Sequence").click();
          await button(a, "Confirm End").click();
          await expect(button(a, "End Sequence")).toHaveCount(0);
        } else {
          await button(b, "수열 종료").click();
          await button(b, "종료 확정").click();
          await expect(button(b, "수열 종료")).toHaveCount(0);
        }
      }
      await button(a, "Deduce Rule").click();
      await a.getByLabel("Your guess").fill("formula=" + other);
      await a.getByRole("checkbox").check();
      await english(a);
      await button(a, "Submit Deduction").click();
      await button(b, "최종 추론 포기").click();
      if (set < 4) {
        await button(a, "Draw a New Hand").click();
        if (set === 1) {
          await a.reload();
          await expect(a.getByText("Waiting for other players to choose.")).toBeVisible();
          await english(a);
        }
        await button(b, "모두 반환 후 보충").click();
      }
    }
    await expect(a.getByRole("heading", { name: "Match Results" })).toBeVisible();
    await expect(b.getByRole("heading", { name: "경기 결과" })).toBeVisible();
    await a.locator(".playtest summary").click();
    await english(a);
    await button(a, "View Replay").click();
    await expect(a.getByRole("dialog").getByText(/Set [1-4] ended/)).toHaveCount(4);
    await english(a);
  } finally {
    await a.close();
    await b.close();
  }
});
test("Room errors use the code and update with the open dialog", async ({ page }) => {
  await page.goto("/");
  await button(page, "언어 변경").click();
  await button(page, "Join with Code").click();
  await page.getByLabel("Player name").fill("Eli");
  await page.getByLabel("Invite code").fill("ABCDEFGH");
  await page.route("**/api/rooms/ABCDEFGH", (route) =>
    route.fulfill({ status: 404, json: { code: "NOT_FOUND", safeMessage: "서버 메시지" } }),
  );
  await button(page, "Join Room").click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("alert")).toContainText("Room not found");
  await english(page);
  await modal.getByRole("button", { name: "Change language" }).click();
  await expect(modal.getByRole("alert")).toContainText("방을 찾을 수 없습니다.");
});
