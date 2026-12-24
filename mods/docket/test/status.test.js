import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readArgs } from "../bin/item.js";
import { writeItem } from "../bin/actions.js";
import { itemViews, parse, parseFile, setStatus, summary, timeline } from "../todo.js";
import { dispatchTask, kinds } from "../i18n.js";

const zhStatus = "现状（2030-05-02，leader）：索引做完，等你验收。";
const enStatus = "Status (2030-05-02, leader): Index done, awaiting review.";

test("现状是详情第一行，双语都认；旧事项和不带日期的正文退回详情第一行", () => {
  const [a, b, old, fake] = parse([
    "- [ ] A", "  " + zhStatus, "  背景", "  > 做索引", "  > 汇报（2030-05-02，leader）：索引做完",
    "- [ ] B", "  > 先看指令", "  " + enStatus,
    "- [ ] Old", "  第一行", "  第二行",
    "- [ ] Fake", "  Status (blocked): waiting", "  背景 " + zhStatus,
  ].join("\n"));
  expect(a.status).toEqual({ date: "2030-05-02", text: "索引做完，等你验收。" });
  expect(a).toMatchObject({ detail: "背景", prompt: "做索引\n汇报（2030-05-02，leader）：索引做完" });
  expect(a.thread.map((x) => x.kind)).toEqual([kinds.report]);
  expect(b.status).toEqual({ date: "2030-05-02", text: "Index done, awaiting review." });
  expect(summary(a)).toEqual({ date: "2030-05-02", text: "索引做完，等你验收。", rest: "背景" });
  expect(old.status).toBe(null);
  expect(summary(old)).toEqual({ date: null, text: "第一行", rest: "第二行" });
  expect(fake.status).toBe(null);
  expect(summary(fake).text).toBe("Status (blocked): waiting");
  expect(summary(parse("- [ ] Empty")[0])).toEqual({ date: null, text: "", rest: "" });
});

test("setStatus 原地改写唯一的现状，插在详情最前；汇报追加在子事项之前；只动这一条", () => {
  const text = ["- [ ] P", "  > 指令", "  背景", "  - [ ] C", "    细节", "- [ ] Q"].join("\n");
  const once = setStatus(text, "- [ ] P", 0, "2030-05-01", "开始做", "已派发", "zh");
  expect(once).toBe(["- [ ] P", "  现状（2030-05-01，leader）：开始做", "  > 指令", "  背景",
    "  > 汇报（2030-05-01，leader）：已派发", "  - [ ] C", "    细节", "- [ ] Q"].join("\n"));
  const twice = setStatus(once, "- [ ] P", 0, "2030-05-02", "做完了\n等验收", null, "en");
  expect(twice).toBe(once.replace("  现状（2030-05-01，leader）：开始做", "  Status (2030-05-02, leader): 做完了 等验收"));
  expect(parse(twice)[0]).toMatchObject({ status: { date: "2030-05-02", text: "做完了 等验收" }, detail: "背景" });
  // 现状不在第一行时不算现状，新现状插到最前面
  const later = ["- [ ] P", "  背景", "  " + zhStatus].join("\n");
  expect(setStatus(later, "- [ ] P", 0, "2030-05-03", "新", null).split("\n")[1]).toBe("  现状（2030-05-03，leader）：新");
  // 子事项和重复行按 nth
  const dup = ["- [ ] P", "  - [ ] C", "  - [ ] C"].join("\n");
  expect(setStatus(dup, "  - [ ] C", 1, "2030-05-01", "子", null).split("\n"))
    .toEqual(["- [ ] P", "  - [ ] C", "  - [ ] C", "    现状（2030-05-01，leader）：子"]);
  expect(setStatus(dup, "- [ ] X", 0, "2030-05-01", "无", null)).toBe(dup);
});

test("writeItem status 重读后写入，重复执行仍只有一条现状", async () => {
  const dir = mkdtempSync(join(tmpdir(), "docket-status-"));
  const file = "demo.md";
  writeFileSync(join(dir, file), "- [ ] 做索引 #待验收\n  旧详情\n");
  const config = { todoDir: dir, lang: "zh" };
  const [item] = parseFile(file, readFileSync(join(dir, file), "utf8"));
  await writeItem(config, item, "status", { status: "等你验收", report: "索引做完" }, "2030-05-02");
  await writeItem(config, item, "status", { status: "等你验收（已提醒）" }, "2030-05-03");
  expect(readFileSync(join(dir, file), "utf8")).toBe(["- [ ] 做索引 #待验收", "  现状（2030-05-03，leader）：等你验收（已提醒）",
    "  旧详情", "  > 汇报（2030-05-02，leader）：索引做完", ""].join("\n"));
  rmSync(dir, { recursive: true, force: true });
});

test("item status 命令：现状必填，--report 只给 status 用", () => {
  expect(readArgs(["status", "- [ ] A", "--space", "p", "现状", "--report", "汇报"]))
    .toMatchObject({ cmd: "status", line: "- [ ] A", space: "p", note: { status: "现状", report: "汇报" } });
  expect(readArgs(["status", "--title", "A", "现状"]).note).toEqual({ status: "现状", report: undefined });
  expect(() => readArgs(["status", "- [ ] A"])).toThrow();
  expect(() => readArgs(["comment", "- [ ] A", "x", "--report", "y"])).toThrow();
});

test("详细过程按日期倒序，补年份的旧月日排在后面，同日靠后的在前", () => {
  const [it] = parse(["- [ ] A",
    "  > 决定（12-30，用户）：旧决定",
    "  > 汇报（2031-01-02，leader）：第一条",
    "  > 附图（2031-01-02，worker）：截图 · a.png",
    "  > 用户评论（2031-01-01，已处理）：评论",
    "  > 汇报（2031-01-02，leader）：第二条"].join("\n"));
  const rows = timeline(it, "2031-01-05").map((r) => r.entry?.text ?? r.attachment.caption);
  expect(rows).toEqual(["截图", "第二条", "第一条", "评论", "旧决定"]);
});

test("只更新了现状的事项也进最近", () => {
  const items = parseFile("p.md", ["- [ ] A", "  " + zhStatus, "- [ ] B", "  背景"].join("\n"));
  expect(itemViews(items, "2030-05-03").recent).toEqual([0]);
});

test("派发保留详情、现状和 prompt，将历史与执行要求分开", () => {
  const [only, withPrompt] = parse(["- [ ] A", "  背景", "  > 汇报（2030-05-02，leader）：已开始",
    "- [ ] B", "  " + zhStatus, "  背景", "  > 做索引"].join("\n"));
  expect(dispatchTask("zh", only)).toContain("A。详情 背景。历史记录（保留已有决定与约束） 汇报（2030-05-02，leader）：已开始");
  const message = dispatchTask("zh", withPrompt);
  expect(message).toContain("B。详情 背景");
  expect(message).toContain("当前进展 2030-05-02 · 索引做完，等你验收。");
  expect(message).toContain("执行要求 做索引（");
  expect(dispatchTask("en", withPrompt)).toContain("Details 背景. Current progress 2030-05-02 · 索引做完，等你验收。. Instructions 做索引");
});
