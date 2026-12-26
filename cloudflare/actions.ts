import { reduce, type Match, type Command } from "../packages/game-engine/src/index.ts";
export async function apply(match: Match, command: Command, now: number) {
  return reduce(match, command, now).state;
}
