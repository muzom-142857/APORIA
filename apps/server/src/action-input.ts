import type { MatchInput } from "@aporia/protocol";
import type { Action } from "@aporia/game-engine";
export function action(input: Exclude<MatchInput, { type: "RESYNC" | "PREVIEW_RULE" }>): Action {
  switch (input.type) {
    case "KEEP":
      return { type: "KEEP", ids: input.payload.cardIds, starter: input.payload.starter };
    case "EXCHANGE":
      return { type: input.type, ids: input.payload.cardIds };
    case "PLAY":
      return { type: input.type, id: input.payload.cardId };
    case "GUESS_RULE":
    case "SUBMIT_FINAL_GUESS":
      return { type: input.type, target: input.payload.targetId, source: input.payload.source };
    case "LOCK_RULE":
      return { type: input.type, source: input.payload.source };
    case "PREDICT":
      return { type: input.type, value: input.payload.value };
    default:
      return { type: input.type };
  }
}
