import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptSnapshot, loadConfig, parseFile } from "../server/generated/core.js";
import { acceptItems, runAction } from "../server/actions";
import { readGroups } from "../server/items";
import { keepArmed } from "../shared/items";

let root, config, sent, host;
const text = ["- [ ] 父项", "  - [ ] 子项 #待验收", "- [ ] 其他 #待验收", "- [ ] 普通"].join("\n");
const read = () => readFileSync(join(config.todoDir, "demo.md"), "utf8");
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "docket-accept-"));
  writeFileSync(join(root, "config.json"), JSON.stringify({ lang: "zh", todoDir: "todo" }));
  config = loadConfig(root, { create: true });
  writeFileSync(join(config.todoDir, "demo.md"), text);
  sent = [];
  host = { owner: async (project) => project === "demo" ? "lead-1" : null, session: async () => null,
    send: async (to, msg) => { sent.push([to, msg]); } };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("按项目批量验收只写一次文件、只给负责人发一条汇总", async () => {
  const snapshot = acceptSnapshot(parseFile("demo.md", text));
  const input = { dir: config.todoDir, file: "demo.md", snapshot };
  const out = await acceptItems(config, host, input, "2030-02-03");
  expect(out).toEqual({ accepted: ["子项", "其他"], skipped: 0, notification: { to: "lead-1", role: "owner" } });
  expect(read()).toBe(["- [ ] 父项", "  - [x] 子项 done:2030-02-03", "- [x] 其他 done:2030-02-03", "- [ ] 普通"].join("\n"));
  expect(sent).toHaveLength(1);
  expect(sent[0][1]).toContain("用户验收通过 2 项，请逐条核对勾选状态并收尾，全部处理完后汇总向用户汇报一次：「子项」、「其他」");
  expect((await acceptItems(config, host, input, "2030-02-03")).accepted).toEqual([]);
  expect(sent).toHaveLength(1);
});

test("同一文件的并发批量验收和评论按文件串行：只通知一次，评论和勾选都保留", async () => {
  const { views } = await readGroups(config, {});
  const input = { dir: config.todoDir, file: "demo.md", snapshot: views.project[0].accept };
  const comment = { dir: config.todoDir, file: "demo.md", line: "- [ ] 其他 #待验收", nth: 0, action: "comment", note: "补一张图" };
  const [commented, first, second] = await Promise.all([
    runAction(config, host, comment, "2030-02-03"),
    acceptItems(config, host, input, "2030-02-03"),
    acceptItems(config, host, input, "2030-02-03"),
  ]);
  expect(commented.written).toBe(true);
  expect(first.accepted).toEqual(["子项", "其他"]);
  expect(second.accepted).toEqual([]);
  expect(read()).toBe(["- [ ] 父项", "  - [x] 子项 done:2030-02-03", "- [x] 其他 done:2030-02-03",
    "  > 用户评论（2030-02-03，待处理）：补一张图", "- [ ] 普通"].join("\n"));
  expect(sent.filter(([, msg]) => msg.startsWith("用户验收通过 2 项"))).toHaveLength(1);
});

test("确认态绑定首击的主机、目录、设置版本和文件，切页、换目录或无候选时作废", () => {
  const data = (dir, accept = [{}]) => ({ dir, views: { project: [{ file: "demo.md", accept }] } });
  const armed = { host: "h1", dir: "/a", revision: "r1", file: "demo.md", snapshot: [] };
  const now = { host: "h1", revision: "r1", filter: "project", data: data("/a") };
  expect(keepArmed(armed, now)).toBe(true);
  expect(keepArmed(armed, { ...now, filter: "recent" })).toBe(false);
  expect(keepArmed(armed, { ...now, data: data("/b") })).toBe(false); // 换目录、同名文件
  expect(keepArmed(armed, { ...now, revision: "r2" })).toBe(false);
  expect(keepArmed(armed, { ...now, host: "h2" })).toBe(false);
  expect(keepArmed(armed, { ...now, data: data("/a", []) })).toBe(false);
  expect(keepArmed(armed, { ...now, data: { dir: "/a", views: { project: [] } } })).toBe(false);
  expect(keepArmed(null, now)).toBe(false);
});
