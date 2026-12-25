# Docket

A right sidebar keeps your Markdown to-dos beside your terminal. Record a task, give it to an agent in its project space, read the result and accept it. A full-width progress tab shows which projects need a decision and what becomes available after a task is finished.

![Herdr Tasks](preview.png)

## What you see

The 320 px sidebar starts with a title, an open task count and buttons for Progress and Global overview. Below it sit a 32 px entry field, Pending / Recent / Projects tabs and a scrolling list. A setup or skill-version notice appears above the entry field when needed. Each row has a 14 px round checkbox, title, a single truncated status line (the first detail line when there is none; hover shows it in full, click opens the task on the board), status chips, due date and actions. Checked titles are dimmed and struck through. Use the window's theme for chrome, foreground, accent and status colors, 13 px body type and 11–12 px chips.

The quick-add dialog is 440 px wide. The progress tab has 280 px project cards with segmented bars across the top, a flexible list of 30 px rows on the left and a 560 px inspector on the right. Under the state line, one row of 13 px buttons holds every action: first the ones the task's tags ask of the user (accept, request changes, confirm), primary ones filled with the accent colour and request changes outlined in the warning colour, then plain outlined buttons for dispatch, comment, pending comments and attachments (the last two open History). Then comes the status block: the leader's dated one-to-three-sentence status (or the first detail line for older tasks) and display-only tags (#tags, agent, project). Below it a collapsed History lists reports, decisions, comments, replies, feedback and attachments newest first, then the remaining details and the instructions. Prerequisites, dependents and subtasks follow.

## How it behaves

Enter appends a task to the current project file or to `_inbox.md` when no space is focused. A successful quick-add closes the dialog. Escape in the sidebar entry gives back keyboard focus. Click a group to switch space, a live agent chip to focus its terminal, a title or status line to open the task on the board, and × to remove a task and its indented subtree. Click a setup instruction to copy it.

Every task shows its current session state in the map and lists, including no linked session, working, needing attention, done for this turn, idle and ended. Session changes update live. Working sessions have a rotating indicator and linked idle sessions have a slow breathing dot. Other session states use static symbols. These native animations run only while drawn. Working and blocked sessions show their theme status colors. A nonworking, unblocked session on an open task turns warning-colored after two hours. Missing sessions are dimmed. On the board the active symbol spins, blocked items have a dot, review a diamond and waiting a pause symbol. A checked task shows a tick. A finished turn leaves the task open until its owner verifies the result or the user accepts it.

**Hide completed** is shared across the sidebar, progress board and maps and survives reopening. It filters checked tasks even when all map branches are expanded. Open descendants of checked tasks stay visible under the nearest visible ancestor. Progress totals still include completed tasks.

For an ended Codex session, **Resume and open** in task details reopens the original conversation without sending a task. Docket needs the original session ID from Herdr and verifies it before updating the terminal link.

The dispatch menu offers installed agents for the target machine, continuation in the original session, or linking an existing session without a message. Confirmation releases a held item. Accept marks it complete and wakes the owner. Returning it records feedback and tries the original worker. Comments and replies appear in the conversation. The sidebar badge counts pending tasks and notifies on new replies. Click a project card to filter, a row to inspect, or a dependency to navigate. Hover a linked row to highlight its dependency chain and dim unrelated rows.

## Built from

One mod, `mods/docket/`, docks on the right. Its manifest contributes quick-add (`mod.open`), a progress tab (`tab.new` with `props.view="projects"`), a task map (`props.view="tree"`) and a global map tab (`docket.overview`, handled by the sidebar). The sidebar and palette open the global overview in its own tab in the current space. Both reuse that tab while its default name is unchanged. The data spans the configured projects. Quick-add uses a dialog. The progress board is a card strip over a two-column split. It ships no layout, key bindings, external art or dependent mods. Use native GPUI flex blocks, themed text, input states and glyphs.

The global overview starts with one branch per space with tasks. A nonempty inbox gets its own branch. Optional `overviewFiles` in `config.json` selects project filenames, with `_inbox.md` always included. Without it, all task files are read. Each edit writes to its source file. New top-level tasks go to `_inbox.md`, children stay in the parent's file, and drag operations stay within one file.

The map toolbar offers **Collapse**, **Expand one level** and **Expand all**. Each click on **Expand one level** reveals the direct children of every visible folded branch, keeping deeper branches folded and preserving the selection, zoom and **Hide completed** setting.

Click a task to inspect its history, session and children. Link an existing session without sending a message, dispatch an eligible task, or ask the linked session a question. Direct questions and replies appear in History separately from comments for the project leader. Dispatch uses the nearest bound parent in the task hierarchy. With none, continuation keeps the session's parent and new tasks use the dispatcher or project leader. A blocked or unavailable parent is retained. Reports go only one level up, and the receiver decides whether to summarize further. Starting a session from the inbox moves the branch into the project shown in the picker.

Click **Create coordinator task** on a display group to append a separate top-level task in its source file. Link or dispatch that task to manage the group. Existing tasks retain their assignments and archive independently. The coordinator ID includes the file, configured target and section path. Renaming a section in the configuration changes that ID.

Owners at every level check existing children before executing. Matching work stays with its child and owner. A working session receives no duplicate dispatch. Available owners can receive continuations. Small scoped work can stay with the owner. An independently deliverable task first becomes an indented child with scope and acceptance criteria, then receives a child session. Dependencies, approvals, holds and user acceptance still apply.

`overviewGroups` sets a display title for a project map and optional nested sections. The global map uses the space name. The first matching rule takes the complete top-level branch. Match IDs exactly or by a trailing `*`, and use exact titles for tasks without IDs. An optional `under` places the section beneath a unique task ID in a visible file without section rules. If that target is missing or ambiguous, the section stays under its own file. Unmatched tasks stay at the file root. The file root accepts new tasks. Sections can fold and preserve the original archive boundaries. Reload the mod after changing this configuration.

```json
{
  "overviewGroups": {
    "office.md": {
      "title": "Operations",
      "sections": [
        { "path": ["Cloud", "Billing"], "ids": ["bill-*"], "titles": ["Review invoice"] },
        { "path": ["Transfer"], "ids": ["upload-*"], "under": "capture" }
      ]
    }
  }
}
```

`main.js` uses Herdr's `spaces`, `agents`, `focused`, `knownAgents`, `appHome`, file reads/writes, folder watching, badges and notifications. It runs `agent.focus`, `space.select`, `tab.select` and `tab.new`. `projects.js` draws the board. `tree.js` edits task branches. `mindmap.js` uses the bundled MIT-licensed `@antv/hierarchy` to position nodes and `map-canvas.js` draws curves with GPUI paths. Practice edits stay in memory. `todo.js` parses and edits Markdown. `i18n.js` supplies both protocol vocabularies and UI strings. `agents.js` keeps per-machine launch data. Through `exec` and `hc`, Bun helpers find owners, launch or continue work, handle comments and decisions, archive completed blocks and clean up eligible managed tabs. They call the local `hc` and `herdr-app` CLIs. Before messaging a sleeping recipient, the delivery helper reads Alma’s local sleep record and calls its loopback wake endpoint.

The setup helper renders templates for the user's language, task path and mod version and links the result into selected skill directories. If `config.json` sets `policy.notesFile` to an absolute path, the rendered skill and the leader, liaison and hub guides each ask the reader to read that file. Dispatch supplies the worker's prompt. Role sessions get paths to their rendered guides. Config, generated files and tasks live outside the mod. Each project has a Markdown file in the task directory, which may live in a separate repository.

## Watch out

`herdr-app check` exercises the initial views with sample data. In a live sidebar, populate the agent cache on load and refresh the target machine when opening the dispatch menu. The installer must preserve existing mod names and skill links. On a name clash, change the copied folder, `MOD_NAME` and all palette targets together. Keep cli helpers in the installed mod directory. `watchFolder` rejects when all mods together already watch 64 folders or the folder is missing, so the sidebar retries with backoff instead of stopping, and rereads once a minute even when no change arrives.

On first install, `"place": "right"` adds a sidebar block to the active personal layout. Deleting the mod folder while that block remains leaves a missing-mod error and can trigger “Could not watch the task directory”. On uninstall, back up `layouts/<layout>.json`, remove the root `children` block whose `content.mod` matches the installed name, then remove the mod folder. After reload, `herdr-app status` should show `"errors": []`.

Use the exact Markdown line, indentation and file-local occurrence index to distinguish duplicate tasks. Add `--space` when multiple projects match. Respect unresolved dependencies and confirmation tags. Re-read before writing. A pending decision or a worker in a dialog can require user action. Only the sidebar manages reminders, archival and scheduled cleanup. After three days a completed top-level block can move to its project’s monthly archive unless an open item still depends on an ID inside it. At sidebar startup and after midnight, `policy.autoCleanup` defaults to `true` and eligible managed tabs close. When set to `false`, the sidebar passes `--dry-run` and logs the candidates.

## Done when

- On a fresh install the sidebar offers a copyable setup instruction. After setup, its task directory and installed-agent menu match the user's choices. Re-rendering produces the same skill and role files.
- A task added with Enter appears in Markdown and survives a reload. A task edited in the file updates the panel. Switching tabs or expanding completed tasks preserves the task. Quick-add closes after saving.
- A card filters its project, a linked row highlights its upstream and downstream tasks, and selecting a related item updates the inspector.
- Both language configurations pass the mod check. A consented live dispatch reaches the chosen worker, its report reaches the owner, and accepting the result checks and dates the task.
