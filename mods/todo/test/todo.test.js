import { expect, test } from "bun:test";
import { selectItem, checkAction } from "../bin/item.js";
import { parse, toggle, remove, add, archive, addComment, resolveComments, addPromptLine, depGraph, reach, keyOf, effectiveStates, unmetDeps, subProgress, progressState, ymd, isDue, dueLabel, findSpace, withSpace, unflag, setAgent } from "../todo.js";

const doc = "# 待办\n- [ ] 甲 @2030-11-26\n\n  - [x] 乙\n备注\n";

test("item 按标题唯一匹配，按所在或继承的 space 缩小范围；重名列整行和 nth", () => {
  const line = "  - [ ] 导出报表 #待验收";
  const items = parse(["- [ ] 一期 space:项目-A", line, "- [ ] 二期 space:B", line,
    "  - [x] 导出日志 space:C", "    > 用户评论（11-26，待处理）：检查日期"].join("\n"));
  expect(selectItem(items, { title: "报表", space: "项目 A" })).toBe(items[1]);
  expect(selectItem(items, { title: "日志", space: "C" })).toBe(items[4]);
  expect(() => selectItem(items, { title: "日志", space: "B" })).toThrow("找不到");
  expect(() => selectItem(items, { title: "检查日期" })).toThrow("找不到");
  expect(() => selectItem(items, { title: "待验收" })).toThrow("找不到");
  expect(() => selectItem(items, { title: "报表" })).toThrow(`${line}　--nth 0\n${line}　--nth 1`);
  expect(selectItem(items, { line, nth: 1 })).toBe(items[3]);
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
  const base = { nth: 0, space: null, agent: null, flags: [], group: null, detail: "", prompt: "", tags: [], doneAt: null, parent: null, id: null, deps: [], thread: [], comments: [] };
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

test("space:：解析、按 slug 查找、新增时默认带上", () => {
  const [a] = parse("- [ ] 修 bug space:sample-project @2030-11-26 #x");
  expect([a.title, a.space, a.due, a.tags]).toEqual(["修 bug", "sample-project", "2030-11-26", ["x"]]);
  const spaces = [{ id: "s1", name: "sample-project" }, { id: "s2", name: "my work" }];
  expect(findSpace(spaces, "my-work").id).toBe("s2");
  expect(findSpace(spaces, "gone")).toBe(null);
  expect(withSpace("买菜", "my work")).toBe("买菜 space:my-work");
  expect(withSpace("买菜 space:x", "my work")).toBe("买菜 space:x");
  expect(withSpace("买菜", null)).toBe("买菜");
  expect(parse("- [ ] " + withSpace("买菜", "my work"))[0].space).toBe("my-work");
});

test("同内容的行按 nth 定位", () => {
  const t = "- [ ] A\n  - [ ] 写测试\n- [ ] B\n  - [ ] 写测试\n";
  const items = parse(t);
  expect(items.map((it) => it.nth)).toEqual([0, 0, 0, 1]);
  expect(toggle(t, "  - [ ] 写测试", 1)).toBe("- [ ] A\n  - [ ] 写测试\n- [ ] B\n  - [x] 写测试\n");
  expect(toggle(t, "  - [ ] 写测试", 2)).toBe(t); // 不存在第三处
});

test("agent:、状态标签：解析、去标签、写 agent", () => {
  const line = "  - [ ] 选择封面 #待确认 #x space:sample-cover agent:demo-worker @2030-11-30";
  const [it] = parse(line);
  expect([it.title, it.agent, it.space, it.due, it.flags, it.indent])
    .toEqual(["选择封面", "demo-worker", "sample-cover", "2030-11-30", ["待确认"], 2]);
  expect(it.tags).toEqual(["x"]);
  expect(unflag(line, line, 0, "待确认")).toBe("  - [ ] 选择封面 #x space:sample-cover agent:demo-worker @2030-11-30");
  expect(unflag("- [ ] a #介入", "- [ ] a #介入", 0, "介入")).toBe("- [ ] a");
  expect(parse("- [ ] a #介入x")[0].flags).toEqual([]); // 只认完整标签
  expect(setAgent("- [ ] a", "- [ ] a", 0, "demo-next")).toBe("- [ ] a agent:demo-next");
  expect(setAgent("- [ ] a agent:demo-next #x", "- [ ] a agent:demo-next #x", 0, "demo-last")).toBe("- [ ] a agent:demo-last #x");
});

test("group：子事项跟着顶层事项的 space", () => {
  const t = "# x\n- [ ] A space:s1\n  - [ ] A1\n  - [ ] A2 space:s2\n\n- [ ] B\n  - [ ] B1 space:s1\n";
  expect(parse(t).map((it) => [it.title, it.group])).toEqual([
    ["A", "s1"], ["A1", "s1"], ["A2", "s1"], ["B", null], ["B1", null],
  ]);
});

test("detail：事项下缩进更深的非事项行；子事项不算；删除时一起删", () => {
  const t = "# x\n- [ ] 父 space:s\n  第一行详情\n    第二行详情\n  - [ ] 子\n    子的详情\n  父的？不，子之后的续行归子\n不缩进的备注\n- [ ] 无详情\n\n  空行后的缩进不算\n";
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
  const t = "- [ ] 校对 #7 space:sample-index\n  等目录排好再校对。\n  > 目标：校对三章。\n  >范围：只读。\n  补充说明\n- [ ] 下一条\n";
  const [a, b] = parse(t);
  expect([a.detail, a.prompt]).toEqual(["等目录排好再校对。\n补充说明", "目标：校对三章。\n范围：只读。"]);
  expect(b.prompt).toBe("");
  expect(parse("> 顶格引用不算\n- [ ] x\n> 也不算\n")[0].prompt).toBe("");
  expect(remove(t, "- [ ] 校对 #7 space:sample-index")).toBe("- [ ] 下一条\n");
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

  const t = "- [x] 方案 id:plan\n- [ ] 实现 id:impl dep:plan space:x\n- [ ] 上线 dep:impl,plan\n- [ ] 写错 dep:nope\n";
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
    "- [ ] 主线 space:x",
    "  - [x] 实现 id:a",
    "  - [ ] 冒烟 id:b",
    "  - [ ] 手动跑 id:c dep:a,b",
    "  - [ ] 复测 dep:c",
    "- [ ] 顶层依赖子事项 dep:a",
    "- [ ] 环1 id:p dep:q",
    "- [ ] 环2 id:q dep:p",
    "- [ ] 自依赖 id:self dep:self,nope",
  ].join("\n");
  const items = parse(t);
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
