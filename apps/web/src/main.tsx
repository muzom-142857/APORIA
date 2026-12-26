import { createRoot } from "react-dom/client";
import { useState } from "react";
import { BookOpen, Compass, Radio } from "lucide-react";
import "@fontsource/noto-sans-kr/korean-400.css";
import "@fontsource/nanum-myeongjo/korean-400.css";
import "@fontsource/noto-sans-kr/korean-700.css";
import "./style.css";
import { useGame } from "./client.ts";
import { Rules, Dialog } from "./common.tsx";
import { Home } from "./home.tsx";
import { Lobby } from "./lobby.tsx";
import { MatchScreen } from "./match.tsx";
function App() {
  const client = useGame(),
    [rules, setRules] = useState(false);
  return (
    <>
      <a className="skip" href="#content">
        본문으로 이동
      </a>
      <header>
        <div className="shell nav">
          <div className="brand">
            <Compass strokeWidth={1.15} /> APORIA
          </div>
          <nav aria-label="주 메뉴">
            <button onClick={() => setRules(true)}>
              <BookOpen />
              게임 규칙
            </button>
          </nav>
        </div>
      </header>
      <main id="content" className="shell">
        {client.room && !client.connected && (
          <p role="status" className="notice">
            <Radio />
            서버에 다시 연결하는 중입니다.
          </p>
        )}
        {client.error && (
          <p className="notice" role="alert">
            {client.error} <button onClick={() => client.setError("")}>닫기</button>
          </p>
        )}
        {!client.room ? (
          <Home client={client} />
        ) : (
          <fieldset disabled={client.busy || !client.connected} aria-label="친선전 조작">
            {client.room.matchId ? (
              client.table ? (
                <MatchScreen key={client.room.matchId} client={client} t={client.table} />
              ) : (
                <p role="status">경기 상태를 불러오는 중입니다.</p>
              )
            ) : (
              <Lobby client={client} />
            )}
          </fieldset>
        )}
      </main>
      {rules && (
        <Dialog title="게임 규칙" close={() => setRules(false)}>
          <Rules />
        </Dialog>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
