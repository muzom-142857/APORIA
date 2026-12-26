import { test, expect } from "@playwright/test";

test.use({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true });
test("모바일 터치로 카드 교환·수식 수정·봇전 완주", async ({ page }, info) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByRole("button", { name: /봇과 연습/ }).tap();
  await page.getByLabel("경기 방식").selectOption("0.1.0");
  await page.getByLabel("플레이어 이름").fill("모바일");
  await page.getByRole("combobox", { name: "인원", exact: true }).selectOption("2");
  await button("로비 열기").tap();
  await button("준비하기").tap();
  await button("경기 시작").tap();
  const cards = page.locator(".number-card");
  await expect(cards).toHaveCount(20);
  const stride = await cards.evaluateAll(
    (nodes) => (nodes[1] as HTMLElement).offsetLeft - (nodes[0] as HTMLElement).offsetLeft,
  );
  expect(stride).toBeGreaterThanOrEqual(44);
  // Tap the exposed strip of two neighbouring physical cards, then undo one.
  for (const i of [0, 1, 0]) await cards.nth(i).tap({ position: { x: 12, y: 27 } });
  await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".number-card.picked")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("mobile-hand.png"), animations: "disabled" });
  await button("선택 카드 교환").tap();
  await expect(page.locator(".pos-south")).toContainText("교환 1장");
  await button("교환 완료").tap();
  const hand = (await cards.allTextContents()).map(Number);
  // Choose an arithmetic progression using only cards visible to this player.
  let first = hand[0],
    step = 1,
    length = 0;
  for (const a of hand)
    for (const b of hand) {
      if (b <= a) continue;
      let n = 1;
      while (hand.includes(a + n * (b - a))) n++;
      if (n > length) {
        first = a;
        step = b - a;
        length = n;
      }
    }
  await button("규칙 작성실 열기").tap();
  const field = page.getByLabel("일반항 수식");
  await field.fill("1/0");
  await expect(page.getByRole("status")).toContainText("0으로");
  const source = first + "+" + step + "*(n-1)";
  await field.fill(source);
  const preview = page.locator("dialog[open] .vector li");
  await expect(preview).toHaveCount(23);
  await expect(button("규칙 잠금")).toBeInViewport();
  await button("닫기").tap();
  await button("규칙 작성실 열기").tap();
  await expect(field).toHaveValue(source);
  await page.screenshot({ animations: "disabled", path: info.outputPath("mobile-editor.png") });
  await button("규칙 잠금").tap();
  await button("잠금 확정").tap();
  const result = page.getByRole("heading", { name: "경기 결과" });
  const predictions = new Map<number, number>();
  const receipt = page.locator(".transfer-receipt");
  for (let turn = 0; turn < 100 && !(await result.isVisible()); turn++) {
    const play = page.getByRole("button", { name: /^카드 \d+ 공개$/ });
    const skip = page.getByRole("button", { name: /^항 생략/ });
    const actionable = page
      .getByRole("button", {
        name: /^(예측 제출|카드 \d+ 공개|항 생략.*|수열 종료|최종 추론 포기)$/,
      })
      .first();
    await expect(result.or(actionable).first()).toBeVisible({ timeout: 15000 });
    if (await result.isVisible()) break;
    const revision = await page.locator(".game-room").getAttribute("data-revision");
    if (await button("예측 제출").isVisible()) {
      // Read the opponent's public entries to project the next term.
      await page.locator(".pos-north").tap();
      for (const entry of await page.locator("dialog[open] .vector li").all()) {
        const index = parseInt(await entry.locator("small").first().innerText());
        const value = Number(await entry.locator("b").innerText());
        if (Number.isInteger(value)) predictions.set(index, value);
      }
      await button("닫기").tap();
      const entries = [...predictions];
      if (entries.length >= 1) {
        const [i, last] = entries[entries.length - 1];
        const previous = entries.at(-2);
        const diff = previous ? (last - previous[1]) / (i - previous[0]) : 1;
        const target = Number(
          (await page.locator("#decide > p").first().innerText()).match(/(\d+)번째/)?.[1],
        );
        await page
          .getByLabel("예측할 숫자")
          .fill(String(Math.min(99, Math.max(0, Math.round(last + diff * (target - i))))));
        await button("예측 제출").tap();
      } else await button("예측 포기").tap();
    } else if (await play.isVisible()) await play.tap();
    else if (await skip.isVisible()) await skip.tap();
    else if (await button("수열 종료").isVisible()) {
      await button("수열 종료").tap();
      await button("종료 확정").tap();
    } else if (await button("최종 추론 포기").isVisible()) await button("최종 추론 포기").tap();
    else continue;
    await expect(page.locator(".game-room")).not.toHaveAttribute("data-revision", revision!);
  }
  await expect(result).toBeVisible();
  await page.screenshot({ path: info.outputPath("mobile-result.png"), fullPage: true });
  await button("리플레이 보기").tap();
  await expect(page.locator("dialog[open] .log")).toContainText("점수");
  const records = await page.locator("dialog[open] .log li span").allTextContents();
  console.log(
    "모바일 경기 결과",
    records.filter((s) => s.includes("적중") || s.includes("점수")).join(" / "),
  );
  await button("닫기").tap();
  if (records.some((text) => text.includes("예측 · 적중"))) {
    await expect(receipt).toContainText("점 이동");
    await receipt.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("mobile-transfer.png") });
    console.log("최근 점수 이동", await receipt.innerText());
  }
});
