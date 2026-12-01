// 事项面板：读写 todo.md，外部修改自动刷新；截止日期、过滤、Dock 角标、到期提醒、关联 space；
// 派给 agent（bin/dispatch.js）、显示 agent 实时状态、确认主会话拆出来的 #待确认 事项。
// 同一个 mod 两种身份：停靠在布局里是面板；以浮层打开（mod.open / 命令面板）是“快速新增”弹窗。
// 弹窗副本只负责新增，不碰角标、提醒和监听，避免两个副本互相干扰。
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  theme, appHome, knownAgents, readTextFile, writeTextFile, watchFolder, checking, notify, setBadge,
  props, closeOverlay, focused, spaces, agents, run, exec, hc,
} from "herdr";
import { parse, toggle, remove, unflag, setAgent, addPromptLine, addComment, add, ymd, isDue, dueLabel, findSpace, withSpace, slug, keyOf } from "./todo.js";
import { installedAgents, refreshAgentCache } from "./agents.js";
import { renderProjects, SAMPLE } from "./projects.js";

const MOD_NAME = "todo";

const FILTERS = [
  ["today", "今天", (it, today) => isDue(it, today)],
  ["open", "未完成", (it) => !it.done],
  ["all", "全部", () => true],
  ["done", "已完成", (it) => it.done],
];

const STATUS = { working: "工作中", blocked: "等你处理", done: "做完了", idle: "空闲" };
const PROJECTS_TAB = { mod: MOD_NAME, props: { view: "projects" }, name: "项目进展" };

const currentSpace = () => spaces().find((s) => s.id === focused()?.space) ?? null;
// 需要用户看一眼的事项：主会话打了状态标签的未完成事项。
const needsYou = (it) => !it.done && it.flags.length > 0;

export default class Todo extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null; // 有值 = 快速新增弹窗
    const view = props()?.view ?? null;
    this.board = view === "projects"; // 项目进展 tab：只显示和操作
    this.isPanel = !this.overlay && !view; // 只有侧栏负责角标、提醒、归档；带任何 view 的副本都不算
    this.ages = new Map(); // agent 地址 → { status, ms }：hc 记录的最近一次状态变化时间
    this.agePending = new Set();
    this.dir = `${appHome()}/mods/${MOD_NAME}`;
    this.agentCache = null;
    this.text = null; // 上次读到的文件内容，也是写入时的 expected
    this.today = ymd(new Date());
    this.badge = undefined; // 上次设的角标，变了才再调 setBadge
    this.busy = new Set(); // 正在派发的事项，防连点
    this.open = new Set(); // 展开了详情的事项
    this.picking = null; // 正在选 agent 的事项
    this.filter = localStorage.getItem("filter") ?? "open";
    this.grouped = localStorage.getItem("grouped") !== "0"; // 默认按 space 分组
    this.input = InputState.new({ placeholder: "新增事项，回车保存（@年-月-日 设截止）" });
    this.input.on("submit", (_e, cx) => {
      const title = this.input.value().trim();
      if (!title) return;
      this.input.set_value("");
      const linked = withSpace(title, currentSpace()?.name);
      this.edit(cx, (t) => add(t, linked), () => this.overlay && closeOverlay(this.overlay));
    });
    this.note = InputState.new({ placeholder: "打回意见，回车发回原会话" });
    this.note.on("submit", (_e, cx) => this.reject(cx));
    this.rejecting = null; // 正在写打回意见的事项
    this.cmt = InputState.new({ placeholder: "写评论，回车发给负责的 agent 处理" });
    this.cmt.on("submit", (_e, cx) => this.comment(cx));
    this.commenting = null; // 正在写评论的事项
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });

    if (this.overlay) {
      this.input.focus();
      cx.timer.after(300, () => this.input.focus()); // 同 prompt mod：弹窗刚出现时再抢一次焦点
    }

    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("bun", [`${this.dir}/bin/config.js`], { cwd: this.dir });
        if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim());
        const { config, localMachine, cacheFile, todoDir } = JSON.parse(r.stdout);
        this.config = config;
        this.path = config.todoFile;
        this.localMachine = localMachine;
        this.cacheFile = cacheFile;
        await this.load(cx);
        this.ready = true;
        cx.notify();
        if (this.isPanel) {
          cx.spawn(async (cx) => this.refreshAgents(cx, currentSpace()?.machine ?? null));
          if (this.text !== null) cx.spawn(() => this.archiveAndCleanup());
        }
        if (!this.overlay) {
          try {
            for (;;) { await watchFolder(todoDir); await this.load(cx); }
          } catch (err) {
            notify({ title: "无法监听事项文件", body: String(err), level: "warning" });
          }
        }
      } catch (err) {
        this.loadError = String(err);
        cx.notify();
      }
    });
    if (this.overlay) return;
    // 日期只到天，一分钟查一次足够：跨过零点时刷新标签、角标，并提醒新到期的事项。
    cx.timer.every(60_000, (cx) => {
      const today = ymd(new Date());
      if (today !== this.today) { this.today = today; if (this.isPanel && this.text !== null) this.archiveAndCleanup(); }
      cx.notify(); // “停了多久”按分钟刷新
      this.check();
    });
  }

  async archiveAndCleanup() {
    for (const script of ["archive", "cleanup"]) {
      try {
        const args = [`${this.dir}/bin/${script}.js`];
        if (script === "cleanup") args.push("--dry-run");
        const r = await exec("bun", args, { cwd: this.dir, timeout: 30_000 });
        if (r.code !== 0) console.log(`todo: ${script} failed`, r.stderr || r.stdout);
        else if (script === "cleanup") console.log("todo: cleanup", r.stdout.trim());
      } catch (e) { console.log(`todo: ${script} failed`, e); }
    }
  }

  async refreshAgents(cx, on) {
    try {
      const entries = await knownAgents({ on });
      this.agentCache = await refreshAgentCache(on ?? this.localMachine, entries, this.cacheFile, readTextFile, writeTextFile);
    } catch (err) {
      notify({ title: "刷新 agent 列表失败", body: String(err), level: "warning" });
      this.agentCache = await readTextFile(this.cacheFile).then((text) => JSON.parse(text)).catch(() => null);
    }
    cx.notify();
  }

  async close() { if (this.isPanel) setBadge(null); }

  async load(cx) {
    const text = await readTextFile(this.path);
    if (text !== this.text) { this.text = text; this.check(); cx.notify(); }
  }

  // f 是对整份文本的变换。文件被别人抢先改过（写入被拒）就重读，再重放一次。
  edit(cx, f, done) {
    cx.spawn(async (cx) => {
      for (let i = 0; i < 2; i++) {
        const next = f(this.text);
        if (next === this.text) return;
        try {
          await writeTextFile(this.path, next, this.text);
          this.text = next;
          this.check();
          cx.notify();
          done?.(cx);
          return;
        } catch {
          await this.load(cx);
        }
      }
      notify({ title: "todo.md 没写进去", body: "文件正被别处修改，请再试一次", level: "error" });
    });
  }

  // 派发交给 bin/dispatch.js（和主会话共用一套规则），它会在这一行写上 agent:<终端>，面板靠监听刷新。
  dispatch(cx, it, how) {
    const key = `${it.line}|${it.nth}`;
    if (this.busy.has(key)) return;
    this.busy.add(key);
    this.picking = null;
    cx.notify();
    const args = [`${this.dir}/bin/dispatch.js`, it.line, "--nth", String(it.nth),
      ...(how.to ? ["--to", how.to] : ["--agent", how.agent])];
    if (!it.space && !it.group && currentSpace()) args.push("--space", currentSpace().name);
    cx.spawn(async (cx) => {
      try {
        const r = await exec("bun", args, { cwd: this.dir, timeout: 60_000 });
        if (r.code !== 0) notify({ title: "没派出去", body: (r.stderr || r.stdout).trim(), level: "error" });
        else if (r.stderr.trim()) notify({ title: "已派发，但有提示", body: r.stderr.trim(), level: "warning" });
      } catch (e) {
        notify({ title: "没派出去", body: String(e), level: "error" });
      }
      this.busy.delete(key);
      cx.notify();
    });
  }

  // 确认 = 去掉 #待确认。todo.md 才是准的；再顺手叫醒负责的会话去派发：
  // 事项所在 space 的项目负责会话（bin/lead.js），没有就是中枢会话。它卡在对话框时不发，免得误答对话框。
  confirm(cx, it) {
    this.edit(cx, (s) => unflag(s, it.line, it.nth, "待确认"),
      (cx) => this.notifyOwner(cx, it, `用户在面板确认了：「${it.title}」，请重读 todo.md 后处理。`));
  }

  // 通知负责这条事项的会话：所在 space 的项目负责会话（bin/lead.js），没有就通知中枢会话。
  // 对方卡在对话框上时不发，免得消息被当成对话框的回答。
  notifyOwner(cx, it, msg) {
    cx.spawn(async () => {
      const space = it.space ?? it.group;
      const r = await exec("bun", [`${this.dir}/bin/lead.js`, "--owner", ...(space ? [space] : [])],
        { cwd: this.dir, timeout: 15_000 }).catch(() => null);
      const to = r?.code === 0 && r.stdout.trim();
      const status = agents().find((a) => a.address === to)?.status;
      if (to && status !== "blocked") hc(["send", to, msg]);
      else notify({ title: "没能通知负责会话", body: to ? `${to} 正停在对话框上，请先去处理` : `没有找到项目负责会话或 ${this.config.hubSpace} 中带 todo.role=hub 的会话`, level: "warning" });
    });
  }

  // 验收通过：勾掉（同时去掉 #待验收），再请负责会话收尾。
  accept(cx, it) {
    const key = keyOf(it);
    this.edit(cx, (s) => { const cur = this.byKey(s, key); return cur ? toggle(s, cur.line, cur.nth, ymd(new Date())) : s; },
      (cx) => this.notifyOwner(cx, it, `用户验收通过：「${it.title}」。请按 herdr-todo skill 的“验收收尾”处理，做完用一句话告诉用户。`));
  }

  // 打回：意见写进这条事项的 prompt（"> 验收意见…"），去掉 #待验收，再发回原会话继续；原会话没了就交给负责会话安排。
  reject(cx) {
    const key = this.rejecting;
    const note = this.note.value().trim();
    if (!key || !note) return;
    const it = this.byKey(this.text, key);
    if (!it) { notify({ title: "找不到这条事项", body: "它可能刚被改名或删掉了，意见没有发出（还留在输入框里）", level: "warning" }); return; }
    const line = it.line.replace(/\s#待验收(?=\s|$)/g, "");
    const text = `验收意见（${ymd(new Date())}）：${note}`;
    this.edit(cx, (s) => {
      const cur = this.byKey(s, key);
      return cur ? addPromptLine(unflag(s, cur.line, cur.nth, "待验收"), cur.line.replace(/\s#待验收(?=\s|$)/g, ""), cur.nth, text) : s;
    }, (cx) => {
      this.note.set_value("");
      this.rejecting = null;
      const ag = agents().find((a) => a.address === it.agent);
      if (ag && ag.status !== "blocked") this.dispatch(cx, { ...it, line }, { to: it.agent });
      else this.notifyOwner(cx, it, `用户打回了「${it.title}」，意见：${note}。${ag ? `原会话 ${it.agent} 正停在对话框上` : "原会话已经结束"}，请重读 todo.md 后安排。`);
    });
  }

  // 角标 = 今天到期 + 已过期 + 需要你处理（带状态标签）的数量；新出现的合并成一条通知。
  check() {
    if (checking() || !this.isPanel) return;
    const items = parse(this.text);
    const due = items.filter((it) => isDue(it, this.today));
    const asks = items.filter(needsYou);
    const n = new Set([...due, ...asks]).size;
    const badge = n ? String(n) : null;
    if (badge !== this.badge) { this.badge = badge; setBadge(badge); }
    this.notifyReplies(items);

    // 每条每天只提醒一次，记在 localStorage 里，重启 Herdr 不会重复弹。
    // 按“标题 + 日期 / 标签”记，不按整行：行尾加 agent: 之类不算新事项。
    const seen = JSON.parse(localStorage.getItem("reminded") ?? "{}");
    const keys = seen.date === this.today ? seen.keys ?? [] : [];
    const fresh = [
      ...due.map((it) => ({ it, key: `due|${it.title}|${it.due}`, text: `${dueLabel(it.due, this.today).text}  ${it.title}` })),
      ...asks.flatMap((it) => it.flags.map((f) => ({ it, key: `${f}|${it.title}`, text: `#${f}  ${it.title}` }))),
    ].filter((x) => !keys.includes(x.key));
    if (!fresh.length) return;
    localStorage.setItem("reminded", JSON.stringify({ date: this.today, keys: [...keys, ...fresh.map((x) => x.key)] }));
    // 只有一条时点通知跳过去：标签类去主会话所在 space，到期类去事项关联的 space。
    const one = fresh.length === 1 ? fresh[0] : null;
    // 跳到事项所在的项目 space：联络员和 leader 都在那里。
    const target = one && findSpace(spaces(), one.it.space ?? one.it.group);
    notify({
      title: one ? `${one.key.startsWith("due|") ? "到期" : "需要你处理"}：${one.it.title}` : `${fresh.length} 项事项需要你看一下`,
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
      // check 不带 view 加载，只会渲染侧栏：用样例把三种身份都构建一遍，写错的 builder 方法在 check 时就会报出来。
      const saved = this.text;
      this.text = SAMPLE;
      renderProjects(this, t); this.renderPanel(t); this.renderQuick(t);
      // 再把检视台里只在点击后才出现的部分（▶ 的选择区、打回输入框）也构建一遍。
      const it = parse(SAMPLE).find((x) => x.flags.includes("待验收"));
      const saved2 = [this.selected, this.picking, this.rejecting, this.commenting];
      this.selected = keyOf(it); this.picking = `${it.line}|${it.nth}`; this.rejecting = keyOf(it); this.commenting = keyOf(it);
      renderProjects(this, t); this.renderPanel(t);
      [this.selected, this.picking, this.rejecting, this.commenting] = saved2;
      this.text = saved;
    }
    if (this.loadError) return div().p(16).text_color(t.blocked).child(`无法加载事项：${this.loadError}`);
    if (!checking() && !this.ready) return div().p(16).text_color(t.dim).child("正在读取事项…");
    this.refreshAges(cx);
    if (this.overlay) return this.renderQuick(t);
    if (this.board) return renderProjects(this, t);
    if (!this.isPanel) return div().p(16).text_color(t.dim).child("不认识的视图");
    return this.renderPanel(t);
  }

  // agent 的状态一变，就向 hc 取一次它的 status_ms（最近一次状态变化时间），用来显示“停了多久”。
  refreshAges(cx) {
    if (checking() || this.overlay) return;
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
  age(addr) {
    const ms = this.ages.get(addr)?.ms;
    if (!ms) return { text: "", min: 0 };
    const min = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    return { min, text: min < 1 ? "刚刚" : min < 60 ? `${min} 分钟` : min < 1440 ? `${Math.floor(min / 60)} 小时` : `${Math.floor(min / 1440)} 天` };
  }

  // 按稳定 key 从最新内容里找事项（按钮回调用它，不用点击那一刻存下的旧行）。
  byKey(text, key) { return parse(text).find((x) => keyOf(x) === key) ?? null; }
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

  // 评论：记成“用户评论（日期，待处理）”，再通知这条事项的 leader 处理；leader 用 bin/comment.js done 标记已处理并回复。
  comment(cx) {
    const key = this.commenting;
    const note = this.cmt.value().trim().replace(/\s*\n\s*/g, " ");
    if (!key || !note) return;
    const it = this.byKey(this.text, key);
    if (!it) { notify({ title: "找不到这条事项", body: "它可能刚被改名或删掉了，评论没有发出（还留在输入框里）", level: "warning" }); return; }
    const date = ymd(new Date());
    this.edit(cx, (s) => { const cur = this.byKey(s, key); return cur ? addComment(s, cur.line, cur.nth, date, note) : s; }, (cx) => {
      this.cmt.set_value("");
      this.commenting = null;
      this.notifyOwner(cx, it, `用户评论了「${it.title}」：${note}。已记在 todo.md 这条事项下（用户评论（${date}，待处理））。请处理：需要的话改事项、调整派发，或者走 #介入 请用户再定；处理完运行 bun "${this.dir}/bin/comment.js" done "<这条事项现在的整行>" "<一句话回复>"，用户会在面板上看到已处理和你的回复。`);
    });
  }

  // leader 回复了用户评论：弹一次通知。单独长期去重，不随每天的提醒记录重置；第一次运行只记下已有的回复，不补弹。
  notifyReplies(items) {
    const raw = localStorage.getItem("replies");
    const seen = new Set(JSON.parse(raw ?? "[]"));
    const fresh = items.flatMap((it) => it.thread.filter((x) => x.kind === "回复")
      .map((x) => ({ it, key: `${it.title}|${x.meta}|${x.text}`, text: x.text }))).filter((x) => !seen.has(x.key));
    if (!fresh.length) return;
    localStorage.setItem("replies", JSON.stringify([...seen, ...fresh.map((x) => x.key)].slice(-300)));
    if (raw === null) return;
    const one = fresh.length === 1 ? fresh[0] : null;
    const target = one && findSpace(spaces(), one.it.space ?? one.it.group);
    notify({
      title: one ? `你的评论有回复了：${one.it.title}` : `${fresh.length} 条评论有回复了`,
      body: fresh.map((x) => `${x.it.title}：${x.text}`).join("\n"),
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
        .child(div().flex_1().text_size(15).font_semibold().child("新建事项"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(this.field(t))
      .child(div().text_size(11.5).text_color(t.dim)
        .child(`回车保存${sp ? ` · 关联 space:${sp.name}` : ""} · @年-月-日 设截止`));
  }

  renderPanel(t) {
    const all = parse(this.text);
    const open = all.filter((it) => !it.done).length;
    const keep = FILTERS.find(([k]) => k === this.filter)?.[2] ?? (() => true);
    const items = all.filter((it) => keep(it, this.today));
    const ctx = { spaces: spaces(), agents: new Map(agents().map((a) => [a.address, a])) };
    return v_flex().id(MOD_NAME).size_full().bg(t.chrome)
      .on_key_down((e, cx) => { // Esc 把键盘还给 Herdr
        if (e.key === "escape" && this.typing) { this.input.blur(); cx.stop_propagation(); }
      }).text_color(t.foreground).text_size(13)
      .child(h_flex().px(14).pt(12).pb(8).items_center()
        .child(div().flex_1().font_semibold().child("事项"))
        .child(div().text_size(11.5).text_color(t.dim).child(`${open} 项未完成`))
        .child(div().id("open-board").ml(8).px(6).rounded(4).text_size(11.5).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("在新 tab 里打开项目进展")
          .on_click(() => {
            // 当前 space 里已经有项目进展 tab 就切过去，不再每点一次新开一个。
            const tab = currentSpace()?.tabs.find((x) => x.name === PROJECTS_TAB.name);
            run(tab ? "tab.select" : "tab.new", tab ? { id: tab.id } : PROJECTS_TAB);
          }).child("进展")))
      .when(this.config?.configured === false, (el) => el.child(
        div().px(10).pb(6).text_color(t.dim).child("未配置，正在使用默认设置")))
      .child(div().px(10).pb(8).child(this.field(t)))
      .child(h_flex().px(10).pb(6).gap(4).children(FILTERS.map(([k, label, f]) => {
        const on = k === this.filter;
        const n = all.filter((it) => f(it, this.today)).length;
        return div().id(`f-${k}`).px(8).py(3).rounded(6).text_size(12).cursor_pointer()
          .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(on ? t.selected : t.hover))
          .on_click((_e, cx) => { this.filter = k; localStorage.setItem("filter", k); cx.notify(); })
          .child(k === "all" ? label : `${label} ${n}`);
      })).child(div().flex_1())
        .child(div().id("group").px(8).py(3).rounded(6).text_size(12).cursor_pointer()
          .bg(this.grouped ? t.selected : t.chrome).text_color(this.grouped ? t.foreground : t.muted)
          .hover((s) => s.bg(this.grouped ? t.selected : t.hover)).tooltip("按 space 分组")
          .on_click((_e, cx) => { this.grouped = !this.grouped; localStorage.setItem("grouped", this.grouped ? "1" : "0"); cx.notify(); })
          .child("分组")))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(10)
        .children(this.grouped ? this.groups(t, items, ctx) : items.map((it, i) => this.row(t, it, i, ctx)))
        .when(items.length === 0, (el) => el.child(
          div().px(8).py(12).text_color(t.dim).child(this.text === null ? "还没有 todo.md，新增一条就会创建" : "没有事项"))));
  }

  // 按 group（顶层事项的 space）分组：当前 space 在最前，其余按 Spaces 列表顺序，找不到的 space 随后，未关联的最后。
  groups(t, items, ctx) {
    const rankOf = new Map(ctx.spaces.map((s, i) => [slug(s.name), s.active ? -1 : i]));
    const rank = (k) => (k === null ? Infinity : rankOf.get(k) ?? 1e6);
    const byKey = new Map();
    items.forEach((it, i) => byKey.set(it.group, [...(byKey.get(it.group) ?? []), [it, i]]));
    const keys = [...byKey.keys()].sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)));
    return keys.flatMap((k) => {
      const rows = byKey.get(k);
      const sp = k && findSpace(ctx.spaces, k);
      const open = rows.filter(([it]) => !it.done).length;
      const header = h_flex().id(`g-${k ?? "-"}`).mx(2).mt(8).px(6).py(3).gap(6).items_center().rounded(4).text_size(11.5)
        .child(div().font_semibold().text_color(sp?.active ? t.accent : sp ? t.muted : t.dim).child(k ?? "未关联 space"))
        .when(Boolean(sp?.active), (el) => el.child(div().text_color(t.dim).child("当前")))
        .when(Boolean(k) && !sp, (el) => el.child(div().text_color(t.dim).child("找不到")))
        .child(div().flex_1())
        .child(div().text_color(t.dim).child(open ? `${open} 未完成` : "全部完成"))
        .when(Boolean(sp), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("切到这个 space")
          .on_click(() => run("space.select", { id: sp.id })));
      return [header, ...rows.map(([it, i]) => this.row(t, it, i, ctx))];
    });
  }

  chip(t, id, text, color) {
    return div().id(id).px(6).rounded(4).text_size(11).bg(t.raised).text_color(color).child(text);
  }

  // ▶ 展开的选择区：开新会话 / 发给已有会话继续推进 / 只关联（写 agent:，不发消息）。
  // 已有会话取事项所在 space 里的 agent，没有 space 就取当前 space；原会话排第一。
  picker(t, it, i, ctx) {
    const space = it.space ?? it.group ?? (currentSpace() && slug(currentSpace().name));
    const sessions = [...ctx.agents.values()]
      .filter((a) => slug(a.space_name) === space)
      .sort((a, b) => (b.address === it.agent) - (a.address === it.agent));
    const label = (a) => `${a.address} ${a.app ?? ""}${a.address === it.agent ? " 原会话" : ""}`;
    const machine = findSpace(ctx.spaces, space)?.machine ?? this.localMachine;
    const available = installedAgents(this.agentCache, machine, this.config?.policy.defaultAgent);
    const line = (title, chips) => h_flex().gap(4).items_center().flex_wrap()
      .child(div().w(42).flex_shrink_0().text_size(11).text_color(t.dim).child(title)).children(chips);
    const pick = (id, text, tip, f) => this.chip(t, id, text, t.foreground).cursor_pointer()
      .hover((s) => s.bg(t.selected)).tooltip(tip).on_click(f);
    return v_flex().gap(3)
      .child(line("新会话", available.length ? available.map((a) =>
        pick(`new-${i}-${a.key}`, a.name, `新开 ${a.name} 会话来做`, (_e, cx) => this.dispatch(cx, it, { agent: a.key })))
        : [div().text_color(t.dim).child("暂无可用 agent")]))
      .when(sessions.length > 0, (el) => el
        // 只能发回原会话继续推进；换别的会话用“只关联”，或者开新会话。
        .when(Boolean(it.agent && ctx.agents.get(it.agent)), (el) => el.child(line("继续", [
          pick(`to-${i}`, `${label(ctx.agents.get(it.agent))}`, `把事项发回 ${it.agent} 继续推进`,
            (_e, cx) => this.dispatch(cx, it, { to: it.agent }))])))
        .child(line("只关联", sessions.map((a) =>
          pick(`ln-${i}-${a.address}`, label(a), `只记下由 ${a.address} 负责，不发消息`, (_e, cx) => {
            this.picking = null;
            this.edit(cx, (s) => setAgent(s, it.line, it.nth, a.address));
          })))));
  }

  // 一条事项的公共信息，侧栏行和看板卡片共用。
  info(t, it, ctx) {
    const due = it.due && dueLabel(it.due, this.today);
    const key = `${it.line}|${it.nth}`;
    const f = {
      key, due,
      space: it.space ?? it.group,
      dueColor: it.done ? t.dim : due?.level === "overdue" ? t.blocked : due?.level === "today" ? t.working : t.muted,
      sp: it.space && findSpace(ctx.spaces, it.space),
      ag: it.agent && ctx.agents.get(it.agent),
      agAge: it.agent ? this.age(it.agent) : { text: "", min: 0 },
      busy: this.busy.has(key),
      picking: this.picking === key,
      // 待验收的默认展开：结论和报告路径直接可见。
      expanded: this.open.has(key) || (it.flags.includes("待验收") && !it.done),
      // 能派发：未完成、没在确认中。已经有 agent 时也能点，用来在原会话里继续推进或换人。
      canDispatch: !it.done && !it.flags.includes("待确认"),
    };
    f.stale = Boolean(f.ag) && !it.done && f.ag.status !== "working" && f.ag.status !== "blocked" && f.agAge.min >= 120;
    return f;
  }

  checkbox(t, it, i, f) {
    return div().id(`chk-${i}`).mt(2).w(14).h(14).flex_shrink_0().rounded_full().border_1().cursor_pointer()
      .border_color(it.done ? t.accent : f.due?.level === "overdue" ? t.blocked : t.input)
      .bg(it.done ? t.accent : t.chrome)
      .on_click((_e, cx) => this.edit(cx, (s) => toggle(s, it.line, it.nth, ymd(new Date()))));
  }

  toggleOpen(cx, key) { this.open.has(key) ? this.open.delete(key) : this.open.add(key); cx.notify(); }

  // 详情（折叠成一行，点击展开）和展开后的 prompt。
  body(t, it, i, f) {
    return [
      it.detail && div().id(`dt-${i}`).text_size(12).text_color(t.muted).cursor_pointer()
        .when(!f.expanded, (el) => el.truncate()).tooltip(f.expanded ? "收起" : "展开")
        .on_click((_e, cx) => this.toggleOpen(cx, f.key))
        .child(f.expanded ? it.detail : it.detail.replace(/\n/g, " ")),
      // 给 agent 的 prompt：左边一条竖线和详情区分开。派发时发的就是它。
      f.expanded && it.prompt && div().id(`pr-${i}`).ml(2).pl(8).border_l_2().border_color(t.border)
        .text_size(12).text_color(t.muted).child(it.prompt),
    ].filter(Boolean);
  }

  // 标签行：状态标签、普通标签、prompt、确认、agent 状态、space。没有内容时返回 null。
  chips(t, it, i, ctx, f, showSpace) {
    const flagColor = { 待确认: t.working, 介入: t.blocked, 待验收: t.done };
    if (!(showSpace || it.agent || it.flags.length || it.tags.length || it.prompt || it.comments.some((c) => !c.done))) return null;
    return h_flex().gap(4).flex_wrap()
      .children(it.flags.map((g) => this.chip(t, `fl-${i}-${g}`, `#${g}`, flagColor[g])))
      .children(it.tags.map((g) => this.chip(t, `tg-${i}-${g}`, `#${g}`, t.dim)))
      .when(it.comments.some((c) => !c.done), (el) => el.child(
        this.chip(t, `cp-${i}`, `💬 ${it.comments.filter((c) => !c.done).length} 待处理`, t.working).tooltip("评论还没被 agent 处理")))
      .when(Boolean(it.prompt), (el) => el.child(
        this.chip(t, `pc-${i}`, f.expanded ? "prompt ▾" : "prompt ▸", t.muted).cursor_pointer()
          .hover((s) => s.bg(t.selected)).tooltip(f.expanded ? "收起" : "看派发时发给 agent 的 prompt")
          .on_click((_e, cx) => this.toggleOpen(cx, f.key))))
      .when(it.flags.includes("待验收") && !it.done, (el) => el
        .child(this.chip(t, `acc-${i}`, "通过", t.done).cursor_pointer().hover((s) => s.bg(t.selected))
          .tooltip("勾掉，并请负责会话收尾").on_click((_e, cx) => this.accept(cx, it)))
        .child(this.chip(t, `rej-${i}`, this.isRejecting(it) ? "取消打回" : "打回", t.blocked).cursor_pointer()
          .hover((s) => s.bg(t.selected)).tooltip("写一句意见，发回原会话继续")
          .on_click((_e, cx) => {
            this.rejecting = this.isRejecting(it) ? null : keyOf(it);
            if (this.rejecting) this.note.focus();
            cx.notify();
          })))
      .when(it.flags.includes("待确认") && !it.done, (el) => el.child(
        this.chip(t, `ok-${i}`, "确认", t.accent).cursor_pointer().hover((s) => s.bg(t.selected))
          .tooltip("去掉 #待确认，允许派发").on_click((_e, cx) => this.confirm(cx, it))))
      .when(Boolean(it.agent), (el) => el.child(
        // 点击跳到那个 agent；已结束的灰显。
        this.chip(t, `ag-${i}`, `● ${it.agent}${f.ag?.app ? ` ${f.ag.app}` : ""} ${f.ag ? STATUS[f.ag.status] ?? f.ag.status : "已结束"}${f.agAge.text ? ` · ${f.agAge.text}` : ""}`,
          // 没在工作、也没卡住，停了超过 2 小时：标黄提醒停滞。
          !f.ag ? t.dim : f.stale ? t.working : t[f.ag.status] ?? t.muted)
          .when(Boolean(f.ag), (el) => el.cursor_pointer().hover((s) => s.bg(t.selected))
            .tooltip("切到这个 agent").on_click(() => run("agent.focus", { terminal: it.agent })))))
      .when(showSpace, (el) => el.child(
        // 找得到的 space 可点击跳转；已删除或改名的灰显、不可点。
        this.chip(t, `sp-${i}`, it.space, f.sp?.active ? t.accent : f.sp ? t.muted : t.dim)
          .when(Boolean(f.sp), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground))
            .tooltip("切到这个 space").on_click(() => run("space.select", { id: f.sp.id })))
          .when(!f.sp, (el) => el.tooltip("找不到这个 space"))));
  }

  goButton(t, i, f) {
    return div().id(`go-${i}`).flex_shrink_0().px(2).text_size(11.5).text_color(f.busy ? t.dim : f.picking ? t.accent : t.muted)
      .when(!f.busy, (el) => el.cursor_pointer().hover((s) => s.text_color(t.accent))
        .tooltip(f.picking ? "收起" : "交给 agent")
        .on_click((_e, cx) => {
          this.picking = f.picking ? null : f.key;
          if (this.picking) {
            const space = f.space ? findSpace(spaces(), f.space) : currentSpace();
            cx.spawn(async (cx) => this.refreshAgents(cx, space?.machine ?? null));
          }
          cx.notify();
        }))
      .child(f.busy ? "…" : "▶");
  }

  row(t, it, i, ctx) {
    const f = this.info(t, it, ctx);
    // 分组时，和组同一个 space 的标签不重复显示。
    const chips = this.chips(t, it, i, ctx, f, Boolean(it.space) && !(this.grouped && it.space === it.group));
    return h_flex().id(`item-${i}`).gap(8).pl(8 + it.indent * 7).pr(8).py(6).rounded(6).items_start()
      .hover((s) => s.bg(t.hover))
      .child(this.checkbox(t, it, i, f))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_color(it.done ? t.dim : t.foreground).when(it.done, (el) => el.line_through()).child(it.title))
        .children(this.body(t, it, i, f))
        .when(f.picking, (el) => el.child(this.picker(t, it, i, ctx)))
        .when(Boolean(chips), (el) => el.child(chips))
        .when(this.isRejecting(it), (el) => el.child(this.noteField(t)))
        .when(this.isCommenting(it), (el) => el.child(this.commentField(t))))
      .when(Boolean(f.due), (el) => el.child(
        div().flex_shrink_0().pt(1).text_size(11.5).text_color(f.dueColor).child(f.due.text)))
      .child(div().id(`cm-${i}`).flex_shrink_0().px(2).text_size(11.5).cursor_pointer()
        .text_color(this.isCommenting(it) ? t.accent : t.dim).hover((s) => s.text_color(t.accent))
        .tooltip("评论：发给负责的 agent 处理").on_click((_e, cx) => this.toggleComment(cx, it)).child("💬"))
      .when(f.canDispatch, (el) => el.child(this.goButton(t, i, f)))
      .child(div().id(`del-${i}`).flex_shrink_0().px(4).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.blocked)).tooltip(it.indent === 0 ? "删除（连同子事项）" : "删除")
        .on_click((_e, cx) => this.edit(cx, (s) => remove(s, it.line, it.nth)))
        .child("×"));
  }
}
