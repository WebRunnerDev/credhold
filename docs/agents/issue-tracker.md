# Issue tracker: PlotOps

Tickets for this repo live in PlotOps: project **credhold**, board **DEV** (features, tasks) and board **Bugs**. Agents work them through the `plotops` MCP server. GitHub Issues of `WebRunnerDev/credhold` are only for reports from outside people (see "Incoming GitHub issues").

Find ids once per session: `list_projects` → project id, `list_boards` → board and column ids, `list_epics` → epic ids, `list_members` → user ids.

Columns on the DEV board: `inbox` (id `todo`) → `To Do` → `In Progress` → `In Review` → `Ready to merge` → `Merged` (Done). The Bugs board has no inbox: `To Do` → … → `Done`.

## Conventions

- **Create a ticket**: `create_task` with `board_id`, `title`, `description`, `task_type` (`task` / `bug` / `story`), `priority`, `epic_id`. Without `status` it lands in the first column (inbox on DEV). The description is TipTap HTML (`<p>`, `<ul>`, `<code>` …), not Markdown.
- **Read a ticket**: `get_task` with `task_key`: text, comments, labels, parent / subtasks, epic, `blocks` / `blocked_by` / `relates_to` links, and the `git` names.
- **List tickets**: `list_tasks` with `project_id` and filters: `board_id`, `status` (column id), `epic_id`, `parent_id`, `assignee_id` (`me`, `unassigned` or a user id), `q` (title or key).
- **Comment**: `add_comment` (`parent_id` to reply to a root comment).
- **Move**: `change_status` with a column id. A Done column refuses a task with an open blocker.
- **Labels**: `list_labels`, `create_label`, then `update_task` with `label_ids` (the full set, so read the current labels first).
- **Relations**: fields, never text in the description: `epic_id`, `parent_id` (Subtask), `link_tasks` with `blocks` or `relates_to`.
- **Close without a PR**: `add_comment` with the reason, then `change_status` to the Done column (`Merged` on DEV, `Done` on Bugs). A ticket dropped without work gets the `wontfix` label first.

## Specs and their tickets

A spec (`/to-spec`) is an **Epic** on the DEV board (`create_task` with `task_type: "epic"`), its body the spec. `/to-tickets` creates each ticket as a task with that `epic_id`, in dependency order (blockers first), then wires `link_tasks` with `kind: "blocks"`, the blocker as source. The epic shows the spec's progress.

## Git naming

Put the task key in the branch, every commit and the PR title: branch `feat/TASK-12-short-name`, commit `feat: what changed (TASK-12)`, PR `TASK-12: Title`. PlotOps links branches, commits and PRs to the task by that key; `get_task`, `create_task` and `change_status` return ready names in `git`. When every linked PR is merged, PlotOps moves the task to the board's merge column itself.

A PR that does several tickets names every key in its body. Only the PR's own keys go in its branch name, commits, title and body: the webhook links every key it finds there. A related ticket the PR does not do is named by its title, not its key.

## Incoming GitHub issues

The repo is public, so people outside may open a GitHub issue. Triage moves it into PlotOps: `create_task` with the issue's text and a link to it, then `gh issue close <n> --comment "Moved to PlotOps as <KEY>"`. From then on the PlotOps task is the ticket.

A bare `#42` is a GitHub issue or PR (`gh pr view 42`, then `gh issue view 42`); a key like `BUG-17` is a PlotOps task.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

## When a skill says "publish to the issue tracker"

`create_task` on the DEV board (a bug: on the Bugs board), with `epic_id` of the epic it belongs to.

## When a skill says "fetch the relevant ticket"

`get_task` with the task key.

## Wayfinding operations

Used by `/wayfinder`. The **map** is an Epic, and its tasks are the tickets.

- **Map**: `create_task` with `task_type: "epic"`, holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `create_task` with the map's `epic_id`. Its kind is a label `wayfinder:<kind>` (`research` / `prototype` / `grilling` / `task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: `link_tasks` with `kind: "blocks"`, the blocker as source. `get_task` shows `blocked_by`; a ticket is unblocked when every blocker sits in a Done column.
- **Frontier query**: `list_tasks` with the map's `epic_id`; drop tickets in a Done column, with an assignee, or with an open blocker (`get_task` → `blocked_by`). First in the epic's order wins.
- **Claim**: `update_task` with `assignee_id` set to you (`whoami`), then `change_status` to `In Progress`: the session's first write.
- **Resolve**: `add_comment` with the answer, `change_status` to the Done column, then append a context pointer (gist + task key) to the map's Decisions-so-far.
