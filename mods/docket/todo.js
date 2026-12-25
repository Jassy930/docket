// 事项文件的纯文本处理，不依赖 herdr；面板（main.js）和派发脚本（bin/dispatch.js）共用，bun test 覆盖。
// 非事项行（标题、空行、备注）原样保留。

import { protocol, tags, kinds, roles, localTag, threadEntry, promptLine, attachmentEntry, ui } from "./i18n.js";
export { threadEntry } from "./i18n.js";

const ITEM = /^(\s*)- \[([ xX])\] (.*)$/;
const DUE = /(?:^|\s)@(\d{4}-\d{2}-\d{2})(?=\s|$)/;
export const dueDate = line => DUE.exec(line)?.[1] ?? null;
export const attachmentDir = "data/docket/attachments";
const AGENT = /(?:^|\s)agent:(\S+)/;
const DONE = /(?:^|\s)done:(\d{4}-\d{2}-\d{2})(?=\s|$)/; // 完成日期，归档按它算
// 依赖：被依赖的事项带 id:<短名>，依赖它的事项写 dep:<短名>[,<短名>]。id 全局唯一，可以跨项目。
const ID = /(?:^|\s)id:(\S+)/;
const DEP = /(?:^|\s)dep:(\S+)/g;
// 状态标签：只由面板和主会话增删。
export const FLAGS = [tags.approval, tags.intervention, tags.acceptance];
// 普通标签：#后面不是纯数字（"#7" 这种 issue 编号留在标题里）。
const TAG = /(^|\s)#(?!\d+(?=\s|$))([^\s#]+)(?=\s|$)/g;

// 每个事项：line 原文；nth 是同样内容的行里它排第几（0 起），改写时据此精确定位；
// indent 是行首空白长度（子事项缩进在父事项下）；title 去掉了日期、agent 和状态标签；
// group 由文件名决定，收件箱用 null；
// detail 是紧跟在事项下面、缩进更深的非事项行（Markdown 列表项的续行），去掉缩进后用换行连起来，没有就是 ""；
// 其中以 ">" 开头的行（引用行）是给 agent 的 prompt，单独放进 prompt（去掉 "> "），不算进 detail。
// 详情第一行如果是 leader 写的现状行（格式见 promptLine 的 status），放进 status: { date, text }，不算进 detail。
// detail 给人看，prompt 给 agent。派发同时携带详情、现状和执行要求。
export function parse(text, group = null) {
  const seen = new Map();
  const items = [];
  let last = null; // 还在收详情的事项；遇到空行或缩进不够深的行就停
  const stack = []; // 祖先链，用来算 parent（最近的缩进更浅的事项标题）
  for (const line of (text ?? "").split("\n")) {
    const m = ITEM.exec(line);
    if (!m) {
      const deeper = last && line.trim() !== "" && /^\s*/.exec(line)[0].length > last.indent;
      if (!deeper) { last = null; continue; }
      const txt = line.trim();
      const key = txt.startsWith(">") ? "prompt" : "detail";
      const status = key === "detail" && !last.detail && !last.status && threadEntry(txt);
      if (status?.kind === kinds.status) {
        last.status = { date: status.meta.split(protocol.zh.comma)[0], text: status.text };
        continue;
      }
      const body = key === "prompt" ? txt.replace(/^>\s?/, "") : txt;
      const attachment = key === "prompt" && attachmentEntry(body);
      if (attachment) {
        last.attachments.push(attachment);
        continue;
      }
      last[key] += (last[key] ? "\n" : "") + body;
      const th = key === "prompt" && threadEntry(body);
      if (th) {
        last.thread.push(th);
        if (th.kind === kinds.comment) last.comments.push({ date: th.meta.split(protocol.zh.comma)[0], done: th.meta.includes(roles.resolved), text: th.text });
      }
      continue;
    }
    const nth = seen.get(line) ?? 0;
    seen.set(line, nth + 1);
    const body = m[3];
    const labels = [...body.matchAll(TAG)].map((x) => localTag(x[2], "zh"));
    const title = body.replace(DUE, "").replace(AGENT, "").replace(DONE, "")
      .replace(ID, "").replace(DEP, "").replace(TAG, "$1");
    while (stack.length && stack.at(-1).indent >= m[1].length) stack.pop();
    last = {
      line, nth, indent: m[1].length, done: m[2] !== " ",
      parent: stack.at(-1)?.title ?? null,
      title: title.replace(/\s+/g, " ").trim(),
      status: null,
      detail: "",
      prompt: "",
      // prompt 里的对话行（用户评论 / 回复 / 决定 / 验收意见），面板单独显示成“对话”；comments 是其中的用户评论及处理状态。
      thread: [],
      comments: [],
      attachments: [],
      due: dueDate(body),
      doneAt: DONE.exec(body)?.[1] ?? null,
      id: ID.exec(body)?.[1] ?? null,
      deps: [...body.matchAll(DEP)].flatMap((x) => x[1].split(",")).filter(Boolean),
      agent: AGENT.exec(body)?.[1] ?? null,
      flags: FLAGS.filter((f) => labels.includes(f)),
      tags: labels.filter((tag) => !FLAGS.includes(tag)),
      group,
    };
    items.push(last);
    stack.push(last);
  }
  return items;
}

// 依赖没完成的 id 列表：找不到的 id 也算没完成（写错了要能看出来）。
export function unmetDeps(items, it) {
  return it.deps.filter((id) => !items.find((x) => x.id === id)?.done);
}

// 子事项进度：缩进在 items[i] 下面的所有事项里，完成了几个、一共几个。
export function subProgress(items, i) {
  let done = 0, total = 0;
  for (let k = i + 1; k < items.length && items[k].indent > items[i].indent; k++) {
    if (items[k].virtual) continue;
    total++;
    if (items[k].done) done++;
  }
  return { done, total };
}

// 依赖图：up[i] 是 items[i] 直接依赖的事项下标，down[i] 是直接依赖 items[i] 的事项下标。找不到的 id 不进图。
export function depGraph(items) {
  const byId = new Map();
  items.forEach((it, i) => it.id && byId.set(it.id, i));
  const up = items.map((it, i) => it.deps.map((d) => byId.get(d)).filter((k) => k !== undefined && k !== i));
  const down = items.map(() => []);
  up.forEach((ks, i) => ks.forEach((k) => down[k].push(i)));
  return { up, down };
}

// 从 i 出发沿 edges 能到的所有下标（不含 i 自己），有环也不会死循环。
export function reach(edges, i) {
  const seen = new Set();
  const stack = [...edges[i]];
  while (stack.length) {
    const k = stack.pop();
    if (k === i || seen.has(k)) continue;
    seen.add(k);
    stack.push(...edges[k]);
  }
  return seen;
}

// 稳定 key：选中、悬停、打回都用它，不用整行原文（agent 加了 agent:/done:/标签，行就变了）。
export const keyOf = (it) => it.id ? `id:${it.id}` : `${it.group ?? ""}|${it.parent ?? ""}|${it.title}${it.occurrence ? `|${it.occurrence}` : ""}`;

export function projectJump(items, key, projectPick) {
  const index = items.findIndex(item => keyOf(item) === key);
  if (index < 0) return null;
  return { index, selected: key, projectPick: projectPick === undefined ? undefined : items[index].group };
}

// 状态优先级：父事项显示自己和未完成子事项里最高的那个（只用于显示，派发、确认仍看事项自己）。
const RANK = { done: 0, todo: 1, paused: 2, waiting: 3, active: 4, review: 5, blocked: 6 };
export function effectiveStates(items, own) {
  return items.map((it, i) => {
    if (it.done) return "done";
    let best = own[i];
    for (let k = i + 1; k < items.length && items[k].indent > it.indent; k++)
      if (!items[k].done && RANK[own[k]] > RANK[best]) best = own[k];
    return best;
  });
}

// 推进状态（项目进展视图左侧的图标）。agentStatus 是关联 agent 的实时状态，没有或已结束就是 null。
export function progressState(it, agentStatus, unmet) {
  if (it.done) return "done";
  if (agentStatus === "blocked" || it.flags.includes(tags.intervention)) return "blocked";
  if (it.flags.includes(tags.acceptance)) return "review";
  if (unmet.length || it.flags.includes(tags.approval)) return "waiting";
  if (agentStatus === "working") return "active";
  return agentStatus ? "paused" : "todo";
}

// 事项自己的续行（详情 / prompt）范围：[i+1, end)，不含子事项。
function ownEnd(lines, i) {
  const indent = /^\s*/.exec(lines[i])[0].length;
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== "" && !ITEM.test(lines[j]) && /^\s*/.exec(lines[j])[0].length > indent) j++;
  return j;
}

// 用户评论：记成待处理，留在文件和 git 历史里，下次派发 agent 也能看到。
export const addComment = (text, line, nth, date, note, lang = "zh") =>
  addPromptLine(text, line, nth, promptLine(lang, "comment", date, note, "pending"));

// Resolving a parent must leave its children’s comments pending.
export function resolveComments(text, line, nth, date, reply, lang = "zh") {
  const lines = (text ?? "").split("\n");
  const i = locate(lines, line, nth);
  if (i < 0) return text;
  const end = ownEnd(lines, i);
  for (let k = i + 1; k < end; k++) {
    const quote = /^(\s*>\s?)(.*)$/.exec(lines[k]);
    const entry = quote && threadEntry(quote[2]);
    if (entry?.kind !== kinds.comment) continue;
    const [originalDate, state, extra] = entry.meta.split(protocol.zh.comma);
    if (state === roles.pending && extra === undefined) lines[k] = quote[1] + promptLine(lang, "comment", originalDate, entry.text, "resolved");
  }
  const out = lines.join("\n");
  return reply ? addPromptLine(out, line, nth, promptLine(lang, "reply", date, reply, "leader")) : out;
}

// 本地日期，不用 toISOString（那是 UTC，凌晨会差一天）。
export const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// 今天到期或已过期、且未完成。
export const isDue = (it, today) => !it.done && it.due !== null && it.due <= today;

// 只有月日的旧记录补上年份；跨年时，十二月的记录属于上一年。
const fullDate = (date, today) =>
  date.length === 5 ? `${Number(today.slice(0, 4)) - Number(date > today.slice(5))}-${date}` : date;

// 一行摘要：有现状用现状，旧事项退回详情第一行。rest 是摘要之外、放进详细过程的详情。
export function summary(it) {
  if (it.status) return { ...it.status, rest: it.detail };
  const [text = "", ...rest] = it.detail.split("\n");
  return { date: null, text, rest: rest.join("\n") };
}

// 详细过程：对话行（汇报、决定、评论、回复、验收意见）和附图按日期倒序，同一天里文件中靠后的在前。
export function timeline(it, today) {
  const rows = [
    ...it.thread.map(entry => ({ date: entry.meta.split(protocol.zh.comma)[0], entry })),
    ...it.attachments.map(attachment => ({ date: attachment.date, attachment })),
  ].map((row, k) => ({ row, k, sort: fullDate(row.date, today) }));
  return rows.sort((a, b) => b.sort.localeCompare(a.sort) || b.k - a.k).map(x => x.row);
}

// 引用正文可能提到计划日期。只取记录开头或标题后的日期，附图日期由解析器单独保存。
const entryDate = /^(?:[^()（）:：\n]+?\s*[（(:：]\s*)?((?:\d{4}-)?\d{2}-\d{2})(?=$|[\s,，)）：:])/;

export function lastActivity(item, today, statusMs = 0) {
  let latest = item.status?.date > (item.doneAt ?? "") ? item.status.date : item.doneAt ?? "";
  for (const line of (item.detail + "\n" + item.prompt).split("\n")) {
    let date = entryDate.exec(line)?.[1];
    if (!date) continue;
    date = fullDate(date, today);
    if (date > latest) latest = date;
  }
  for (const image of item.attachments) if (image.date > latest) latest = image.date;
  return Math.max(latest ? Date.parse(latest + "T00:00:00") : 0, statusMs);
}

export function pendingPriority(item, today) {
  if (item.done) return null;
  if (item.due && item.due < today) return 0;
  if (item.flags.includes(tags.intervention)) return 1;
  if (item.flags.includes(tags.approval)) return 2;
  if (item.flags.includes(tags.acceptance)) return 3;
  if (item.comments.some(c => !c.done)) return 4;
  return item.due === today ? 5 : null;
}

// 下标指向同一份事项快照，Paseo 可在一次读取中切换视图，无需重复传输正文和附图。
export function itemViews(items, today, sessionTime = () => 0) {
  const start = new Date(today + "T00:00:00");
  const end = new Date(start);
  start.setDate(start.getDate() - 2);
  end.setDate(end.getDate() + 1);
  const pending = [], recent = [], projects = new Map();
  items.forEach((it, index) => {
    const priority = pendingPriority(it, today);
    if (priority !== null) pending.push({ index, priority });
    const time = lastActivity(it, today, sessionTime(it.agent));
    if (time >= start.getTime() && time < end.getTime()) recent.push({ index, time });
    if (!projects.has(it.file)) projects.set(it.file, { file: it.file, open: [], done: [] });
    projects.get(it.file)[it.done ? "done" : "open"].push(index);
  });
  return {
    pending: pending.sort((a, b) => a.priority - b.priority).map(row => row.index),
    recent: recent.sort((a, b) => b.time - a.time).map(row => row.index),
    project: [...projects.values()],
  };
}

// level: "overdue" | "today" | null。两个日期都按 UTC 解析，相减正好是整天数。
export function dueLabel(due, today, lang = "zh") {
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
  if (days < 0) return { text: ui[lang].overdue(-days), level: "overdue" };
  if (days === 0) return { text: ui[lang].today, level: "today" };
  return { text: days === 1 ? ui[lang].tomorrow : due.slice(5), level: null };
}

export const slug = (name) => name.trim().replace(/[\s/\\:*?"<>|]+/g, "-");
export const projectFile = (name) => (name ? slug(name) : "_inbox") + ".md";
export function parseFile(file, text) {
  const group = file === "_inbox.md" ? null : file.slice(0, -3);
  const seen = new Map();
  return parse(text, group).map((it) => {
    const key = keyOf(it);
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return { ...it, file, occurrence };
  });
}

// 第 nth 次出现的这一行在 lines 里的下标，找不到是 -1。
function locate(lines, line, nth) {
  let i = -1;
  for (let k = 0; k <= nth; k++) { i = lines.indexOf(line, i + 1); if (i < 0) return -1; }
  return i;
}

// 按行内容 + 第几次出现定位，不用行号：文件被别人改过、重读后重放同一个操作仍然对得上。
// 找不到就原样返回（调用方据此跳过写入）。
function replaceLine(text, line, nth, f) {
  const lines = (text ?? "").split("\n");
  const i = locate(lines, line, nth);
  if (i < 0) return text;
  lines[i] = f(line);
  return lines.join("\n");
}

// 只看行首复选框（标题里的 "[x]" 不算）。勾上时去掉验收标签并写完成日期；取消勾选时去掉完成日期，免得被归档。
function flip(l, today) {
  const done = ITEM.exec(l)[2] !== " ";
  let flipped = l.replace(/\[[ xX]\]/, done ? "[ ]" : "[x]").replace(DONE, "");
  if (!done) flipped = withoutFlag(flipped, tags.acceptance);
  return !done && today ? `${flipped} done:${today}` : flipped;
}
export const toggle = (text, line, nth = 0, today = null) => replaceLine(text, line, nth, (l) => flip(l, today));

// 批量验收的快照，在第一次点击时对单个文件的事项取。有 id 按 id 认；没有 id 的按“归属 + 标题”分组，
// 记下整组原行和它在组里的序号，确认时整组原样未变才认，同名项被插入、删除或重排都放弃（算进 skipped，提示重新确认）。
// 归属区分同名父项：父项有 id 用 id，否则用父项的归属加父项原行（一直追到有 id 的祖先或顶层）。
// 同一个归属对应不止一个父块（无 id、祖先和原行都相同）时认不出子项属于哪一块，归属记为 null，这类子项总是跳过，留给单项验收。
function owners(items) {
  const stack = [], paths = [];
  const own = items.map((it) => {
    while (stack.length && stack.at(-1).it.indent >= it.indent) stack.pop();
    const owner = stack.at(-1)?.path ?? "";
    const path = it.id ? `id:${it.id}` : `${owner}\n${it.line}`;
    stack.push({ it, path });
    paths.push(path);
    return owner;
  });
  const blocks = new Map();
  for (const path of paths) blocks.set(path, (blocks.get(path) ?? 0) + 1);
  return own.map((owner) => owner && blocks.get(owner) > 1 ? null : owner);
}
const groupOf = (items, own, owner, title) => items.filter((it, i) => own[i] === owner && it.title === title);
export function acceptSnapshot(items) {
  const own = owners(items);
  return items.flatMap((it, i) => {
    if (it.done || !it.flags.includes(tags.acceptance)) return [];
    const group = groupOf(items, own, own[i], it.title);
    return [{ id: it.id, owner: own[i], title: it.title, occurrence: group.indexOf(it), lines: group.map((x) => x.line) }];
  });
}

// 显示“全部通过”的项目文件：有未勾选的验收候选；pick 不是 undefined 时只算这一个项目（进展页按项目卡片筛选后）。
export const acceptFiles = (items, pick) => new Set(items.filter((it) => !it.done && it.flags.includes(tags.acceptance)
  && (pick === undefined || it.group === pick)).map((it) => it.file));

// 按项目批量验收：只勾快照里认得出、仍带验收标签且未完成的事项，子事项照勾，不连带父项。
// 一次遍历改行，返回新文本、实际勾上的标题（文件顺序）和认不出的快照条数。
export function acceptMany(text, file, snapshot, today) {
  const items = parseFile(file, text);
  const own = owners(items);
  const lines = (text ?? "").split("\n");
  const rows = new Map();
  let skipped = 0;
  for (const s of snapshot) {
    const byId = s.id && items.filter((it) => it.id === s.id);
    const group = !s.id && s.owner !== null && groupOf(items, own, s.owner, s.title);
    const it = byId ? (byId.length === 1 ? byId[0] : null)
      : group && group.length === s.lines.length && group.every((x, k) => x.line === s.lines[k]) ? group[s.occurrence] : null;
    if (!it) { skipped++; continue; }
    if (it.done || !it.flags.includes(tags.acceptance)) continue;
    rows.set(locate(lines, it.line, it.nth), it.title); // 先全部定位、后改行，相同整行的 nth 不会错位
  }
  const titles = [];
  for (const [i, title] of [...rows].sort((a, b) => a[0] - b[0])) {
    const next = flip(lines[i], today);
    if (ITEM.exec(next)?.[2] === " ") continue;
    lines[i] = next;
    titles.push(title);
  }
  return { text: titles.length ? lines.join("\n") : text, titles, skipped };
}

// 在事项自己的详情 / prompt 行末尾（子事项之前）追加一行 prompt："> <note>"。打回意见用它，留在文件和 git 历史里。
export function addPromptLine(text, line, nth, note) {
  const lines = (text ?? "").split("\n");
  const i = locate(lines, line, nth);
  if (i < 0) return text;
  const indent = /^\s*/.exec(line)[0].length;
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== "" && !ITEM.test(lines[j]) && /^\s*/.exec(lines[j])[0].length > indent) j++;
  lines.splice(j, 0, `${" ".repeat(indent + 2)}> ${note.replace(/\s*\n\s*/g, " ")}`);
  return lines.join("\n");
}

// 现状写在事项详情第一行，每个事项最多一条：已有就原地改写，没有就插在事项行下面。可选再追加一条汇报引用行。
export function setStatus(text, line, nth, date, status, report, lang = "zh") {
  const lines = (text ?? "").split("\n");
  const i = locate(lines, line, nth);
  if (i < 0) return text;
  const entry = promptLine(lang, "status", date, status.replace(/\s*\n\s*/g, " "), "leader");
  const k = lines.slice(i + 1, ownEnd(lines, i)).findIndex(l => !l.trim().startsWith(">")) + i + 1;
  if (k > i && threadEntry(lines[k].trim())?.kind === kinds.status) lines[k] = /^\s*/.exec(lines[k])[0] + entry;
  else lines.splice(i + 1, 0, " ".repeat(/^\s*/.exec(line)[0].length + 2) + entry);
  const out = lines.join("\n");
  return report ? addPromptLine(out, line, nth, promptLine(lang, "report", date, report, "leader")) : out;
}

// 归档：顶层事项完成满 days 天且所有子事项均已勾选，才连同详情和 prompt 移出。
// 没有 done: 的已完成事项（agent 直接改文件勾掉的）先补记今天，从今天起算。
// 返回 { text: 留下的内容, moved: { "年-月": "移走的行\n..." } }。
export const neededIds = (items) => new Set(items.filter((it) => !it.done).flatMap((it) => it.deps));

export function archive(text, today, days = 3, needed = neededIds(parse(text))) {
  const lines = (text ?? "").split("\n");
  const keep = [];
  const moved = {};
  for (let i = 0; i < lines.length; i++) {
    const m = /^- \[[xX]\] /.exec(lines[i]);
    if (!m) { keep.push(lines[i]); continue; }
    const end = blockEnd(lines, i);
    const block = lines.slice(i, end);
    const at = DONE.exec(block[0])?.[1];
    if (!at) block[0] += ` done:${today}`;
    const hasOpenChild = block.some((line) => ITEM.exec(line)?.[2] === " ");
    // 块里任何一行（包括子事项）的 id 还被未完成事项依赖，整块都留下。
    const ids = block.map((l) => ID.exec(l)?.[1]).filter(Boolean);
    if (at && !hasOpenChild && !ids.some((x) => needed.has(x)) && (Date.parse(today) - Date.parse(at)) / 86400000 >= days) {
      const month = at.slice(0, 7);
      moved[month] = (moved[month] ?? "") + block.join("\n") + "\n";
    } else keep.push(...block);
    i = end - 1;
  }
  return { text: keep.join("\n"), moved };
}

// 空行可以隔开同一棵树里的子事项；块末尾的空行留给下一块。
function blockEnd(lines, i) {
  const depth = (line) => /^\s*/.exec(line)[0].length;
  const indent = depth(lines[i]);
  let end = i + 1;
  for (let j = end; j < lines.length; j++) {
    if (!lines[j].trim()) continue;
    if (depth(lines[j]) <= indent) break;
    end = j + 1;
  }
  return end;
}

export function cutItem(text, line, nth = 0, withParent = false) {
  const lines = (text ?? "").split("\n");
  const i = locate(lines, line, nth);
  if (i < 0) return null;
  let start = i;
  if (withParent) {
    while (start > 0 && !/^\S/.test(lines[start])) start--;
    if (!ITEM.test(lines[start]) || /^\s/.test(lines[start])) return null;
  }
  const nthInBlock = lines.slice(start, i).filter((l) => l === line).length;
  const block = lines.splice(start, blockEnd(lines, start) - start).join("\n");
  return { block, rest: lines.join("\n"), nthInBlock };
}

export const remove = (text, line, nth = 0) => cutItem(text, line, nth)?.rest ?? text;

// 连同标签前面的空白一起去掉；标签总在 "- [ ]" 之后，不会碰到行首缩进。
const withoutFlag = (line, flag) => line.replace(TAG, (match, space, word) =>
  localTag(word, "zh") === localTag(flag, "zh") ? "" : match);
export const unflag = (text, line, nth, flag) =>
  replaceLine(text, line, nth, (l) => withoutFlag(l, flag));

// 写入或替换 agent:<终端>。
export const setAgent = (text, line, nth, addr) =>
  replaceLine(text, line, nth, (l) => (AGENT.test(l) ? l.replace(AGENT, (tag, old) => tag.slice(0, -old.length) + addr) : `${l} agent:${addr}`));

export function add(text, title, lang = "zh") {
  const t = text ?? "";
  const localized = title.replace(TAG, (_, space, word) => space + "#" + localTag(word, lang));
  return t + (t && !t.endsWith("\n") ? "\n" : "") + `- [ ] ${localized}\n`;
}

export function addChild(text, line, nth, title, lang = "zh") {
  const lines = (text ?? "").split("\n");
  const i = locate(lines, line, nth);
  if (i < 0 || !title.trim()) return text;
  const end = blockEnd(lines, i);
  const indent = /^\s*/.exec(line)[0].length + 2;
  const child = add("", title.trim(), lang).trimEnd();
  lines.splice(end, 0, " ".repeat(indent) + child);
  return lines.join("\n");
}

export function treeContext(items, i) {
  const item = items[i];
  if (!item) return {};
  let parent, previous, next;
  for (let k = i - 1; k >= 0; k--) {
    if (items[k].indent < item.indent) { parent = items[k]; break; }
    if (!previous && items[k].indent === item.indent) previous = items[k];
  }
  for (let k = i + 1; k < items.length; k++) {
    if (items[k].indent < item.indent) break;
    if (items[k].indent === item.indent) { next = items[k]; break; }
  }
  const grandparent = parent && [...items.slice(0, items.indexOf(parent))].reverse().find((x) => x.indent < parent.indent);
  return { parent, grandparent, previous, next };
}

function shiftIndent(block, amount) {
  return block.map((line) => {
    if (!line.trim() || amount === 0) return line;
    const indent = /^\s*/.exec(line)[0];
    return amount > 0 ? " ".repeat(amount) + line : indent.slice(Math.min(indent.length, -amount)) + line.slice(indent.length);
  });
}

export function moveItem(text, line, nth, direction) {
  const lines = (text ?? "").split("\n");
  const items = parse(text);
  const i = items.findIndex((item) => item.line === line && item.nth === nth);
  if (i < 0) return text;
  const item = items[i];
  const { parent, previous, next } = treeContext(items, i);
  const start = locate(lines, line, nth);
  const end = blockEnd(lines, start);
  if (direction === "in" && previous) {
    lines.splice(start, end - start, ...shiftIndent(lines.slice(start, end), 2));
  } else if (direction === "out" && parent) {
    const block = shiftIndent(lines.slice(start, end), parent.indent - item.indent);
    lines.splice(start, end - start);
    const parentStart = locate(lines, parent.line, parent.nth);
    lines.splice(blockEnd(lines, parentStart), 0, ...block);
  } else {
    const neighbor = direction === "up" ? previous : direction === "down" ? next : null;
    if (!neighbor) return text;
    const otherStart = locate(lines, neighbor.line, neighbor.nth);
    const otherEnd = blockEnd(lines, otherStart);
    if (direction === "up") {
      const moving = lines.slice(start, end), gap = lines.slice(otherEnd, start), other = lines.slice(otherStart, otherEnd);
      lines.splice(otherStart, end - otherStart, ...moving, ...gap, ...other);
    } else {
      const moving = lines.slice(start, end), gap = lines.slice(end, otherStart), other = lines.slice(otherStart, otherEnd);
      lines.splice(start, otherEnd - start, ...other, ...gap, ...moving);
    }
  }
  return lines.join("\n");
}

export function treeShape(items, hideDone = false) {
  const children = new Map(items.map((_item, i) => [i, []]));
  const roots = [];
  const stack = [];
  items.forEach((item, i) => {
    while (stack.length && items[stack.at(-1)].indent >= item.indent) stack.pop();
    if (stack.length) children.get(stack.at(-1)).push(i);
    else roots.push(i);
    stack.push(i);
  });
  if (!hideDone) return { roots, children };
  const visible = indices => indices.flatMap(i => {
    const kids = visible(children.get(i));
    children.set(i, kids);
    if (items[i].done) return kids;
    return items[i].virtual && !kids.length ? [] : [i];
  });
  return { roots: visible(roots), children };
}

// 用同一份原文定位两个块。目标在源块后面时，删除源块会改变它的行号。
export function moveBranch(text, item, target) {
  const lines = text.split("\n");
  const start = locate(lines, item.line, item.nth);
  const parent = target ? locate(lines, target.line, target.nth) : -1;
  if (start < 0 || (target && parent < 0)) return text;
  const end = blockEnd(lines, start);
  if (parent >= start && parent < end) return text;
  let at = target ? blockEnd(lines, parent) : lines.length - (text.endsWith("\n") ? 1 : 0);
  const block = lines.splice(start, end - start);
  if (at >= end) at -= block.length;
  lines.splice(at, 0, ...shiftIndent(block, (target ? target.indent + 2 : 0) - item.indent));
  return lines.join("\n");
}

// 标签可能夹在标题中间。用解析器的规则识别各字段，改名时保留原始拼写。
export function renameItem(text, item, title) {
  const name = title.trim().replace(/\s+/g, " ");
  if (!name || name === item.title || parse("- [ ] " + name)[0].title !== name) return text;
  return replaceLine(text, item.line, item.nth, line => {
    const body = ITEM.exec(line)[3];
    const fields = body.split(/\s+/).filter(word =>
      [DUE, AGENT, DONE, ID, DEP, TAG].some(pattern => word.match(pattern)));
    const next = line.slice(0, line.length - body.length) + [name, ...fields].join(" ");
    return parse(next)[0]?.title === name ? next : line;
  });
}

// 若标题等非缩进行截断了子树，缩进解析与实际可搬移的文本块会不一致。
export function intactBranches(text) {
  const stack = [];
  let closed = Infinity;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const depth = /^\s*/.exec(line)[0].length;
    if (!ITEM.test(line)) {
      while (stack.length && stack.at(-1) >= depth) closed = Math.min(closed, stack.pop());
      continue;
    }
    if (depth > closed) return false;
    closed = Infinity;
    while (stack.length && stack.at(-1) >= depth) stack.pop();
    if (depth !== stack.length * 2 || line.slice(0, depth).includes("\t")) return false;
    stack.push(depth);
  }
  return true;
}
