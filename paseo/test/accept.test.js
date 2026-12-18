import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keyOf, loadConfig, parseFile } from "../server/generated/core.js";
import { acceptItems } from "../server/actions";

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "docket-accept-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("按项目批量验收只写一次文件、只给负责人发一条汇总", async () => {
  writeFileSync(join(root, "config.json"), JSON.stringify({ lang: "zh", todoDir: "todo" }));
  const config = loadConfig(root, { create: true });
  const text = ["- [ ] 父项", "  - [ ] 子项 #待验收", "- [ ] 其他 #待验收", "- [ ] 普通"].join("\n");
  writeFileSync(join(config.todoDir, "demo.md"), text);
  const keys = parseFile("demo.md", text).map(keyOf);
  const sent = [];
  const host = { owner: async (project) => project === "demo" ? "lead-1" : null, send: async (to, msg) => { sent.push([to, msg]); } };
  const out = await acceptItems(config, host, { dir: config.todoDir, file: "demo.md", keys }, "2030-02-03");
  expect(out).toEqual({ accepted: ["子项", "其他"], notification: { to: "lead-1", role: "owner" } });
  expect(readFileSync(join(config.todoDir, "demo.md"), "utf8")).toBe(
    ["- [ ] 父项", "  - [x] 子项 done:2030-02-03", "- [x] 其他 done:2030-02-03", "- [ ] 普通"].join("\n"));
  expect(sent).toHaveLength(1);
  expect(sent[0][1]).toContain("用户验收通过 2 项：「子项」、「其他」");
  const again = await acceptItems(config, host, { dir: config.todoDir, file: "demo.md", keys }, "2030-02-03");
  expect(again.accepted).toEqual([]);
  expect(sent).toHaveLength(1);
});
