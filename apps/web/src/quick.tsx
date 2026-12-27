import { useState, useEffect } from "react";
import { msg } from "./i18n.ts";
import type { Client } from "./client.ts";
export function Quick({
  client,
  state: s,
}: {
  client: Client;
  state: NonNullable<Client["quick"]>;
}) {
  const [now, tick] = useState(Date.now),
    [waiting, keep] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  if (s.status === "cancelled")
    return (
      <section className="quick-table">
        <h2>
          {msg(
            s.reason === "timeout"
              ? "timeoutQuick"
              : s.reason === "expired"
                ? "expiredQuick"
                : "cancelledQuick",
          )}
        </h2>
        <button onClick={client.home}>{msg("goHome")}</button>
      </section>
    );
  if (s.status === "connecting")
    return (
      <section className="quick-table">
        <h2>{msg("connectQuick")}</h2>
        <button onClick={() => location.reload()}>{msg("reconnectQuick")}</button>
      </section>
    );
  const time = now - client.offset,
    elapsed = Math.max(0, Math.floor((time - s.joined) / 1000)),
    left = Math.max(0, Math.ceil(((s.deadline ?? time) - time) / 1000)),
    ticket = s.ticket,
    offer = s.offer;
  return (
    <section className="quick-table">
      <span className="room-code">{msg("quickMatch")} · 1 vs 1</span>
      <h2 role="status">
        {msg(
          !client.connected
            ? "lostQuick"
            : s.status === "found"
              ? "foundQuick"
              : s.status === "accepting"
                ? "acceptedQuick"
                : "searchingQuick",
        )}
      </h2>
      <p>
        {msg("elapsedQuick")} · {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
      </p>
      {offer && (
        <>
          <strong>
            {msg("leftQuick")} · {left}s
          </strong>
          <progress value={left} max={15} />
        </>
      )}
      <fieldset disabled={!client.connected || client.busy}>
        {offer && s.status === "found" && (
          <button
            className="primary"
            disabled={!left}
            onClick={() => client.queue({ type: "ACCEPT", ticket, offer })}
          >
            {msg("acceptQuick")}
          </button>
        )}
        {!offer && elapsed >= 15 && (
          <>
            {!waiting && (
              <button className="primary" onClick={() => keep(true)}>
                {msg("waitQuick")}
              </button>
            )}
            <button onClick={() => client.queue({ type: "AI", ticket })}>{msg("aiQuick")}</button>
          </>
        )}
        <button onClick={() => client.queue({ type: "CANCEL", ticket })}>
          {msg("cancelQuick")}
        </button>
      </fieldset>
    </section>
  );
}
