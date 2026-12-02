---
name: herdr-todo
description: Use to record or review Herdr tasks. When the user says “take charge of this project” or “you are the leader of this space”, or the session receives an hc from= report or a panel confirmation, decision, comment, return or acceptance message, read “Taking ownership” in roles/leader.md.
metadata:
  version: "{{VERSION}}"
---

# Herdr task list

When appointed project leader, or when a worker report (`<hc from=…>`) or panel event arrives, read “Taking ownership” in `{{SKILL_DIR}}/roles/leader.md`. A new leader takes up the role. An existing owner rebuilds state from the file and live session list, then follows the section for that event.

Read `{{TODO_FILE}}` before editing. For “remind me to …”, append an unchecked item. For “what's left?”, list open items with their dates and blockers. Change the requested lines only. The panel watches this file and other sessions may be editing it.

```markdown
- [ ] Prepare the index space:library id:index
  The draft is ready for proofreading.
  > Check the headings against the table of contents and report missing entries.
  - [ ] Check page numbers
- [ ] Export the booklet space:library dep:index
```

Keep the title short. Put detail for the user and quoted instructions for the worker immediately below it. Indent children two spaces. Use `space:` for a related project (replace spaces in the name with hyphens), `@YYYY-MM-DD` for a real due date, and unique `id:` / comma-separated `dep:` for prerequisites. Mark completed personal items `[x]` with `done:YYYY-MM-DD`. The panel archives eligible completed top-level blocks after three days in the adjacent `archive/YYYY-MM.md`.

Append new top-level items at the end of the file. Insert a child at the end of its parent's whole block (detail, quoted lines and existing children). Never anchor an insert on another project's lines or between an item and its detail: nesting follows indentation, so a misplaced top-level line adopts the children that follow it.

Use `{{TAG_research}}` for a research item or `{{TAG_hub}}` to ask the hub to coordinate it. The owner and panel maintain `agent:`, `{{TAG_approval}}` (awaiting permission to dispatch), `{{TAG_intervention}}` (needs a decision) and `{{TAG_acceptance}}` (awaiting user review). Preserve assignments and pending review when editing.

## Roles

A project leader coordinates work. A liaison explains decisions. The hub handles tasks across projects. Give the appointed session the full path to its rendered guide under `{{SKILL_DIR}}/roles/` (`leader.md`, `liaison.md` or `hub.md`). Workers receive the task, reporting instructions when an owner is available, and marker rules from dispatch.

After user acceptance, the owner rereads the checked item, wraps up its work and checks dependent tasks as described in `{{SKILL_DIR}}/roles/leader.md`. For hc, first run `hc --skill`.

## Choosing an agent

Follow `config.policy.guide`. If empty, use `defaultAgent`.
