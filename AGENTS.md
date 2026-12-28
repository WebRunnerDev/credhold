# Credhold

Сервер паролей и секретов, совместимый с официальными клиентами Bitwarden, на Cloudflare Workers, плюс свой веб и CLI для разработчиков и AI-агентов. Лицензия AGPL-3.0.

## Где что лежит

- `CONTEXT.md` — глоссарий. Пиши его терминами: «организация», «коллекция», «машинный аккаунт», «ссылка на секрет», а не «общая папка» или «сервисный аккаунт».
- `docs/design/mockup.html` — кликабельный макет четырёх экранов с анимациями, выбран вариант «Выбрано». Это образец, а не код для переноса: правила в `DESIGN.md`.
- `docs/adr/` — решения, которые трудно откатить. Противоречие с ADR не обходи молча: назови ADR и факт.
- Обзор проекта, MVP API, модель угроз и эксплуатация — в Notion: https://app.notion.com/p/3f373411f4018086ae6aecded84e52f8 (страница «Для плана» и подстраницы).

## Language

Everything written into the repo, GitHub or PlotOps is in English: code, identifiers, code comments, log and error messages, commit messages, branch names, PR titles, PR descriptions, review comments, tickets, specs and new docs. Name domain things by the English term in brackets after each `CONTEXT.md` entry (e.g. `machine account`, `secret reference`), never by a translation of your own.

In a PR description, the decisions section is `## Decide` and the rest goes under `## Notes`, in place of `## Решить` / `## К сведению`.

Exceptions, in Russian: talking to the user; `CONTEXT.md`, `docs/adr/` and Notion, which stay in Russian, a new entry or ADR included.

## Screens

Build every screen through the skill `zero-slop-design:apply-design`.

A page of `apps/web` renders `Page` from `src/shell`, which gives it its title; the shell is already around it. Every text goes into both dictionaries in `src/i18n`, one file per area, and the type checker refuses a key that only one has.

## Server code

The server is `packages/server`, deployed in the Worker of `apps/web`. New code goes into the area it is about:

- `src/auth/`: sign-in, sessions, devices, the second factor.
- `src/accounts/`: registration, the profile, the KDF.
- `src/vault/`: records, folders, sync.
- `src/system/`: answers about the server itself, disabled features, the unknown path log, nightly jobs.
- `src/http/`: reading bodies, errors, CORS, the path prefixes. `src/db/`: the schema and the revision date; the migrations are in `migrations/`.

A `*.routes.ts` file reads the request, calls a function and shapes the answer. Queries and rules go into modules beside it that do not import Hono (`hono/jwt` aside), and so does what two route files share: only `app.ts` imports route files. A new route also needs its row in `src/access-rules.ts`. The linter refuses import cycles in the package, types included, and the package itself anywhere in `apps/web/src` but `worker.ts`.

## File length

A source file has at most 400 lines, tests aside; the linter checks it. Over the limit, split the file by what its parts do: a section or dialog of a screen into its own component, state into a hook, pure functions into a module. Do not raise the limit, suppress the rule or squeeze lines together to fit.

## Agent skills

### Issue tracker

PlotOps project **credhold** (boards DEV and Bugs) via the `plotops` MCP server; a spec is an Epic, its tickets are tasks in it. Task key in branch, commits and PR title. GitHub Issues are only for outside reports, moved to PlotOps at triage. See `docs/agents/issue-tracker.md`.

### Triage labels

`needs-triage` is the DEV board's `inbox` column (a label on Bugs); the other four roles are project labels with the canonical names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
