---
name: herdr-todo
description: 在 Herdr 里记待办、查看或整理事项时使用。用户说“你来负责这个项目”“你是这个 space 的 leader”，或会话收到带 hc from= 的汇报、面板确认、拍板、评论、打回或验收通知时，读 roles/leader.md 的“上岗清单”。
metadata:
  version: "{{VERSION}}"
---

# Herdr 事项清单

用户任命你负责项目、收到 `<hc from=…>` 执行汇报或面板事件时，先读 `{{SKILL_DIR}}/roles/leader.md` 的“上岗清单”。新任 leader 按清单就位，已有负责会话从文件和会话列表恢复进度，再按消息所指章节处理。

先读 `{{TODO_FILE}}`。用户说“记一下”就追加一条未完成事项，说“还有哪些”就列出未完成项、截止日期和阻碍。面板和其他会话也会写这份文件，只改用户点到的行。

```markdown
- [ ] 编制索引 space:library id:index
  初稿已齐，可以校对。
  > 对照目录核对标题，列出缺少的条目。
  - [ ] 核对页码
- [ ] 导出手册 space:library dep:index
```

标题写一件事。下一行缩进写给用户看的详情，引用行写给执行会话的任务，子事项缩进两个空格。项目事项用 `space:` 关联，名字中的空格写成连字符。有实际期限再加 `@YYYY-MM-DD`。前置事项加唯一的 `id:`，依赖它的事项加 `dep:`，多个 ID 用逗号分隔。个人事项完成时写 `[x]` 和 `done:YYYY-MM-DD`。完成满三天且符合归档条件的顶层事项由面板连同子项移至同目录的 `archive/YYYY-MM.md`。

新增顶层事项追加到文件末尾；加子事项时，插到父事项整块（含详情、引用行和已有子事项）的末尾。不要拿别的项目的行当插入位置，也不要插在一条事项和它的详情之间：父子关系按缩进判断，插错位置的顶层行会把后面的子事项归到别的项目下。

调研事项可加 `{{TAG_research}}`，要中枢负责的事项加 `{{TAG_hub}}`。由负责会话和面板维护 `agent:`、`{{TAG_approval}}`（等用户允许派发）、`{{TAG_intervention}}`（需用户拍板）和 `{{TAG_acceptance}}`（等用户验收）。整理时保留已有指派和验收状态。

## 角色

项目 leader 拆解和跟进，联络员向用户讲清需要决定的问题，中枢跨项目协调。在角色会话的首条任务或上岗消息里给出 `{{SKILL_DIR}}/roles/` 下对应文件的完整路径（`leader.md`、`liaison.md`、`hub.md`）。执行会话从派发消息获取任务和标记规则，有负责会话时也会收到汇报方式。

用户验收通过后，负责会话重读已勾选的事项，按 `{{SKILL_DIR}}/roles/leader.md` 收尾并检查后续依赖。使用 hc 前先运行 `hc --skill`。

## 选 agent

按 `config.policy.guide` 选，未写就用 `defaultAgent`。
