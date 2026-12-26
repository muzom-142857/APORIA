import { expect, it } from "vitest";
import { runIsolated } from "../src/worker.ts";

it("분리된 작업에서 미리보기와 위치 포함 오류 반환", async () => {
  await expect(runIsolated({mode:"REGISTER",source:"formula=n",hand:[1,2]},2000))
    .resolves.toMatchObject({cost:0,rate:5,playablePrefix:2});
  await expect(runIsolated({mode:"GUESS",source:"formula=1/0"},2000))
    .rejects.toMatchObject({code:"DIV_ZERO",position:9});
});
it("작업 기한 만료 시 종료", async () => {
  await expect(runIsolated({mode:"GUESS",source:"formula=n"},1)).rejects.toThrow("TIME_LIMIT");
});
