import { parseFile } from "./todo.js";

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

export function overviewItems(source, groups = {}) {
  return [...source].flatMap(([file, text]) => {
    const items = parseFile(file, text);
    if (!groups[file]) return items;
    const root = { ...parseFile(file, "- [ ] " + groups[file])[0], virtual: true, id: "docket-overview:" + file };
    return [root, ...items.map(it => ({ ...it, sourceIndent: it.indent, indent: it.indent + 2 }))];
  });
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
