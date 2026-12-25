export const protocol = {
  zh: {
    attachment: "附图",
    tags: { approval: "待确认", intervention: "介入", acceptance: "待验收", research: "调研", hub: "hub" },
    kinds: { decision: "决定", feedback: "验收意见", comment: "用户评论", question: "询问", reply: "回复", report: "汇报", status: "现状" },
    roles: { pending: "待处理", resolved: "已处理", user: "用户", leader: "leader" },
    events: {
      confirm: "用户在面板确认了",
      accept: "用户验收通过",
      reject: "用户打回了",
      decision: "用户拍板了",
      comment: "用户评论了",
    },
    open: "（", close: "）", comma: "，", colon: "：",
  },
  en: {
    attachment: "Attachment",
    tags: { approval: "to-confirm", intervention: "needs-you", acceptance: "to-accept", research: "survey", hub: "hub" },
    kinds: { decision: "Decision", feedback: "Review feedback", comment: "User comment", question: "Question", reply: "Reply", report: "Report", status: "Status" },
    roles: { pending: "pending", resolved: "resolved", user: "user", leader: "leader" },
    events: {
      confirm: "The user confirmed",
      accept: "The user accepted",
      reject: "The user sent back",
      decision: "The user decided on",
      comment: "The user commented on",
    },
    open: " (", close: ")", comma: ", ", colon: ": ",
  },
};

// Keep the original parser's structured values stable. Markdown stays in its source language.
export const { tags, kinds, roles } = protocol.zh;
const tagKeys = new Map(Object.values(protocol).flatMap((p) =>
  Object.entries(p.tags).map(([key, value]) => [value, key])));
export const localTag = (word, lang) => protocol[lang].tags[tagKeys.get(word)] ?? word;

function promptHeading(lang, kind, date, role) {
  const p = protocol[lang];
  const meta = role ? date + p.comma + (p.roles[role] ?? role) : date;
  return p.kinds[kind] + p.open + meta + p.close;
}

export function promptLine(lang, kind, date, text, role) {
  return promptHeading(lang, kind, date, role) + protocol[lang].colon + text;
}

export function attachmentLine(lang, { date, source, caption, path }) {
  const p = protocol[lang];
  return p.attachment + p.open + date + p.comma + source + p.close + p.colon + caption + " · " + path;
}

export function attachmentFields(line) {
  for (const p of Object.values(protocol)) {
    const prefix = p.attachment + p.open;
    if (!line.startsWith(prefix)) continue;
    const end = line.indexOf(p.close + p.colon, prefix.length);
    const split = line.lastIndexOf(" · ");
    if (end < 0 || split < end + p.close.length + p.colon.length) continue;
    const meta = line.slice(prefix.length, end);
    const date = meta.slice(0, 10);
    const source = meta.slice(10 + p.comma.length);
    const path = line.slice(split + 3);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !meta.startsWith(p.comma, 10) || !source) continue;
    return { date, source, caption: line.slice(end + p.close.length + p.colon.length, split), path };
  }
  return null;
}

export function attachmentEntry(line) {
  const entry = attachmentFields(line);
  if (!entry) return null;
  const { path } = entry;
  if (/[\\:]/.test(path) || path.split("/").some(part => !part || part === ".." || part === ".") ||
      !/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) return null;
  return entry;
}

function translateMeta(meta, from, to) {
  if (from === to) return meta;
  const [date, ...rest] = meta.split(from.comma);
  return [date, ...rest.map((part) => {
    const key = Object.keys(from.roles).find((k) => from.roles[k] === part);
    return key ? to.roles[key] : part;
  })].join(to.comma);
}

export function threadEntry(line) {
  for (const p of Object.values(protocol)) {
    const start = line.indexOf(p.open);
    if (start < 0) continue;
    const kind = Object.keys(kinds).find((k) => line.slice(0, start) === p.kinds[k]);
    const end = line.indexOf(p.close, start + p.open.length);
    if (!kind || end < 0 || !line.startsWith(p.colon.trimEnd(), end + p.close.length)) continue;
    const separator = line.startsWith(p.colon, end + p.close.length) ? p.colon : p.colon.trimEnd();
    // 现状和汇报是新格式，必须带完整日期，免得把 "Status (blocked): …" 这类旧正文当成记录。
    if ((kind === "status" || kind === "report") && !/^\d{4}-\d{2}-\d{2}/.test(line.slice(start + p.open.length))) continue;
    return {
      kind: kinds[kind],
      meta: translateMeta(line.slice(start + p.open.length, end), p, protocol.zh),
      text: line.slice(end + p.close.length + separator.length),
    };
  }
  return null;
}

export function threadHeading(entry, lang) {
  const key = Object.keys(kinds).find((k) => kinds[k] === entry.kind);
  return { kind: protocol[lang].kinds[key], meta: translateMeta(entry.meta, protocol.zh, protocol[lang]) };
}

function guideSection(lang, file, section) {
  return lang === "zh" ? `见「${file}」中的“${section}”。` : `See “${section}” in \`${file}\`.`;
}

export function wakeMessages(lang, leaderGuide, commentTool) {
  const { events, tags } = protocol[lang];
  const see = (section) => guideSection(lang, leaderGuide, section);
  if (lang === "zh") return {
    confirm: (title) => `${events.confirm}：「${title}」。请重读事项并核对确认标签。${see("确认与派发")}`,
    accept: (title) => `${events.accept}：「${title}」。核对勾选状态，收尾后向用户汇报。${see("验收收尾")}`,
    acceptMany: (titles) => `${events.accept} ${titles.length} 项，请逐条核对勾选状态并收尾，全部处理完后汇总向用户汇报一次：${titles.map((t) => `「${t}」`).join("、")}。${see("验收收尾")}`,
    reject: (title, note, reason) => `${events.reject}「${title}」，意见：${note}。${reason}。请重读已保存的意见。${see("打回后续办")}`,
    decision: (title, note) => `${events.decision}「${title}」：${note}。请核对事项中的决定及 #${tags.intervention} 的状态。${see("用户拍板")}`,
    comment: (title, note, date, bin, nth, project) => `${events.comment}「${title}」：${note}。请处理${promptHeading(lang, "comment", date, "pending")}，${commentTool ? `再调用 ${commentTool} 工具` : `再运行 bun "${bin}/comment.js" done "<事项当前整行>" --space '${project.replaceAll("'", "'\\''")}'${nth ? ` --nth ${nth}` : ""} "<一句话回复>"`}。${see("处理评论")}`,
  };
  return {
    confirm: (title) => `${events.confirm} “${title}” in the panel. Reread the item and check its approval tag. ${see("Confirmation and dispatch")}`,
    accept: (title) => `${events.accept} “${title}”. Verify the checked item and report after wrap-up. ${see("Acceptance and cleanup")}`,
    acceptMany: (titles) => `${events.accept} ${titles.length} ${titles.length === 1 ? "item" : "items"}. Verify and wrap up each checked item, then send the user one combined report: ${titles.map((t) => `“${t}”`).join(", ")}. ${see("Acceptance and cleanup")}`,
    reject: (title, note, reason) => `${events.reject} “${title}” for changes: ${note}. ${reason}. Reread the saved feedback. ${see("Requested changes")}`,
    decision: (title, note) => `${events.decision} “${title}”: ${note}. Check the recorded decision and the #${tags.intervention} tag. ${see("User decisions")}`,
    comment: (title, note, date, bin, nth, project) => `${events.comment} “${title}”: ${note}. Address the pending comment (${date}), ${commentTool ? `then call the ${commentTool} tool` : `then run bun "${bin}/comment.js" done "<current full item line>" --space '${project.replaceAll("'", "'\\''")}'${nth ? ` --nth ${nth}` : ""} "<one-sentence reply>"`}. ${see("Handling comments")}`,
  };
}

export const ui = {
  zh: {
    tasks: "Docket",
    newTask: "新建事项",
    projects: "项目进展",
    tree: "事项树实验",
    mapTitle: "事项脑图",
    mapOverview: "全局总览", mapAddInbox: "新增到未归属 space",
    mapSession: "关联会话", mapDispatch: "派发任务", mapAsk: "询问", mapSend: "发送", mapQuestion: "输入问题，回车发送",
    mapSessionState: "会话状态", mapStateAge: age => "当前状态已持续 " + age,
    sessionStatus: state => "会话 · " + state, hideDone: "不显示已完成",
    mapSent: addr => "已发给 " + addr, mapSentNoLog: addr => "已发给 " + addr + "，问答记录写入失败，请勿重复发送",
    mapOwner: "创建负责事项", mapOwnerTitle: title => "统筹" + title,
    mapOwnerNote: "在原项目新增一条独立事项，用于关联负责会话。已有子项保持原归属。",
    mapOwnerTask: "汇总本分组进度与阻碍，保留原有负责人、审批和暂停约束。未经确认不恢复暂停任务。",
    mapInboxTarget: name => "新建会话会把所属整支移至 " + name,
    mapNoParent: "本项目没有可接收汇报的上级会话，此次派发无上级。",
    reportSelf: "汇报上级不能是当前执行会话，请核对事项和会话层级。",
    reportPending: (to, reason) => `未能汇报给直接上级 ${to}，请保留内容，待其可用后重试，不越级转发。${reason}`,
    mapUnlinked: "尚未关联会话", mapDetails: "事项详情", mapNoSessions: "当前项目暂无可关联的会话",
    treeHint: "单击查看详情和会话    ·    拖动拆分    ·    双击改名    ·    Tab 新增子项",
    mapDemo: "练习图", mapTemporary: "仅供练习，不写入项目",
    mapFit: "适应画布", mapFold: "收起分支", mapExpandLevel: "展开一层", mapExpand: "全部展开",
    mapCancel: "取消", mapSave: "保存", mapRename: "改名", mapReopen: "重新打开",
    mapBusy: "事项已更新，请重新选择后再操作", mapInvalid: "请只输入标题，并检查原事项是否有重复标记",
    mapBroken: "请检查 Markdown 层级，每级缩进两个空格，子项之间不要插入标题", mapMissing: "项目文件已移走，请切换项目",
    mapDrop: "拖到同一项目的事项下拆分，拖到左侧根节点上提升为原项目顶层",
    mapProject: "切换项目", mapToggle: "展开或收起分支",
    treeInput: "输入事项标题，回车保存",
    treeAddTop: "新增顶层事项",
    treeAddChild: "新增子项",
    treeChildOf: (title) => `拆分到「${title}」下面`,
    treeMoveUp: "上移",
    treeMoveDown: "下移",
    treeIndent: "缩进为子项",
    treeOutdent: "提升一级",
    treeCount: (total, done) => `${total} 项 · ${done} 项完成`,
    treeEmpty: "这个项目还没有事项。",
    progress: "进展",
    today: "今天",
    tomorrow: "明天",
    tabs: { pending: "待处理", recent: "最近", project: "项目" },
    done: "已完成",
    working: "工作中",
    blocked: "等你处理",
    finished: "本轮完成",
    idle: "空闲",
    ended: "已结束",
    stopped: "停了",
    error: "出错",
    addPlaceholder: "新增事项，回车保存（@年-月-日 设截止）",
    rejectPlaceholder: "打回意见，回车发回原会话",
    commentPlaceholder: "写评论，回车发给负责的 agent 处理",
    watchError: "无法监听事项目录",
    cacheError: "刷新 agent 列表失败",
    writeError: "事项文件没写进去",
    fileBusy: "文件正被别处修改，请再试一次",
    dispatchError: "没派出去",
    dispatchWarning: "已派发，但有提示",
    notifyError: "没能通知负责会话",
    missingItem: "找不到这条事项",
    rejectLost: "它可能刚被改名或删掉了，意见没有发出（还留在输入框里）",
    commentLost: "它可能刚被改名或删掉了，评论没有发出（还留在输入框里）",
    originalEnded: "原会话已经结束",
    unknownView: "不认识的视图",
    now: "刚刚",
    openBoard: "在新 tab 里打开项目进展",
    unconfigured: "未配置",
    setupPrompt: (dir) => `请按 ${dir}/SETUP.zh-CN.md 帮我配置 docket。`,
    renderNeeded: "skill 需要重新渲染",
    clickToCopy: "点击复制",
    firstTask: "还没有事项文件，新增一条就会创建",
    empty: "没有事项",
    noSpace: "未关联 space",
    current: "当前",
    missing: "找不到",
    allDone: "全部完成",
    switchSpace: "切到这个 space",
    originalSession: " 原会话",
    newSession: "新会话",
    noAgents: "暂无可用 agent",
    resume: "继续",
    linkOnly: "只关联",
    collapse: "收起",
    expand: "展开",
    commentPendingTip: "评论还没被 agent 处理",
    accept: "通过",
    acceptTip: "勾掉，并请负责会话收尾",
    acceptAll: (n) => `全部通过 ${n}`,
    acceptAllConfirm: (n) => `确认通过 ${n} 项`,
    acceptAllTip: "勾掉本项目所有待验收事项，几秒内再点一次才执行",
    acceptStale: (n) => `${n} 项在确认前有变动，没有勾选，请重新确认`,
    cancelReturn: "取消打回",
    requestChanges: "打回",
    rejectTip: "写一句意见，发回原会话继续",
    approve: "确认",
    switchAgent: "切到这个 agent",
    resumeSession: "恢复并跳转", resumeError: "未能恢复并跳转",
    resumeMissing: addr => `找不到 ${addr} 的原 Codex 会话标识，无法恢复。`,
    resumeConflict: addr => `会话或负责人冲突，请先核对 ${addr}。`,
    resumeUnverified: addr => `未确认 ${addr} 已恢复原 Codex 对话，请检查该终端。事项关联未变。`,
    missingSpace: "找不到这个 space",
    dispatch: "交给 agent",
    commentTip: "评论：发给负责的 agent 处理",
    deleteTree: "删除（连同子事项）",
    deleteTask: "删除",
    allProjects: "显示全部项目",
    onlyProject: "只看这个项目",
    selectionLost: "选中的事项已经不在了（可能被改名、删掉或归档了）。在左边重新选一条。",
    chooseTask: "在左边点一条事项，这里显示它的详情、依赖和操作。",
    commentButton: "💬 评论",
    childState: "（按子事项）",
    details: "详情",
    status: "现状",
    noStatus: "还没有现状",
    process: "详细过程",
    attachments: "附图",
    openImage: "打开原图",
    attachCommand: (script, space) => `bun ${script} "<事项当前整行>" --space ${space} [--nth N] "<图片路径>" ["说明"]`,
    instructions: "给 agent 的 prompt",
    escape: "Esc",
    liaison: "联络员",
    noDecisions: (tag) => `没有待拍板的 ${tag} 事项。`,
    needsLiaison: (tag) => `未配置联络员。请给事项标记 ${tag}，面板会提醒用户`,
    panelNotifies: (tag) => `未配置联络员。事项已标记 ${tag}，面板会提醒用户。`,
    archive: "归档",
    cacheMissing: "缺少 agents.json。请打开一次面板以刷新 agent 列表。可用的 key：无",
    configRead: (path, err) => `读取 ${path} 失败：${err}`,
    notesFileAbsolute: "policy.notesFile 必须是绝对路径。",
    readNotes: (path) => `同时阅读 \`${path}\`。`,
    noKeys: "无",
    unavailableAgent: (machine, key, keys) => `机器 ${machine} 上找不到可启动的 agent「${key}」。请打开一次面板以刷新 agent 列表；远程机器请打开对应事项的 ▶ 菜单。可用的 key：${keys}`,
    agentLimit: (key, count, limit) => `agent「${key}」已达并发上限（${count}/${limit}）`,
    commandFailed: (cmd, err) => `${cmd} 失败：${err}`,
    dispatchUsage: "用法：bun bin/dispatch.js \"<事项整行原文>\" [--nth N] [--space NAME] [--agent key] | --to <终端>",
    promptUsage: "不再支持 --prompt：把 prompt 写在事项文件中该事项下面的 \"> \" 引用行，再派发",
    moveTopOnly: "只能移动顶层事项，子事项请手动处理。",
    blockMissing: "未找到这条事项及其顶层父项，请重读收件箱后再派发。",
    moveCopied: (dest, source, reason) => `已复制到 ${dest}，${source} 未删：${reason}`,
    ambiguousLine: (names) => `多个项目有相同的行（${names}），请加 --space 选择。`,
    todoFileRemoved: "0.2.0 起改用 todoDir，请移除 todoFile，见 SETUP。",
    lineMissing: "事项文件里找不到这一行（要整行原文，包括缩进和标记）",
    alreadyDone: "这条已经完成了",
    depMissing: (id) => `id:${id}（找不到）`,
    depsOpen: (list) => `依赖还没完成：${list}。完成后再派发，或者去掉这条的 dep:`,
    sessionGone: (addr, id) => `终端 ${addr}（会话 ID：${id || "未知"}）没有在岗的前台 agent，未发通知`,
    wakeFailed: (addr, id, reason) => `唤醒终端 ${addr}（会话 ID：${id || "未知"}）失败：${reason}`,
    sessionBlocked: (addr) => `会话 ${addr} 正停在对话框上（blocked），先去处理，再发`,
    sessionSpace: (addr) => `找不到会话 ${addr} 所在的 space`,
    assigned: (addr) => `已经有 agent ${addr} 在处理这条（要在原会话里继续，用 --to ${addr}）`,
    spaceRequired: "事项在收件箱，用 --space <项目名> 选择派发项目",
    unknownSpace: (name) => `找不到 space「${name}」。若项目已改名，请同步重命名事项文件和归档目录。`,
    noTerminal: (result) => `tab.new 没返回终端：${result}`,
    labelWarning: (addr, err) => `${addr} 已启动，未能打上 todo.managed=1：${err}`,
    assignWarning: (addr) => `agent ${addr} 已启动，但没能在事项文件里写上 agent:${addr}（这一行变了），请手动补上`,
    noPending: "没有待处理的用户评论。",
    noPendingItem: "这条事项没有待处理的评论",
    states: { done: "完成", review: tags.acceptance, blocked: "卡住", active: "推进中", paused: "停着", waiting: "等待", todo: "未开始" },
    overdue: (days) => `逾期 ${days} 天`,
    minutes: (n) => `${n} 分钟`,
    hours: (n) => `${n} 小时`,
    days: (n) => `${n} 天`,
    originalBlocked: (addr) => `原会话 ${addr} 正停在对话框上`,
    noOwner: (hub) => `项目负责人和 ${hub} 中带 todo.role=hub 的中枢均未在岗`,
    notice: (due, title) => `${due ? "到期" : "需要你处理"}：${title}`,
    noticeCount: (n) => `${n} 项事项需要你看一下`,
    loadError: (error) => `无法加载事项：${error}`,
    replyNotice: (title) => `你的评论有回复了：${title}`,
    replyCount: (n) => `${n} 条评论有回复了`,
    replyBody: (title, note) => `${title}：${note}`,
    quickHint: (space) => `回车保存${space ? ` · 写入 ${space}` : ""} · @年-月-日 设截止`,
    openCount: (n) => `${n} 项未完成`,
    groupOpen: (n) => `${n} 未完成`,
    startAgent: (name) => `新开 ${name} 会话来做`,
    resumeIn: (addr) => `把事项发回 ${addr} 继续推进`,
    linkAgent: (addr) => `只记下由 ${addr} 负责，不发消息`,
    pendingCount: (n) => `💬 ${n} 待处理`,
    confirmTip: (tag) => `去掉 #${tag}，允许派发`,
    completed: (n, total) => `${n}/${total} 完成`,
    doneCount: (n) => `已完成 ${n} 件`,
    prerequisites: (met, total) => `前置依赖（${met}/${total} 已完成）`,
    missingId: (id) => `? 找不到 id:${id}`,
    dependents: (n) => `被它卡住的（直接 ${n} 项）`,
    subtasks: (n, total) => `子事项（${n}/${total} 完成）`,
    mustReview: (tag) => `只有未完成且带 #${tag} 的事项可以通过或打回`,
    mustConfirm: (tag) => `只有带 #${tag} 的事项可以确认`,
    selfReview: (cmd, reason) => `${cmd === "accept" ? "自主验收通过" : "自主确认可推进"}。${reason}`,
    selfReviewReason: "自主处理须记录负责会话和验证依据",
    selfReviewHeld: "事项仍待确认或待用户拍板，请先处理保留的人工决定",
    selfReviewChildren: "仍有未完成子事项，不能自主验收父事项",
    selfReviewDeps: "仍有未完成或缺失的前置依赖，不能自主验收",
    mustDecide: (tag) => `这条不带 #${tag}`,
    dispatchHeld: (tag) => `这条带 #${tag}，用户确认（去掉标签）之后才能派发`,
    roleMissing: (space, role) => `${space} 没有在岗的 ${role} 会话${role === "liaison" ? "，请用 start-liaison 启动联络员" : ""}`,
    missingLiaison: (space, tag) => `${space} 没有在岗的联络员（bun bin/decide.js start-liaison <space> 可以启动一个）。事项已经是 #${tag}，面板会提醒用户`,
    liaisonTask: (space, script, token, tag, role) => `你是 ${space} 项目的联络员。请先读 ${role}，用 bun "${script}" list --space "${token}" 查看本项目的 #${tag} 事项，向用户说明背景、选项和建议。用户决定后，用同一脚本的 answer 命令写回事项。`,
    askLiaison: (title, script, token, guide) => `新的待拍板事项：「${title}」。请用 bun "${script}" list --space "${token}" 查看事项。${guideSection("zh", guide, "待拍板事项")}`,
  },
  en: {
    tasks: "Docket",
    newTask: "New task",
    projects: "Project progress",
    tree: "Task tree experiment",
    mapTitle: "Task map",
    mapOverview: "Global overview", mapAddInbox: "Add to unassigned tasks",
    mapSession: "Link session", mapDispatch: "Dispatch", mapAsk: "Ask", mapSend: "Send", mapQuestion: "Enter a question and press Return",
    mapSessionState: "Session status", mapStateAge: age => "Time in this state · " + age,
    sessionStatus: state => "Session · " + state, hideDone: "Hide completed",
    mapSent: addr => "Sent to " + addr, mapSentNoLog: addr => "Sent to " + addr + ". History could not be saved. Avoid resending.",
    mapOwner: "Create coordinator task", mapOwnerTitle: title => "Coordinate " + title,
    mapOwnerNote: "Add a separate task to the source project to link a coordinator. Existing tasks keep their owners.",
    mapOwnerTask: "Summarize progress and blockers. Preserve existing assignments and approval requirements. Keep paused tasks on hold.",
    mapInboxTarget: name => "A new session moves the entire branch to " + name,
    mapNoParent: "No available parent session in this project. The task has no reporting session.",
    reportSelf: "The reporting parent cannot be the worker itself. Check the task and session hierarchy.",
    reportPending: (to, reason) => `Could not report to direct parent ${to}. Keep the report and retry when it is available. Do not bypass it. ${reason}`,
    mapUnlinked: "No linked session", mapDetails: "Task details", mapNoSessions: "No sessions available in this project",
    treeHint: "Click for details and sessions    ·    Drag to nest    ·    Double-click to rename    ·    Tab to add a child",
    mapDemo: "Practice", mapTemporary: "Practice only · Changes are not saved",
    mapFit: "Fit view", mapFold: "Collapse", mapExpandLevel: "Expand one level", mapExpand: "Expand all",
    mapCancel: "Cancel", mapSave: "Save", mapRename: "Rename", mapReopen: "Reopen",
    mapBusy: "Tasks changed. Please select again.", mapInvalid: "Enter a title only and check the task for duplicate metadata.",
    mapBroken: "Use two spaces per level and keep headings outside task branches.", mapMissing: "The project file was moved. Switch projects.",
    mapDrop: "Drop on a task in the same project to nest it, or on the root to promote it within its original project",
    mapProject: "Switch project", mapToggle: "Expand or collapse branch",
    treeInput: "Enter a task title, then press Enter",
    treeAddTop: "Add top-level task",
    treeAddChild: "Add subtask",
    treeChildOf: (title) => `Split under “${title}”`,
    treeMoveUp: "Move up",
    treeMoveDown: "Move down",
    treeIndent: "Indent as subtask",
    treeOutdent: "Promote one level",
    treeCount: (total, done) => `${total} tasks · ${done} done`,
    treeEmpty: "This project has no tasks yet.",
    progress: "Progress",
    today: "Today",
    tomorrow: "Tomorrow",
    tabs: { pending: "Pending", recent: "Recent", project: "Projects" },
    done: "Done",
    working: "Working",
    blocked: "Needs attention",
    finished: "Done",
    idle: "Idle",
    ended: "Ended",
    stopped: "Stopped",
    error: "Error",
    addPlaceholder: "Add a task, Enter to save (@YYYY-MM-DD sets a due date)",
    rejectPlaceholder: "Request changes, Enter to send back",
    commentPlaceholder: "Write a comment, Enter to send to the owner",
    watchError: "Could not watch the task directory",
    cacheError: "Could not refresh the agent list",
    writeError: "Could not save the task file",
    fileBusy: "The file changed during editing. Try again.",
    dispatchError: "Could not dispatch the task",
    dispatchWarning: "Task dispatched with a warning",
    notifyError: "Could not notify the owner",
    missingItem: "Task not found",
    rejectLost: "The task may have been renamed or deleted. Your feedback is still in the input field.",
    commentLost: "The task may have been renamed or deleted. Your comment is still in the input field.",
    originalEnded: "The original session has ended",
    unknownView: "Unknown view",
    now: "Just now",
    openBoard: "Open project progress in a tab",
    unconfigured: "Not configured",
    setupPrompt: (dir) => `Please configure docket using ${dir}/SETUP.md.`,
    renderNeeded: "Render the skill again",
    clickToCopy: "Click to copy",
    firstTask: "Add the first task to create a task file",
    empty: "No tasks",
    noSpace: "No linked space",
    current: "Current",
    missing: "Not found",
    allDone: "All done",
    switchSpace: "Switch to this space",
    originalSession: " (original)",
    newSession: "New",
    noAgents: "No agents available",
    resume: "Resume",
    linkOnly: "Link only",
    collapse: "Collapse",
    expand: "Expand",
    commentPendingTip: "The agent has outstanding comments",
    accept: "Accept",
    acceptTip: "Mark done and ask the owner to wrap up",
    acceptAll: (n) => `Accept all ${n}`,
    acceptAllConfirm: (n) => `Confirm ${n}`,
    acceptAllTip: "Mark every task awaiting acceptance in this project done. Click again within a few seconds to confirm",
    acceptStale: (n) => `${n} ${n === 1 ? "task" : "tasks"} changed before you confirmed and stayed unchecked. Confirm again`,
    cancelReturn: "Cancel",
    requestChanges: "Request changes",
    rejectTip: "Send feedback to the original session",
    approve: "Confirm",
    switchAgent: "Switch to this agent",
    resumeSession: "Resume and open", resumeError: "Could not resume and open",
    resumeMissing: addr => `No original Codex session ID found for ${addr}.`,
    resumeConflict: addr => `Conflicting session or owner. Check ${addr} first.`,
    resumeUnverified: addr => `Check terminal ${addr}. The original Codex conversation could not be verified. The task link is unchanged.`,
    missingSpace: "Space not found",
    dispatch: "Assign to agent",
    commentTip: "Send a comment to the owner",
    deleteTree: "Delete task and subtasks",
    deleteTask: "Delete",
    allProjects: "Show all projects",
    onlyProject: "Show only this project",
    selectionLost: "The selected task may have been renamed, deleted or archived. Select another task on the left.",
    chooseTask: "Select a task on the left to see details, dependencies and actions.",
    commentButton: "💬 Comment",
    childState: " (from subtasks)",
    details: "Details",
    status: "Status",
    noStatus: "No status yet",
    process: "History",
    attachments: "Attachments",
    openImage: "Open original image",
    attachCommand: (script, space) => `bun ${script} "<current full item line>" --space ${space} [--nth N] "<image path>" ["caption"]`,
    instructions: "Agent prompt",
    escape: "Esc",
    liaison: "Liaison",
    noDecisions: (tag) => `No tasks awaiting a decision (${tag}).`,
    needsLiaison: (tag) => `No liaison is configured. Tag the item ${tag} to alert the user in the panel.`,
    panelNotifies: (tag) => `No liaison is configured. The panel will alert the user about this ${tag} item.`,
    archive: "Archive",
    cacheMissing: "Missing agents.json. Open the panel to refresh the agent list. Available keys: none",
    configRead: (path, err) => `Could not read ${path}: ${err}`,
    notesFileAbsolute: "policy.notesFile must be an absolute path.",
    readNotes: (path) => `Also read \`${path}\`.`,
    noKeys: "none",
    unavailableAgent: (machine, key, keys) => `Cannot launch agent “${key}” on ${machine}. Open the panel to refresh the agent list. For a remote machine, open that task’s ▶ menu. Available keys: ${keys}`,
    agentLimit: (key, count, limit) => `Agent “${key}” reached its concurrency limit (${count}/${limit})`,
    commandFailed: (cmd, err) => `${cmd} failed: ${err}`,
    dispatchUsage: "Usage: bun bin/dispatch.js \"<full item line>\" [--nth N] [--space NAME] [--agent key] | --to <terminal>",
    promptUsage: "Write the prompt on a quoted line under the item in its task file before dispatching. The --prompt option is no longer supported.",
    moveTopOnly: "Only top-level tasks can be moved. Move subtasks manually.",
    blockMissing: "Could not find the item and its top-level block. Reread the inbox before dispatching.",
    moveCopied: (dest, source, reason) => `Copied to ${dest}. The original remains in ${source}: ${reason}`,
    ambiguousLine: (names) => `Multiple projects contain this line (${names}). Select one with --space.`,
    todoFileRemoved: "Since 0.2.0, replace todoFile with todoDir. See SETUP.",
    lineMissing: "Item line not found in the task files. Include the exact indentation and markers.",
    alreadyDone: "This task is already complete",
    depMissing: (id) => `id:${id} (missing)`,
    depsOpen: (list) => `Unfinished dependencies: ${list}. Complete them or remove the dep: field before dispatching.`,
    sessionGone: (addr, id) => `No foreground agent in terminal ${addr} (session ID: ${id || "unknown"}). Nothing was sent.`,
    wakeFailed: (addr, id, reason) => `Could not wake terminal ${addr} (session ID: ${id || "unknown"}): ${reason}`,
    sessionBlocked: (addr) => `Session ${addr} is blocked at a dialog. Handle it before sending.`,
    sessionSpace: (addr) => `Could not find the space for session ${addr}`,
    assigned: (addr) => `Agent ${addr} is already handling this task. Use --to ${addr} to continue the session.`,
    spaceRequired: "This task is in the inbox. Use --space <name> to choose its project.",
    unknownSpace: (name) => `Space “${name}” was not found. If it was renamed, rename its task file and archive directory.`,
    noTerminal: (result) => `tab.new did not return a terminal: ${result}`,
    labelWarning: (addr, err) => `${addr} started, but labeling it todo.managed=1 failed: ${err}`,
    assignWarning: (addr) => `Agent ${addr} started, but the item line changed. Add agent:${addr} to its task file manually.`,
    noPending: "No outstanding user comments.",
    noPendingItem: "This task has no outstanding comments",
    states: { done: "Done", review: "Awaiting review", blocked: "Blocked", active: "In progress", paused: "Paused", waiting: "Waiting", todo: "Not started" },
    overdue: (days) => `${days}d overdue`,
    minutes: (n) => `${n}m`,
    hours: (n) => `${n}h`,
    days: (n) => `${n}d`,
    originalBlocked: (addr) => `The original session ${addr} is blocked`,
    noOwner: (hub) => `No active project owner or hub agent labeled todo.role=hub in ${hub}`,
    notice: (due, title) => `${due ? "Due" : "Needs attention"}: ${title}`,
    noticeCount: (n) => `Tasks needing attention: ${n}`,
    loadError: (error) => `Could not load tasks: ${error}`,
    replyNotice: (title) => `New reply to your comment on ${title}`,
    replyCount: (n) => `New replies to your comments: ${n}`,
    replyBody: (title, note) => `${title}: ${note}`,
    quickHint: (space) => `Enter to save${space ? ` · save to ${space}` : ""} · @YYYY-MM-DD sets a due date`,
    openCount: (n) => `${n} open`,
    groupOpen: (n) => `${n} open`,
    startAgent: (name) => `Start a new ${name} session`,
    resumeIn: (addr) => `Send the task back to ${addr}`,
    linkAgent: (addr) => `Assign to ${addr} without sending a message`,
    pendingCount: (n) => `💬 Pending: ${n}`,
    confirmTip: (tag) => `Remove #${tag} to allow dispatch`,
    completed: (n, total) => `${n}/${total} done`,
    doneCount: (n) => `Completed: ${n}`,
    prerequisites: (met, total) => `Prerequisites (${met}/${total} done)`,
    missingId: (id) => `? Missing id:${id}`,
    dependents: (n) => `Direct dependents (${n})`,
    subtasks: (n, total) => `Subtasks (${n}/${total} done)`,
    mustReview: (tag) => `Only open tasks tagged #${tag} can be accepted or sent back`,
    mustConfirm: (tag) => `Only tasks tagged #${tag} can be confirmed`,
    selfReview: (cmd, reason) => `${cmd === "accept" ? "Accepted by the responsible session" : "Confirmed by the responsible session"}. ${reason}`,
    selfReviewReason: "Self-review requires the responsible session and verification evidence",
    selfReviewHeld: "Resolve the pending approval or user decision before self-review",
    selfReviewChildren: "Complete child tasks before accepting their parent",
    selfReviewDeps: "Complete missing or open prerequisites before self-acceptance",
    mustDecide: (tag) => `This task does not have #${tag}`,
    dispatchHeld: (tag) => `This task has #${tag}. The user must confirm it before dispatch.`,
    roleMissing: (space, role) => `No active ${role} in ${space}.${role === "liaison" ? " Use start-liaison to start one." : ""}`,
    missingLiaison: (space, tag) => `No active liaison in ${space}. Use bun bin/decide.js start-liaison <space> to start one. The panel displays the #${tag} item.`,
    liaisonTask: (space, script, token, tag, role) => `You are the liaison for ${space}. Read ${role} first. Run bun "${script}" list --space "${token}" to review #${tag} items. Explain the context, options and recommendation to the user, then record their decision with the same script's answer command.`,
    askLiaison: (title, script, token, guide) => `A decision is needed on “${title}”. Run bun "${script}" list --space "${token}" to review the item. ${guideSection("en", guide, "Pending decisions")}`,
  },
};

export function dispatchTask(lang, item, to, reportCommand, reportHost, reportTool, attachCommand, childDispatchCommand = null, childSpace = null, context = null, review = null) {
  const { approval, intervention, acceptance } = protocol[lang].tags;
  const zh = lang === "zh", separator = zh ? "。" : ". ";
  const instructions = item.prompt.split("\n").filter(line => !threadEntry(line)).join("\n");
  const history = item.prompt.split("\n").filter(line => threadEntry(line)).join("\n");
  const status = it => it.status ? [it.status.date, it.status.text].filter(Boolean).join(" · ") : it.detail.split("\n")[0];
  const body = [item.title,
    context && (zh ? "来源文件 " : "Task file ") + context.file + "  " + item.line + (item.nth ? "  --nth " + item.nth : ""),
    context?.parents.length && (zh ? "所属层级 " : "Task path ") + [...context.parents.map(it => it.title), item.title].join(" / "),
    context?.parents.map(node => {
      const it = node.owner ?? node;
      return [zh ? "上级背景（仅供参考）" : "Parent context (reference only)", node.title, it.agent && "agent:" + it.agent,
        it.status && status(it), it.detail,
        it.prompt.split("\n").filter(line => !threadEntry(line)).join("\n")].filter(Boolean).join(" · ");
    }).join(separator),
    item.detail && (zh ? "详情 " : "Details ") + item.detail,
    item.status && (zh ? "当前进展 " : "Current progress ") + status(item),
    instructions && (zh ? "执行要求 " : "Instructions ") + instructions,
    history && (zh ? "历史记录（保留已有决定与约束） " : "History (preserve existing decisions and constraints) ") + history,
    context?.dependencies.length && (zh ? "前置依赖 " : "Prerequisites ") + context.dependencies.map(it => {
      const state = !it.title ? (zh ? "未找到" : "missing") : it.done ? (zh ? "已完成" : "done") : (zh ? "未完成" : "open");
      return ["id:" + it.id, it.title, state, it.agent, it.title && status(it)].filter(Boolean).join(" · ");
    }).join(separator),
    context?.children.length && (zh ? "下级事项（仅限本项目，保留负责人、审批和暂停约束）" : "Child tasks (same project only, preserve owners, approvals and holds) ") +
      context.children.map(it => [it.line.trim(), status(it)].filter(Boolean).join(" · ")).join(separator),
  ].filter(Boolean).join(separator).replace(/\s*\n\s*/g, " ");
  const childDispatch = childDispatchCommand && childSpace
    ? lang === "zh"
      ? `执行前先重读项目文件并用 hc ls 核对已有子事项及其负责会话。已有对应子事项就交由该子事项推进，保留原负责人；会话 working 时只跟进和核实进展，不重复派发。需要续推且会话可用时，用 ${childDispatchCommand} "<子事项整行原文>" --space ${childSpace} --to "<原负责会话>"；已绑定但失效时按既有续办或交接规则处理。没有对应子事项时，小范围工作可自行完成，可独立交付的完整任务先写成缩进子事项，写清范围、执行要求与验收条件，再继续派发。仅对未绑定、依赖满足且获准推进的子事项，用 ${childDispatchCommand} "<子事项整行原文>" --space ${childSpace} --agent "<key>" 新建子会话。同名行用从零起算的 --nth N 区分。保留审批、暂停和用户验收约束，不重复拆项或抢做已有子任务。各层负责会话均按此规则推进，新会话按事项层级挂到最近的负责会话下面，只向直接上级汇报。`
      : `Before execution, reread the project file and check existing child tasks and their sessions with hc ls. Delegate matching work to the existing child task and preserve its owner. While its session is working, only follow up and verify progress, without dispatching it again. To continue in an available session, use ${childDispatchCommand} "<exact child item line>" --space ${childSpace} --to "<original session>". For an ended bound session, follow the existing continuation or handover rules. Without a matching child task, do small scoped work yourself. First record an independently deliverable task as an indented child with scope, instructions and acceptance criteria, then dispatch it. Only for an unassigned child whose dependencies and approvals allow it, use ${childDispatchCommand} "<exact child item line>" --space ${childSpace} --agent "<key>" to start a child session. Distinguish identical lines with zero-based --nth N. Preserve approvals, holds and user acceptance. Do not duplicate child tasks or take over their assigned work. Owners at every level follow these rules. Each new session is attached to its nearest responsible ancestor and reports only to that direct parent. `
    : lang === "zh" ? "不要启动其他 agent；" : "Do not start other agents. ";
  const reviewRule = review ? lang === "zh"
    ? `常规且已授权范围内的事项由负责会话按验收条件自行确认和验收，记录检查证据，无需默认等待用户点击。缺少授权的对外写入、发布部署、付费、破坏性操作、硬件或远端写入、明显扩大范围，以及用户偏好或明确要求亲自确认的事项仍交用户决定。已有授权不重复确认，暂停和明确保留的人工决定不变。例行事项误挂 #${approval} 时，可用 ${review.command} confirm "<事项当前整行>" --space ${review.space} --reason "<授权范围与判断依据>"。验证完成后用 ${review.command} accept "<事项当前整行>" --space ${review.space} --reason "<验收证据与结论>" 自主验收，可处理未标 #${acceptance} 的常规事项。同名行加 --nth N。命令只写文件，不冒充用户确认或发送通知，之后按原直接上级汇报。保留 agent:，不得自行清除 #${intervention} 或替用户作决定。未完成子事项、依赖或实际验收条件时不勾选。`
    : `The responsible session confirms and accepts routine work within existing authorization against its acceptance criteria, recording verification evidence without requiring a user click by default. Missing authorization for external writes, publishing, deployment, spending, destructive actions, hardware or remote writes, scope expansion, user preferences and explicitly requested personal approval still require the user. Do not ask again for authorization already granted. Preserve holds and reserved human decisions. For a routine task unnecessarily tagged #${approval}, use ${review.command} confirm "<current full item line>" --space ${review.space} --reason "<authorization and decision basis>". After verification, use ${review.command} accept "<current full item line>" --space ${review.space} --reason "<acceptance evidence and outcome>". Routine tasks need no #${acceptance} tag. Add --nth N for identical lines. These commands only write the file, without claiming user approval or notifying anyone. Then report to the original direct parent. Preserve agent: and never clear #${intervention} or make a reserved user decision. Leave tasks open while child tasks, prerequisites or acceptance criteria remain incomplete. `
    : lang === "zh" ? `不要改事项文件里这条事项的 agent:、#${approval}、#${intervention}、#${acceptance} 标记。` : `Do not change this item's agent:, #${approval}, #${intervention}, or #${acceptance} markers in its task file.`;
  const reviewHost = reportHost && review ? lang === "zh"
    ? `自主处理命令须在派发主机 ${reportHost} 上执行。无法访问时保留验收结论，交直接上级代写，不在远端使用主机本地路径。`
    : `Run self-review commands on the dispatch host ${reportHost}. If unavailable, keep the outcome for the direct parent to record. Do not use host-local paths on the remote machine. ` : "";
  if (lang === "zh") return [
    to ? "接下来请推进这条 todo 事项：" : "", body, `（这是 todo 事项「${item.title}」。`,
    reportTool ? `完成、卡住或需要用户拍板时，用 ${reportTool} 工具汇报「<事项标题>：<一句话结论或问题>」。` :
    reportCommand ? `完成、卡住或需要用户拍板时，${reportHost ? `在派发主机 ${reportHost} 上` : ""}用 ${reportCommand} "<事项标题>：<一句话结论或问题>" 汇报。` : "",
    !reportTool && reportCommand && reportHost ? "无法访问派发主机时，将填好的汇报命令交给用户转交。" : "",
    "只向此次指定的直接上级汇报，不抄送或越级。上级需要人处理或离线时，保留汇报等待其可用。收到子事项汇报后，先核实并更新事项，由你自行决定是否向自己的直接上级汇总上报，不自动转发。未指定上级时向用户汇总。",
    attachCommand ? `如需附图，${reportHost ? `在派发主机 ${reportHost} 上` : ""}运行 ${attachCommand}。` : "",
    childDispatch, reviewHost, reviewRule, "）",
  ].join("");
  return [
    to ? "Continue this task. " : "", body, ` (Task: “${item.title}”. `,
    reportTool ? `When finished, blocked, or in need of a decision, use the ${reportTool} tool to report "<task title>: <one-sentence outcome or question>". ` :
    reportCommand ? `When finished, blocked, or in need of a decision, report${reportHost ? ` on the dispatch host ${reportHost}` : ""} using ${reportCommand} "<task title>: <one-sentence outcome or question>". ` : "",
    !reportTool && reportCommand && reportHost ? "If you cannot access that host, give the user the completed command to relay. " : "",
    "Report only to your assigned direct parent, without copying or bypassing it. If it is waiting for a person or offline, keep the report until it is available. Verify child reports and update the task, then decide whether to summarize them to your own direct parent. Do not forward them automatically. With no assigned parent, summarize to the user. ",
    attachCommand ? `To attach an image, run ${attachCommand}${reportHost ? ` on the dispatch host ${reportHost}` : ""}. ` : "",
    childDispatch + reviewHost + reviewRule + ")",
  ].join("");
}
