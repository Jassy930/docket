---
name: docket
description: 在 Herdr 里记待办、查看或整理事项时使用。用户说“你来负责这个项目”“你是这个 space 的 leader”，或会话收到带 hc from= 的汇报、面板确认、拍板、评论、打回或验收通知时，读 roles/leader.md 的“上岗清单”。
metadata:
  version: "{{VERSION}}"
---

# Herdr 事项清单

用户任命你负责项目、收到 `<hc from=…>` 执行汇报或面板事件时，先读 `{{SKILL_DIR}}/roles/leader.md` 的“上岗清单”。新任 leader 按清单就位，已有负责会话从文件和会话列表恢复进度，再按消息所指章节处理。

先读 `{{TODO_DIR}}/<本项目>.md`。文件名取 space 名，首尾去空白，把连续的空白或 `/\:*?"<>|` 换成一个连字符。项目外的事项读写 `{{TODO_DIR}}/_inbox.md`。用户说“记一下”就追加一条未完成事项，说“还有哪些”就列出未完成项、截止日期和阻碍。面板和其他会话也会写这份文件，只改用户点到的行。

```markdown
- [ ] 编制索引 id:library-index
  初稿已齐，可以校对。
  > 对照目录核对标题，列出缺少的条目。
  - [ ] 核对页码
- [ ] 导出手册 dep:library-index
```

标题写一件事。下一行缩进写给用户看的详情，引用行写给执行会话的任务，子事项缩进两个空格。有实际期限再加 `@YYYY-MM-DD`。前置事项的 `id:` 带项目前缀，在所有项目中保持唯一，依赖它的事项加 `dep:`，多个 ID 用逗号分隔。个人事项完成时写 `[x]` 和 `done:YYYY-MM-DD`。完成满三天且符合归档条件的顶层事项由面板连同子项移至 `{{TODO_DIR}}/archive/<项目>/YYYY-MM.md`。

新增顶层事项追加到本项目文件末尾，子事项插在父事项整块的末尾。只改本项目文件，换项目用 `bun '{{BIN}}/item.js' move "<整行>" --space "<原项目>" --to "<目标项目>"` 移动顶层事项。目标须为已有的 Herdr space 或 `_inbox`。

汇报时如需附图，在 Herdr 主机上运行 `bun '{{BIN}}/attach.js' "<事项当前整行>" --space "<项目>" [--nth N] "<图片路径>" ["说明"]`。

调研事项可加 `{{TAG_research}}`，要中枢负责的事项加 `{{TAG_hub}}`。由负责会话和面板维护 `agent:`、`{{TAG_approval}}`（等用户允许派发）、`{{TAG_intervention}}`（需用户拍板）和 `{{TAG_acceptance}}`（等用户验收）。整理时保留已有指派和验收状态。

## 角色

项目 leader 拆解和跟进，联络员向用户讲清需要决定的问题，中枢跨项目协调。在角色会话的首条任务或上岗消息里给出 `{{SKILL_DIR}}/roles/` 下对应文件的完整路径（`leader.md`、`liaison.md`、`hub.md`）。执行会话从派发消息获取任务和标记规则，有负责会话时也会收到汇报方式。

用户验收通过后，负责会话重读已勾选的事项，按 `{{SKILL_DIR}}/roles/leader.md` 收尾并检查后续依赖。使用 hc 前先运行 `hc --skill`。

## 选 agent

按 `config.policy.guide` 选，未写就用 `defaultAgent`。
