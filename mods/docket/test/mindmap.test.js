import { expect, test } from "bun:test";
import { canDrop, hitNode, initialFolds, layoutMap, zoomAt } from "../mindmap.js";
import { intactBranches, moveBranch, parse, renameItem, treeShape } from "../todo.js";
import { overviewItems, projectOutline } from "../map-source.js";

test("项目在左，每一级向右展开并继承分支颜色，折叠后不留下子项落点", () => {
  const list = parse("- [ ] A\n  - [ ] A1\n  - [ ] A2\n- [ ] B\n  - [ ] B1");
  const { nodes } = layoutMap("Demo", list, new Set());
  const [root, a, a1, a2, b, b1] = nodes;
  expect(root.x).toBe(0);
  for (const n of nodes.slice(1)) {
    const parent = nodes.find(p => p.i === n.parent);
    expect(n.x).toBeGreaterThan(parent.x + parent.width);
  }
  expect(a.y + a.height).toBeLessThan(b.y);
  expect(a.color).not.toBe(b.color);
  expect(b1.color).toBe(b.color);
  expect(a1.y + a1.height).toBeLessThan(a2.y);
  expect(hitNode(nodes, a1.x + 2, a1.y + 3)).toBe(a1);
  expect(layoutMap("Demo", list, new Set([0])).nodes.map(n => n.i)).toEqual([-1, 0, 3, 4]);
  expect(layoutMap("Empty", [], new Set()).nodes).toHaveLength(1);
});

test("所有主干共享右侧的行数，单子项不额外占行", () => {
  const list = parse(Array.from({ length: 8 }, (_, i) => "- [ ] P" + i + "\n  - [ ] A\n  - [ ] B").join("\n") + "\n- [ ] P8\n  - [ ] C");
  const folded = initialFolds(list);
  expect([...folded]).toEqual([18, 21]);
  expect(layoutMap("Demo", list, folded).nodes.at(-1).label).toBe("C");
});

test("隐藏已完成按原索引保留未完成后代，折叠只影响可见父项，空分类消失", () => {
  const text = "- [x] 已完成父项\n  - [ ] 继续\n    - [x] 旧步骤\n      - [ ] 复核\n- [ ] 独立\n- [x] 结束\n";
  const items = parse(text), before = JSON.stringify(items);
  const { roots, children } = treeShape(items, true);
  expect(roots).toEqual([1, 4]);
  expect(children.get(1)).toEqual([3]);
  const { nodes } = layoutMap("Demo", items, new Set([0, 2]), true);
  expect(nodes.map(n => n.i)).toEqual([-1, 1, 3, 4]);
  expect(nodes.find(n => n.i === 3).parent).toBe(1);
  expect(nodes.find(n => n.i === 1).count).toBe(1);
  expect(nodes.find(n => n.i === 1).height).toBe(48);
  expect(layoutMap("Demo", items, new Set([1]), true).nodes.map(n => n.i)).toEqual([-1, 1, 4]);
  expect(layoutMap("Demo", items, new Set(), false).nodes).toHaveLength(items.length + 1);
  expect(JSON.stringify(items)).toBe(before);
  const groups = { "office.md": { title: "办公", sections: [{ path: ["旧分组"], titles: ["结束"] }] } };
  const grouped = overviewItems(new Map([["office.md", text]]), groups);
  const visible = layoutMap("Demo", grouped, new Set(), true).nodes;
  expect(visible.some(n => n.label === "旧分组")).toBe(false);
  expect(visible.filter(n => n.i >= 0 && !grouped[n.i].virtual).map(n => n.label)).toEqual(["继续", "复核", "独立"]);
  for (const config of [{}, groups]) {
    const outline = projectOutline("office.md", text, config, parse(text).filter(it => !it.done), true);
    expect(outline.filter(it => !it.virtual).map(it => [it.title, it.indent])).toEqual([["继续", 0], ["复核", 2], ["独立", 0]]);
  }
  expect(layoutMap("Done", parse("- [x] 完成\n  - [x] 子项"), new Set(), true).nodes.map(n => n.i)).toEqual([-1]);
});

test("大项目默认收起部分分支，展开后可见每个事项，缩放不改变指针下的图坐标", () => {
  const list = parse(Array.from({ length: 20 }, (_, i) => "- [ ] P" + i + "\n  - [ ] A\n  - [ ] B\n  - [ ] C").join("\n"));
  const folded = initialFolds(list);
  expect(folded.size).toBeGreaterThan(0);
  expect(layoutMap("Demo", list, folded).nodes.filter(n => n.depth === 1)).toHaveLength(20);
  const { nodes } = layoutMap("Demo", list, new Set());
  expect(nodes).toHaveLength(list.length + 1);
  for (const n of nodes) {
    expect(hitNode(nodes, n.x + n.width / 2, n.y + n.height / 2)).toBe(n);
  }
  const next = zoomAt({ x: 10, y: -20, z: 1 }, 2, 45, 30);
  expect((45 - next.x) / next.z).toBe(35);
  expect((30 - next.y) / next.z).toBe(50);
});

test("拖动按原文和出现次数定位，子项、备注和指派整块移动；允许拖回项目根节点", () => {
  const src = "- [ ] 同名\n  - [ ] 子 id:c agent:worker\n    > 指令\n\n    - [x] 孙\n- [ ] 同名\n  说明\n";
  const list = parse(src);
  expect(canDrop(list, 0, 2)).toBe(false);
  expect(canDrop(list, 0, -1)).toBe(false);
  expect(canDrop(list, 1, -1)).toBe(true);
  expect(canDrop(list, 1, 3)).toBe(true);
  expect(moveBranch(src, list[0], list[2])).toBe(src);
  const moved = moveBranch(src, list[1], list[3]);
  expect(moved).toBe("- [ ] 同名\n- [ ] 同名\n  说明\n  - [ ] 子 id:c agent:worker\n    > 指令\n\n    - [x] 孙\n");
  const updated = parse(moved);
  expect(moveBranch(moved, updated[2], updated[0])).toBe(src);
  expect(moveBranch(moved, updated[2], null)).toBe("- [ ] 同名\n- [ ] 同名\n  说明\n- [ ] 子 id:c agent:worker\n  > 指令\n\n  - [x] 孙\n");
  expect(intactBranches(src)).toBe(true);
  expect(intactBranches("- [ ] A\n - [ ] B\n- [ ] C")).toBe(false);
  expect(intactBranches("- [ ] A\n\t- [ ] B")).toBe(false);
  expect(intactBranches("- [ ] A\n# Notes\n  - [ ] B\n- [ ] C")).toBe(false);
});

test("改名保留夹在标题间的元数据，异常重复字段与新标题里的标记不覆盖原文", () => {
  const src = "- [x] 旧 #a 标题 @2030-11-01 agent:test id:ref dep:x dep:y,z #to-accept done:2030-10-10\n  说明\n  - [ ] 子\n";
  const [item] = parse(src);
  const out = renameItem(src, item, "新标题 #7");
  expect(out).toBe("- [x] 新标题 #7 #a @2030-11-01 agent:test id:ref dep:x dep:y,z #to-accept done:2030-10-10\n  说明\n  - [ ] 子\n");
  expect(renameItem(src, item, "混入 id:new")).toBe(src);
  const repeated = "- [ ] 任务 agent:one agent:two";
  expect(renameItem(repeated, parse(repeated)[0], "新标题")).toBe(repeated);
});
