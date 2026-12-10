import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { leaderEn, leaderZh, loadConfig, parseFile, roleValues, ymd } from "../server/generated/core.js";
import { displayItem } from "../server/items";
import { registerLeader } from "../server/leader";

const file = "demo.md";
const cli = join(import.meta.dir, "../../mods/docket/bin/item.js");
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "docket-status-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("列表摘要用现状，旧事项退回详情第一行；详细过程倒序并引用附图下标", () => {
  const items = parseFile(file, [
    "- [ ] 新", "  现状（2030-01-03，leader）：等你验收", "  背景",
    "  > 指令", "  > 汇报（2030-01-02，leader）：已派发", "  > 附图（2030-01-03，worker）：截图 · a.png",
    "- [ ] 旧", "  第一行", "  第二行",
  ].join("\n"));
  const [fresh, old] = items.map(item => displayItem(item, "2030-01-05", "zh"));
  expect(fresh).toMatchObject({ status: { date: "2030-01-03", text: "等你验收" }, detail: "背景", rest: "背景", prompt: "指令" });
  expect(fresh.history).toEqual([{ image: 0 }, { heading: "汇报 · 2030-01-02，leader", text: "已派发" }]);
  expect(old).toMatchObject({ status: { date: null, text: "第一行" }, rest: "第二行", history: [] });
});

test("docket_status 和 item.js status 写出相同的现状和汇报，只允许本项目 leader", async () => {
  const line = "- [ ] 校对";
  const original = line + "\n  旧详情\n";
  const data = join(root, "data"), cliData = join(root, "cli");
  for (const dir of [data, cliData]) {
    mkdirSync(join(dir, "todo"), { recursive: true });
    writeFileSync(join(dir, "config.json"), '{"lang":"zh"}');
    writeFileSync(join(dir, "todo", file), original);
  }
  const env = { ...process.env, HOME: root, DOCKET_HOME: cliData };
  const run = (...args) => Bun.spawnSync([process.execPath, cli, "status", line, "--space", "demo", ...args], { env });
  for (const result of [run("开始校对"), run("校对完成，等你验收", "--report", "校对完成")]) {
    expect(result.exitCode, result.stderr.toString()).toBe(0);
  }

  let onOpen;
  registerLeader({ handle() {}, addHook(_, hook) { onOpen = hook; } }, async () => loadConfig(data));
  const open = async labels => (await onOpen({ request: { provider: "claude", tools: [], labels } })).tools
    .find(t => t.name === "docket_status");
  const tool = await open({ "todo.role": "lead", "todo.project": "demo" });
  const execute = input => tool.execute(tool.input.parse({ project: "demo", line, ...input }), {});
  expect((await execute({ status: "开始校对" })).isError).toBeUndefined();
  await execute({ status: "校对完成，等你验收", report: "校对完成" });
  const written = readFileSync(join(data, "todo", file), "utf8");
  expect(written).toBe(readFileSync(join(cliData, "todo", file), "utf8"));
  const today = ymd(new Date());
  expect(written).toBe(`${line}\n  现状（${today}，leader）：校对完成，等你验收\n  旧详情\n  > 汇报（${today}，leader）：校对完成\n`);

  const other = await open({ "todo.role": "lead", "todo.project": "other" });
  expect((await other.execute(other.input.parse({ project: "demo", line, status: "x" }), {})).isError).toBe(true);
  expect(await open({ "todo.project": "demo", "todo.managed": "1" })).toBeUndefined();
});

test("Paseo 说明里的占位符都有值", () => {
  const values = roleValues(loadConfig(join(root, "data"), { create: true }), "");
  for (const guide of [leaderZh, leaderEn]) {
    const keys = [...guide.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).filter(key => key !== "PROJECT");
    expect(keys.filter(key => values[key] === undefined)).toEqual([]);
    expect(keys).toContain("STATUS_LINE");
  }
});
