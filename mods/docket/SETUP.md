# Install docket with the user

[中文](SETUP.zh-CN.md). Use the same shell for these steps. Replace variables with the user's choices. The Herdr desktop process and your shell must use the same app and data homes. If reading this **inside the installed mod**, set `MOD` to this file's directory and skip the copy in step 2.

## 1. Check dependencies

Ask which machine runs the Herdr window. There, run `bun --version`, `hc --version` and `herdr-app --version`. Record all three versions. If one is missing, direct the user to the [Bun installer](https://bun.sh/docs/installation) or the [Herdr distribution](https://herdr.dev) for the desktop app and core. On macOS, open the installed Herdr app once and check that its CLI directory is on PATH. Continue when all three commands succeed. Leave system software installation to the user.

## 2. Install the panel

Ask where to add it. Before copying, read the recipe and source files. Explain that the panel writes tasks, archives and the agent cache outside the mod, and reads the config and rendered skill. It runs Bun helpers, hc and Herdr commands, can open agent sessions, and reads Alma’s local sleep table to wake a sleeping recipient through the loopback service before delivery. Confirm the destination with the user.

Both installation paths use the same Herdr app directory.

```sh
APP=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
```

Already reading the installed guide? Keep its directory as `MOD`, run `herdr-app check "$MOD"` and continue at step 3 on exit 0. For a new install, the repository root supplies the source folder.

```sh
SRC="$PWD/mods/docket"
NAME=docket
MOD="$APP/mods/$NAME"
```

If the name is taken, choose an unused `NAME` and reset `MOD="$APP/mods/$NAME"`. Stage the source outside the mods directory with `STAGE=$(mktemp -d) && cp -R "$SRC/." "$STAGE/" && SRC="$STAGE"`. In that copy change `MOD_NAME` in `main.js`, and the palette targets in `mod.json` (`args.name` of `mod.open`, every `args.mod` of `tab.new`, and the `docket` prefix of `docket.overview`) to the chosen name. Keep the progress tab's display name. A renamed mod still reads the same data home. Copy the prepared mod into the new folder.

```sh
mkdir -p "$APP/mods" && mkdir "$MOD" && cp -R "$SRC/." "$MOD/"
```

An existing directory makes `mkdir "$MOD"` fail. Stop and resolve the name before continuing. Run `herdr-app check "$MOD"` on the installed folder and require exit 0. On first install, Herdr reads `"place": "right"` from `mod.json` and adds the Docket sidebar to the right of the current personal layout. Confirm it appears, then run `herdr-app status`. Record its `layout` field and the installed mod folder name for removal.

## 3. Choose the language and task directory

Read the data directory used by the mod. The default is `~/.config/docket`; set `DOCKET_HOME` to override it.

```sh
DATA=$(bun "$MOD/bin/data-home.js")
```

Ask for English (`en`) or Chinese (`zh`) and a dedicated directory for tasks in the data home or the user's repository. Set `TODO` to the chosen absolute path. The default is `TODO="$DATA/todo"`.

```sh
mkdir -p "$DATA" "$TODO"
test -d "$TODO" && test -w "$TODO"
```

Each project has one Markdown file. Trim the space name and replace each run of whitespace or `/\:*?"<>|` with one hyphen. Preserve other characters, including Chinese. For example, `My Library` maps to `My-Library.md`. The reserved name `_inbox.md` holds unassigned tasks. On case-insensitive file systems, names differing only by case share a file. Monthly archives go in `archive/<project>/YYYY-MM.md`.

When renaming a Herdr space, rename its file and any archive directory as well. For example, after renaming Library to My Library, run `mv Library.md My-Library.md` in the task directory and, if there is an archive, `mv archive/Library archive/My-Library`.

**Upgrading from 0.1.x** requires moving existing data first. Back up the old list and archives. Split whole top-level blocks, including children, details and quotes, into files using the old `space:` marker. Put unassigned blocks in the inbox. Remove the old project marker from task lines and split monthly archives by project too. After verifying the blocks, replace `todoFile` in the config with `todoDir`, render the guides and reload the sidebar. Version 0.2.0 reports a migration error on the old setting.

To attach an image from the Herdr host, run `bun "$MOD/bin/attach.js" "<current full item line>" --space "<project>" "<image path>" ["caption"]`. Add `--nth N` after the project for identical lines (zero-based). PNG, JPG/JPEG, GIF, WebP and SVG are accepted up to 10 MiB each. The caption defaults to the filename. The path in the task is relative to `$APP/data/docket/attachments/`, where identical images share one file. Click a thumbnail in Project progress to open the original.

## 4. Discover available agents

Ask the user to open the installed Docket **sidebar** once on the target machine. For a remote project open the ▶ menu on an item in that space. Read the refreshed cache.

```sh
cd "$MOD" && bun bin/setup.js status
bun -e 'const c=await Bun.file(process.argv[1]).json(); for (const [m,s] of Object.entries(c.machines)) console.log(m, s.updatedAt, s.agents.filter(a=>a.installed).map(a=>a.key+" ("+a.name+")").join(", "))' "$DATA/agents.json"
```

Show the user the installed keys and names for their machine. Check the machine and refresh time. If the file or target entry is missing, reopen the panel or menu and resolve the discovery error before selecting agents. An empty list means dispatch setup needs an installed agent.

## 5. Save the user's choices

Ask for the default worker, project leader, optional liaison, hub space name, any per-agent concurrency limits, and a short routing guide. Ask whether to keep each agent's own permission mode (default). Keep `extraArgs` empty unless the user explicitly chooses specific flags. Use installed **keys**, including for limits. Omitted limits are unlimited.

If the user has a personal rules file, set `policy.notesFile` to its absolute path and run `render-skill` again whenever that path changes.

Ask whether the sidebar should automatically close eligible managed tabs at startup and after midnight (default). Set `policy.autoCleanup` to `true` to close them or `false` to log the candidates only. The panel reads this setting on load. Apply later edits with `touch "$MOD/main.js"`. Herdr also closes a space when its last tab closes.

Write the answers to `$DATA/config.json` with your editor, e.g. `"${EDITOR:-vi}" "$DATA/config.json"`. Start from this shape for a new file. Substitute the chosen language, absolute path and keys. For an existing config, edit the agreed fields in place.

```json
{
  "version": 1,
  "lang": "en",
  "todoDir": "/absolute/path/to/tasks",
  "hubSpace": "inbox",
  "agents": {},
  "policy": {
    "defaultAgent": "<installed key>",
    "leaderAgent": "<installed key>",
    "liaisonAgent": null,
    "autoCleanup": true,
    "limits": {},
    "guide": ""
  }
}
```

Normally `agents` can stay empty. An override may contain `app` (hc's observed agent name), `extraArgs: []`, or `taskArg` (argument array preceding the task, e.g. `["-i"]`). A null value sends the task separately. Run `bun "$MOD/bin/setup.js" status`. Confirm `config.configured` is true, the task directory, top-level `fileCount` and language are correct, and the policy and effective arguments match the answers.

## 6. Render and link instructions

Ask which installed agents should recognize casual requests such as “remember this”. Verify each one's discovery directory in its own documentation or local installation. Common locations are `~/.claude/skills` for Claude Code and `~/.agents/skills` for Codex. Set `SKILLS` to a verified **parent** directory. Skip unknown locations. Render once from the installed mod directory.

```sh
cd "$MOD" && bun bin/setup.js render-skill
```

Run the following pair for each verified directory.

```sh
bun bin/setup.js link-skill "$SKILLS"
readlink "$SKILLS/docket"
```

Read back the version and reload the panel even when no links were requested.

```sh
bun bin/setup.js status
touch "$MOD/main.js"
```

The link should point to `$DATA/skill`, with `SKILL.md` and `roles/{leader,liaison,hub}.md` readable there. Report any link conflict and keep the original in place. Status should show `skill.matches: true`. The last command reloads open panel copies so they pick up the new config. After changing language, task path or mod version, render and reload again.

Workers receive the task and reporting rules in dispatch. Give a new or newly appointed leader, liaison or hub the absolute path to its rendered role guide in its first task or appointment message, including for agents without skill discovery. For a role on another machine make sure that path is readable there.

## 7. Optional hub

Ask whether to start a hub and in which folder. If declined, record “skipped”. Otherwise set `HUB` to the configured name and `FOLDER` to the agreed path. Check `herdr-app ls` and `bun "$MOD/bin/lead.js" "$HUB" --role hub` first. Reuse an existing hub. Create the space if needed.

```sh
herdr-app do space.new --name "$HUB" --folder "$FOLDER"
herdr-app ls
```

For a new hub session, set `SPACE_ID` from the listing and `ROLE_TASK="Read $DATA/skill/roles/hub.md and coordinate this hub."`. Build `ARGV_JSON` from the agreed agent's cached `run` array plus configured `extraArgs`. If `taskArg` is an array, append its arguments and the task to `ARGV_JSON` and omit `--task` from the launch command.

```sh
herdr-app do tab.new --space "$SPACE_ID" --argv "$ARGV_JSON" --task "$ROLE_TASK"
```

Set `TERMINAL` from the returned terminal address. Label it and check that the lookup returns that same address.

```sh
hc label "$TERMINAL" todo.role=hub
bun "$MOD/bin/lead.js" "$HUB" --role hub
```

When appointing the session chosen via `policy.leaderAgent`, give it the absolute path to `$DATA/skill/roles/leader.md` and ask it to follow “Taking ownership”. The leader checks for an incumbent, registers its own role and starts a configured liaison if one is missing. The liaison receives its own guide in its first task.

## 8. Optional live smoke test — ask first

Ask explicitly for permission to add a read-only sample, launch the user's lowest-cost suitable installed agent and have the user review it in the panel. If declined, skip the whole step. Agree on a project with a reachable leader or hub and the key `SMOKE_KEY`.

Append a sample to the chosen project file (for example, `$TODO/library.md`). Use `- [ ] Check the document title` with an indented `> Read the README heading, report its title, and change no files.` Set `LINE` to the exact checkbox line and `SPACE` to the actual space name. Continue to dispatch only if the owner lookup returns a terminal.

```sh
bun "$MOD/bin/lead.js" --owner "$SPACE"
bun "$MOD/bin/dispatch.js" "$LINE" --space "$SPACE" --agent "$SMOKE_KEY"
hc ls --json
```

Match the dispatch receipt's `terminal` to the live `hc ls` entry and its `reportTo` to the owner. Record the observed `agent` under `agents.<key>.app` in config and check it with `status`. Have the owner verify the worker's report, write the result into the detail and mark it for acceptance using the role guide. Ask the user to click **Accept**. Confirm the row is checked and dated and the owner received the acceptance. Record any unobserved part.

## 9. Hand over and explain removal

Ask whether the user wants to keep their tasks and archives on uninstall. Include the final status and check result in your report.

```sh
bun "$MOD/bin/setup.js" status
herdr-app check "$MOD"
```

Report the installed mod path, config and cache, actual task and archive locations, rendered skill and role paths, links created or skipped, and the outcomes of both optional steps. Include the layout name from step 2. Perform the following steps only when the user asks to uninstall.

1. Run `herdr-app status` in the target window's environment. Use its `layout` value as `LAYOUT` for the current personal layout. If the user switched layouts after installation, also check the layout recorded in step 2. For each layout containing the sidebar, back up its file before editing.

   ```sh
   FILE="$APP/layouts/$LAYOUT.json"
   BACKUP=$(mktemp "$APP/layout-backup.XXXXXX") && cp -p "$FILE" "$BACKUP"
   ```

2. In the layout file's top-level `children` array, remove the entire sidebar block whose `content.mod` exactly matches the installed folder name (including any rename). Preserve its siblings and other layout settings. Save the layout. For the active layout, wait for Herdr to reload and the sidebar to disappear. Close its Progress tabs, task map tabs, quick-add dialog and global overview window as well.
3. Remove the recorded mod directory. For each installed skill link, confirm the target with `readlink`, then `unlink` it. Back up wanted tasks and archives before deleting the data home. External task files and archives stay at their chosen locations.
4. Run `herdr-app status` again after the reload and confirm the JSON contains `"errors": []`. If it reports `mod … does not exist`, check the active and recorded layouts for any remaining reference to the installed name. Report any remaining errors and the layout backup path.

## Upgrading from herdr-todo

Follow step 9 to remove the old sidebar block and installed mod, then install `mods/docket` using step 2. Keep your config and tasks in place. Run step 6 from the new mod to refresh the paths in the guides. For each agent, check the old `herdr-todo` link with `readlink`, unlink it and create the `docket` link.
If neither `DOCKET_HOME` nor `HERDR_TODO_HOME` is set and `~/.config/docket` does not exist, both the mod and Paseo keep using an existing `~/.config/herdr-todo` directory. When both variables are set, `DOCKET_HOME` wins.
