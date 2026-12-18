import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptSnapshot, loadConfig, parseFile } from "../server/generated/core.js";
import { acceptItems, runAction } from "../server/actions";
import { recordAgent, recordImage } from "../server/leader";
import { readGroups, readItemFiles } from "../server/items";
import { buildProjects } from "../server/projects";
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

test("同名父项下的同名子项归属变了就不勾、不发通知", async () => {
  const before = ["- [ ] 发布 id:mac", "  - [ ] 回归 #待验收", "- [ ] 发布 id:linux", "  - [ ] 回归"].join("\n");
  const moved = ["- [ ] 发布 id:linux", "  - [ ] 回归 #待验收", "- [ ] 发布 id:mac", "  - [ ] 回归"].join("\n");
  writeFileSync(join(config.todoDir, "demo.md"), moved);
  const out = await acceptItems(config, host,
    { dir: config.todoDir, file: "demo.md", snapshot: acceptSnapshot(parseFile("demo.md", before)) }, "2030-02-03");
  expect(out).toMatchObject({ accepted: [], skipped: 1 });
  expect(read()).toBe(moved);
  expect(sent).toEqual([]);
});

test("两个无 id、原行相同的父项之间挪动子项时不勾、不写、不发通知", async () => {
  const before = ["- [ ] 发布", "  Mac 版", "  - [ ] 回归 #待验收", "- [ ] 发布", "  Linux 版"].join("\n");
  const moved = ["- [ ] 发布", "  Mac 版", "- [ ] 发布", "  Linux 版", "  - [ ] 回归 #待验收"].join("\n");
  writeFileSync(join(config.todoDir, "demo.md"), before);
  const { views } = await readGroups(config, {});
  writeFileSync(join(config.todoDir, "demo.md"), moved);
  const mtime = statSync(join(config.todoDir, "demo.md")).mtimeMs;
  const out = await acceptItems(config, host, { dir: config.todoDir, file: "demo.md", snapshot: views.project[0].accept }, "2030-02-03");
  expect(out).toMatchObject({ accepted: [], skipped: 1 });
  expect(read()).toBe(moved);
  expect(statSync(join(config.todoDir, "demo.md")).mtimeMs).toBe(mtime);
  expect(sent).toEqual([]);
});

// 批量验收和另一项写入同时开始：不排队时后写的一方会拿旧内容覆盖先写的一方。读写交错的时序不固定，所以跑 5 轮。
const lines = ["- [ ] 甲 #待验收", "- [ ] 乙", "- [ ] 丙"];
async function racing(other) {
  writeFileSync(join(config.todoDir, "demo.md"), lines.join("\n"));
  const items = parseFile("demo.md", lines.join("\n"));
  const input = { dir: config.todoDir, file: "demo.md", snapshot: acceptSnapshot(items) };
  const [accepted, result] = await Promise.all([acceptItems(config, host, input, "2030-02-03"), other(items)]);
  expect(accepted.accepted).toEqual(["甲"]);
  expect(read()).toContain("- [x] 甲 done:2030-02-03");
  return result;
}

test("派发写回与批量验收按文件串行，指派和勾选都保留", async () => {
  for (let round = 0; round < 5; round++) {
    const wrote = await racing(items => recordAgent(config, items[1], items[1].line, "mock-worker"));
    expect(wrote).toBe(true);
    expect(read()).toContain("- [ ] 乙 agent:mock-worker");
  }
});

test("附图登记与批量验收按文件串行，附图引用和勾选都保留", async () => {
  const previous = process.env.HERDR_APP_HOME;
  process.env.HERDR_APP_HOME = join(root, "herdr");
  try {
    const png = join(root, "proof.png");
    writeFileSync(png, Buffer.from("89504e470d0a1a0a", "hex"));
    for (let round = 0; round < 5; round++) {
      const name = await racing(items => recordImage(config, items[2], png, "截图", "mock-worker"));
      expect(read()).toContain(`截图 · ${name}`);
    }
  } finally {
    if (previous === undefined) delete process.env.HERDR_APP_HOME;
    else process.env.HERDR_APP_HOME = previous;
  }
});

test("项目进展页用 project-progress 的快照：按卡片筛掉或项目消失时确认作废，确认按快照勾选并只发一条汇总", async () => {
  writeFileSync(join(config.todoDir, "other.md"), "- [ ] 别处 #待验收");
  const { projects } = buildProjects(await readItemFiles(config), new Map());
  const demo = projects.find(p => p.file === "demo.md");
  expect(demo.accept.map(s => s.title)).toEqual(["子项", "其他"]);
  // 客户端 useAcceptAll 用当前显示的项目调用 keepArmed。
  const armed = { host: "h1", dir: config.todoDir, revision: "r1", file: "demo.md", snapshot: demo.accept };
  const shown = list => ({ host: "h1", revision: "r1", filter: "project", data: { dir: config.todoDir, views: { project: list } } });
  expect(keepArmed(armed, shown(projects))).toBe(true);
  expect(keepArmed(armed, shown(projects.filter(p => p.file === "demo.md")))).toBe(true);
  expect(keepArmed(armed, shown(projects.filter(p => p.file === "other.md")))).toBe(false);
  expect(keepArmed(armed, shown([]))).toBe(false); // 窄屏只显示详情时
  writeFileSync(join(config.todoDir, "demo.md"), text + "\n- [ ] 快照后新增 #待验收");
  const out = await acceptItems(config, host, { dir: armed.dir, file: armed.file, snapshot: armed.snapshot }, "2030-02-03");
  expect(out.accepted).toEqual(["子项", "其他"]);
  expect(read()).toContain("- [ ] 快照后新增 #待验收");
  expect(readFileSync(join(config.todoDir, "other.md"), "utf8")).toBe("- [ ] 别处 #待验收");
  expect(sent).toHaveLength(1);
});
