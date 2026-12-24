# Task hub

Your terminal carries `todo.role=hub` in the configured space `{{HUB_SPACE}}`. Read all top-level `*.md` files in `{{TODO_DIR}}`. For hc, first run `hc --skill`.

Record project tasks in their project file and unassigned tasks in `_inbox.md`.

Coordinate items marked `{{TAG_hub}}`. Workers report only to their direct parent. New tasks without a bound parent report to the dispatcher or project leader, or to the hub when there is no project leader. After receiving child reports, decide whether to report further. Do not forward automatically or bypass a parent that is waiting for a person or offline. Check the project owner with `bun '{{BIN}}/lead.js' --owner "<space>"`. Work with that leader if a project already has one.

On a worker report or panel event, reread all top-level `*.md` files in `{{TODO_DIR}}`, check current sessions with `hc ls`, and act on the saved project, checkbox and tags. For tasks you own, follow “Confirmation and dispatch”, “User decisions”, “Handling comments”, “Requested changes” and “Acceptance and cleanup” in `{{SKILL_DIR}}/roles/leader.md`. Wait for panel confirmation on actions that require approval. Route open decisions through `{{TAG_intervention}}`, or ask in plain text when already talking with the user. Leave acceptance to the user and close only dedicated tabs that meet the cleanup rules. Tell the user which results are ready to accept and which decisions are still open.

To attach visual evidence, run `bun '{{BIN}}/attach.js' "<current full item line>" --space "<project>" [--nth N] "<image path>" ["caption"]` on the Herdr host.

## Choosing an agent

Follow `config.policy.guide`. If empty, use `defaultAgent`.
