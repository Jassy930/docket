#!/usr/bin/env bun
// 找某个 space 里担任某个角色的会话：前台 agent 在岗且带有 hc 标签 todo.role=<role> 的终端。
//   bun bin/lead.js <space 名> [--role lead|liaison|hub]   有就打印终端地址；缺岗时在 stderr 提示，退出码 1
//   bun bin/lead.js <space 名> --folder                 打印项目真实目录（依次取 leader 的 todo.folder、其他终端的 todo.folder、space 登记的目录）
//   bun bin/lead.js --owner <space 名> --send "<消息>"    通知当前项目负责人，缺岗时找中枢
//   hc label <终端> todo.role=lead                      指定角色（同一个 space 每个角色只设一个）
//   hc label <leader> todo.folder=<目录>                space 登记的目录不是项目真实目录时，由 leader 声明
import { ui } from "../i18n.js";
import { readConfig } from "./config.js";
import { slug } from "../todo.js";

function run(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  return r.exitCode === 0 ? r.stdout.toString() : null;
}

function getTerminal(address) {
  return JSON.parse(run("hc", "get", address, "--json") ?? "null");
}

const foregroundApps = new Map([["claude", "claude-code"], ["codex", "codex"], ["agy", "antigravity"]]);

// hc 的 status.app 能识别进程名是版本号的 Claude；刚启动时也可以从前台命令识别。
export function getAgent(address) {
  const info = getTerminal(address);
  if (info?.state !== "live") return null;
  const command = info.foreground?.argv?.[0] || info.foreground?.name || "";
  const exe = command.split(/[\\/]/).pop().toLowerCase().replace(/^-|\.exe$/g, "");
  if (["sh", "bash", "zsh", "fish", "dash", "ksh", "csh", "tcsh", "pwsh", "powershell", "cmd"].includes(exe)) return null;
  const app = info.status?.app || foregroundApps.get(exe);
  return app ? { app, labels: info.labels, status: info.status?.state ?? info.status } : null;
}

export function sendToAgent(to, message, words) {
  const agent = getAgent(to);
  if (!agent) throw new Error(words.sessionGone(to));
  if (agent.status === "blocked")
    throw Object.assign(new Error(words.sessionBlocked(to)), { exitCode: 4 });
  const r = Bun.spawnSync(["hc", "send", to, message], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(words.commandFailed("hc send", r.stderr.toString() || r.stdout.toString()));
}

// space 是 `herdr-app ls` 里的一个 space 对象。
export function findRole(space, role) {
  for (const tab of space?.tabs ?? [])
    for (const t of tab.terminals ?? []) {
      const info = getAgent(t.terminal);
      if (info?.labels?.["todo.role"] === role) return t.terminal;
    }
  return null;
}
export const findLead = (space) => findRole(space, "lead");

export function findHub(spaces, config) {
  return findRole(spaces.find((s) => s.name === config.hubSpace), "hub");
}

export function findOwner(space, spaces, config) {
  return findLead(space) ?? findHub(spaces, config);
}

// todo.folder 属于项目，声明目录的 agent 退出后仍然有效。
export function projectFolder(space) {
  let otherFolder;
  for (const tab of space.tabs ?? []) {
    for (const { terminal } of tab.terminals ?? []) {
      const labels = getTerminal(terminal)?.labels;
      const folder = labels?.["todo.folder"];
      if (!folder) continue;
      if (labels["todo.role"] === "lead") return folder;
      otherFolder ??= folder;
    }
  }
  return otherFolder || space.folder || undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const sendIndex = argv.indexOf("--send");
  const message = sendIndex < 0 ? null : argv.splice(sendIndex, 2)[1];
  if (sendIndex >= 0 && !message) { console.error("--send 需要消息正文"); process.exit(1); }
  const wantFolder = argv.includes("--folder");
  if (wantFolder) argv.splice(argv.indexOf("--folder"), 1);
  const wantOwner = argv.includes("--owner");
  if (wantOwner) argv.splice(argv.indexOf("--owner"), 1);
  const i = argv.indexOf("--role");
  const role = i < 0 ? "lead" : argv.splice(i, 2)[1];
  if (!role) { console.error("--role 需要角色名"); process.exit(1); }
  const name = argv[0] ?? "";
  const spaces = JSON.parse(run("herdr-app", "ls") ?? '{"spaces":[]}').spaces;
  const space = spaces.find((s) => slug(s.name) === slug(name));
  if (wantFolder) {
    const f = space && projectFolder(space);
    if (!f) process.exit(1);
    console.log(f);
    process.exit(0);
  }
  const config = readConfig();
  const words = ui[config.lang];
  const who = wantOwner ? findOwner(space, spaces, config) : findRole(space, role);
  if (!who) {
    console.error(wantOwner ? words.noOwner(config.hubSpace) : words.roleMissing(name, role));
    process.exit(1);
  }
  if (message != null) {
    try { sendToAgent(who, message, words); }
    catch (err) { console.error(err.message); process.exit(err.exitCode ?? 1); }
  }
  console.log(who);
}
