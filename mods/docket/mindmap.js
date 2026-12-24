// 坐标以图的包围盒中心为原点。画线、文字和落点检测共用同一组矩形。
import { mindmap } from "./vendor/hierarchy.js";
import { treeShape } from "./todo.js";

// 布局会跨帧复用，只保存主题色名，绘制时再取当前颜色。
export const colors = ["accent", "ansi6", "ansi5", "ansi2", "ansi3", "ansi1", "muted"];

function textWidth(title, size) {
  let width = 0;
  for (const c of title) width += /[ -~]/.test(c) ? (/[il.,: ]/.test(c) ? 0.32 : /[MW@]/.test(c) ? 0.91 : 0.6) : 1.02;
  return Math.ceil(width * size);
}

// 主干较多时先收起深层分支，保留两侧有空间展开的子项。
export function initialFolds(items) {
  const { roots, children } = treeShape(items);
  const folded = new Set();
  const rows = [Math.ceil(roots.length / 2), Math.floor(roots.length / 2)];
  const queue = roots.map((i, k) => [i, k % 2]);
  for (const [i, side] of queue) {
    const kids = children.get(i);
    if (!kids.length) continue;
    if (rows[side] + kids.length - 1 > 12) folded.add(i);
    else {
      rows[side] += kids.length - 1;
      for (const child of kids) queue.push([child, side]);
    }
  }
  return folded;
}

export function layoutMap(title, items, folded) {
  const { roots, children } = treeShape(items);
  function branch(i, color, depth) {
    const kids = children.get(i);
    const size = depth === 1 ? 15 : 14;
    const label = items[i].title || "…";
    return { id: String(i), i, color, label, size, count: kids.length,
      width: Math.min(236, textWidth(label, size) + 30) + (kids.length ? 26 : 0),
      height: 32, children: folded.has(i) ? [] : kids.map(k => branch(k, color, depth + 1)) };
  }
  const tree = mindmap({
    id: "root", i: -1, label: title, size: 17, width: Math.max(112, Math.min(246, textWidth(title, 17) + 44)),
    height: 50, children: roots.map((i, k) => branch(i, colors[k % colors.length], 1)),
  }, {
    direction: "H", getSide: (_n, k) => k % 2 ? "left" : "right",
    getHGap: d => d.i < 0 ? 46 : 24, getVGap: d => d.i < 0 ? 0 : 10,
  });
  const nodes = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  tree.eachNode(n => {
    const { i, label, size, width, height, color, count } = n.data;
    const x = n.x + n.hgap, y = n.y + n.vgap;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
    nodes.push({ i, label, size, width, height, color, count, x, y, side: n.side === "left" ? -1 : 1,
      parent: n.parent?.data.i, depth: n.depth });
  });
  for (const n of nodes) {
    n.x -= (left + right) / 2;
    n.y -= (top + bottom) / 2;
  }
  return { nodes, width: right - left, height: bottom - top };
}

export function canDrop(items, from, to) {
  if (!items[from] || from === to) return false;
  if (to === -1) return items[from].indent > 0;
  if (!items[to]) return false;
  for (let k = from + 1; k <= to; k++) if (items[k].indent <= items[from].indent) return true;
  return to < from;
}

export function hitNode(nodes, x, y) {
  return nodes.find(n => x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height);
}

export function zoomAt(camera, scale, x = 0, y = 0) {
  const z = Math.max(0.1, Math.min(2.5, scale));
  const ratio = z / camera.z;
  return { z, x: x + (camera.x - x) * ratio, y: y + (camera.y - y) * ratio };
}
