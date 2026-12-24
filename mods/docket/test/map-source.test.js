import { expect, test } from "bun:test";
import { OVERVIEW, overviewSource, overviewItems, sameSource, sourceContext, sourceSelection } from "../map-source.js";
import { add, addChild, moveBranch, moveItem, parseFile, renameItem, toggle, treeContext } from "../todo.js";
import { canDrop } from "../mindmap.js";

const files = new Map([
  ["robot.md", "- [ ] 相同 id:robot agent:robot-agent\n  - [ ] 子项\n"],
  ["office.md", "- [ ] 相同 agent:office-agent\n  - [ ] 子项\n- [ ] 相同 agent:office-agent\n"],
  ["other.md", "- [ ] 不显示\n"],
  ["_inbox.md", "- [ ] 未归属\n"],
]);
const groups = { "office.md": "办公日常运维" };
const map = () => {
  const text = overviewSource(files, ["robot.md", "office.md"]);
  return { file: OVERVIEW, text, items: overviewItems(text, groups) };
};

test("全局展示保留来源、原文与归档边界，筛选不漏掉未归属事项", () => {
  const m = map();
  expect([...m.text.keys()]).toEqual(["robot.md", "office.md", "_inbox.md"]);
  expect(overviewSource(files).size).toBe(4);
  expect(m.items.map(it => [it.title, it.indent, it.group])).toEqual([
    ["相同", 0, "robot"], ["子项", 2, "robot"], ["办公日常运维", 0, "office"],
    ["相同", 2, "office"], ["子项", 4, "office"], ["相同", 2, "office"], ["未归属", 0, null],
  ]);
  expect(m.text.get("office.md")).toBe(files.get("office.md"));
  expect(m.items[3]).toMatchObject({ line: "- [ ] 相同 agent:office-agent", nth: 0, sourceIndent: 0, agent: "office-agent" });
  expect(m.items[5].nth).toBe(1);
  expect(treeContext(sourceContext(m, 3).items, 0)).toEqual({ parent: undefined, grandparent: undefined, previous: undefined, next: expect.any(Object) });
});

test("同名节点和虚拟分组的操作始终使用原文件序号，只回写被选中的文件", () => {
  const m = map(), source = sourceContext(m, 5), item = source.items[source.index];
  expect(source).toMatchObject({ file: "office.md", index: 2, text: files.get("office.md") });
  const next = renameItem(source.text, item, "改名");
  const updated = new Map(m.text).set(source.file, next), items = overviewItems(updated, groups);
  expect(sourceSelection(items, source.file, next, 2)).toBe(5);
  expect(updated.get("robot.md")).toBe(files.get("robot.md"));
  expect(parseFile(source.file, next).map(it => it.title)).toEqual(["相同", "子项", "改名"]);
  expect(toggle(source.text, item.line, item.nth)).toContain("- [x] 相同 agent:office-agent");
  const virtual = sourceContext(m, 2);
  expect(virtual.index).toBe(-1);
  expect(parseFile(virtual.file, add(virtual.text, "办公新增")).at(-1).indent).toBe(0);
  const parent = sourceContext(m, 3);
  expect(parseFile(parent.file, addChild(parent.text, parent.items[0].line, 0, "新子项"))[2].indent).toBe(2);
  expect(sourceContext(m, -1).file).toBe("_inbox.md");
});

test("全局移动保留归属，禁止移动虚拟分组、跨文件或移入自己的后代", () => {
  const m = map();
  expect(canDrop(m.items, 0, 3)).toBe(false);
  expect(canDrop(m.items, 2, 0)).toBe(false);
  expect(canDrop(m.items, 3, 4)).toBe(false);
  expect(canDrop(m.items, 3, -1)).toBe(false);
  expect(canDrop(m.items, 4, 2)).toBe(true);
  expect(canDrop(m.items, 4, -1)).toBe(true);
  expect(canDrop(m.items, 5, 3)).toBe(true);
  const src = sourceContext(m, 5), to = sourceContext(m, 3);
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
