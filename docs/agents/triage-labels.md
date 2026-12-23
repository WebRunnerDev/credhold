# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to how this
repo's tracker, PlotOps (see `issue-tracker.md`), shows them: one role is a column, the rest are
project labels.

| Role in mattpocock/skills | In PlotOps                                                                    | Meaning                                  |
| ------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| `needs-triage`            | DEV board column `inbox` (id `todo`); on the Bugs board, label `needs-triage` | Maintainer needs to evaluate this ticket |
| `needs-info`              | label `needs-info`                                                            | Waiting on reporter for more information |
| `ready-for-agent`         | label `ready-for-agent`                                                       | Fully specified, ready for an AFK agent  |
| `ready-for-human`         | label `ready-for-human`                                                       | Requires human implementation            |
| `wontfix`                 | label `wontfix`, then the Done column                                         | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the column or label
from this table.

- **Apply a role**: `list_labels` for its id (`create_label` if the project lacks it), then
  `update_task` with `label_ids`: the task's other labels plus this one, minus any other role label.
- **Leave triage**: a ticket triaged on the DEV board moves from `inbox` to `To Do`
  (`change_status`); on the Bugs board, drop the `needs-triage` label.
- **MCP without `list_labels`**: the deployed server lags `dev` until the next release. Tell the
  user which role to set; do not write the role into the description or a comment.
