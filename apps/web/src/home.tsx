import { msg, errorText } from "./i18n.ts";
import { HomeTable } from "./table.tsx";
import { useState } from "react";
import { Users, Plus, ArrowUpRight, ArrowRight, Hash, Bot } from "lucide-react";
import type { Settings } from "@aporia/protocol";
import type { Client } from "./client.ts";
import { Dialog } from "./common.tsx";
const modes = () =>
  [
    { key: "quick", label: msg("quickMatch"), icon: Users },
    { key: "create", label: msg("create"), icon: Plus },
    { key: "join", label: msg("join"), icon: Hash },
    { key: "bot", label: msg("practice"), icon: Bot },
  ] as const;
export const levels = () => ({ Easy: msg("easy"), Normal: msg("normal"), Hard: msg("hard") });
const timerLabels = () => ({
  EXCHANGE: msg("exchange"),
  RULE_BUILD: msg("build"),
  TURN_DECIDE: msg("decide"),
  PREDICT_WINDOW: msg("predictPhase"),
  FINAL_DEDUCTION: msg("final"),
});
type Mode = ReturnType<typeof modes>[number]["key"];
export function Home({ client }: { client: Client }) {
  const [version, setVersion] = useState<NonNullable<Settings["version"]>>("0.2.0");
  const [mode, setMode] = useState<Mode | null>(null),
    [name, setName] = useState(localStorage.getItem("aporia.name") ?? "");
  const [code, setCode] = useState(""),
    [size, setSize] = useState(2),
    [bots, setBots] = useState(0),
    [level, setLevel] = useState<keyof ReturnType<typeof levels>>("Normal");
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
          <p className="room-code">{msg("tag")}</p>
          <h1>{msg("title")}</h1>
          <p>
            {msg("hook")} <br />
            {msg("hookNext")}
          </p>
          <div className="salon-options">
            {modes().map(({ key, label, icon: Icon }) => (
              <button
                className={key === "quick" ? "primary" : ""}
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
        <Dialog title={modes().find((m) => m.key === mode)!.label} close={() => setMode(null)}>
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
                mode === "quick" ? null : mode === "join" ? code.trim().toUpperCase() : settings,
              );
            }}
          >
            <label>
              {msg("playerName")}{" "}
              <input
                required
                maxLength={24}
                value={name}
                placeholder={msg("nameHint")}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {mode === "quick" ? (
              <p>{msg("quickInfo")}</p>
            ) : mode === "join" ? (
              <label>
                {msg("invite")}{" "}
                <input
                  required
                  minLength={8}
                  maxLength={8}
                  value={code}
                  pattern="[A-Z2-9]{8}"
                  placeholder={msg("codeHint")}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </label>
            ) : (
              <>
                <label>
                  {msg("format")}{" "}
                  <select
                    value={version}
                    onChange={(e) => setVersion(e.target.value as typeof version)}
                  >
                    <option value="0.2.0">{msg("sets")}</option>
                    <option value="0.3.0">{msg("experimental")}</option>
                    <option value="0.1.0">{msg("classic")}</option>
                  </select>
                </label>
                {version === "0.3.0" && <p className="aggregate">{msg("experimentalHint")}</p>}
                <div className="form-row">
                  <label>
                    {msg("playerCount")}{" "}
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
                          {msg("players", n)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {mode === "create" && (
                    <label>
                      {msg("bots")}{" "}
                      <select value={bots} onChange={(e) => setBots(+e.target.value)}>
                        {Array.from({ length: size }, (_, i) => (
                          <option key={i} value={i}>
                            {msg("botCount", i)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {(mode === "bot" || bots > 0) && (
                    <label>
                      {msg("difficulty")}{" "}
                      <select
                        value={level}
                        onChange={(e) =>
                          setLevel(e.target.value as keyof ReturnType<typeof levels>)
                        }
                      >
                        {Object.entries(levels()).map(([k, v]) => (
                          <option value={k} key={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <details>
                  <summary>{msg("timers")}</summary>
                  <div className="form-row wrap">
                    {Object.entries(timers).map(([k, v]) => (
                      <label key={k}>
                        {timerLabels()[k as keyof typeof timers]} {msg("secondsUnit")}{" "}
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
            {client.error && <p role="alert">{errorText(client.error)}</p>}
            <button className="primary wide" disabled={client.busy || !name.trim()}>
              {mode === "quick"
                ? msg("searchMatch")
                : mode === "join"
                  ? msg("enter")
                  : msg("openLobby")}
              <ArrowRight size={16} />
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
