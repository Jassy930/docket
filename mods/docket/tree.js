// 画布只保存视口和折叠状态。真实项目与 Agent 共用 Markdown，练习图只留在当前标签页。
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { agents, spaces } from "herdr";
import { localTag, tags } from "./i18n.js";
import { add, addChild, effectiveStates, intactBranches, keyOf, moveBranch, moveItem, parseFile, progressState, projectFile,
  renameItem, setAgent, slug, subProgress, toggle, treeContext, treeShape, unmetDeps, ymd } from "./todo.js";
import { OVERVIEW, isCoordinator, overviewSource, overviewItems, sameSource, sourceContext, sourceSelection } from "./map-source.js";
import { canDrop, initialFolds, mapShape, zoomAt } from "./mindmap.js";
import { arrange, canvas, fit } from "./map-canvas.js";
import { button, mapDetails } from "./map-details.js";

const practice = {
  zh: ["产品发布", ["用户体验", "梳理核心场景", "搭建交互原型", "收集试用反馈"], ["需求分析", "访谈种子用户", "分析使用数据"],
    ["工程开发", "搭建基础框架", "接入数据同步", "完成端到端测试"], ["内容准备", "编写上手指南", "录制演示视频", "更新常见问题"],
    ["发布上线", "灰度验证", "发布正式版本"], ["持续改进", "跟踪关键指标", "复盘与迭代"]],
  en: ["Product launch", ["UX design", "User journeys", "Prototype", "Collect feedback"], ["Discovery", "User interviews", "Usage analysis"],
    ["Engineering", "Scaffolding", "Data sync", "End-to-end tests"], ["Content", "Quick start", "Demo video", "FAQ"],
    ["Release", "Pilot", "Rollout"], ["Iteration", "Track metrics", "Retrospective"]],
};

const fileName = (ui, file) => file === OVERVIEW ? ui.mapOverview : !file ? ui.mapDemo : file === "_inbox.md" ? ui.noSpace : file.slice(0, -3);
const after = (items, i) => i < 0 ? items.length : i + 1 + subProgress(items, i).total;
const snapshot = (v, file) => file === OVERVIEW ? overviewSource(v.files, v.config.overviewFiles) : v.files.get(file) ?? "";
function mapItems(v, file, text) {
  if (!file) return parseFile("practice.md", text);
  const groups = v.config.overviewGroups;
  const fileItems = (f, source) => v.fileItems(f, source);
  if (file !== OVERVIEW) {
    const list = fileItems(file, text);
    if (!groups?.[file] && !list.some(isCoordinator)) return list;
    const items = overviewItems(new Map([[file, text]]), groups, { fileItems });
    if (items[0]?.owner) items[0].canvasRoot = true;
    return items;
  }
  const projects = spaces();
  const spaceName = f => {
    if (f === "_inbox.md") return v.ui.noSpace;
    const matches = projects.filter(sp => projectFile(sp.name) === f);
    return matches.length === 1 ? matches[0].name : fileName(v.ui, f);
  };
  return overviewItems(text, groups, { spaceName, fileItems });
}
const mapKey = it => it.file + "|" + keyOf(it);

export function openMap(v, file, section = null) {
  const [name, ...topics] = practice[v.lang];
  if (!file) v.practice ??= topics.map(([topic, ...kids], k) =>
    "- [ ] " + topic + "\n" + kids.map((kid, j) => (k < 3 && !j ? "  - [x] " : "  - [ ] ") + kid + "\n").join("")).join("");
  const text = file ? snapshot(v, file) : v.practice;
  const items = mapItems(v, file, text);
  const m = {
    file, title: file ? fileName(v.ui, file) : name, text, items, hideDone: v.hideDone,
    selected: -1, folded: initialFolds(items), w: v.treeMap?.w || 950, h: v.treeMap?.h || 600,
  };
  if (section) {
    m.selected = items.findIndex(it => it.virtual && it.id === section);
    m.inspect = m.selected >= 0;
    for (let i = m.selected - 1, level = items[m.selected]?.indent; i >= 0 && level > 0; i--)
      if (items[i].indent < level) { m.folded.delete(i); level = items[i].indent; }
  }
  arrange(m, m.selected);
  v.treeMap = m;
}

// 整个视图准备好后再换快照。中断时上一帧的回调仍绑定上一份原文。
function refresh(v, previous, text, selection) {
  const folded = new Set([...previous.folded].map(i => mapKey(previous.items[i])));
  const items = mapItems(v, previous.file, text);
  let selected = selection ? previous.file
    ? sourceSelection(items, selection.file, selection.text, selection.index) : selection.index : -1;
  if (selected >= 0 && isCoordinator(items[selected])) {
    const root = items.findIndex(it => it.virtual === "file" && it.owner === items[selected]);
    if (root >= 0) selected = root;
  }
  const old = previous.items[previous.selected];
  if (!selection && previous.inspect && !previous.draft && !previous.drag && old) {
    const matches = items.filter(x => x.file === old.file && (old.id ? x.id === old.id : x.line === old.line));
    if (matches.length === 1 && (old.id || previous.items.filter(x => x.file === old.file && x.line === old.line).length === 1))
      selected = items.indexOf(matches[0]);
  }
  const m = { ...previous, text, items, selected, camera: { ...previous.camera },
    folded: new Set(), drag: null, files: null, linking: null, question: null };
  if (!selection && selected >= 0) {
    m.notice = null;
    if (previous.question?.node === old && old.agent === items[selected].agent) {
      m.question = previous.question;
      m.question.node = items[selected];
    }
  }
  items.forEach((item, i) => { if (folded.has(mapKey(item))) m.folded.add(i); });
  // 拖到折叠分支上时自动展开落点。
  for (let i = selected - 1, level = m.items[selected]?.indent; i >= 0 && level > 0; i--) {
    if (m.items[i].indent < level) { m.folded.delete(i); level = m.items[i].indent; }
  }
  arrange(m, selected);
  v.treeMap = m;
  return m;
}

function cancel(v, m, cx) {
  m.draft = m.notice = null;
  v.treeInput.set_value("");
  if (v.tree) v.treeFocus.focus();
  cx.notify();
}

// 一次操作绑定开始时的文件快照。写入冲突后不能按旧序号重放到同名节点。
function commit(v, m, cx, source, next, index) {
  const before = source.text;
  if (next === before || m.missing || m !== v.treeMap) return;
  if (!intactBranches(next) || !intactBranches(before)) { m.notice = v.ui.mapBroken; cx.notify(); return; }
  const draft = m.draft, typed = v.treeInput.value();
  const saved = cx => {
    if (m !== v.treeMap) return;
    const text = m.file === OVERVIEW ? new Map(m.text).set(source.file, next) : next;
    const updated = refresh(v, m, text, { file: source.file, text: next, index });
    if (draft === updated.draft && typed === v.treeInput.value()) cancel(v, updated, cx);
    else { updated.notice = v.ui.mapBusy; cx.notify(); }
  };
  if (!m.file) { v.practice = next; saved(cx); return; }
  v.edit(cx, source.file, current => (current ?? "") === before ? next : current, saved, cx => {
    m.notice = v.ui.mapBusy;
    cx.notify();
  });
}

function startInput(v, m, cx, index, rename = false) {
  if (m.draft || m.missing || m !== v.treeMap) return;
  const virtual = m.items[index]?.virtual;
  if (virtual === "section" || rename && virtual) return;
  m.menu = false;
  m.notice = null;
  m.draft = { index, rename, text: m.text };
  const value = rename ? m.items[index].title : "";
  v.treeInput.set_value(value);
  if (rename) v.treeInput.set_selected_range({ start: 0, end: value.length });
  v.treeInput.focus();
  cx.notify();
}

export function addTreeTask(v, cx) {
  const m = v.treeMap, d = m?.draft;
  const title = v.treeInput.value().replace(/[\r\n]+/g, " ").trim();
  if (!d || !title) return;
  if (m.missing || d.text !== m.text) { m.notice = v.ui.mapBusy; cx.notify(); return; }
  const source = sourceContext(m, d.index), item = source.items[source.index];
  if (d.rename) {
    if (title === item.title) return cancel(v, m, cx);
    const next = renameItem(source.text, item, title);
    if (next === source.text) { m.notice = v.ui.mapInvalid; cx.notify(); return; }
    commit(v, m, cx, source, next, source.index);
  } else {
    const next = item ? addChild(source.text, item.line, item.nth, title, v.lang) : add(source.text, title, v.lang);
    commit(v, m, cx, source, next, after(source.items, source.index));
  }
}

function relocate(v, m, cx, from, to) {
  if (!canDrop(m.items, from, to)) return;
  const source = sourceContext(m, from), target = to < 0 ? -1 : sourceContext(m, to).index;
  const { items, text, index } = source;
  const next = moveBranch(text, items[index], items[target]);
  const at = after(items, target);
  commit(v, m, cx, source, next, at > index ? at - (after(items, index) - index) : at);
}

function inspectorActions(v, m) {
  return {
    select(cx, i) {
      if (m !== v.treeMap || !m.file || m.draft) return;
      m.selected = i;
      m.inspect = true;
      v.picking = m.linking = m.notice = null;
      for (let k = i - 1, level = m.items[i].indent; k >= 0 && level > 0; k--) {
        if (m.items[k].indent < level) { m.folded.delete(k); level = m.items[k].indent; }
      }
      arrange(m, i);
      v.detailScroll.scroll_to_item(0);
      cx.notify();
    },
    create(cx, i) {
      const node = m.items[i], source = sourceContext(m, i);
      if (source.items.some(it => it.id === node.ownerId)) { m.notice = v.ui.mapBusy; cx.notify(); return; }
      // space 名与分类名是显示文字，不能把其中的 agent: 或 id: 写成事项标记。
      let title = v.ui.mapOwnerTitle(node.title);
      if (parseFile(source.file, "- [ ] " + title)[0]?.title !== title)
        title = v.ui.mapOwnerTitle("[" + slug(node.title) + "]");
      const next = add(source.text, title + " id:" + node.ownerId, v.lang) + "  " + v.ui.mapOwnerTask + "\n";
      commit(v, m, cx, source, next, source.items.length);
    },
    link(cx, i, addr) {
      const source = sourceContext(m, i), item = source.items[source.index];
      m.linking = null;
      commit(v, m, cx, source, setAgent(source.text, item.line, item.nth, addr), source.index);
      cx.notify();
    },
  };
}

function header(v, m, t) {
  const u = v.ui;
  const fold = (cx, all) => {
    if (m.draft) return;
    m.folded = new Set();
    if (all) m.items.forEach((item, i) => { if (!item.canvasRoot && m.items[i + 1]?.indent > item.indent) m.folded.add(i); });
    m.selected = -1;
    m.camera = null;
    arrange(m);
    cx.notify();
  };
  return h_flex().h(58).flex_none().px(16).gap(8).items_center().border_b_1().border_color(t.border)
    .child(v.overview ? div().font_semibold().child(u.mapTitle) : v.viewTabs(t, true))
    .child(button(t, "projects", fileName(u, m.file) + "  ▾", cx => {
      if (!m.draft) { m.menu = !m.menu; cx.notify(); }
    }).max_w(200).overflow_hidden().tooltip(u.mapProject))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(m.file ? t.muted : t.working)
      .child(m.file ? u.treeCount(m.items.filter(i => !i.virtual).length, m.items.filter(i => !i.virtual && i.done).length) : u.mapTemporary))
    .child(v.hideDoneToggle(t))
    .when(m.w > 760, e => e.child(button(t, "collapse", u.mapFold, cx => fold(cx, true)))
      .child(button(t, "expand-level", u.mapExpandLevel, cx => {
        if (m.draft) return;
        const { children } = mapShape(m.items, m.hideDone);
        for (const n of m.layout.nodes) {
          if (!m.folded.delete(n.i)) continue;
          for (const i of children.get(n.i)) if (children.get(i).length) m.folded.add(i);
        }
        arrange(m);
        cx.notify();
      }))
      .child(button(t, "expand", u.mapExpand, cx => fold(cx, false))))
    .child(button(t, "new", "＋ " + u.treeAddTop, cx => startInput(v, m, cx, -1), true));
}

function picker(v, m, t) {
  const left = Math.min(v.lang === "zh" ? 180 : 232, Math.max(0, m.w - 238));
  const list = v_flex().id("map-picker").w(226)
    .max_h(Math.max(100, m.h - 16)).p(6).gap(2).bg(t.popover).border_1().border_color(t.border).rounded(8)
    .shadow_lg().overflow_y_scrollbar().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down_out((_e, cx) => { m.menu = false; cx.notify(); })
    .children([OVERVIEW, null, ...v.files.keys()].map((file, k) =>
      h_flex().id("map-file-" + k).h(31).px(10).items_center().flex_none().rounded(6).cursor_pointer()
        .when(file === m.file, el => el.bg(t.selected).text_color(t.accent))
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => {
          if (file !== m.file) openMap(v, file);
          m.menu = false;
          cx.notify();
        }).child(div().truncate().child(fileName(v.ui, file)))));
  // 滚动条自带外层容器，绝对定位必须放在它外面。
  return div().absolute().left(left).top(50).child(list);
}

function details(v, m, t) {
  const i = m.selected, item = m.items[i], u = v.ui;
  if (!item || m.drag?.point || m.notice) return div().flex_1().min_w(0).truncate()
    .text_color(m.notice ? t.working : t.muted)
    .child(m.notice || (m.drag?.point ? u.mapDrop : m.items.length ? u.treeHint : u.treeEmpty));
  if (item.virtual) return h_flex().flex_1().gap(8).items_center()
    .child(div().flex_1().truncate().child(item.group && item.group !== item.title ? item.title + " · " + item.group : item.title))
    .when(item.virtual === "file", el => el.child(button(t, "child", "＋ " + u.treeAddChild, cx => startInput(v, m, cx, i), true)));
  const source = sourceContext(m, i), local = source.index;
  const { previous, next, parent } = treeContext(source.items, local);
  // 排序和缩进只能用图上与原文件中相同的相邻兄弟。
  const shown = treeContext(m.items, i);
  const node = m.layout.nodes.find(n => n.i === i);
  const adjacent = (a, b) => a && b && !b.virtual && a.file === b.file && a.line === b.line && a.nth === b.nth &&
    m.layout.nodes.some(n => n.i === m.items.indexOf(b) && n.parent === node?.parent);
  const { done, total } = subProgress(m.items, i);
  const state = m.states[i];
  const flags = item.flags.filter(f => state !== "review" || f !== tags.acceptance);
  const labels = [...flags, ...item.tags].map(tag => localTag(tag, v.lang));
  const meta = [m.file === OVERVIEW ? item.group ?? u.noSpace : "", u.states[state], total ? done + "/" + total : "", item.agent, item.due, ...labels].filter(Boolean).join("  ·  ");
  const move = (direction, index) => cx => commit(v, m, cx, source, moveItem(source.text, item.line, item.nth, direction), index);
  return h_flex().id("map-actions").flex_1().min_w(0).gap(6).items_center().overflow_x_scroll()
    .child(v_flex().flex_1().min_w(100).gap(3)
      .child(div().truncate().font_semibold().child(item.title))
      .child(div().truncate().text_size(11.5).text_color(t.muted).child(meta))
      .tooltip([item.title, meta, item.status?.text || item.detail].filter(Boolean).join("\n")))
    .when(adjacent(previous, shown.previous), el => el.child(button(t, "up", "↑", move("up", source.items.indexOf(previous))).tooltip(u.treeMoveUp))
      .when(!isCoordinator(item), e => e.child(button(t, "in", "→", move("in", local)).tooltip(u.treeIndent))))
    .when(adjacent(next, shown.next), el => el.child(button(t, "down", "↓", move("down", local + 1 + subProgress(source.items, source.items.indexOf(next)).total)).tooltip(u.treeMoveDown)))
    .when(parent && (!m.hideDone || !parent.done), el => el.child(button(t, "out", "←", move("out", after(source.items, source.items.indexOf(parent)) - subProgress(source.items, local).total - 1)).tooltip(u.treeOutdent)))
    .child(button(t, "done", item.done ? u.mapReopen : "✓ " + u.states.done,
      cx => commit(v, m, cx, source, toggle(source.text, item.line, item.nth, ymd(new Date())), local)))
    .child(button(t, "rename", u.mapRename, cx => startInput(v, m, cx, i, true)))
    .child(button(t, "child", "＋ " + u.treeAddChild, cx => startInput(v, m, cx, i), true));
}

function footer(v, m, t) {
  const u = v.ui;
  const bar = h_flex().px(16).h(62).flex_none().gap(8).items_center().bg(t.surface).border_t_1().border_color(t.border);
  if (m.draft) {
    const d = m.draft;
    const label = d.rename ? u.mapRename : d.index < 0 ? m.file === OVERVIEW ? u.mapAddInbox : u.treeAddTop : u.treeChildOf(m.items[d.index]?.title || "");
    return bar.track_focus(v.treeFocus).on_key_down((e, cx) => {
      if (e.key === "escape") { cancel(v, m, cx); cx.stop_propagation(); }
    }).child(div().truncate().max_w(m.w * 0.34).text_color(m.notice ? t.working : t.foreground).child(m.notice || label))
      .child(Input.new(v.treeInput).h(32).flex_1().min_w(0).px(10).rounded(8).border_1()
        .border_color(t.accent).bg(t.background).text_color(t.foreground))
      .child(button(t, "cancel", u.mapCancel, cx => cancel(v, m, cx)))
      .child(button(t, "save", u.mapSave, cx => addTreeTask(v, cx), true));
  }
  const scale = factor => cx => { m.camera = zoomAt(m.camera, m.camera.z * factor); cx.notify(); };
  return bar.child(details(v, m, t))
    .when(m.selected < 0 || m.w > 850, e => e.child(button(t, "minus", "−", scale(0.84)))
      .child(button(t, "scale", (Math.round(m.camera.z * 100) || "<1") + "%", cx => {
        m.camera = zoomAt(m.camera, 1); cx.notify();
      })).child(button(t, "plus", "＋", scale(1.19)))
      .child(button(t, "fit", u.mapFit, cx => { fit(m, true); cx.notify(); })));
}

export function renderTree(v, t) {
  if (!v.treeMap) openMap(v, OVERVIEW);
  let m = v.treeMap;
  m.missing = m.file && m.file !== OVERVIEW && !v.files.has(m.file);
  if (m.missing) m.notice = v.ui.mapMissing;
  const text = m.file ? snapshot(v, m.file) : m.text;
  if (m.file && !sameSource(text, m.text)) {
    if (!m.missing && (m.draft || m.drag || m.selected >= 0)) m.notice = v.ui.mapBusy;
    m = refresh(v, m, text);
  }
  if (!m.missing && m.notice === v.ui.mapMissing) m.notice = null;
  if (m.hideDone !== v.hideDone) {
    m.hideDone = v.hideDone;
    m.drag = null;
    arrange(m);
  }
  if (m.hideDone && m.selected >= 0 && !m.draft) {
    const { roots, children } = treeShape(m.items, true);
    if (!roots.includes(m.selected) && ![...children.values()].some(kids => kids.includes(m.selected))) {
      m.selected = -1;
      m.inspect = false;
      m.question = m.linking = v.picking = null;
    }
  }
  if (m.files !== v.files) {
    const all = m.file && m.items.some(it => it.deps.length) ? v.items() : m.items;
    m.unmet = m.items.map(it => unmetDeps(all, it));
    m.files = v.files;
  }
  m.live = new Map(agents().map(a => [a.address, a]));
  m.states = effectiveStates(m.items, m.items.map((it, i) => progressState(it, m.live.get(it.agent)?.status, m.unmet[i])));
  const actions = inspectorActions(v, m);
  return v_flex().id("tree-view").relative().size_full().overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
    .child(header(v, m, t))
    .child(h_flex().w_full().flex_1().min_h(0)
      .child(canvas(v, m, t, {
        input: (cx, i, rename) => startInput(v, m, cx, i, rename),
        move: (cx, from, to) => relocate(v, m, cx, from, to),
        inspect: actions.select,
      }))
      .when(m.inspect && m.selected >= 0 && !m.draft && !m.missing, el => el.child(mapDetails(v, m, t, actions))))
    .child(footer(v, m, t))
    .when(m.menu, e => e.child(picker(v, m, t)));
}
