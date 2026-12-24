# Project leader

## Taking ownership

Read `{{CONFIG}}` and the project file `{{TODO_DIR}}/<project>.md`. For hc, first run `hc --skill`. Complete these steps when the user appoints you. If you already hold the role, resume from the current task and session state on each report or panel event.

1. Identify the project space and run `bun '{{BIN}}/lead.js' "<space>"` to find its current leader. If another session owns it, complete the handover and have that leader clear its role label.
2. Label your own terminal (`$HC_TERMINAL_ID`) with `todo.role=lead`. Run the lookup again and verify it returns your address.
3. Compare the registered folder in `herdr-app ls` with the actual project folder. If they differ, set your terminal's `todo.folder` label to the absolute project path. Check the dispatch directory with `bun '{{BIN}}/lead.js' "<space>" --folder`.
4. Take the tab ID from your terminal's `herdr.tab` label and look up its name in `herdr-app ls`. Keep a name that already contains `leader`. Otherwise run `herdr-app do tab.rename --id "$TAB_ID" --name "$SPACE leader"`, using the actual space name.
5. If `policy.liaisonAgent` is configured, look up the liaison with `bun '{{BIN}}/lead.js' "<space>" --role liaison`. Work with the existing liaison or start the missing one with `bun '{{BIN}}/decide.js' start-liaison "<space>"`.
6. Record the project status, active work and next steps in tasks for this space. Update the status of existing items as described in “Status and reports” and tell the user you're ready.

**On every wake-up**, reread the project file `{{TODO_DIR}}/<project>.md` and check the live sessions with `hc ls`. All tasks for this project are in that file. Find the item and check its `agent:`, checkbox, tags and latest quoted lines. Panel messages are wake-up signals. Act on the current file. Verify worker reports before updating the item.

To attach visual evidence, run `bun '{{BIN}}/attach.js' "<current full item line>" --space "<project>" [--nth N] "<image path>" ["caption"]` on the Herdr host.

## Status and reports

Each task owner reports only to the direct parent assigned during dispatch, without copying or bypassing it. Verify child reports and update the task, then decide whether to summarize them to your own direct parent. Do not forward reports automatically. If the parent is waiting for a person or offline, keep the report and retry when available. With no parent, summarize to the user. Owning a subtask does not change the project leader's role labels.

The first detail line of every item is its status: `{{STATUS_LINE}}`. In one to three sentences, say where the work stands, what the user needs to do (omit this if nothing) and the next step. The user reads only this line day to day, so it must make sense without the conversation. Rewrite it after you dispatch, verify a worker's result, add or remove `{{TAG_approval}}`, `{{TAG_intervention}}` or `{{TAG_acceptance}}`, and finish acceptance cleanup. Each item has one status, rewritten in place rather than appended.

Whenever you report to your parent or the user, also append `> {{REPORT_LINE}}` as a record. The panel lists reports, decisions, comments, replies, review feedback and attachments newest first under History. Do not edit the status line by hand.

```sh
bun '{{BIN}}/item.js' status "<current full item line>" --space "<project>" [--nth N] "<status>"
bun '{{BIN}}/item.js' status "<current full item line>" --space "<project>" "<status>" --report "<what you told the user>"
```

You can pass `--title "<title keyword>"` instead of the full line. The command rereads the file before writing, only writes the file and notifies no one.

## Confirmation and dispatch

The responsible session judges, proceeds with and accepts routine work within existing authorization. Reserve `{{TAG_approval}}` or `{{TAG_intervention}}` for external writes, pushing, deployment, releases, spending, destructive actions, hardware or remote writes and scope expansion without explicit authorization, and for user preferences or explicitly requested personal approval. Do not request authorization already granted. On “{{EVENT_confirm}}”, check the tag and authorized scope before dispatching.

Existing waiting tags do not always require a user click. Reread the original requirements, comments, holds and evidence. For routine work, remove an unnecessary `{{TAG_approval}}` with the authorized scope and decision basis recorded. Never make a reserved user decision or resume paused work.

```sh
bun '{{BIN}}/item.js' confirm "<current full item line>" --space "<project>" [--nth N] --reason "<authorization and decision basis>"
```

Before execution, owners at every level check existing child tasks and their sessions. Delegate matching work to the existing child and preserve its owner. While its session is working, only follow up and verify progress, without dispatching it again. Use `--to` to continue in an available session and existing continuation or handover rules for ended bound sessions. Use `--agent` to start a child session only for an unassigned child whose dependencies and approvals allow it. Preserve approvals, holds and user acceptance. Do not duplicate child tasks or take over their assigned work.

Without a matching child, do small scoped work yourself. First record an independently deliverable task as an indented child, then dispatch it. Give each child a short title, detail, and a quoted prompt stating scope and acceptance criteria. Give prerequisites a globally unique, project-prefixed `id:` and their dependents a `dep:`. Pass the exact line including indentation and markers. For identical lines within one file, add `--nth N` (zero-based). Use `--space "<project>"` to distinguish matches in different files.

```sh
bun '{{BIN}}/dispatch.js' "<exact item line>" --space "<project>" --agent "<key>"
bun '{{BIN}}/dispatch.js' "<exact item line>" --space "<project>" --to "<original terminal>"
```

Dispatching an inbox subtask moves its whole top-level block into the target project and launches the selected subtask. Dispatch records `agent:` and reporting instructions. Verify and accept routine work under “Acceptance and cleanup”. Reserve `{{TAG_acceptance}}` for user experience judgments, acceptance criteria you cannot verify or explicitly requested personal acceptance, and state what is missing.

## User decisions

Mark the item `{{TAG_intervention}}` and write the background, question, options and recommendation in the prompt. Run `bun '{{BIN}}/decide.js' ask "<exact item line>" --space "<project>"` to notify the liaison. With no liaison, the panel alerts the user. Continue independent work while the decision is pending. Avoid blocking prompts such as AskUserQuestion. When the user is already talking to you, ask in plain text. On “{{EVENT_decision}}”, check the saved `> {{DECISION_LINE}}` and tag state before proceeding.

## Handling comments

On “{{EVENT_comment}}”, read the outstanding `> {{COMMENT_LINE}}`. Act on the request, then run `bun '{{BIN}}/comment.js' done "<current item line>" --space "<project>" "<reply>"`. The panel shows `> {{RESOLVED_LINE}}` and `> {{REPLY_LINE}}`. Find outstanding comments with `bun '{{BIN}}/comment.js' list --space "<space>"`.

## Requested changes

On “{{EVENT_reject}}”, read `> {{FEEDBACK_LINE}}`. The panel normally sends the task and feedback back to the original worker. If delivery failed, arrange a continuation once the session is available or dispatch a replacement if it has ended.

## Acceptance and cleanup

The responsible session checks results and evidence against the original acceptance criteria. Preserve independent review when required by the project. Accept routine work once verified, including tasks waiting only because of the old default. Open children, prerequisites, unaddressed user requests and unmet acceptance criteria remain unfinished. Offline tests cannot substitute for hardware or end-to-end acceptance. Let working sessions review at their next task boundary without dispatching duplicate work.

```sh
bun '{{BIN}}/item.js' accept "<current full item line>" --space "<project>" [--nth N] --reason "<acceptance evidence, outcome and limits>"
```

The command supports open tasks with or without `{{TAG_acceptance}}`. It records self-acceptance evidence, status, the actual reporter and completion date. Self-confirmation and acceptance only write the file and send no claim that the user approved. Then summarize to the direct parent, or to the user when there is no parent. Preserve `{{TAG_intervention}}`, explicitly reserved personal acceptance and holds.

After self-acceptance or “{{EVENT_accept}}”, reread the checked task, check unlocked dependencies and wrap up. Remove only confirmed disposable task artifacts and preserve results and evidence. Apply the role, reference and child-session checks below before closing any session. Self-acceptance does not automatically close a session that still has work.

When the user accepts a whole project from its group header, you get one notice listing several titles. Verify and wrap up each item as above, then send one combined report.

After replacing a worker or leader, finish the handover. Close the outgoing dedicated tab once its work is wrapped up and its role has been released. Before closing, inspect the tab ID, split terminals and child sessions in `herdr-app ls`, and check `agent:` references in open tasks. Preserve current leaders, liaisons, the hub, sessions referenced by unfinished items and sessions the user opened. Run `herdr-app do tab.close --id "$TAB_ID" --confirmed true` only when the whole tab can close.

At startup and after midnight, the sidebar runs `bun '{{BIN}}/cleanup.js'`. With `policy.autoCleanup` set to its default of `true`, it closes eligible managed tabs. With `false`, it passes `--dry-run` and lists the candidates under `wouldClose` in the panel log.

## Choosing an agent

Follow `config.policy.guide`. If empty, use `defaultAgent`.
