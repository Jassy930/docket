import { expect, test } from "bun:test";
import { selectItem, checkAction } from "../bin/item.js";
import { lastActivity, itemViews, projectJump, parse, toggle, remove, add, addChild, moveItem, treeContext, treeShape, archive, addComment, resolveComments, addPromptLine, depGraph, reach, keyOf, effectiveStates, unmetDeps, subProgress, progressState, ymd, isDue, dueLabel, parseFile, slug, unflag, setAgent, acceptMany, acceptSnapshot } from "../todo.js";

const doc = "# 待办\n- [ ] 甲 @2030-11-26\n\n  - [x] 乙\n备注\n";

test("按文件筛选标题，整行相同须在项目内用 nth 定位", () => {
  const line = "  - [ ] 导出报表 #待验收";
  const items = [...parseFile("项目-A.md", "- [ ] 一期\n" + line),
    ...parseFile("B.md", ["- [ ] 二期", line, line, "  - [x] 导出日志", "    > 检查日期"].join("\n"))];
  expect(selectItem(items, { title: "报表", space: "项目 A" })).toBe(items[1]);
  expect(selectItem(items, { title: "日志", space: "B" })).toBe(items[5]);
  expect(() => selectItem(items, { title: "检查日期" })).toThrow("找不到");
  expect(() => selectItem(items, { title: "待验收" })).toThrow("找不到");
  expect(() => selectItem(items, { title: "报表" })).toThrow("--nth 1　--space B");
  expect(() => selectItem(items, { line })).toThrow("--space");
  expect(selectItem(items, { line, nth: 0, space: "B" })).toBe(items[3]);
  expect(selectItem(items, { line, nth: 1 })).toBe(items[4]);
  expect(() => selectItem(items, { line, nth: 2 })).toThrow("找不到");
});

test("item 只允许通过或打回未完成的待验收事项，确认要求待确认，评论不限状态", () => {
  const [review, doneReview, confirm, doneConfirm, plain] = parse([
    "- [ ] A #待验收", "- [x] B #待验收", "- [ ] C #待确认", "- [x] D #待确认", "- [ ] E",
  ].join("\n"));
  for (const cmd of ["accept", "reject"]) {
    expect(() => checkAction(cmd, review)).not.toThrow();
    for (const item of [doneReview, confirm, plain]) expect(() => checkAction(cmd, item)).toThrow("#待验收");
  }
  for (const item of [confirm, doneConfirm]) expect(() => checkAction("confirm", item)).not.toThrow();
  expect(() => checkAction("confirm", review)).toThrow("#待确认");
  for (const item of [review, doneReview, confirm, doneConfirm, plain]) expect(() => checkAction("comment", item)).not.toThrow();
});

test("parse 只取事项行", () => {
  const base = { nth: 0, agent: null, flags: [], group: null, status: null, detail: "", prompt: "", tags: [], doneAt: null, parent: null, id: null, deps: [], thread: [], comments: [], attachments: [] };
  expect(parse(doc)).toEqual([
    { ...base, line: "- [ ] 甲 @2030-11-26", indent: 0, done: false, title: "甲", due: "2030-11-26" },
    { ...base, line: "  - [x] 乙", indent: 2, done: true, title: "乙", due: null, parent: "甲" },
  ]);
  expect(parse(null)).toEqual([]);
});

test("toggle / remove 按行内容定位，其他行不动", () => {
  expect(toggle(doc, "- [ ] 甲 @2030-11-26")).toBe(doc.replace("- [ ] 甲", "- [x] 甲"));
  expect(toggle(doc, "  - [x] 乙")).toBe(doc.replace("[x] 乙", "[ ] 乙"));
  expect(remove(doc, "  - [x] 乙")).toBe("# 待办\n- [ ] 甲 @2030-11-26\n\n备注\n");
  // 删父事项连同子事项，空行和后面的行不动
  const tree = "- [ ] 父\n  - [ ] 子1\n    - [ ] 孙\n  - [ ] 子2\n- [ ] 兄\n";
  expect(remove(tree, "- [ ] 父")).toBe("- [ ] 兄\n");
  expect(remove(tree, "  - [ ] 子1")).toBe("- [ ] 父\n  - [ ] 子2\n- [ ] 兄\n");
  expect(toggle(doc, "不存在")).toBe(doc);
});

test("add 补换行，空文件也能加", () => {
  expect(add(null, "丙")).toBe("- [ ] 丙\n");
  expect(add("x", "丙")).toBe("x\n- [ ] 丙\n");
  expect(add(doc, "丙")).toBe(doc + "- [ ] 丙\n");
});

test("事项树新增子项放在父事项的完整子树后，标签按界面语言保存", () => {
  const text = "- [ ] 父\n  现状\n  > 任务说明\n  - [ ] 子\n    子详情\n- [ ] 兄\n";
  expect(addChild(text, "- [ ] 父", 0, "新拆分 #待验收")).toBe(
    "- [ ] 父\n  现状\n  > 任务说明\n  - [ ] 子\n    子详情\n  - [ ] 新拆分 #待验收\n- [ ] 兄\n");
  expect(addChild(text, "missing", 0, "找不到")).toBe(text);
  expect(addChild(text, "- [ ] 父", 0, "   ")).toBe(text);
  const en = addChild("- [ ] Parent", "- [ ] Parent", 0, "Review #待验收", "en");
  expect(en).toBe("- [ ] Parent\n  - [ ] Review #to-accept");
});

test("事项树调整缩进和同级顺序时保留整块详情、prompt、标签和 agent", () => {
  const text = [
    "- [ ] 父 id:p", "  > 父指令", "  - [ ] 子 agent:worker #介入", "    子详情", "    - [x] 孙 done:2030-01-01",
    "  - [ ] 另一个子", "- [ ] 兄", "  - [ ] 兄的子", "    > 子指令", "",
  ].join("\n");
  const items = parse(text);
  expect(treeContext(items, 1)).toMatchObject({ parent: { title: "父" }, next: { title: "另一个子" } });
  expect(moveItem(text, "  - [ ] 另一个子", 0, "up")).toBe([
    "- [ ] 父 id:p", "  > 父指令", "  - [ ] 另一个子", "  - [ ] 子 agent:worker #介入", "    子详情", "    - [x] 孙 done:2030-01-01",
    "- [ ] 兄", "  - [ ] 兄的子", "    > 子指令", "",
  ].join("\n"));
  const out = moveItem(text, "  - [ ] 子 agent:worker #介入", 0, "out");
  expect(out).toBe([
    "- [ ] 父 id:p", "  > 父指令", "  - [ ] 另一个子", "- [ ] 子 agent:worker #介入", "  子详情", "  - [x] 孙 done:2030-01-01",
    "- [ ] 兄", "  - [ ] 兄的子", "    > 子指令", "",
  ].join("\n"));
  expect(parse(out).map((it) => [it.title, it.parent])).toEqual([
    ["父", null], ["另一个子", "父"], ["子", null], ["孙", "子"], ["兄", null], ["兄的子", "兄"],
  ]);
  expect(moveItem(text, "- [ ] 兄", 0, "in")).toContain("  - [ ] 兄\n    - [ ] 兄的子\n      > 子指令");
  expect(moveItem(text, "  - [ ] 子 agent:worker #介入", 0, "in")).toBe(text); // 没有前一个同级项
  expect(moveItem(text, "- [ ] 父 id:p", 0, "out")).toBe(text);
});

test("事项树把缩进事项转换成可渲染的父子分叉", () => {
  const items = parse("- [ ] A\n  - [ ] A1\n    - [ ] A1a\n  - [ ] A2\n- [ ] B");
  const shape = treeShape(items);
  expect(shape.roots).toEqual([0, 4]);
  expect(shape.children.get(0)).toEqual([1, 3]);
  expect(shape.children.get(1)).toEqual([2]);
});

test("@日期：取出 due，标题里去掉；邮箱之类不算", () => {
  const [a, b] = parse("- [ ] 写初稿 @2030-11-26 #文档\n- [ ] 发给 a@2030-11-26.com");
  expect([a.title, a.due, a.tags]).toEqual(["写初稿", "2030-11-26", ["文档"]]);
  expect(parse("- [ ] 校对 #7 图注 #调研")[0]).toMatchObject({ title: "校对 #7 图注", tags: ["调研"] });
  expect(b.due).toBe(null);
});

test("ymd / isDue / dueLabel", () => {
  expect(ymd(new Date(2030, 0, 5, 23, 59))).toBe("2030-01-05");
  const today = "2030-11-25";
  const [over, now, later, done, none] = parse(
    "- [ ] a @2030-11-23\n- [ ] b @2030-11-25\n- [ ] c @2030-11-26\n- [x] d @2030-11-01\n- [ ] e");
  expect([over, now, later, done, none].map((it) => isDue(it, today))).toEqual([true, true, false, false, false]);
  expect(dueLabel("2030-11-23", today)).toEqual({ text: "逾期 2 天", level: "overdue" });
  expect(dueLabel("2030-11-25", today)).toEqual({ text: "今天", level: "today" });
  expect(dueLabel("2030-11-26", today)).toEqual({ text: "明天", level: null });
  expect(dueLabel("2030-12-24", today)).toEqual({ text: "12-24", level: null });
  expect(dueLabel("2031-01-01", "2030-12-31").text).toBe("明天");
});

test("项目文件名统一替换空白与文件名分隔符，保留中文", () => {
  expect(slug('  图 库/\\:*?"<>| 样例  ')).toBe("图-库-样例");
  expect(parseFile("_inbox.md", "- [ ] 草稿")[0].group).toBeNull();
});

test("同内容的行按 nth 定位", () => {
  const t = "- [ ] A\n  - [ ] 写测试\n- [ ] B\n  - [ ] 写测试\n";
  const items = parse(t);
  expect(items.map((it) => it.nth)).toEqual([0, 0, 0, 1]);
  expect(toggle(t, "  - [ ] 写测试", 1)).toBe("- [ ] A\n  - [ ] 写测试\n- [ ] B\n  - [x] 写测试\n");
  expect(toggle(t, "  - [ ] 写测试", 2)).toBe(t); // 不存在第三处
});

test("agent:、状态标签：解析、去标签、写 agent", () => {
  const line = "  - [ ] 选择封面 #待确认 #x agent:demo-worker @2030-11-30";
  const [it] = parse(line, "sample-cover");
  expect([it.title, it.agent, it.group, it.due, it.flags, it.indent])
    .toEqual(["选择封面", "demo-worker", "sample-cover", "2030-11-30", ["待确认"], 2]);
  expect(it.tags).toEqual(["x"]);
  expect(unflag(line, line, 0, "待确认")).toBe("  - [ ] 选择封面 #x agent:demo-worker @2030-11-30");
  expect(unflag("- [ ] a #介入", "- [ ] a #介入", 0, "介入")).toBe("- [ ] a");
  expect(parse("- [ ] a #介入x")[0].flags).toEqual([]); // 只认完整标签
  const similar = "- [ ] 调试 subagent:foo\tagent:t1";
  expect(setAgent(similar, similar, 0, "t2")).toBe("- [ ] 调试 subagent:foo\tagent:t2");
  expect(setAgent("- [ ] a", "- [ ] a", 0, "demo-next")).toBe("- [ ] a agent:demo-next");
  expect(setAgent("- [ ] a agent:demo-next #x", "- [ ] a agent:demo-next #x", 0, "demo-last")).toBe("- [ ] a agent:demo-last #x");
});

test("文件内的顶层事项和子事项共享 group", () => {
  const t = "# x\n- [ ] A\n  - [ ] A1\n\n- [ ] B\n  - [ ] B1\n";
  expect(parse(t, "demo").map((it) => it.group)).toEqual(Array(4).fill("demo"));
});

test("detail：事项下缩进更深的非事项行；子事项不算；删除时一起删", () => {
  const t = "# x\n- [ ] 父\n  第一行详情\n    第二行详情\n  - [ ] 子\n    子的详情\n  父的？不，子之后的续行归子\n不缩进的备注\n- [ ] 无详情\n\n  空行后的缩进不算\n";
  expect(parse(t).map((it) => [it.title, it.detail])).toEqual([
    ["父", "第一行详情\n第二行详情"],
    ["子", "子的详情"],
    ["无详情", ""],
  ]);
  // 子事项的续行缩进不比子事项深时，既不算子的也不算父的
  expect(parse("- [ ] 父\n  - [ ] 子\n  同级文字\n")[1].detail).toBe("");
  expect(remove("- [ ] A\n  详情\n- [ ] B\n", "- [ ] A")).toBe("- [ ] B\n");
});

test("prompt：事项下缩进的 > 行；和详情分开；删除时一起删", () => {
  const t = "- [ ] 校对 #7\n  等目录排好再校对。\n  > 目标：校对三章。\n  >范围：只读。\n  补充说明\n- [ ] 下一条\n";
  const [a, b] = parse(t);
  expect([a.detail, a.prompt]).toEqual(["等目录排好再校对。\n补充说明", "目标：校对三章。\n范围：只读。"]);
  expect(b.prompt).toBe("");
  expect(parse("> 顶格引用不算\n- [ ] x\n> 也不算\n")[0].prompt).toBe("");
  expect(remove(t, "- [ ] 校对 #7")).toBe("- [ ] 下一条\n");
});

test("toggle 记完成日期；archive 按完成日期移走顶层已完成块", () => {
  expect(toggle("- [ ] a #x", "- [ ] a #x", 0, "2030-11-25")).toBe("- [x] a #x done:2030-11-25");
  expect(toggle("- [x] a #x done:2030-11-25", "- [x] a #x done:2030-11-25", 0, "2030-11-26")).toBe("- [ ] a #x");
  expect(parse("- [x] a done:2030-11-20")[0]).toMatchObject({ title: "a", doneAt: "2030-11-20" });

  const t = [
    "# 待办", "",
    "- [x] 旧 done:2030-10-30", "  旧的详情", "  > 旧的 prompt", "  - [x] 旧的子事项",
    "- [x] 新 done:2030-11-24",
    "- [x] 没日期",
    "- [ ] 没做完", "  - [x] 已完成的子事项 done:2030-10-01",
    "",
  ].join("\n");
  const r = archive(t, "2030-11-25", 3);
  expect(r.moved).toEqual({ "2030-10": "- [x] 旧 done:2030-10-30\n  旧的详情\n  > 旧的 prompt\n  - [x] 旧的子事项\n" });
  expect(r.text).toBe([
    "# 待办", "",
    "- [x] 新 done:2030-11-24",
    "- [x] 没日期 done:2030-11-25",
    "- [ ] 没做完", "  - [x] 已完成的子事项 done:2030-10-01",
    "",
  ].join("\n"));
  expect(archive(r.text, "2030-11-25", 3).text).toBe(r.text); // 再跑一次不变
  expect(Object.keys(archive(r.text, "2030-11-28", 3).moved)).toEqual(["2030-11"]);
});

test("parent、依赖、子事项进度、推进状态", () => {
  const items = parse("- [ ] A\n  - [ ] A1\n    - [x] A1a\n  - [ ] A2\n- [ ] B\n");
  expect(items.map((it) => it.parent)).toEqual([null, "A", "A1", "A", null]);
  expect(subProgress(items, 0)).toEqual({ done: 1, total: 3 });
  expect(subProgress(items, 4)).toEqual({ done: 0, total: 0 });

  const t = "- [x] 方案 id:plan\n- [ ] 实现 id:impl dep:plan\n- [ ] 上线 dep:impl,plan\n- [ ] 写错 dep:nope\n";
  const all = parse(t);
  expect(all[1]).toMatchObject({ title: "实现", id: "impl", deps: ["plan"] });
  expect(all[2].deps).toEqual(["impl", "plan"]);
  expect(unmetDeps(all, all[1])).toEqual([]);
  expect(unmetDeps(all, all[2])).toEqual(["impl"]);
  expect(unmetDeps(all, all[3])).toEqual(["nope"]);

  const [a, flagged] = parse("- [ ] a\n- [ ] b #介入\n");
  expect(progressState(a, null, [])).toBe("todo");
  expect(progressState(a, "working", [])).toBe("active");
  expect(progressState(a, "idle", [])).toBe("paused");
  expect(progressState(a, "blocked", [])).toBe("blocked");
  expect(progressState(a, "working", ["x"])).toBe("waiting");
  expect(progressState(flagged, "working", [])).toBe("blocked");
});

test("archive 保留含未勾选后代的整块，仍归档相邻的已完成块", () => {
  const pending = "- [x] 父 done:2030-11-01\n  - [x] 子\n\n    - [ ] 孙项\n      > 保留说明\n";
  const finished = "- [x] 另一项 done:2030-11-02\n  - [x] 已完成子项\n";
  expect(archive(pending + finished, "2030-11-25")).toEqual({
    text: pending,
    moved: { "2030-11": finished },
  });
});

test("archive 不归档还被依赖的事项", () => {
  const t = "- [x] 方案 id:plan done:2030-11-01\n- [x] 别的 done:2030-11-01\n- [ ] 实现 dep:plan\n";
  const r = archive(t, "2030-11-25", 3);
  expect(r.text).toBe("- [x] 方案 id:plan done:2030-11-01\n- [ ] 实现 dep:plan\n");
  expect(r.moved["2030-11"]).toBe("- [x] 别的 done:2030-11-01\n");
});

test("勾掉时去掉 #待验收；addPromptLine 加在子事项之前", () => {
  expect(toggle("- [ ] a #待验收 agent:demo-first", "- [ ] a #待验收 agent:demo-first", 0, "2030-11-25")).toBe("- [x] a agent:demo-first done:2030-11-25");
  const t = "- [ ] 父 #待验收\n  现状\n  > 原 prompt\n  - [ ] 子\n- [ ] 别的\n";
  const r = addPromptLine(t, "- [ ] 父 #待验收", 0, "验收意见：少了\n附录 数据");
  expect(r).toBe("- [ ] 父 #待验收\n  现状\n  > 原 prompt\n  > 验收意见：少了 附录 数据\n  - [ ] 子\n- [ ] 别的\n");
  expect(parse(r)[0].prompt).toBe("原 prompt\n验收意见：少了 附录 数据");
  expect(addPromptLine("- [ ] 子\n", "  - [ ] 子", 0, "x")).toBe("- [ ] 子\n"); // 找不到不改
  expect(addPromptLine("  - [ ] 子\n", "  - [ ] 子", 0, "x")).toBe("  - [ ] 子\n    > x\n");
});

test("依赖图、传递闭包防环、稳定 key、父事项聚合状态", () => {
  const t = [
    "- [ ] 主线",
    "  - [x] 实现 id:a",
    "  - [ ] 冒烟 id:b",
    "  - [ ] 手动跑 id:c dep:a,b",
    "  - [ ] 复测 dep:c",
    "- [ ] 顶层依赖子事项 dep:a",
    "- [ ] 环1 id:p dep:q",
    "- [ ] 环2 id:q dep:p",
    "- [ ] 自依赖 id:self dep:self,nope",
  ].join("\n");
  const items = parse(t, "x");
  const g = depGraph(items);
  expect(g.up[3]).toEqual([1, 2]);
  expect(g.down[1]).toEqual([3, 5]);
  expect([...reach(g.down, 1)].sort()).toEqual([3, 4, 5]);
  expect([...reach(g.up, 4)].sort()).toEqual([1, 2, 3]);
  expect([...reach(g.down, 6)]).toEqual([7]);   // 环不会死循环
  expect(g.up[8]).toEqual([]);                   // 自依赖和找不到的 id 不进图
  expect(keyOf(items[1])).toBe("id:a");
  expect(keyOf(items[4])).toBe("x|主线|复测");
  const own = ["todo", "done", "active", "waiting", "waiting", "todo", "todo", "todo", "todo"];
  expect(effectiveStates(items, own).slice(0, 2)).toEqual(["active", "done"]);
});

test("archive：子事项的 id 还被依赖时整块留下", () => {
  const t = "- [x] 父 done:2030-11-01\n  - [x] 子 id:chapter done:2030-11-01\n- [ ] 下游 dep:chapter\n";
  expect(archive(t, "2030-11-25", 3).text).toBe(t);
});

test("评论：记成待处理，leader 处理后改成已处理并回复；只动这条事项自己的行", () => {
  const t = "- [ ] 父\n  现状\n  > 原 prompt\n  - [ ] 子\n    > 用户评论（11-25，待处理）：子的评论\n";
  const a = addComment(t, "- [ ] 父", 0, "11-26", "范围缩小");
  expect(parse(a)[0].comments).toEqual([{ date: "11-26", done: false, text: "范围缩小" }]);
  expect(parse(a)[0].prompt).toBe("原 prompt\n用户评论（11-26，待处理）：范围缩小");
  const b = resolveComments(a, "- [ ] 父", 0, "11-26", "已拆出 附表");
  const [p, c] = parse(b);
  expect(p.comments[0].done).toBe(true);
  expect(p.thread.map((x) => x.kind)).toEqual(["用户评论", "回复"]);
  expect(p.thread[1]).toEqual({ kind: "回复", meta: "11-26，leader", text: "已拆出 附表" });
  expect(c.comments[0].done).toBe(false); // 子事项的评论不动
  expect(resolveComments(a, "- [ ] 父", 0, "11-26", "")).toBe(a.replace("，待处理）：范围缩小", "，已处理）：范围缩小"));
  expect(parse("- [ ] x\n  > 决定（11-26，用户）：选 1\n")[0].thread[0].kind).toBe("决定");
});

test("活动日期取本事项的最新记录和会话时间，兼容双语和跨年月日", () => {
  const today = "2030-01-02";
  const ms = date => Date.parse(date + "T00:00:00");
  const [item, child] = parse([
    "- [x] 初稿 @2030-02-04 done:2029-12-28",
    "  结论（12-30）：已交付",
    "  > 进展（12-31）：预计在 2030-02-01 收稿",
    "  > Review feedback (2030-01-01): Revise page one",
    "  > 附图（2030-01-02，校对）：样张 · demo.png",
    "  - [ ] 复核 @2030-01-02",
    "    > 在 2030-01-02 开始前确认范围",
  ].join("\n"));
  expect(lastActivity(item, today)).toBe(ms(today));
  expect(lastActivity({ ...item, attachments: [] }, today)).toBe(ms("2030-01-01"));
  expect(lastActivity({ ...item, prompt: "", attachments: [] }, today)).toBe(ms("2029-12-30"));
  expect(lastActivity(child, today)).toBe(0);
  expect(lastActivity(child, today, ms(today) + 1030)).toBe(ms(today) + 1030);
});

test("待处理跨项目按六种紧急程度排序，排除已完成、已回复和普通事项", () => {
  const items = [...parseFile("A.md", [
    "- [ ] 到期 @2030-01-02", "- [ ] 评论", "  > User comment (2030-01-01, pending): Check",
    "- [ ] 验收 #待验收", "- [ ] 其他 #文档", "- [x] 完成 #介入 @2029-12-01",
  ].join("\n")), ...parseFile("B.md", [
    "- [ ] 逾期 #待确认 @2030-01-01", "- [ ] 拍板 #介入 #待验收",
    "  - [ ] 确认 #to-confirm", "- [ ] 已回复", "  > 用户评论（2030-01-02，已处理）：检查过了",
  ].join("\n"))];
  expect(itemViews(items, "2030-01-02").pending.map(i => items[i].title))
    .toEqual(["逾期", "拍板", "确认", "验收", "评论", "到期"]);
});

test("最近包含今天和前两日，跨文件排序，Herdr 可补入会话活动", () => {
  const items = [...parseFile("A.md", "- [ ] 边界\n  > 进展（12-31）：已收到\n- [ ] 旧\n  > 决定（12-30，用户）：同意"),
    ...parseFile("B.md", "- [x] 今日 done:2030-01-02\n- [ ] 昨天\n  > Reply (2030-01-01, leader): Ready\n- [ ] 会话 agent:demo")];
  expect(itemViews(items, "2030-01-02").recent).toEqual([2, 3, 0]);
  const statusMs = Date.parse("2030-01-02T10:30:00");
  expect(itemViews(items, "2030-01-02", addr => addr === "demo" ? statusMs : 0).recent).toEqual([4, 2, 3, 0]);
});

test("项目保留各文件和缩进，将已完成行放入本组的折叠区", () => {
  const items = [...parseFile("A.md", "- [x] 旧\n- [ ] 父\n  - [ ] 子\n  - [x] 已完成子项"),
    ...parseFile("_inbox.md", "- [x] 归档前")];
  expect(itemViews(items, "2030-01-02").project).toEqual([
    { file: "A.md", open: [1, 2], done: [0, 3] }, { file: "_inbox.md", open: [], done: [4] },
  ]);
  expect(items[2].indent).toBe(2);
});

test("从清单定位进展事项，保留全部项目、切换冲突筛选，忽略已移走的 key", () => {
  const items = [...parseFile("A.md", "- [ ] 样张\n- [ ] 样张"), ...parseFile("_inbox.md", "- [x] 校样")];
  const key = keyOf(items[1]);
  expect(projectJump(items, key, undefined)).toEqual({ index: 1, selected: key, projectPick: undefined });
  expect(projectJump(items, key, "B").projectPick).toBe("A");
  expect(projectJump(items, keyOf(items[2]), "A").projectPick).toBeNull();
  expect(projectJump(items, "已移走", "B")).toBeNull();
});

const snap = (text, pick = () => true) => acceptSnapshot(parseFile("示例.md", text)).filter(pick);
const accept = (text, snapshot) => acceptMany(text, "示例.md", snapshot, "2030-02-03");

test("批量验收按首击快照勾选：子事项照勾、不连带父项，快照后的变化不扩大范围", () => {
  const before = [
    "- [ ] 父项",
    "  > 说明",
    "  - [ ] 子项 #待验收 agent:t1",
    "- [ ] 父项带标签 #待验收",
    "  - [ ] 子项不带",
    "- [ ] 稍后去标签 #待验收",
    "- [ ] 稍后删除 #待验收",
    "- [x] 已完成 #待验收 done:2030-01-01",
  ].join("\n");
  const after = before.replace("稍后去标签 #待验收", "稍后去标签").replace("- [ ] 稍后删除 #待验收\n", "") + "\n- [ ] 快照后新增 #待验收";
  const { text, titles, skipped } = accept(after, snap(before));
  expect(titles).toEqual(["子项", "父项带标签"]);
  expect(skipped).toBe(2); // 去标签改了整行、删除项不在了，都认不出
  expect(text).toBe([
    "- [ ] 父项",
    "  > 说明",
    "  - [x] 子项 agent:t1 done:2030-02-03",
    "- [x] 父项带标签 done:2030-02-03",
    "  - [ ] 子项不带",
    "- [ ] 稍后去标签",
    "- [x] 已完成 #待验收 done:2030-01-01",
    "- [ ] 快照后新增 #待验收",
  ].join("\n"));
  expect(accept(before, [])).toEqual({ text: before, titles: [], skipped: 0 });
});

test("批量验收遇到同名插入或重排就放弃整组，完全相同的行照常勾选", () => {
  const one = "- [ ] 回归 #待验收 agent:t1";
  const inserted = ["- [ ] 回归 #待验收 agent:t2", one].join("\n");
  expect(accept(inserted, snap(one))).toEqual({ text: inserted, titles: [], skipped: 1 });

  const pair = ["- [ ] 回归 #待验收 agent:t1", "- [ ] 回归 #待验收 agent:t2"].join("\n");
  const swapped = pair.split("\n").reverse().join("\n");
  expect(accept(swapped, snap(pair))).toEqual({ text: swapped, titles: [], skipped: 2 });

  const same = ["- [ ] 重复 #待验收", "- [ ] 普通", "- [ ] 重复 #待验收"].join("\n");
  const second = snap(same, (s) => s.occurrence === 1);
  expect(accept(same, second).text).toBe(["- [ ] 重复 #待验收", "- [ ] 普通", "- [x] 重复 done:2030-02-03"].join("\n"));
  expect(accept(same, snap(same)).titles).toEqual(["重复", "重复"]);

  const withId = "- [ ] 带编号 id:x1 #待验收";
  expect(accept("- [ ] 新插入\n" + withId, snap(withId)).titles).toEqual(["带编号"]);
});

test("批量验收不把含 | 的标题和同名第二项混为一项", () => {
  const text = ["- [ ] 回归", "- [ ] 回归 #待验收", "- [ ] 回归|1 #待验收"].join("\n");
  const { text: out, titles } = accept(text, snap(text, (s) => s.title === "回归|1"));
  expect(titles).toEqual(["回归|1"]);
  expect(out).toBe(["- [ ] 回归", "- [ ] 回归 #待验收", "- [x] 回归|1 done:2030-02-03"].join("\n"));
});

test("勾选只看行首复选框，标题里的 [x] / [X] 不算已完成", () => {
  const a = "- [ ] 演示 [x] 勾选 #待验收", b = "- [ ] 补文档 [X] #待验收";
  expect(toggle(a, a, 0, "2030-02-03")).toBe("- [x] 演示 [x] 勾选 done:2030-02-03");
  expect(toggle("- [x] 演示 [x] done:2030-02-03", "- [x] 演示 [x] done:2030-02-03")).toBe("- [ ] 演示 [x]");
  const text = [a, b, "- [ ] 补文档"].join("\n");
  const { text: out, titles } = accept(text, snap(text));
  expect(titles).toEqual(["演示 [x] 勾选", "补文档 [X]"]);
  expect(out).toBe(["- [x] 演示 [x] 勾选 done:2030-02-03", "- [x] 补文档 [X] done:2030-02-03", "- [ ] 补文档"].join("\n"));
});

test("批量验收不跨同名父项勾子项：父项有 id 按 id 归属，没有 id 按祖先原行，归属变了就跳过", () => {
  const before = ["- [ ] 发布 id:mac", "  - [ ] 回归 #待验收", "- [ ] 发布 id:linux", "  - [ ] 回归"].join("\n");
  const moved = ["- [ ] 发布 id:linux", "  - [ ] 回归 #待验收", "- [ ] 发布 id:mac", "  - [ ] 回归"].join("\n");
  expect(accept(moved, snap(before))).toEqual({ text: moved, titles: [], skipped: 1 });
  const reparented = ["- [ ] 发布 id:mac", "- [ ] 发布 id:linux", "  - [ ] 回归", "  - [ ] 回归 #待验收"].join("\n");
  expect(accept(reparented, snap(before))).toEqual({ text: reparented, titles: [], skipped: 1 });
  // 同一父项换了位置，归属不变，照常勾选。
  const reordered = ["- [ ] 发布 id:linux", "  - [ ] 回归", "- [ ] 发布 id:mac", "  - [ ] 回归 #待验收"].join("\n");
  expect(accept(reordered, snap(before)).text).toBe(reordered.replace("回归 #待验收", `回归 done:2030-02-03`).replace("- [ ] 回归 done", "- [x] 回归 done"));

  const plain = ["- [ ] 发布 mac", "  - [ ] 回归 #待验收", "- [ ] 发布 linux", "  - [ ] 回归"].join("\n");
  const swapped = ["- [ ] 发布 linux", "  - [ ] 回归 #待验收", "- [ ] 发布 mac", "  - [ ] 回归"].join("\n");
  expect(accept(swapped, snap(plain))).toEqual({ text: swapped, titles: [], skipped: 1 });
  const twins = ["- [ ] 发布", "  - [ ] 回归 #待验收", "- [ ] 发布", "  - [ ] 回归"].join("\n");
  const twinsSwapped = ["- [ ] 发布", "  - [ ] 回归", "- [ ] 发布", "  - [ ] 回归 #待验收"].join("\n");
  expect(accept(twinsSwapped, snap(twins))).toEqual({ text: twinsSwapped, titles: [], skipped: 1 });
});

// 复核报告的例子：两个无 id、原行相同的父项，只靠详情区分。
const macLinux = ["- [ ] 发布", "  Mac 版", "  - [ ] 回归 #待验收", "- [ ] 发布", "  Linux 版"].join("\n");
const macLinuxMoved = ["- [ ] 发布", "  Mac 版", "- [ ] 发布", "  Linux 版", "  - [ ] 回归 #待验收"].join("\n");

test("同一归属对应多个相同父块时，子项挪到另一块下不会被勾", () => {
  expect(accept(macLinuxMoved, snap(macLinux))).toEqual({ text: macLinuxMoved, titles: [], skipped: 1 });
});

test("文件未变但有两个相同的无 id 父块时，这类子项跳过、其他项照常勾", () => {
  const text = ["- [ ] 发布", "  - [ ] 回归 #待验收", "- [ ] 发布", "  - [ ] 打包 #待验收",
    "- [ ] 独立项 #待验收", "- [ ] 收尾", "  - [ ] 归档 #待验收"].join("\n");
  const { text: out, titles, skipped } = accept(text, snap(text));
  expect(titles).toEqual(["独立项", "归档"]);
  expect(skipped).toBe(2);
  expect(out).toBe(text.replace("独立项 #待验收", "独立项 done:2030-02-03").replace("- [ ] 独立项", "- [x] 独立项")
    .replace("  - [ ] 归档 #待验收", "  - [x] 归档 done:2030-02-03"));
});
