import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { agents, focused, spaces } from "herdr";
import { subProgress } from "./todo.js";
import { processBlock, stateIcon, statusBlock } from "./projects.js";

export function button(t, id, label, click, primary = false) {
  return h_flex().id("map-" + id).flex_none().px(10).h(30).items_center().justify_center().rounded(6)
    .cursor_pointer().text_size(13)
    .when(primary, el => el.font_semibold().bg(t.accent).text_color(t.accent_foreground).hover(s => s.opacity(0.85)))
    .when(!primary, el => el.border_1().border_color(t.border).text_color(t.foreground).hover(s => s.bg(t.hover)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => click(cx)).child(label);
}

function session(v, m, t, node, link) {
  const it = node.owner ?? node, i = m.items.indexOf(it), u = v.ui;
  const ctx = { spaces: spaces(), agents: new Map(agents().map(a => [a.address, a])) };
  const f = v.info(t, it, ctx);
  const allowed = f.canDispatch && !m.unmet[i].length;
  const ask = m.question?.node === node && m.question;
  const toggle = cx => {
    if (ask?.sending) return;
    v.picking = m.linking = null;
    m.question = ask ? null : { node };
    if (!ask) { v.questionInput.set_value(""); v.questionInput.focus(); }
    cx.notify();
  };
  return [
    v.chips(t, it, i, ctx, f, !!it.group, false),
    f.ag?.tab_name && div().text_color(t.muted).text_size(12).child(f.ag.tab_name),
    !it.agent && div().text_color(t.dim).child(u.mapUnlinked),
    h_flex().gap(6).flex_wrap()
      .child(button(t, "link", u.mapSession, cx => {
        v.picking = null;
        v.mapSessionSpace = ctx.spaces.find(sp => sp.id === focused()?.space)?.name;
        m.linking = m.linking === node ? null : node;
        cx.notify();
      }))
      .when(allowed, el => el.child(button(t, "dispatch", f.busy ? "…" : u.mapDispatch, cx => {
        if (f.busy) return;
        m.linking = null;
        v.togglePicker(cx, f);
      }, !it.agent)))
      .when(it.agent, el => el.child(button(t, "ask", u.mapAsk + " " + it.agent, toggle, true))),
    m.linking === node && v.picker(t, it, i, ctx, { link: (cx, addr) => link(cx, i, addr) }),
    f.picking && allowed && v.picker(t, it, i, ctx, {}),
    m.unmet[i].length > 0 && div().text_color(t.working).child(u.depsOpen(m.unmet[i].join(", "))),
    ask && h_flex().gap(6).items_center()
      .child(Input.new(v.questionInput).h(32).flex_1().min_w(0).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background))
      .child(button(t, "send", ask.sending ? "…" : u.mapSend, cx => v.sendQuestion(cx), true)),
    statusBlock(v, t, it, null),
    ...processBlock(v, t, it, i),
  ].filter(Boolean);
}

export function mapDetails(v, m, t, { select, create, link }) {
  const i = m.selected, it = m.items[i], u = v.ui;
  const kids = [];
  for (let k = i + 1; k < m.items.length && m.items[k].indent > it.indent; k++) {
    if (m.items[k].indent === it.indent + 2) kids.push(k);
  }
  const { done, total } = subProgress(m.items, i);
  const state = m.states[i];
  return v_flex().id("map-inspector").w(384).h_full().min_w(0).border_l(1).border_color(t.border).bg(t.surface)
    .child(h_flex().items_center().px(14).h(46).flex_none().gap(8).border_b_1().border_color(t.border)
      .child(div().flex_1().font_semibold().child(u.mapDetails))
      .child(button(t, "dismiss", "×", cx => { m.inspect = false; v.picking = null; cx.notify(); }).tooltip(u.collapse)))
    .child(v_flex().id("map-inspector-body").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(v.detailScroll).p(14).gap(12)
      .child(div().text_color(t.dim).text_size(12).child([it.group ?? u.noSpace, it.parent].filter(Boolean).join(" / ")))
      .child(div().font_semibold().text_size(16).child(it.title))
      .child(h_flex().gap(6).items_center().child(stateIcon(t, state))
        .child(div().text_color(t.muted).child([u.states[state], it.due, total && u.completed(done, total)].filter(Boolean).join("  ·  "))))
      .children(it.virtual && !it.owner ? [
        div().text_color(t.muted).child(u.mapOwnerNote),
        button(t, "owner", u.mapOwner, cx => create(cx, i), true),
      ] : session(v, m, t, it, link))
      .when(kids.length, el => el.child(v_flex().gap(4)
        .child(div().font_semibold().text_size(12).text_color(t.dim).child(u.subtasks(done, total)))
        .children(kids.map(k => {
          const child = m.items[k];
          return h_flex().id("map-kid-" + k).gap(4).px(4).py(6).items_center().rounded(5).cursor_pointer()
            .hover(s => s.bg(t.hover)).on_click((_e, cx) => select(cx, k))
            .child(stateIcon(t, m.states[k]))
            .child(div().flex_1().min_w(0).truncate().child(child.title).tooltip(child.title))
            .when(child.agent, row => row.child(div().text_size(11.5).text_color(t.muted).child(child.agent)));
        })))));
}
