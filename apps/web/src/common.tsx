import { msg, setLocale, useLocale } from "./i18n.ts";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export function LanguageButton() {
  const locale = useLocale();
  return (
    <button
      className="language"
      type="button"
      aria-label={msg("language")}
      onClick={() => setLocale(locale === "ko" ? "en" : "ko")}
    >
      <span lang={locale === "ko" ? "en" : "ko"}>
        {locale === "ko" ? msg("englishName") : msg("koreanName")}
      </span>
    </button>
  );
}
export function Dialog({
  title,
  open = true,
  children,
  close,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const el = ref.current;
    const trigger = document.activeElement;
    el?.showModal();
    return () => {
      el?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <LanguageButton />
        <button className="icon" aria-label={msg("close")} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function ticks(n: number) {
  const a = Math.abs(n),
    w = Math.floor(a / 6),
    r = a % 6;
  return (n < 0 ? "−" : "") + (w || !r ? String(w) : "") + ["", "⅙", "⅓", "½", "⅔", "⅚"][r];
}
export function matchPoints(n: number) {
  const sign = n < 0 ? "−" : "",
    a = Math.abs(n),
    whole = Math.floor(a / 12),
    r = a % 12;
  if (!r) return sign + whole;
  const d = [6, 4, 3, 2, 1].find((i) => r % i === 0)!;
  return sign + (whole ? whole + " " : "") + r / d + "/" + 12 / d;
}
export function Rules() {
  return (
    <div className="rules">
      <p>{msg("intro")}</p>
      <h3>{msg("quick")}</h3>
      <p>{msg("quickStart")}</p>
      <p>{msg("quickBody")}</p>
      <h3>{msg("steal")}</h3>
      <p>{msg("stealBody")}</p>
      <p>{msg("setCheck")}</p>
      <h3>{msg("experimental")}</h3>
      <p>{msg("experimentalRules")}</p>
      <h3>{msg("sets")}</h3>
      <p>{msg("setRules")}</p>
      <p>{msg("scoringHelp")}</p>
      <p>{msg("setScoring")}</p>
      <h3>{msg("classic")}</h3>
      <ol>
        <li>
          <b>{msg("exchangeTitle")}</b>
          <p>{msg("exchangeRules")}</p>
        </li>
        <li>
          <b>{msg("predictTitle")}</b>
          <p>{msg("predictRules")}</p>
        </li>
        <li>
          <b>{msg("skipTitle")}</b>
          <p>{msg("skipRules")}</p>
        </li>
        <li>
          <b>{msg("deduceTitle")}</b>
          <p>{msg("deduceRules")}</p>
        </li>
      </ol>
    </div>
  );
}
