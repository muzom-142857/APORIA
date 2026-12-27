import { test, expect, type Page } from "@playwright/test";
const click = (p: Page, name: string) => p.getByRole("button", { name, exact: true }).click();
test("Quick Match • bilingual guests resume, accept and complete four sets", async ({
  browser,
}) => {
  const a = await browser.newPage({ locale: "en-US" }),
    b = await browser.newPage({ locale: "ko-KR", viewport: { width: 375, height: 740 } });
  try {
    await Promise.all([a.goto("/"), b.goto("/")]);
    await click(a, "Quick Match");
    await a.getByLabel("Player name").fill("Robin");
    await click(a, "Find Match");
    await expect(a.getByText("Searching for a player")).toBeVisible();
    await a.reload();
    await expect(a.getByText("Searching for a player")).toBeVisible();
    await click(b, "빠른 대전");
    await b.getByLabel("플레이어 이름").fill("Ash");
    await click(b, "상대 찾기");
    await click(a, "Accept Match");
    await expect(a.getByText("Waiting for your opponent to accept")).toBeVisible();
    expect(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await click(b, "대전 수락");
    for (const p of [a, b]) await expect(p.locator(".number-card")).toHaveCount(20);
    await b.reload();
    await click(b, "교환 완료");
    await click(a, "Done Exchanging");
    await expect(a.getByRole("button", { name: "Build Secret Rule", exact: true })).toBeVisible();
    await click(a, "Change language");
    const players = [a, b];
    for (let set = 1; set <= 4; set++) {
      for (const p of players) {
        if (set > 1) await click(p, "교환 완료");
      }
      for (const p of players) {
        const card = await p.locator(".number-card").first().innerText();
        await click(p, "규칙 작성실 열기");
        await p.getByLabel("일반항 수식").fill(card);
        await click(p, "규칙 잠금");
        await click(p, "잠금 확정");
      }
      for (let turn = 0; turn < 2; turn++) {
        const end = players.map((p) => p.getByRole("button", { name: "수열 종료", exact: true }));
        const i = await Promise.race(
          end.map(async (el, i) => {
            await el.waitFor();
            return i;
          }),
        );
        await end[i].click();
        await click(players[i], "종료 확정");
        await expect(end[i]).toHaveCount(0);
      }
      for (const p of players) await click(p, "최종 추론 포기");
      if (set < 4) for (const p of players) await click(p, "모두 반환 후 보충");
    }
    for (const p of players) {
      await click(p, "홈으로");
      await expect(p.getByRole("button", { name: "빠른 대전" })).toBeVisible();
    }
  } finally {
    await a.close();
    await b.close();
  }
});
test("Public search never substitutes a bot without consent", async ({ page }) => {
  await page.goto("/");
  await click(page, "빠른 대전");
  await page.getByLabel("플레이어 이름").fill("Sol");
  await click(page, "상대 찾기");
  await click(page, "매칭 취소");
  await click(page, "홈으로");
  await click(page, "빠른 대전");
  await click(page, "상대 찾기");
  await expect(page.getByText("봇과 대전하기")).toHaveCount(0);
  await expect(page.getByText("계속 기다리기")).toBeVisible({ timeout: 18000 });
  await click(page, "계속 기다리기");
  await expect(page.locator(".number-card")).toHaveCount(0);
  await click(page, "봇과 대전하기");
  await expect(page.locator(".number-card")).toHaveCount(20);
  await expect(page.locator(".room-code").first()).toContainText("봇과 연습");
});
