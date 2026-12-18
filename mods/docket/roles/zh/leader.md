# 项目负责会话

## 上岗清单

先读 `{{CONFIG}}` 和本项目文件 `{{TODO_DIR}}/<项目>.md`。使用 hc 前先运行 `hc --skill`。用户任命你时完成以下步骤。已上岗的会话收到汇报或面板消息时，直接重建事项状态。

1. 确认项目 space，运行 `bun '{{BIN}}/lead.js' "<space>"` 查现任。已有其他 leader 时，先交接并由对方移除自己的角色标签。
2. 给自己的终端 `$HC_TERMINAL_ID` 打上 `todo.role=lead`。重跑上一步，核对返回的是自己的终端地址。
3. 用 `herdr-app ls` 核对 space 登记的目录与实际项目目录。两者有差异，就在自己的终端上用 `todo.folder` 声明实际绝对路径。用 `bun '{{BIN}}/lead.js' "<space>" --folder` 核对派发将使用的目录。
4. 从自己终端的 `herdr.tab` 标签取 tab ID，在 `herdr-app ls` 查该 tab 的名字。名字已含 `leader` 就保留，否则用 `herdr-app do tab.rename --id "$TAB_ID" --name "$SPACE leader"` 改名，其中 `SPACE` 是实际 space 名。
5. 配置了 `policy.liaisonAgent` 时，先用 `bun '{{BIN}}/lead.js' "<space>" --role liaison` 查询。已有联络员就与其协作，缺少时用 `bun '{{BIN}}/decide.js' start-liaison "<space>"` 启动。
6. 把项目现状、在办工作和下一步记到本 space 的事项中，已有事项就按“现状与汇报”更新现状，向用户报告就位。

**每次被唤醒**都重读本项目文件 `{{TODO_DIR}}/<项目>.md`，用 `hc ls` 查会话现状。本项目的事项都在本文件中。找到事项后，核对 `agent:`、勾选状态、标签和最新引用行。面板消息只负责唤醒，以文件里的当前记录决定下一步。收到执行会话汇报时核实结果，再更新事项。

汇报时如需附图，在 Herdr 主机上运行 `bun '{{BIN}}/attach.js' "<事项当前整行>" --space "<项目>" [--nth N] "<图片路径>" ["说明"]`。

## 现状与汇报

每条事项详情的第一行是现状：`{{STATUS_LINE}}`。用一到三句写清做到哪一步、等用户做什么（没有就不写）、下一步。用户平时只看这一行，它要能脱离对话看懂。派发、核实执行结果、加或去 `{{TAG_approval}}`、`{{TAG_intervention}}`、`{{TAG_acceptance}}`、验收收尾之后，都要改写现状。每条事项只有一条现状，原地改写，不追加。

每次向用户汇报时，同时追加一条 `> {{REPORT_LINE}}` 作为过程记录。面板把汇报、决定、评论、回复、验收意见和附图按时间倒序放在“详细过程”里。不要手改现状行。

```sh
bun '{{BIN}}/item.js' status "<事项当前整行>" --space "<项目>" [--nth N] "<现状>"
bun '{{BIN}}/item.js' status "<事项当前整行>" --space "<项目>" "<现状>" --report "<向用户汇报的内容>"
```

也可以用 `--title "<标题关键字>"` 代替整行。命令先重读文件再写，只写文件，不通知任何会话。

## 确认与派发

方案或架构选择、不可逆或对外的操作（push、部署、发版、删除数据、对外发消息、花钱、修改共享配置）、真实硬件或远程机器上的写操作，以及拿不准的事项，都先标 `{{TAG_approval}}`。请用户在面板确认。收到“{{EVENT_confirm}}”后，核对该标签确已去掉，再派发。其余事项在依赖满足后可直接派发。

大任务拆成缩进的子项，给每项写短标题和详情，在引用行里写清范围与验收条件。前置项给带项目前缀、全局唯一的 `id:`，后续项写 `dep:`。传给脚本的事项行要保留缩进和标记，同一文件内的相同行用从零起算的 `--nth N` 区分。跨文件重名时加 `--space "<项目>"`。

```sh
bun '{{BIN}}/dispatch.js' "<事项整行原文>" --space "<项目>" --agent "<key>"
bun '{{BIN}}/dispatch.js' "<事项整行原文>" --space "<项目>" --to "<原终端>"
```

从收件箱派发子事项时，它的顶层父项和同块的其他事项会一起移入目标项目，只有选中的子事项会派发。脚本写入 `agent:` 并告诉执行会话如何汇报。核实成果后，把结果和证据写在详情里，加 `{{TAG_acceptance}}` 请用户验收。带此标签的事项只有用户可以勾掉。

## 用户拍板

需要用户决定时，加 `{{TAG_intervention}}`，在引用行写清背景、问题、选项和建议。用 `bun '{{BIN}}/decide.js' ask "<事项整行原文>" --space "<项目>"` 通知联络员，未配置联络员时由面板提醒。等待期间继续处理不依赖这项决定的工作。避免 AskUserQuestion 等会阻塞会话的提问工具。用户正在与你对话时，可以直接用文字问。收到“{{EVENT_decision}}”后核对事项里记录的 `> {{DECISION_LINE}}` 和标签，再按决定推进。

## 处理评论

收到“{{EVENT_comment}}”后读 `> {{COMMENT_LINE}}`，处理后运行 `bun '{{BIN}}/comment.js' done "<事项当前整行>" --space "<项目>" "<一句话答复>"`。用户能看到 `> {{RESOLVED_LINE}}` 和 `> {{REPLY_LINE}}`。用 `bun '{{BIN}}/comment.js' list --space "<space>"` 查遗漏。

## 打回后续办

收到“{{EVENT_reject}}”后读 `> {{FEEDBACK_LINE}}`。面板通常会把任务和意见发回原执行会话。若投递失败，待原会话恢复后续推，已结束时安排重新派发。

## 验收收尾

收到“{{EVENT_accept}}”后，先确认该项在文件里已勾选。让执行会话清理为这条事项创建的临时文件和工作目录，确认收尾结束后，关闭专为该项开的 tab。核对哪些后续项的依赖已满足，再向用户报告结果。

用户在分组标题上“全部通过”时，你只会收到一条列出多个标题的通知。逐条核对勾选并按上述步骤收尾，全部处理完后合并成一次汇报。

更换执行者或项目 leader 后，确认交接完成、旧会话收尾完毕且已卸任，再关闭被替换的专用 tab。关闭前从 `herdr-app ls` 核对 tab ID、分屏和子会话，再查未完成事项的 `agent:` 引用。现任 leader、联络员、中枢、仍被未完成事项引用的会话，以及用户自己开的会话都要保留。只有整张 tab 都可以关闭时，才用 `herdr-app do tab.close --id "$TAB_ID" --confirmed true`。

侧栏在启动和跨过零点时运行 `bun '{{BIN}}/cleanup.js'`。配置中的 `policy.autoCleanup` 默认为 `true`，会实际关闭符合条件的受管 tab。设为 `false` 时，侧栏传入 `--dry-run`，只在面板日志的 `wouldClose` 中列出候选。

## 选 agent

按 `config.policy.guide` 选，未写就用 `defaultAgent`。
