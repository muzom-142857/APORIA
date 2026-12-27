import { it, expect } from "vitest";
import { initialLocale, msg, setLocale, errorText } from "../src/i18n.ts";
import { messages, errors } from "../src/messages.ts";
it("저장한 언어 우선, ko 이외에는 영어", () => {
  expect(initialLocale(null, "ko-KR")).toBe("ko");
  expect(initialLocale(null, "ko")).toBe("ko");
  expect(initialLocale("fr", "ja-JP")).toBe("en");
  expect(initialLocale("en", "ko-KR")).toBe("en");
  expect(initialLocale("ko", "en-US")).toBe("ko");
});
it("번역 쌍과 매개변수 일치, 영어 문구의 한글 잔여 검사", () => {
  for (const [key, [ko, en]] of Object.entries({ ...messages, ...errors })) {
    expect(ko.trim(), key).not.toBe("");
    expect(en.trim(), key).not.toBe("");
    if (key !== "koreanName") expect(en, key).not.toMatch(/[가-힣]/);
    expect(ko.match(/\{\d+\}/g)?.sort(), key).toEqual(en.match(/\{\d+\}/g)?.sort());
  }
});
it("사용자 이름과 서버 오류 코드 재번역", () => {
  setLocale("en");
  expect(msg("winner", "가람{1}")).toBe("가람{1} wins!");
  expect(errorText("ROOM_FULL")).toBe("This room is full.");
  expect(errorText("unknown")).not.toContain("unknown");
  setLocale("ko");
  expect(errorText("ROOM_FULL")).toContain("좌석");
});
