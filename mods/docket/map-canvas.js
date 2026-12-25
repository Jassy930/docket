import { Background, div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings } from "herdr";
import { canDrop, hitNode, layoutMap, zoomAt } from "./mindmap.js";
import { stateIcon } from "./projects.js";

const paint = (path, color) => window.paint_path(path.build(), color).absolute().left(0).top(0).size_full();
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

export function fit(m, overview = false) {
  const { width, height, centerY } = m.layout;
  const scale = Math.min(Math.max(1, m.w - 64) / width, Math.max(1, m.h - 66) / height, 1.22);
  // 打开大图时优先显示左侧项目名，适应画布时将整图居中。
  const z = overview ? scale : Math.max(0.78, scale);
  const x = overview ? -width * z / 2 : Math.max(32 - m.w / 2, -width * z / 2);
  m.camera = { x, y: height * z > m.h ? 0 : -centerY * z, z, minZ: Math.min(0.1, scale) };
}

export function arrange(m, reveal = -1) {
  m.layout = layoutMap(m.title, m.items, m.folded, m.hideDone);
  if (!m.camera) return fit(m);
  const n = m.layout.nodes.find(n => n.i === reveal);
  if (!n || reveal < 0) return;
  const c = m.camera;
  // 新增或移动后让选中项留在视口内。
  c.x = clamp(c.x, -m.w / 2 + 16 - n.x * c.z, m.w / 2 - 16 - (n.x + n.width) * c.z);
  c.y = clamp(c.y, -m.h / 2 + 16 - n.y * c.z, m.h / 2 - 16 - (n.y + n.height) * c.z);
}

function grid(m, t) {
  const dots = PathBuilder.stroke(1.2).dash_array([1.2, 22.8]);
  const { x, y } = m.camera;
  for (let row = y % 24; row < m.h; row += 24) dots.move_to(x % 24 - 24, row).line_to(m.w, row);
  return paint(dots, Background.solid(t.border).opacity(0.7));
}

function branches(nodes, z, t) {
  const layers = new Map(), placed = new Map();
  for (const n of nodes) {
    placed.set(n.i, n);
    if (n.depth === 0) continue;
    const p = placed.get(n.parent);
    const x = p.x + p.width, y = p.y + p.height * (p.depth === 0 ? 0.5 : 1);
    const endX = n.x, endY = n.y + n.height;
    const key = n.color + ":" + n.depth;
    if (!layers.has(key)) layers.set(key, {
      path: PathBuilder.stroke(Math.max(0.8, (n.depth === 1 ? 2.5 : n.depth === 2 ? 1.8 : 1.4) * z)),
      color: Background.solid(t[n.color]).opacity(n.depth === 1 ? 0.8 : 0.6),
    });
    const mid = (x + endX) / 2;
    layers.get(key).path.move_to(x, y).cubic_bezier_to(endX, endY, mid, y, mid, endY)
      .line_to(endX + n.width, endY);
  }
  return [...layers.values()].map(({ path, color }) => paint(path, color));
}

function topic(v, m, n, z, t) {
  const selected = m.selected === n.i && n.i >= 0;
  const target = m.drag?.over === n.i;
  const box = h_flex().id("map-node-" + n.i).absolute().left(n.x).top(n.y).w(n.width).h(n.height)
    .items_center().text_size(n.size * z).cursor_pointer().tooltip(n.label);
  if (n.depth === 0) {
    const root = m.items[n.i];
    return box.justify_center().px(10 * z).rounded(8 * z).bg(target || selected ? t.selected : t.surface)
      .border_1().border_color(target ? t.done : t.accent).text_color(t.foreground)
      .child(v_flex().min_w(0).items_center().gap(3 * z)
        .child(div().truncate().font_semibold().child(n.label))
        .when(root, el => el.child(v.sessionBadge(t, root, m.live.get(root.agent), z))));
  }

  const item = m.items[n.i], folded = m.folded.has(n.i);
  const toggle = () => div().id("map-fold-" + n.i).flex_none().size(20 * z).rounded_full()
    .flex().items_center().justify_center().bg(folded ? t.selected : t.raised)
    .text_size(11 * z).text_color(folded ? t.accent : t.muted).child(folded ? String(n.count) : "−")
    .tooltip(v.ui.mapToggle).on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      if (m.draft) return;
      m.notice = null;
      if (folded) m.folded.delete(n.i);
      else m.folded.add(n.i);
      m.selected = n.i;
      arrange(m, n.i);
      v.treeFocus.focus();
      cx.notify();
    });
  return box.px(4 * z).gap(5 * z).rounded(6 * z)
    .when(target, el => el.bg(t.raised).border_1().border_color(t.done))
    .when(selected && !target, el => el.bg(t.selected).border_l_2().border_color(t.accent))
    .when(!selected && !target, el => el.hover(s => s.bg(t.hover)))
    .when(m.drag?.moving && m.drag.from === n.i, el => el.opacity(0.45))
    .child(stateIcon(t, m.states[n.i]).w(12 * z).text_size(12 * z))
    .child(v_flex().flex_1().min_w(0).gap(2 * z)
      .child(div().truncate().text_color(item.done ? t.muted : t.foreground)
        .when(n.depth === 1, el => el.font_semibold()).child(n.label))
      .child(v.sessionBadge(t, item, m.live.get(item.agent), z)))
    .when(n.count > 0, el => el.child(toggle()));
}

export function canvas(v, m, t, actions) {
  const unit = Number(settings().zoom) || 1;
  const { x, y, z } = m.camera;
  const nodes = m.layout.nodes.map(n => ({ ...n, width: n.width * z, height: n.height * z,
    x: m.w / 2 + x + n.x * z, y: m.h / 2 + y + n.y * z }));
  const point = e => ({ x: e.local_position.x / unit, y: e.local_position.y / unit });
  const drop = (d, p) => {
    if (p.x < 0 || p.x > m.w || p.y < 0 || p.y > m.h) return;
    const to = hitNode(nodes, p.x, p.y)?.i;
    if (canDrop(m.items, d.from, to)) return to;
  };
  const zoom = (e, factor) => {
    const p = e.local_position && point(e);
    m.camera = zoomAt(m.camera, m.camera.z * factor, p ? p.x - m.w / 2 : 0, p ? p.y - m.h / 2 : 0);
  };
  const board = div().id("map-canvas").relative().flex_1().min_w(0).h_full().overflow_hidden()
    .bg(t.background).cursor_grab().when(!m.draft, el => el.track_focus(v.treeFocus))
    .on_size_change((size, cx) => {
      if (!size.width || !size.height || (m.w === size.width / unit && m.h === size.height / unit)) return;
      m.w = size.width / unit;
      m.h = size.height / unit;
      if (m.selected >= 0) arrange(m, m.selected);
      else fit(m);
      cx.notify();
    })
    .on_pinch((e, cx) => { if (!m.drag) { zoom(e, 1 + e.delta); cx.notify(); } })
    .on_scroll_wheel((e, cx) => {
      if (m.drag) return;
      if (e.modifiers.control || e.modifiers.platform || e.delta_lines) zoom(e, Math.exp(e.delta.y / 320));
      else { m.camera.x += e.delta.x / unit; m.camera.y += e.delta.y / unit; }
      cx.notify();
    })
    .on_key_down((e, cx) => {
      if (m.draft || e.modifiers.platform || e.modifiers.control || e.modifiers.alt) return;
      if (e.key === "escape") { m.drag = null; m.selected = -1; m.inspect = false; }
      else if (e.key === "tab" && !e.modifiers.shift) actions.input(cx, m.selected);
      else if ((e.key === "enter" || e.key === "f2") && m.selected >= 0) actions.input(cx, m.selected, true);
      else return;
      cx.stop_propagation();
      cx.notify();
    })
    .on_mouse_down("left", (e, cx) => {
      if (!e.local_position || m.draft || m.missing) return;
      v.treeFocus.focus();
      const p = point(e), n = hitNode(nodes, p.x, p.y);
      m.selected = n?.i ?? -1;
      m.notice = null;
      if (e.click_count === 2 && n) actions.input(cx, m.selected, n.depth > 0);
      else m.drag = { from: m.selected, start: p, x, y, text: m.text };
      cx.stop_propagation();
      cx.notify();
    })
    .on_window_mouse_move((e, cx) => {
      const d = m.drag;
      if (!d) return;
      if (e.pressed_button !== "left") { m.drag = null; cx.notify(); return; }
      const p = point(e), dx = p.x - d.start.x, dy = p.y - d.start.y;
      if (!d.moving && Math.hypot(dx, dy) < 5) return;
      d.moving = true;
      if (d.from < 0 || m.items[d.from]?.canvasRoot) { m.camera.x = d.x + dx; m.camera.y = d.y + dy; }
      else { d.point = p; d.over = drop(d, p); }
      cx.notify();
    })
    .on_window_mouse_up("left", (e, cx) => {
      const d = m.drag;
      if (!d) return;
      m.drag = null;
      if (!d.moving && d.from >= 0 && m.file) actions.inspect(cx, d.from);
      if (d.point && e.local_position && d.text === m.text) {
        const to = drop(d, point(e));
        if (to !== undefined) actions.move(cx, d.from, to);
      }
      cx.notify();
    })
    .child(grid(m, t)).children(branches(nodes, z, t))
    .children(nodes.filter(n => n.x < m.w && n.y < m.h && n.x + n.width > 0 && n.y + n.height > 0)
      .map(n => topic(v, m, n, z, t)));
  if (m.drag?.point) {
    const { start, point, over } = m.drag;
    board.child(paint(PathBuilder.stroke(2).dash_array([5, 4]).move_to(start.x, start.y).line_to(point.x, point.y),
      over === undefined ? t.muted : t.done));
  }
  return board;
}
