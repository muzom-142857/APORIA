import { msg } from "./i18n.ts";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Table } from "./client.ts";
import { ticks } from "./common.tsx";
import { effects } from "./table-effects.ts";

type Point = { x: number; y: number };
function center(el: Element): Point {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
const ease = "cubic-bezier(.2,.72,.23,1)";

/** A disposable effects layer, outside the interactive hand and the server snapshot. */
export function useTableMotion(root: RefObject<HTMLDivElement | null>, t: Table) {
  const previous = useRef<Table | null>(null),
    positions = useRef(new Map<string, Point>());
  const flights = useRef(new Set<HTMLElement>()),
    animations = useRef(new Set<Animation>());
  useLayoutEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const clear = () => {
      for (const a of animations.current) a.cancel();
      animations.current.clear();
      for (const el of flights.current) el.remove();
      flights.current.clear();
    };
    const changed = () => {
      if (media.matches) clear();
    };
    media.addEventListener("change", changed);
    return () => {
      media.removeEventListener("change", changed);
      clear();
    };
  }, []);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const prev = previous.current;
    previous.current = t;
    const old = positions.current,
      fresh = new Map<string, Point>();
    for (const card of node.querySelectorAll<HTMLElement>("[data-card-id]"))
      fresh.set(card.dataset.cardId!, center(card));
    positions.current = fresh;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !node.animate || document.hidden)
      return;
    if (prev && t.pub.revision <= prev.pub.revision) return;
    const layer = node.querySelector<HTMLElement>(".flight-layer")!;
    const frame = layer.getBoundingClientRect();
    const at = (selector: string) => center(node.querySelector(selector) ?? layer);
    const deck = at(".stock"),
      middle = at(".community"),
      seat = (id: number) => at('[data-seat="' + id + '"] .seat-medal');
    function animate(el: HTMLElement, frames: Keyframe[], duration: number, delay = 0) {
      const a = el.animate(frames, { duration, delay, easing: ease, fill: "backwards" });
      animations.current.add(a);
      void a.finished.then(
        () => animations.current.delete(a),
        () => animations.current.delete(a),
      );
      return a;
    }
    function fly(kind: string, from: Point, to: Point, text = "", delay = 0) {
      const el = document.createElement("i");
      el.className = "flight flight-" + kind;
      el.dataset.effect = kind;
      if (kind === "normal" || kind === "penalty") {
        const flip = document.createElement("span");
        flip.className = "flip";
        const back = document.createElement("b");
        back.className = "flight-back";
        const face = document.createElement("b");
        face.className = "flight-face";
        face.textContent = text;
        flip.append(back, face);
        el.append(flip);
        animate(
          flip,
          [{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }],
          480,
          delay,
        );
      } else el.textContent = text;
      el.style.left = to.x - frame.left + "px";
      el.style.top = to.y - frame.top + "px";
      if (flights.current.size >= 36) {
        const first = flights.current.values().next().value;
        first?.remove();
        if (first) flights.current.delete(first);
      }
      layer.append(el);
      flights.current.add(el);
      const x = from.x - to.x,
        y = from.y - to.y;
      const flight = animate(
        el,
        [
          {
            transform: `translate(calc(-50% + ${x}px),calc(-50% + ${y}px)) rotate(-12deg) scale(.7)`,
            opacity: 0,
          },
          { opacity: 1, offset: 0.12 },
          { transform: "translate(-50%,-50%) rotate(0) scale(1)", offset: 0.78, opacity: 1 },
          { transform: "translate(-50%,-52%) scale(.96)", opacity: 0 },
        ],
        kind === "deduction" || kind === "elimination" ? 1150 : 700,
        delay,
      );
      const remove = () => {
        el.remove();
        flights.current.delete(el);
      };
      void flight.finished.then(remove, remove);
    }
    const redeal = prev && prev.pub.series?.number !== t.pub.series?.number;
    if (!prev || redeal) {
      if (t.initialDeal || redeal)
        for (let round = 0; round < 3; round++)
          for (const s of t.pub.seats)
            fly("back", deck, seat(s.id), "", (round * t.pub.seats.length + s.id) * 40);
      return;
    }
    if (
      prev.pub.phase !== "PREDICT_WINDOW" &&
      t.pub.phase === "PREDICT_WINDOW" &&
      t.pub.turn !== null
    ) {
      fly("back", seat(t.pub.turn), middle);
    }
    const removed = prev.self.hand.filter((c) => !fresh.has(c.id));
    const delta = effects(t.pub.events.slice(prev.pub.eventSeq), prev.pub.seats, t.pub.seats);
    for (const [i, e] of delta.slice(-24).entries()) {
      const delay = Math.min(220, i * 40);
      if (e.kind === "transfer")
        fly("transfer", seat(e.seat), seat(e.target), "+" + ticks(e.ticks), delay);
      if (e.kind === "normal" || e.kind === "penalty") {
        const mine = removed.find((c) => c.value === e.value);
        const from = e.seat === t.self.id && mine ? old.get(mine.id) : undefined;
        fly(e.kind, from ?? seat(e.seat), middle, String(e.value), delay);
      }
      if (e.kind === "deduction")
        fly(
          "deduction",
          seat(e.seat),
          middle,
          e.correct ? msg("correct") : msg("incorrect"),
          delay,
        );
      if (e.kind === "elimination") fly("elimination", middle, seat(e.seat), msg("out"), delay);
      if (e.kind === "exchange") {
        if (e.seat === t.self.id) {
          for (const [j, c] of removed.entries())
            fly("back", old.get(c.id) ?? seat(e.seat), deck, "", delay + j * 30);
        } else {
          fly("back", seat(e.seat), deck, "", delay);
          fly("back", deck, seat(e.seat), "", delay + 160);
        }
      }
    }
    for (const el of node.querySelectorAll<HTMLElement>("[data-card-id]")) {
      const id = el.dataset.cardId!,
        to = fresh.get(id)!,
        from = old.get(id);
      if (!from) {
        fly("back", deck, to);
        continue;
      }
      if (
        (old.size !== fresh.size || delta.some((e) => e.kind === "exchange")) &&
        Math.abs(from.x - to.x) > 2
      )
        animate(el, [{ translate: `${from.x - to.x}px 0` }, { translate: "0 0" }], 250);
    }
  }, [t, root]);
}
