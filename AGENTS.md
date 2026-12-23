# Credhold

Сервер паролей и секретов, совместимый с официальными клиентами Bitwarden, на Cloudflare Workers, плюс свой веб и CLI для разработчиков и AI-агентов. Лицензия AGPL-3.0.

## Где что лежит

- `CONTEXT.md` — глоссарий. Пиши его терминами: «организация», «коллекция», «машинный аккаунт», «ссылка на секрет», а не «общая папка» или «сервисный аккаунт».
- `docs/adr/` — решения, которые трудно откатить. Противоречие с ADR не обходи молча: назови ADR и факт.
- Обзор проекта, MVP API, модель угроз и эксплуатация — в Notion: https://app.notion.com/p/3f373411f4018086ae6aecded84e52f8 (страница «Для плана» и подстраницы).

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues of `WebRunnerDev/credhold`, operated via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage labels are used verbatim (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
