import { expect, test } from "bun:test";
import { parseFile } from "../server/generated/core.js";
import { displayItem } from "../server/items";
import { buildProjects } from "../server/projects";

test("列表标题携带的 key 在进展页唯一定位同名子项和全已完成项目", () => {
  const groups = [
    { file: "A.md", items: parseFile("A.md", "- [ ] 父\n  - [ ] 校样\n  - [ ] 校样") },
    { file: "B.md", items: parseFile("B.md", "- [x] 校样") },
  ];
  const today = "2030-01-02", lang = "zh";
  const progress = buildProjects({ groups, today, lang }, new Map());
  for (const group of groups) {
    expect(progress.projects.some(project => project.file === group.file)).toBe(true);
    for (const item of group.items) {
      const { key } = displayItem(item, today, lang);
      const matches = progress.items.filter(target => target.key === key);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toMatchObject({ file: group.file, line: item.line, nth: item.nth });
    }
  }
});
