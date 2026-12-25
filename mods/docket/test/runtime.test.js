import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { acceptFiles, parse, ymd } from "../todo.js";
import { installedAgents, refreshAgentCache } from "../agents.js";
import { protocol, wakeMessages } from "../i18n.js";
import manifest from "../mod.json";

const bin = join(import.meta.dir, "../bin");
const reportPath = Bun.$.escape(join(bin, "report.js"));
const task = "- [ ] 校对目录";
const entry = (key, installed = true) => ({
  key, name: key.toUpperCase(), installed, run: [`sample-${key}`, "--interactive"],
});
let root, data, env;
const save = (name, value) => writeFileSync(join(data, name), JSON.stringify(value));
const read = (path) => readFileSync(path, "utf8");
const readGuides = () => ["SKILL.md", "roles/leader.md", "roles/liaison.md", "roles/hub.md"]
  .map(name => read(join(data, "skill", name)));
const cli = (name, ...args) => {
  const r = Bun.spawnSync([process.execPath, join(bin, `${name}.js`), ...args], { cwd: root, env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "todo-test-"));
  data = join(root, "配置 文件");
  mkdirSync(join(data, "todo"), { recursive: true });
  env = { ...process.env, HOME: root, LANG: "zh_CN.UTF-8", DOCKET_HOME: data, ALMA_HERDR_SHARED_DIR: join(root, "sleep"), PATH: `${root}:${process.env.PATH}` };
  // 这些命令只读写临时目录里的模拟会话。
  const stub = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const [cmd, sub, arg] = process.argv.slice(2);
const all = process.argv.slice(2);
const host = process.argv[1].split("/").at(-1);
const state = JSON.parse(readFileSync(process.env.HOME + "/state.json"));
let result;
if (host === "hc" && cmd === "ls") {
  const labels = all.filter((_, i) => all[i - 1] === "--label");
  result = { terminals: state.terminals.filter(t => t.state !== "finished" && labels.every(pair => {
    const [key, value] = pair.split("=");
    return t.labels?.[key] === value;
  })) };
}
else if (host === "hc" && cmd === "get") result = state.terminals.find((t) => t.address === sub);
else if (host === "herdr-app" && cmd === "ls") result = { spaces: state.spaces };
else if (host === "herdr-app" && cmd === "do" && sub === "tab.new") {
  const spec = JSON.parse(arg);
  if (spec.argv && !(spec.argv.length === 1 && spec.argv[0] === "sh"))
    writeFileSync(process.env.HOME + "/launch.json", JSON.stringify(spec));
  result = { terminal: "sample-holder", tab: "sample-tab" };
  if (spec.argv?.[1] === "resume") {
    state.terminals.push({ address: result.terminal, state: "live", foreground: { name: "codex" },
      labels: { "alma.session": state.linked || "codex:id:" + spec.argv.at(-1), "herdr.space": spec.space, "herdr.tab": result.tab } });
    state.spaces.find(s => s.id === spec.space).tabs.push({ terminals: [{ terminal: result.terminal }] });
    if (state.edit) writeFileSync(process.env.DOCKET_HOME + "/todo/demo.md", state.edit);
    writeFileSync(process.env.HOME + "/state.json", JSON.stringify(state));
  }
} else if (host === "herdr-app" && cmd === "do" && sub === "agent.focus") {
  writeFileSync(process.env.HOME + "/focus", all[3]);
  result = {};
} else if (host === "herdr-app" && cmd === "do" && sub === "tab.rename") {
  appendFileSync(process.env.HOME + "/rename.jsonl", arg + "\\n");
  result = {};
} else if (host === "hc" && cmd === "run") {
  let i = 1;
  const labels = {};
  let parent;
  for (; i < all.length; i++) {
    if (["--bg", "--json", "--no-parent"].includes(all[i])) continue;
    if (["--cwd", "--on", "--parent", "--label", "--name", "--timeout"].includes(all[i])) {
      if (all[i] === "--parent") parent = all[i + 1];
      if (all[i] === "--label") {
        const [key, value] = all[i + 1].split("=", 2);
        labels[key] = value;
      }
      i++;
      continue;
    }
    break;
  }
  const command = all.slice(i);
  const inline = command.includes("--message");
  writeFileSync(process.env.HOME + "/launch.json", JSON.stringify({ ...(inline
    ? { argv: command }
    : { argv: command.slice(0, -1), task: command.at(-1) }),
    space: labels["herdr.space"], tab: labels["herdr.tab"], parent }));
  result = { address: "sample-worker", agent: command[0], cwd: "/sample" };
} else if (host === "hc" && cmd === "kill") {
  result = {};
} else if (host === "herdr-app" && cmd === "do" && sub === "tab.close") {
  appendFileSync(process.env.HOME + "/closed.jsonl", arg + "\\n");
  result = {};
} else if (host === "hc" && cmd === "send") {
  appendFileSync(process.env.HOME + "/sent.jsonl", JSON.stringify({ to: sub, message: arg, from: process.env.HC_TERMINAL_ID }) + "\\n");
  if (state.resume && !process.env.HC_TERMINAL_ID && sub === state.resume) {
    state.terminals.find(t => t.address === sub).foreground = { name: "codex" };
    writeFileSync(process.env.HOME + "/state.json", JSON.stringify(state));
  }
  result = {};
} else if (host === "hc" && cmd === "label") {
  const labels = state.terminals.find(t => t.address === sub)?.labels;
  if (state.rebind && all.includes("todo.role=lead"))
    writeFileSync(process.env.DOCKET_HOME + "/todo/demo.md", state.rebind);
  if (labels) for (const pair of all.slice(2)) {
    const [key, value] = pair.split("=");
    if (value) labels[key] = value;
    else delete labels[key];
  }
  writeFileSync(process.env.HOME + "/state.json", JSON.stringify(state));
  result = {};
}
else throw Error("未知测试命令 " + host + " " + cmd);
if (!result) process.exit(3);
console.log(JSON.stringify(result));
`;
  for (const name of ["hc", "herdr-app"]) writeFileSync(join(root, name), stub, { mode: 0o755 });
  writeFileSync(join(data, "todo/demo.md"), task + "\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("attach 写回目标项目中第 N 个同名行，跨项目复用原图，重试不重复追加", () => {
  env.HERDR_APP_HOME = join(root, "herdr app");
  env.HC_TERMINAL_ID = "sample-worker";
  const src = join(root, "proof.SVG"), copy = join(root, "copy.svg");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1"/></svg>';
  writeFileSync(src, svg);
  writeFileSync(copy, svg);
  const demo = join(data, "todo/demo.md"), other = join(data, "todo/other.md");
  const before = [task, task, "  现状", "  > 核对颜色", "  - [ ] 子项", "    > 子项指令", ""].join("\n");
  writeFileSync(demo, before);
  writeFileSync(other, task + "\n");
  const attach = (...args) => {
    const r = cli("attach", task, ...args);
    expect(r.code, r.err).toBe(0);
    return JSON.parse(r.out).path;
  };
  const path = attach("--space", "demo", "--nth", "1", src, "正面 · 校样");
  const once = read(demo);
  expect(path).toMatch(/^[0-9a-f]{64}\.svg$/);
  const date = parse(once)[1].attachments[0].date;
  expect(once).toBe(before.replace("  - [ ] 子项", `  > 附图（${date}，sample-worker）：正面 · 校样 · ${path}\n  - [ ] 子项`));
  expect(attach("--space", "demo", "--nth", "1", copy, "正面 · 校样")).toBe(path);
  expect(read(demo)).toBe(once);
  expect(read(other)).toBe(task + "\n");
  save("config.json", { lang: "en" });
  expect(attach("--space", "other", copy)).toBe(path);
  expect(read(other)).toContain(`  > Attachment (${date}, sample-worker): copy.svg · ${path}`);
  const dir = join(env.HERDR_APP_HOME, "data/docket/attachments");
  expect(readdirSync(dir)).toEqual([path]);
  expect(read(join(dir, path))).toBe(svg);
});

test("attach 拒绝非法类型、改错后缀、超大文件和不存在的目标，不写附件或事项", () => {
  env.HERDR_APP_HOME = join(root, "herdr app");
  const attach = (file, ...opts) => cli("attach", task, "--space", "demo", ...opts, join(root, file));
  writeFileSync(join(root, "bad.txt"), "text");
  writeFileSync(join(root, "fake.png"), "text");
  writeFileSync(join(root, "large.png"), Buffer.alloc(10 * 1024 * 1024 + 1));
  for (const name of ["bad.txt", "fake.png", "large.png"]) expect(attach(name).code).toBe(1);
  expect(attach("large.png", "--nth", "1").err).toContain("找不到");
  expect(existsSync(env.HERDR_APP_HOME)).toBe(false);
  expect(read(join(data, "todo/demo.md"))).toBe(task + "\n");
});

function sessions({ machine = null, workers = [] } = {}) {
  const terminals = [
    { address: "sample-decoy", agent: "claude-code", state: "live", labels: { "todo.managed": "1" } },
    { address: "sample-hub", agent: "other", state: "live", foreground: { name: "other" }, status: { app: "other", state: "idle" }, labels: { "todo.role": "hub", "todo.managed": "1" } },
    ...workers,
  ];
  const spaces = [
    { id: "sample-project", name: "demo", machine, tabs: [] },
    { id: "sample-inbox", name: "inbox", tabs: [{ terminals: terminals.slice(0, 2).map((t) => ({ terminal: t.address })) }] },
  ];
  writeFileSync(join(root, "state.json"), JSON.stringify({ terminals, spaces }));
}

async function cache(machine, entries) {
  const path = join(data, "agents.json");
  return refreshAgentCache(machine, entries, path, (p) => Bun.file(p).exists().then((exists) => exists ? Bun.file(p).text() : null),
    (p, text) => Bun.write(p, text));
}

test("数据目录优先使用环境变量，只读选择新旧默认目录", () => {
  const current = join(root, ".config/docket");
  const legacy = join(root, ".config/herdr-todo");
  const selected = () => {
    const result = cli("data-home");
    expect(result.code).toBe(0);
    return result.out.trim();
  };
  delete env.DOCKET_HOME;
  delete env.HERDR_TODO_HOME;
  expect(selected()).toBe(current);
  expect(existsSync(join(root, ".config"))).toBe(false);
  mkdirSync(legacy, { recursive: true });
  expect(selected()).toBe(legacy);
  expect(existsSync(current)).toBe(false);
  expect(readdirSync(legacy)).toEqual([]);
  mkdirSync(current);
  expect(selected()).toBe(current);
  env.HERDR_TODO_HOME = data;
  expect(selected()).toBe(data);
  env.DOCKET_HOME = "~/overridden";
  expect(selected()).toBe(join(root, "overridden"));
  expect(existsSync(join(root, "overridden"))).toBe(false);
});

test("缺少配置时数据随 DOCKET_HOME 走，局部配置补齐嵌套默认值", () => {
  let result = JSON.parse(cli("config").out);
  expect(result.config.todoDir).toBe(join(data, "todo"));
  expect(result.cacheFile).toBe(join(data, "agents.json"));
  expect(result.config).toMatchObject({
    version: 1, lang: "zh", hubSpace: "todo-hub", configured: false,
    policy: { defaultAgent: "claude", leaderAgent: "claude", liaisonAgent: null, limits: {}, guide: "", autoCleanup: true },
    agents: { claude: { extraArgs: [], taskArg: null }, antigravity: { extraArgs: [], taskArg: ["-i"] } },
  });
  expect(result.files).toEqual(["demo.md"]);
  save("config.json", { agents: { claude: { extraArgs: ["--plain"] } }, todoDir: "~/示例/tasks", policy: { guide: "校对目录" } });
  result = JSON.parse(cli("config").out);
  expect(result.config.todoDir).toBe(join(root, "示例/tasks"));
  expect(result.config.agents.claude.app).toBe("claude-code");
  expect(result.config.policy.defaultAgent).toBe("claude");
  expect(result.config.policy.guide).toBe("校对目录");
  expect(result.cacheFile).toBe(join(data, "agents.json"));
});

test("旧的单文件配置明确提示迁移", () => {
  save("config.json", { todoFile: "old.md", todoDir: "new" });
  const result = cli("config");
  expect(result.code).toBe(1);
  expect(result.err).toContain("0.2.0 起改用 todoDir");
});

test("三个项目文件：同名行定位、整块移动、跨项目依赖与收件箱派发", async () => {
  sessions();
  await cache(hostname(), [entry("writer")]);
  save("config.json", { hubSpace: "inbox", policy: { defaultAgent: "writer" } });
  const dir = join(data, "todo");
  const demo = join(dir, "demo.md"), other = join(dir, "other.md"), inbox = join(dir, "_inbox.md");
  const decision = "- [ ] 封面 #介入";
  const child = "  - [ ] 图片";
  const block = task + "\n  详情\n  > 指令\n\n" + child;
  const pending = "- [ ] 上架 dep:demo-cover";
  writeFileSync(demo, [decision, task, ""].join("\n"));
  writeFileSync(other, [decision, "- [ ] 封底 id:demo-cover", ""].join("\n"));
  writeFileSync(inbox, [block, pending, ""].join("\n"));

  const run = (cmd, ...args) => {
    const result = cli(cmd, ...args);
    expect(result.code, result.err).toBe(0);
    return result.out;
  };
  expect(JSON.parse(run("setup", "status")).fileCount).toBe(3);
  expect(cli("decide", "answer", decision, "蓝色").err).toContain("--space");
  expect(run("decide", "list", "--space", "other")).toContain("--space other");
  run("decide", "answer", decision, "--space", "other", "蓝色");
  expect(read(demo)).toContain(decision);
  expect(read(other)).toContain("蓝色");
  run("item", "comment", task, "--space", "_inbox", "补图");
  expect(run("comment", "list", "--space", "_inbox")).toContain("--space _inbox");
  run("comment", "done", task, "--space", "_inbox", "已补");
  expect(read(demo)).not.toContain("补图");
  expect(cli("item", "move", child, "--to", "demo").err).toContain("只能移动顶层");
  const movedBlock = read(inbox).split(pending)[0];
  expect(JSON.parse(run("item", "move", task, "--space", "_inbox", "--to", "demo")))
    .toEqual({ file: "demo.md", line: task, nth: 1 });
  expect(read(demo)).toBe([decision, task, movedBlock].join("\n"));
  expect(read(inbox)).toBe(pending + "\n");
  expect(cli("dispatch", pending, "--space", "demo").code).toBe(5);
  expect(read(inbox)).toBe(pending + "\n");
  expect(cli("dispatch", pending, "--space", "demo", "--to", "sample-hub").code).toBe(1);
  expect(cli("dispatch", decision, "--space", "other").err).toContain("demo");
  writeFileSync(other, "- [x] 封底 id:demo-cover done:2001-01-02\n- [x] 旧草稿 done:2001-01-02 agent:sample-hub\n");
  run("archive");
  expect(read(other)).toContain("id:demo-cover");
  expect(read(join(dir, "archive/other/2001-01.md"))).toContain("旧草稿");
  expect(JSON.parse(run("cleanup", "--dry-run")).unmatched).toEqual(["sample-decoy"]);
  expect(JSON.parse(run("dispatch", pending, "--space", "demo"))).toMatchObject({ wrote: true, space: "demo" });
  expect(read(inbox)).toBe("");
  expect(read(demo)).toEndWith(pending + " agent:sample-worker\n");
  expect(JSON.parse(read(join(root, "launch.json"))).space).toBe("sample-project");
});

test("派发收件箱孙项时移动顶层整块，按目标文件中的新序号写回", async () => {
  sessions();
  await cache(hostname(), [entry("writer")]);
  const dir = join(data, "todo");
  const inbox = join(dir, "_inbox.md"), dest = join(dir, "demo.md");
  const child = "    - [ ] 校对";
  const keep = ["- [ ] 留下", "  - [ ] 第一版", child, ""].join("\n");
  const block = ["- [ ] 移动", "  详情", "", "  - [ ] 初稿", child,
    "  - [ ] 终稿", child, "      > 只校对终稿", "  - [ ] 发布", ""].join("\n");
  const previous = ["- [ ] 原项目", "  - [ ] 目录", child, ""].join("\n").repeat(3);
  writeFileSync(inbox, keep + block + "- [ ] 下一项\n");
  writeFileSync(dest, previous);
  const result = cli("dispatch", child, "--nth", "2", "--space", "demo", "--from-inbox", "--agent", "writer");
  expect(result.code, result.err).toBe(0);
  expect(JSON.parse(result.out).wrote).toBe(true);
  expect(read(inbox)).toBe(keep + "- [ ] 下一项\n");
  expect(read(dest)).toBe(previous + block.replace(child + "\n      >", child + " agent:sample-worker\n      >"));
  const prompt = JSON.parse(read(join(root, "launch.json"))).task;
  expect(prompt).toContain("只校对终稿");
  expect(prompt).toContain("来源文件 " + dest);
  expect(prompt).toContain("--nth 4");
  expect(prompt).toContain(`bun ${Bun.$.escape(join(bin, "attach.js"))} "<事项当前整行>" --space demo`);
});

test("move 拒绝未知项目，保留收件箱例外", async () => {
  sessions();
  save("config.json", { lang: "en" });
  const result = cli("item", "move", task, "--to", "unknown");
  expect(result.code).toBe(1);
  expect(result.err).toContain("unknown” was not found");
  expect(await Bun.file(join(data, "todo/unknown.md")).exists()).toBe(false);
  expect(read(join(data, "todo/demo.md"))).toBe(task + "\n");
  rmSync(join(root, "state.json"));
  expect(cli("item", "move", task, "--to", "_inbox").code).toBe(0);
  expect(read(join(data, "todo/_inbox.md"))).toBe(task + "\n");
});

test("刷新保留各机器的启动命令，菜单仅列已安装并把默认项放首位", async () => {
  await cache("sample-host", [entry("reader")]);
  const result = await cache("sample-remote", [entry("other"), entry("writer"), entry("missing", false)]);
  expect(installedAgents(result, "sample-host", "writer").map((a) => a.key)).toEqual(["reader"]);
  expect(installedAgents(result, "sample-remote", "writer").map((a) => a.key)).toEqual(["writer", "other"]);
  expect(JSON.parse(read(join(data, "agents.json"))).machines["sample-host"]).toMatchObject({
    machine: "sample-host", updatedAt: expect.any(String), agents: [entry("reader")],
  });
});

test("派发缺缓存、未安装或机器列表缺 key 时给出刷新方法和可用 key", async () => {
  sessions();
  let r = cli("dispatch", task, "--agent", "absent");
  expect(r.code).toBe(1);
  expect(r.err).toContain("打开一次面板以刷新 agent 列表");
  expect(r.err).toContain("可用的 key：无");
  await cache(hostname(), [entry("reader"), entry("absent", false)]);
  r = cli("dispatch", task, "--agent", "absent");
  expect(r.code).toBe(1);
  expect(r.err).toContain("可用的 key：reader");
  sessions({ machine: "sample-remote" });
  r = cli("dispatch", task, "--agent", "reader");
  expect(r.code).toBe(1);
  expect(r.err).toContain("可用的 key：无");
  expect(await Bun.file(join(root, "launch.json")).exists()).toBe(false);
});

test("dispatch 使用目标机器缓存和两种任务参数形式，按配置的 space 和标签找中枢", async () => {
  const machine = "sample-remote";
  sessions({ machine });
  const worker = entry("writer");
  await cache(hostname(), [{ ...worker, run: ["local-writer"] }]);
  await cache(machine, [worker]);
  const config = { hubSpace: "inbox", policy: { defaultAgent: "writer" } };
  save("config.json", config);
  const r = cli("dispatch", task);
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out)).toMatchObject({ wrote: true, reportTo: "sample-hub", agent: "writer" });
  const launched = JSON.parse(read(join(root, "launch.json")));
  expect(launched.argv).toEqual(worker.run);
  expect(launched.task).toContain(`在派发主机 ${hostname()} 上`);
  expect(launched.task).toContain(reportPath + " sample-hub");
  expect(launched.task).toContain("继续派发");
  expect(read(join(data, "todo/demo.md"))).toContain("agent:sample-worker");

  rmSync(join(root, "launch.json"));
  writeFileSync(join(data, "todo/demo.md"), task + "\n");
  save("config.json", { ...config, agents: { writer: { extraArgs: ["--plain"], taskArg: ["--message"] } } });
  expect(cli("dispatch", task, "--agent", "writer").code).toBe(0);
  const inline = JSON.parse(read(join(root, "launch.json")));
  expect(inline.argv).toEqual([...worker.run, "--plain", "--message", launched.task]);
  expect(inline.task).toBeUndefined();
});

test("leader 派发的子会话以 leader 为父节点，并得到继续派发与回报路径", async () => {
  sessions();
  const stateFile = join(root, "state.json");
  const state = JSON.parse(read(stateFile));
  const leader = {
    address: "sample-leader", agent: "codex", state: "live",
    foreground: { name: "codex" }, status: { app: "codex", state: "idle" },
    labels: { "todo.role": "lead" },
  };
  state.terminals.push(leader);
  state.spaces[0].tabs.push({ terminals: [{ terminal: leader.address }] });
  writeFileSync(stateFile, JSON.stringify(state));
  await cache(hostname(), [entry("writer")]);
  env.HC_TERMINAL_ID = leader.address;

  const result = cli("dispatch", task, "--space", "demo", "--agent", "writer");
  expect(result.code, result.err).toBe(0);
  expect(JSON.parse(result.out)).toMatchObject({
    parent: leader.address, reportTo: leader.address, lead: leader.address,
  });
  expect(JSON.parse(read(join(root, "launch.json")))).toMatchObject({
    parent: leader.address, space: "sample-project", tab: "sample-tab",
  });
  const prompt = JSON.parse(read(join(root, "launch.json"))).task;
  expect(prompt).toContain(reportPath + " " + leader.address);
  expect(prompt).toContain("继续派发");
});

test("并发上限按 hc 的 live 状态和 app 计数，续推已有会话不占新名额", async () => {
  const worker = { agent: "sample-app", state: "live", address: "sample-active" };
  const config = { agents: { writer: { app: worker.agent } }, policy: { limits: { writer: 1 } } };
  save("config.json", config);
  await cache(hostname(), [entry("writer")]);
  sessions({ workers: [worker] });
  const full = cli("dispatch", task, "--agent", "writer");
  expect(full.code).toBe(1);
  expect(full.err).toContain("并发上限（1/1）");
  expect(await Bun.file(join(root, "launch.json")).exists()).toBe(false);

  sessions({ workers: [{ ...worker, state: "finished" }] });
  expect(cli("dispatch", task, "--agent", "writer").code).toBe(0);
  rmSync(join(data, "agents.json"));
  writeFileSync(join(data, "todo/demo.md"), task + "\n");
  expect(cli("dispatch", task, "--to", "sample-hub").code).toBe(0);
});

test("联络员默认关闭，启用后按自己的 agent 配置和缓存启动", async () => {
  expect(cli("decide", "start-liaison", "demo").err).toContain("未配置联络员");
  const pending = task + " #介入";
  writeFileSync(join(data, "todo/demo.md"), pending + "\n");
  expect(cli("decide", "ask", pending).out).toContain("面板会提醒用户");
  sessions();
  save("config.json", { policy: { liaisonAgent: "reader" } });
  await cache(hostname(), [entry("reader")]);
  expect(cli("decide", "start-liaison", "demo").code).toBe(0);
  const launch = JSON.parse(read(join(root, "launch.json")));
  expect(launch.argv).toEqual(entry("reader").run);
  expect(launch.task).toContain(join(data, "skill/roles/liaison.md"));
});

test("leader 退回 shell 时 --folder 仍优先返回它声明的目录", () => {
  const shell = { state: "live", foreground: { argv: ["/bin/zsh"] }, status: null };
  const worker = { ...shell, address: "worker", labels: { "todo.folder": "/worker" } };
  const leader = { ...shell, address: "leader", labels: { "todo.role": "lead", "todo.folder": "/declared" } };
  const space = { name: "demo", folder: "/registered", tabs: [
    { terminals: [{ terminal: worker.address }] }, { terminals: [{ terminal: leader.address }] },
  ] };
  const folder = () => {
    writeFileSync(join(root, "state.json"), JSON.stringify({ spaces: [space], terminals: [worker, leader] }));
    return cli("lead", "demo", "--folder").out.trim();
  };
  expect(folder()).toBe("/declared");
  expect(cli("lead", "demo").code).toBe(1);
  delete leader.labels["todo.folder"];
  expect(folder()).toBe("/worker");
  delete worker.labels["todo.folder"];
  expect(folder()).toBe("/registered");
});

test("旧联络员标签跳过 shell，允许接替，blocked 时保留在任并提示人工处理", async () => {
  sessions();
  save("config.json", { hubSpace: "inbox", policy: { liaisonAgent: "reader" } });
  await cache(hostname(), [entry("reader")]);
  const stateFile = join(root, "state.json");
  const state = JSON.parse(read(stateFile));
  const shell = { address: "old", state: "live", foreground: { name: "zsh", argv: ["/bin/zsh"] },
    status: null, labels: { "todo.role": "liaison" } };
  state.terminals.push(shell);
  const inProject = [{ terminal: shell.address }];
  state.spaces[0].tabs.push({ terminals: inProject });
  writeFileSync(stateFile, JSON.stringify(state));
  const pending = task + " #介入";
  writeFileSync(join(data, "todo/demo.md"), pending);
  expect(cli("decide", "ask", pending).err).toContain("start-liaison");
  expect(cli("decide", "start-liaison", "demo").code).toBe(0);

  const liaison = { ...shell, address: "replacement", foreground: { name: "agy", argv: ["agy"] },
    status: { app: "antigravity", state: "blocked" } };
  state.terminals.push(liaison);
  inProject.push({ terminal: liaison.address });
  writeFileSync(stateFile, JSON.stringify(state));
  expect(cli("lead", "demo", "--role", "liaison").out.trim()).toBe(liaison.address);
  expect(cli("decide", "start-liaison", "demo").code).toBe(4);
  expect(cli("decide", "ask", pending).code).toBe(4);
  expect(await Bun.file(join(root, "sent.jsonl")).exists()).toBe(false);
  liaison.status.state = "done";
  writeFileSync(stateFile, JSON.stringify(state));
  expect(cli("decide", "ask", pending).code).toBe(0);
  expect(JSON.parse(read(join(root, "sent.jsonl")))).toMatchObject({ to: liaison.address });
});

test("项目级通知可找在岗中枢；派发给在岗负责人时提供直接汇报命令", async () => {
  sessions();
  save("config.json", { hubSpace: "inbox", policy: { defaultAgent: "reader" } });
  await cache(hostname(), [entry("reader")]);
  const stateFile = join(root, "state.json");
  const state = JSON.parse(read(stateFile));
  const lead = { address: "owner", state: "live", labels: { "todo.role": "lead" },
    foreground: { name: "2.0", argv: ["claude"] }, status: { app: "claude-code", state: "done" } };
  state.terminals.push(lead);
  state.spaces[0].tabs.push({ terminals: [{ terminal: lead.address }] });
  writeFileSync(stateFile, JSON.stringify(state));
  expect(JSON.parse(cli("dispatch", task).out).reportTo).toBe(lead.address);
  expect(JSON.parse(read(join(root, "launch.json"))).task).toContain(reportPath + " owner");

  lead.status.state = "blocked";
  writeFileSync(stateFile, JSON.stringify(state));
  expect(cli("lead", "--owner", "demo", "--send", "稍后汇报").code).toBe(4);
  expect(await Bun.file(join(root, "sent.jsonl")).exists()).toBe(false);
  writeFileSync(join(data, "todo/demo.md"), task);
  const blocked = cli("dispatch", task);
  expect(JSON.parse(blocked.out).reportTo).toBe(lead.address);
  expect(blocked.err).toContain("blocked");

  const shell = { foreground: { name: "zsh", argv: ["/bin/zsh"] }, status: null };
  Object.assign(lead, shell);
  writeFileSync(stateFile, JSON.stringify(state));
  expect(cli("lead", "--owner", "demo", "--send", "已完成").out.trim()).toBe("sample-hub");
  const sent = read(join(root, "sent.jsonl"));
  expect(JSON.parse(sent)).toMatchObject({ to: "sample-hub", message: "已完成" });
  Object.assign(state.terminals.find(t => t.address === "sample-hub"), shell);
  writeFileSync(stateFile, JSON.stringify(state));
  expect(cli("lead", "--owner", "demo", "--send", "再报").err).toContain("未在岗");
  writeFileSync(join(data, "todo/demo.md"), task);
  expect(cli("dispatch", task, "--to", lead.address).code).toBe(1);
  const dispatch = cli("dispatch", task);
  expect(JSON.parse(dispatch.out).reportTo).toBeNull();
  expect(dispatch.err).toContain("未在岗");
  expect(cli("item", "comment", "--title", "校对目录", "意见").err).toContain("未在岗");
  expect(read(join(root, "sent.jsonl"))).toBe(sent);
});

test("查找角色保留休眠会话，只在发送时唤醒，重新确认前台及 blocked", async () => {
  sessions();
  const stateFile = join(root, "state.json");
  const state = JSON.parse(read(stateFile));
  const owner = state.terminals[1];
  owner.labels = { "todo.role": "lead", "alma.session": "codex:id:sample-session" };
  state.spaces[0].tabs.push({ terminals: [{ terminal: owner.address }] });
  const pane = { pane_id: `hc:${owner.address}`, agent: "codex", agent_session: { value: "sample-session" },
    args: ["--model", "test model"], cwd: "/sample dir", asleep: true };
  mkdirSync(env.ALMA_HERDR_SHARED_DIR);
  const sleepFile = join(env.ALMA_HERDR_SHARED_DIR, "sleeping.json");
  writeFileSync(sleepFile, JSON.stringify({ panes: [pane] }));
  env.HC_TERMINAL_ID = "sample-sender";
  const requests = [];
  let outcome;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
    requests.push([req.method, new URL(req.url).pathname, await req.json()]);
    if (outcome === "missing") return new Response(null, { status: 404 });
    rmSync(sleepFile);
    setTimeout(() => {
      owner.foreground = { name: "codex" };
      owner.status = { app: "codex", state: outcome };
      writeFileSync(stateFile, JSON.stringify(state));
    }, 80);
    return Response.json({ ok: true });
  } });
  env.ALMA_PORT = String(server.port);
  const send = async (status) => {
    outcome = status;
    if (status !== "gone") writeFileSync(sleepFile, JSON.stringify({ panes: [pane] }));
    owner.foreground = { name: "zsh" };
    owner.status = null;
    writeFileSync(stateFile, JSON.stringify(state));
    const proc = Bun.spawn([process.execPath, join(bin, "lead.js"), "--owner", "demo", "--send", "汇报"],
      { cwd: root, env, stderr: "pipe", stdout: "pipe" });
    return { code: await proc.exited, err: await new Response(proc.stderr).text() };
  };
  const sent = join(root, "sent.jsonl");
  try {
    owner.foreground = { name: "zsh" };
    owner.status = null;
    writeFileSync(stateFile, JSON.stringify(state));
    expect(cli("lead", "demo").out.trim()).toBe(owner.address);
    expect(requests).toHaveLength(0);
    expect((await send("blocked")).code).toBe(4);
    expect(await Bun.file(sent).exists()).toBe(false);
    expect((await send("idle")).code).toBe(0);
    expect(JSON.parse(read(sent))).toEqual({ to: owner.address, message: "汇报", from: "sample-sender" });

    state.resume = owner.address;
    expect((await send("missing")).code).toBe(0);
    const deliveries = read(sent).trim().split("\n").map(line => JSON.parse(line));
    expect(deliveries.slice(1)).toEqual([
      { to: owner.address, message: "cd -- '/sample dir' && 'codex' '--no-daemon' '--model' 'test model' 'resume' 'sample-session'" },
      deliveries[0],
    ]);
    expect(requests).toEqual(Array(3).fill(["POST", "/api/herdr/wake", { pane: pane.pane_id }]));

    rmSync(sleepFile);
    const gone = await send("gone");
    expect(gone.code).toBe(1);
    expect(gone.err).toContain(owner.address);
    expect(gone.err).toContain("sample-session");
    expect(read(sent).trim().split("\n")).toHaveLength(3);
  } finally {
    server.stop(true);
  }
});

test("setup renders both vocabularies and reports missing, outdated and matching skill versions", () => {
  const status = () => JSON.parse(cli("setup", "status").out);
  expect(status()).toMatchObject({ config: { configured: false }, agentCache: null, skill: { matches: false } });
  for (const lang of ["zh", "en"]) {
    save("config.json", { lang, todoDir: "custom tasks", hubSpace: "library" });
    expect(cli("setup", "render-skill").code).toBe(0);
    const first = readGuides();
    expect(first[0]).toContain("\nname: docket\n");
    const all = first.join("\n");
    expect(all).not.toContain("{{");
    for (const tag of Object.values(protocol[lang].tags)) expect(all).toContain("#" + tag);
    for (const event of Object.values(protocol[lang].events)) expect(all).toContain(event);
    expect(all).toContain(join(data, "custom tasks"));
    expect(first[1]).toContain(join(bin, "dispatch.js"));
    for (const guide of [first[0], first[1], first[3]])
      expect(guide).toContain(lang === "zh" ? "不自动转发" : "automatically");
    for (const guide of [first[0], first[1]]) {
      expect(guide).toContain(lang === "zh" ? "执行前先检查已有子事项和负责会话" : "owners at every level check existing child tasks and their sessions");
      expect(guide).toContain(lang === "zh" ? "小范围工作可自行完成" : "do small scoped work yourself");
      expect(guide).toContain("--to");
      expect(guide).toContain("--agent");
      expect(guide).toContain(lang === "zh" ? "审批、暂停和用户验收" : "approvals, holds and user acceptance");
      expect(guide).toContain("--reason");
      expect(guide).toContain(lang === "zh" ? "授权范围" : "existing authorization");
    }
    expect(first[3]).toContain("library");
    expect(status().skill).toEqual({ modVersion: manifest.version, renderedVersion: manifest.version, matches: true });
    expect(cli("setup", "render-skill").code).toBe(0);
    expect(readGuides()).toEqual(first);
  }
  const path = join(data, "skill/SKILL.md");
  writeFileSync(path, read(path).replace(`version: "${manifest.version}"`, 'version: "older"'));
  expect(status().skill).toMatchObject({ renderedVersion: "older", matches: false });
  expect(JSON.parse(cli("config").out).skill).toEqual(status().skill);
});

test.each(["zh", "en"])("render-skill adds a single optional notes reference to each %s guide", (lang) => {
  const notesFile = join(root, "personal rules.md");
  const render = (policy) => {
    save("config.json", { lang, policy });
    expect(cli("setup", "render-skill").code).toBe(0);
    return readGuides();
  };
  const original = render();
  const prefix = lang === "zh" ? "同时阅读" : "Also read";
  for (const guide of original) expect(guide).not.toContain(prefix);
  const line = lang === "zh" ? `同时阅读 \`${notesFile}\`。` : `Also read \`${notesFile}\`.`;
  const expected = original.map(guide => `${guide}\n${line}\n`);
  expect(render({ notesFile })).toEqual(expected);
  expect(render({ notesFile })).toEqual(expected);
  expect(render()).toEqual(original);
});

test("render-skill rejects a relative notes path", () => {
  save("config.json", { lang: "en", policy: { notesFile: "rules.md" } });
  const result = cli("setup", "render-skill");
  expect(result.code).toBe(1);
  expect(result.err).toContain("policy.notesFile must be an absolute path");
});

test("link-skill is repeatable and preserves an occupied destination", () => {
  const directory = join(root, "agent skills");
  expect(cli("setup", "link-skill", directory).code).toBe(1);
  expect(cli("setup", "render-skill").code).toBe(0);
  for (let i = 0; i < 2; i++) expect(cli("setup", "link-skill", directory).code).toBe(0);
  const link = join(directory, "docket");
  expect(readlinkSync(link)).toBe(join(data, "skill"));
  rmSync(link);
  writeFileSync(link, "keep");
  const result = cli("setup", "link-skill", directory);
  expect(result.code).toBe(1);
  expect(result.err).toContain("Conflict");
  expect(read(link)).toBe("keep");
});

test("归档位于自定义目录的项目子目录，cleanup dry-run 从相同位置读取", () => {
  const folder = join(root, "示例项目");
  mkdirSync(folder);
  save("config.json", { todoDir: "~/示例项目" });
  writeFileSync(join(folder, "list.md"), "- [x] 示例归档 done:2001-01-02 agent:sample-hub\n");
  expect(cli("archive").code).toBe(0);
  expect(read(join(folder, "archive/list/2001-01.md"))).toContain("示例归档");
  expect(read(join(data, "todo/demo.md"))).toBe(task + "\n");
  sessions();
  const result = cli("cleanup", "--dry-run");
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out)).toMatchObject({ dryRun: true, closed: [], unmatched: ["sample-decoy"] });
});

async function testPanel(host = {}, ui = {}) {
  mock.module("gpui-kit", () => ({ View: class {}, div: null, image: null, PathBuilder: null, Background: null, ...ui }));
  mock.module("gpui-base", () => ({ v_flex: null, h_flex: null, InputState: null, Input: null, ScrollHandle: null, ...ui }));
  mock.module("herdr", () => ({
    theme: null, appHome: null, window: null, settings: () => ({ zoom: 1 }), knownAgents: null, readTextFile: null, writeTextFile: null,
    watchFolder: null, checking: () => false, notify: null, setBadge: null, props: null, closeOverlay: null, openOverlay: null, nextCommand: null,
    shared: null, setShared: null, focused: null, spaces: null, panes: null, agents: null, run: null, hc: null,
    exec: (program, args, { cwd }) => {
      const r = Bun.spawnSync([program, ...args], { cwd, env });
      return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
    },
    ...host,
  }));
  const { default: Todo } = await import("../main.js");
  const panel = new Todo();
  panel.dir = join(import.meta.dir, "..");
  return panel;
}

test("目录监听被拒绝时退避重试、挂住时按分钟兜底重读，读取和监听失败各只提醒一次", async () => {
  const messages = [];
  let watches = 0, cancels = 0, panel;
  const watchOnce = (promise) => Object.assign(promise, { cancel: () => cancels++ });
  panel = await testPanel({
    watchFolder: () => {
      if (++watches <= 2) return watchOnce(Promise.reject(Error("already watching 64 folders")));
      if (watches === 3) return watchOnce(new Promise(() => {})); // 宿主监听再也不返回
      panel.quick = true; // 第 4 次空批次刷新后结束循环
      return watchOnce(Promise.resolve([]));
    },
    notify: (notice) => messages.push(notice.title),
  });
  let loads = 0;
  const sleeps = [];
  panel.config = JSON.parse(cli("config").out).config;
  panel.setLanguage(panel.config.lang);
  panel.load = async () => {
    if (++loads <= 2) throw Error("read failed");
  };
  await panel.loadAndWatch({ notify() {}, sleep: async (ms) => { sleeps.push(ms); } }, ["demo.md"]);
  expect(watches).toBe(4);
  expect(loads).toBe(5);
  expect(cancels).toBe(4);
  expect(sleeps).toEqual([60_000, 2_000, 60_000, 4_000, 60_000, 60_000]);
  expect(messages.filter(title => title.includes("read failed"))).toHaveLength(1);
  expect(messages.filter(title => title === panel.ui.watchError)).toHaveLength(1);
  expect(panel.ready).toBe(true);
});

test("面板重列文件，使用各文件的原文重试写入；从收件箱派发同名行", async () => {
  sessions();
  await cache(hostname(), [entry("writer")]);
  save("config.json", { hubSpace: "inbox" });
  const dir = join(data, "todo");
  const optional = async (path) => await Bun.file(path).exists() ? read(path) : null;
  const writes = [];
  const panel = await testPanel({
    readTextFile: optional,
    writeTextFile: async (path, text, expected) => {
      writes.push([path, expected]);
      if (await optional(path) !== expected) throw Error("stale");
      writeFileSync(path, text);
    },
    focused: () => ({ space: "sample-project" }),
    spaces: () => [{ id: "sample-project", name: "demo" }],
  });
  panel.config = JSON.parse(cli("config").out).config;
  panel.setLanguage(panel.config.lang);
  panel.busy = new Set();
  let pending;
  const cx = { notify() {}, spawn(fn) { pending = fn(cx); } };
  await panel.load(cx);
  panel.edit(cx, "_inbox.md", () => task + "\n  > inbox prompt\n");
  await pending;
  expect(writes[0]).toEqual([join(dir, "_inbox.md"), null]);
  const demo = join(dir, "demo.md");
  writeFileSync(demo, task + "\n  > project prompt\n");
  panel.edit(cx, "demo.md", (s) => s + "- [ ] New\n");
  await pending;
  expect(writes.slice(1)).toEqual([[demo, task + "\n"], [demo, task + "\n  > project prompt\n"]]);
  expect(panel.items().filter(it => it.line === task).map(it => it.group)).toEqual([null, "demo"]);
  const inboxItem = panel.items().find(it => it.group === null);
  panel.dispatch(cx, inboxItem, { agent: "writer" });
  await pending;
  expect(JSON.parse(read(join(root, "launch.json"))).task).toContain("inbox prompt");
  expect(read(demo)).toBe(task + "\n  > project prompt\n- [ ] New\n" + task + " agent:sample-worker\n  > inbox prompt\n");
  rmSync(join(dir, "_inbox.md"));
  writeFileSync(join(dir, "index.md"), "- [ ] Index");
  await panel.load(cx);
  expect([...panel.files.keys()]).toEqual(["demo.md", "index.md"]);
});

test("panel cleanup previews candidates when disabled and closes eligible tabs by default", async () => {
  const worker = { address: "sample-done", state: "live", status: "done", labels: { "todo.managed": "1" } };
  sessions({ workers: [worker] });
  const stateFile = join(root, "state.json");
  const state = JSON.parse(read(stateFile));
  state.spaces[0].tabs.push({ id: "finished-tab", terminals: [{ terminal: worker.address }] });
  writeFileSync(stateFile, JSON.stringify(state));
  writeFileSync(join(data, "todo/demo.md"), "- [x] Finished agent:sample-done done:2001-01-02\n");

  const panel = await testPanel();
  const log = spyOn(console, "log").mockImplementation(() => {});
  try {
    for (const policy of [{ autoCleanup: false }, {}, { autoCleanup: true }]) {
      save("config.json", { policy });
      panel.config = JSON.parse(cli("config").out).config;
      await panel.archiveAndCleanup();
      const [prefix, json] = log.mock.lastCall;
      expect(prefix).toBe("docket: cleanup");
      const report = JSON.parse(json);
      const preview = policy.autoCleanup === false;
      expect(report.dryRun).toBe(preview);
      expect(report.wouldClose.map(t => t.tab)).toEqual(preview ? ["finished-tab"] : []);
      expect(report.closed.map(t => t.tab)).toEqual(preview ? [] : ["finished-tab"]);
      const receipt = Bun.file(join(root, "closed.jsonl"));
      expect(await receipt.exists()).toBe(!preview);
      if (!preview) {
        expect(JSON.parse((await receipt.text()).trim())).toEqual({ id: "finished-tab", confirmed: true });
        rmSync(receipt.name);
      }
    }
  } finally {
    log.mockRestore();
  }
});

test("language falls back to LANG only when the config omits it", () => {
  const language = () => JSON.parse(cli("config").out).config.lang;
  for (const [locale, expected] of [["zh_TW.UTF-8", "zh"], ["en_GB.UTF-8", "en"], ["C", "en"], ["", "en"]]) {
    env.LANG = locale;
    expect(language()).toBe(expected);
  }
  delete env.LANG;
  expect(language()).toBe("en");
  save("config.json", { lang: "zh" });
  expect(language()).toBe("zh");
  env.LANG = "zh_CN.UTF-8";
  save("config.json", { lang: "en" });
  expect(language()).toBe("en");
});

for (const lang of ["en", "zh"]) {
  test(`delivered ${lang} wake messages refer to sections in the rendered role guides`, () => {
    sessions();
    const stateFile = join(root, "state.json");
    const state = JSON.parse(read(stateFile));
    const liaison = { address: "sample-liaison", state: "live", foreground: { name: "agy" }, status: { app: "antigravity", state: "done" }, labels: { "todo.role": "liaison" } };
    state.terminals.push(liaison);
    state.spaces[0].tabs.push({ terminals: [{ terminal: liaison.address }] });
    writeFileSync(stateFile, JSON.stringify(state));
    save("config.json", { lang, hubSpace: "inbox", policy: { liaisonAgent: "reader" } });
    expect(cli("setup", "render-skill").code).toBe(0);

    const { tags, events } = protocol[lang];
    const cases = [
      ["item", "confirm", tags.approval, "confirm"],
      ["item", "accept", tags.acceptance, "accept"],
      ["item", "reject", tags.acceptance, "reject", "Fix the title"],
      ["item", "comment", null, "comment", "Check the index"],
      ["decide", "answer", tags.intervention, "decision", "Use the draft"],
      ["decide", "ask", tags.intervention, "ask"],
    ];
    const leaderGuide = JSON.parse(cli("config").out).leaderGuide;
    expect(leaderGuide).toBe(join(data, "skill/roles/leader.md"));
    for (const [script, command, tag, event, ...notes] of cases) {
      const line = task + (tag ? " #" + tag : "");
      writeFileSync(join(data, "todo/demo.md"), line + "\n");
      expect(cli(script, command, line, ...notes).code).toBe(0);
      const { to, message } = JSON.parse(read(join(root, "sent.jsonl")).trimEnd().split("\n").at(-1));
      expect(to).toBe(event === "ask" ? liaison.address : "sample-hub");
      const ref = lang === "en"
        ? message.match(/See “(?<heading>[^”]+)” in `(?<file>[^`]+)`\.$/u)
        : message.match(/见「(?<file>[^」]+)」中的“(?<heading>[^”]+)”。$/u);
      expect(ref).not.toBeNull();
      const { file, heading } = ref.groups;
      expect(file).toBe(event === "ask" ? join(data, "skill/roles/liaison.md") : leaderGuide);
      const section = read(file).split(/^## /m).find(s => s.startsWith(heading + "\n"));
      expect(section).toBeDefined();
      expect(section).toContain(event === "ask" ? "#" + tags.intervention : events[event]);
    }
  });
}

test("English CLI events write readable threads and wake the owner in English", () => {
  sessions();
  save("config.json", { lang: "en", hubSpace: "inbox" });
  const path = join(data, "todo/demo.md");
  const saveTask = (line) => writeFileSync(path, line + "\n");
  const run = (name, ...args) => {
    const result = cli(name, ...args);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    return parse(read(path))[0];
  };
  const messages = () => read(join(root, "sent.jsonl")).trim().split("\n").map((s) => JSON.parse(s));
  const pending = "- [ ] Sample #to-confirm #confirm";
  saveTask(pending);
  expect(cli("dispatch", pending).code).toBe(3);
  const approved = run("item", "confirm", pending);
  expect(approved.line).toBe("- [ ] Sample #confirm");
  expect(approved.tags).toEqual(["confirm"]);
  const item = run("item", "comment", approved.line, "Add a caption");
  expect(item.comments).toEqual([{ date: expect.any(String), done: false, text: "Add a caption" }]);
  const date = item.comments[0].date;
  expect(item.prompt).toBe(`User comment (${date}, pending): Add a caption`);
  expect(cli("comment", "list").out).toContain("Add a caption");
  const replied = run("comment", "done", approved.line, "Caption added");
  expect(replied.prompt).toBe(`User comment (${date}, resolved): Add a caption\nReply (${date}, leader): Caption added`);
  expect(replied.comments).toEqual([{ date, done: true, text: "Add a caption" }]);

  saveTask("- [ ] Cover #needs-you");
  expect(cli("decide", "list").out).toContain("Cover");
  const decided = run("decide", "answer", "- [ ] Cover #needs-you", "Use blue");
  expect(decided.line).toBe("- [ ] Cover");
  expect(decided.prompt).toBe(`Decision (${date}, user): Use blue`);
  expect(decided.thread[0].text).toBe("Use blue");

  saveTask("- [ ] Caption #待验收 #review");
  const rejected = run("item", "reject", "- [ ] Caption #待验收 #review", "Fix spelling");
  expect(rejected.line).toBe("- [ ] Caption #review");
  expect(rejected.prompt).toBe(`Review feedback (${date}): Fix spelling`);
  expect(rejected.thread[0].text).toBe("Fix spelling");

  saveTask("- [ ] Caption #to-accept #review");
  const accepted = run("item", "accept", "- [ ] Caption #to-accept #review");
  expect(accepted.done).toBe(true);
  expect(accepted.flags).toEqual([]);
  expect(accepted.tags).toEqual(["review"]);
  const sent = messages();
  expect(sent.map((e) => e.to)).toEqual(Array(5).fill("sample-hub"));
  expect(sent.map((e) => e.message.split("“")[0])).toEqual([
    "The user confirmed ", "The user commented on ", "The user decided on ", "The user sent back ", "The user accepted ",
  ]);
});

test.each(["zh", "en"])("%s 负责会话自主确认和验收记录依据，不发送用户事件或误改同名事项", lang => {
  save("config.json", { lang });
  env.HC_TERMINAL_ID = "sample-worker";
  const { approval, acceptance } = protocol[lang].tags;
  const path = join(data, "todo/demo.md"), other = join(data, "todo/other.md");
  const line = `- [ ] Task agent:sample-worker id:demo-task #${approval} #keep`;
  writeFileSync(path, line + "\n  Existing detail\n  > Instructions\n");
  writeFileSync(other, line + "\n");
  expect(cli("item", "confirm", line, "--space", "demo", "--reason", "Already authorized").code).toBe(0);
  let [it] = parse(read(path));
  expect(it.done).toBe(false);
  expect(it.flags).toEqual([]);
  expect(it.agent).toBe("sample-worker");
  expect(it.thread).toHaveLength(1);
  expect(it.thread[0].meta).toEndWith("，sample-worker");
  expect(it.thread[0].text).toContain("Already authorized");
  expect(it.status.text).toContain("Already authorized");
  expect(cli("item", "accept", it.line, "--space", "demo", "--reason", "Verified offline\nchecks").code).toBe(0);
  [it] = parse(read(path));
  expect(it.done).toBe(true);
  expect(it.doneAt).toBe(ymd(new Date()));
  expect(it.flags).toEqual([]);
  expect(it.tags).toContain("keep");
  expect(it.detail).toBe("Existing detail");
  expect(it.prompt).toContain("Instructions");
  expect(it.thread).toHaveLength(2);
  expect(it.thread[1].text).toContain("Verified offline checks");
  expect(read(other)).toBe(line + "\n");
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
  const done = read(path);
  expect(cli("item", "accept", it.line, "--space", "demo", "--reason", "Again").code).toBe(1);
  expect(read(path)).toBe(done);

  const duplicate = `  - [ ] Child #${acceptance}`;
  const text = ["- [ ] Parent", duplicate, duplicate, "    Existing child detail", "- [ ] Other", ""].join("\n");
  writeFileSync(path, text);
  expect(cli("item", "accept", duplicate, "--space", "demo", "--nth", "1", "--reason", "Verified child").code).toBe(0);
  const [parent, first, second, unrelated] = parse(read(path));
  expect(parent.done).toBe(false);
  expect(first.line).toBe(duplicate);
  expect(first.status).toBeNull();
  expect(second.done).toBe(true);
  expect(second.detail).toBe("Existing child detail");
  expect(second.thread[0].text).toContain("Verified child");
  expect(unrelated.line).toBe("- [ ] Other");
});

test("自主验收保留人工决定、未完子事项和依赖，普通用户操作仍按原标签校验", () => {
  const path = join(data, "todo/demo.md");
  for (const [cmd, text] of [
    ["accept", "- [ ] Task #待确认 #待验收"],
    ["accept", "- [ ] Task #介入 #待验收"],
    ["confirm", "- [ ] Task #待确认 #介入"],
    ["confirm", "- [x] Task #待确认"],
    ["accept", "- [ ] Task\n  - [ ] Child"],
    ["accept", "- [ ] Task\n  - [x] Child\n    - [ ] Grandchild"],
    ["accept", "- [ ] Task dep:missing"],
    ["accept", "- [ ] Task dep:other\n- [ ] Prerequisite id:other"],
  ]) {
    writeFileSync(path, text);
    expect(cli("item", cmd, text.split("\n")[0], "--reason", "Evidence").code).toBe(1);
    expect(read(path)).toBe(text);
  }
  const text = "- [ ] Task dep:other\n  - [x] Child\n- [x] Prerequisite id:other\n";
  writeFileSync(path, text);
  expect(cli("item", "accept", "- [ ] Task dep:other", "--reason", "All verified").code).toBe(0);
  expect(parse(read(path))[0].done).toBe(true);
  writeFileSync(path, "- [ ] Task\n");
  expect(cli("item", "accept", "- [ ] Task").code).toBe(1);
  for (const args of [
    ["accept", "- [ ] Task", "--reason"],
    ["accept", "- [ ] Task", "--reason", " "],
    ["status", "- [ ] Task", "Status", "--reason", "Evidence"],
    ["comment", "- [ ] Task", "Text", "--reason", "Evidence"],
  ]) expect(cli("item", ...args).code).toBe(1);
  expect(read(path)).toBe("- [ ] Task\n");
});

test("分类协调事项按同源导图检查成员，平铺成员完成后才能自主验收", () => {
  const path = join(data, "todo/demo.md");
  const owner = "- [ ] Coordinate id:docket-owner:demo.md//Section agent:sample-owner";
  const text = [owner, "- [ ] Flat member id:demo-member", "- [ ] Unrelated id:demo-other", ""].join("\n");
  save("config.json", { overviewGroups: { "demo.md": { title: "Demo", sections: [{ path: ["Section"], ids: ["demo-member"] }] } } });
  writeFileSync(path, text);
  expect(cli("item", "accept", owner, "--reason", "Verified").code).toBe(1);
  expect(read(path)).toBe(text);
  writeFileSync(path, text.replace("- [ ] Flat member", "- [x] Flat member"));
  expect(cli("item", "accept", owner, "--reason", "Members verified").code).toBe(0);
  const [coordinator, member, unrelated] = parse(read(path));
  expect(coordinator.done).toBe(true);
  expect(member.done).toBe(true);
  expect(unrelated.done).toBe(false);
});

test("“全部通过”确认态：超时、离开项目页、分组消失或无候选时取消，确认按首击快照执行并只发一条汇总", async () => {
  const notices = [], sent = [], timers = [];
  const panel = await testPanel({ notify: (n) => notices.push(n.title) });
  panel.setLanguage("zh");
  panel.wake = wakeMessages("zh", "guide");
  panel.filter = "project";
  const cx = { notify() {}, timer: { after: (_ms, f) => timers.push(f) } };
  // 和 Panel.edit 一样：缓存过期时第一轮写入冲突，按磁盘上的新内容重算一次。
  let disk = null;
  panel.edit = (_cx, file, f, done, unchanged) => {
    if (disk !== null) { f(panel.files.get(file)); panel.files.set(file, disk); disk = null; }
    const next = f(panel.files.get(file));
    if (next === panel.files.get(file)) return unchanged?.(cx);
    panel.files.set(file, next);
    done?.(cx);
  };
  panel.notifyOwner = (_cx, it, msg) => sent.push([it.group, msg]);
  const v1 = "- [ ] 回归 #待验收 agent:t1\n- [ ] 补文档 #待验收\n";
  const arm = (text = v1) => { panel.files = new Map([["demo.md", text]]); panel.acceptAll(cx, "demo.md", "demo"); return panel.bulk; };

  expect(arm().snapshot).toHaveLength(2);
  timers.at(-1)(cx);
  expect(panel.bulk).toBe(null);

  const stale = timers.length;
  arm();
  panel.filter = "recent";
  panel.keepBulk();
  expect(panel.bulk).toBe(null);
  panel.filter = "project";
  const fresh = arm();
  timers[stale](cx); // 旧计时器不清掉新的确认态
  panel.keepBulk();
  expect(panel.bulk).toBe(fresh);

  panel.files.set("demo.md", v1.replaceAll(" #待验收", ""));
  panel.keepBulk();
  expect(panel.bulk).toBe(null);
  arm();
  panel.files.delete("demo.md");
  panel.keepBulk();
  expect(panel.bulk).toBe(null);

  arm();
  const v2 = "- [ ] 回归 #待验收 agent:t2\n" + v1 + "- [ ] 新增 #待验收\n";
  panel.files.set("demo.md", v2);
  panel.acceptAll(cx, "demo.md", "demo");
  expect(panel.files.get("demo.md")).toBe(
    `- [ ] 回归 #待验收 agent:t2\n- [ ] 回归 #待验收 agent:t1\n- [x] 补文档 done:${ymd(new Date())}\n- [ ] 新增 #待验收\n`);
  expect(sent).toEqual([["demo", panel.wake.acceptMany(["补文档"])]]);
  expect(notices).toEqual([panel.ui.acceptStale(1)]);
  expect(panel.bulk).toBe(null);

  // 跳过提示按最终那一轮：缓存里还是首击时的内容，磁盘上已插入同名项；全部跳过时提示、不唤醒。
  arm();
  disk = v2;
  panel.acceptAll(cx, "demo.md", "demo");
  expect(panel.files.get("demo.md")).toBe(v2.replace("- [ ] 补文档 #待验收", `- [x] 补文档 done:${ymd(new Date())}`));
  expect(notices).toEqual([panel.ui.acceptStale(1), panel.ui.acceptStale(1)]);
  expect(sent).toHaveLength(2);
  arm("- [ ] 回归 #待验收 agent:t1\n");
  panel.files.set("demo.md", "- [ ] 回归 #待验收 agent:t2\n- [ ] 回归 #待验收 agent:t1\n");
  panel.acceptAll(cx, "demo.md", "demo");
  expect(notices).toHaveLength(3);
  expect(sent).toHaveLength(2);

  // 两个无 id、原行相同的父项（只靠详情区分），确认前子项从 Mac 挪到 Linux 下：勾 0 项、写 0 次、唤醒 0 次。
  const macLinux = "- [ ] 发布\n  Mac 版\n  - [ ] 回归 #待验收\n- [ ] 发布\n  Linux 版\n";
  const moved = "- [ ] 发布\n  Mac 版\n- [ ] 发布\n  Linux 版\n  - [ ] 回归 #待验收\n";
  const writes = [];
  const edit = panel.edit;
  panel.edit = (c, file, f, done, unchanged) => edit(c, file, f, (c) => { writes.push(file); done(c); }, unchanged);
  arm(macLinux);
  panel.files.set("demo.md", moved);
  panel.acceptAll(cx, "demo.md", "demo");
  expect(panel.files.get("demo.md")).toBe(moved);
  expect(writes).toEqual([]);
  expect(sent).toHaveLength(2);
  expect(notices.at(-1)).toBe(panel.ui.acceptStale(1));
});

test("进展页的“全部通过”复用侧栏的确认态：按项目卡片筛选、项目消失或无候选时取消，确认只写一次、只发一条汇总", async () => {
  const sent = [], timers = [], writes = [];
  const panel = await testPanel({ notify() {} });
  panel.setLanguage("zh");
  panel.wake = wakeMessages("zh", "guide");
  panel.board = true;
  panel.filter = "pending"; // 进展页实例沿用侧栏保存的页签，不能因此取消确认
  const cx = { notify() {}, timer: { after: (_ms, f) => timers.push(f) } };
  panel.edit = (_cx, file, f, done, unchanged) => {
    const next = f(panel.files.get(file));
    if (next === panel.files.get(file)) return unchanged?.(cx);
    panel.files.set(file, next);
    writes.push(file);
    done(cx);
  };
  panel.notifyOwner = (_cx, it, msg) => sent.push([it.group, msg]);
  const demo = "- [ ] 发布\n  - [ ] 回归 #待验收\n- [ ] 补文档 #待验收\n";
  const other = "- [ ] 其他 #待验收\n";
  const arm = () => {
    panel.files = new Map([["demo.md", demo], ["other.md", other]]);
    panel.acceptAll(cx, "demo.md", "demo");
    return panel.bulk;
  };
  // 进展页每次渲染调用 keepBulk(acceptFiles(全部事项, 卡片筛选))。
  const render = (pick) => panel.keepBulk(acceptFiles(panel.items(), pick));

  const armed = arm();
  render(undefined);
  render("demo");
  expect(panel.bulk).toBe(armed);
  render("other");
  expect(panel.bulk).toBe(null);

  arm();
  panel.files.set("demo.md", demo.replaceAll(" #待验收", ""));
  render(undefined);
  expect(panel.bulk).toBe(null);
  arm();
  panel.files.delete("demo.md");
  render(undefined);
  expect(panel.bulk).toBe(null);

  arm();
  panel.keepBulk(); // 侧栏的默认算法：不在“项目”页签就取消
  expect(panel.bulk).toBe(null);

  arm();
  render("demo");
  panel.acceptAll(cx, "demo.md", "demo");
  const today = ymd(new Date());
  expect(panel.files.get("demo.md")).toBe(`- [ ] 发布\n  - [x] 回归 done:${today}\n- [x] 补文档 done:${today}\n`);
  expect(panel.files.get("other.md")).toBe(other);
  expect(writes).toEqual(["demo.md"]);
  expect(sent).toEqual([["demo", panel.wake.acceptMany(["回归", "补文档"])]]);
  expect(panel.bulk).toBe(null);
});

// 能链式调用的替身元素：记下每个 id()，when 条件成立时照常展开，用来看一次渲染里出现了哪些行。
function fakeElements() {
  const ids = [];
  const el = new Proxy(() => {}, {
    get: (_t, k) => typeof k === "symbol" || k === "then" ? undefined : (...args) => {
      if (k === "id") ids.push(args[0]);
      if (k === "when" && args[0]) args[1](el);
      return el;
    },
    apply: () => el,
  });
  const make = () => el;
  return { ids, el, ui: { div: make, image: make, v_flex: make, h_flex: make, ScrollHandle: { new: make }, Input: { new: make }, InputState: { new: make } } };
}
const fakeHost = { spaces: () => [], agents: () => [], shared: () => null, setShared() {}, focused: () => null, props: () => null,
  checking: () => false, theme: () => theme, run() {} };
const theme = new Proxy({}, { get: () => "#000" });
// 测试里不跑 init，补上渲染要读的字段。
async function renderablePanel() {
  const { ids, el, ui } = fakeElements();
  const panel = await testPanel(fakeHost, ui);
  Object.assign(panel, { ages: new Map(), agePending: new Set(), busy: new Set(), processOpen: new Set(), expandedProjects: new Set(),
    picking: null, today: ymd(new Date()), config: { configured: true, policy: {} }, input: el, note: el, cmt: el });
  panel.setLanguage("zh");
  return { ids, panel };
}

test("进展页左表保留已完成父项下的未完成子项，并显示全部验收入口", async () => {
  const { ids, panel } = await renderablePanel();
  panel.board = true;
  panel.files = new Map([["demo.md", "- [x] 发布 done:2030-01-01\n  - [ ] 回归 #待验收\n  - [ ] 补文档 #待验收\n  - [ ] 普通子项\n- [ ] 其他\n"]]);
  const { renderProjects } = await import("../projects.js");
  renderProjects(panel, theme);
  expect(ids.filter((id) => String(id).startsWith("row-"))).toEqual(["row-4", "row-1", "row-2", "row-3"]);
  expect(ids).toContain("acc-all-demo.md");
});

test("进展页和侧栏重绘复用普通项目和分类项目的解析结果，只解析变化的文件", async () => {
  const { panel } = await renderablePanel();
  const { renderProjects } = await import("../projects.js");
  panel.filter = "project";
  panel.config.overviewGroups = { "office.md": { sections: [{ path: ["分组"], ids: ["job"] }] } };
  panel.files = new Map([["demo.md", "- [x] 旧项\n  - [ ] 继续"], ["office.md", "- [ ] 工作 id:job"]]);
  const parseFile = spyOn(await import("../todo.js"), "parseFile");
  const reads = () => parseFile.mock.calls.filter(([file, text]) => panel.files.get(file) === text).map(([file]) => file);
  try {
    panel.items();
    expect(reads()).toEqual(["demo.md", "office.md"]);
    parseFile.mockClear();
    for (const hideDone of [true, false, true]) {
      Object.defineProperty(panel, "hideDone", { value: hideDone, configurable: true });
      renderProjects(panel, theme);
      panel.renderPanel(theme);
      expect(reads()).toEqual([]);
    }
    panel.files.set("office.md", "- [ ] 更新 id:job");
    panel.renderPanel(theme);
    renderProjects(panel, theme);
    expect(reads()).toEqual(["office.md"]);
    expect(panel.items().at(-1).title).toBe("更新");
  } finally { parseFile.mockRestore(); }
});

test("侧栏一次渲染只解析一次事项，确认态仍按“项目”页签判断", async () => {
  const { panel } = await renderablePanel();
  panel.files = new Map([["demo.md", "- [ ] 回归 #待验收\n"]]);
  let reads = 0;
  const items = panel.items.bind(panel);
  panel.items = () => { reads++; return items(); };
  panel.filter = "project";
  panel.bulk = { file: "demo.md", snapshot: [] };
  panel.renderPanel(theme);
  expect(reads).toBe(1);
  expect(panel.bulk?.file).toBe("demo.md");
  panel.filter = "recent";
  panel.renderPanel(theme);
  expect(panel.bulk).toBe(null);
  reads = 0;
  panel.renderPanel(theme);
  expect(reads).toBe(1);
});

// 在现有面板上驱动 GPUI 事件回调，坐标与真实的画布缩放一致。
async function mapPanel(text, host = {}) {
  const handlers = new Map();
  const colors = new Set(), labels = new Set();
  const motions = [];
  function make() {
    const events = {};
    const el = new Proxy({}, { get: (_, k) => (...args) => {
      if (k === "id") handlers.set(args[0], events);
      if (k === "bg" || k === "border_color" || k === "text_color") colors.add(args[0]);
      if (k === "child" && typeof args[0] === "string") labels.add(args[0]);
      if (k === "size") events.size = args[0];
      if (k === "frames" || k === "loop") motions.push({ method: k, args, size: events.size });
      if (k === "when" && args[0]) args[1](el);
      if (String(k).startsWith("on_")) events[k] = args.at(-1);
      return el;
    } });
    return el;
  }
  const oldWindow = globalThis.window;
  globalThis.window = { paint_path: (_, color) => { colors.add(color); return make(); } };
  const panel = await testPanel({ ...fakeHost, ...host, settings: () => ({ zoom: 1.25 }) },
    { div: make, h_flex: make, v_flex: make, PathBuilder: { stroke: make }, Input: { new: make },
      Background: { solid: color => ({ opacity: () => color }) } });
  let value = "";
  panel.treeInput = { value: () => value, set_value: t => { value = t; }, focus() {}, set_selected_range() {} };
  let question = "";
  panel.questionInput = { value: () => question, set_value: t => { question = t; }, focus() {} };
  panel.ages = new Map();
  panel.today = ymd(new Date());
  panel.detailScroll = make();
  panel.treeFocus = { focus() {} };
  Object.assign(panel, { ready: true, board: true, tree: host.props?.()?.view !== "projects",
    busy: new Set(), processOpen: new Set(), config: { policy: {} }, projectScroll: make(), detailScroll: make(),
    files: new Map([["_inbox.md", text]]) });
  panel.setLanguage("zh");
  const { addTreeTask, openMap } = await import("../tree.js");
  panel.overview = host.props?.()?.view === "overview";
  if (panel.tree && !panel.overview) openMap(panel, text ? "_inbox.md" : null);
  const cx = { notify() {}, stop_propagation() {}, spawn: fn => { panel.writing = fn(cx); } };
  const render = () => { handlers.clear(); colors.clear(); labels.clear(); motions.length = 0; panel.render(cx); };
  const click = id => { handlers.get(id).on_click({}, cx); render(); };
  const fire = (id, event = "on_click", e = {}) => handlers.get("map-" + id)[event](e, cx);
  const pointer = (i, event, count = 1) => {
    const { layout, camera, w, h } = panel.treeMap;
    const n = layout.nodes.find(n => n.i === i);
    const x = (n.x + n.width / 2) * camera.z + w / 2 + camera.x;
    const y = (n.y + n.height / 2) * camera.z + h / 2 + camera.y;
    fire("canvas", event, { local_position: { x: x * 1.25, y: y * 1.25 }, click_count: count, pressed_button: "left" });
  };
  render();
  return { panel, colors, labels, motions, render, click, fire, pointer, handlers, submit: () => addTreeTask(panel, cx),
    restore: () => { if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow; } };
}

test("换主题时画布、状态和分支一起换色，保留布局和视口", async () => {
  let name = "dark";
  const { panel, colors, render, fire, restore } = await mapPanel("", {
    theme: () => new Proxy({}, { get: (_, key) => name + "." + key }),
  });
  try {
    expect(colors.has("dark.ansi6")).toBe(true);
    fire("plus");
    const layout = panel.treeMap.layout, camera = { ...panel.treeMap.camera };
    name = "light";
    render();
    expect(panel.treeMap.layout).toBe(layout);
    expect(panel.treeMap.camera).toEqual(camera);
    expect([...colors].every(c => c.startsWith("light."))).toBe(true);
    for (const key of ["background", "surface", "done", "dim", "accent", "ansi6"]) expect(colors.has("light." + key)).toBe(true);
  } finally { restore(); }
});

test("脑图详情只显示一次待验收，保留并翻译其他标签", async () => {
  const { panel, labels, pointer, render, restore } = await mapPanel("- [ ] 访谈 #待验收 #调研");
  try {
    pointer(0, "on_mouse_down");
    render();
    expect(labels.has("待验收  ·  调研")).toBe(true);
    panel.setLanguage("en");
    render();
    expect(labels.has("Awaiting review  ·  survey")).toBe(true);
  } finally { restore(); }
});

test("进展和脑图在原页切换，跟随筛选或手选事项，保留草稿并响应侧栏跳转", async () => {
  const calls = [];
  let request;
  const { panel, render, click, fire, restore } = await mapPanel("- [ ] 收件箱 #待验收 id:inbox", {
    props: () => ({ view: "projects" }), focused: () => ({ space: "s", tab: "board" }),
    spaces: () => [{ id: "s", name: "demo", active: true, tabs: [{ id: "board", name: "项目进展" }] }],
    panes: () => [{ tab: "board", mod: "docket" }],
    shared: () => request, setShared: (_, value) => { request = value; },
    run: (...args) => calls.push(args),
  });
  try {
    panel.files.set("demo.md", "- [ ] 发布 id:release");
    render();
    expect(panel.selected).toBe("id:inbox");
    panel.bulk = { file: "_inbox.md" };
    click("view-map");
    expect(panel.treeMap.file).toBe("demo.md");
    expect(panel.bulk).toBeNull();
    click("view-progress");
    click("row-0");
    click("view-map");
    expect(panel.treeMap.file).toBe("_inbox.md");
    click("view-progress");
    click("card-demo");
    click("view-map");
    expect(panel.treeMap.file).toBe("demo.md");
    fire("plus");
    const { w, h, camera } = panel.treeMap;
    click("view-progress");
    click("view-map");
    fire("canvas", "on_size_change", { width: w * 1.25, height: h * 1.25 });
    expect(panel.treeMap.camera).toEqual(camera);
    fire("new");
    panel.treeInput.set_value("未写完");
    click("view-progress");
    expect(panel.projectPick).toBe("demo");
    click("card--");
    click("view-map");
    expect(panel.treeMap.file).toBe("demo.md");
    expect(panel.treeInput.value()).toBe("未写完");
    fire("cancel");
    click("view-progress");
    click("view-map");
    expect(panel.treeMap.file).toBe("_inbox.md");
    expect(calls).toEqual([]);
    panel.openProjects("id:release");
    render();
    expect(panel.tree).toBe(false);
    expect(panel.selected).toBe("id:release");
    expect(panel.projectPick).toBe("demo");
    click("view-map");
    expect(panel.treeMap.file).toBe("demo.md");
    panel.openProjects();
    render();
    expect(panel.tree).toBe(false);
    expect(request).toBeNull();
    expect(calls).toEqual(Array(2).fill(["tab.select", { id: "board" }]));
  } finally { restore(); }
});

test("右向脑图在深层、上下不对称及外部更新时保留根节点，适应画布显示全部", async () => {
  const text = Array.from({ length: 6 }, (_, i) => "  ".repeat(i) + "- [ ] " + "长标题".repeat(8)).join("\n");
  const { panel, render, labels, fire, restore } = await mapPanel(text);
  const rootPosition = () => {
    const { layout, camera, w, h } = panel.treeMap;
    const root = layout.nodes[0];
    return [w / 2 + camera.x + root.x * camera.z, h / 2 + camera.y + (root.y + root.height / 2) * camera.z];
  };
  try {
    const before = rootPosition();
    expect(before[0]).toBeGreaterThan(0);
    panel.files.set("_inbox.md", text + "\n  - [ ] 更多".repeat(150) + "\n- [ ] B");
    render();
    expect(rootPosition()).toEqual(before);
    fire("expand");
    render();
    expect(rootPosition()[1]).toBeCloseTo(panel.treeMap.h / 2);
    fire("fit");
    render();
    const { layout, camera, w, h } = panel.treeMap;
    expect(camera.z).toBeGreaterThan(0);
    expect(camera.z).toBeLessThan(0.1);
    for (const n of layout.nodes) {
      const x = w / 2 + camera.x + n.x * camera.z, y = h / 2 + camera.y + n.y * camera.z;
      expect(x >= 0 && y >= 0 && x + n.width * camera.z <= w && y + n.height * camera.z <= h).toBe(true);
    }
    fire("minus");
    expect(panel.treeMap.camera.z).toBe(camera.z);
    fire("plus");
    expect(panel.treeMap.camera.z).toBeGreaterThan(camera.z);
    fire("minus");
    expect(panel.treeMap.camera.z).toBe(camera.z);
    fire("canvas", "on_size_change", { width: 950, height: 110 });
    fire("fit");
    render();
    expect(labels.has("<1%")).toBe(true);
  } finally { restore(); }
});

test("展开一层逐次展开所有可见分支，保留视口、选择和草稿且不写文件", async () => {
  const text = "- [ ] A\n  - [ ] A1\n    - [ ] A11\n      - [ ] A111\n  - [ ] A2\n    - [ ] A21\n- [ ] B\n  - [ ] B1\n    - [ ] B11\n- [ ] C\n";
  const calls = [];
  const { panel, labels, render, fire, pointer, restore } = await mapPanel(text, { run: (...args) => calls.push(args) });
  const visible = () => panel.treeMap.layout.nodes.map(n => n.i);
  try {
    panel.edit = () => { throw Error("expanding wrote to disk"); };
    expect(labels.has("展开一层")).toBe(true);
    fire("collapse"); render();
    expect(visible()).toEqual([-1, 0, 6, 9]);
    // 默认折叠不为隐藏后代单独设折叠状态。
    panel.treeMap.folded = new Set([0, 6]);
    pointer(0, "on_mouse_down"); pointer(0, "on_window_mouse_up"); render();
    const m = panel.treeMap, camera = { ...m.camera };
    fire("expand-level"); render();
    expect(visible()).toEqual([-1, 0, 1, 4, 6, 7, 9]);
    expect(m.camera).toEqual(camera);
    expect(m.selected).toBe(0);
    expect(m.inspect).toBe(true);
    fire("new"); render();
    panel.treeInput.set_value("尚未保存");
    const folded = [...m.folded];
    fire("expand-level"); render();
    expect([...m.folded]).toEqual(folded);
    expect(panel.treeInput.value()).toBe("尚未保存");
    expect(m.draft).toBeTruthy();
    fire("cancel"); render();
    fire("expand-level"); render();
    expect(visible()).toEqual([-1, 0, 1, 2, 4, 5, 6, 7, 8, 9]);
    fire("expand-level"); render();
    expect(visible()).toEqual([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    fire("expand-level"); render();
    expect(m.folded.size).toBe(0);
    fire("fold-0", "on_mouse_down"); render();
    fire("expand-level"); render();
    expect(visible()).toEqual([-1, 0, 1, 4, 6, 7, 8, 9]);
    panel.setLanguage("en"); render();
    expect(labels.has("Expand one level")).toBe(true);
    expect(panel.files.get("_inbox.md")).toBe(text);
    expect(calls).toEqual([]);
  } finally { restore(); }
});

test("总览分组也逐层展开，隐藏完成项后按展示层级处理未完成后代，空图可安全点击", async () => {
  const text = "- [ ] 顶层\n  - [x] 旧步骤\n    - [ ] 继续\n      - [ ] 复核\n        - [ ] 验收\n- [x] 完成根\n  - [ ] 独立\n    - [ ] 后续\n";
  const { panel, render, fire, restore } = await mapPanel(text, {
    props: () => ({ view: "overview" }),
    shared: key => key === "docket.hideDone" ? true : null,
  });
  const visible = () => panel.treeMap.layout.nodes.filter(n => n.i >= 0).map(n => n.label);
  try {
    panel.config.overviewGroups = { "office.md": { title: "办公日常运维", sections: [
      { path: ["例行事项"], titles: ["顶层", "完成根"] },
    ] } };
    panel.files = new Map([["office.md", text]]);
    panel.treeMap = null; render();
    panel.edit = () => { throw Error("overview expansion wrote to disk"); };
    fire("collapse"); render();
    expect(visible()).toEqual(["office"]);
    fire("expand-level"); render();
    expect(visible()).toEqual(["office", "例行事项"]);
    fire("expand-level"); render();
    expect(visible()).toEqual(["office", "例行事项", "顶层", "独立"]);
    fire("expand-level"); render();
    expect(visible()).toEqual(["office", "例行事项", "顶层", "继续", "独立", "后续"]);
    fire("expand-level"); render();
    expect(visible()).toEqual(["office", "例行事项", "顶层", "继续", "复核", "独立", "后续"]);
    fire("expand-level"); render();
    expect(visible()).toEqual(["office", "例行事项", "顶层", "继续", "复核", "验收", "独立", "后续"]);
    expect(panel.hideDone).toBe(true);
    expect(panel.files.get("office.md")).toBe(text);
    panel.files = new Map(); panel.treeMap = null; render();
    fire("expand-level"); render();
    expect(visible()).toEqual([]);
  } finally { restore(); }
});

test("练习图的拖放、折叠、改名、Tab 拆分与缩放不写入项目", async () => {
  const { panel, render, fire, pointer, submit, restore } = await mapPanel("");
  try {
    panel.edit = () => { throw Error("practice wrote to disk"); };
    expect(panel.treeMap.file).toBeNull();
    fire("fold-0", "on_mouse_down");
    render();
    expect(panel.treeMap.layout.nodes.some(n => n.i === 1)).toBe(false);
    fire("fold-0", "on_mouse_down");
    render();
    pointer(1, "on_mouse_down");
    render();
    pointer(4, "on_window_mouse_move");
    render();
    pointer(4, "on_window_mouse_up");
    render();
    expect(panel.treeMap.items[panel.treeMap.selected].parent).toBe("需求分析");
    pointer(panel.treeMap.selected, "on_mouse_down", 2);
    panel.treeInput.set_value("试用");
    submit();
    render();
    expect(panel.treeMap.items[panel.treeMap.selected].title).toBe("试用");
    fire("canvas", "on_key_down", { key: "tab", modifiers: {} });
    panel.treeInput.set_value("复查");
    submit();
    render();
    expect(panel.treeMap.items[panel.treeMap.selected]).toMatchObject({ parent: "试用", title: "复查" });
    pointer(panel.treeMap.selected - 1, "on_mouse_down");
    pointer(-1, "on_window_mouse_move");
    pointer(-1, "on_window_mouse_up");
    render();
    expect(panel.treeMap.items.at(-2)).toMatchObject({ title: "试用", indent: 0 });
    expect(panel.treeMap.items.at(-1)).toMatchObject({ title: "复查", parent: "试用" });
    const z = panel.treeMap.camera.z;
    fire("canvas", "on_pinch", { delta: 0.1 });
    expect(panel.treeMap.camera.z).toBeGreaterThan(z);
    fire("projects");
    render();
    fire("file-2");
    render();
    expect(panel.treeMap.items).toHaveLength(0);
    expect(panel.files.get("_inbox.md")).toBe("");
  } finally { restore(); }
});

test("Agent 修改同名事项后取消陈旧拖动和写入，保留未提交的输入", async () => {
  const text = "- [ ] A\n  - [ ] 重名\n- [ ] B\n  - [ ] 重名\n";
  const { panel, render, fire, pointer, submit, restore } = await mapPanel(text);
  try {
    const changed = "- [ ] Agent\n  - [ ] 重名\n" + text;
    let pending;
    panel.edit = (_cx, file, apply, saved, unchanged) => { pending = { file, apply, saved, unchanged }; };
    pointer(1, "on_mouse_down");
    pointer(2, "on_window_mouse_move");
    panel.files.set(panel.treeMap.file, changed);
    const parseFile = panel.fileItems.bind(panel);
    panel.fileItems = () => { throw Error("interrupted"); };
    expect(render).toThrow("interrupted");
    expect(panel.treeMap.text).toBe(text);
    panel.fileItems = parseFile;
    render();
    expect(panel.treeMap.items).toHaveLength(6);
    pointer(3, "on_window_mouse_up");
    expect(pending).toBeUndefined();
    pointer(3, "on_mouse_down");
    pointer(4, "on_window_mouse_move");
    pointer(4, "on_window_mouse_up");
    expect(pending.file).toBe("_inbox.md");
    expect(pending.apply(changed)).not.toBe(changed);
    expect(pending.apply(text)).toBe(text);
    pending.unchanged({ notify() {} });
    expect(panel.treeMap.notice).toBe(panel.ui.mapBusy);
    fire("new");
    panel.treeInput.set_value("草稿");
    submit();
    const written = pending.apply(changed);
    panel.treeInput.set_value("继续输入");
    panel.files.set(panel.treeMap.file, written);
    pending.saved({ notify() {} });
    render();
    expect(panel.treeInput.value()).toBe("继续输入");
    pending = null;
    submit();
    expect(pending).toBeNull();
    fire("cancel");
    panel.files.delete(panel.treeMap.file);
    render();
    fire("new");
    expect(panel.treeMap.draft).toBeFalsy();
    expect(panel.treeMap.notice).toBe(panel.ui.mapMissing);
  } finally { restore(); }
});

test("脑图与 Agent 共用同一份文件，落盘前有更新时重读并放弃旧操作", async () => {
  const text = "- [ ] 原计划\n  - [ ] 任务 agent:worker\n    > 备注\n- [ ] 新计划\n";
  const file = "_inbox.md", dir = join(data, "todo"), path = join(dir, file);
  writeFileSync(path, text);
  const { panel, render, pointer, submit, restore } = await mapPanel(text, {
    readTextFile: name => read(name),
    writeTextFile: (name, next, expected) => {
      if (read(name) !== expected) throw Error("changed");
      writeFileSync(name, next);
    },
  });
  try {
    panel.config = { todoDir: dir };
    panel.readConfig = () => ({ files: [file] });
    pointer(1, "on_mouse_down");
    pointer(2, "on_window_mouse_move");
    pointer(2, "on_window_mouse_up");
    await panel.writing;
    render();
    expect(read(path)).toBe("- [ ] 原计划\n- [ ] 新计划\n  - [ ] 任务 agent:worker\n    > 备注\n");
    expect(panel.treeMap.items[panel.treeMap.selected].parent).toBe("新计划");
    pointer(panel.treeMap.selected, "on_mouse_down", 2);
    panel.treeInput.set_value("手动改名");
    const changed = "- [ ] Agent 新增\n  - [ ] 任务 agent:worker\n" + read(path);
    writeFileSync(path, changed);
    submit();
    await panel.writing;
    render();
    expect(read(path)).toBe(changed);
    expect(panel.treeMap.items[0].title).toBe("Agent 新增");
    expect(panel.treeMap.notice).toBe(panel.ui.mapBusy);
    expect(panel.treeInput.value()).toBe("手动改名");
  } finally { restore(); }
});

test("事项刷新按文件复用解析结果，原文变化和删除都立即生效", async () => {
  const files = new Map([["a.md", "- [ ] A"], ["b.md", "- [ ] B"]]);
  const panel = await testPanel({ readTextFile: path => files.get(path.slice(1)) ?? null });
  panel.config = { todoDir: "" };
  const readFiles = () => panel.load({ notify() {} }, ["a.md", "b.md"]);
  await readFiles();
  const [a, b] = panel.items();
  files.set("b.md", "- [x] B");
  await readFiles();
  expect(panel.items()[0]).toBe(a);
  expect(panel.items()[1]).not.toBe(b);
  expect(panel.items()[1].done).toBe(true);
  panel.files.set("a.md", "- [ ] A2");
  expect(panel.items()[0].title).toBe("A2");
  files.delete("b.md");
  await readFiles();
  expect(panel.items().map(i => i.title)).toEqual(["A"]);
  expect(panel.parsed.has("b.md")).toBe(false);
});

test("总览首层只有项目和非空收件箱，隐藏完成和动态新增项目都不提升真实事项", async () => {
  let hidden = true;
  const { panel, render, fire, pointer, handlers, restore } = await mapPanel("", {
    props: () => ({ view: "overview" }), shared: key => key === "docket.hideDone" && hidden,
    spaces: () => [{ name: "New Project" }, { name: "A B" }, { name: "A-B" }],
  });
  const roots = () => panel.treeMap.layout.nodes.filter(n => n.depth === 1).map(n => n.label);
  try {
    panel.files = new Map([["robot.md", "- [x] 旧父项\n  - [ ] 数采\n- [ ] 驱动"], ["_inbox.md", ""]]);
    render(); fire("collapse"); render();
    expect(roots()).toEqual(["robot"]);
    fire("expand-level"); render();
    expect(panel.treeMap.layout.nodes.filter(n => n.depth === 2).map(n => n.label)).toEqual(["数采", "驱动"]);
    panel.files = new Map(panel.files).set("New-Project.md", "- [ ] 新任务").set("_inbox.md", "- [ ] 待归属");
    render(); fire("expand"); render();
    expect(roots()).toEqual(["robot", panel.ui.noSpace, "New Project"]);
    const inbox = panel.treeMap.items.findIndex(it => it.virtual === "file" && !it.group);
    pointer(inbox, "on_mouse_down"); pointer(inbox, "on_window_mouse_up"); render();
    expect(handlers.has("map-inspector")).toBe(true);
    expect(handlers.has("map-owner")).toBe(false);
    expect(handlers.has("map-child")).toBe(true);
    hidden = false;
    panel.config.overviewGroups = { "_inbox.md": "收件箱", "empty.md": "空项目" };
    panel.files = new Map([["empty.md", ""], ["_inbox.md", ""], ["A-B.md", "- [x] 已完成"]]);
    panel.treeMap = null; render();
    expect(roots()).toEqual(["A-B"]);
  } finally { restore(); }
});

test("项目脑图和全局总览只在项目根显示负责会话，操作仍定位原统筹行", async () => {
  const calls = [], run = [];
  const file = "robot.md", owner = "- [ ] 统筹记录 id:docket-owner:robot.md/ agent:lead";
  const text = "- [ ] 数采 agent:captain\n  - [ ] 录制\n" + owner + "\n  统筹说明\n- [x] 旧项\n  - [ ] 继续\n";
  const { panel, render, pointer, click, fire, handlers, labels, restore } = await mapPanel("", {
    shared: key => key === "docket.hideDone",
    agents: () => ["lead", "other"].map(address => ({ address, app: "codex", status: "working", space_name: "robot" })),
    run: (...args) => run.push(args), notify() {},
    exec: async (_cmd, args) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; },
  });
  const { openMap } = await import("../tree.js");
  const select = i => { pointer(i, "on_mouse_down"); pointer(i, "on_window_mouse_up"); render(); };
  try {
    panel.files = new Map([[file, text], ["other.md", "- [ ] 其他项目"]]);
    panel.tree = true;
    panel.edit = (cx, target, apply, saved) => {
      expect(target).toBe(file);
      panel.files = new Map(panel.files).set(file, apply(panel.files.get(file)));
      saved(cx);
    };
    for (const scope of [file, "*"]) {
      openMap(panel, scope); render(); fire("expand"); render();
      const nodes = () => panel.treeMap.layout.nodes;
      const root = nodes().find(n => n.label === "robot");
      expect(root.depth).toBe(scope === file ? 0 : 1);
      expect(nodes().some(n => n.label === "统筹记录")).toBe(false);
      expect(nodes().filter(n => n.parent === root.i).map(n => n.label)).toEqual(["数采", "继续"]);
      expect(panel.treeMap.items[root.i].agent).toBe("lead");
      select(root.i);
      expect(handlers.has("session-open-lead")).toBe(true);
      expect(labels.has("统筹说明")).toBe(true);
      expect([...handlers.keys()].filter(k => k.startsWith("map-kid-"))).toHaveLength(2);
      click("session-open-lead");
      click("map-ask"); panel.questionInput.set_value("进展如何？"); click("map-send"); await panel.writing;
      expect(calls.at(-1).slice(1)).toEqual(["ask", "robot", owner, "0", "lead", "进展如何？"]);
      if (scope === file) {
        fire("collapse"); render();
        expect(nodes().map(n => n.label)).toEqual(["robot", "数采", "继续"]);
        fire("expand-level"); render();
        expect(nodes().some(n => n.label === "录制")).toBe(true);
      }
    }
    expect(run).toEqual(Array(2).fill(["agent.focus", { terminal: "lead" }]));
    click("map-link");
    click([...handlers.keys()].find(k => k.startsWith("ln-") && k.endsWith("-other")));
    expect(panel.files.get(file)).toBe(text.replace("agent:lead", "agent:other"));
    expect(handlers.has("session-open-other")).toBe(true);
    expect(panel.treeMap.items[panel.treeMap.selected].virtual).toBe("file");
    expect(panel.files.get("other.md")).toBe("- [ ] 其他项目");
  } finally { restore(); }
});

test("全局显示原 space 名，创建负责事项时不会把名称当作指派和状态标记", async () => {
  const name = "Dev agent:t9 id:wrong #待确认 dep:other", file = "Dev-agent-t9-id-wrong-#待确认-dep-other.md";
  const { panel, render, pointer, click, restore } = await mapPanel("", {
    props: () => ({ view: "overview" }), spaces: () => [{ name }],
  });
  try {
    panel.files = new Map([[file, "- [ ] 任务\n"]]);
    panel.edit = (cx, target, apply, saved) => {
      expect(target).toBe(file);
      panel.files = new Map([[file, apply(panel.files.get(file))]]);
      saved(cx);
    };
    render();
    const root = panel.treeMap.items[0];
    expect(root.title).toBe(name);
    pointer(0, "on_mouse_down"); pointer(0, "on_window_mouse_up"); render();
    click("map-owner");
    const rows = parse(panel.files.get(file));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ id: root.ownerId, agent: null, flags: [], deps: [] });
    expect(panel.treeMap.items[0].owner.id).toBe(root.ownerId);
  } finally { restore(); }
});

test("全局总览在当前 space 独立开页并复用，不消费进展跳转，编辑同名项仍回写原文件", async () => {
  const request = { tab: "board", space: "s", key: "id:office" }, opened = [];
  const tabs = [{ id: "board", name: "项目进展" }, { id: "terminal", name: "全局总览" }];
  const { panel, render, pointer, fire, submit, labels, restore } = await mapPanel("- [ ] 未归属\n", {
    props: () => ({ view: "overview" }),
    focused: () => ({ space: "s", tab: "board" }),
    shared: () => request,
    setShared() { throw Error("global consumed a tab jump"); },
    spaces: () => [{ id: "s", tabs }, { id: "z", tabs: [{ id: "other", name: "全局总览" }] }],
    panes: () => ["board", "global", "other"].map(tab => ({ mod: "docket", tab })),
    run: (command, args) => opened.push([command, args]),
  });
  try {
    panel.config.overviewFiles = ["robot.md", "office.md"];
    panel.config.overviewGroups = { "office.md": "办公日常运维" };
    const robot = "- [ ] 相同 id:robot\n  - [ ] 子项\n";
    const office = "- [ ] 相同 id:office\n  - [ ] 子项\n- [ ] 末项\n";
    panel.files = new Map([["robot.md", robot], ["office.md", office], ...panel.files]);
    panel.treeMap = null;
    const written = [];
    panel.edit = (cx, file, apply, saved) => {
      const next = apply(panel.files.get(file) ?? null);
      written.push(file);
      panel.files = new Map(panel.files).set(file, next);
      saved(cx);
    };
    render();
    expect(panel.treeMap.file).toBe("*");
    expect(labels.has(panel.ui.projects)).toBe(false);
    expect(panel.treeMap.layout.nodes.filter(n => n.depth === 1).map(n => n.label)).toEqual(["robot", "office", panel.ui.noSpace]);
    pointer(4, "on_mouse_down", 2);
    panel.treeInput.set_value("办公改名");
    submit(); render();
    expect(panel.files.get("robot.md")).toBe(robot);
    expect(panel.files.get("office.md")).toContain("办公改名 id:office");
    expect(panel.treeMap.selected).toBe(4);
    fire("done"); render();
    expect(panel.files.get("office.md")).toContain("- [x] 办公改名 id:office");
    pointer(3, "on_mouse_down", 2); render();
    expect(panel.treeMap.draft).toBeFalsy();
    fire("child"); panel.treeInput.set_value("新增办公顶层"); submit(); render();
    expect(panel.files.get("office.md")).toEndWith("- [ ] 新增办公顶层\n");
    pointer(1, "on_mouse_down"); pointer(4, "on_window_mouse_move"); pointer(4, "on_window_mouse_up"); render();
    expect(written).toEqual(["office.md", "office.md", "office.md"]);
    fire("new"); render();
    expect(labels.has(panel.ui.mapAddInbox)).toBe(true);
    panel.treeInput.set_value("新增未归属"); submit(); render();
    expect(written.at(-1)).toBe("_inbox.md");
    expect(panel.files.get("_inbox.md")).toBe("- [ ] 未归属\n- [ ] 新增未归属\n");
    panel.openOverview();
    expect(opened[0]).toEqual(["tab.new", { mod: "docket", props: { view: "overview" }, name: "全局总览" }]);
    tabs.push({ id: "global", name: "Global overview" });
    panel.openOverview();
    expect(opened[1]).toEqual(["tab.select", { id: "global" }]);
    tabs.pop();
    panel.openOverview();
    expect(opened[2]).toEqual(opened[0]);
  } finally { restore(); }
});

test("全局标签页持续监听，快速新增弹窗保持单次加载，两者均不负责归档", async () => {
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  try {
    for (const view of ["overview", undefined]) {
      let timers = 0;
      const { el, ui } = fakeElements();
      const panel = await testPanel({ ...fakeHost, appHome: () => "/app", props: () => view ? { view } : { overlay: "dialog" } }, ui);
      panel.init({}, { focus_handle: () => el, spawn() {}, timer: { every() { timers++; } } });
      expect(panel.quick).toBe(!view);
      expect(panel.isPanel).toBe(false);
      expect(panel.board).toBe(!!view);
      expect(panel.tree).toBe(!!view);
      expect(timers).toBe(view ? 1 : 0);
    }
  } finally {
    if (oldStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = oldStorage;
  }
});

test("全局总览配置保留展示文件和分组，不改变项目执行设置", () => {
  save("config.json", { overviewFiles: ["demo.md", "_inbox.md"], overviewGroups: { "demo.md": "办公日常运维" }, policy: { defaultAgent: "codex" } });
  const config = JSON.parse(cli("config").out).config;
  expect(config.overviewFiles).toEqual(["demo.md", "_inbox.md"]);
  expect(config.overviewGroups).toEqual({ "demo.md": "办公日常运维" });
  expect(config.policy.defaultAgent).toBe("codex");
});

test("全局标签页收到目录变化会重读原文件，快速新增只读一次", async () => {
  for (const quick of [false, true]) {
    let panel, reads = 0, watches = 0;
    let text = "- [ ] 原事项\n";
    panel = await testPanel({
      readTextFile: () => { reads++; return text; },
      watchFolder: () => {
        watches++;
        text = "- [ ] Agent 更新\n";
        panel.quick = true; // 下一次加载后结束本次测试的监听循环。
        return Object.assign(Promise.resolve(["demo.md"]), { cancel() {} });
      },
    });
    panel.config = { todoDir: "/todo" };
    panel.readConfig = () => ({ files: ["demo.md"] });
    panel.quick = quick;
    panel.overlay = quick ? "dialog" : null;
    panel.isPanel = false;
    panel.archiveAndCleanup = () => { throw Error("overlay archived tasks"); };
    await panel.loadAndWatch({ notify() {}, sleep: () => new Promise(() => {}) }, ["demo.md"]);
    expect(reads).toBe(quick ? 1 : 2);
    expect(watches).toBe(quick ? 0 : 1);
    expect(panel.fileItems("demo.md")[0].title).toBe(quick ? "原事项" : "Agent 更新");
  }
});

test("分类禁止键盘新增和拖入，跳过被分到别组的相邻事项", async () => {
  const { panel, pointer, render, fire, labels, restore } = await mapPanel("", {
    props: () => ({ view: "overview" }),
  });
  try {
    panel.config.overviewGroups = { "office.md": { title: "办公", sections: [
      { path: ["采集"], ids: ["a", "b"] }, { path: ["费用"], ids: ["c"] },
    ] } };
    panel.files.set("office.md", "- [ ] A id:a\n  - [ ] 子项\n- [ ] C id:c\n- [ ] B id:b\n");
    panel.treeMap = null;
    panel.edit = () => { throw Error("分类操作误写原文"); };
    render();
    fire("expand"); render();
    pointer(1, "on_mouse_down", 2); render();
    fire("canvas", "on_key_down", { key: "tab", modifiers: {} });
    expect(panel.treeMap.draft).toBeFalsy();
    pointer(3, "on_mouse_down"); pointer(1, "on_window_mouse_move"); pointer(1, "on_window_mouse_up");
    pointer(4, "on_mouse_down"); render();
    expect(labels.has("↑")).toBe(false);
    expect(labels.has("→")).toBe(false);
    expect(labels.has("＋ " + panel.ui.treeAddChild)).toBe(true);
    panel.config.overviewGroups["office.md"].sections = [{ path: ["Inbox"], titles: ["group"] }];
    panel.files.set("office.md", "- [ ] group\n- [ ] Another task\n");
    panel.treeMap = null;
    render();
    pointer(3, "on_mouse_down"); render();
    expect(labels.has("↑")).toBe(false);
    expect(labels.has("→")).toBe(false);
  } finally { restore(); }
});

const mapWorker = (address, state = "idle") => ({ address, agent: "codex", state: "live", labels: {},
  foreground: { name: "codex" }, status: { app: "codex", state } });
function mapSessions(workers) {
  sessions({ workers });
  const state = JSON.parse(read(join(root, "state.json")));
  state.spaces[0].tabs = [{ terminals: workers.map(t => ({ terminal: t.address })) }];
  writeFileSync(join(root, "state.json"), JSON.stringify(state));
}

const resumeId = "12345678-1234-1234-1234-123456789abc";
const resumeLine = "- [ ] 统筹 id:docket-owner:demo.md/ agent:old";
const resumeLabels = { "herdr.space": "sample-project", "alma.session": "codex:id:" + resumeId };
const closed = { address: "old", state: "finished", cwd: "/my project", labels: resumeLabels };
const resume = () => cli("resume", "demo", resumeLine, "0", "old");

test("恢复根会话只启动原对话，回写选中行并恢复负责人，双击只启动一次", async () => {
  const labels = { ...resumeLabels, "todo.role": "lead", "todo.gen": "7", "todo.base_turn": "45",
    "herdr.pinned": "1", "herdr.tab": "gone", where: "demo / 负责人" };
  sessions({ workers: [{ ...closed, labels }] });
  const file = join(data, "todo/demo.md");
  const before = "- [ ] 另一条 agent:older\n" + resumeLine + "\n  现状\n  > 不重复发送\n";
  writeFileSync(file, before);
  const notices = [];
  const { panel, pointer, render, click, handlers, restore } = await mapPanel("", {
    props: () => ({ view: "overview" }), notify: n => notices.push(n),
  });
  try {
    panel.files = new Map([["demo.md", before]]); render();
    const node = panel.treeMap.layout.nodes.find(n => n.label === "demo");
    pointer(node.i, "on_mouse_down"); pointer(node.i, "on_window_mouse_up"); render();
    click("session-resume-old");
    expect(handlers.get("session-resume-old").on_click).toBeUndefined();
    await panel.writing;
    expect(notices).toEqual([]);
    expect(JSON.parse(read(join(root, "launch.json")))).toMatchObject({ space: "sample-project", folder: closed.cwd,
      name: "负责人", argv: ["codex", "resume", "--no-daemon", resumeId] });
    expect(JSON.parse(read(join(root, "launch.json"))).task).toBeUndefined();
    expect(read(join(root, "focus"))).toBe("sample-holder");
    expect(cli("lead", "demo").out.trim()).toBe("sample-holder");
    const target = JSON.parse(read(join(root, "state.json"))).terminals.at(-1);
    expect(target.labels).toEqual({ ...resumeLabels, "herdr.tab": "sample-tab", "todo.role": "lead",
      "todo.gen": "7", "todo.base_turn": "0", "herdr.pinned": "1" });
    expect(read(file)).toBe(before.replace("agent:old\n", "agent:sample-holder\n"));
    expect(resume().code).toBe(1);
    expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
  } finally { restore(); }
});

test("恢复已打开的同一对话只跳转，选中同名行不改原状态", () => {
  mapSessions([{ ...closed, labels: { ...resumeLabels, "todo.managed": "1" } }, { ...mapWorker("other"), labels: resumeLabels }]);
  const file = join(data, "todo/demo.md"), line = "- [x] 已暂停 #待确认 agent:old";
  writeFileSync(file, line + "\n" + line + "\n");
  const lock = join(data, "resume-" + resumeId + ".lock");
  writeFileSync(lock, "");
  expect(cli("resume", "demo", line, "1", "old").code).toBe(1);
  utimesSync(lock, 1, 1);
  const result = cli("resume", "demo", line, "1", "old");
  expect(existsSync(lock)).toBe(false);
  expect(JSON.parse(read(join(root, "state.json"))).terminals.at(-1).labels).toEqual(resumeLabels);
  expect(result.code, result.err).toBe(0);
  expect(read(join(root, "focus"))).toBe("other");
  expect(read(file)).toBe(line + "\n" + line.replace(":old", ":other") + "\n");
  expect(existsSync(join(root, "launch.json"))).toBe(false);
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
});

test("恢复期间用户改绑，撤销刚加的角色，保留原有轮次标签", () => {
  const file = join(data, "todo/demo.md"), state = join(root, "state.json");
  const labels = { ...resumeLabels, "todo.gen": "9", "todo.base_turn": "5" };
  mapSessions([{ ...closed, labels: { ...resumeLabels, "todo.role": "lead", "todo.gen": "3", "todo.base_turn": "1" } },
    { ...mapWorker("other"), labels }]);
  writeFileSync(file, resumeLine);
  writeFileSync(state, JSON.stringify({ ...JSON.parse(read(state)), rebind: task }));
  expect(resume().code).toBe(1);
  expect(JSON.parse(read(state)).terminals.at(-1).labels).toEqual(labels);
  expect(read(file)).toBe(task);
  expect(existsSync(join(root, "focus"))).toBe(false);
});

test("恢复拒绝缺失或错误标识、跨空间、已有其他负责人、多个副本和过时绑定", () => {
  const file = join(data, "todo/demo.md");
  const live = { ...mapWorker("other"), labels: resumeLabels };
  writeFileSync(file, resumeLine);
  for (const workers of [[], [{ ...closed, labels: {} }], [{ ...closed, labels: { ...resumeLabels, "alma.session": "codex:id:bad" } }],
    [closed, { ...live, labels: { ...resumeLabels, "herdr.space": "sample-inbox" } }],
    [closed, live, { ...live, address: "third" }],
    [{ ...closed, labels: { ...resumeLabels, "todo.role": "lead" } },
      { ...live, labels: { "todo.role": "lead", "herdr.space": "sample-project" } }],
    [closed, { ...live, foreground: { name: "zsh" } }]]) {
    sessions({ workers });
    expect(resume().code).toBe(1);
  }
  expect(read(file)).toBe(resumeLine);
  expect(existsSync(join(root, "focus"))).toBe(false);
  expect(existsSync(join(root, "launch.json"))).toBe(false);
});

test.each(["linked", "edit"])("恢复后对话或事项发生变化，保留原绑定或用户编辑 %s", key => {
  const file = join(data, "todo/demo.md"), state = join(root, "state.json");
  writeFileSync(file, resumeLine);
  sessions({ workers: [closed] });
  writeFileSync(state, JSON.stringify({ ...JSON.parse(read(state)), [key]: key === "linked" ? "codex:id:other" : task }));
  expect(resume().code).toBe(1);
  expect(existsSync(join(root, "launch.json"))).toBe(true);
  expect(existsSync(join(root, "focus"))).toBe(false);
  expect(read(file)).toBe(key === "linked" ? resumeLine : task);
});

test("脑图派发保留直接上级，blocked 或失效时不越级，原行变化不回退收件箱", async () => {
  const first = mapWorker("parent"), nearest = mapWorker("nearest");
  mapSessions([first, nearest]);
  await cache(hostname(), [entry("codex")]);
  save("config.json", { hubSpace: "inbox", policy: { defaultAgent: "codex" } });
  const file = join(data, "todo/demo.md"), inbox = join(data, "todo/_inbox.md");
  const line = "    - [ ] 待分配";
  const run = (...extras) => cli("dispatch", line, "--space", "demo", "--map", ...extras);
  writeFileSync(inbox, "- [ ] 收件箱\n" + line + "\n");
  expect(run().code).not.toBe(0);
  expect(read(inbox)).toBe("- [ ] 收件箱\n" + line + "\n");
  expect(existsSync(join(root, "launch.json"))).toBe(false);
  const before = "- [ ] 根 agent:parent\n  - [ ] 一级 agent:nearest\n" + line + "\n";
  writeFileSync(file, before);
  expect(run("--to", "nearest").code).not.toBe(0);
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
  const result = run();
  expect(result.code, result.err).toBe(0);
  expect(JSON.parse(result.out)).toMatchObject({ parent: "nearest", reportTo: "nearest", space: "demo", wrote: true });
  expect(JSON.parse(read(join(root, "launch.json"))).task).toContain(reportPath + " nearest");
  writeFileSync(file, before);
  mapSessions([first, mapWorker("nearest", "blocked")]);
  const blocked = run();
  expect(JSON.parse(blocked.out)).toMatchObject({ parent: "nearest", reportTo: "nearest" });
  expect(blocked.err).toContain("blocked");
  expect(cli("report", "nearest", "子项已完成").code).toBe(4);
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
  writeFileSync(file, before);
  mapSessions([]);
  const missing = run();
  expect(JSON.parse(missing.out)).toMatchObject({ parent: null, reportTo: "nearest" });
  expect(missing.err).toContain("不越级");
  expect(cli("report", "nearest", "子项已完成").code).toBe(1);
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
  const cross = task + " agent:sample-hub";
  writeFileSync(file, cross + "\n");
  expect(cli("dispatch", cross, "--map", "--space", "demo", "--to", "sample-hub").code).not.toBe(0);
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
});

test("三级事项从命令行派发只汇报给直属负责人，接收子项后自行决定上报", async () => {
  const leader = mapWorker("leader"), parent = mapWorker("parent");
  leader.labels["todo.role"] = "lead";
  mapSessions([leader, parent]);
  env.HC_TERMINAL_ID = leader.address;
  await cache(hostname(), [entry("codex")]);
  save("config.json", { policy: { defaultAgent: "codex" } });
  const line = "    - [ ] 三级任务";
  const text = "- [ ] 一级 agent:leader\n  - [ ] 二级 agent:parent\n" + line + "\n";
  const file = join(data, "todo/demo.md");
  writeFileSync(file, text);
  const result = cli("dispatch", line, "--space", "demo");
  expect(result.code, result.err).toBe(0);
  expect(JSON.parse(result.out)).toMatchObject({ parent: "parent", reportTo: "parent", lead: "leader" });
  const prompt = JSON.parse(read(join(root, "launch.json"))).task;
  expect(prompt).toContain(reportPath + " parent");
  expect(prompt).not.toContain(reportPath + " leader");
  expect(prompt).toContain("由你自行决定是否向自己的直接上级汇总上报，不自动转发");
  expect(cli("report", "parent", "三级任务完成").code).toBe(0);
  expect(read(join(root, "sent.jsonl")).trim().split("\n").map(JSON.parse))
    .toEqual([{ to: "parent", message: "三级任务完成", from: "leader" }]);
});

test.each(["idle", "blocked", "gone", "root"])("续推保留原会话直接父级（%s），不被当前 leader 改写", state => {
  const leader = mapWorker("leader"), worker = mapWorker("assigned");
  leader.labels["todo.role"] = "lead";
  worker.parent = state === "root" ? null : "parent";
  mapSessions([leader, worker, ...(["gone", "root"].includes(state) ? [] : [mapWorker("parent", state)])]);
  env.HC_TERMINAL_ID = leader.address;
  const line = task + " agent:assigned";
  writeFileSync(join(data, "todo/demo.md"), line + "\n");
  const result = cli("dispatch", line, "--space", "demo", "--to", "assigned");
  expect(result.code, result.err).toBe(0);
  expect(JSON.parse(result.out)).toMatchObject({ reportTo: worker.parent, continued: true });
  const sent = read(join(root, "sent.jsonl"));
  if (state === "root") expect(JSON.parse(sent).message).not.toContain(join(bin, "report.js"));
  else expect(JSON.parse(sent).message).toContain(reportPath + " parent");
  expect(JSON.parse(sent).message).not.toContain(reportPath + " leader");
  if (["blocked", "gone"].includes(state)) {
    const report = cli("report", "parent", "结果");
    expect(report.code).not.toBe(0);
    expect(report.err).toContain("保留内容");
    expect(read(join(root, "sent.jsonl"))).toBe(sent);
  }
});

test("汇报只发给指定上级，拒绝自身及退回 shell 的终端，不改投中枢", () => {
  const parent = mapWorker("parent"), leader = mapWorker("leader");
  leader.labels["todo.role"] = "lead";
  mapSessions([parent, leader]);
  env.HC_TERMINAL_ID = "worker";
  save("config.json", { hubSpace: "inbox" });
  const file = join(data, "todo/demo.md"), before = read(file);
  expect(cli("report", "parent", "结果").code).toBe(0);
  const sent = read(join(root, "sent.jsonl"));
  expect(JSON.parse(sent)).toMatchObject({ to: "parent", message: "结果" });
  expect(cli("report", "worker", "结果").code).toBe(1);
  const state = JSON.parse(read(join(root, "state.json")));
  Object.assign(state.terminals.find(t => t.address === "parent"), { foreground: { name: "zsh" }, status: null });
  writeFileSync(join(root, "state.json"), JSON.stringify(state));
  expect(cli("report", "parent", "补充").code).toBe(1);
  expect(cli("report", "missing", "补充").code).toBe(1);
  expect(cli("report", "parent").code).toBe(1);
  expect(read(join(root, "sent.jsonl"))).toBe(sent);
  expect(read(file)).toBe(before);
});

test("直接询问与回复只发给原层会话，保留 leader 待办，拒绝失效、跨项目和冒名回复", () => {
  const line = "  - [x] 结果 agent:assigned";
  const before = "- [ ] 分支\n" + line + "\n" + line + "\n    > 用户评论（2026-12-20，待处理）：请负责人确认\n";
  const path = join(data, "todo/demo.md");
  writeFileSync(path, before);
  const run = (verb, addr, text) => cli("question", verb, "demo", line, "1", addr, text);
  mapSessions([mapWorker("assigned", "blocked")]);
  expect(run("ask", "assigned", "问询").err).toContain("blocked");
  expect(run("ask", "other", "问询").code).toBe(1);
  mapSessions([]);
  expect(run("ask", "assigned", "问询").code).toBe(1);
  expect(read(path)).toBe(before);
  expect(existsSync(join(root, "sent.jsonl"))).toBe(false);
  mapSessions([mapWorker("assigned")]);
  const sent = run("ask", "assigned", "何时完成？");
  expect(sent.code, sent.err).toBe(0);
  const event = JSON.parse(read(join(root, "sent.jsonl")));
  expect(event.to).toBe("assigned");
  expect(event.message).toContain("何时完成？");
  expect(event.message).toContain("question.js");
  expect(event.message).not.toContain("comment.js");
  env.HC_TERMINAL_ID = "other";
  expect(run("reply", "assigned", "不会写入").code).toBe(1);
  env.HC_TERMINAL_ID = "assigned";
  expect(run("reply", "assigned", "已完成").code).toBe(0);
  const [, first, item] = parse(read(path));
  expect(first.thread).toHaveLength(0);
  expect(item.comments).toEqual([{ date: "2026-12-20", done: false, text: "请负责人确认" }]);
  expect(item.thread.map(e => e.kind)).toEqual(["用户评论", "询问", "回复"]);
  expect(item.thread.slice(1).every(e => e.meta.endsWith("，assigned"))).toBe(true);
  expect(item.done).toBe(true);
  expect(read(join(root, "sent.jsonl")).trim().split("\n")).toHaveLength(1);
});

test("全局图点击分组创建独立负责事项，关联不发送，提问与派发使用 office 的原行和会话", async () => {
  const calls = [], notices = [];
  const { panel, pointer, render, click, fire, labels, handlers, restore } = await mapPanel("", {
    props: () => ({ view: "overview" }),
    agents: () => [{ address: "owner", app: "codex", status: "idle", space_name: "office" },
      { address: "elsewhere", app: "codex", status: "idle", space_name: "robot" }],
    spaces: () => [{ name: "office", id: "o" }, { name: "robot", id: "r" }],
    notify: n => notices.push(n),
    exec: async (_cmd, args) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; },
  });
  const select = i => { pointer(i, "on_mouse_down"); pointer(i, "on_window_mouse_up"); render(); };
  try {
    const robot = "- [ ] 数采 id:capture agent:elsewhere\n";
    const branch = "- [x] 导入 id:transfer-1\n  - [x] 复核\n";
    panel.config.overviewGroups = { "office.md": { title: "办公", sections: [
      { path: ["Transfer"], under: "capture", ids: ["transfer-*"] },
    ] } };
    panel.config.policy = { defaultAgent: "codex", limits: { claude: 0 } };
    panel.agentCache = { machines: { local: { agents: [entry("codex"), entry("claude")] } } };
    panel.localMachine = "local";
    panel.refreshAgents = async () => {};
    panel.files = new Map([["robot.md", robot], ["office.md", branch]]);
    panel.treeMap = null;
    panel.edit = (cx, file, apply, saved) => {
      expect(file).toBe("office.md");
      panel.files = new Map(panel.files).set(file, apply(panel.files.get(file)));
      saved(cx);
    };
    render(); select(1);
    expect(handlers.has("map-inspector")).toBe(true);
    expect(handlers.has("map-dispatch")).toBe(true);
    click("map-kid-2");
    expect(labels.has("Transfer")).toBe(true);
    expect(panel.files.get("office.md")).toBe(branch);
    click("map-owner");
    const index = panel.treeMap.selected;
    expect(panel.treeMap.items[index].title).toBe("统筹Transfer");
    expect(handlers.has("map-in")).toBe(false);
    expect(panel.files.get("office.md")).toStartWith(branch + "- [ ] 统筹Transfer id:");
    click("map-link");
    expect(handlers.has("ln-" + index + "-elsewhere")).toBe(false);
    click("ln-" + index + "-owner");
    expect(calls).toHaveLength(0);
    expect(panel.files.get("office.md")).toContain("agent:owner");
    select(2);
    expect(handlers.has("map-owner")).toBe(false);
    click("map-ask");
    panel.questionInput.set_value("哪些已完成？");
    click("map-send");
    await panel.writing;
    expect(calls[0].slice(1)).toEqual(["ask", "office", panel.treeMap.items[index].line, "0", "owner", "哪些已完成？"]);
    expect(notices[0].title).toContain("owner");
    click("map-dispatch");
    expect(handlers.has("new-" + index + "-claude")).toBe(false);
    click("to-" + index);
    expect(calls[1].slice(1)).toEqual([panel.treeMap.items[index].line, "--nth", "0", "--to", "owner", "--map", "--space", "office"]);
    expect(panel.files.get("robot.md")).toBe(robot);
    expect(panel.files.get("office.md")).toStartWith(branch);
    select(4);
    expect(handlers.has("map-link")).toBe(true);
    expect(handlers.has("map-dispatch")).toBe(false);
    fire("dismiss"); render();
    expect(handlers.has("map-inspector")).toBe(false);
  } finally { restore(); }
});

test("收件箱派发锁定打开时的项目，单项目询问发出时的文件刷新不重复发送", async () => {
  let active = "demo", finish;
  const calls = [];
  const { panel, pointer, click, render, handlers, labels, restore } = await mapPanel("- [ ] 收件箱\n", {
    spaces: () => [{ id: "demo", name: "demo" }, { id: "other", name: "other" }],
    focused: () => ({ space: active }), notify() {},
    exec: async (_cmd, args) => {
      calls.push(args);
      if (args[1] === "ask") await new Promise(resolve => { finish = resolve; });
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  const select = i => { pointer(i, "on_mouse_down"); pointer(i, "on_window_mouse_up"); render(); };
  try {
    panel.agentCache = { machines: { local: { agents: [entry("codex")] } } };
    panel.localMachine = "local";
    panel.refreshAgents = async () => {};
    select(0);
    click("map-dispatch");
    active = "other"; render();
    expect(labels.has(panel.ui.mapInboxTarget("demo"))).toBe(true);
    click("new-0-codex");
    expect(calls[0].slice(-3)).toEqual(["--from-inbox", "--space", "demo"]);
    const text = "- [ ] 一级\n  - [ ] 二级\n    - [ ] 三级 id:task agent:owner\n      正在核对\n";
    panel.files = new Map([["demo.md", text]]);
    const { openMap } = await import("../tree.js");
    openMap(panel, "demo.md"); render(); select(2);
    expect(labels.has("正在核对")).toBe(true);
    click("map-ask");
    panel.questionInput.set_value("进度如何？");
    click("map-send");
    panel.files = new Map([["demo.md", text + "      > 询问（2026-12-24，owner）：进度如何？\n"]]);
    render();
    click("map-send");
    expect(calls).toHaveLength(2);
    finish(); await panel.writing; render();
    expect(handlers.has("map-send")).toBe(false);
    expect(panel.treeMap.selected).toBe(2);
    click("map-ask");
    panel.questionInput.set_value("新的问题");
    panel.files = new Map([["demo.md", text.replace("agent:owner", "agent:other")]]);
    render();
    expect(handlers.has("map-send")).toBe(false);
    expect(calls).toHaveLength(2);
  } finally { restore(); }
});

test("项目脑图重排后修改同名项仍定位原行，列表与侧栏共享分类并能打开分组详情", async () => {
  const { panel, render, pointer, fire, submit, handlers, click, labels, restore } = await mapPanel("", {
    props: () => ({ view: "projects" }),
  });
  try {
    const text = "- [ ] B id:b\n- [ ] A id:a\n- [ ] 同名\n- [ ] 同名\n";
    panel.files = new Map([["demo.md", text]]);
    panel.config.overviewGroups = { "demo.md": { title: "办公", sections: [
      { path: ["分类A", "下级"], ids: ["a"] }, { path: ["分类B"], ids: ["b"] },
    ] } };
    panel.edit = (cx, file, change, saved) => {
      panel.files = new Map(panel.files).set(file, change(panel.files.get(file)));
      saved?.(cx);
    };
    render();
    const section = [...handlers.keys()].find(id => id.startsWith("section-") && id.endsWith("%E4%B8%8B%E7%BA%A7"));
    expect(labels.has("▸ 分类A")).toBe(true);
    click(section);
    expect(panel.tree).toBe(true);
    expect(panel.treeMap.items[panel.treeMap.selected].title).toBe("下级");
    expect(handlers.has("map-inspector")).toBe(true);
    const a = panel.treeMap.items.findIndex(it => it.id === "a");
    fire("expand"); render();
    pointer(a, "on_mouse_down", 2);
    panel.treeInput.set_value("改名A"); submit(); render();
    expect(panel.files.get("demo.md")).toBe(text.replace("A id:a", "改名A id:a"));
    expect(panel.treeMap.items[panel.treeMap.selected].id).toBe("a");
    const last = panel.treeMap.items.length - 1;
    pointer(last, "on_mouse_down"); pointer(last, "on_window_mouse_up"); render();
    fire("done"); render();
    expect(panel.fileItems("demo.md").slice(-2).map(it => it.done)).toEqual([false, true]);
    panel.tree = false; panel.isPanel = true; panel.filter = "project";
    panel.expandedProjects = new Set(); panel.skillMatches = true;
    handlers.clear(); panel.renderPanel(theme);
    expect(handlers.has(section)).toBe(true);
    expect(panel.fileItems("demo.md").map(it => it.indent)).toEqual([0, 0, 0, 0]);
  } finally { restore(); }
});

test("已关联会话可跳转，原生状态、名称和持续时间实时更新，结束后保留绑定并提供恢复入口", async () => {
  let live = [{ address: "owner", app: "codex", status: "working", space_name: "demo", tab_name: "建模", since: Date.now() - 5 * 60_000 }];
  const calls = [];
  const { panel, pointer, render, click, labels, handlers, restore } = await mapPanel("- [ ] 建模 agent:owner\n", {
    agents: () => live, run: (...args) => calls.push(args),
  });
  try {
    pointer(0, "on_mouse_down"); pointer(0, "on_window_mouse_up"); render();
    expect(labels.has(panel.ui.working)).toBe(true);
    expect(labels.has("owner · codex · 建模")).toBe(true);
    expect(labels.has(panel.ui.mapStateAge(panel.ui.minutes(5)))).toBe(true);
    click("session-open-owner");
    expect(calls).toEqual([["agent.focus", { terminal: "owner" }]]);
    for (const state of ["blocked", "done", "idle"]) {
      live = [{ ...live[0], status: state, tab_name: "新名称" }]; render();
      expect(labels.has(panel.ui[{ blocked: "blocked", done: "finished", idle: "idle" }[state]])).toBe(true);
      expect(labels.has("owner · codex · 新名称")).toBe(true);
    }
    live = []; render();
    expect(labels.has(panel.ui.ended)).toBe(true);
    expect(handlers.has("session-open-owner")).toBe(false);
    expect(handlers.has("session-resume-owner")).toBe(true);
    expect(panel.files.get("_inbox.md")).toContain("agent:owner");
  } finally { restore(); }
});

test("脑图节点直接显示会话实时状态，无会话、done 和 ended 分别显示", async () => {
  let live = [{ address: "worker", status: "working", app: "codex" }];
  const { panel, labels, render, restore } = await mapPanel("- [ ] 执行 agent:worker\n- [ ] 待分配\n", {
    agents: () => live,
  });
  const before = panel.files.get("_inbox.md");
  try {
    expect(panel.treeMap.selected).toBe(-1);
    expect(labels.has(panel.ui.mapUnlinked)).toBe(true);
    for (const [state, word] of Object.entries({ working: "working", blocked: "blocked", done: "finished", idle: "idle", error: "error" })) {
      live = [{ ...live[0], status: state }]; render();
      expect(labels.has(panel.ui.sessionStatus(panel.ui[word]))).toBe(true);
    }
    live = []; render();
    expect(labels.has(panel.ui.sessionStatus(panel.ui.ended))).toBe(true);
    expect(panel.files.get("_inbox.md")).toBe(before);
  } finally { restore(); }
});

test("会话动效贯穿脑图、列表、详情和侧栏，状态停止后撤掉动画且保留跳转", async () => {
  let live = [{ address: "worker", status: "working", app: "codex" }];
  const calls = [];
  const { panel, motions, render, pointer, handlers, click, labels, restore } = await mapPanel("- [ ] 执行 agent:worker\n- [ ] 待分配\n", {
    agents: () => live, run: (...args) => calls.push(args),
  });
  const before = panel.files.get("_inbox.md");
  panel.refreshAges = () => {};
  const spinning = () => motions.filter(m => m.method === "frames" && m.args[1] === 160);
  const breathing = () => motions.filter(m => m.method === "loop");
  try {
    expect(spinning()).toHaveLength(1);
    expect(spinning()[0].args[0]).toEqual(["◐", "◓", "◑", "◒"]);
    pointer(0, "on_mouse_down"); pointer(0, "on_window_mouse_up"); render();
    expect(spinning()).toHaveLength(2);
    live = [{ ...live[0], status: "idle" }]; render();
    expect(spinning()).toHaveLength(0);
    expect(breathing()).toHaveLength(2);
    expect(breathing()[0].args).toEqual(["opacity", { from: 0.45, to: 0.9, period: 2600 }]);
    for (const status of ["done", "blocked", "error"]) {
      live = [{ ...live[0], status }]; render();
      expect(spinning()).toHaveLength(0);
      expect(breathing()).toHaveLength(0);
    }
    live = [{ ...live[0], status: "working" }];
    panel.tree = false; render();
    expect(spinning()).toHaveLength(2);
    panel.board = false; panel.isPanel = true; panel.filter = "project"; panel.expandedProjects = new Set(); render();
    expect(spinning()).toHaveLength(1);
    click("ag-0");
    expect(calls).toEqual([["agent.focus", { terminal: "worker" }]]);
    live = [{ ...live[0], status: "idle" }]; render();
    expect(breathing()).toHaveLength(1);
    live = []; render();
    expect(motions).toHaveLength(0);
    expect(handlers.get("ag-0").on_click).toBeUndefined();
    expect(labels.has(panel.ui.mapUnlinked)).toBe(true);
    expect(panel.files.get("_inbox.md")).toBe(before);
  } finally { restore(); }
});

test("事项勾选不遮盖会话动效，缩放只调整尺寸，未关联不播放动画", async () => {
  const { panel, motions, render, restore } = await mapPanel("- [x] 已完成 agent:worker\n- [ ] 未关联\n", {
    agents: () => [{ address: "worker", status: "working" }],
  });
  try {
    expect(motions.filter(m => m.method === "frames" && m.args[1] === 160)).toHaveLength(1);
    panel.treeMap.camera.z = 0.5; render();
    const indicators = motions.filter(m => m.method === "frames" && m.args[1] === 160);
    expect(indicators).toHaveLength(1);
    expect(indicators[0].size).toBe(6);
    panel.files = new Map([["_inbox.md", "- [ ] 未关联\n"]]); render();
    expect(motions).toHaveLength(0);
  } finally { restore(); }
});

test("隐藏已完成在全展开和跨视图仍生效，保留未完成后代及原行定位，done 会话的事项仍显示", async () => {
  const preferences = new Map();
  const host = {
    shared: key => preferences.get(key) ?? null,
    setShared: (key, value) => preferences.set(key, value),
    agents: () => [{ address: "worker", status: "done" }],
  };
  const text = "- [ ] 主事项 id:root agent:worker\n  - [x] 已完成中间层\n    - [ ] 继续推进 id:open\n  - [x] 旧步骤\n  - [ ] 同名\n  - [ ] 同名\n- [x] 已完成父项\n  - [ ] 普通未完成子项\n";
  const { panel, labels, handlers, render, pointer, fire, click, submit, restore } = await mapPanel(text, host);
  try {
    panel.refreshAges = () => {};
    panel.edit = (cx, file, apply, done) => {
      panel.files = new Map(panel.files).set(file, apply(panel.files.get(file)));
      done?.(cx);
    };
    fire("expand"); render();
    pointer(1, "on_mouse_down"); pointer(1, "on_window_mouse_up"); render();
    expect(handlers.has("map-inspector")).toBe(true);
    click("hide-done");
    expect(preferences.get("docket.hideDone")).toBe(true);
    expect(panel.treeMap.selected).toBe(-1);
    expect(handlers.has("map-inspector")).toBe(false);
    fire("expand"); render();
    expect(panel.treeMap.layout.nodes.map(n => n.i)).toEqual([-1, 0, 2, 4, 5, 7]);
    expect(labels.has("已完成父项")).toBe(false);
    expect(labels.has(panel.ui.sessionStatus(panel.ui.finished))).toBe(true);
    pointer(0, "on_mouse_down"); pointer(0, "on_window_mouse_up"); render();
    expect(handlers.has("map-kid-2")).toBe(true);
    expect(handlers.has("map-kid-1")).toBe(false);
    pointer(5, "on_mouse_down", 2); render();
    panel.treeInput.set_value("最后一个"); submit(); render();
    expect(panel.files.get("_inbox.md")).toBe(text.replace("  - [ ] 同名\n- [x]", "  - [ ] 最后一个\n- [x]"));
    panel.tree = false; render();
    expect(handlers.has("row-7")).toBe(true);
    expect(handlers.has("row-6")).toBe(false);
    panel.tree = true; render();
    expect(panel.hideDone).toBe(true);
    expect(panel.treeMap.items).toHaveLength(8);
    expect(panel.treeMap.layout.nodes.some(n => n.label === "已完成中间层")).toBe(false);
    click("hide-done");
    fire("expand"); render();
    expect(panel.treeMap.layout.nodes).toHaveLength(9);
  } finally { restore(); }
});

test("其他标签切换隐藏开关时取消拖动并保留原草稿，重开视图读取共享开关", async () => {
  let hidden = false;
  const host = { shared: key => key === "docket.hideDone" && hidden, setShared: (_key, value) => { hidden = value; } };
  const { panel, render, pointer, fire, handlers, restore } = await mapPanel("- [x] 旧事项\n- [ ] 当前事项\n", host);
  try {
    fire("expand"); render();
    pointer(1, "on_mouse_down");
    expect(panel.treeMap.drag).toBeTruthy();
    hidden = true; render();
    expect(panel.treeMap.drag).toBeNull();
    hidden = false; render();
    pointer(0, "on_mouse_down", 2); render();
    const draft = panel.treeMap.draft;
    panel.treeInput.set_value("未保存的改名");
    hidden = true; render();
    expect(panel.treeMap.draft).toBe(draft);
    expect(panel.treeInput.value()).toBe("未保存的改名");
    fire("cancel"); render();
    expect(panel.treeMap.selected).toBe(-1);
    expect(handlers.has("map-inspector")).toBe(false);
    panel.treeMap = null; render();
    expect(panel.treeMap.hideDone).toBe(true);
    expect(panel.treeMap.layout.nodes.some(n => n.label === "旧事项")).toBe(false);
  } finally { restore(); }
});

test("隐藏项不能成为排序缩进的隐形落点，隐藏父项下的子项仍按原行改名", async () => {
  let hidden = false;
  const text = "- [ ] A\n- [x] B\n- [ ] C\n- [x] 父项\n  - [ ] 后代\n";
  const { panel, render, pointer, fire, click, handlers, submit, restore } = await mapPanel(text, {
    shared: key => key === "docket.hideDone" && hidden,
    setShared: (_key, value) => { hidden = value; },
  });
  const select = i => { pointer(i, "on_mouse_down"); pointer(i, "on_window_mouse_up"); render(); };
  try {
    panel.edit = (cx, file, apply, saved) => {
      panel.files = new Map(panel.files).set(file, apply(panel.files.get(file))); saved?.(cx);
    };
    fire("expand"); render(); select(2);
    expect(handlers.has("map-in")).toBe(true);
    click("hide-done"); select(2);
    expect(handlers.has("map-in")).toBe(false);
    expect(handlers.has("map-up")).toBe(false);
    select(0);
    expect(handlers.has("map-down")).toBe(false);
    select(4);
    expect(handlers.has("map-out")).toBe(false);
    pointer(4, "on_mouse_down", 2); render();
    panel.treeInput.set_value("继续后代"); submit(); render();
    expect(panel.files.get("_inbox.md")).toBe(text.replace("后代", "继续后代"));
    click("hide-done"); select(2);
    expect(handlers.has("map-in")).toBe(true);
  } finally { restore(); }
});

test("跨项目挂接后的空文件根被过滤时同时关闭详情和会话操作", async () => {
  let hidden = false;
  const { panel, render, pointer, fire, click, handlers, restore } = await mapPanel("", {
    props: () => ({ view: "overview" }),
    shared: key => key === "docket.hideDone" && hidden,
    setShared: (_key, value) => { hidden = value; },
  });
  try {
    panel.config.overviewGroups = { "office.md": { title: "办公", sections: [{ path: ["Transfer"], under: "capture", ids: ["transfer-*"] }] } };
    panel.files = new Map([["robot.md", "- [ ] 数采 id:capture"], ["office.md", "- [ ] 传输 id:transfer-task"]]);
    panel.treeMap = null; render(); fire("expand"); render();
    const i = panel.treeMap.items.findIndex(it => it.file === "office.md" && it.virtual === "file");
    pointer(i, "on_mouse_down"); pointer(i, "on_window_mouse_up"); render();
    expect(panel.treeMap.items[i].done).toBe(false);
    expect(handlers.has("map-inspector")).toBe(true);
    click("hide-done");
    expect(panel.treeMap.selected).toBe(-1);
    expect(handlers.has("map-inspector")).toBe(false);
    expect(handlers.has("map-owner")).toBe(false);
    expect(panel.treeMap.layout.nodes.some(n => n.i === i)).toBe(false);
    expect(panel.treeMap.layout.nodes.some(n => n.label === "传输")).toBe(true);
  } finally { restore(); }
});

test("项目和侧栏所有筛选都隐藏完成事项，详情子项和依赖不重新带回隐藏项", async () => {
  let hidden = false;
  const { panel, render, click, handlers, labels, restore } = await mapPanel("", {
    props: () => ({ view: "projects" }),
    shared: key => key === "docket.hideDone" && hidden,
    setShared: (_key, value) => { hidden = value; },
  });
  try {
    panel.files = new Map([["demo.md", `- [ ] 目标 id:target dep:ready\n  - [x] 已完成孩子 done:${panel.today}\n  - [ ] 未完成孩子\n- [x] 已完成父项 id:ready done:${panel.today}\n  - [ ] 普通未完成后代\n- [x] 完成的依赖者 dep:target done:${panel.today}\n`]]);
    panel.selected = "id:ready"; render();
    expect(handlers.has("row-3")).toBe(true);
    click("hide-done");
    expect(panel.selected).toBeNull();
    expect(handlers.has("row-4")).toBe(true);
    expect(handlers.has("row-3")).toBe(false);
    click("row-0");
    expect(handlers.has("kid-1")).toBe(false);
    expect(handlers.has("kid-2")).toBe(true);
    expect(handlers.has("up-3")).toBe(false);
    expect(handlers.has("dn-5")).toBe(false);
    click("hide-done");
    expect(handlers.has("row-4")).toBe(true);
    click("hide-done");
    panel.board = false; panel.isPanel = true; panel.expandedProjects = new Set(["demo.md"]);
    for (const filter of ["project", "recent", "pending"]) {
      panel.filter = filter; render();
      expect(labels.has("已完成父项")).toBe(false);
      expect(labels.has("已完成孩子")).toBe(false);
      expect(labels.has("完成的依赖者")).toBe(false);
      expect(handlers.has("done-demo.md")).toBe(false);
    }
    panel.filter = "project"; render();
    expect(handlers.has("item-4")).toBe(true);
    expect(labels.has(panel.ui.mapUnlinked)).toBe(true);
    click("hide-done");
    expect(handlers.has("done-demo.md")).toBe(true);
    expect(labels.has("已完成父项")).toBe(true);
  } finally { restore(); }
});

test("项目进展派发也采用同源上级规则，任务同时带详情、进展、prompt、子项和依赖", async () => {
  sessions({ workers: [{ address: "sample-parent", state: "live", foreground: { name: "codex" }, status: { app: "codex", state: "idle" }, labels: {} }] });
  const state = JSON.parse(read(join(root, "state.json")));
  state.spaces[0].tabs.push({ terminals: [{ terminal: "sample-parent" }] });
  writeFileSync(join(root, "state.json"), JSON.stringify(state));
  await cache(hostname(), [entry("writer")]);
  const source = "- [ ] 父任务 id:parent agent:sample-parent\n  上级约束\n  - [ ] 执行 id:job dep:ready\n    详情禁止改生产\n    现状第二行\n    > 只做本地修改\n    > 决定（2030-01-01，用户）：保持暂停任务\n    - [ ] 验收 agent:existing #待确认\n- [x] 准备 id:ready\n";
  // 现状必须为详情第一行，才能进入独立 status 字段。
  const text = source.replace("    详情禁止", "    现状（2030-01-01，leader）：等待本地验证\n    详情禁止");
  writeFileSync(join(data, "todo/demo.md"), text);
  save("config.json", { policy: { defaultAgent: "writer" } });
  const { panel, render, click, restore } = await mapPanel("", {
    props: () => ({ view: "projects" }), spaces: () => [{ id: "s", name: "demo" }], notify() {},
  });
  try {
    panel.files = new Map([["demo.md", text]]);
    panel.localMachine = hostname(); panel.agentCache = await Bun.file(join(data, "agents.json")).json();
    panel.refreshAgents = async () => {};
    render(); click("row-1"); click("act-go-1"); click("new-1-writer");
    await panel.writing;
    const launched = JSON.parse(read(join(root, "launch.json")));
    expect(launched.parent).toBe("sample-parent");
    const prompt = launched.task;
    for (const part of ["demo.md", "所属层级 父任务 / 执行", "上级约束", "详情禁止改生产", "等待本地验证", "只做本地修改", "保持暂停任务", "id:ready", "验收 agent:existing #待确认", "继续派发"]) expect(prompt).toContain(part);
  } finally { restore(); }
});

test("分类负责事项的新建和续派均携带分类成员，普通项目仍使用原任务范围", async () => {
  sessions(); await cache(hostname(), [entry("writer")]);
  const groups = { "demo.md": { title: "办公", sections: [
    { path: ["云", "账单"], ids: ["cost"] }, { path: ["网络"], ids: ["net"] },
  ] } };
  const { overviewItems } = await import("../map-source.js");
  let text = "- [ ] 收账单 id:cost\n  账号需要核实\n  - [ ] 子项 #待确认\n- [ ] 换网络 id:net\n  不应混入\n";
  const section = overviewItems(new Map([["demo.md", text]]), groups).find(it => it.title === "账单");
  const line = "- [ ] 统筹账单 id:" + section.ownerId;
  text += line + "\n  > 只汇总，不恢复暂停任务\n";
  writeFileSync(join(data, "todo/demo.md"), text);
  save("config.json", { policy: { defaultAgent: "writer" }, overviewGroups: groups });
  let r = cli("dispatch", line, "--space", "demo", "--map");
  expect(r.code, r.err).toBe(0);
  let prompt = JSON.parse(read(join(root, "launch.json"))).task;
  expect(prompt).toContain("收账单"); expect(prompt).toContain("账号需要核实");
  expect(prompt).toContain("子项 #待确认"); expect(prompt).not.toContain("换网络");
  expect(prompt).toContain("只汇总，不恢复暂停任务");
  sessions({ workers: [{ address: "assigned", state: "live", foreground: { name: "codex" }, status: { app: "codex", state: "idle" }, labels: {} }] });
  const state = JSON.parse(read(join(root, "state.json")));
  state.spaces[0].tabs.push({ terminals: [{ terminal: "assigned" }] });
  writeFileSync(join(root, "state.json"), JSON.stringify(state));
  writeFileSync(join(data, "todo/demo.md"), text.replace(line, line + " agent:assigned"));
  r = cli("dispatch", line + " agent:assigned", "--space", "demo", "--map", "--to", "assigned");
  expect(r.code, r.err).toBe(0);
  prompt = JSON.parse(read(join(root, "sent.jsonl")).trim()).message;
  expect(prompt).toContain("收账单"); expect(prompt).not.toContain("换网络");
});

test("收件箱移入项目后按目标分类负责人派发，正文使用迁移后的文件", async () => {
  mapSessions([mapWorker("owner")]); await cache(hostname(), [entry("codex")]);
  const groups = { "demo.md": { title: "办公", sections: [{ path: ["费用"], ids: ["cost"] }] } };
  const { overviewItems } = await import("../map-source.js");
  const line = "- [ ] 账单 id:cost";
  const section = overviewItems(new Map([["demo.md", line]]), groups)[1];
  writeFileSync(join(data, "todo/demo.md"), "- [ ] 统筹费用 id:" + section.ownerId + " agent:owner\n");
  writeFileSync(join(data, "todo/_inbox.md"), line + "\n");
  save("config.json", { policy: { defaultAgent: "codex" }, overviewGroups: groups });
  const r = cli("dispatch", line, "--map", "--from-inbox", "--space", "demo");
  expect(r.code, r.err).toBe(0);
  expect(JSON.parse(r.out)).toMatchObject({ parent: "owner", reportTo: "owner" });
  const prompt = JSON.parse(read(join(root, "launch.json"))).task;
  expect(prompt).toContain("所属层级 办公 / 费用 / 账单");
  expect(prompt).toContain("来源文件 " + join(data, "todo/demo.md"));
  expect(prompt).not.toContain("todo/_inbox.md");
});

test("进展页收件箱选择器锁定打开时的 space，切换 space 后仍派到原目标", async () => {
  let active = "demo";
  const calls = [];
  const { panel, render, click, labels, restore } = await mapPanel("- [ ] 收件箱\n", {
    props: () => ({ view: "projects" }), focused: () => ({ space: active }),
    spaces: () => [{ id: "demo", name: "demo" }, { id: "other", name: "other" }],
    exec: async (_cmd, args) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; },
  });
  try {
    panel.agentCache = { machines: { local: { agents: [entry("codex")] } } };
    panel.localMachine = "local"; panel.refreshAgents = async () => {};
    render(); click("row-0"); click("act-go-0");
    active = "other"; render();
    expect(labels.has(panel.ui.mapInboxTarget("demo"))).toBe(true);
    click("new-0-codex"); await panel.writing;
    expect(calls[0].slice(-4)).toEqual(["--map", "--from-inbox", "--space", "demo"]);
  } finally { restore(); }
});
