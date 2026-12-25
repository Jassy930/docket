import { expect, test } from "bun:test";
import { OVERVIEW, mapParents, overviewSource, overviewItems, projectOutline, sameSource, sourceContext, sourceSelection, taskContext } from "../map-source.js";
import { add, addChild, moveBranch, moveItem, parseFile, renameItem, subProgress, toggle, treeContext } from "../todo.js";
import { canDrop } from "../mindmap.js";

const files = new Map([
  ["robot.md", "- [ ] 相同 id:robot agent:robot-agent\n  - [ ] 子项\n"],
  ["office.md", "- [ ] 相同 agent:office-agent\n  - [ ] 子项\n- [ ] 相同 agent:office-agent\n"],
  ["other.md", "- [ ] 不显示\n"],
  ["_inbox.md", "- [ ] 未归属\n"],
]);
const groups = { "office.md": "办公日常运维" };

test("总览复用面板解析结果，反复刷新不改变原文缩进或污染项目缓存", () => {
  const source = new Map([["robot.md", files.get("robot.md")], ["office.md", files.get("office.md")]]);
  const cache = new Map([...source].map(([file, text]) => [file, parseFile(file, text)]));
  const before = JSON.stringify([...cache]);
  const reads = [];
  const fileItems = (file, text) => { reads.push([file, text]); return cache.get(file); };
  const expected = overviewItems(source, groups);
  expect(overviewItems(source, groups, { fileItems })).toEqual(expected);
  expect(overviewItems(source, groups, { fileItems })).toEqual(expected);
  expect(reads).toEqual([...source, ...source]);
  expect(JSON.stringify([...cache])).toBe(before);
});

test("新增项目自动成组，普通派发范围不变，创建项目负责人后可识别同源成员", () => {
  const file = "new.md", text = "- [ ] 计划 id:plan agent:parent\n  - [ ] 执行 id:work\n";
  const source = new Map([[file, text], ["empty.md", ""], ["_inbox.md", ""]]);
  const items = overviewItems(source), local = parseFile(file, text);
  expect(items.map(it => [it.title, it.indent])).toEqual([["new", 0], ["计划", 2], ["执行", 4]]);
  expect(items[0].virtual).toBe("file");
  expect(taskContext(text, local[1]).parents.map(it => it.title)).toEqual(["计划"]);
  expect(mapParents(text, local[1])).toEqual(["parent"]);
  expect(mapParents(text, local[0])).toEqual([]);
  const next = text + "- [ ] 统筹 id:" + items[0].ownerId + " agent:lead\n";
  expect(mapParents(next, local[0])).toEqual(["lead"]);
  expect(taskContext(next, parseFile(file, next)[2]).children.map(it => it.id)).toEqual(["plan", "work"]);
});

test("设置项目别名后仍可跨项目挂接，目标 ID 重复则回到原项目", () => {
  const config = { "robot.md": "机器人", "office.md": { title: "办公", sections: [
    { path: ["Transfer"], under: "capture", ids: ["send"] },
  ] } };
  const source = new Map([["office.md", "- [ ] 传输 id:send"], ["robot.md", "- [ ] 数采 id:capture"]]);
  expect(overviewItems(source, config).map(it => it.title)).toEqual(["办公", "机器人", "数采", "Transfer", "传输"]);
  source.set("office.md", "- [ ] 传输 id:send\n- [ ] 同名目标 id:capture");
  const items = overviewItems(source, config);
  expect(items.map(it => it.title)).toEqual(["办公", "Transfer", "传输", "同名目标", "机器人", "数采"]);
});

test("项目图和列表复用全局分类，过滤完成项仍保留层级，操作定位原文", () => {
  const text = "- [ ] B id:b\n- [ ] A id:a\n  - [x] 完成\n- [ ] 同名\n- [ ] 同名\n";
  const groups = { "office.md": { title: "办公", sections: [
    { path: ["A", "下级"], ids: ["a"] }, { path: ["B"], ids: ["b"] },
  ] } };
  const source = parseFile("office.md", text), projected = overviewItems(new Map([["office.md", text]]), groups);
  const m = { file: "office.md", text, items: projected };
  const a = projected.findIndex(it => it.id === "a");
  expect(sourceContext(m, a).index).toBe(1);
  expect(sourceContext(m, 1).index).toBe(-1);
  expect(sourceContext(m, -1).file).toBe("office.md");
  expect(sourceSelection(projected, "office.md", text, 1)).toBe(a);
  const shown = projectOutline("office.md", text, groups, source.filter(it => !it.done));
  expect(shown.map(it => [it.title, it.indent])).toEqual([
    ["A", 0], ["下级", 2], ["A", 4], ["B", 0], ["B", 2], ["同名", 0], ["同名", 0],
  ]);
  expect(shown.filter(it => !it.virtual).map(it => [it.line, it.nth])).toEqual([source[1], source[0], source[3], source[4]].map(it => [it.line, it.nth]));
  expect(projectOutline("office.md", text, groups, [source[2]]).map(it => it.title)).toEqual(["A", "下级", "完成"]);
  expect(parseFile("office.md", toggle(text, source[1].line, 0))[1].done).toBe(true);
});

test("派发普通事项只取原子树，分类负责事项取同源成员，跨项目挂接不混入范围", () => {
  const groups = { "office.md": { title: "办公", sections: [
    { path: ["采集"], ids: ["job"], under: "capture" }, { path: ["费用"], ids: ["cost"] },
  ] } };
  let text = "- [ ] 成员 id:job agent:worker\n  - [ ] 子项\n- [ ] 费用 id:cost\n";
  const node = overviewItems(new Map([["office.md", text]]), groups)[1];
  text += "- [ ] 协调 id:" + node.ownerId + " agent:owner\n";
  const items = parseFile("office.md", text);
  expect(taskContext(text, items[0], groups).children.map(it => it.title)).toEqual(["子项"]);
  const context = taskContext(text, items[3], groups);
  expect(context.parents.map(it => it.title)).toEqual(["办公"]);
  expect(context.children.map(it => it.title)).toEqual(["成员", "子项"]);
  expect(context.children.every(it => it.file === "office.md")).toBe(true);
  expect(taskContext("- [ ] 其他", items[3], groups)).toBe(null);
});

test("分类负责人留在源文件顶层，跨项目展示、目标回落和单项目图共用同一会话", () => {
  const config = { "office.md": { title: "Office", sections: [
    { path: ["Collect"], ids: ["job"], under: "capture" },
  ] } };
  const source = new Map([["robot.md", "- [ ] Capture id:capture agent:other"], ["office.md", "- [ ] Job id:job\n"]]);
  const group = overviewItems(source, config).find(it => it.title === "Collect");
  const text = source.get("office.md") + "- [ ] Owner id:" + group.ownerId + " agent:assigned\n";
  source.set("office.md", text);
  const local = parseFile("office.md", text);
  expect(canDrop(local, 1, 0)).toBe(false);
  expect(mapParents(text, local[0], config)).toEqual(["assigned"]);
  expect(mapParents(text, local[1], config)).toEqual([]);
  for (const withTarget of [true, false]) {
    if (!withTarget) source.delete("robot.md");
    const items = overviewItems(source, config);
    expect(items.find(x => x.title === "Collect").owner.agent).toBe("assigned");
    expect(canDrop(items, items.findIndex(x => x.title === "Owner"), items.findIndex(x => x.id === "job"))).toBe(false);
  }
});
const map = () => {
  const text = overviewSource(files, ["robot.md", "office.md"]);
  return { file: OVERVIEW, text, items: overviewItems(text, groups) };
};

test("全局展示保留来源、原文与归档边界，筛选不漏掉未归属事项", () => {
  const m = map();
  expect([...m.text.keys()]).toEqual(["robot.md", "office.md", "_inbox.md"]);
  expect(overviewSource(files).size).toBe(4);
  expect(m.items.map(it => [it.title, it.indent, it.group])).toEqual([
    ["robot", 0, "robot"], ["相同", 2, "robot"], ["子项", 4, "robot"], ["办公日常运维", 0, "office"],
    ["相同", 2, "office"], ["子项", 4, "office"], ["相同", 2, "office"], ["_inbox", 0, null], ["未归属", 2, null],
  ]);
  expect(m.text.get("office.md")).toBe(files.get("office.md"));
  expect(m.items[4]).toMatchObject({ line: "- [ ] 相同 agent:office-agent", nth: 0, sourceIndent: 0, agent: "office-agent" });
  expect(m.items[6].nth).toBe(1);
  expect(treeContext(sourceContext(m, 4).items, 0)).toEqual({ parent: undefined, grandparent: undefined, previous: undefined, next: expect.any(Object) });
});

test("同名节点和虚拟分组的操作始终使用原文件序号，只回写被选中的文件", () => {
  const m = map(), source = sourceContext(m, 6), item = source.items[source.index];
  expect(source).toMatchObject({ file: "office.md", index: 2, text: files.get("office.md") });
  const next = renameItem(source.text, item, "改名");
  const updated = new Map(m.text).set(source.file, next), items = overviewItems(updated, groups);
  expect(sourceSelection(items, source.file, next, 2)).toBe(6);
  expect(updated.get("robot.md")).toBe(files.get("robot.md"));
  expect(parseFile(source.file, next).map(it => it.title)).toEqual(["相同", "子项", "改名"]);
  expect(toggle(source.text, item.line, item.nth)).toContain("- [x] 相同 agent:office-agent");
  const virtual = sourceContext(m, 3);
  expect(virtual.index).toBe(-1);
  expect(parseFile(virtual.file, add(virtual.text, "办公新增")).at(-1).indent).toBe(0);
  const parent = sourceContext(m, 4);
  expect(parseFile(parent.file, addChild(parent.text, parent.items[0].line, 0, "新子项"))[2].indent).toBe(2);
  expect(sourceContext(m, -1).file).toBe("_inbox.md");
});

test("全局移动保留归属，禁止移动虚拟分组、跨文件或移入自己的后代", () => {
  const m = map();
  expect(canDrop(m.items, 1, 4)).toBe(false);
  expect(canDrop(m.items, 3, 1)).toBe(false);
  expect(canDrop(m.items, 4, 5)).toBe(false);
  expect(canDrop(m.items, 4, -1)).toBe(false);
  expect(canDrop(m.items, 5, 3)).toBe(true);
  expect(canDrop(m.items, 5, -1)).toBe(true);
  expect(canDrop(m.items, 6, 4)).toBe(true);
  const src = sourceContext(m, 6), to = sourceContext(m, 4);
  const nested = moveBranch(src.text, src.items[src.index], src.items[to.index]);
  expect(parseFile(src.file, nested).map(it => it.indent)).toEqual([0, 2, 2]);
  expect(parseFile(src.file, moveItem(src.text, src.items[2].line, 1, "up"))[0].nth).toBe(0);
});

test("快照比较检测内容、文件增删与顺序变化，重新加载相同原文不打断编辑", () => {
  const m = map();
  expect(sameSource(m.text, overviewSource(new Map(files), ["robot.md", "office.md"]))).toBe(true);
  expect(sameSource(m.text, new Map(m.text).set("office.md", ""))).toBe(false);
  expect(sameSource(m.text, new Map([...m.text].reverse()))).toBe(false);
  expect(sameSource(m.text, new Map([...m.text].slice(1)))).toBe(false);
  expect(sameSource("a", "a")).toBe(true);
  expect(sameSource("a", "b")).toBe(false);
  const empty = { file: OVERVIEW, text: new Map(), items: [] };
  expect(sourceContext(empty, -1)).toEqual({ file: "_inbox.md", text: "", items: [], index: -1 });
  expect(sourceSelection([], "office.md", "", 0)).toBe(-1);
});

test("分层按规则一次收纳原始整支，在其他文件的目标下展示且编辑原文件", () => {
  const text = new Map([
    ["office.md", "- [ ] 同名 id:cloud-2\n- [x] 续传 id:collect-a\n  - [x] 复核\n- [ ] 同名 id:cloud-1\n- [ ] 证书\n- [ ] 新事项\n"],
    ["robot.md", "- [ ] 数采 id:record\n  - [ ] 录制\n- [ ] 其他\n"],
  ]);
  const config = { "office.md": { title: "办公", sections: [
    { path: ["云", "账单"], ids: ["cloud-1"] },
    { path: ["云", "资源"], ids: ["cloud-*"] },
    { path: ["网络"], titles: ["证书"] },
    { path: ["空"], ids: ["missing"] },
    { path: ["Transfer"], under: "record", ids: ["collect-*"] },
  ] } };
  const items = overviewItems(text, config);
  expect(items.map(it => [it.title, it.indent])).toEqual([
    ["办公", 0], ["云", 2], ["账单", 4], ["同名", 6], ["资源", 4], ["同名", 6],
    ["网络", 2], ["证书", 4], ["新事项", 2], ["robot", 0], ["数采", 2], ["录制", 4],
    ["Transfer", 4], ["续传", 6], ["复核", 8], ["其他", 2],
  ]);
  expect(items[3].id).toBe("cloud-1");
  expect(items[5].id).toBe("cloud-2");
  expect(items[12]).toMatchObject({ done: true, virtual: "section" });
  expect(subProgress(items, 10)).toEqual({ total: 3, done: 2 });
  expect(subProgress(items, 0)).toEqual({ total: 4, done: 0 });
  expect(sourceContext({ file: OVERVIEW, text, items }, 14)).toMatchObject({ file: "office.md", index: 2 });
  expect(sourceSelection(items, "office.md", text.get("office.md"), 1)).toBe(13);
  expect(canDrop(items, 14, 12)).toBe(false);
  expect(canDrop(items, 14, 10)).toBe(false);
  expect(canDrop(items, 13, 14)).toBe(false);
  for (const other of ["", "- [ ] 两个 id:record\n- [ ] 同 ID id:record"]) {
    const fallback = overviewItems(new Map(text).set("robot.md", other), config);
    expect(fallback.findIndex(it => it.title === "Transfer")).toBe(8);
    expect(fallback.filter(it => it.id === "collect-a")).toHaveLength(1);
  }
});
