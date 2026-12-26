import { HomeTable } from "./table.tsx";
import { useState } from "react";
import { Plus, ArrowUpRight, ArrowRight, Hash, Bot } from "lucide-react";
import type { Settings } from "@aporia/protocol";
import type { Client } from "./client.ts";
import { Dialog } from "./common.tsx";
const modes = [
  { key: "create", label: "방 만들기", desc: "방을 열고 친구를 초대하세요.", icon: Plus },
  { key: "join", label: "코드로 입장", desc: "초대 코드로 친구의 방에 합류하세요.", icon: Hash },
  { key: "bot", label: "봇과 연습", desc: "난이도를 선택하고 혼자 플레이하세요.", icon: Bot },
] as const;
export const levels = { Easy: "쉬움", Normal: "보통", Hard: "어려움" };
const timerLabels = {
  EXCHANGE: "카드 교환",
  RULE_BUILD: "규칙 작성",
  TURN_DECIDE: "차례 결정",
  PREDICT_WINDOW: "숫자 예측",
  FINAL_DEDUCTION: "최종 추론",
};
type Mode = (typeof modes)[number]["key"];
export function Home({ client }: { client: Client }) {
  const [version, setVersion] = useState<NonNullable<Settings["version"]>>("0.2.0");
  const [mode, setMode] = useState<Mode | null>(null),
    [name, setName] = useState(localStorage.getItem("aporia.name") ?? "");
  const [code, setCode] = useState(""),
    [size, setSize] = useState(2),
    [bots, setBots] = useState(0),
    [level, setLevel] = useState<keyof typeof levels>("Normal");
  const [timers, setTimers] = useState({
    EXCHANGE: 120,
    RULE_BUILD: 240,
    TURN_DECIDE: 30,
    PREDICT_WINDOW: 15,
    FINAL_DEDUCTION: 60,
  });
  function open(k: Mode) {
    client.setError("");
    setMode(k);
  }
  return (
    <>
      <section className="salon">
        <div className="welcome">
          <p className="room-code">2–4인 수열 전략 카드게임</p>
          <h1>아포리아</h1>
          <p>
            나의 규칙을 숨기고,
            <br />
            상대의 다음 수를 읽어내세요.
          </p>
          <div className="salon-options">
            {modes.map(({ key, label, icon: Icon }) => (
              <button
                className={key === "create" ? "primary" : ""}
                key={key}
                onClick={() => open(key)}
              >
                <Icon size={17} />
                {label}
                <ArrowUpRight size={13} />
              </button>
            ))}
          </div>
        </div>
        <HomeTable />
      </section>
      {mode && (
        <Dialog title={modes.find((m) => m.key === mode)!.label} close={() => setMode(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const settings: Settings = {
                version,
                maxPlayers: size,
                botConfig: Array(mode === "bot" ? size - 1 : bots).fill(level),
                timers: Object.fromEntries(Object.entries(timers).map(([k, v]) => [k, v * 1000])),
              };
              void client.enter(
                name.trim(),
                mode === "join" ? code.trim().toUpperCase() : settings,
              );
            }}
          >
            <label>
              플레이어 이름
              <input
                required
                maxLength={24}
                value={name}
                placeholder="사용할 이름"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {mode === "join" ? (
              <label>
                초대 코드
                <input
                  required
                  minLength={8}
                  maxLength={8}
                  value={code}
                  pattern="[A-Z2-9]{8}"
                  placeholder="8자리 코드"
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </label>
            ) : (
              <>
                <label>
                  경기 방식
                  <select
                    value={version}
                    onChange={(e) => setVersion(e.target.value as typeof version)}
                  >
                    <option value="0.2.0">세트전 · v0.2</option>
                    <option value="0.3.0">실험 세트전 · v0.3</option>
                    <option value="0.1.0">단판 · v0.1</option>
                  </select>
                </label>
                {version === "0.3.0" && (
                  <p className="aggregate">
                    복잡도 10 이하 · 정상 공개마다 4점 · 예측 적중 시 총 8점 탈취
                  </p>
                )}
                <div className="form-row">
                  <label>
                    인원
                    <select
                      value={size}
                      onChange={(e) => {
                        const n = +e.target.value;
                        setSize(n);
                        setBots(Math.min(bots, n - 1));
                      }}
                    >
                      {[2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          {n}인
                        </option>
                      ))}
                    </select>
                  </label>
                  {mode === "create" && (
                    <label>
                      봇 좌석
                      <select value={bots} onChange={(e) => setBots(+e.target.value)}>
                        {Array.from({ length: size }, (_, i) => (
                          <option key={i} value={i}>
                            {i}명
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {(mode === "bot" || bots > 0) && (
                    <label>
                      봇 난이도
                      <select
                        value={level}
                        onChange={(e) => setLevel(e.target.value as keyof typeof levels)}
                      >
                        {Object.entries(levels).map(([k, v]) => (
                          <option value={k} key={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <details>
                  <summary>단계별 제한 시간</summary>
                  <div className="form-row wrap">
                    {Object.entries(timers).map(([k, v]) => (
                      <label key={k}>
                        {timerLabels[k as keyof typeof timers]} (초)
                        <input
                          type="number"
                          min="1"
                          max="600"
                          required
                          value={v}
                          onChange={(e) => setTimers({ ...timers, [k]: +e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                </details>
              </>
            )}
            {client.error && <p role="alert">{client.error}</p>}
            <button className="primary wide" disabled={client.busy || !name.trim()}>
              {mode === "join" ? "방 입장" : "로비 열기"}
              <ArrowRight size={16} />
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
