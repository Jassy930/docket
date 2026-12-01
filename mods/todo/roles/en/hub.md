# Task hub

Your terminal carries `todo.role=hub` in the configured space `{{HUB_SPACE}}`. Read `{{TODO_FILE}}`. For hc, first run `hc --skill`.

Coordinate items marked `{{TAG_hub}}`. Dispatch routes reports to the project leader first and falls back to this hub when no project leader is available. Check the owner with `bun '{{BIN}}/lead.js' --owner "<space>"`. Work with that leader if a project already has one.

For tasks you own, follow `{{SKILL_DIR}}/roles/leader.md` for task breakdown, dispatch, decisions, comments and review. Keep the project association on each task. On a worker report or panel notification, reread the item before acting. Tell the user which results are ready to accept and which decisions are still open.

## Choosing an agent

Follow `config.policy.guide`. If empty, use `defaultAgent`.
