---
name: docket
description: Use to record or review Herdr tasks. When the user says “take charge of this project” or “you are the leader of this space”, or the session receives an hc from= report or a panel confirmation, decision, comment, return or acceptance message, read “Taking ownership” in roles/leader.md.
metadata:
  version: "{{VERSION}}"
---

# Herdr task list

When appointed project leader, or when a worker report (`<hc from=…>`) or panel event arrives, read “Taking ownership” in `{{SKILL_DIR}}/roles/leader.md`. A new leader takes up the role. An existing owner rebuilds state from the file and live session list, then follows the section for that event.

Read `{{TODO_DIR}}/<project>.md` before editing. Use the space name with outer whitespace trimmed and each run of whitespace or `/\:*?"<>|` replaced by a hyphen. Outside a project, use `{{TODO_DIR}}/_inbox.md`. For “remind me to …”, append an unchecked item. For “what's left?”, list open items with their dates and blockers. Change the requested lines only. The panel watches this file and other sessions may be editing it.

```markdown
- [ ] Prepare the index id:library-index
  The draft is ready for proofreading.
  > Check the headings against the table of contents and report missing entries.
  - [ ] Check page numbers
- [ ] Export the booklet dep:library-index
```

Keep the title short. Put detail for the user and quoted instructions for the worker immediately below it. Indent children two spaces. Use `@YYYY-MM-DD` for a real due date. Prefix each `id:` with its project so it is unique across projects. List prerequisite IDs in `dep:`, separated by commas. Mark completed personal items `[x]` with `done:YYYY-MM-DD`. The panel archives eligible completed top-level blocks after three days in `{{TODO_DIR}}/archive/<project>/YYYY-MM.md`.

Append top-level items to the end of this project's file and children to the end of their parent's whole block. Edit only this project's file. To move a top-level item, use `bun '{{BIN}}/item.js' move "<exact line>" --space "<source>" --to "<destination>"`. The destination must be an existing Herdr space or `_inbox`.

To attach visual evidence, run `bun '{{BIN}}/attach.js' "<current full item line>" --space "<project>" [--nth N] "<image path>" ["caption"]` on the Herdr host.

Use `{{TAG_research}}` for a research item or `{{TAG_hub}}` to ask the hub to coordinate it. The owner and panel maintain `agent:`, `{{TAG_approval}}` (awaiting permission to dispatch), `{{TAG_intervention}}` (needs a decision) and `{{TAG_acceptance}}` (awaiting user review). Preserve assignments and pending review when editing.

## Roles

A project leader coordinates work. A liaison explains decisions. The hub handles tasks across projects. Give the appointed session the full path to its rendered guide under `{{SKILL_DIR}}/roles/` (`leader.md`, `liaison.md` or `hub.md`). Workers receive the task, reporting instructions when an owner is available, and marker rules from dispatch.

Before execution, owners at every level check existing child tasks and their sessions. Delegate matching work to the existing child and preserve its owner. While its session is working, only follow up and verify progress, without dispatching it again. Use `dispatch.js --to` for continuation and existing continuation or handover rules for ended bound sessions. Without a matching child, do small scoped work yourself. Record an independently deliverable task as an indented child with scope and acceptance criteria, then dispatch the unassigned child with `dispatch.js --agent`. Preserve dependencies, approvals, holds and user acceptance. Do not duplicate child tasks or take over their assigned work.

Each session reports only to its direct parent. Verify child reports and update the task, then decide whether to summarize them one level up. Do not forward automatically or bypass the parent. Keep reports while the parent is unavailable and retry later. With no parent, summarize to the user.

The responsible session confirms, verifies and accepts routine work within existing authorization against the original criteria, recording evidence and its decision basis. Reserve `{{TAG_approval}}` and `{{TAG_acceptance}}` for work that genuinely needs the user. Reassess existing waiting tasks individually against their original instructions. Do not accept them in bulk. Missing authorization for external writes, publishing, deployment, spending, destructive actions, hardware or remote writes and scope expansion, user preferences and explicitly reserved personal acceptance still require the user. Preserve holds, open child tasks and dependencies. Offline checks do not establish hardware acceptance.

Follow “Confirmation and dispatch” and “Acceptance and cleanup” in `{{SKILL_DIR}}/roles/leader.md`. Use `item.js confirm|accept ... --reason "<verification and decision basis>"` to write the file and record the actual reporter without claiming user approval. Reread accepted tasks, wrap up and check dependent tasks. For hc, first run `hc --skill`.

## Choosing an agent

Follow `config.policy.guide`. If empty, use `defaultAgent`.
