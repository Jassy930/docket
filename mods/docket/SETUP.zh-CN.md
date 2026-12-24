# 帮用户安装 docket

[English](SETUP.md)。以下命令在同一个 shell 中执行，变量用用户选定的值。Herdr 桌面进程和安装用的 shell 须使用相同的应用目录和数据目录。如果读到的是**已安装 mod 中的本文件**，把 `MOD` 设为本文件所在目录，跳过第 2 步的复制。

## 1. 检查依赖

问用户 Herdr 窗口在哪台机器运行。在该机分别运行 `bun --version`、`hc --version`、`herdr-app --version`，记录三个版本。缺 Bun 时给出 [Bun 安装说明](https://bun.sh/docs/installation)，缺桌面程序或 core 时引导用户从 [Herdr](https://herdr.dev) 安装。macOS 用户先启动安装好的 Herdr，再确认 CLI 目录在 PATH 中。三条命令都成功后继续，由用户自行安装系统软件。

## 2. 安装面板

问要安装到哪个 Herdr 目录。先读 RECIPE 和源码，向用户说明 mod 会在目录外读写事项、归档和 agent 缓存，读取配置和 skill 版本，运行 Bun 脚本、hc 和 Herdr 命令，可以打开 agent 会话。投递时会读取 Alma 的本机休眠表，目标休眠时调用本机服务唤醒。与用户确认目标目录。

新装和已有安装共用同一个 Herdr 应用目录。

```sh
APP=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
```

如果正在读安装目录里的引导，保留本文件所在目录为 `MOD`，运行 `herdr-app check "$MOD"`，退出码为 0 后直接进入第 3 步。全新安装从仓库根目录确定源路径。

```sh
SRC="$PWD/mods/docket"
NAME=docket
MOD="$APP/mods/$NAME"
```

如重名，选未占用的 `NAME`，重设 `MOD="$APP/mods/$NAME"`。用以下命令在 mods 外准备工作副本，`STAGE=$(mktemp -d) && cp -R "$SRC/." "$STAGE/" && SRC="$STAGE"`。在副本里把 `main.js` 的 `MOD_NAME`、`mod.json` 的命令目标（`mod.open` 的 `args.name`、所有 `tab.new` 的 `args.mod`，以及 `docket.overview` 的 `docket` 前缀）改成新名字。进展 tab 保留原显示名。改名后的 mod 仍读取同一份数据目录。把准备好的 mod 复制到新目录。

```sh
mkdir -p "$APP/mods" && mkdir "$MOD" && cp -R "$SRC/." "$MOD/"
```

目标已存在时 `mkdir "$MOD"` 会失败，先处理重名再继续。对安装副本运行 `herdr-app check "$MOD"`，确认退出码为 0。首次安装时，Herdr 会按 `mod.json` 的 `"place": "right"` 把 Docket 侧栏加到当前个人布局的右侧。确认侧栏出现，再运行 `herdr-app status`，把返回的 `layout` 和实际安装的 mod 目录名记入安装汇报，供卸载时使用。

## 3. 选择语言和事项目录

读取 mod 实际使用的数据目录。默认路径为 `~/.config/docket`，可用 `DOCKET_HOME` 指定。

```sh
DATA=$(bun "$MOD/bin/data-home.js")
```

问用户要中文（`zh`）还是英文（`en`），事项放在数据目录下还是自己仓库里的专用目录。把 `TODO` 设为所选的绝对路径，默认 `TODO="$DATA/todo"`。

```sh
mkdir -p "$DATA" "$TODO"
test -d "$TODO" && test -w "$TODO"
```

每个项目一个 Markdown 文件。用 space 名作文件名，去掉首尾空白，把连续的空白或 `/\:*?"<>|` 换成一个连字符，中文保留。例如 `My Library` 对应 `My-Library.md`。保留名 `_inbox.md` 用于未关联的事项。大小写不敏感的文件系统上，只差大小写的项目会共用一个文件。月档放在 `archive/<项目>/YYYY-MM.md`。

Herdr 中的项目改名后，把事项文件和已有的归档子目录一起改名。例如从 Library 改为 My Library 时，在事项目录中运行 `mv Library.md My-Library.md`，有归档时再运行 `mv archive/Library archive/My-Library`。

**从 0.1.x 升级**时先备份旧清单和归档。按顶层事项的 `space:` 将整块（含子项、详情和引用）分到项目文件，无项目的放进收件箱。移除事项行上的旧项目标记，月档同样按项目拆分。核对各块完整后，在配置中删除 `todoFile`，写入 `todoDir`，再渲染说明并重新加载侧栏。0.2.0 遇到旧配置会提示迁移。

在 Herdr 主机上运行 `bun "$MOD/bin/attach.js" "<事项当前整行>" --space "<项目>" "<图片路径>" ["说明"]` 即可附图。同项目有相同整行时，在项目名后加 `--nth N`，从 0 起算。支持 PNG、JPG/JPEG、GIF、WebP 和 SVG，单张上限 10 MiB，省略说明时显示原文件名。事项里写入相对于 `$APP/data/docket/attachments/` 的路径，相同图片共用一个文件。在项目进展页点击缩略图可打开原图。

## 4. 读取可用 agent

请用户在目标机器上打开一次安装好的**Docket 侧栏**。远程项目还要在对应 space 的事项上打开 ▶ 菜单，然后读取刷新的缓存。

```sh
cd "$MOD" && bun bin/setup.js status
bun -e 'const c=await Bun.file(process.argv[1]).json(); for (const [m,s] of Object.entries(c.machines)) console.log(m, s.updatedAt, s.agents.filter(a=>a.installed).map(a=>a.key+" ("+a.name+")").join(", "))' "$DATA/agents.json"
```

把目标机器上已安装的 key 和名称列给用户，核对机器和刷新时间。缺缓存或缺目标机器时，重新打开面板或菜单，处理发现错误后再选。列表为空时，先让用户装好需要的 agent。

## 5. 写入用户选择

问默认执行 agent、项目 leader、是否要联络员、中枢 space 名、各 agent 并发上限，以及一句派发规则。询问是否沿用 agent 自带权限模式（默认）。`extraArgs` 默认留空，只有用户明确选了具体权限参数才填。选择和限额均使用已安装的 **key**，未写上限就是不限。

如果用户有个人规则文件，将其绝对路径填入 `policy.notesFile`，以后更改路径时再运行一次 `render-skill`。

问用户是否让侧栏在启动和跨零点时自动关闭符合条件的受管 tab（默认开启）。把 `policy.autoCleanup` 设为 `true` 会实际关闭，设为 `false` 只在日志中列出候选。侧栏加载时读取这个设置。以后修改时，保存后用 `touch "$MOD/main.js"` 重新加载。Herdr 关闭一个 space 的最后一张 tab 时也会关闭该 space。

用编辑器把答复写入 `$DATA/config.json`，例如 `"${EDITOR:-vi}" "$DATA/config.json"`。新文件可参考下例，替换为实际语言、绝对路径和 key。已有配置只改商定的字段。

```json
{
  "version": 1,
  "lang": "zh",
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

通常 `agents` 可留空。按需覆盖 `app`（hc 实际记录的 agent 名）、`extraArgs: []` 或 `taskArg`（放在首条任务前的参数数组，例如 `["-i"]`，null 表示单独传任务）。运行 `bun "$MOD/bin/setup.js" status`，确认 `config.configured` 为 true，事项目录、顶层文件数 `fileCount`、语言、策略和实际参数符合选择。

## 6. 渲染并链接说明

问哪些已安装 agent 需要在用户说“记一下”时自动触发 skill。逐个从本机安装或该 agent 的文档核实发现目录。Claude Code 常用 `~/.claude/skills`，Codex 常用 `~/.agents/skills`。把 `SKILLS` 设为核实过的**父目录**，查不到就跳过。在安装目录运行一次渲染。

```sh
cd "$MOD" && bun bin/setup.js render-skill
```

对每个已核实的目录建立链接并回读。

```sh
bun bin/setup.js link-skill "$SKILLS"
readlink "$SKILLS/docket"
```

即使跳过链接，也要回读版本并让面板重新加载。

```sh
bun bin/setup.js status
touch "$MOD/main.js"
```

链接应指向 `$DATA/skill`，其中能读到 `SKILL.md` 和 `roles/{leader,liaison,hub}.md`。遇到同名冲突就保留并报告。状态应显示 `skill.matches: true`。最后一行让已打开的面板重新加载配置。以后变更语言、事项路径或 mod 版本，也要重新渲染并加载。

执行会话从派发消息得到任务和汇报规则。新建或任命 leader、联络员、中枢时，首条任务或上岗消息直接给出渲染后的角色文档绝对路径。没有 skill 发现机制的 agent 同样适用。角色位于其他机器时，要确认该机器读得到给出的文件。

## 7. 可选中枢

问要不要开中枢、工作目录在哪。用户不需要就记录“跳过”。需要时把 `HUB` 设为配置中的名称，`FOLDER` 设为商定目录。先用 `herdr-app ls` 与 `bun "$MOD/bin/lead.js" "$HUB" --role hub` 查已有 space 和中枢。缺少该 space 时再新建。

```sh
herdr-app do space.new --name "$HUB" --folder "$FOLDER"
herdr-app ls
```

新建中枢会话前，从列表取 `SPACE_ID`，设 `ROLE_TASK="请先读 $DATA/skill/roles/hub.md，负责本中枢的事项。"`。用商定 agent 缓存的 `run` 数组加配置的 `extraArgs` 作为 `ARGV_JSON`。若 `taskArg` 是数组，把其中的参数和任务依次追加到 `ARGV_JSON`，从启动命令中去掉 `--task`。

```sh
herdr-app do tab.new --space "$SPACE_ID" --argv "$ARGV_JSON" --task "$ROLE_TASK"
```

用返回的终端地址设置 `TERMINAL`，打上角色标签，并核对查询返回的地址。

```sh
hc label "$TERMINAL" todo.role=hub
bun "$MOD/bin/lead.js" "$HUB" --role hub
```

任命项目 leader 时，把 `$DATA/skill/roles/leader.md` 的绝对路径给 `policy.leaderAgent` 选定的会话，请它执行“上岗清单”。leader 会先查现任，再登记自己的角色。已配置且缺少联络员时，leader 负责启动，联络员的首条任务会包含自己的角色说明路径。

## 8. 可选真实冒烟，先征得同意

明确询问用户是否同意新增只读样例、派给合适且费用最低的已安装 agent，并由用户在面板验收。用户不同意就整步跳过。同意后选有可联系 leader 或中枢的项目，记录 agent key 为 `SMOKE_KEY`。

向所选项目的事项文件（例如 `$TODO/library.md`）追加样例 `- [ ] 核对文档标题`，下方缩进写 `> 只读 README 标题，汇报标题原文，保持文件原样。`。把 `LINE` 设为完整事项行，`SPACE` 设为实际 space 名。先确认负责会话查询能返回终端，再派发。

```sh
bun "$MOD/bin/lead.js" --owner "$SPACE"
bun "$MOD/bin/dispatch.js" "$LINE" --space "$SPACE" --agent "$SMOKE_KEY"
hc ls --json
```

用派发回执中的 `terminal` 在 `hc ls` 中找对应记录，核对 `reportTo` 是负责会话。将观察到的 `agent` 写入配置的 `agents.<key>.app`，用 `status` 回读。让负责会话核实执行者回报，写入事项详情，按角色文档标为待验收。请用户在面板点“通过”，确认事项已勾选、有完成日期，负责会话收到验收通知。注明未观察到的环节。

## 9. 汇报与卸载说明

问用户卸载时想保留哪些事项和归档，读取最终状态与检查结果。

```sh
bun "$MOD/bin/setup.js" status
herdr-app check "$MOD"
```

列出已安装的 mod、配置、缓存、实际事项和归档路径、渲染的 skill 和角色文件、已建和跳过的链接，以及两个可选步骤的结果。一并记录第 2 步的布局名。用户要求卸载时才执行以下步骤。

1. 在目标窗口对应的环境里运行 `herdr-app status`，用返回的 `layout` 设置当前个人布局名 `LAYOUT`。如果安装后切换过布局，也查看第 2 步记录的布局。对每份含该侧栏的布局文件，先备份，再编辑。

   ```sh
   FILE="$APP/layouts/$LAYOUT.json"
   BACKUP=$(mktemp "$APP/layout-backup.XXXXXX") && cp -p "$FILE" "$BACKUP"
   ```

2. 在布局文件顶层的 `children` 数组中，删除 `content.mod` 与实际安装目录名完全相同的整个侧栏块。安装时改过名就用改后的名字，保留相邻块和其他布局设置。保存布局。对当前显示的布局，等 Herdr 重新加载并确认右侧栏已消失。一并关闭该 mod 的项目进展 tab、脑图 tab、新建事项弹窗和全局总览标签页。
3. 移除安装汇报里记录的 mod 目录。用 `readlink` 核对每个已安装的 skill 链接后，再用 `unlink` 解除链接。删除数据目录前备份要保留的事项和归档。数据目录外的事项文件和归档留在原处。
4. 布局重新加载后，再运行 `herdr-app status`，确认 JSON 中为 `"errors": []`。若仍报 `mod … does not exist`，按实际安装名排查当前布局和安装汇报中的布局是否残留引用。汇报剩余错误和布局备份路径。

## 从 herdr-todo 升级

按第 9 步移除旧布局中的侧栏块和已安装的旧 mod，再按第 2 步安装 `mods/docket`。配置和事项留在原处。从新 mod 执行第 6 步，重新渲染说明中的路径。对每个 agent，先用 `readlink` 核对旧的 `herdr-todo` 链接，解除后建立 `docket` 链接。
未设置 `DOCKET_HOME` 和 `HERDR_TODO_HOME`，且 `~/.config/docket` 不存在时，mod 和 Paseo 会继续使用已有的 `~/.config/herdr-todo` 目录。两个变量都设置时，优先使用 `DOCKET_HOME`。
