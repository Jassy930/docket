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

// 负责事项独立存放，跨项目挂接临时回落时仍用同一个 ID。
const ownerId = (file, under, path) => "docket-owner:" + [file, under ?? "", ...path].map(encodeURIComponent).join("/");
export const isCoordinator = item => item.id?.startsWith("docket-owner:");

// 每个顶层块只进第一个匹配的分类，未匹配的仍在文件根下。
function classify(file, items, rules) {
  const owners = new Map([[ownerId(file, null, []), null]]);
  for (const rule of rules) {
    for (let i = 1; i <= rule.path.length; i++) {
      const path = rule.path.slice(0, i);
      owners.set(ownerId(file, rule.under, path), { path, under: rule.under });
    }
  }
  const buckets = new Map([...rules, null].map(rule => [rule, []]));
  const { roots } = treeShape(items);
  roots.forEach((start, k) => {
    const it = items[start];
    const rule = owners.has(it.id) ? owners.get(it.id) : rules.find(r => matches(r, it));
    if (rule && !buckets.has(rule)) buckets.set(rule, []);
    buckets.get(rule ?? null).push(...items.slice(start, roots[k + 1]));
  });
  return buckets;
}

export function overviewItems(source, groups = {}, { spaceName, fileItems = parseFile } = {}) {
  const items = [], grouped = [], anchors = new Map();
  for (const [file, text] of source) {
    const list = fileItems(file, text), group = groups[file];
    const alias = typeof group === "string" ? group : group?.title;
    if (!list.length && (spaceName || !alias)) continue;
    const title = spaceName?.(file) ?? (alias || file.slice(0, -3));
    const root = { ...parseFile(file, "- [ ] group")[0], title, virtual: "file", id: "docket-overview:" + file,
      ownerId: ownerId(file, null, []) };
    items.push(root);
    // 跨项目挂接只使用没有分类规则的文件作目标，避免分类之间相互嵌套。
    const sections = group?.sections;
    for (const it of list) {
      const node = sections?.length ? null : { ...it, sourceIndent: it.indent, indent: it.indent + 2 };
      if (node) items.push(node);
      if (it.id) anchors.set(it.id, anchors.has(it.id) ? null : node);
    }
    if (sections?.length) grouped.push({ root, buckets: classify(file, list, sections) });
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
      const path = [];
      for (const title of rule?.path ?? []) {
        path.push(title);
        const owner = ownerId(root.file, rule.under, path);
        const id = "docket-overview:" + owner;
        if (!sections.has(id)) {
          const node = { ...root, title, id, ownerId: owner, virtual: "section", indent: parent.indent + 2 };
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
    const owners = items.filter(x => x.file === it.file && x.id === it.ownerId);
    if (owners.length === 1 && owners[0].sourceIndent === 0) {
      it.owner = owners[0];
      it.agent = it.owner.agent;
    }
  });
  return items;
}

// 列表只借用分类和展示缩进，操作、计数和验收仍使用原事项。
export function projectOutline(file, text, groups, visible, hideDone = false, fileItems = parseFile) {
  const grouped = Boolean(groups?.[file]?.sections?.length);
  if (!grouped && !hideDone) return visible;
  const items = grouped ? overviewItems(new Map([[file, text]]), groups, { fileItems }) : fileItems(file, text);
  const indents = new Map(), { roots, children } = treeShape(items, hideDone);
  const visit = (indices, indent) => indices.forEach(i => { indents.set(items[i], indent); visit(children.get(i), indent + 2); });
  visit(roots, grouped ? -2 : 0);
  const key = it => it.nth + "|" + it.line;
  const kept = new Set(visible.map(key));
  return items.filter((it, i) => {
    if (!indents.has(it)) return false;
    if (!it.virtual) return kept.has(key(it));
    if (it.virtual !== "section") return false;
    for (let k = i + 1; k < items.length && items[k].indent > it.indent; k++)
      if (!items[k].virtual && kept.has(key(items[k]))) return true;
    return false;
  }).map(it => ({ ...it, indent: indents.get(it) }));
}

// 找到最近的同项目上级会话。跨项目展示不改变汇报归属。
export function mapParents(text, item, groups) {
  const items = overviewItems(new Map([[item.file, text]]), groups);
  const index = items.findIndex(x => !x.virtual && x.line === item.line && x.nth === item.nth);
  if (index < 0) return null;
  const parents = [];
  let level = items[index]?.indent;
  for (let i = index - 1; i >= 0 && level > 0; i--) {
    const it = items[i];
    if (it.indent >= level) continue;
    level = it.indent;
    if (it.agent && it.agent !== item.agent && it.owner?.id !== item.id) parents.push(it.agent);
  }
  return parents;
}

export function taskContext(text, item, groups) {
  const items = overviewItems(new Map([[item.file, text]]), groups);
  const index = items.findIndex(x => !x.virtual && x.line === item.line && x.nth === item.nth);
  if (index < 0) return null;
  const owner = items.findIndex(x => x.virtual && x.owner === items[index]);
  const scope = owner >= 0 ? owner : index, parents = [], children = [];
  for (let i = scope - 1, level = items[scope].indent; i >= 0 && level > 0; i--) {
    if (items[i].indent >= level) continue;
    // 自动生成的 space 根只用于展示，不改变普通项目的派发正文。
    if (items[i].virtual !== "file" || groups?.[item.file] || items[i].owner) parents.unshift(items[i]);
    level = items[i].indent;
  }
  for (let i = scope + 1; i < items.length && items[i].indent > items[scope].indent; i++)
    if (!items[i].virtual && i !== index) children.push(items[i]);
  return { parents, children };
}

// 图的缩进只管展示，所有写入都按原文件重新定位。
export function sourceContext(m, index) {
  if (!m.file) return { file: m.file, text: m.text, items: m.items, index };
  const item = m.items[index], file = item?.file ?? (m.file === OVERVIEW ? "_inbox.md" : m.file);
  const text = m.file === OVERVIEW ? m.text.get(file) ?? "" : m.text, items = parseFile(file, text);
  return { file, text, items, index: !item || item.virtual ? -1 : items.findIndex(it => it.line === item.line && it.nth === item.nth) };
}

export function sourceSelection(items, file, text, index) {
  const item = parseFile(file, text)[index];
  return item ? items.findIndex(it => !it.virtual && it.file === file && it.line === item.line && it.nth === item.nth) : -1;
}
