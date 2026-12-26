import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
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
        <button className="icon" aria-label="닫기" onClick={close}>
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
export function Rules() {
  return (
    <div className="rules">
      <p>각자 받은 숫자 카드로 비밀 수열을 만들고, 상대보다 먼저 규칙을 읽어내세요.</p>
      <ol>
        <li>
          <b>교환과 규칙 작성</b>
          <p>
            20장 중 최대 5장씩 두 번 교환할 수 있습니다. 첫 항을 손에 가진 규칙을 작성하고 처음
            23항을 잠급니다.
          </p>
        </li>
        <li>
          <b>공개와 예측</b>
          <p>
            차례에 다음 항과 같은 카드 한 장을 냅니다. 다른 활성 플레이어는 공개 전에 값을 예측할 수
            있습니다. 적중자는 보상의 두 배를 나눠 받고, 오답자는 자신의 다음 항을 무득점으로
            공개합니다.
          </p>
        </li>
        <li>
          <b>생략과 종료</b>
          <p>
            항을 생략하면 순서대로 2·4·6점을 잃습니다. 수열을 종료해도 살아 있는 동안 규칙 추론에
            참여할 수 있습니다.
          </p>
        </li>
        <li>
          <b>규칙 추론과 승리</b>
          <p>
            첫 23항이 모두 같으면 정답입니다. 정답이면 상대가, 오답이면 자신이 탈락합니다. 모두
            수열을 끝내면 동시에 최종 추론을 제출합니다. 점수 동률은 예측 적중, 정상 공개, 적은 생략
            순으로 판정합니다.
          </p>
        </li>
      </ol>
    </div>
  );
}
