// Run against an isolated local Wrangler instance.
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { io } from "socket.io-client";
const origin = "http://127.0.0.1:8793";
const sockets = [];
async function until(test, ms = 5000) {
  const end = Date.now() + ms;
  while (!test()) {
    assert(Date.now() < end, "Worker event timed out: " + String(test));
    await pause(40);
  }
}
async function guest(name) {
  const response = await fetch(origin + "/api/session", {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const socket = io(origin, {
    extraHeaders: { cookie, origin },
    transports: ["websocket"],
    reconnection: false,
  });
  sockets.push(socket);
  const player = { socket, ticket: crypto.randomUUID(), state: {}, rooms: new Set() };
  socket.on("QUICK_STATE", (s) => (player.state = s));
  socket.on("LOBBY_STATE", (r) => {
    player.room = r;
    player.rooms.add(r.roomId);
  });
  socket.on("STATE_SELF", (s) => (player.hand = s.hand));
  socket.on("STATE_PUBLIC", (s) => (player.pub = s));
  player.command = async (type) => {
    const data = { type };
    if (type !== "SYNC") data.ticket = player.ticket;
    if (type === "ACCEPT") data.offer = player.state.offer;
    const ack = await socket.timeout(4000).emitWithAck("QUICK", data);
    assert.equal(ack.ok, true, ack.code);
  };
  await until(() => socket.connected);
  return player;
}
try {
  const [a, b, c] = await Promise.all(["West", "East", "North"].map(guest));
  await Promise.all([a.command("JOIN"), a.command("JOIN")]);
  assert.equal(a.state.status, "searching");
  const joined = a.state.joined;
  await b.command("JOIN");
  await until(() => a.state.status === "found");
  await a.command("ACCEPT");
  await until(() => b.state.status === "cancelled", 18000);
  assert.equal(b.state.reason, "timeout");
  assert.equal(a.state.joined, joined);
  await c.command("JOIN");
  await until(() => a.state.status === "found");
  await Promise.all([a.command("ACCEPT"), c.command("CANCEL")]);
  await until(() => a.state.status === "searching");
  assert.equal(a.state.joined, joined);
  b.ticket = crypto.randomUUID();
  await b.command("JOIN");
  await until(() => a.state.status === "found");
  await Promise.all([a.command("ACCEPT"), b.command("ACCEPT"), b.command("ACCEPT")]);
  await until(() => a.hand && b.hand);
  assert.equal(a.room.matchId, b.room.matchId);
  assert.equal(a.rooms.size, 1);
  assert.equal(c.rooms.size, 0);
  for (const p of [a, b]) {
    assert.equal(p.hand.length, 20);
    const ack = await p.socket
      .timeout(4000)
      .emitWithAck("COMMAND", {
        type: "FINISH_EXCHANGE",
        payload: {},
        phaseToken: p.pub.phaseToken,
        requestId: crypto.randomUUID(),
        matchId: p.room.matchId,
      });
    assert.equal(ack.ok, true, ack.code);
  }
  await until(() => a.pub.phase === "RULE_BUILD" && b.pub.phase === "RULE_BUILD");
  console.log(
    "Worker OK: timeout, FIFO, cancellation, duplicate acceptance, private hands, exchange",
  );
} finally {
  for (const socket of sockets) socket.disconnect();
}
