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
      <p>각자 받은 숫자 카드로 비밀 수열을 만들고, 상대보다 먼저 규칙을 읽어내세요.</p>
      <h3>실험 세트전 · v0.3</h3>
      <p>
        아래 세트전과 진행 방식은 같습니다. 복잡도 10 이하의 규칙은 상수식을 포함해 정상 공개마다
        4점을 받습니다. 예측 적중자는 총 8점을 나눠 갖습니다. 페널티 공개는 0점입니다.
      </p>
      <h3>세트전 · v0.2</h3>
      <p>
        2·4인은 4세트, 3인은 3세트입니다. 세트마다 선공이 돌아갑니다. 첫 10항을 정하고 6라운드 동안
        8항까지 진행합니다. 한 차례에 최대 두 장을 한 장씩 내며 각각 예측을 받습니다. 적중자는 공개
        보상의 두 배를 나눠 갖고, 오답자는 다음 항을 무득점 공개합니다. 생략은 1점, 3점 순으로
        차감됩니다.
      </p>
      <p>
        세트 종료 시 순위에 따라 2인은 2·0점, 3인은 3·1·0점, 4인은 4·2·1·0점을 받습니다. 최종 추론은
        성공 +2점, 실패 −2점입니다. 남은 패를 최대 10장 유지해 다음 세트로 넘어갑니다. 누적 점수가
        가장 높은 사람이 승리합니다.
      </p>
      <h3>단판 · v0.1</h3>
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
