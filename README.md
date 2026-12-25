# docket

[简体中文](README.zh-CN.md)

Docket is a Herdr sidebar for tracking tasks, dispatching work to agents and reviewing results. Each project uses one Markdown file. Open **Progress** to switch between the project list and the **Task map**. **Global overview** opens a separate tab where you can expand branches by space, split tasks into subtasks and hide completed work. All views edit the same files.

![Four demo projects in Herdr, with the agent list on the left, project progress and task dependencies in the center, and the Docket sidebar on the right](preview.png)

## How tasks work

- **Task file.** A checkbox line holds the title. Indented text gives the reader context; its first line can be the leader's dated status, which the panel shows on top. A quoted line below the task gives the worker its instructions or records a report. The filename identifies the Herdr space. Tasks can have due dates, subtasks and cross-project prerequisites. You can also edit the file in your own editor.
- **Ownership.** Link a session to a project or a task at any level. Click a node to check its status, ask a question, dispatch work or jump to the session. Each session reports to its direct parent, who decides what to pass on.
- **Project roles.** A leader coordinates a project’s tasks. An optional liaison records user decisions. A hub can receive reports when a project has no leader. With the Docket skill installed, say “remember this” to a supported agent to add a task.
- **Session recovery.** If you close a Codex session by accident, choose **Resume and open** in task details. When Herdr still has the session ID and Codex can read its history, Docket reopens the conversation and updates the link without sending the task again.
- **Review.** Responsible sessions verify, confirm and accept authorized routine work, recording their evidence. Decisions requiring you, experience judgments and explicitly reserved personal acceptance stay in the panel. You can still accept results, request changes or comment. Replies and decisions stay with the task.
- **Automatic cleanup.** At startup and after midnight, the sidebar closes eligible managed tabs whose work is complete. Set `policy.autoCleanup` to `false` in `config.json` to list candidates in the panel log. The default is `true`. Reload the panel after editing the setting.

![A terminal running offline sync tests beside the Docket sidebar, where the sync contract is ready to accept or send back for changes](preview-sidebar.png)

## Ask your agent to install it

Give your agent the repository folder and this request.

> Follow mods/docket/SETUP.md in this repository to install docket for me. Ask which language, task directory and agents I want to use.

The guide checks Bun, Herdr and hc, discovers available agents, and records your choices. Agent permissions keep their own defaults. The live smoke test requires your agreement. If the panel is already installed, click its setup instruction to copy the message for your agent. [Installation guide](mods/docket/SETUP.md)

## Uninstall

Use the layout and paths in the install report. Back up the personal layout and remove its Docket sidebar block first. Once the sidebar disappears, remove the installed mod folder and the `docket` links created in your agents' skill directories. Use `readlink` to identify each link before unlinking it. Back up the project files and their `archive/` directory if you want to keep them, then remove the data directory recorded at install time (default `~/.config/docket`, override `DOCKET_HOME`). A task directory chosen elsewhere remains in place. Run `herdr-app status` and confirm `"errors": []`. [Uninstall steps](mods/docket/SETUP.md#9-hand-over-and-explain-removal)

[MIT license](LICENSE)
