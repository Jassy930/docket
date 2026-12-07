# Docket 的 Paseo 事项列表

从侧栏打开“Docket”全屏列表，或在工作区的 Explorer 打开同名面板。面板优先显示当前项目。列表默认按文件分组并显示未完成事项，可切换到今天（含逾期）、全部或已完成。点开详情可读到引用的指令和分类对话，待验收事项会自动展开。

侧栏的“项目进展”按项目汇总未完成事项、完成比例和各状态数量。点项目卡片筛选列表，再点一次恢复全部。选中事项可查看详情、对话、子事项和可跳转的上下游依赖；窄窗点“返回项目进展”回到列表。

项目卡片统计每条事项自身的状态，父事项行也反映未完成子项的状态。读取清单时会查询关联的本机 Paseo 会话；Herdr 会话仅显示地址，事项状态按文件中的标记和依赖计算。

插件只读。它从 Docket 数据目录的 `config.json` 读取事项目录，监听顶层 Markdown 文件的变化，也可手动刷新。默认数据目录为 `~/.config/docket`，可用 `DOCKET_HOME` 指定。与 Herdr 面板共用数据时，给 Paseo 服务进程设置相同的环境变量。

从仓库的 `paseo/` 目录安装：

```sh
paseo plugin install "$PWD"
```

从 Git 的 `:paseo` 子目录安装时，宿主直接加载仓库里的 `server/generated/core.js`。修改 `mods/docket/` 中的共用逻辑后，在完整仓库的 `paseo/` 目录运行 `bun run build`，将更新的产物一起提交。本机开发时可用 `bun install` 安装类型依赖，运行 `bun run typecheck` 检查类型，并用 `paseo plugin reload docket` 重载插件。

卸载命令为 `paseo plugin remove docket`。
