import { div, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings } from "herdr";
import { canDrop, hitNode, layoutMap, zoomAt } from "./mindmap.js";

const paint = (path, color) => window.paint_path(path.build(), color).absolute().left(0).top(0).size_full();
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

export function fit(m, overview = false) {
  const { width, height } = m.layout;
  const z = Math.min((m.w - 64) / width, (m.h - 66) / height);
  m.camera = { x: 0, y: 0, z: clamp(z, overview ? 0.1 : 0.78, 1.22) };
}

export function arrange(m, reveal = -1) {
  m.layout = layoutMap(m.title, m.items, m.folded);
  if (!m.camera) return fit(m);
  const n = m.layout.nodes.find(n => n.i === reveal);
  if (!n || reveal < 0) return;
  const c = m.camera;
  // 新增或移动后让选中项留在视口内。
  c.x = clamp(c.x, -m.w / 2 + 16 - n.x * c.z, m.w / 2 - 16 - (n.x + n.width) * c.z);
  c.y = clamp(c.y, -m.h / 2 + 16 - n.y * c.z, m.h / 2 - 16 - (n.y + n.height) * c.z);
}

function grid(m) {
  const dots = PathBuilder.stroke(1.35).dash_array([1.35, 22.65]);
  const { x, y } = m.camera;
  for (let row = y % 24; row < m.h; row += 24) dots.move_to(x % 24 - 24, row).line_to(m.w, row);
  return paint(dots, "#263249");
}

function branches(nodes, z) {
  const layers = new Map(), placed = new Map();
  for (const n of nodes) {
    placed.set(n.i, n);
    if (n.i === -1) continue;
    const p = placed.get(n.parent), s = n.side;
    const x = p.x + (s === 1 ? p.width : 0), y = p.y + p.height * (p.i < 0 ? 0.5 : 1);
    const endX = n.x + (s === 1 ? 0 : n.width), endY = n.y + n.height;
    const key = n.color + n.depth;
    if (!layers.has(key)) layers.set(key, {
      path: PathBuilder.stroke(Math.max(0.8, (n.depth === 1 ? 2.7 : n.depth === 2 ? 1.9 : 1.45) * z)), color: n.color,
    });
    const mid = (x + endX) / 2;
    layers.get(key).path.move_to(x, y).cubic_bezier_to(endX, endY, mid, y, mid, endY)
      .line_to(endX + s * n.width, endY);
  }
  return [...layers.values()].map(({ path, color }) => paint(path, color));
}

const stateColor = { active: "#54e0bc", review: "#c5a4ff", waiting: "#ffc475", blocked: "#ff8292", paused: "#98adca" };

function topic(v, m, n, z) {
  const selected = m.selected === n.i && n.i >= 0;
  const target = m.drag?.over === n.i;
  const box = h_flex().id("map-node-" + n.i).absolute().left(n.x).top(n.y).w(n.width).h(n.height)
    .items_center().text_size(n.size * z).cursor_pointer().tooltip(n.label);
  if (n.i < 0) return box.justify_center().px(10 * z).rounded(n.height / 2).bg(target ? "#397e70" : "#294476")
    .border_1().border_color(target ? "#63ffdc" : "#729ee5").text_color("#f1f6ff").font_semibold()
    .child(div().truncate().child(n.label));

  const item = m.items[n.i], folded = m.folded.has(n.i);
  const state = m.states[n.i], status = stateColor[state];
  const marker = item.done ? div().text_size(12 * z).text_color("#69d9b1").child("✓") :
    div().size(7 * z).rounded_full().border_1().border_color(status || n.color).bg(status || "#101727");
  const toggle = () => div().id("map-fold-" + n.i).flex_none().size(20 * z).rounded_full()
    .flex().items_center().justify_center().bg(n.color + (folded ? "34" : "16"))
    .text_size(11 * z).text_color(n.color).child(folded ? String(n.count) : "−")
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
  return box.px(6 * z).gap(6 * z).rounded(6 * z)
    .when(selected || target, el => el.bg(target ? "#226355" : n.color + "28"))
    .when(!selected && !target, el => el.hover(s => s.bg(n.color + "18")))
    .when(m.drag?.moving && m.drag.from === n.i, el => el.opacity(0.45))
    .when(n.side < 0 && n.count > 0, el => el.child(toggle()))
    .child(marker.flex_none())
    .child(div().flex_1().min_w(0).truncate().text_color(item.done ? "#93a2bc" : "#e5edff")
      .when(n.depth === 1, el => el.font_semibold()).child(n.label))
    .when(n.side > 0 && n.count > 0, el => el.child(toggle()));
}

export function canvas(v, m, actions) {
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
  const board = div().id("map-canvas").relative().flex_1().min_h(0).w_full().overflow_hidden()
    .bg("#0e1524").cursor_grab().when(!m.draft, el => el.track_focus(v.treeFocus))
    .on_size_change((size, cx) => {
      if (!size.width || !size.height || (m.w === size.width / unit && m.h === size.height / unit)) return;
      m.w = size.width / unit;
      m.h = size.height / unit;
      fit(m);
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
      if (e.key === "escape") { m.drag = null; m.selected = -1; }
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
      if (e.click_count === 2 && n) actions.input(cx, m.selected, m.selected >= 0);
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
      if (d.from < 0) { m.camera.x = d.x + dx; m.camera.y = d.y + dy; }
      else { d.point = p; d.over = drop(d, p); }
      cx.notify();
    })
    .on_window_mouse_up("left", (e, cx) => {
      const d = m.drag;
      if (!d) return;
      m.drag = null;
      if (d.point && e.local_position && d.text === m.text) {
        const to = drop(d, point(e));
        if (to !== undefined) actions.move(cx, d.from, to);
      }
      cx.notify();
    })
    .child(grid(m)).children(branches(nodes, z))
    .children(nodes.filter(n => n.x < m.w && n.y < m.h && n.x + n.width > 0 && n.y + n.height > 0)
      .map(n => topic(v, m, n, z)));
  if (m.drag?.point) {
    const { start, point, over } = m.drag;
    board.child(paint(PathBuilder.stroke(2).dash_array([5, 4]).move_to(start.x, start.y).line_to(point.x, point.y),
      over === undefined ? "#91a6c7" : "#65ebc8"));
  }
  return board;
}
