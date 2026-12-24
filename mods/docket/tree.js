// 画布只保存视口和折叠状态。真实项目与 Agent 共用 Markdown，练习图只留在当前标签页。
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { spaces, focused, agents } from "herdr";
import { add, addChild, effectiveStates, intactBranches, keyOf, moveBranch, moveItem, parseFile, progressState, projectFile,
  renameItem, subProgress, toggle, treeContext, unmetDeps, ymd } from "./todo.js";
import { initialFolds, zoomAt } from "./mindmap.js";
import { arrange, canvas, fit } from "./map-canvas.js";

const practice = {
  zh: ["产品发布", ["用户体验", "梳理核心场景", "搭建交互原型", "收集试用反馈"], ["需求分析", "访谈种子用户", "分析使用数据"],
    ["工程开发", "搭建基础框架", "接入数据同步", "完成端到端测试"], ["内容准备", "编写上手指南", "录制演示视频", "更新常见问题"],
    ["发布上线", "灰度验证", "发布正式版本"], ["持续改进", "跟踪关键指标", "复盘与迭代"]],
  en: ["Product launch", ["UX design", "User journeys", "Prototype", "Collect feedback"], ["Discovery", "User interviews", "Usage analysis"],
    ["Engineering", "Scaffolding", "Data sync", "End-to-end tests"], ["Content", "Quick start", "Demo video", "FAQ"],
    ["Release", "Pilot", "Rollout"], ["Iteration", "Track metrics", "Retrospective"]],
};

const fileName = (ui, file) => !file ? ui.mapDemo : file === "_inbox.md" ? ui.noSpace : file.slice(0, -3);
const after = (items, i) => i < 0 ? items.length : i + 1 + subProgress(items, i).total;

export function openMap(v, file) {
  const [name, ...topics] = practice[v.lang];
  if (!file) v.practice ??= topics.map(([topic, ...kids], k) =>
    "- [ ] " + topic + "\n" + kids.map((kid, j) => (k < 3 && !j ? "  - [x] " : "  - [ ] ") + kid + "\n").join("")).join("");
  const text = file ? v.files.get(file) : v.practice;
  const items = file ? v.fileItems(file) : parseFile("practice.md", text);
  const m = {
    file, title: file ? fileName(v.ui, file) : name, text, items,
    selected: -1, folded: initialFolds(items), w: v.treeMap?.w || 950, h: v.treeMap?.h || 600,
  };
  arrange(m);
  v.treeMap = m;
}

// 整个视图准备好后再换快照。中断时上一帧的回调仍绑定上一份原文。
function refresh(v, previous, text, selected = -1) {
  const folded = new Set([...previous.folded].map(i => keyOf(previous.items[i])));
  const items = previous.file ? v.fileItems(previous.file, text) : parseFile("practice.md", text);
  const m = { ...previous, text, items, selected, camera: { ...previous.camera },
    folded: new Set(), drag: null, files: null };
  items.forEach((item, i) => { if (folded.has(keyOf(item))) m.folded.add(i); });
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
function commit(v, m, cx, next, index) {
  const before = m.text;
  if (next === before || m.missing || m !== v.treeMap) return;
  if (!intactBranches(next) || !intactBranches(before)) { m.notice = v.ui.mapBroken; cx.notify(); return; }
  const draft = m.draft, typed = v.treeInput.value();
  const saved = cx => {
    if (m !== v.treeMap) return;
    const updated = refresh(v, m, next, index);
    if (draft === updated.draft && typed === v.treeInput.value()) cancel(v, updated, cx);
    else { updated.notice = v.ui.mapBusy; cx.notify(); }
  };
  if (!m.file) { v.practice = next; saved(cx); return; }
  v.edit(cx, m.file, current => current === before ? next : current, saved, cx => {
    m.notice = v.ui.mapBusy;
    cx.notify();
  });
}

function startInput(v, m, cx, index, rename = false) {
  if (m.draft || m.missing || m !== v.treeMap) return;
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
  const item = m.items[d.index];
  if (d.rename) {
    if (title === item.title) return cancel(v, m, cx);
    const next = renameItem(m.text, item, title);
    if (next === m.text) { m.notice = v.ui.mapInvalid; cx.notify(); return; }
    commit(v, m, cx, next, d.index);
  } else {
    const next = item ? addChild(m.text, item.line, item.nth, title, v.lang) : add(m.text, title, v.lang);
    commit(v, m, cx, next, after(m.items, d.index));
  }
}

function relocate(v, m, cx, from, to) {
  const { items, text } = m;
  const next = moveBranch(text, items[from], items[to]);
  const at = after(items, to);
  commit(v, m, cx, next, at > from ? at - (after(items, from) - from) : at);
}

function button(id, label, click, primary = false) {
  return h_flex().id("map-" + id).flex_none().px(10).h(30).items_center().justify_center().rounded(7)
    .cursor_pointer().text_size(12).text_color(primary ? "#101e37" : "#c2cee3")
    .bg(primary ? "#94baff" : "#1b273c").hover(s => s.bg(primary ? "#bad5ff" : "#2b3d58"))
    .on_click((_e, cx) => click(cx)).child(label);
}

function header(v, m, t) {
  const u = v.ui;
  const fold = (cx, all) => {
    if (m.draft) return;
    m.folded = new Set();
    if (all) m.items.forEach((item, i) => { if (m.items[i + 1]?.indent > item.indent) m.folded.add(i); });
    m.selected = -1;
    m.camera = null;
    arrange(m);
    cx.notify();
  };
  return h_flex().h(58).flex_none().px(16).gap(8).items_center().border_b_1().border_color("#26324a")
    .child(v.viewTabs(t, true))
    .child(button("projects", fileName(u, m.file) + "  ▾", cx => {
      if (!m.draft) { m.menu = !m.menu; cx.notify(); }
    }).max_w(200).overflow_hidden().tooltip(u.mapProject))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(m.file ? "#96a8c5" : "#e9be81")
      .child(m.file ? u.treeCount(m.items.length, m.items.filter(i => i.done).length) : u.mapTemporary))
    .when(m.w > 760, e => e.child(button("collapse", u.mapFold, cx => fold(cx, true)))
      .child(button("expand", u.mapExpand, cx => fold(cx, false))))
    .child(button("new", "＋ " + u.treeAddTop, cx => startInput(v, m, cx, -1), true));
}

function picker(v, m) {
  const left = Math.min(v.lang === "zh" ? 180 : 232, Math.max(0, m.w - 238));
  const list = v_flex().id("map-picker").w(226)
    .max_h(Math.max(100, m.h - 16)).p(6).gap(2).bg("#1a263b").border_1().border_color("#354660").rounded(10)
    .shadow_lg().overflow_y_scrollbar().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down_out((_e, cx) => { m.menu = false; cx.notify(); })
    .children([null, ...v.files.keys()].map((file, k) =>
      h_flex().id("map-file-" + k).h(31).px(10).items_center().flex_none().rounded(6).cursor_pointer()
        .when(file === m.file, el => el.bg("#30456b").text_color("#accdff"))
        .hover(s => s.bg("#334662")).on_click((_e, cx) => {
          if (file !== m.file) openMap(v, file);
          m.menu = false;
          cx.notify();
        }).child(div().truncate().child(fileName(v.ui, file)))));
  // 滚动条自带外层容器，绝对定位必须放在它外面。
  return div().absolute().left(left).top(50).child(list);
}

function details(v, m) {
  const i = m.selected, item = m.items[i], u = v.ui;
  if (!item || m.drag?.point || m.notice) return div().flex_1().min_w(0).truncate()
    .text_color(m.notice ? "#ffc477" : "#9aaecb")
    .child(m.notice || (m.drag?.point ? u.mapDrop : m.items.length ? u.treeHint : u.treeEmpty));
  const { previous, next, parent } = treeContext(m.items, i);
  const { done, total } = subProgress(m.items, i);
  const meta = [u.states[m.states[i]], total ? done + "/" + total : "", item.agent, item.due,
    ...item.flags, ...item.tags].filter(Boolean).join("  ·  ");
  const move = (direction, index) => cx => commit(v, m, cx, moveItem(m.text, item.line, item.nth, direction), index);
  return h_flex().id("map-actions").flex_1().min_w(0).gap(6).items_center().overflow_x_scroll()
    .child(v_flex().flex_1().min_w(100).gap(3)
      .child(div().truncate().font_semibold().child(item.title))
      .child(div().truncate().text_size(11).text_color("#97afcf").child(meta))
      .tooltip([item.title, meta, item.status?.text || item.detail].filter(Boolean).join("\n")))
    .when(previous, el => el.child(button("up", "↑", move("up", m.items.indexOf(previous))).tooltip(u.treeMoveUp))
      .child(button("in", "→", move("in", i)).tooltip(u.treeIndent)))
    .when(next, el => el.child(button("down", "↓", move("down", i + 1 + subProgress(m.items, m.items.indexOf(next)).total)).tooltip(u.treeMoveDown)))
    .when(parent, el => el.child(button("out", "←", move("out", after(m.items, m.items.indexOf(parent)) - total - 1)).tooltip(u.treeOutdent)))
    .child(button("done", item.done ? u.mapReopen : "✓ " + u.states.done,
      cx => commit(v, m, cx, toggle(m.text, item.line, item.nth, ymd(new Date())), i)))
    .child(button("rename", u.mapRename, cx => startInput(v, m, cx, i, true)))
    .child(button("child", "＋ " + u.treeAddChild, cx => startInput(v, m, cx, i), true));
}

function footer(v, m) {
  const u = v.ui;
  const bar = h_flex().px(16).h(62).flex_none().gap(8).items_center().border_t_1().border_color("#26324a");
  if (m.draft) {
    const d = m.draft;
    const label = d.rename ? u.mapRename : d.index < 0 ? u.treeAddTop : u.treeChildOf(m.items[d.index]?.title || "");
    return bar.track_focus(v.treeFocus).on_key_down((e, cx) => {
      if (e.key === "escape") { cancel(v, m, cx); cx.stop_propagation(); }
    }).child(div().truncate().max_w(m.w * 0.34).text_color(m.notice ? "#ffc477" : "#b5ceff").child(m.notice || label))
      .child(Input.new(v.treeInput).h(34).flex_1().min_w(0).px(10).rounded(7).border_1()
        .border_color("#739fe5").bg("#0e1524").text_color("#ecf4ff"))
      .child(button("cancel", u.mapCancel, cx => cancel(v, m, cx)))
      .child(button("save", u.mapSave, cx => addTreeTask(v, cx), true));
  }
  const scale = factor => cx => { m.camera = zoomAt(m.camera, m.camera.z * factor); cx.notify(); };
  return bar.child(details(v, m))
    .when(m.selected < 0 || m.w > 850, e => e.child(button("minus", "−", scale(0.84)))
      .child(button("scale", Math.round(m.camera.z * 100) + "%", cx => {
        m.camera = zoomAt(m.camera, 1); cx.notify();
      })).child(button("plus", "＋", scale(1.19)))
      .child(button("fit", u.mapFit, cx => { fit(m, true); cx.notify(); })));
}

export function renderTree(v, t) {
  if (!v.treeMap) {
    const space = spaces().find(s => s.id === focused()?.space);
    const file = projectFile(space?.name);
    openMap(v, v.fileItems(file).length ? file : null);
  }
  let m = v.treeMap;
  m.missing = m.file && !v.files.has(m.file);
  if (m.missing) m.notice = v.ui.mapMissing;
  if (m.file && (v.files.get(m.file) ?? "") !== m.text) {
    if (!m.missing && (m.draft || m.drag || m.selected >= 0)) m.notice = v.ui.mapBusy;
    m = refresh(v, m, v.files.get(m.file) ?? "");
  }
  if (!m.missing && m.notice === v.ui.mapMissing) m.notice = null;
  if (m.files !== v.files) {
    const all = m.file && m.items.some(it => it.deps.length) ? v.items() : m.items;
    m.unmet = m.items.map(it => unmetDeps(all, it));
    m.files = v.files;
  }
  const live = new Map(agents().map(a => [a.address, a.status]));
  m.states = effectiveStates(m.items, m.items.map((it, i) => progressState(it, live.get(it.agent), m.unmet[i])));
  return v_flex().id("tree-view").relative().size_full().overflow_hidden().bg("#121c2e").text_color("#e1eafa").text_size(13)
    .child(header(v, m, t))
    .child(canvas(v, m, {
      input: (cx, i, rename) => startInput(v, m, cx, i, rename),
      move: (cx, from, to) => relocate(v, m, cx, from, to),
    }))
    .child(footer(v, m))
    .when(m.menu, e => e.child(picker(v, m)));
}
