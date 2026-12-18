// 挂载两个页面，验证批量验收后的刷新、旧草稿和读取失败：原生控件、宿主钩子用替身，读写走真实服务端函数和临时目录。
import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const native = ["View", "Text", "Pressable", "TextInput", "Modal", "ScrollView", "ActivityIndicator", "Image"];
mock.module("react-native", () => Object.fromEntries(native.map(name => [name, name])));
let rpc;
mock.module("@getpaseo/plugin/client", () => ({
  useRpc: contract => input => rpc.get(contract)(input),
  useSettings: () => ({ status: "ready", revision: "r1", values: { expandedProjects: [] }, save: async () => {}, saving: false }),
  useSubscription: () => ({ status: "ok" }),
  useAgent: () => null,
  useWorkspace: () => null,
}));
mock.module("@getpaseo/plugin/client/ui", () => ({ Markdown: "Markdown" }));

const { act, create } = await import("react-test-renderer");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { loadConfig } = await import("../server/generated/core.js");
const { acceptItems, runAction } = await import("../server/actions");
const { readGroups, readItemFiles } = await import("../server/items");
const { buildProjects } = await import("../server/projects");
const { acceptProject, actOnItem, listItems } = await import("../shared/items");
const { projectProgress } = await import("../shared/projects");
const { ItemsScreen } = await import("../client/items");
const { ProjectsScreen } = await import("../client/projects");
const { ProjectDetail } = await import("../client/project-detail");
const { ItemRow } = await import("../client/item-row");

// 三条子项整行相同；批量只勾 Mac，另两条归属不明被跳过，之后 Linux 的 nth 从 1 变成 0，Windows 从 2 变成 1。
const sample = ["- [ ] Mac", "  - [ ] 回归 #待验收", "    Mac 测试", "- [ ] 发布", "  - [ ] 回归 #待验收", "    Linux 测试",
  "- [ ] 发布", "  - [ ] 回归 #待验收", "    Windows 测试", ""].join("\n");
let root, config, hold, failRead, screen, client;
const read = () => readFileSync(join(config.todoDir, "demo.md"), "utf8");
const lineOf = name => read().split("\n").findIndex(l => l.includes(name + " 测试")) - 1;
const childOf = name => read().split("\n")[lineOf(name)];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "docket-screens-"));
  writeFileSync(join(root, "config.json"), JSON.stringify({ lang: "zh", todoDir: "todo" }));
  config = loadConfig(root, { create: true });
  writeFileSync(join(config.todoDir, "demo.md"), sample);
  hold = null;
  failRead = false;
  const host = { owner: async () => null, session: async () => null, send: async () => {} };
  // 读取可以被挂起（hold）或失败一次（failRead），用来控制批量写完后的刷新时机。
  const reading = f => async input => {
    if (hold) await hold.promise;
    if (failRead) { failRead = false; throw new Error("读取失败（测试）"); }
    return f(input);
  };
  rpc = new Map([
    [listItems, reading(input => readGroups(config, input))],
    [projectProgress, reading(async () => ({ dir: config.todoDir, ...buildProjects(await readItemFiles(config), new Map()) }))],
    [actOnItem, input => runAction(config, host, input)],
    [acceptProject, input => acceptItems(config, host, input)],
  ]);
});
afterEach(async () => {
  if (screen) await act(async () => screen.unmount());
  screen = null;
  rmSync(root, { recursive: true, force: true });
});

const colors = new Proxy({}, { get: () => "#000" });
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 2)); }); };
function gate() { let open; hold = { promise: new Promise(r => { open = r; }) }; return async () => { hold = null; open(); await settle(); }; }
async function mount(Screen, props) {
  await act(async () => {
    client = new QueryClient();
    screen = create(<QueryClientProvider client={client}>
      <Screen host={{ id: "h1" }} theme={{ colors }} layout={{ compact: false }} {...props} />
    </QueryClientProvider>);
  });
  await settle();
}
const text = node => typeof node === "string" ? node : (node.children ?? []).map(text).join("");
const buttons = (label, within = screen.root) => within.findAll(n => n.type === "Pressable" && text(n).startsWith(label));
const button = (label, within) => {
  const found = buttons(label, within);
  if (found.length !== 1) throw new Error(`找到 ${found.length} 个「${label}」`);
  return found[0];
};
// 只按没被禁用的按钮，禁用状态下按下就报错，免得测试绕过禁用。
async function press(node) {
  if (node.props.disabled) throw new Error(`「${text(node)}」已禁用`);
  await act(async () => { node.props.onPress(); });
  await settle();
}
const disabled = node => node.props.disabled === true;

// 事项页的页签依次是待处理、最近、项目。
const projectTab = () => press(buttons("").filter(n => n.props.accessibilityState && "selected" in n.props.accessibilityState).at(-1));
async function selectLinux() {
  // 左表按文件顺序列出三条“回归”，第二条是 Linux。
  await press(screen.root.findAll(n => n.type === "Pressable" && n.props.accessibilityLabel === "回归")[1]);
  return () => screen.root.findByType(ProjectDetail);
}
async function bulkAccept() {
  await press(button("全部通过 3"));
  const release = gate();
  await press(button("确认通过 3 项"));
  return release;
}

test("进展页：批量写完到刷新完成前单项和批量入口都禁用，刷新后点 Linux 的验收只改 Linux", async () => {
  await mount(ProjectsScreen, { params: {} });
  const detail = await selectLinux();
  expect(detail().props.item.nth).toBe(1);
  const release = await bulkAccept();
  expect(childOf("Mac")).toContain("- [x] 回归");
  expect(disabled(button("验收", detail()))).toBe(true);
  expect(disabled(button("打回", detail()))).toBe(true);
  expect(disabled(button("全部通过 3"))).toBe(true);
  await release();
  expect(detail().props.item.nth).toBe(0);
  await press(button("验收", detail()));
  expect(childOf("Linux")).toContain("- [x] 回归");
  expect(childOf("Windows")).toBe("  - [ ] 回归 #待验收");
});

test("事项页：批量写完到刷新完成前勾选、验收和批量入口都禁用，刷新后点 Linux 的验收只改 Linux", async () => {
  await mount(ItemsScreen, { openProjectItem() {} });
  await projectTab();
  const linux = () => screen.root.findAllByType(ItemRow).find(r => r.props.item.detail?.includes("Linux 测试"));
  expect(linux().props.item.nth).toBe(1);
  const release = await bulkAccept();
  const checkbox = linux().find(n => n.type === "Pressable" && n.props.accessibilityRole === "checkbox");
  expect(disabled(checkbox)).toBe(true);
  expect(disabled(button("验收", linux()))).toBe(true);
  expect(disabled(button("全部通过 3"))).toBe(true);
  await release();
  expect(linux().props.item.nth).toBe(0);
  await press(button("验收", linux()));
  expect(childOf("Linux")).toContain("- [x] 回归");
  expect(childOf("Windows")).toBe("  - [ ] 回归 #待验收");
});

test("进展页：刷新完成后提交旧的打回草稿不会写到 Windows，文字保留，再点打回改到当前事项", async () => {
  await mount(ProjectsScreen, { params: {} });
  const detail = await selectLinux();
  await press(button("打回", detail()));
  await act(async () => { detail().findByType("TextInput").props.onChangeText("只打回 Linux"); });
  const release = await bulkAccept();
  await release();
  expect(detail().props.item.nth).toBe(0);
  expect(disabled(button("提交", detail()))).toBe(true);
  expect(text(detail().findAll(n => n.type === "Text" && text(n).startsWith("事项在刷新后有变动"))[0])).toContain("再点一次「打回」");
  expect(detail().findByType("TextInput").props.value).toBe("只打回 Linux");
  const before = read();
  await act(async () => { button("提交", detail()).props.onPress(); }); // 绕过禁用直接调用也不提交
  await settle();
  expect(read()).toBe(before);
  await press(button("打回", detail()));
  expect(detail().findByType("TextInput").props.value).toBe("只打回 Linux");
  await press(button("提交", detail()));
  expect(childOf("Windows")).toBe("  - [ ] 回归 #待验收");
  expect(read()).not.toMatch(/Windows 测试[\s\S]*只打回 Linux/);
  expect(childOf("Linux")).not.toContain("#待验收");
  expect(read()).toMatch(/Linux 测试[\s\S]*只打回 Linux[\s\S]*Windows 测试/);
});

test("进展页：确认态里读取失败就作废，恢复后首击只进确认", async () => {
  await mount(ProjectsScreen, { params: {} });
  await press(button("全部通过 3"));
  expect(buttons("确认通过 3 项")).toHaveLength(1);
  failRead = true;
  await act(async () => { await client.refetchQueries(); });
  await settle();
  expect(buttons("全部通过")).toHaveLength(0);
  await press(buttons("").find(n => text(n).endsWith("· 重试")));
  expect(buttons("确认通过")).toHaveLength(0);
  const before = read();
  await press(button("全部通过 3"));
  expect(buttons("确认通过 3 项")).toHaveLength(1);
  expect(read()).toBe(before);
});

test("事项页：确认态里读取失败就作废，恢复后首击只进确认", async () => {
  await mount(ItemsScreen, { openProjectItem() {} });
  await projectTab();
  await press(button("全部通过 3"));
  failRead = true;
  await press(button("刷新"));
  expect(buttons("全部通过")).toHaveLength(0);
  await press(button("刷新"));
  expect(buttons("确认通过")).toHaveLength(0);
  const before = read();
  await press(button("全部通过 3"));
  expect(buttons("确认通过 3 项")).toHaveLength(1);
  expect(read()).toBe(before);
});

test("已完成父项下的待验收子项也在进展页左表里，和“全部通过”的范围一致", async () => {
  writeFileSync(join(config.todoDir, "demo.md"), ["- [x] 发布 done:2030-01-01", "  - [ ] 回归 #待验收", "  - [ ] 补文档 #待验收",
    "  - [ ] 普通子项", "- [ ] 其他", ""].join("\n"));
  const { projects, items } = buildProjects(await readItemFiles(config), new Map());
  expect(projects[0].accept.map(s => s.title)).toEqual(["回归", "补文档"]);
  expect(projects[0].rows.map(i => items[i].title)).toEqual(["其他", "回归", "补文档"]);
});
