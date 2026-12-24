// 事项树实验页直接读写项目事项文件，让人和 Agent 共用同一份 Markdown。
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { spaces, focused } from "herdr";
import { stateIcon } from "./projects.js";
import { add, addChild, effectiveStates, keyOf, moveItem, parseFile, progressState, projectFile, subProgress, toggle, treeContext, treeShape, unmetDeps, ymd } from "./todo.js";

function button(v, t, id, label, onClick) {
  return div().id(id).px(8).py(4).rounded(5).border_1().border_color(t.border).bg(t.surface)
    .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(onClick).child(label);
}

function chooseFile(v, files) {
  const active = spaces().find((space) => space.id === focused()?.space);
  const preferred = projectFile(active?.name ?? "");
  v.treeFile = files.includes(v.treeFile) ? v.treeFile : files.includes(preferred) ? preferred :
    files.find((file) => file !== "_inbox.md" && parseFile(file, v.files.get(file)).some((item) => !item.done)) ?? files[0];
}

export function addTreeTask(v, cx) {
  const title = v.treeInput.value().trim();
  if (!title) return;
  const file = v.treeFile;
  const parent = v.items().find((item) => item.file === file && keyOf(item) === v.treeParent);
  if (v.treeParent && !parent) return;
  const parsedTitle = parseFile(file, add("", title, v.lang))[0]?.title;
  let addedKey;
  v.edit(cx, file, (text) => {
    const next = parent ? addChild(text, parent.line, parent.nth, title, v.lang) : add(text, title, v.lang);
    const items = parseFile(file, next);
    const added = [...items].reverse().find((item) => item.title === parsedTitle && item.parent === (parent?.title ?? null));
    addedKey = added && keyOf(added);
    return next;
  }, () => {
    if (addedKey) v.treeSelected = addedKey;
    v.treeParent = null;
    v.treeInput.set_value("");
  });
}

function editTree(v, cx, item, direction, newParent) {
  let selected;
  v.edit(cx, item.file, (text) => {
    const next = moveItem(text, item.line, item.nth, direction);
    if (next !== text) {
      const suffix = item.line.trimStart();
      const moved = parseFile(item.file, next).find((candidate) => candidate.line.trimStart() === suffix && candidate.parent === newParent);
      selected = moved && keyOf(moved);
    }
    return next;
  }, () => { if (selected) v.treeSelected = selected; });
}

function nodeCard(v, t, item, items, index, states, selected, childCount) {
  const ctx = treeContext(items, index);
  const key = keyOf(item);
  const progress = subProgress(items, index);
  const actions = [];
  if (ctx.previous) {
    actions.push(button(v, t, `tree-up-${index}`, v.ui.treeMoveUp, (_e, cx) => editTree(v, cx, item, "up", item.parent)));
    actions.push(button(v, t, `tree-in-${index}`, v.ui.treeIndent, (_e, cx) => editTree(v, cx, item, "in", ctx.previous.title)));
  }
  if (ctx.next) actions.push(button(v, t, `tree-down-${index}`, v.ui.treeMoveDown,
    (_e, cx) => editTree(v, cx, item, "down", item.parent)));
  if (ctx.parent) actions.push(button(v, t, `tree-out-${index}`, v.ui.treeOutdent,
    (_e, cx) => editTree(v, cx, item, "out", ctx.parent.parent)));
  actions.push(button(v, t, `tree-child-${index}`, v.ui.treeAddChild, (_e, cx) => {
    v.treeSelected = key;
    v.treeParent = key;
    v.treeInput.focus();
    cx.notify();
  }));
  return v_flex().id(`tree-item-${index}`).w(300).min_w(300).p(10).gap(6).rounded(10)
    .border_1().border_color(selected ? t.accent : t.border).bg(selected ? t.selected : t.surface)
    .cursor_pointer().on_click((_e, cx) => { v.treeSelected = key; v.treeParent = null; cx.notify(); })
    .child(h_flex().gap(8).items_start()
      .child(div().mt(2).w(14).h(14).flex_shrink_0().rounded_full().border_1().cursor_pointer()
        .border_color(item.done ? t.accent : t.input).bg(item.done ? t.accent : t.chrome)
        .on_click((_e, cx) => v.edit(cx, item.file, (text) => toggle(text, item.line, item.nth, ymd(new Date())))))
      .child(div().flex_1().min_w(0).text_color(item.done ? t.dim : t.foreground)
        .when(item.done, (el) => el.line_through()).child(item.title))
      .when(progress.total > 0, (el) => el.child(div().flex_shrink_0().text_size(11).text_color(t.dim)
        .child(`${progress.done}/${progress.total}`)))
      .when(childCount > 0, (el) => el.child(div().flex_shrink_0().text_size(11).text_color(t.accent)
        .child(`↘ ${childCount}`)))
      .child(stateIcon(t, states)))
    .when(Boolean(item.agent || item.flags.length || item.tags.length || item.due), (el) => el
      .child(h_flex().pl(42).gap(6).flex_wrap().text_size(11).text_color(t.dim)
        .when(Boolean(item.agent), (meta) => meta.child(`agent:${item.agent}`))
        .children([...item.flags, ...item.tags].map((tag) => div().text_color(item.flags.includes(tag) ? t.working : t.dim).child(`#${tag}`)))
        .when(Boolean(item.due), (meta) => meta.child(`@${item.due}`))))
    .when(selected, (el) => el.child(h_flex().pl(42).gap(5).flex_wrap().children(actions)));
}

function node(v, t, item, index, items, states, selected, children, shown) {
  const kids = children.get(index) ?? [];
  const branch = v_flex().gap(10).pl(12).border_l_1().border_color(t.border)
    .children(kids.map((child) => h_flex().gap(8).items_center()
      .child(div().w(24).h(1).bg(t.border))
      .child(node(v, t, items[child], child, items, shown[child], keyOf(items[child]) === v.treeSelected, children, shown))));
  return h_flex().id(`tree-node-${index}`).gap(14).items_center()
    .child(nodeCard(v, t, item, items, index, states, selected, kids.length))
    .when(kids.length > 0, (el) => el.child(branch));
}

export function renderTree(v, t) {
  const files = [...v.files.keys()].filter((file) => file.endsWith(".md"));
  if (!files.length) return div().p(16).text_color(t.dim).child(v.ui.empty);
  chooseFile(v, files);
  const file = v.treeFile;
  const items = parseFile(file, v.files.get(file));
  const own = items.map((item) => progressState(item, null, unmetDeps(items, item)));
  const shown = effectiveStates(items, own);
  const selected = items.find((item) => keyOf(item) === v.treeSelected);
  if (!selected && items.length) v.treeSelected = keyOf(items.find((item) => !item.done) ?? items[0]);
  const parent = items.find((item) => keyOf(item) === v.treeParent);
  if (v.treeParent && !parent) v.treeParent = null;
  const done = items.filter((item) => item.done).length;
  const shape = treeShape(items);
  const treeRows = shape.roots.map((index) => node(v, t, items[index], index, items, shown[index], keyOf(items[index]) === v.treeSelected, shape.children, shown));
  const addMode = parent ? v.ui.treeChildOf(parent.title) : v.ui.treeAddTop;
  return v_flex().id("tree-view").size_full().bg(t.background).text_color(t.foreground).text_size(13)
    .child(v_flex().px(16).pt(14).pb(10).gap(8)
      .child(h_flex().gap(10).items_center()
        .child(div().text_size(16).font_semibold().child(v.ui.tree))
        .child(div().text_size(11.5).text_color(t.dim).child(v.ui.treeCount(items.length, done))))
      .child(div().text_size(11.5).text_color(t.muted).child(v.ui.treeHint))
      .child(h_flex().gap(6).flex_wrap().children(files.map((name) => {
        const on = name === file;
        const label = name === "_inbox.md" ? v.ui.noSpace : name.slice(0, -3);
        return div().id(`tree-project-${name}`).px(10).py(5).rounded(6).border_1()
          .border_color(on ? t.accent : t.border).bg(on ? t.selected : t.surface)
          .text_size(11.5).text_color(on ? t.foreground : t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => {
            v.treeFile = name;
            v.treeSelected = null;
            v.treeParent = null;
            cx.notify();
          }).child(label);
      })))
      .child(h_flex().gap(8).items_center()
        .child(Input.new(v.treeInput).h(34).flex_1().min_w(120).px(10).rounded(7).border_1()
          .border_color(t.input).bg(t.surface).text_size(12.5).text_color(t.foreground))
        .child(button(v, t, "tree-add", addMode, (_e, cx) => addTreeTask(v, cx)))))
    .child(v_flex().id("tree-list").relative().flex_1().min_h(0).min_w(0).overflow_x_scrollbar().overflow_y_scrollbar().track_scroll(v.treeScroll).p(24).gap(22)
      .when(!items.length, (el) => el.child(div().py(20).text_color(t.dim).child(v.ui.treeEmpty)))
      .children(treeRows));
}
