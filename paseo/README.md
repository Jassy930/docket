# Docket 的 Paseo 事项列表

从侧栏打开“Docket”全屏列表，或在工作区的 Explorer 打开同名面板。默认的「待处理」依次显示逾期、需要介入、待确认、待验收、有待处理评论和今日到期的未完成事项。「最近」跨项目显示今天及前两天有活动的事项。「项目」按文件分组，工作区的当前项目排在前面，每组末尾可展开已完成事项，展开状态保存在当前设备。事项行折叠时显示现状（leader 写在详情第一行的一到三句总结），旧事项显示详情第一行。点开详情可读到引用的指令和分类对话，待验收事项会自动展开。侧栏「项目进展」入口显示所有事项的附图总数，列表和进展页的事项行显示各自的附图数，详情中可查看缩略图和说明，点图可放大。

Docket 入口旁的数字与「待处理」事项数一致，每条只计一次。Paseo 每 30 秒检查一次到期、标签和新回复，同一条事项每天最多通知一次。首次读取目录时只登记已有回复。

侧栏的“项目进展”按项目汇总未完成事项、完成比例和各状态数量。点项目卡片筛选列表，再点一次恢复全部。选中事项后，状态行下面是一排操作按钮：先是需要你处理的操作（确认、验收、打回、拍板，按事项标签出现），再是评论、待处理评论和附图（后两个点开详细过程）；再下面是现状块，带日期、现状和标签；下面的“详细过程”默认折叠，展开后按时间倒序列出汇报、决定、评论、回复、验收意见、附图和其余详情，执行指令在最后。再往下是子事项和可跳转的上下游依赖；窄窗点“返回项目进展”回到列表。

项目卡片统计每条事项自身的状态，父事项行也反映未完成子项的状态。读取清单时会查询关联的本机 Paseo 会话；Herdr 会话仅显示地址，事项状态按文件中的标记和依赖计算。

事项列表支持勾选、确认、验收、打回、评论和拍板。打回、评论和拍板可填写内容。操作后，列表上方分别显示写入结果、通知对象或未通知原因。

在空闲的 Paseo 会话里打开命令中心（⌘K 或 Ctrl+K），选择「设为 Docket 项目 leader」，再选项目。会话重载后收到上岗说明。手工修改角色标签后也要在空闲时重载会话；交接时可用 `paseo agent update <原会话 ID> --label todo.role=` 解除原角色。

Claude、Codex 和 Antigravity 的 leader 可用 `docket_dispatch` 派发或续推，用 `docket_comment_done` 回复待处理评论，用 `docket_status` 改写事项的现状并可同时追加一条汇报。派发可指定 provider 或 `provider/model`，只给 provider 时使用它公布的默认模型。受管执行会话用 `docket_report` 向当前项目负责人汇报。可同时传入 `image: { path, line, nth?, caption? }`，其中 `path` 是宿主上的图片绝对路径，`line` 是当前事项整行，重名事项用从 0 开始的 `nth` 区分。其他 provider 的派发正文给出 `send_agent_prompt` 和派发时的 leader ID，交接后须更新汇报对象。

**一个项目只由一边调度。** Herdr 和 Paseo 可以读同一个事项目录，但同一个项目的 leader、派发和汇报只放在其中一边。Paseo 里的操作只通知 Paseo 的 leader，不会叫醒 Herdr 的 leader；由 Herdr 调度的项目，请在 Herdr 面板上确认、验收和打回。两边都装时，归档只交给 Herdr。

在 Paseo 的「设置 → 插件 → Docket」中可设置数据目录。留空时沿用宿主上的 Docket 默认目录与环境变量。插件从该目录的 `config.json` 读取事项目录，监听顶层 Markdown 文件的变化（监听出错时退避后自动重开），也可手动刷新。装有 Herdr 时，附图沿用 Herdr 的 `data/docket/attachments`，其余情况使用 Docket 数据目录下的 `attachments`。

“由 Paseo 负责归档”默认关闭。开启后，Paseo 每天按 Herdr 的规则把符合条件的事项移到 `archive/`。同一个目录只应由一个宿主归档。

从仓库的 `paseo/` 目录安装：

```sh
paseo plugin install "$PWD"
```

从 Git 的 `:paseo` 子目录安装时，宿主直接加载仓库里的 `server/generated/core.js`。修改 `mods/docket/` 中的共用逻辑或 `paseo/roles/` 中的角色说明后，在完整仓库的 `paseo/` 目录运行 `bun run build`，将更新的产物一起提交。本机开发时可用 `bun install` 安装类型依赖，运行 `bun run typecheck` 检查类型，并用 `paseo plugin reload docket` 重载插件。

卸载命令为 `paseo plugin remove docket`。
