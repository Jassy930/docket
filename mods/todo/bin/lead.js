#!/usr/bin/env bun
// 找某个 space 里担任某个角色的会话：带 hc 标签 todo.role=<role> 的活终端。
//   bun bin/lead.js <space 名> [--role lead|liaison|hub]   有就打印终端地址；没有就什么都不打印，退出码 1
//   bun bin/lead.js <space 名> --folder                 打印项目真实目录（leader 的 todo.folder 优先，否则 space 登记的目录）
//   hc label <终端> todo.role=lead                      指定角色（同一个 space 每个角色只设一个）
//   hc label <leader> todo.folder=<目录>                space 登记的目录不是项目真实目录时，由 leader 声明
import { readConfig } from "./config.js";
import { slug } from "../todo.js";

function run(cmd, ...args) {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  return r.exitCode === 0 ? r.stdout.toString() : null;
}

// space 是 `herdr-app ls` 里的一个 space 对象。
export function findRole(space, role) {
  for (const tab of space?.tabs ?? [])
    for (const t of tab.terminals ?? []) {
      const info = JSON.parse(run("hc", "get", t.terminal, "--json") ?? "null");
      if (info?.state === "live" && info.labels?.["todo.role"] === role) return t.terminal;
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

// 项目的真实目录：leader 用 hc 标签 todo.folder=<目录> 声明的优先，没有才用 space 登记的目录。
export function projectFolder(space) {
  const lead = findLead(space);
  const label = lead && JSON.parse(run("hc", "get", lead, "--json") ?? "null")?.labels?.["todo.folder"];
  return label || space.folder || undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const wantFolder = argv.includes("--folder");
  if (wantFolder) argv.splice(argv.indexOf("--folder"), 1);
  const wantOwner = argv.includes("--owner");
  if (wantOwner) argv.splice(argv.indexOf("--owner"), 1);
  const i = argv.indexOf("--role");
  const role = i < 0 ? "lead" : argv.splice(i, 2)[1];
  const name = argv[0] ?? "";
  const spaces = JSON.parse(run("herdr-app", "ls") ?? '{"spaces":[]}').spaces;
  const space = spaces.find((s) => slug(s.name) === slug(name));
  if (wantFolder) {
    const f = space && projectFolder(space);
    if (!f) process.exit(1);
    console.log(f);
    process.exit(0);
  }
  const who = wantOwner ? findOwner(space, spaces, readConfig()) : findRole(space, role);
  if (!who) process.exit(1);
  console.log(who);
}
