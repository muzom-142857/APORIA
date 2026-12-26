# AGENTS.md — APORIA
You are implementing an original Korean-first mathematical strategy card game, APORIA. Read README.md and all docs/ before writing production code. Preserve the game's design and document deviations. This file applies repo-wide.

## Working rules
- Implement by milestones in docs/ROADMAP.md. First inspect the current repository, report existing files and plan the next milestone. Do not overwrite unrelated user work.
- Use strict TypeScript and clean package boundaries. Pure deterministic game reducer; exact rational arithmetic (BigInt), no JS eval/new Function or arbitrary code execution. Never accept client-calculated score, rule or winner as truth.
- Server authority and allowlisted per-player DTOs are mandatory. Bots get only PlayerView, not game internals. Keep secret rules, deck, hands, guesses and precise hidden costs out of public network/logs.
- Treat confirmed rules as requirements; marked provisional rules are configurable defaults. Do not silently modify balancing rules. For an ambiguity, record an ADR or ask the owner if it changes outcomes. Keep rule set versions in persisted matches.
- Add tests before or with features. Use seedable simulator; production deck uses secure random. Cover negative/fractional scores, 3/4-seat interactions, concurrent predictions, final-phase cases, 23-term validation, malformed DSL, replay/reconnect.
- Do not implement features outside current milestone unless needed for a dependency. Do not add payment/ranked/real accounts/AI API dependencies in MVP. No copied proprietary UI/assets.
- Validate locally: lint, typecheck, unit/integration tests, E2E when UI available. Keep dependency versions pinned with lockfile. No secrets in repo; .env.example only. Update README run instructions as actual commands become available.
- Do not claim something passed without running it. End each milestone with files changed, tests and real output, missing items, assumptions, and how a human can reproduce.
- Product copy in Korean, identifiers/comments may be English. Favor useful UI labels and accessibility over decorative filler.

## First task
Scaffold monorepo and implement sequence DSL package (lexer/parser AST, exact evaluation, complexity scoring, 23-term equivalence, bounded limits), unit tests and CI scripts. After first milestone, implement core game engine with all 2–4 player states and pure tests. Do not begin the frontend before core contracts are verified.
