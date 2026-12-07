import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../server/generated/core.js";
import { runMaintenance } from "../server/reminders";

let root, priorHome;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "docket-reminders-"));
  priorHome = process.env.PASEO_HOME;
  process.env.PASEO_HOME = join(root, "paseo");
  setSystemTime(new Date(2030, 0, 10, 12));
});
afterEach(() => {
  setSystemTime();
  if (priorHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = priorHome;
  rmSync(root, { recursive: true, force: true });
});

function directory(name, text) {
  const config = { ...loadConfig(join(root, name)), lang: "en" };
  mkdirSync(config.todoDir, { recursive: true });
  writeFileSync(join(config.todoDir, "demo.md"), text);
  return config;
}

test("按目录与事项去重；跨日重发到期和标签，历史回复不补发", async () => {
  const items = "- [ ] A @2030-01-10 #待确认\n- [ ] B\n  > Reply (01-09, leader): Old\n";
  const a = directory("a", items), b = directory("b", items);
  const notices = [];
  const receiver = { send: async n => { notices.push(n); return { status: "sent" }; } };
  await runMaintenance(a, receiver, async () => false);
  await runMaintenance(b, receiver, async () => false);
  expect(notices).toHaveLength(2);
  const file = join(a.todoDir, "demo.md");
  appendFileSync(file, "  > 回复（01-10，leader）：新意见\n");
  await runMaintenance(a, receiver, async () => false);
  expect(notices.at(-1).body).toBe("新意见");
  writeFileSync(file, readFileSync(file, "utf8").replace("#待确认", "#介入 agent:test") + "  > 回复（01-10，leader）：补充\n");
  await runMaintenance(a, receiver, async () => false);
  expect(notices).toHaveLength(3);
  setSystemTime(new Date(2030, 0, 11, 1));
  await runMaintenance(a, receiver, async () => false);
  expect(notices).toHaveLength(4);
  expect(notices.at(-1).body).toContain("needs-you");
});

test("宿主限流后重试新回复，成功后才移走已完成事项", async () => {
  const config = directory("test", "- [x] Old done:2000-01-01\n");
  const file = join(config.todoDir, "demo.md");
  const receiver = { send: async () => ({ status: "rate_limited" }) };
  await runMaintenance(config, receiver, async () => false);
  appendFileSync(file, "  > 回复（01-10，leader）：内容\n");
  await runMaintenance(config, receiver, async () => true);
  expect(readFileSync(file, "utf8")).toContain("Old");
  const notices = [];
  receiver.send = async n => { notices.push(n); return { status: "sent" }; };
  await runMaintenance(config, receiver, async () => true);
  expect(notices.map(n => n.body)).toEqual(["内容"]);
  expect(readFileSync(join(config.todoDir, "archive/demo/2000-01.md"), "utf8")).toContain("Old");
  appendFileSync(file, "- [x] Second done:2000-02-01\n");
  await runMaintenance(config, receiver, async () => true);
  expect(readFileSync(file, "utf8")).toContain("Second");
});
