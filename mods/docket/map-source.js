import { parseFile, subProgress, treeShape } from "./todo.js";

export const OVERVIEW = "*";

export function overviewSource(files, names) {
  return new Map([...new Set([...(names ?? files.keys()), "_inbox.md"])].filter(f => files.has(f)).map(f => [f, files.get(f)]));
}

export function sameSource(a, b) {
  if (a === b) return true;
  if (!(a instanceof Map && b instanceof Map) || a.size !== b.size) return false;
  const entries = [...b];
  return [...a].every(([file, text], i) => entries[i][0] === file && entries[i][1] === text);
}

function matches(rule, item) {
  if (!item.id) return rule.titles?.includes(item.title);
  return rule.ids?.some(id => id.endsWith("*") ? item.id.startsWith(id.slice(0, -1)) : item.id === id);
}

// 每个顶层块只进第一个匹配的分类，未匹配的仍在文件根下。
function classify(items, rules) {
  const buckets = new Map([...rules, null].map(rule => [rule, []]));
  const { roots } = treeShape(items);
  roots.forEach((start, k) => {
    const rule = rules.find(r => matches(r, items[start]));
    buckets.get(rule ?? null).push(...items.slice(start, roots[k + 1]));
  });
  return buckets;
}

export function overviewItems(source, groups = {}) {
  const items = [], grouped = [], anchors = new Map();
  for (const [file, text] of source) {
    const list = parseFile(file, text), group = groups[file];
    const title = typeof group === "string" ? group : group?.title;
    if (!title) {
      items.push(...list);
      // 只向未分组文件中的唯一真实事项挂接，避免重复展示或相互嵌套。
      for (const it of list) if (it.id) anchors.set(it.id, anchors.has(it.id) ? null : it);
      continue;
    }
    const root = { ...parseFile(file, "- [ ] group")[0], title, virtual: "file", id: "docket-overview:" + file };
    items.push(root);
    grouped.push({ root, buckets: classify(list, group.sections ?? []) });
  }
  const append = (parent, children) => {
    let i = items.indexOf(parent) + 1;
    while (items[i]?.indent > parent.indent) i++;
    items.splice(i, 0, ...children);
  };
  for (const { root, buckets } of grouped) {
    const sections = new Map();
    for (const [rule, block] of buckets) {
      if (!block.length) continue;
      let parent = anchors.get(rule?.under) ?? root;
      const path = [root.file, parent.id];
      for (const title of rule?.path ?? []) {
        path.push(title);
        const id = "docket-overview:" + JSON.stringify(path);
        if (!sections.has(id)) {
          const node = { ...root, title, id, virtual: "section", indent: parent.indent + 2 };
          sections.set(id, node);
          append(parent, [node]);
        }
        parent = sections.get(id);
      }
      append(parent, block.map(it => ({ ...it, sourceIndent: it.indent, indent: it.indent + parent.indent + 2 })));
    }
  }
  items.forEach((it, i) => {
    if (!it.virtual) return;
    const { done, total } = subProgress(items, i);
    it.done = total > 0 && done === total;
  });
  return items;
}

// 全局图的缩进只管展示，所有写入都按原文件重新定位。
export function sourceContext(m, index) {
  if (m.file !== OVERVIEW) return { file: m.file, text: m.text, items: m.items, index };
  const item = m.items[index], file = item?.file ?? "_inbox.md";
  const text = m.text.get(file) ?? "", items = parseFile(file, text);
  return { file, text, items, index: !item || item.virtual ? -1 : items.findIndex(it => it.line === item.line && it.nth === item.nth) };
}

export function sourceSelection(items, file, text, index) {
  const item = parseFile(file, text)[index];
  return item ? items.findIndex(it => !it.virtual && it.file === file && it.line === item.line && it.nth === item.nth) : -1;
}
