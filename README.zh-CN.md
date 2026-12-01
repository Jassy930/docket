# herdr-todo

[English](README.md)

Herdr 的事项侧栏。一份 Markdown 清单就能记待办、把事项派给已安装的 agent，并在同一窗口查看和验收结果。点“进展”能看到哪些事项有前置依赖、哪些正在等你处理。

![Herdr 事项面板演示数据截图](preview.png)

## 核心概念

- **事项文件**。复选框行写标题，下一行缩进写给人看的详情，引用行写给执行会话的任务。事项可带日期、Herdr space、子项和依赖。也可以用自己的编辑器直接改。
- **负责会话**。项目 leader 拆解、派发和跟进。可选的联络员记录用户决定。项目没有 leader 时，可以由中枢接收汇报。执行会话从派发消息得到任务和汇报规则。给支持 skill 的 agent 装上 skill 后，平时说“记一下”也能入清单。
- **确认与验收**。需要确认的事项由你放行。执行会话交回结果后，你可以在面板点“通过”、写意见打回，或留下评论。回复和决定随事项保存。
- **自动清理**。侧栏启动和跨过零点时，默认关闭工作已完成且符合清理条件的受管 tab。在 `config.json` 中把 `policy.autoCleanup` 从默认的 `true` 改成 `false`，保存并重新加载侧栏后，日志只列出候选。

## 让 agent 安装

把仓库目录和下面这句话交给你的 agent。

> 请按仓库里的 mods/todo/SETUP.zh-CN.md 帮我安装 herdr-todo。先问我用哪种语言、事项放在哪里、要用哪些 agent。

引导会检查 Bun、Herdr 和 hc，读取本机可用的 agent，再按你的选择配置。权限默认沿用各 agent 的设置。真实冒烟测试会单独征求同意。如果面板已经装好，点击“未配置”下方的安装指令即可复制给 agent。[安装引导](mods/todo/SETUP.zh-CN.md)

## 卸载

按安装汇报找到个人布局，先备份布局文件并移除事项侧栏块。等侧栏消失后，再移除安装的 mod 文件夹，并用 `readlink` 核对后解除各个 skill 目录里本次建立的 `herdr-todo` 链接。要保留事项就先备份事项文件和旁边的 `archive/`，再移除数据目录（默认 `~/.config/herdr-todo`，可用 `HERDR_TODO_HOME` 指定）。自己放在数据目录外的事项文件和归档会留在原处。最后运行 `herdr-app status`，确认 `"errors": []`。[卸载步骤](mods/todo/SETUP.zh-CN.md#9-汇报与卸载说明)

[MIT 许可证](LICENSE)
