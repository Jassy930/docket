import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "bun:test";
import { parse } from "../todo.js";
import { archivedAgents, assessTab } from "../bin/cleanup.js";

const worker = { address: "demo-first", state: "live", status: { state: "done" }, labels: { "todo.managed": "1" } };
const yesterday = "- [x] 上月完成 agent:demo-first done:2030-11-30";
function assess(text, sessions = [worker], space = "项目", archived = new Map()) {
  return assessTab(space, sessions, parse(text), archived, "2030-12-01", "示例中枢");
}

test("只认受管标签、非保护角色和已知的 done / idle 状态", () => {
  for (const labels of [{}, { "todo.managed": "0" }, ...["lead", "liaison", "hub"].map((role) => ({ ...worker.labels, "todo.role": role }))])
    assert.equal(assess(yesterday, [{ ...worker, labels }]).eligible, false);
  for (const state of ["working", "blocked", "error", null])
    assert.equal(assess(yesterday, [{ ...worker, status: state && { state } }]).eligible, false);
  assert.equal(assess(yesterday, [{ ...worker, status: { state: "idle" } }]).eligible, true);
  assert.equal(assess(yesterday, [worker], "示例中枢").eligible, false);
});

test("按本地日历跨月判断，每一条当前引用都要满足，归档不能盖过未完成子项", () => {
  assert.equal(assess(yesterday).eligible, true);
  for (const date of ["2030-12-01", "2030-12-02", "2030-11-31", ""])
    assert.equal(assess(`${yesterday}\n- [x] 另一项 agent:demo-first done:${date}`).eligible, false);
  const archived = new Map([[worker.address, parse(yesterday)]]);
  assert.equal(assess(`${yesterday}\n  - [ ] 子事项 agent:demo-first`, [worker], "项目", archived).eligible, false);
  assert.equal(assess("", [worker], "项目", archived).eligible, true);
  assert.equal(assess("").terminals[0].skip, "找不到引用事项");
});

test("一个 tab 的全部终端都通过才关闭", () => {
  const other = { ...worker, address: "demo-second" };
  const text = `${yesterday}\n- [x] 另一项 agent:demo-second done:2030-11-29`;
  assert.equal(assess(text, [worker, other]).eligible, true);
  assert.equal(assess(text, [worker, { ...other, labels: {} }]).eligible, false);
  assert.equal(assess(text, [worker, { address: "demo-second", error: "hc get 失败" }]).eligible, false);
  assert.equal(assess(text, []).eligible, false);
});

test("cleanup 保留被归档中未勾选的子项引用的终端", () => {
  const dir = mkdtempSync(join(tmpdir(), "todo-archive-"));
  try {
    const parent = { ...worker, address: "demo-parent" };
    writeFileSync(join(dir, "2030-11.md"), [
      "- [x] 父项 agent:demo-parent",
      "  - [ ] 待验收子项 agent:demo-first",
      "  - [x] 完成的子项 agent:demo-first",
    ].join("\n"));
    const archived = archivedAgents(dir);
    for (const active of ["", yesterday]) {
      const tab = assessTab("项目", [worker, parent], parse(active), archived, "2030-12-01", "示例中枢");
      assert.equal(tab.eligible, false);
      assert.equal(tab.terminals[0].skip, "未完成：待验收子项");
      assert.ok(tab.terminals[1].ready);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("递归读取各项目同月归档的 agent 引用，忽略非 Markdown 文件", () => {
  const dir = mkdtempSync(join(tmpdir(), "todo-archive-"));
  try {
    for (const group of ["library", "_inbox"]) {
      mkdirSync(join(dir, group));
      writeFileSync(join(dir, group, "2030-11.md"), "- [x] Parent\n  - [x] Child agent:" + group + "\n");
    }
    writeFileSync(join(dir, "library", "notes.txt"), "- [x] Ignored agent:other\n");
    assert.deepEqual(new Set(archivedAgents(dir).keys()), new Set(["library", "_inbox"]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
