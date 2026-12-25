#!/usr/bin/env bun
// 找某个 space 里担任某个角色的会话：前台 agent 在岗且带有 hc 标签 todo.role=<role> 的终端。
//   bun bin/lead.js <space 名> [--role lead|liaison|hub]   有就打印终端地址；缺岗时在 stderr 提示，退出码 1
//   bun bin/lead.js <space 名> --folder                 打印项目真实目录（依次取 leader 的 todo.folder、其他终端的 todo.folder、space 登记的目录）
//   bun bin/lead.js --owner <space 名> --send "<消息>"    通知当前项目负责人，缺岗时找中枢
//   hc label <终端> todo.role=lead                      指定角色（同一个 space 每个角色只设一个）
//   hc label <leader> todo.folder=<目录>                space 登记的目录不是项目真实目录时，由 leader 声明
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ui } from "../i18n.js";
import { readConfig } from "./config.js";
import { slug } from "../todo.js";

function run(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  return r.exitCode === 0 ? r.stdout.toString() : null;
}

export function getTerminal(address) {
  return JSON.parse(run("hc", "get", address, "--json") ?? "null");
}

const foregroundApps = new Map([["claude", "claude-code"], ["codex", "codex"], ["agy", "antigravity"], ["pi", "pi"], ["omp", "omp"]]);

const shells = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "csh", "tcsh", "nu", "pwsh", "powershell", "cmd"]);

function foregroundName(info) {
  const command = info?.foreground?.argv?.[0] || info?.foreground?.name || "";
  return command.split(/[\\/]/).pop().toLowerCase().replace(/^-|\.exe$/g, "");
}

// hc 的 status.app 能识别进程名是版本号的 Claude；退回 shell 后旧状态不能作准。
export function foregroundApp(info) {
  if (info?.state !== "live") return null;
  const exe = foregroundName(info);
  if (shells.has(exe)) return null;
  return info.status?.app || foregroundApps.get(exe) || null;
}

function sleepingPane(address) {
  const dir = process.env.ALMA_HERDR_SHARED_DIR || join(homedir(), ".local/state/alma/herdr");
  try {
    const { panes } = JSON.parse(readFileSync(join(dir, "sleeping.json"), "utf8"));
    return panes.find(pane => pane.pane_id === `hc:${address}`);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

export function getAgent(address, info = getTerminal(address)) {
  if (info?.state !== "live") return null;
  const sleeping = sleepingPane(address);
  const app = foregroundApp(info);
  if (app) return { app, labels: info.labels, status: info.status?.state ?? info.status, sleeping };
  return sleeping ? { app: sleeping.agent, labels: info.labels, status: "sleeping", sleeping } : null;
}

function sessionId(info) {
  return info?.labels?.["alma.session"]?.replace(/^[^:]+:[^:]+:/, "");
}

export async function wake(to, pane, words) {
  const id = pane.agent_session?.value;
  const url = `http://127.0.0.1:${process.env.ALMA_PORT || 23001}/api/herdr/wake`;
  let failure;
  try {
    const res = await fetch(url, { method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pane: pane.pane_id }),
      signal: AbortSignal.timeout(95_000) });
    if (res.ok) {
      const result = await res.json();
      if (result.ok === true) {
        // Alma 也会对未登记的 pane 返回 ok；真正恢复后会移除这条休眠记录。
        if (!sleepingPane(to)?.asleep || foregroundApp(getTerminal(to))) return;
      }
      failure = result.error?.message ?? `HTTP ${res.status}`;
    } else {
      failure = `HTTP ${res.status}`;
    }
  } catch (err) {
    // 请求发出后断线，Alma 可能仍在恢复；不要在同一终端再输一次命令。
    if (err.code !== "ConnectionRefused" && err.code !== "ECONNREFUSED") throw new Error(words.wakeFailed(to, id, err.message));
    failure = err.message;
  }

  const info = getTerminal(to);
  if (pane.asleep && foregroundApp(info)) return;
  const resume = { claude: "--resume", codex: "resume", pi: "--session", omp: "--resume" }[pane.agent];
  if (!pane.asleep || !id || !resume || info?.state !== "live" || !["sh", "bash", "dash", "zsh", "ksh", "fish"].includes(foregroundName(info)) ||
      sleepingPane(to)?.agent_session?.value !== id)
    throw new Error(words.wakeFailed(to, id, failure));
  const args = [...(pane.args ?? [])];
  if (pane.agent === "codex" && !args.includes("--no-daemon")) args.unshift("--no-daemon");
  const quote = (arg) => "'" + arg.replaceAll("'", "'\\''") + "'";
  const command = (pane.cwd ? `cd -- ${quote(pane.cwd)} && ` : "") + [pane.agent, ...args, resume, id].map(quote).join(" ");
  // 只有给 shell 的启动命令要去掉 hc 信封；任务正文保留发送者身份。
  const env = { ...process.env };
  delete env.HC_TERMINAL_ID;
  const r = Bun.spawnSync(["hc", "send", to, command], { env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(words.wakeFailed(to, id, r.stderr.toString() || r.stdout.toString()));
}

export async function sendToAgent(to, message, words) {
  let info = getTerminal(to);
  const sleeping = getAgent(to, info)?.sleeping;
  if (sleeping) {
    if (!foregroundApp(info) && !shells.has(foregroundName(info)))
      throw new Error(words.sessionGone(to, sleeping.agent_session?.value));
    await wake(to, sleeping, words);
    info = getTerminal(to);
  }
  const deadline = Date.now() + 30_000;
  for (;;) {
    const app = foregroundApp(info);
    const id = sleeping?.agent_session?.value || sessionId(info);
    if (app) {
      if (info.status?.state === "blocked" || info.status === "blocked")
        throw Object.assign(new Error(words.sessionBlocked(to)), { exitCode: 4 });
      const r = Bun.spawnSync(["hc", "send", to, message], { stdout: "pipe", stderr: "pipe" });
      if (r.exitCode === 0) return;
      const error = r.stderr.toString() || r.stdout.toString();
      if (!error.includes("still starting") || Date.now() >= deadline)
        throw new Error(words.commandFailed("hc send", error));
    } else if (!sleeping || info?.state !== "live" || Date.now() >= deadline) {
      throw new Error(words.sessionGone(to, id));
    }
    await Bun.sleep(500);
    info = getTerminal(to);
  }
}

// space 是 `herdr-app ls` 里的一个 space 对象。
export function findRole(space, role, words) {
  for (const tab of space?.tabs ?? [])
    for (const t of tab.terminals ?? []) {
      const info = getTerminal(t.terminal);
      if (info?.labels?.["todo.role"] !== role) continue;
      if (getAgent(t.terminal, info)) return t.terminal;
      if (words) console.error(words.sessionGone(t.terminal, sessionId(info)));
    }
  return null;
}
export const findLead = (space, words) => findRole(space, "lead", words);

export function findHub(spaces, config, words) {
  return findRole(spaces.find((s) => s.name === config.hubSpace), "hub", words);
}

export function findOwner(space, spaces, config, words) {
  return findLead(space, words) ?? findHub(spaces, config, words);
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
  const diagnostics = message != null ? words : null;
  const who = wantOwner ? findOwner(space, spaces, config, diagnostics) : findRole(space, role, diagnostics);
  if (!who) {
    console.error(wantOwner ? words.noOwner(config.hubSpace) : words.roleMissing(name, role));
    process.exit(1);
  }
  if (message != null) {
    try { await sendToAgent(who, message, words); }
    catch (err) { console.error(err.message); process.exit(err.exitCode ?? 1); }
  }
  console.log(who);
}
