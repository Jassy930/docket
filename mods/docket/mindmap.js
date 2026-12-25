// 坐标以项目根节点左边的中点为原点，展开分支时根节点保持原位。
import { mindmap } from "./vendor/hierarchy.js";
import { treeShape } from "./todo.js";
import { isCoordinator } from "./map-source.js";

// 布局会跨帧复用，只保存主题色名，绘制时再取当前颜色。
export const colors = ["accent", "ansi6", "ansi5", "ansi2", "ansi3", "ansi1", "muted"];

function textWidth(title, size) {
  let width = 0;
  for (const c of title) width += /[ -~]/.test(c) ? (/[il.,: ]/.test(c) ? 0.32 : /[MW@]/.test(c) ? 0.91 : 0.6) : 1.02;
  return Math.ceil(width * size);
}

// 项目根已显示统筹会话。保留原事项索引用于回写，只把它的下级提到根下。
export function mapShape(items, hideDone = false) {
  const shape = treeShape(items, hideDone);
  items.forEach((item, i) => {
    if (item.virtual !== "file" || !item.owner) return;
    const kids = shape.children.get(i);
    const at = kids.findIndex(k => items[k] === item.owner);
    if (at >= 0) kids.splice(at, 1, ...shape.children.get(kids[at]));
  });
  return shape;
}

// 从浅到深分配可见行。只有一个子项的分支不增加行数。
export function initialFolds(items) {
  const { roots, children } = mapShape(items);
  const branches = items[0]?.canvasRoot ? children.get(0) : roots;
  const folded = new Set();
  let rows = branches.length;
  const priority = i => children.get(i).some(k => items[k].virtual === "section");
  const queue = [...branches].sort((a, b) => Number(priority(b)) - Number(priority(a)));
  for (const i of queue) {
    const kids = children.get(i);
    if (!kids.length) continue;
    if (items[i].virtual === "section" || kids.length > 1 && rows + kids.length - 1 > 15) folded.add(i);
    else {
      rows += kids.length - 1;
      queue.push(...kids);
    }
  }
  return folded;
}

export function layoutMap(title, items, folded, hideDone = false) {
  const { roots, children } = mapShape(items, hideDone);
  const root = items[0]?.canvasRoot && roots.includes(0) ? 0 : -1;
  const branches = root === 0 ? children.get(root) : roots;
  function branch(i, color, depth) {
    const kids = children.get(i);
    const size = depth === 1 ? 15 : 14;
    const label = items[i].title || "…";
    return { id: String(i), i, color, label, size, count: kids.length,
      width: Math.max(168, Math.min(236, textWidth(label, size) + 30) + (kids.length ? 26 : 0)),
      height: 48, children: folded.has(i) ? [] : kids.map(k => branch(k, color, depth + 1)) };
  }
  const tree = mindmap({
    id: "root", i: root, label: title, size: 17, width: Math.max(root === 0 ? 178 : 112, Math.min(246, textWidth(title, 17) + 44)),
    height: root === 0 ? 62 : 50, children: branches.map((i, k) => branch(i, colors[k % colors.length], 1)),
  }, {
    direction: "LR",
    getHGap: d => d.id === "root" ? 64 : 36, getVGap: d => d.id === "root" ? 0 : 7,
  });
  const nodes = [];
  const left = tree.x + tree.hgap, center = tree.y + tree.height / 2;
  let top = Infinity, right = 0, bottom = -Infinity;
  tree.eachNode(n => {
    const { i, label, size, width, height, color, count } = n.data;
    const x = n.x + n.hgap - left, y = n.y + n.vgap - center;
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
    nodes.push({ i, label, size, width, height, color, count, x, y,
      parent: n.parent?.data.i, depth: n.depth });
  });
  return { nodes, width: right, height: bottom - top, centerY: (top + bottom) / 2 };
}

export function canDrop(items, from, to) {
  if (!items[from] || items[from].virtual || from === to) return false;
  if (to === -1) return (items[from].sourceIndent ?? items[from].indent) > 0;
  if (!items[to] || items[to].virtual === "section" || items[from].file !== items[to].file) return false;
  if (items[to].virtual) return (items[from].sourceIndent ?? items[from].indent) > 0;
  if (isCoordinator(items[from])) return false;
  for (let k = from + 1; k <= to; k++) if (items[k].indent <= items[from].indent) return true;
  return to < from;
}

export function hitNode(nodes, x, y) {
  return nodes.find(n => x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height);
}

export function zoomAt(camera, scale, x = 0, y = 0) {
  const z = Math.max(camera.minZ ?? 0.1, Math.min(2.5, scale));
  const ratio = z / camera.z;
  return { ...camera, z, x: x + (camera.x - x) * ratio, y: y + (camera.y - y) * ratio };
}
