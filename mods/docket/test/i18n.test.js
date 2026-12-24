import { expect, test } from "bun:test";
import { join } from "node:path";
import { add, addComment, parse, resolveComments, toggle, unflag } from "../todo.js";
import { attachmentLine, dispatchTask, protocol, threadEntry, threadHeading, ui } from "../i18n.js";

test.each(["zh", "en"])("%s 派发正文只向直接上级汇报，由接收者决定继续上报", lang => {
  const item = parse("- [ ] Task")[0];
  const text = dispatchTask(lang, item, null, 'bun report.js parent', null, null, null, 'bun dispatch.js', 'demo');
  for (const word of lang === "zh" ? ["只向此次指定的直接上级汇报", "自行决定", "不自动转发", "不抄送或越级"]
    : ["Report only to your assigned direct parent", "decide whether", "Do not forward them automatically", "without copying or bypassing"])
    expect(text).toContain(word);
  expect(text).toContain("bun report.js parent");
  expect(text).not.toContain("\n");
});

test.each(["zh", "en"])("%s 新建与续推均先检查子事项，按负责人继续分层派发", lang => {
  const item = parse("- [ ] Parent")[0];
  for (const to of [null, "owner"]) {
    const text = dispatchTask(lang, item, to, "bun report.js parent", null, null, null, "bun dispatch.js", "demo");
    for (const word of lang === "zh"
      ? ["先重读项目文件", "已有子事项及其负责会话", "保留原负责人", "会话 working 时只跟进", "不重复派发", "小范围工作可自行完成", "完整任务先写成缩进子事项", "范围、执行要求与验收条件", "未绑定、依赖满足且获准推进", "审批、暂停和用户验收", "各层负责会话", "--nth N"]
      : ["reread the project file", "existing child tasks and their sessions", "preserve its owner", "While its session is working, only follow up", "without dispatching it again", "do small scoped work yourself", "independently deliverable task as an indented child", "scope, instructions and acceptance criteria", "unassigned child whose dependencies and approvals allow it", "approvals, holds and user acceptance", "Owners at every level", "--nth N"])
      expect(text).toContain(word);
    expect(text).toContain('bun dispatch.js "' + (lang === "zh" ? "<子事项整行原文>" : "<exact child item line>") + '" --space demo --to "');
    expect(text).toContain(' --space demo --agent "<key>"');
    expect(text).not.toContain("\n");
  }
  for (const [command, space] of [[null, "demo"], ["bun dispatch.js", null]]) {
    const text = dispatchTask(lang, item, null, null, null, null, null, command, space);
    expect(text).toContain(lang === "zh" ? "不要启动其他 agent" : "Do not start other agents.");
    expect(text).not.toContain("--agent");
    expect(text).not.toContain("--to");
  }
});

test.each(["zh", "en"])("%s Docket 派发支持负责会话自主验收，未提供命令的调用保留原标记限制", lang => {
  const item = parse("- [ ] Task")[0];
  const args = [lang, item, null, null, null, null, null, "bun dispatch.js", "demo", null];
  const text = dispatchTask(...args, { command: "bun item.js", space: "demo" });
  for (const word of lang === "zh" ? ["已授权范围", "验收条件", "检查证据", "明确要求亲自确认", "暂停", "不冒充用户", "直接上级", "不得自行清除 #介入"]
    : ["existing authorization", "acceptance criteria", "verification evidence", "personal approval", "holds", "without claiming user approval", "direct parent", "never clear #needs-you"])
    expect(text).toContain(word);
  expect(text).toContain('bun item.js confirm "');
  expect(text).toContain('bun item.js accept "');
  expect(text).toContain('--space demo --reason "');
  expect(text).toContain("--nth N");
  expect(text).not.toContain("\n");
  const legacy = dispatchTask(...args);
  expect(legacy).toContain(lang === "zh" ? "不要改事项文件里这条事项的 agent:" : "Do not change this item's agent:");
  expect(legacy).not.toContain("--reason");
  const remote = dispatchTask(lang, item, null, "bun report.js parent", "dispatch-host", null, null, "bun dispatch.js", "demo", null,
    { command: "bun item.js", space: "demo" });
  expect(remote).toContain(lang === "zh" ? "自主处理命令须在派发主机 dispatch-host 上执行" : "Run self-review commands on the dispatch host dispatch-host");
  expect(remote).toContain(lang === "zh" ? "交直接上级代写" : "direct parent to record");
});

test("双语附图保留说明中的分隔符，按缩进归属，不占用 prompt 或对话", () => {
  const a = { date: "2030-02-03", source: "worker", caption: "A · B", path: "album/first proof.png" };
  const zh = "附图（2030-02-03，worker）：A · B · album/first proof.png";
  const en = "Attachment (2030-02-03, worker): A · B · album/first proof.png";
  expect(attachmentLine("zh", a)).toBe(zh);
  expect(attachmentLine("en", a)).toBe(en);
  const [parent, child, plain] = parse(["- [ ] Parent", "  Detail", "  > Check title", "  > " + zh,
    "  - [ ] Child", "    > " + en, "- [ ] Other", "  > Attachment notes"].join("\n"));
  expect(parent).toMatchObject({ attachments: [a], detail: "Detail", prompt: "Check title", thread: [] });
  expect(child).toMatchObject({ attachments: [a], detail: "", prompt: "", comments: [] });
  expect(plain).toMatchObject({ attachments: [], prompt: "Attachment notes" });
});

test("both sets of tags round-trip without claiming ordinary tags", () => {
  const title = "Sample #待确认 #介入 #待验收 #调研 #hub #review #confirm #other #7";
  const en = add("", title, "en").trimEnd();
  expect(en).toBe("- [ ] Sample #to-confirm #needs-you #to-accept #survey #hub #review #confirm #other #7");
  const zh = add("", en.slice(6), "zh").trimEnd();
  expect(zh).toBe("- [ ] " + title);
  expect(parse(en)[0]).toEqual({ ...parse(zh)[0], line: en });
  const mixed = "- [ ] Sample #to-accept #待验收 #review #to-accept-later";
  expect(parse(mixed)[0].flags).toEqual(["待验收"]);
  expect(toggle(mixed, mixed)).toBe("- [x] Sample #review #to-accept-later");
  expect(unflag(mixed, mixed, 0, "to-accept")).toBe("- [ ] Sample #review #to-accept-later");
});

test("resolving mixed-language comments uses the selected language and preserves the text and children", () => {
  const line = "- [ ] Parent";
  const child = "  - [ ] Child\n    > User comment (02-03, pending): Keep pending";
  const text = [line, "  > 用户评论（02-01，待处理）：First", child].join("\n");
  const commented = addComment(text, line, 0, "02-02", "Use (blue):  two spaces", "en");
  const updated = resolveComments(commented, line, 0, "02-04", "All done", "en");
  expect(updated).toBe([line, "  > User comment (02-01, resolved): First",
    "  > User comment (02-02, resolved): Use (blue):  two spaces", "  > Reply (02-04, leader): All done", child].join("\n"));
  const [parent, sub] = parse(updated);
  expect(parent.comments.map((c) => c.done)).toEqual([true, true]);
  expect(sub.comments[0].done).toBe(false);
  expect(threadHeading(parent.thread[1], "en")).toEqual({ kind: "User comment", meta: "02-02, resolved" });
  const back = resolveComments(commented, line, 0, "02-04", "Done", "zh");
  expect(back).toContain("用户评论（02-02，已处理）：Use (blue):  two spaces");
  expect(threadEntry("Decision pending until next week")).toBe(null);
});

test("host manifest titles match both panel languages", async () => {
  const manifest = await Bun.file(join(import.meta.dir, "../mod.json")).json();
  const bilingual = (key) => `${ui.zh[key]} / ${ui.en[key]}`;
  expect(manifest.title).toBe("Docket");
  expect(ui.zh.tasks).toBe(manifest.title);
  expect(ui.en.tasks).toBe(manifest.title);
  expect(manifest.palette.map((item) => item.title)).toEqual([bilingual("mapOverview"), bilingual("newTask"), bilingual("projects"), bilingual("tree")]);
  expect(manifest.palette[0].command).toBe("docket.overview");
  expect(manifest.palette[1].args.name).toBe("docket");
  expect(manifest.palette[2].args.mod).toBe("docket");
  expect(manifest.palette[2].args.name).toBe(bilingual("projects"));
  expect(manifest.palette[3].args.props.view).toBe("tree");
});

test("runtime code keeps protocol spellings and wake messages in the dictionary", async () => {
  const root = join(import.meta.dir, "..");
  const forbidden = [];
  for (const p of Object.values(protocol)) {
    for (const tag of Object.values(p.tags)) {
      forbidden.push("#" + tag);
      if (tag !== p.tags.hub) forbidden.push(tag);
    }
    for (const word of Object.values(p.kinds)) {
      forbidden.push(word + p.open, '"' + word + '"', "'" + word + "'", "|" + word, word + "|");
    }
    forbidden.push(...Object.values(p.events));
    for (const status of [p.roles.pending, p.roles.resolved]) forbidden.push(p.comma + status + p.close);
  }
  const violations = [];
  for (const path of new Bun.Glob("**/*.js").scanSync(root)) {
    if (path === "i18n.js" || path.startsWith("test/")) continue;
    const source = await Bun.file(join(root, path)).text();
    source.split("\n").forEach((line, i) => {
      if (forbidden.some((word) => line.includes(word))) {
        violations.push(`${path}:${i + 1}`);
      }
    });
  }
  expect(violations).toEqual([]);
});
