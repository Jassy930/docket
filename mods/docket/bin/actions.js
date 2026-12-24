import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tags, protocol, promptLine, attachmentLine, ui } from "../i18n.js";
import { addComment, addPromptLine, parse, parseFile, projectFile, resolveComments, setAgent, setStatus, toggle, unflag, unmetDeps } from "../todo.js";
import { taskContext } from "../map-source.js";
import manifest from "../mod.json" with { type: "json" };
import { expandHome, resolveDataHome } from "./data-home.js";

export const language = (value) => (value ?? process.env.LANG ?? "").startsWith("zh") ? "zh" : "en";

export function readJson(path, lang = language()) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw new Error(ui[lang].configRead(path, err.message));
  }
}

export function loadConfig(home, { create = false } = {}) {
  const saved = readJson(join(home, "config.json"));
  const lang = language(saved?.lang);
  if (saved && Object.hasOwn(saved, "todoFile")) throw Error(ui[lang].todoFileRemoved);
  const todoDir = resolve(home, expandHome(saved?.todoDir ?? "todo"));
  if (create) mkdirSync(todoDir, { recursive: true });
  const agents = {};
  const defaults = { claude: { app: "claude-code" }, antigravity: { taskArg: ["-i"] } };
  for (const key of new Set([...Object.keys(defaults), ...Object.keys(saved?.agents ?? {})])) {
    agents[key] = { app: key, extraArgs: [], taskArg: null, ...defaults[key], ...saved?.agents?.[key] };
  }

  return {
    version: saved?.version ?? 1,
    lang,
    dataHome: home,
    todoDir,
    hubSpace: saved?.hubSpace ?? "todo-hub",
    overviewFiles: saved?.overviewFiles,
    overviewGroups: saved?.overviewGroups ?? {},
    agents,
    policy: { defaultAgent: "claude", leaderAgent: "claude", liaisonAgent: null, limits: {}, guide: "", notesFile: null, autoCleanup: true, ...saved?.policy },
    configured: saved !== null,
  };
}

export function listFiles({ todoDir }) {
  return readdirSync(todoDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name).sort();
}

export function loadItems(config) {
  return listFiles(config).flatMap((file) => parseFile(file, readFileSync(join(config.todoDir, file), "utf8")));
}

export function findItem(items, line, nth = 0, space, lang = language()) {
  const sameLine = items.filter((it) => it.line === line);
  const matches = sameLine.filter((it) => it.nth === nth && (!space || it.file === projectFile(space)));
  if (matches.length === 1) return matches[0];
  const projects = (rows) => [...new Set(rows.map((it) => it.file.slice(0, -3)))].join(", ");
  if (matches.length > 1) throw Error(ui[lang].ambiguousLine(projects(matches)));
  throw Error(ui[lang].lineMissing + (sameLine.length ? " (" + projects(sameLine) + ", --nth)" : ""));
}

export function checkAction(cmd, it, lang = "zh", selfReview = false) {
  if (selfReview && it.done) throw new Error(ui[lang].alreadyDone);
  if (selfReview && (it.flags.includes(tags.intervention) || cmd === "accept" && it.flags.includes(tags.approval)))
    throw new Error(ui[lang].selfReviewHeld);
  if ((cmd === "accept" && !selfReview || cmd === "reject") && (it.done || !it.flags.includes(tags.acceptance)))
    throw new Error(ui[lang].mustReview(protocol[lang].tags.acceptance));
  if (cmd === "confirm" && !it.flags.includes(tags.approval)) throw new Error(ui[lang].mustConfirm(protocol[lang].tags.approval));
}

export async function writeItem({ todoDir, lang, overviewGroups }, selected, cmd, note, date) {
  const selfReview = (cmd === "accept" || cmd === "confirm") && note && typeof note === "object";
  if (selfReview && (typeof note.reason !== "string" || !note.reason.trim() || typeof note.actor !== "string" || !note.actor.trim()))
    throw new Error(ui[lang].selfReviewReason);
  const path = join(todoDir, selected.file);
  for (let i = 0; i < 3; i++) {
    const cur = await readFile(path, "utf8");
    const items = parseFile(selected.file, cur);
    const it = findItem(items, selected.line, selected.nth, null, lang);
    checkAction(cmd, it, lang, selfReview);
    if (selfReview && cmd === "accept") {
      if (taskContext(cur, it, overviewGroups).children.some(child => !child.done)) throw new Error(ui[lang].selfReviewChildren);
      if (it.deps.length && unmetDeps(loadItems({ todoDir }), it).length) throw new Error(ui[lang].selfReviewDeps);
    }
    const { line, nth } = it;
    let next;
    switch (cmd) {
      case "toggle":
      case "accept": next = toggle(cur, line, nth, date); break;
      case "confirm": next = unflag(cur, line, nth, tags.approval); break;
      case "comment": next = addComment(cur, line, nth, date, note, lang); break;
      case "status": next = setStatus(cur, line, nth, date, note.status, note.report, lang); break;
      case "attach":
        if (it.attachments.some(a => a.path === note.path && a.caption === note.caption)) return { it, date };
        next = addPromptLine(cur, line, nth, attachmentLine(lang, { ...note, date }));
        break;
      case "reject":
        next = addPromptLine(cur, line, nth, promptLine(lang, "feedback", date, note));
        next = unflag(next, line, nth, tags.acceptance);
        break;
    }
    if (selfReview) {
      const fresh = parseFile(it.file, next)[items.indexOf(it)];
      const result = ui[lang].selfReview(cmd, note.reason.trim());
      next = setStatus(next, fresh.line, fresh.nth, date, result, null, lang);
      next = addPromptLine(next, fresh.line, fresh.nth, promptLine(lang, "report", date, result, note.actor.trim()));
    }
    if (await readFile(path, "utf8") !== cur) continue;
    await writeFile(path, next);
    // 去标签可能改变同一整行的出现序号，但追加意见不会改变事项的顺序。
    return { it: cmd === "reject" ? parseFile(it.file, next)[items.indexOf(it)] : it, date };
  }
  throw new Error("事项文件一直在被改，本次没有写入，请稍后重试");
}

export async function answerDecision(config, it, decision, date) {
  const { line, nth } = it;
  if (!it.flags.includes(tags.intervention)) throw Error(ui[config.lang].mustDecide(protocol[config.lang].tags.intervention));
  if (!decision) throw Error("answer 要带上决定的内容");
  const path = join(config.todoDir, it.file);
  const note = promptLine(config.lang, "decision", date, decision, "user");
  for (let i = 0; i < 3; i++) {
    const cur = await readFile(path, "utf8");
    if (!parse(cur).some((x) => x.line === line && x.nth === nth)) throw Error("这一行刚被改过或删掉了，决定没有写回。请重新 list 后再试");
    const next = unflag(addPromptLine(cur, line, nth, note), line, nth, tags.intervention);
    if ((await readFile(path, "utf8")) !== cur) continue;
    await writeFile(path, next);
    return;
  }
  throw Error("事项文件一直在被改，决定没有写回，请稍后重试");
}

export async function resolveComment({ todoDir, lang }, selected, reply, date) {
  const { line, nth } = selected;
  const path = join(todoDir, selected.file);
  for (let i = 0; i < 3; i++) {
    const cur = await readFile(path, "utf8");
    const it = parse(cur).find((x) => x.line === line && x.nth === nth);
    if (!it) throw Error(ui[lang].lineMissing);
    if (!it.comments.some((c) => !c.done)) throw Error(ui[lang].noPendingItem);
    const next = resolveComments(cur, line, nth, date, reply.replace(/\s*\n\s*/g, " "), lang);
    if ((await readFile(path, "utf8")) !== cur) continue;
    await writeFile(path, next);
    return { resolved: it.comments.filter((c) => !c.done).length, item: it.title };
  }
  throw Error("事项文件一直在被改，没写进去，请稍后重试");
}

export function checkDispatch(items, item, lang) {
  const words = ui[lang];
  const fail = (message, exitCode) => { throw Object.assign(new Error(message), { exitCode }); };
  if (item.done) fail(words.alreadyDone, 1);
  if (item.flags.includes(tags.approval)) fail(words.dispatchHeld(protocol[lang].tags.approval), 3);
  const unmet = unmetDeps(items, item);
  if (unmet.length) fail(words.depsOpen(unmet.map((id) => {
    const dep = items.find((x) => x.id === id);
    return dep ? `${dep.title} (id:${id})` : words.depMissing(id);
  }).join(lang === "zh" ? "、" : ", ")), 5);
}

export async function assignAgent(config, item, line, ref) {
  const path = join(config.todoDir, item.file);
  let wrote = false;
  for (let i = 0; i < 3 && !wrote; i++) {
    const cur = await readFile(path, "utf8");
    const next = setAgent(cur, line, item.nth, ref);
    // 没变化：要么这一行本来就记着这个会话（续推时常见，算成功），要么这一行没了。
    if (next === cur) { wrote = line.includes(`agent:${ref}`) && cur.split("\n").filter((l) => l === line).length > item.nth; break; }
    if ((await readFile(path, "utf8")) !== cur) continue;
    await writeFile(path, next);
    wrote = true;
  }
  return wrote;
}

export function roleValues(config, bin) {
  const { lang } = config;
  const home = resolveDataHome();
  const { tags, events } = protocol[lang];
  return {
    BIN: bin.replaceAll("'", "'\\''"),
    TODO_DIR: config.todoDir, CONFIG: join(home, "config.json"), SKILL_DIR: join(home, "skill"), HUB_SPACE: config.hubSpace,
    VERSION: manifest.version,
    ...Object.fromEntries(Object.entries(tags).map(([k, v]) => [`TAG_${k}`, "#" + v])),
    ...Object.fromEntries(Object.entries(events).map(([k, v]) => [`EVENT_${k}`, v])),
    DECISION_LINE: promptLine(lang, "decision", "YYYY-MM-DD", "…", "user"),
    FEEDBACK_LINE: promptLine(lang, "feedback", "YYYY-MM-DD", "…"),
    COMMENT_LINE: promptLine(lang, "comment", "YYYY-MM-DD", "…", "pending"),
    RESOLVED_LINE: promptLine(lang, "comment", "YYYY-MM-DD", "…", "resolved"),
    REPLY_LINE: promptLine(lang, "reply", "YYYY-MM-DD", "…", "leader"),
    STATUS_LINE: promptLine(lang, "status", "YYYY-MM-DD", "…", "leader"),
    REPORT_LINE: promptLine(lang, "report", "YYYY-MM-DD", "…", "leader"),
  };
}
