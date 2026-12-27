import { randomUUID } from "node:crypto";
import type { QuickState, QuickCommand } from "@aporia/protocol";
import { need, type Guest } from "./types.ts";

export const teamSize = 2;
const windowMs = 15000,
  offlineGrace = 8000,
  lease = 30 * 60000;
type Ticket = {
  guest: Guest;
  ticket: string;
  joined: number;
  offlineUntil?: number;
  offer?: string;
  deadline?: number;
  accepted?: boolean;
  found?: boolean;
};
export function emptyQueue() {
  return {
    entries: [] as Ticket[],
    recent: [] as { id: string; ticket: string; until: number }[],
    stats: {
      requests: 0,
      found: 0,
      offers: 0,
      accepted: 0,
      cancelled: 0,
      started: 0,
      ai: 0,
      waitSum: 0,
      waits: [] as number[],
    },
  };
}
export type Queue = ReturnType<typeof emptyQueue>;
export function metrics(q: Queue, completed: number) {
  const s = q.stats,
    w = s.waits.slice().sort((a, b) => a - b),
    mid = Math.floor(w.length / 2);
  const rate = (a: number, b: number) => (b ? a / b : null);
  return {
    requests: s.requests,
    foundRate: rate(s.found, s.requests),
    meanWaitMs: rate(s.waitSum, s.started * teamSize),
    medianWaitMs: w.length ? (w[mid] + w[Math.floor((w.length - 1) / 2)]) / 2 : null,
    cancelRate: rate(s.cancelled, s.requests),
    acceptRate: rate(s.accepted, s.offers * teamSize),
    startRate: rate(s.started, s.offers),
    completionRate: rate(completed, s.started),
    aiRate: rate(s.ai, s.requests),
    started: s.started,
    completed,
  };
}
export function nextDeadline(q: Queue) {
  let due = Infinity;
  for (const t of q.entries)
    due = Math.min(
      due,
      t.joined + lease,
      t.guest.expires,
      t.deadline ?? Infinity,
      t.offlineUntil ?? Infinity,
    );
  return Math.min(due, q.recent[0]?.until ?? Infinity);
}
export function view(t: Ticket, now: number): QuickState {
  return {
    status: t.offer ? (t.accepted ? "accepting" : "found") : "searching",
    ticket: t.ticket,
    joined: t.joined,
    now,
    offer: t.offer,
    deadline: t.deadline,
  };
}
function release(t: Ticket) {
  delete t.offer;
  delete t.deadline;
  delete t.accepted;
}
export function advanceQueue(
  q: Queue,
  online: Set<string>,
  now: number,
  guest?: Guest,
  input?: QuickCommand,
) {
  const notices = new Map<string, QuickState>();
  const { stats } = q;
  let start: Ticket[] = [];
  const removed = new Set<Ticket>();
  function remove(t: Ticket, reason?: "expired" | "timeout" | "cancel") {
    if (removed.has(t)) return;
    removed.add(t);
    q.recent.push({ id: t.guest.id, ticket: t.ticket, until: now + 60000 });
    if (reason) notices.set(t.guest.id, { status: "cancelled", reason });
  }
  q.recent = q.recent.filter((t) => t.until > now);
  for (const t of q.entries) {
    if (t.guest.expires <= now || now >= t.joined + lease || (t.offlineUntil ?? Infinity) <= now) {
      remove(t, "expired");
      continue;
    }
    if (online.has(t.guest.id)) delete t.offlineUntil;
    else t.offlineUntil ??= now + offlineGrace;
    if (t.deadline && t.deadline <= now) {
      if (!t.accepted) remove(t, "timeout");
      else release(t);
    }
  }
  let current = q.entries.find((t) => t.guest.id === guest?.id && !removed.has(t));
  if (guest && input) {
    need(guest.expires > now && online.has(guest.id), "UNAUTHENTICATED");
    if (
      input.type === "JOIN" &&
      !current &&
      !q.recent.some((t) => t.id === guest.id && t.ticket === input.ticket)
    ) {
      need(q.entries.length < 512 && q.recent.length < 2048, "RATE_LIMIT");
      current = {
        guest: { id: guest.id, name: guest.name, expires: guest.expires },
        ticket: input.ticket,
        joined: now,
      };
      notices.delete(guest.id);
      q.entries.push(current);
      stats.requests++;
    } else if (current && "ticket" in input && current.ticket === input.ticket) {
      if (input.type === "CANCEL") {
        stats.cancelled++;
        remove(current, "cancel");
      }
      if (input.type === "ACCEPT" && input.offer === current.offer && !current.accepted) {
        current.accepted = true;
        stats.accepted++;
      }
      if (input.type === "AI" && !current.offer && now - current.joined >= windowMs) {
        start = [current];
        stats.ai++;
        remove(current);
      }
    }
    if (!current && !notices.has(guest.id))
      notices.set(guest.id, { status: "cancelled", reason: "expired" });
  }
  // Releasing a reservation never moves its surviving member to the end.
  const groups = new Map<string, Ticket[]>();
  for (const t of q.entries)
    if (!removed.has(t) && t.offer) {
      const group = groups.get(t.offer) ?? [];
      group.push(t);
      groups.set(t.offer, group);
    }
  for (const group of groups.values()) {
    if (group.length < teamSize) {
      for (const t of group) release(t);
      continue;
    }
    if (!start.length && group.every((t) => t.accepted && !t.offlineUntil)) {
      start = group;
      stats.started++;
      for (const t of group) {
        const ms = now - t.joined;
        stats.waitSum += ms;
        stats.waits.push(ms);
        remove(t);
      }
      stats.waits = stats.waits.slice(-1000);
    }
  }
  q.entries = q.entries.filter((t) => !removed.has(t));
  const waiting = q.entries.filter((t) => !t.offer && !t.offlineUntil);
  for (let i = 0; i + teamSize <= waiting.length; i += teamSize) {
    const offer = randomUUID();
    stats.offers++;
    for (const t of waiting.slice(i, i + teamSize)) {
      if (!t.found) {
        stats.found++;
        t.found = true;
      }
      t.offer = offer;
      t.deadline = now + windowMs;
    }
  }
  return { start: start.map((t) => t.guest), notices };
}
