import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachmentLine, loadConfig, resolveAttachmentDir } from "../server/generated/core.js";
import { readGroups, readItemImage } from "../server/items";
import { registerLeader } from "../server/leader";
import { readImage } from "../shared/items";

const line = "- [ ] 校对";
const file = "demo.md";
const source = "demo-worker";
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"/>';
const cli = join(import.meta.dir, "../../mods/docket/bin/attach.js");
let root, config, previousHerdr;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "docket-images-"));
  previousHerdr = process.env.HERDR_APP_HOME;
  process.env.HERDR_APP_HOME = join(root, "herdr");
  config = loadConfig(join(root, "data"), { create: true });
});
afterEach(() => {
  if (previousHerdr === undefined) delete process.env.HERDR_APP_HOME;
  else process.env.HERDR_APP_HOME = previousHerdr;
  rmSync(root, { recursive: true, force: true });
});

test("仅展示并读取所选事项登记的单个图片文件名", async () => {
  const invalid = ["../escape.png", "a..b.png", "album/proof.png", "album\\proof.png", "notes.txt"];
  const imageLine = (path, lang) => "  > " + attachmentLine(lang, { path, source, date: "2030-01-02", caption: path });
  writeFileSync(join(config.todoDir, file), [line, "  > 保留的指令", imageLine("正面.svg", "zh"),
    ...invalid.map((p, i) => imageLine(p, i % 2 ? "en" : "zh")), line, imageLine("other.svg", "en")].join("\n"));
  const dir = resolveAttachmentDir(config.dataHome);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "正面.svg"), svg);
  const [{ items: [item] }] = await readGroups(config, {});
  expect(item.attachments.map(a => a.path)).toEqual(["正面.svg"]);
  expect(item.prompt).toBe("保留的指令");
  const read = name => readItemImage(config, { file, line, nth: 0, name });
  expect(await read("正面.svg")).toBe("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"));
  for (const name of [...invalid, "other.svg", "unlisted.png"]) {
    await expect(read(name)).rejects.toThrow("此事项没有这张附图");
  }
  expect(readImage.input.safeParse({ file: "../demo.md", line, nth: 0, name: "正面.svg" }).success).toBe(false);
});

test("docket_report 和 attach.js 生成相同的附图行、文件名和字节", async () => {
  const linePair = line + "\n" + line + "\n";
  const image = join(root, "示意.svg");
  const cliData = join(root, "cli-data");
  mkdirSync(join(cliData, "todo"), { recursive: true });
  for (const data of [config.dataHome, cliData]) {
    writeFileSync(join(data, "config.json"), '{"lang":"zh"}');
    writeFileSync(join(data, "todo", file), linePair);
  }
  writeFileSync(image, svg);
  const caption = "正面 · 校样\n已核对";
  const env = { ...process.env, HOME: root, HERDR_APP_HOME: "", DOCKET_HOME: cliData, HC_TERMINAL_ID: source };
  const result = Bun.spawnSync([process.execPath, cli, line, "--space", "demo", "--nth", "1", image, caption], { env });
  expect(result.exitCode, result.stderr.toString()).toBe(0);

  let onOpen;
  registerLeader({ handle() {}, addHook(_, hook) { onOpen = hook; } }, async () => loadConfig(config.dataHome));
  const { tools } = await onOpen({ request: { provider: "codex", tools: [], labels: { "todo.project": "demo", "todo.managed": "1" } } });
  const report = tools.find(t => t.name === "docket_report");
  const sent = [];
  const owner = { id: "demo-owner", pendingPermissions: [] };
  const paseo = { agents: {
    list: async () => ({ entries: [{ agent: owner }] }),
    ref: () => ({ refresh: async () => ({ agent: owner }), send: async message => sent.push(message) }),
  } };
  const execute = input => report.execute(report.input.parse(input), { paseo, agent: { id: source } });
  await execute({ message: "开始校对" });
  expect(readFileSync(join(config.todoDir, file), "utf8")).toBe(linePair);
  await execute({ message: "校对完成", image: { path: image, nth: 1, line, caption } });
  expect(sent).toEqual(["开始校对", "校对完成"].map(m => `[docket 汇报 from ${source}] ${m}`));
  expect(readFileSync(join(config.todoDir, file))).toEqual(readFileSync(join(cliData, "todo", file)));
  const { path } = JSON.parse(result.stdout);
  const reportDir = join(process.env.HERDR_APP_HOME, "data/docket/attachments");
  for (const dir of [reportDir, join(cliData, "attachments")]) {
    expect(readdirSync(dir)).toEqual([path]);
    expect(readFileSync(join(dir, path))).toEqual(Buffer.from(svg));
  }
});
