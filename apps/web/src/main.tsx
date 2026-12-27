import { msg, errorText, useLocale } from "./i18n.ts";
import { Quick } from "./quick.tsx";
import { createRoot } from "react-dom/client";
import { useState, useLayoutEffect } from "react";
import { BookOpen, Compass, Radio } from "lucide-react";
import "@fontsource/noto-sans-kr/korean-400.css";
import "@fontsource/nanum-myeongjo/korean-400.css";
import "@fontsource/noto-sans-kr/korean-700.css";
import "./style.css";
import { useGame } from "./client.ts";
import { Rules, Dialog, LanguageButton } from "./common.tsx";
import { Home } from "./home.tsx";
import { Lobby } from "./lobby.tsx";
import { MatchScreen } from "./match.tsx";
function App() {
  const locale = useLocale();
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.title = msg("pageTitle");
  }, [locale]);
  const client = useGame(),
    [rules, setRules] = useState(false);
  return (
    <>
      <a className="skip" href="#content">
        {msg("skipLink")}
      </a>
      <header>
        <div className="shell nav">
          <div className="brand">
            <Compass strokeWidth={1.15} /> APORIA
          </div>
          <nav aria-label={msg("nav")}>
            <LanguageButton />
            <button onClick={() => setRules(true)}>
              <BookOpen />
              {msg("rules")}
            </button>
          </nav>
        </div>
      </header>
      <main id="content" className="shell">
        {client.room && !client.connected && (
          <p role="status" className="notice">
            <Radio />
            {msg("reconnecting")}
          </p>
        )}
        {client.error && (
          <p className="notice" role="alert">
            {errorText(client.error)}{" "}
            <button onClick={() => client.setError("")}>{msg("close")}</button>
          </p>
        )}
        {!client.room ? (
          client.quick ? (
            <Quick client={client} state={client.quick} />
          ) : (
            <Home client={client} />
          )
        ) : (
          <fieldset disabled={client.busy || !client.connected} aria-label={msg("controls")}>
            {client.room.matchId ? (
              client.table ? (
                <MatchScreen key={client.room.matchId} client={client} t={client.table} />
              ) : (
                <p role="status">{msg("loading")}</p>
              )
            ) : (
              <Lobby client={client} />
            )}
          </fieldset>
        )}
      </main>
      {rules && (
        <Dialog title={msg("rules")} close={() => setRules(false)}>
          <Rules />
        </Dialog>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
