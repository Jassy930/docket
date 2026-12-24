// 项目进展视图（tab，props.view = "projects"）：顶部项目卡片 + 左边紧凑表（只负责选中）+ 右边检视台（详情、依赖、操作）。
// 函数都接收面板实例 v，复用它的 info / chips / checkbox / goButton / picker / noteField / age。
import { tags, kinds, roles, localTag, promptLine, threadEntry, threadHeading } from "./i18n.js";
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, spaces, agents, appHome, exec, notify, window as hostWindow } from "herdr";
import {
  slug, unmetDeps, subProgress, progressState, effectiveStates, depGraph, reach, keyOf, projectJump, attachmentDir, summary, timeline,
  acceptFiles,
} from "./todo.js";
import { projectOutline } from "./map-source.js";

// Segment colors follow the same order as the state icons.
export const STATES = {
  done: ["✓", "done"],
  review: ["◆", "accent"],
  blocked: ["●", "blocked"],
  active: ["◐", "working"],
  paused: ["◐", "muted"],
  waiting: ["⏸", "dim"],
  todo: ["○", "dim"],
};
const ORDER = ["done", "review", "blocked", "active", "paused", "waiting", "todo"];
const FLAG_COLOR = { [tags.approval]: "working", [tags.intervention]: "blocked", [tags.acceptance]: "done" };

const needsYou = (it, s) => s === "blocked" || s === "review" || it.flags.includes(tags.approval);
// 左表里顶层事项的顺序：需要你 → 推进中 → 停着 → 等待 → 未开始。
const sortRank = (it, s) => (needsYou(it, s) ? 0 : { active: 1, paused: 2, waiting: 3, todo: 4 }[s] ?? 5);

// 整个视图要用的数据，一次算好：own 是每条事项自己的状态（计数、操作用），shown 是显示状态（父事项聚合子事项）。
export function model(all) {
  const live = new Map(agents().map((a) => [a.address, a]));
  const own = all.map((it) => progressState(it, live.get(it.agent)?.status ?? null, unmetDeps(all, it)));
  return { all, live, own, shown: effectiveStates(all, own), graph: depGraph(all), spaces: spaces() };
}

export function stateIcon(t, state) {
  const [icon, color] = STATES[state];
  // 推进中用原生逐帧动画转起来（不走定时器，不耗电）。
  return div().w(16).flex_shrink_0().text_color(t[color])
    .when(state === "active", (el) => el.frames(["◐", "◓", "◑", "◒"], 250)).child(icon);
}

// 多段状态条：每种状态一段，宽度按数量占比。
export function segBar(t, counts, w) {
  const total = ORDER.reduce((n, s) => n + (counts[s] ?? 0), 0);
  return h_flex().w(w).h(6).rounded_full().overflow_hidden().bg(t.raised).flex_shrink_0()
    .children(ORDER.filter((s) => counts[s]).map((s) =>
      div().h_full().w(Math.max(2, Math.round((w * counts[s]) / total))).bg(t[STATES[s][1]])));
}

// 会话停止活动超过两小时后标黄。
function agentMini(v, t, addr, m) {
  if (!addr) return null;
  const ag = m.live.get(addr);
  const age = v.age(addr);
  const word = !ag ? v.ui.ended : ag.status === "working" ? v.ui.working : ag.status === "blocked" ? v.ui.blocked : v.ui.stopped;
  const stale = ag && ag.status !== "working" && ag.status !== "blocked" && age.min >= 120;
  const color = !ag ? t.dim : stale ? t.working : ag.status === "working" ? t.working : ag.status === "blocked" ? t.blocked : t.muted;
  return div().flex_shrink_0().text_size(11.5).text_color(color).child(`● ${addr} ${word}${age.text ? ` ${age.text}` : ""}`);
}

export function renderProjects(v, t, jumpKey = null) {
  const m = model(v.items());
  const groups = new Map();
  m.all.forEach((it, i) => groups.set(it.group, [...(groups.get(it.group) ?? []), i]));
  const rankOf = new Map(m.spaces.map((sp, i) => [slug(sp.name), sp.active ? -1 : i]));
  const rank = (k) => (k === null ? Infinity : rankOf.get(k) ?? 1e6);
  const jump = jumpKey && projectJump(m.all, jumpKey, v.projectPick);
  if (jump) {
    v.selected = jump.selected;
    v.projectPick = jump.projectPick;
    v.mapTarget = m.all[jump.index].file;
  }
  // 默认选中只做一次：第一条需要你处理的，没有就第一条推进中的。之后选中的事项不见了也不自动换，免得误操作。
  // 新开 tab 的第一次渲染往往在 事项读完之前，那时不做，等有数据了再做。
  if (v.selected === undefined && m.all.length) {
    let j = m.all.findIndex((it, i) => !it.done && needsYou(it, m.own[i]));
    if (j < 0) j = m.all.findIndex((_it, i) => m.own[i] === "active");
    v.selected = j >= 0 ? keyOf(m.all[j]) : null;
  }
  const sel = v.selected ? m.all.findIndex((it) => keyOf(it) === v.selected) : -1;
  const keys = [...groups.keys()].filter(k => groups.get(k).some(i => !m.all[i].done || i === sel))
    .sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)));
  const pick = keys.includes(v.projectPick) ? v.projectPick : undefined;
  // 默认检视项可能来自别的项目。脑图跟随筛选、手选事项或当前空间。
  let target = pick;
  if (target === undefined && !v.mapTarget && !v.treeMap) target = keys[0];
  const file = target === undefined ? v.mapTarget : m.all[groups.get(target)[0]].file;
  v.keepBulk(acceptFiles(m.all, pick));
  // 悬停：那一行的全部上游和下游，其余的淡化。
  const hov = v.hovered ? m.all.findIndex((it) => keyOf(it) === v.hovered) : -1;
  // 只有存在上下游时才高亮和淡化；没有依赖的事项悬停时什么都不变。
  const linked = hov < 0 ? [] : [...reach(m.graph.up, hov), ...reach(m.graph.down, hov)];
  const related = linked.length ? new Set([hov, ...linked]) : null;

  // ScrollHandle 按直接子元素定位，组标题、事项行和完成计数共用一个滚动容器。
  const list = [];
  for (const k of keys) {
    if (pick !== undefined && k !== pick) continue;
    const { header, rows, footer } = projectList(v, t, k, groups.get(k), m, sel);
    const file = m.all[groups.get(k)[0]].file;
    list.push(header);
    for (const item of projectOutline(file, v.files.get(file), v.config.overviewGroups, rows.map(i => m.all[i]))) {
      if (item.virtual) { list.push(v.mapSection(t, item)); continue; }
      const i = m.all.findIndex(it => it.file === item.file && it.line === item.line && it.nth === item.nth);
      if (jump?.index === i) {
        v.projectScroll.scroll_to_item(list.length);
        v.detailScroll.scroll_to_item(0);
      }
      list.push(row(v, t, i, m, sel, related, item.indent));
    }
    if (footer) list.push(footer);
  }
  return v_flex().id("projects").size_full().bg(t.background).text_color(t.foreground).text_size(13)
    .child(h_flex().px(16).pt(14).pb(12).gap(10).items_start().flex_wrap()
      .child(v.viewTabs(t, false, file))
      .children(keys.map((k) => card(v, t, k, groups.get(k), m, k === pick))))
    .child(h_flex().flex_1().min_h(0).border_t(1).border_color(t.border)
      .child(v_flex().id("pp-left").flex_1().min_w(0).h_full().overflow_y_scrollbar().track_scroll(v.projectScroll).px(10).pb(10).gap(1)
        // 鼠标离开整个左表就清掉悬停高亮（单行的“离开”事件在切 tab 时可能收不到，高亮会卡住）。
        .on_hover((hovered, cx) => { if (!hovered && v.hovered) { v.hovered = null; cx.notify(); } })
        .children(list))
      .child(v_flex().id("pp-right").track_scroll(v.detailScroll).w(560).flex_shrink_0().h_full().overflow_y_scrollbar()
        .border_l(1).border_color(t.border).bg(t.surface).p(16).gap(14)
        .children(inspector(v, t, sel, m))));
}

function counted(idx, m) {
  const counts = {};
  idx.forEach((i) => { counts[m.own[i]] = (counts[m.own[i]] ?? 0) + 1; });
  return counts;
}

const legendOf = (v, counts) => ORDER.filter((s) => s !== "done" && counts[s]).map((s) => `${counts[s]} ${v.ui.states[s]}`).join(" · ");

// 顶部项目卡片：名字、完成数、多段状态条、各状态数量。点一下只看这个项目，再点恢复全部。
function card(v, t, k, idx, m, on) {
  const counts = counted(idx, m);
  return v_flex().id(`card-${k ?? "-"}`).w(280).px(12).py(8).gap(6).rounded(8).border_1()
    .border_color(on ? t.accent : t.border).bg(on ? t.selected : t.surface).cursor_pointer()
    .hover((s) => s.bg(t.hover)).tooltip(on ? v.ui.allProjects : v.ui.onlyProject)
    .on_click((_e, cx) => { v.projectPick = on ? undefined : k; cx.notify(); })
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(k ?? v.ui.noSpace))
      .child(div().text_size(11.5).text_color(t.dim).child(v.ui.completed(counts.done ?? 0, idx.length))))
    .child(segBar(t, counts, 256))
    .child(div().text_size(11.5).text_color(t.muted).truncate().child(legendOf(v, counts) || v.ui.allDone));
}

// 左表里一个项目：项目名，顶层事项按“需要你 → 推进中 → 停着 → 等待 → 未开始”排，未完成的子事项跟在父事项下面。
function projectList(v, t, k, idx, m, sel) {
  const sp = k && m.spaces.find((sp) => slug(sp.name) === k);
  const tops = idx.filter((i) => m.all[i].indent === 0 && !m.all[i].done)
    .sort((a, b) => sortRank(m.all[a], m.shown[a]) - sortRank(m.all[b], m.shown[b]) || a - b);
  const doneTops = idx.filter((i) => m.all[i].indent === 0 && m.all[i].done).length;
  const rows = tops.flatMap((i) => {
    const kids = [];
    for (let c = i + 1; c < m.all.length && m.all[c].indent > m.all[i].indent; c++) if (!m.all[c].done) kids.push(c);
    return [i, ...kids];
  });
  // 已完成父项下仍在等验收的子项也列出来，左表能看到“全部通过”会勾的每一条。
  for (const i of idx) if (!m.all[i].done && m.all[i].flags.includes(tags.acceptance) && !rows.includes(i)) rows.push(i);
  if (idx.includes(sel) && !rows.includes(sel)) rows.push(sel);
  const review = idx.filter((i) => !m.all[i].done && m.all[i].flags.includes(tags.acceptance)).length;
  const header = h_flex().mt(12).px(8).pb(4).gap(8).items_center()
      .child(div().id(`pl-${k ?? "-"}`).font_semibold().text_color(sp?.active ? t.accent : t.foreground)
        .when(Boolean(sp), (el) => el.cursor_pointer().hover((s) => s.text_color(t.accent)).tooltip(v.ui.switchSpace)
          .on_click(() => run("space.select", { id: sp.id })))
        .child(k ?? v.ui.noSpace))
      .child(div().text_size(11.5).text_color(t.dim).child(legendOf(v, counted(idx, m))))
      .when(review > 0, (el) => el.child(div().flex_1()).child(v.acceptAllButton(t, m.all[idx[0]].file, k, review)));
  const footer = doneTops && div().px(8).pt(2).text_size(11.5).text_color(t.dim).child(v.ui.doneCount(doneTops));
  return { header, rows, footer };
}

// 紧凑行：状态、标题、状态标签、子事项色块、上游满足度 ⬅、下游被卡数 ➡、agent。点击选中，悬停高亮上下游。
function row(v, t, i, m, sel, related, indent = m.all[i].indent) {
  const it = m.all[i];
  const key = keyOf(it);
  const on = i === sel;
  const met = it.deps.length - unmetDeps(m.all, it).length;
  const downOpen = [...reach(m.graph.down, i)].filter((k) => !m.all[k].done).length;
  const kids = [];
  if (it.indent === 0) for (let c = i + 1; c < m.all.length && m.all[c].indent > it.indent; c++) kids.push(c);
  const sub = subProgress(m.all, i);
  return h_flex().id(`row-${i}`).h(30).pl(6 + indent * 9).pr(8).gap(8).items_center().rounded(6).cursor_pointer()
    .border_l_2().border_color(on || related?.has(i) ? t.accent : on ? t.selected : t.background)
    .bg(on ? t.selected : t.background).hover((s) => s.bg(on ? t.selected : t.hover))
    .when(Boolean(related) && !related.has(i), (el) => el.opacity(0.35))
    .on_click((_e, cx) => { v.selected = key; v.mapTarget = it.file; cx.notify(); })
    .on_hover((hovered, cx) => {
      const next = hovered ? key : v.hovered === key ? null : v.hovered;
      if (next !== v.hovered) { v.hovered = next; cx.notify(); }
    })
    .child(stateIcon(t, m.shown[i]))
    .child(div().flex_1().min_w(0).truncate().text_color(it.indent ? t.muted : t.foreground).child(it.title))
    .when(it.attachments.length > 0, el => el.child(v.attachmentBadge(t, it, i)))
    .children(it.flags.map((f) => div().flex_shrink_0().text_size(11).text_color(t[FLAG_COLOR[f]]).child(`#${localTag(f, v.lang)}`)))
    .when(kids.length > 0, (el) => el
      .child(h_flex().gap(2).flex_shrink_0().children(kids.map((c) =>
        div().w(7).h(10).rounded(2).bg(t[STATES[m.own[c]][1]]))))
      .child(div().flex_shrink_0().text_size(11).text_color(t.dim).child(`${sub.done}/${sub.total}`)))
    .when(it.deps.length > 0, (el) => el.child(div().flex_shrink_0().text_size(11.5)
      .text_color(met === it.deps.length ? t.done : t.dim).child(`⬅ ${met}/${it.deps.length}`)))
    .when(downOpen > 0, (el) => el.child(div().flex_shrink_0().text_size(11.5).text_color(t.working).child(`➡ ${downOpen}`)))
    .when(it.comments.some((c) => !c.done), (el) => el.child(div().flex_shrink_0().text_size(11.5).text_color(t.working)
      .child(`💬${it.comments.filter((c) => !c.done).length}`)))
    .when(Boolean(it.agent), (el) => el.child(agentMini(v, t, it.agent, m)));
}

// 检视台里可点击的一行：点了就选中它。
function link(v, t, k, m, prefix, indent = 0) {
  const it = m.all[k];
  return h_flex().id(`${prefix}-${k}`).pl(indent * 16).py(3).gap(6).items_center().rounded(4).cursor_pointer()
    .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { v.selected = keyOf(it); v.mapTarget = it.file; cx.notify(); })
    .child(stateIcon(t, m.shown[k]))
    .child(div().flex_1().min_w(0).truncate().text_color(it.done ? t.dim : t.foreground).when(it.done, (el) => el.line_through()).child(it.title))
    .when(Boolean(it.agent), (el) => el.child(agentMini(v, t, it.agent, m)));
}

// prompt 里去掉对话行（评论、回复、决定、验收意见），剩下的才是给 agent 的指令。
const instructions = (it) => it.prompt.split("\n").filter((l) => !threadEntry(l)).join("\n");

function section(t, title, body) {
  return v_flex().gap(6).child(div().text_size(11.5).font_semibold().text_color(t.dim).child(title)).children(body);
}

function attachmentRow(v, t, a, id) {
  const asset = attachmentDir + "/" + a.path;
  return h_flex().id(id).gap(10).p(4).rounded(6).items_center().cursor_pointer()
    .hover(s => s.bg(t.hover)).tooltip(v.ui.openImage)
    .on_click((_e, cx) => cx.spawn(async () => {
      const platform = hostWindow()?.platform;
      const path = appHome() + "/" + asset;
      try {
        const r = platform === "windows" ? await exec("rundll32.exe", ["url.dll,FileProtocolHandler", path]) :
          await exec(platform === "macos" ? "open" : "xdg-open", [path]);
        if (r.code !== 0) throw Error(r.stderr.trim() || r.stdout.trim() || path);
      } catch (err) {
        notify({ title: v.ui.openImage, body: String(err), level: "error" });
      }
    }))
    .child(image(asset).w(144).h(90).flex_shrink_0())
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(div().text_color(t.foreground).child(a.caption))
      .child(div().text_size(11.5).text_color(t.dim).child(a.date + " · " + a.source)));
}

function threadRow(v, t, x, id) {
  const heading = threadHeading(x, v.lang);
  const user = x.kind === kinds.comment;
  const pending = user && x.meta.includes(roles.pending);
  return v_flex().id(id).gap(2).pl(8).border_l_2().border_color(user ? t.accent : t.border)
    .child(h_flex().gap(6).items_center()
      .child(div().text_size(11.5).font_semibold().text_color(user ? t.accent : t.muted).child(heading.kind))
      .child(div().text_size(11.5).text_color(pending ? t.working : t.dim).child(heading.meta)))
    .child(div().text_color(t.foreground).child(x.text));
}

// 操作排：状态行下面、现状块上面。需要用户处理的主操作在前（强调色填充，打回用警示色描边），
// 派发、评论、待处理评论、附图等次操作用普通样式在后。待处理评论和附图点开详细过程。
function actionBar(v, t, it, i, f, unmet) {
  const pending = it.comments.filter((c) => !c.done).length;
  const process = (_e, cx) => { if (!v.processOpen.delete(keyOf(it))) v.processOpen.add(keyOf(it)); cx.notify(); };
  const acts = [
    ...v.actions(t, it),
    f.canDispatch && unmet.length === 0 && { id: "go", label: f.busy ? "…" : `▶ ${v.ui.dispatch}`, tip: f.picking ? v.ui.collapse : v.ui.dispatch,
      active: f.picking, run: f.busy ? null : (_e, cx) => v.togglePicker(cx, f) },
    { id: "cm", label: v.ui.commentButton, tip: v.ui.commentTip, active: v.isCommenting(it), run: (_e, cx) => v.toggleComment(cx, it) },
    pending > 0 && { id: "cp", label: v.ui.pendingCount(pending), tip: v.ui.commentPendingTip, color: t.working, run: process },
    it.attachments.length > 0 && { id: "att", label: `📎 ${it.attachments.length}`, tip: v.ui.attachments, run: process },
  ].filter(Boolean);
  return h_flex().gap(8).flex_wrap().children(acts.map((a) => div().id(`act-${a.id}-${i}`).px(12).py(4).rounded(6).text_size(13)
    .when(Boolean(a.run), (el) => el.cursor_pointer().on_click(a.run))
    .when(Boolean(a.primary), (el) => el.font_semibold().bg(t.accent).text_color(t.background).hover((s) => s.opacity(0.85)))
    .when(!a.primary && a.id === "rej", (el) => el.font_semibold().border_1().border_color(a.color).text_color(a.color).hover((s) => s.bg(t.hover)))
    .when(!a.primary && a.id !== "rej", (el) => el.border_1().border_color(t.border).text_color(a.active ? t.accent : a.color ?? t.foreground).hover((s) => s.bg(t.hover)))
    .tooltip(a.tip).child(a.label)));
}

// 现状块：日期、现状文字和标签（#标签、agent、项目名）。
export function statusBlock(v, t, it, chips) {
  const sum = summary(it);
  return v_flex().gap(6).p(10).rounded(8).border_1().border_color(t.border).bg(t.background)
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(11.5).font_semibold().text_color(t.dim).child(v.ui.status))
      .when(Boolean(sum.date), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(sum.date))))
    .child(div().text_color(sum.text ? t.foreground : t.dim).child(sum.text || v.ui.noStatus))
    .when(Boolean(chips), (el) => el.child(chips));
}

// 详细过程：默认折叠。展开后按时间倒序列出汇报、决定、评论、回复、验收意见和附图，再是其余详情，prompt 放最后。
export function processBlock(v, t, it, i) {
  const key = keyOf(it);
  const rows = timeline(it, v.today);
  const rest = summary(it).rest;
  const prompt = instructions(it);
  if (!rows.length && !rest && !prompt) return [];
  const open = v.processOpen.has(key);
  const toggle = div().id(`proc-${i}`).cursor_pointer().text_size(11.5).font_semibold().text_color(t.dim)
    .hover((s) => s.text_color(t.accent)).tooltip(open ? v.ui.collapse : v.ui.expand)
    .on_click((_e, cx) => { if (!v.processOpen.delete(key)) v.processOpen.add(key); cx.notify(); })
    .child(`${open ? "▾" : "▸"} ${v.ui.process}`);
  if (!open) return [toggle];
  return [toggle, v_flex().gap(10).children([
    ...rows.map((r, k) => r.attachment ? attachmentRow(v, t, r.attachment, `attachment-${i}-${k}`) : threadRow(v, t, r.entry, `th-${i}-${k}`)),
    rest && section(t, v.ui.details, [div().text_color(t.foreground).child(rest)]),
    prompt && section(t, v.ui.instructions, [div().pl(8).border_l_2().border_color(t.border).text_color(t.muted).child(prompt)]),
  ].filter(Boolean))];
}

// 右边检视台：选中事项的全部信息和操作。
function inspector(v, t, i, m) {
  if (i < 0) return [div().text_color(t.dim).child(v.selected
    ? v.ui.selectionLost
    : v.ui.chooseTask)];
  const it = m.all[i];
  const ctx = { spaces: m.spaces, agents: m.live };
  const f = v.info(t, it, ctx);
  const unmet = unmetDeps(m.all, it);
  const chips = v.chips(t, it, i, ctx, f, Boolean(it.group), false, false);
  const kids = [];
  for (let c = i + 1; c < m.all.length && m.all[c].indent > it.indent; c++) kids.push(c);
  const down = m.graph.down[i];
  const s = m.shown[i];
  return [
    h_flex().gap(10).items_start()
      .child(v.checkbox(t, it, i, f))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(11.5).text_color(t.dim).child([it.group ?? v.ui.noSpace, it.parent].filter(Boolean).join(" / ")))
        .child(div().text_size(15).font_semibold().when(it.done, (el) => el.line_through()).child(it.title))),
    h_flex().gap(6).items_center()
      .child(stateIcon(t, s))
      .child(div().text_color(t.muted).child(`${v.ui.states[s]}${s !== m.own[i] ? v.ui.childState : ""}`))
      .when(Boolean(f.due), (el) => el.child(div().text_size(12).text_color(f.dueColor).child(f.due.text))),
    actionBar(v, t, it, i, f, unmet),
    f.picking && v.picker(t, it, i, ctx),
    v.isRejecting(it) && v.noteField(t),
    v.isCommenting(it) && v.commentField(t),
    v.sessionCard(t, it, f),
    statusBlock(v, t, it, chips),
    ...processBlock(v, t, it, i),
    it.deps.length > 0 && section(t, v.ui.prerequisites(it.deps.length - unmet.length, it.deps.length), it.deps.map((id) => {
      const k = m.all.findIndex((x) => x.id === id);
      return k >= 0 ? link(v, t, k, m, "up") : div().text_color(t.blocked).child(v.ui.missingId(id));
    })),
    down.length > 0 && section(t, v.ui.dependents(down.length), down.flatMap((d) => [
      link(v, t, d, m, "dn"),
      ...m.graph.down[d].filter((x) => x !== i).map((x) => link(v, t, x, m, `dn2-${d}`, 1)),
    ])),
    kids.length > 0 && section(t, v.ui.subtasks(kids.filter((c) => m.all[c].done).length, kids.length),
      kids.map((c) => link(v, t, c, m, "kid", (m.all[c].indent - it.indent - 2) / 2))),
  ].filter(Boolean);
}

// 给 checking() 用：`herdr-app check` 不带 view 加载，项目进展视图不会被渲染。
// 用这份覆盖真实结构的样例（父子、子事项带 id、顶层依赖子事项、多重依赖、三种状态标签、agent、找不到的 id）在 check 时构建一遍。
export const SAMPLE = (lang) => ({
  "demo-library.md": [
    "- [ ] Prepare sample album #album",
    "  " + promptLine(lang, "status", "2030-04-04", "Index is in review; proofreading waits for your confirmation.", "leader"),
    "  First edition.",
    "  > Sort the images by chapter.",
    "  > " + promptLine(lang, "report", "2030-04-04", "Images collected, index sent for review.", "leader"),
    "  - [x] Collect images id:library-collect done:2030-04-02 agent:demo-a",
    `  - [ ] Build index id:library-index agent:demo-b #${localTag(tags.acceptance, lang)}`,
    "    > " + promptLine(lang, "comment", "2030-04-03", "Order by chapter", "resolved"),
    "    > " + promptLine(lang, "reply", "2030-04-03", "Index updated", "leader"),
    "    > " + promptLine(lang, "comment", "2030-04-04", "Add page numbers", "pending"),
    `  - [ ] Proofread id:library-proof dep:library-collect,library-index #${localTag(tags.approval, lang)}`,
    "  - [ ] Export dep:library-proof",
  ].join("\n"),
  "demo-cover.md": [
    `- [ ] Choose cover dep:library-collect #${localTag(tags.intervention, lang)} @2030-04-10`,
    "- [ ] Await appendix dep:library-appendix",
    "- [x] Create draft done:2030-04-01",
  ].join("\n"),
  "_inbox.md": "- [ ] File notes",
});
