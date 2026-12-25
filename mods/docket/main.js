// 事项面板：读写各项目的事项文件，外部修改自动刷新；截止日期、过滤、Dock 角标、到期提醒、关联 space；
// 侧栏负责提醒和归档。快速新增只加载一次，全局脑图标签页持续监听原文件。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import {
  theme, appHome, knownAgents, readTextFile, writeTextFile, watchFolder, checking, notify, setBadge,
  props, shared, setShared, closeOverlay, nextCommand, focused, spaces, panes, agents, run, exec, hc,
} from "herdr";
import { parseFile, projectFile, toggle, acceptMany, acceptSnapshot, acceptFiles, remove, unflag, setAgent, addComment, add, ymd, isDue, dueLabel, slug, keyOf, itemViews, pendingPriority, summary } from "./todo.js";
import { installedAgents, refreshAgentCache } from "./agents.js";
import { renderProjects, SAMPLE } from "./projects.js";
import { addTreeTask, openMap, renderTree } from "./tree.js";
import { projectOutline } from "./map-source.js";
import { ui, protocol, tags, kinds, localTag, wakeMessages } from "./i18n.js";

const MOD_NAME = "docket";
const deliveryTimeout = 200_000; // 包含 Alma 恢复、agent 启动和 hc 等待输入框空闲的时间。
const RESCAN_MS = 60_000; // 目录监听失效时的兜底重读间隔，也是出错重试的退避上限。

const STATUS = { working: "working", blocked: "blocked", done: "finished", idle: "idle", error: "error" };
const SESSION_COLOR = { working: "working", blocked: "blocked", done: "done", idle: "muted", error: "blocked" };

const currentSpace = () => spaces().find((s) => s.id === focused()?.space) ?? null;
function findTab(space, label) {
  const names = [ui.zh[label], ui.en[label], ui.zh[label] + " / " + ui.en[label]];
  const allPanes = panes();
  return space?.tabs.find(t => names.includes(t.name) && allPanes.some(p => p.tab === t.id && p.mod === MOD_NAME));
}
// 需要用户看一眼的事项：主会话打了状态标签的未完成事项。
const lineKey = (it) => `${it.file}|${it.nth}|${it.line}`;
const needsYou = (it) => !it.done && it.flags.length > 0;

export default class Todo extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    const view = props()?.view ?? null;
    this.overview = view === "overview";
    this.quick = !!this.overlay && !view;
    this.board = view === "projects" || view === "tree" || this.overview;
    this.tree = view === "tree" || this.overview;
    if (this.board || checking()) {
      this.projectScroll = ScrollHandle.new();
      this.detailScroll = ScrollHandle.new();
      this.treeFocus = cx.focus_handle();
    }
    this.isPanel = !this.overlay && !view; // 只有侧栏负责角标、提醒、归档；带任何 view 的副本都不算
    this.ages = new Map(); // agent 地址 → { status, ms }：hc 记录的最近一次状态变化时间
    this.agePending = new Set();
    this.dir = `${appHome()}/mods/${MOD_NAME}`;
    this.agentCache = null;
    this.files = new Map();
    this.today = ymd(new Date());
    this.badge = undefined; // 上次设的角标，变了才再调 setBadge
    this.busy = new Set(); // 正在派发或恢复的事项，防连点
    this.bulk = null; // 处于“确认通过”状态的分组：{ file, snapshot }
    this.processOpen = new Set(); // 项目进展里展开了详细过程的事项（keyOf）
    this.picking = null; // 正在选 agent 的事项
    const savedFilter = localStorage.getItem("filter");
    this.filter = Object.hasOwn(ui.en.tabs, savedFilter) ? savedFilter : "pending";
    this.expandedProjects = new Set(JSON.parse(localStorage.getItem("expandedProjects") ?? "[]"));
    if (checking()) {
      this.checkInputs = {};
      for (const lang of Object.keys(ui)) {
        this.setLanguage(lang);
        this.initInputs(cx);
        this.checkInputs[lang] = { input: this.input, treeInput: this.treeInput, questionInput: this.questionInput, note: this.note, cmt: this.cmt };
      }
      return;
    }
    this.setLanguage("en");
    cx.spawn(async (cx) => {
      try {
        const { config, localMachine, cacheFile, files, skill, leaderGuide } = await this.readConfig();
        this.config = config;
        this.wake = wakeMessages(config.lang, leaderGuide);
        this.skillMatches = skill.matches;
        this.setLanguage(config.lang);
        this.initInputs(cx);
        this.localMachine = localMachine;
        this.cacheFile = cacheFile;
        await this.loadAndWatch(cx, files);
      } catch (err) {
        this.loadError = String(err);
        cx.notify();
      }
    });
    if (this.isPanel) cx.spawn(async () => {
      for (;;) { if (await nextCommand() === "overview") this.openOverview(); }
    });
    if (this.quick) return;
    // 日期只到天，一分钟查一次足够：跨过零点时刷新标签、角标，并提醒新到期的事项。
    cx.timer.every(60_000, (cx) => {
      const today = ymd(new Date());
      if (today !== this.today) { this.today = today; if (this.isPanel && this.files.size) this.archiveAndCleanup(); }
      cx.notify(); // “停了多久”按分钟刷新
      this.check();
    });
  }

  setLanguage(lang) {
    this.lang = lang;
    this.ui = ui[lang];
  }

  initInputs(cx) {
    this.input = InputState.new({ placeholder: this.ui.addPlaceholder });
    this.input.on("submit", (_e, cx) => {
      const title = this.input.value().trim();
      if (!title) return;
      this.input.set_value("");
      this.edit(cx, projectFile(currentSpace()?.name), (t) => add(t, title, this.lang), () => this.overlay && closeOverlay(this.overlay));
    });
    this.treeInput = InputState.new({ placeholder: this.ui.treeInput });
    this.treeInput.on("submit", (_e, cx) => addTreeTask(this, cx));
    this.questionInput = InputState.new({ placeholder: this.ui.mapQuestion });
    this.questionInput.on("submit", (_e, cx) => this.sendQuestion(cx));
    this.note = InputState.new({ placeholder: this.ui.rejectPlaceholder });
    this.note.on("submit", (_e, cx) => this.reject(cx));
    this.rejecting = null; // 正在写打回意见的事项
    this.cmt = InputState.new({ placeholder: this.ui.commentPlaceholder });
    this.cmt.on("submit", (_e, cx) => this.comment(cx));
    this.commenting = null; // 正在写评论的事项
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });

    if (this.quick) {
      this.input.focus();
      cx.timer.after(300, () => this.input.focus()); // 同 prompt mod：弹窗刚出现时再抢一次焦点
    }
  }

  async archiveAndCleanup() {
    for (const script of ["archive", "cleanup"]) {
      try {
        const args = [`${this.dir}/bin/${script}.js`];
        if (script === "cleanup" && this.config.policy.autoCleanup !== true) args.push("--dry-run");
        const r = await exec("bun", args, { cwd: this.dir, timeout: 30_000 });
        if (r.code !== 0) console.log(`${MOD_NAME}: ${script} failed`, r.stderr || r.stdout);
        else if (script === "cleanup") console.log(`${MOD_NAME}: cleanup`, r.stdout.trim());
      } catch (e) { console.log(`${MOD_NAME}: ${script} failed`, e); }
    }
  }

  async refreshAgents(cx, on) {
    try {
      const entries = await knownAgents({ on });
      this.agentCache = await refreshAgentCache(on ?? this.localMachine, entries, this.cacheFile, readTextFile, writeTextFile);
    } catch (err) {
      notify({ title: this.ui.cacheError, body: String(err), level: "warning" });
      this.agentCache = await readTextFile(this.cacheFile).then((text) => JSON.parse(text)).catch(() => null);
    }
    cx.notify();
  }

  async close() { if (this.isPanel) setBadge(null); }

  async readConfig() {
    const r = await exec("bun", [this.dir + "/bin/config.js"], { cwd: this.dir });
    if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim());
    return JSON.parse(r.stdout);
  }

  async loadAndWatch(cx, names) {
    let loadFailed = false, watchFailures = 0;
    for (;;) {
      try {
        await this.load(cx, names);
        loadFailed = false;
      } catch (err) {
        if (this.quick) throw err;
        if (!loadFailed) notify({ title: this.ui.loadError(String(err)), level: "warning" });
        loadFailed = true;
      }
      if (!loadFailed && !this.ready) {
        this.ready = true;
        cx.notify();
        if (this.isPanel) {
          cx.spawn(async (cx) => this.refreshAgents(cx, currentSpace()?.machine ?? null));
          if (this.files.size) cx.spawn(() => this.archiveAndCleanup());
        }
      }
      if (this.quick) return;
      // 宿主监听会拒绝（全部 mod 合计超过 64 个目录、目录暂时不存在），也可能漏事件；
      // 所以出错时退避重试，平时每分钟兜底重读一次，不让面板永久停在旧内容上。
      let watch;
      try {
        watch = watchFolder(this.config.todoDir);
        await Promise.race([watch, cx.sleep(RESCAN_MS)]);
        watchFailures = 0;
      } catch (err) {
        if (!watchFailures++) notify({ title: this.ui.watchError, body: String(err), level: "warning" });
        await cx.sleep(Math.min(RESCAN_MS, 1000 * 2 ** watchFailures));
      } finally {
        watch?.cancel?.(); // 旧版宿主的监听没有 cancel
      }
      names = undefined;
    }
  }

  async load(cx, names) {
    // 每批目录变化重列文件，以便发现新建和改名的项目。
    names ??= (await this.readConfig()).files;
    const entries = await Promise.all(names.map(async file => {
      const text = await readTextFile(this.config.todoDir + "/" + file);
      if (text !== null) this.fileItems(file, text);
      return [file, text];
    }));
    this.files = new Map(entries.filter(([, text]) => text !== null));
    this.parsed?.forEach((_, file) => { if (!this.files.has(file)) this.parsed.delete(file); });
    this.check();
    cx.notify();
  }

  // 渲染和目录监听都可能频繁触发，只有原文变化的项目需要重新解析。
  fileItems(file, text = this.files.get(file)) {
    this.parsed ??= new Map();
    const cached = this.parsed.get(file);
    if (cached && cached.text === text) return cached.items;
    const items = parseFile(file, text);
    this.parsed.set(file, { text, items });
    return items;
  }

  items() {
    return [...this.files.keys()].flatMap(file => this.fileItems(file));
  }

  projectOutline(file, visible) {
    return projectOutline(file, this.files.get(file), this.config.overviewGroups, visible, this.hideDone, this.fileItems.bind(this));
  }

  // done 在写入成功后调用；unchanged 在确定无需写入时调用。
  edit(cx, file, f, done, unchanged) {
    const path = this.config.todoDir + "/" + file;
    cx.spawn(async (cx) => {
      for (let i = 0; i < 2; i++) {
        const expected = this.files.get(file) ?? null;
        const next = f(expected);
        if (next === expected) return unchanged?.(cx);
        try {
          await writeTextFile(path, next, expected);
          this.files = new Map(this.files).set(file, next);
          this.check();
          cx.notify();
          done?.(cx);
          return;
        } catch {
          await this.load(cx);
        }
      }
      notify({ title: this.ui.writeError, body: this.ui.fileBusy, level: "error" });
    });
  }

  // 派发交给 bin/dispatch.js（和主会话共用一套规则），它会在这一行写上 agent:<终端>，面板靠监听刷新。
  dispatch(cx, it, how) {
    const args = [`${this.dir}/bin/dispatch.js`, it.line, "--nth", String(it.nth),
      ...(how.to ? ["--to", how.to] : ["--agent", how.agent])];
    if (how.map) args.push("--map");
    const target = how.map ? how.target : currentSpace()?.name;
    if (!how.to && !it.group && target) args.push("--from-inbox", "--space", target);
    else args.push("--space", it.group ?? "_inbox");
    this.sessionAction(cx, it, args, this.ui.dispatchError);
  }

  sessionAction(cx, it, args, errorTitle) {
    const key = lineKey(it);
    if (this.busy.has(key)) return;
    this.busy.add(key);
    this.picking = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("bun", args, { cwd: this.dir, timeout: deliveryTimeout });
        if (r.code !== 0) notify({ title: errorTitle, body: (r.stderr || r.stdout).trim(), level: "error" });
        else if (r.stderr.trim()) notify({ title: this.ui.dispatchWarning, body: r.stderr.trim(), level: "warning" });
      } catch (e) {
        notify({ title: errorTitle, body: String(e), level: "error" });
      }
      this.busy.delete(key);
      cx.notify();
    });
  }

  sendQuestion(cx) {
    const m = this.treeMap, q = m?.question;
    const text = this.questionInput.value().trim();
    if (!this.tree || !q || q.node !== m.items[m.selected] || !text || q.sending) return;
    const it = q.node.owner ?? q.node;
    const args = [this.dir + "/bin/question.js", "ask", it.group ?? "_inbox", it.line, String(it.nth), it.agent, text];
    q.sending = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await exec("bun", args, { cwd: this.dir, timeout: deliveryTimeout });
        if (r.code !== 0 && r.code !== 2) throw Error((r.stderr || r.stdout).trim());
        if (r.code === 2) notify({ title: this.ui.mapSentNoLog(it.agent), level: "warning" });
        else notify({ title: this.ui.mapSent(it.agent) });
        if (this.treeMap?.question === q && this.questionInput.value().trim() === text) this.treeMap.question = null;
      } catch (err) {
        notify({ title: this.ui.notifyError, body: err.message, level: "error" });
      } finally {
        q.sending = false;
        cx.notify();
      }
    });
  }

  // Commit the file edit before waking the owner to dispatch it.
  confirm(cx, it) {
    this.edit(cx, it.file, (s) => unflag(s, it.line, it.nth, tags.approval),
      (cx) => this.notifyOwner(cx, it, this.wake.confirm(it.title)));
  }

  // 通知负责这条事项的会话：所在 space 的项目负责会话（bin/lead.js），没有就通知中枢会话。
  // 对方卡在对话框上时不发，免得消息被当成对话框的回答。
  notifyOwner(cx, it, msg) {
    cx.spawn(async () => {
      try {
        const r = await exec("bun", [`${this.dir}/bin/lead.js`, "--owner", it.group ?? "", "--send", msg],
          { cwd: this.dir, timeout: deliveryTimeout });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
      } catch (err) {
        notify({ title: this.ui.notifyError, body: err.message, level: "warning" });
      }
    });
  }

  accept(cx, it) {
    const key = keyOf(it);
    this.edit(cx, it.file, (text) => {
      const cur = parseFile(it.file, text).find((x) => keyOf(x) === key);
      return cur ? toggle(text, cur.line, cur.nth, ymd(new Date())) : text;
    }, (cx) => this.notifyOwner(cx, it, this.wake.accept(it.title)));
  }

  // 分组标题的“全部通过”：第一次点只进入确认态并记下此刻带验收标签的事项（快照），几秒内再点才执行；
  // 移开、超时、离开项目页或分组里已没有候选时复原。执行时一次改写该项目文件，只给负责会话发一条汇总消息。
  acceptAll(cx, file, group) {
    const armed = this.bulk?.file === file ? this.bulk : null;
    if (!armed) {
      const next = this.bulk = { file, snapshot: acceptSnapshot(this.items().filter((it) => it.file === file)) };
      cx.timer.after(4000, (cx) => { if (this.bulk === next) { this.bulk = null; cx.notify(); } });
      cx.notify();
      return;
    }
    this.bulk = null;
    const today = ymd(new Date());
    let last; // 最终写入（或确定无需写入）那一轮的结果
    const stale = () => last.skipped && notify({ title: this.ui.acceptStale(last.skipped), level: "warning" });
    this.edit(cx, file, (text) => (last = acceptMany(text, file, armed.snapshot, today)).text, (cx) => {
      stale();
      this.notifyOwner(cx, { group }, this.wake.acceptMany(last.titles));
    }, stale);
    cx.notify();
  }

  reject(cx) {
    const key = this.rejecting;
    const note = this.note.value().trim();
    if (!key || !note) return;
    const it = this.items().find((x) => keyOf(x) === key);
    if (!it) { notify({ title: this.ui.missingItem, body: this.ui.rejectLost, level: "warning" }); return; }
    const busyKey = lineKey(it);
    if (this.busy.has(busyKey)) return;
    this.busy.add(busyKey);
    cx.spawn(async (cx) => {
      try {
        const r = await exec("bun", [`${this.dir}/bin/item.js`, "reject", it.line, "--nth", String(it.nth), "--space", it.group ?? "_inbox", "--", note],
          { cwd: this.dir, timeout: deliveryTimeout });
        // item 先写入意见再投递。通知失败时也要收起已经保存的意见。
        if (r.stdout.trim() && this.rejecting === key && this.note.value().trim() === note) {
          this.note.set_value("");
          this.rejecting = null;
        }
        if (r.code || r.stderr.trim())
          notify({ title: r.stdout.trim() ? this.ui.notifyError : this.ui.writeError, body: r.stderr.trim(), level: "warning" });
      } catch (err) {
        notify({ title: this.ui.notifyError, body: String(err), level: "warning" });
      } finally {
        this.busy.delete(busyKey);
        cx.notify();
      }
    });
  }

  // 角标与待处理列表一致；新到期或新增状态标签时合并提醒。
  check() {
    if (checking() || !this.isPanel) return;
    const items = this.items();
    const due = items.filter((it) => isDue(it, this.today));
    const asks = items.filter(needsYou);
    const n = items.filter(it => pendingPriority(it, this.today) !== null).length;
    const badge = n ? String(n) : null;
    if (badge !== this.badge) { this.badge = badge; setBadge(badge); }
    this.notifyReplies(items);

    // 每条每天只提醒一次，记在 localStorage 里，重启 Herdr 不会重复弹。
    // 按“标题 + 日期 / 标签”记，不按整行：行尾加 agent: 之类不算新事项。
    const seen = JSON.parse(localStorage.getItem("reminded") ?? "{}");
    const keys = seen.date === this.today ? seen.keys ?? [] : [];
    const fresh = [
      ...due.map((it) => ({ it, key: `due|${keyOf(it)}|${it.due}`, text: `${dueLabel(it.due, this.today, this.lang).text}  ${it.title}` })),
      ...asks.flatMap((it) => it.flags.map((f) => ({ it, key: `${f}|${keyOf(it)}`, text: `#${localTag(f, this.lang)}  ${it.title}` }))),
    ].filter((x) => !keys.includes(x.key));
    if (!fresh.length) return;
    localStorage.setItem("reminded", JSON.stringify({ date: this.today, keys: [...keys, ...fresh.map((x) => x.key)] }));
    // 只有一条时点通知跳过去：标签类去主会话所在 space，到期类去事项关联的 space。
    const one = fresh.length === 1 ? fresh[0] : null;
    // 跳到事项所在的项目 space：联络员和 leader 都在那里。
    const target = one && spaces().find((sp) => slug(sp.name) === one.it.group);
    notify({
      title: one ? this.ui.notice(one.key.startsWith("due|"), one.it.title) : this.ui.noticeCount(fresh.length),
      body: fresh.map((x) => x.text).join("\n"),
      level: "warning",
      ...(target ? { action: { name: "space.select", args: { id: target.id } } } : {}),
    });
  }

  field(t) {
    return Input.new(this.input).h(32).px(10).rounded(8).border_1().border_color(this.typing ? t.accent : t.input)
      .bg(t.background).text_size(12.5).text_color(t.foreground);
  }

  render(cx) {
    const t = theme();
    if (checking()) {
      // The host skips asynchronous config loading during check. Materialize all views in both languages.
      return v_flex().children(Object.keys(ui).map((lang) => {
        this.setLanguage(lang);
        Object.assign(this, this.checkInputs[lang]);
        this.treeMap = this.practice = null;
        this.files = new Map(Object.entries(SAMPLE(lang)));
        this.config = { configured: lang === "en", policy: {}, overviewGroups: {
          "demo-cover.md": { title: "Cover", sections: [{ path: ["Print"], titles: ["Await appendix"] }] },
        } };
        this.skillMatches = false;
        const it = this.items().find((item) => item.flags.includes(tags.acceptance));
        this.selected = this.rejecting = this.commenting = keyOf(it);
        this.picking = lineKey(it);
        openMap(this, "*");
        const m = this.treeMap;
        m.inspect = true;
        m.selected = m.items.findIndex(x => x.id === it.id);
        m.question = { node: m.items[m.selected] };
        const all = this.items();
        const groups = (armed) => {
          this.bulk = armed ? { file: it.file, snapshot: acceptSnapshot(all.filter((x) => x.file === it.file)) } : null;
          return v_flex().id(`check-groups-${armed}`).children(this.groups(t, itemViews(all, this.today).project, all, { spaces: spaces(), agents: new Map() }));
        };
        return v_flex().id(`check-${lang}`).children([this.renderPanel(t), groups(false), groups(true), renderProjects(this, t), renderTree(this, t), this.renderQuick(t),
          h_flex().children(["working", "idle"].map(status => this.sessionIndicator(t, { status })))]);
      }));
    }
    if (this.loadError) return div().p(16).text_color(t.blocked).child(this.ui.loadError(this.loadError));
    if (!this.ready) return div().p(16).text_color(t.dim).child("…");
    // 侧栏复用的进展 tab 可能正显示脑图。布局会保留 props.jump，只消费本次点击的请求。
    const request = this.board && !this.overview &&
      /** @type {{key: string | null, tab: string | null, space: string | null, mapFile?: string} | null} */ (shared("docket.projectJump"));
    let jump;
    if (request && (!request.space || focused()?.space === request.space) &&
      (request.tab ? focused()?.tab === request.tab : props()?.jump === request.key)) {
      if (request.mapFile) this.showMapSection(request.mapFile, request.key);
      else { this.switchView(false); jump = request.key; }
      setShared("docket.projectJump", null);
    }
    this.refreshAges(cx);
    if (this.quick) return this.renderQuick(t);
    if (this.tree) return renderTree(this, t);
    if (this.board) return renderProjects(this, t, jump);
    if (!this.isPanel) return div().p(16).text_color(t.dim).child(this.ui.unknownView);
    return this.renderPanel(t);
  }

  // agent 的状态一变，就向 hc 取一次它的 status_ms（最近一次状态变化时间），用来显示“停了多久”。
  refreshAges(cx) {
    if (checking() || this.overlay || this.tree) return;
    for (const a of agents()) {
      if (this.ages.get(a.address)?.status === a.status || this.agePending.has(a.address)) continue;
      this.agePending.add(a.address);
      cx.spawn(async (cx) => {
        const r = await hc(["get", a.address, "--json"]).catch(() => null);
        let ms = null;
        try { ms = JSON.parse(r?.stdout ?? "null")?.status_ms ?? null; } catch {}
        this.ages.set(a.address, { status: a.status, ms });
        this.agePending.delete(a.address);
        cx.notify();
      });
    }
  }

  // “13 分钟” / “3 小时”；没有时间就是 ""。
  age(addr, since = null) {
    const ms = since ?? this.ages.get(addr)?.ms;
    if (!ms) return { text: "", min: 0 };
    const min = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    return { min, text: min < 1 ? this.ui.now : min < 60 ? this.ui.minutes(min) : min < 1440 ? this.ui.hours(Math.floor(min / 60)) : this.ui.days(Math.floor(min / 1440)) };
  }

  isRejecting(it) { return this.rejecting === keyOf(it); }
  isCommenting(it) { return this.commenting === keyOf(it); }
  commentField(t) {
    return Input.new(this.cmt).h(28).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(12);
  }
  // 💬：打开或收起这条事项的评论框。
  toggleComment(cx, it) {
    this.commenting = this.isCommenting(it) ? null : keyOf(it);
    if (this.commenting) this.cmt.focus();
    cx.notify();
  }

  comment(cx) {
    const key = this.commenting;
    const note = this.cmt.value().trim().replace(/\s*\n\s*/g, " ");
    if (!key || !note) return;
    const it = this.items().find((x) => keyOf(x) === key);
    if (!it) { notify({ title: this.ui.missingItem, body: this.ui.commentLost, level: "warning" }); return; }
    const date = ymd(new Date());
    this.edit(cx, it.file, (text) => {
      const cur = parseFile(it.file, text).find((x) => keyOf(x) === key);
      return cur ? addComment(text, cur.line, cur.nth, date, note, this.lang) : text;
    }, (cx) => {
      this.cmt.set_value("");
      this.commenting = null;
      this.notifyOwner(cx, it, this.wake.comment(it.title, note, date, `${this.dir}/bin`, it.nth, it.group ?? "_inbox"));
    });
  }

  // leader 回复了用户评论：弹一次通知。单独长期去重，不随每天的提醒记录重置；第一次运行只记下已有的回复，不补弹。
  notifyReplies(items) {
    const raw = localStorage.getItem("replies");
    const seen = new Set(JSON.parse(raw ?? "[]"));
    const fresh = items.flatMap((it) => it.thread.filter((x) => x.kind === kinds.reply)
      .map((x) => ({ it, key: `${keyOf(it)}|${x.meta}|${x.text}`, text: x.text }))).filter((x) => !seen.has(x.key));
    if (!fresh.length) return;
    localStorage.setItem("replies", JSON.stringify([...seen, ...fresh.map((x) => x.key)].slice(-300)));
    if (raw === null) return;
    const one = fresh.length === 1 ? fresh[0] : null;
    const target = one && spaces().find((sp) => slug(sp.name) === one.it.group);
    notify({
      title: one ? this.ui.replyNotice(one.it.title) : this.ui.replyCount(fresh.length),
      body: fresh.map((x) => this.ui.replyBody(x.it.title, x.text)).join("\n"),
      level: "info",
      ...(target ? { action: { name: "space.select", args: { id: target.id } } } : {}),
    });
  }
  noteField(t) {
    return Input.new(this.note).h(28).px(8).rounded(6).border_1().border_color(t.blocked).bg(t.background).text_size(12);
  }

  renderQuick(t) {
    const sp = currentSpace();
    return v_flex().id("todo-quick").w_full().p(16).gap(10).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(this.ui.newTask))
        .child(div().text_size(11).text_color(t.dim).child(this.ui.escape)))
      .child(this.field(t))
      .child(div().text_size(11.5).text_color(t.dim)
        .child(this.ui.quickHint(sp?.name)));
  }

  switchView(tree, file = null) {
    this.bulk = this.hovered = this.picking = null;
    const m = this.treeMap;
    if (m) { m.menu = false; m.drag = null; }
    // 未提交的草稿仍属于原图，切回时先让用户保存或取消。
    if (tree && !m?.draft) {
      if (file && file !== m?.file && this.files.has(file)) openMap(this, file);
      this.mapTarget = null;
    }
    this.tree = tree;
  }

  viewTabs(t, tree, file = null) {
    const option = (map, label) => h_flex().id(map ? "view-map" : "view-progress").h(28).px(11)
      .items_center().rounded(6).text_size(13).font_semibold()
      .when(tree === map, el => el.bg(t.accent).text_color(t.accent_foreground))
      .when(tree !== map, el => el.text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { this.switchView(map, file); cx.notify(); })).child(label);
    return h_flex().flex_none().p(3).gap(2).rounded(9).bg(t.raised)
      .child(option(false, this.ui.projects)).child(option(true, this.ui.mapTitle));
  }

  get hideDone() { return shared("docket.hideDone") === true; }

  hideDoneToggle(t) {
    const on = this.hideDone;
    return h_flex().id("hide-done").flex_none().px(8).h(28).gap(6).items_center().rounded(6).cursor_pointer()
      .text_size(12).text_color(on ? t.accent : t.muted).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => { setShared("docket.hideDone", !on); cx.notify(); })
      .child(div().size(13).rounded(3).border_1().border_color(on ? t.accent : t.dim)
        .bg(on ? t.accent : t.background).text_color(t.accent_foreground).text_size(11).child(on ? "✓" : ""))
      .child(this.ui.hideDone);
  }

  showMapSection(file, id) {
    if (this.treeMap?.draft) { this.tree = true; return; }
    openMap(this, file, id);
    this.tree = true;
    this.bulk = this.hovered = this.picking = null;
  }

  mapSection(t, item, done = false) {
    return h_flex().id((done ? "done-section-" : "section-") + item.id).pl(8 + item.indent * 7).py(6).gap(6).items_center()
      .text_color(t.muted).text_size(12).font_semibold().rounded(5).cursor_pointer().hover(s => s.bg(t.hover))
      .tooltip(this.ui.mapDetails).on_click((_e, cx) => {
        if (this.board) this.showMapSection(item.file, item.id);
        else this.openProjects(item.id, item.file);
        cx.notify();
      }).child("▸ " + item.title);
  }

  openProjects(key, mapFile = null) {
    const space = currentSpace();
    const tab = findTab(space, "projects");
    if (key || tab) setShared("docket.projectJump", { key: key ?? null, tab: tab?.id ?? null, space: space?.id ?? null, ...(mapFile && { mapFile }) });
    if (tab) run("tab.select", { id: tab.id });
    else run("tab.new", { mod: MOD_NAME, props: { view: "projects", ...(key && { jump: key }) }, name: this.ui.projects });
  }

  openOverview() {
    const tab = findTab(currentSpace(), "mapOverview");
    if (tab) run("tab.select", { id: tab.id });
    else run("tab.new", { mod: MOD_NAME, props: { view: "overview" }, name: this.ui.mapOverview });
  }

  // files：当前视图里显示着“全部通过”的项目文件，默认按侧栏算（只有“项目”页签显示）；进展页传自己的。
  // 确认态所在项目不在其中（离开该视图、项目被筛掉或消失、已无验收候选）就取消“确认通过”（触屏切页不一定有移开事件）。
  keepBulk(files = this.filter === "project" ? acceptFiles(this.items()) : new Set()) {
    if (this.bulk && !files.has(this.bulk.file)) this.bulk = null;
  }

  // “全部通过 N / 确认通过 N 项”按钮，侧栏的项目分组标题和进展页左表的项目标题共用。点击不冒泡到标题行（切 space、选中）。
  acceptAllButton(t, file, group, review) {
    const armed = this.bulk?.file === file ? this.bulk : null;
    return div().id(`acc-all-${file}`).flex_shrink_0().px(6).rounded(4).text_size(11.5).cursor_pointer().tooltip(this.ui.acceptAllTip)
      .bg(armed ? t.done : t.raised).text_color(armed ? t.background : t.done).hover((s) => s.bg(armed ? t.done : t.selected))
      .on_hover((hovered, cx) => { if (!hovered && this.bulk?.file === file) { this.bulk = null; cx.notify(); } })
      .on_click((_e, cx) => { cx.stop_propagation(); this.acceptAll(cx, file, group); })
      .child(armed ? this.ui.acceptAllConfirm(armed.snapshot.length) : this.ui.acceptAll(review));
  }

  renderPanel(t) {
    const all = this.items();
    if (this.bulk) this.keepBulk(this.filter === "project" ? acceptFiles(all) : new Set());
    const open = all.filter((it) => !it.done).length;
    const views = itemViews(all, this.today, addr => this.ages.get(addr)?.ms ?? 0);
    if (this.hideDone) {
      views.recent = views.recent.filter(i => !all[i].done);
      views.project = views.project.filter(p => p.open.length).map(p => ({ ...p, done: [] }));
    }
    const counts = { pending: views.pending.length, recent: views.recent.length, project: this.hideDone ? open : all.length };
    const ctx = { spaces: spaces(), agents: new Map(agents().map((a) => [a.address, a])) };
    const configured = this.config.configured;
    const shellDir = "'" + this.dir.replaceAll("'", "'\\''") + "'";
    const setupText = configured
      ? `cd ${shellDir} && bun bin/setup.js render-skill && touch main.js`
      : this.ui.setupPrompt(this.dir);
    return v_flex().id(MOD_NAME).size_full().bg(t.chrome)
      .on_key_down((e, cx) => { // Esc 把键盘还给 Herdr
        if (e.key === "escape" && this.typing) { this.input.blur(); cx.stop_propagation(); }
      }).text_color(t.foreground).text_size(13)
      .child(h_flex().px(14).pt(12).pb(8).items_center()
        .child(div().flex_1().font_semibold().child(this.ui.tasks))
        .child(div().text_size(11.5).text_color(t.dim).child(this.ui.openCount(open)))
        .child(div().id("open-board").ml(8).px(6).rounded(4).text_size(11.5).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(this.ui.openBoard)
          .on_click(() => this.openProjects()).child(this.ui.progress))
        .child(div().id("open-overview").ml(6).px(6).rounded(4).text_size(11.5).text_color(t.muted).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.openOverview()).child(this.ui.mapOverview)))
      .when(!configured || !this.skillMatches, (el) => el.child(
        v_flex().px(10).pb(6).gap(2)
          .child(div().text_color(t.muted).child(configured ? this.ui.renderNeeded : this.ui.unconfigured))
          .child(div().id("setup-instruction").text_size(12).text_color(t.accent).cursor_pointer()
            .tooltip(this.ui.clickToCopy).on_click((_e, cx) => cx.write_to_clipboard(setupText)).child(setupText))))
      .child(div().px(10).pb(8).child(this.field(t)))
      .child(h_flex().px(10).pb(6).gap(4).children(Object.entries(this.ui.tabs).map(([k, label]) => {
        const on = k === this.filter;
        return div().id(`f-${k}`).px(8).py(3).rounded(6).text_size(12).cursor_pointer()
          .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(on ? t.selected : t.hover))
          .on_click((_e, cx) => { this.filter = k; localStorage.setItem("filter", k); cx.notify(); })
          .child(`${label} ${counts[k]}`);
      })))
      .child(div().px(6).pb(6).child(this.hideDoneToggle(t)))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(10)
        .children(this.filter === "project" ? this.groups(t, views.project, all, ctx)
          : views[this.filter].map(i => this.row(t, all[i], i, ctx)))
        .when(counts[this.filter] === 0, (el) => el.child(
          div().px(8).py(12).text_color(t.dim).child(!this.files.size ? this.ui.firstTask : this.ui.empty))));
  }

  // 按 group（事项文件名）分组：当前 space 在最前，其余按 Spaces 列表顺序，找不到的 space 随后，未关联的最后。
  groups(t, projects, items, ctx) {
    const rankOf = new Map(ctx.spaces.map((s, i) => [slug(s.name), s.active ? -1 : i]));
    const rank = (k) => (k === null ? Infinity : rankOf.get(k) ?? 1e6);
    const group = project => items[(project.open[0] ?? project.done[0])].group;
    const ordered = projects.sort((a, b) => rank(group(a)) - rank(group(b)) || a.file.localeCompare(b.file));
    return ordered.flatMap(project => {
      const { file, open, done } = project;
      const k = group(project);
      const sp = k && ctx.spaces.find(sp => slug(sp.name) === k);
      const review = open.filter(i => items[i].flags.includes(tags.acceptance)).length;
      const header = h_flex().id(`g-${k ?? "-"}`).mx(2).mt(8).px(6).py(3).gap(6).items_center().rounded(4).text_size(11.5)
        .child(div().font_semibold().text_color(sp?.active ? t.accent : sp ? t.muted : t.dim).child(k ?? this.ui.noSpace))
        .when(Boolean(sp?.active), (el) => el.child(div().text_color(t.dim).child(this.ui.current)))
        .when(Boolean(k) && !sp, (el) => el.child(div().text_color(t.dim).child(this.ui.missing)))
        .child(div().flex_1())
        .child(div().text_color(t.dim).child(open.length ? this.ui.groupOpen(open.length) : this.ui.allDone))
        .when(review > 0, (el) => el.child(this.acceptAllButton(t, file, k, review)))
        .when(Boolean(sp), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(this.ui.switchSpace)
          .on_click(() => run("space.select", { id: sp.id })));
      const outline = (indices, completed = false) => this.projectOutline(file, indices.map(i => items[i]))
        .map(item => {
          if (item.virtual) return this.mapSection(t, item, completed);
          const i = items.findIndex(it => it.file === file && it.line === item.line && it.nth === item.nth);
          return this.row(t, items[i], i, ctx, item.indent);
        });
      const rows = [header, ...outline(open)];
      if (done.length && !this.hideDone) {
        const expanded = this.expandedProjects.has(file);
        rows.push(div().id(`done-${file}`).mx(2).px(6).py(3).text_size(12).text_color(t.muted).cursor_pointer()
          .hover(s => s.bg(t.hover)).on_click((_e, cx) => {
            if (expanded) this.expandedProjects.delete(file);
            else this.expandedProjects.add(file);
            localStorage.setItem("expandedProjects", JSON.stringify([...this.expandedProjects]));
            cx.notify();
          }).child(`${expanded ? "▾" : "▸"} ${this.ui.doneCount(done.length)}`));
        if (expanded) rows.push(...outline(done, true));
      }
      return rows;
    });
  }

  chip(t, id, text, color) {
    return div().id(id).px(6).rounded(4).text_size(11).bg(t.raised).text_color(color).child(text);
  }

  sessionIndicator(t, ag, scale = 1) {
    const state = ag?.status;
    const icon = !ag ? "○" : state === "working" ? "◐" : state === "done" ? "✓" : ["blocked", "error"].includes(state) ? "!" : "●";
    return div().size(12 * scale).flex_none().flex().items_center().justify_center().text_size(12 * scale)
      .text_color(t[ag ? SESSION_COLOR[state] ?? "muted" : "dim"])
      .when(state === "working", el => el.frames(["◐", "◓", "◑", "◒"], 160))
      .when(state === "idle", el => el.loop("opacity", { from: 0.45, to: 0.9, period: 2600 }))
      .child(icon);
  }

  sessionBadge(t, it, ag, scale = 1) {
    const word = !it.agent ? this.ui.mapUnlinked : ag ? this.ui[STATUS[ag.status]] ?? ag.status : this.ui.ended;
    const age = ag && this.age(it.agent, ag.since);
    const stale = ag && !it.done && !["working", "blocked", "error"].includes(ag.status) && age.min >= 120;
    return h_flex().flex_shrink_0().min_w(0).gap(4 * scale).items_center().text_size(11.5 * scale)
      .text_color(t[stale ? "working" : ag ? SESSION_COLOR[ag.status] ?? "muted" : "dim"])
      .tooltip([it.agent, ag?.app, ag?.status, ag?.tab_name || ag?.title, age?.text].filter(Boolean).join(" · "))
      .when(Boolean(it.agent), el => el.child(this.sessionIndicator(t, ag, scale)))
      .child(div().truncate().child(it.agent ? this.ui.sessionStatus(word) + (age?.text ? " · " + age.text : "") : word));
  }

  sessionCard(t, it, f) {
    if (!it.agent) return div().text_color(t.dim).child(this.ui.mapUnlinked);
    const a = f.ag, age = a && this.age(it.agent, a.since);
    return v_flex().id("session-" + it.agent).p(10).gap(6).rounded(8).border_1().border_color(t.border).bg(t.background)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(12).font_semibold().text_color(t.dim).child(this.ui.mapSessionState))
        .child(h_flex().gap(4).items_center().text_size(12).text_color(t[a ? SESSION_COLOR[a.status] ?? "muted" : "dim"])
          .child(this.sessionIndicator(t, a))
          .child(div().child(a ? this.ui[STATUS[a.status]] ?? a.status : this.ui.ended))))
      .child(div().text_color(t.foreground).child([it.agent, a?.app, a?.tab_name || a?.title].filter(Boolean).join(" · ")))
      .when(Boolean(age?.text), el => el.child(div().text_size(11.5).text_color(t.dim).child(this.ui.mapStateAge(age.text))))
      .when(Boolean(a), el => el.child(div().id("session-open-" + it.agent).cursor_pointer().text_color(t.accent)
        .hover(s => s.text_color(t.foreground)).on_click(() => run("agent.focus", { terminal: it.agent })).child(this.ui.switchAgent + " ↗")))
      .when(!a, el => el.child(div().id("session-resume-" + it.agent).rounded(6).px(10).py(6)
        .bg(t.accent).text_color(t.accent_foreground).font_semibold()
        .when(!f.busy, b => b.cursor_pointer().hover(s => s.opacity(0.85))
          .on_click((_e, cx) => this.sessionAction(cx, it,
            [this.dir + "/bin/resume.js", it.group ?? "_inbox", it.line, String(it.nth), it.agent], this.ui.resumeError)))
        .child(f.busy ? "…" : this.ui.resumeSession + " ↗")));
  }

  // ▶ 展开的选择区：开新会话 / 发给已有会话继续推进 / 只关联（写 agent:，不发消息）。
  // 已有会话取事项所在 space 里的 agent，没有 space 就取当前 space；原会话排第一。
  picker(t, it, i, ctx, map = null) {
    const target = this.mapSessionSpace;
    const space = it.group ?? (target && slug(target));
    const sessions = [...ctx.agents.values()]
      .filter((a) => slug(a.space_name) === space)
      .sort((a, b) => (b.address === it.agent) - (a.address === it.agent));
    const label = a => [a.address, a.app, map && a.tab_name, a.address === it.agent && this.ui.originalSession].filter(Boolean).join(" ");
    const machine = ctx.spaces.find((sp) => slug(sp.name) === space)?.machine ?? this.localMachine;
    const available = installedAgents(this.agentCache, machine, this.config?.policy.defaultAgent)
      .filter(a => this.config?.policy.limits?.[a.key] !== 0);
    const line = (title, chips) => h_flex().gap(4).items_center().flex_wrap()
      .child(div().w(42).flex_shrink_0().text_size(11).text_color(t.dim).child(title)).children(chips);
    const pick = (id, text, tip, f) => this.chip(t, id, text, t.foreground).cursor_pointer()
      .when(map, el => el.max_w(280).truncate())
      .hover((s) => s.bg(t.selected)).tooltip(tip).on_click(f);
    return v_flex().gap(6)
      .when(!map?.link && !it.group && target, el => el.child(div().text_color(t.working).child(this.ui.mapInboxTarget(target))))
      .when(!map?.link && space, el => el.child(line(this.ui.newSession, available.length ? available.map((a) =>
        pick(`new-${i}-${a.key}`, a.name, this.ui.startAgent(a.name), (_e, cx) => this.dispatch(cx, it, { agent: a.key, map: true, target })))
        : [div().text_color(t.dim).child(this.ui.noAgents)])))
      .when(!map?.link && Boolean(it.agent), (el) => el.child(line(this.ui.resume, [
        pick(`to-${i}`, label(ctx.agents.get(it.agent) ?? { address: it.agent }), this.ui.resumeIn(it.agent),
          (_e, cx) => this.dispatch(cx, it, { to: it.agent, map: true }))])))
      .when(map?.link && !sessions.length, el => el.child(div().text_color(t.dim).child(this.ui.mapNoSessions)))
      .when((!map || map.link) && sessions.length > 0, (el) => el.child(line(this.ui.linkOnly, sessions.map((a) =>
        pick(`ln-${i}-${a.address}`, label(a), this.ui.linkAgent(a.address), (_e, cx) => {
          this.picking = null;
          if (map) return map.link(cx, a.address);
          this.edit(cx, it.file, (s) => setAgent(s, it.line, it.nth, a.address));
        })))));
  }

  // 一条事项的公共信息，侧栏行和看板卡片共用。
  info(t, it, ctx) {
    const due = it.due && dueLabel(it.due, this.today, this.lang);
    const key = lineKey(it);
    const f = {
      key, due,
      group: it.group,
      dueColor: it.done ? t.dim : due?.level === "overdue" ? t.blocked : due?.level === "today" ? t.working : t.muted,
      sp: ctx.spaces.find((sp) => slug(sp.name) === it.group),
      ag: it.agent && ctx.agents.get(it.agent),
      agAge: it.agent ? this.age(it.agent, ctx.agents.get(it.agent)?.since) : { text: "", min: 0 },
      busy: this.busy.has(key),
      picking: this.picking === key,
      // 能派发：未完成、没在确认中。已经有 agent 时也能点，用来在原会话里继续推进或换人。
      canDispatch: !it.done && !it.flags.includes(tags.approval),
    };
    f.stale = Boolean(f.ag) && !it.done && !["working", "blocked", "error"].includes(f.ag.status) && f.agAge.min >= 120;
    return f;
  }

  checkbox(t, it, i, f) {
    return div().id(`chk-${i}`).mt(2).w(14).h(14).flex_shrink_0().rounded_full().border_1().cursor_pointer()
      .border_color(it.done ? t.accent : f.due?.level === "overdue" ? t.blocked : t.input)
      .bg(it.done ? t.accent : t.chrome)
      .on_click((_e, cx) => this.edit(cx, it.file, (s) => toggle(s, it.line, it.nth, ymd(new Date()))));
  }

  // 侧栏太窄，只放一行现状摘要（旧事项用详情第一行）。悬停看完整现状，点击和标题一样跳到项目进展看全部。
  summaryLine(t, it, i) {
    const sum = summary(it);
    if (!sum.text) return null;
    return div().id(`dt-${i}`).text_size(12).text_color(t.muted).truncate().cursor_pointer()
      .hover((s) => s.text_color(t.accent)).tooltip(sum.date ? `${this.ui.status} · ${sum.date} · ${sum.text}` : sum.text)
      .on_click(() => this.openProjects(keyOf(it))).child(sum.text);
  }

  attachmentBadge(t, it, i) {
    return this.chip(t, `attachments-${i}`, `📎 ${it.attachments.length}`, t.muted).tooltip(this.ui.attachments);
  }

  // 需要用户处理的操作，按事项当前标签出现。侧栏放进标签行，项目进展页放成一排大按钮。
  actions(t, it) {
    if (it.done) return [];
    const out = [];
    if (it.flags.includes(tags.acceptance)) out.push(
      { id: "acc", label: this.ui.accept, tip: this.ui.acceptTip, color: t.done, primary: true, run: (_e, cx) => this.accept(cx, it) },
      { id: "rej", label: this.isRejecting(it) ? this.ui.cancelReturn : this.ui.requestChanges, tip: this.ui.rejectTip, color: t.blocked,
        run: (_e, cx) => {
          this.rejecting = this.isRejecting(it) ? null : keyOf(it);
          if (this.rejecting) this.note.focus();
          cx.notify();
        } });
    if (it.flags.includes(tags.approval)) out.push({ id: "ok", label: this.ui.approve, tip: this.ui.confirmTip(protocol[this.lang].tags.approval),
      color: t.accent, primary: true, run: (_e, cx) => this.confirm(cx, it) });
    return out;
  }

  // 标签行没有内容时返回 null。withActions 为 false 时不放操作、附图和待处理评论（项目进展页把它们放进操作排）。
  chips(t, it, i, ctx, f, showSpace, withActions = true, withSession = true) {
    const flagColor = { [tags.approval]: t.working, [tags.intervention]: t.blocked, [tags.acceptance]: t.done };
    const showAttachments = withActions && this.isPanel && it.attachments.length > 0;
    const showPending = withActions && it.comments.some((c) => !c.done);
    if (!(showSpace || withSession || it.flags.length || it.tags.length || showAttachments || showPending)) return null;
    return h_flex().gap(4).flex_wrap()
      .when(showAttachments, el => el.child(this.attachmentBadge(t, it, i)))
      .children(it.flags.map((g) => this.chip(t, `fl-${i}-${g}`, `#${localTag(g, this.lang)}`, flagColor[g])))
      .children(it.tags.map((g) => this.chip(t, `tg-${i}-${g}`, `#${localTag(g, this.lang)}`, t.dim)))
      .when(showPending, (el) => el.child(
        this.chip(t, `cp-${i}`, this.ui.pendingCount(it.comments.filter((c) => !c.done).length), t.working).tooltip(this.ui.commentPendingTip)))
      .when(withActions, (el) => el.children(this.actions(t, it).map((a) => this.chip(t, `${a.id}-${i}`, a.label, a.color)
        .cursor_pointer().hover((s) => s.bg(t.selected)).tooltip(a.tip).on_click(a.run))))
      .when(withSession && !it.agent, el => el.child(this.sessionBadge(t, it, null)))
      .when(withSession && Boolean(it.agent), (el) => el.child(
        // 点击跳到那个 agent；已结束的灰显。
        this.chip(t, `ag-${i}`, h_flex().gap(4).items_center()
          .child(this.sessionIndicator(t, f.ag))
          .child(div().child(`${it.agent}${f.ag?.app ? ` ${f.ag.app}` : ""} ${this.ui.sessionStatus(f.ag ? this.ui[STATUS[f.ag.status]] ?? f.ag.status : this.ui.ended)}${f.agAge.text ? ` · ${f.agAge.text}` : ""}`)),
          // 没在工作、也没卡住，停了超过 2 小时：标黄提醒停滞。
          !f.ag ? t.dim : f.stale ? t.working : t[SESSION_COLOR[f.ag.status]] ?? t.muted)
          .when(Boolean(f.ag), (el) => el.cursor_pointer().hover((s) => s.bg(t.selected))
            .tooltip(this.ui.switchAgent).on_click(() => run("agent.focus", { terminal: it.agent })))))
      .when(showSpace, (el) => el.child(
        // 找得到的 space 可点击跳转；已删除或改名的灰显、不可点。
        this.chip(t, `sp-${i}`, it.group, f.sp?.active ? t.accent : f.sp ? t.muted : t.dim)
          .when(Boolean(f.sp), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground))
            .tooltip(this.ui.switchSpace).on_click(() => run("space.select", { id: f.sp.id })))
          .when(!f.sp, (el) => el.tooltip(this.ui.missingSpace))));
  }

  goButton(t, i, f) {
    return div().id(`go-${i}`).flex_shrink_0().px(2).text_size(11.5).text_color(f.busy ? t.dim : f.picking ? t.accent : t.muted)
      .when(!f.busy, (el) => el.cursor_pointer().hover((s) => s.text_color(t.accent))
        .tooltip(f.picking ? this.ui.collapse : this.ui.dispatch)
        .on_click((_e, cx) => this.togglePicker(cx, f)))
      .child(f.busy ? "…" : "▶");
  }

  togglePicker(cx, f) {
    this.picking = f.picking ? null : f.key;
    if (this.picking) {
      const space = f.group ? spaces().find((sp) => slug(sp.name) === f.group) : currentSpace();
      this.mapSessionSpace = space?.name;
      cx.spawn(async (cx) => this.refreshAgents(cx, space?.machine ?? null));
    }
    cx.notify();
  }

  row(t, it, i, ctx, indent = it.indent) {
    const f = this.info(t, it, ctx);
    // 分组时，和组同一个 space 的标签不重复显示。
    const chips = this.chips(t, it, i, ctx, f, Boolean(it.group) && this.filter !== "project");
    return h_flex().id(`item-${i}`).gap(8).pl(8 + indent * 7).pr(8).py(6).rounded(6).items_start()
      .hover((s) => s.bg(t.hover))
      .child(this.checkbox(t, it, i, f))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().id(`title-${i}`).cursor_pointer().text_color(it.done ? t.dim : t.foreground)
          .hover(s => s.text_color(t.accent)).tooltip(this.ui.openBoard)
          .on_click(() => this.openProjects(keyOf(it))).when(it.done, el => el.line_through()).child(it.title))
        .children([this.summaryLine(t, it, i)].filter(Boolean))
        .when(f.picking, (el) => el.child(this.picker(t, it, i, ctx)))
        .when(Boolean(chips), (el) => el.child(chips))
        .when(this.isRejecting(it), (el) => el.child(this.noteField(t)))
        .when(this.isCommenting(it), (el) => el.child(this.commentField(t))))
      .when(Boolean(f.due), (el) => el.child(
        div().flex_shrink_0().pt(1).text_size(11.5).text_color(f.dueColor).child(f.due.text)))
      .child(div().id(`cm-${i}`).flex_shrink_0().px(2).text_size(11.5).cursor_pointer()
        .text_color(this.isCommenting(it) ? t.accent : t.dim).hover((s) => s.text_color(t.accent))
        .tooltip(this.ui.commentTip).on_click((_e, cx) => this.toggleComment(cx, it)).child("💬"))
      .when(f.canDispatch, (el) => el.child(this.goButton(t, i, f)))
      .child(div().id(`del-${i}`).flex_shrink_0().px(4).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.blocked)).tooltip(it.indent === 0 ? this.ui.deleteTree : this.ui.deleteTask)
        .on_click((_e, cx) => this.edit(cx, it.file, (s) => remove(s, it.line, it.nth)))
        .child("×"));
  }
}
