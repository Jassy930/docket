// ../mods/docket/i18n.js
var protocol = {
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
      comment: "用户评论了"
    },
    open: "（",
    close: "）",
    comma: "，",
    colon: "："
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
      comment: "The user commented on"
    },
    open: " (",
    close: ")",
    comma: ", ",
    colon: ": "
  }
};
var { tags, kinds, roles } = protocol.zh;
var tagKeys = new Map(Object.values(protocol).flatMap((p) => Object.entries(p.tags).map(([key, value]) => [value, key])));
var localTag = (word, lang) => protocol[lang].tags[tagKeys.get(word)] ?? word;
function promptHeading(lang, kind, date, role) {
  const p = protocol[lang];
  const meta = role ? date + p.comma + (p.roles[role] ?? role) : date;
  return p.kinds[kind] + p.open + meta + p.close;
}
function promptLine(lang, kind, date, text, role) {
  return promptHeading(lang, kind, date, role) + protocol[lang].colon + text;
}
function attachmentLine(lang, { date, source, caption, path }) {
  const p = protocol[lang];
  return p.attachment + p.open + date + p.comma + source + p.close + p.colon + caption + " · " + path;
}
function attachmentFields(line) {
  for (const p of Object.values(protocol)) {
    const prefix = p.attachment + p.open;
    if (!line.startsWith(prefix))
      continue;
    const end = line.indexOf(p.close + p.colon, prefix.length);
    const split = line.lastIndexOf(" · ");
    if (end < 0 || split < end + p.close.length + p.colon.length)
      continue;
    const meta = line.slice(prefix.length, end);
    const date = meta.slice(0, 10);
    const source = meta.slice(10 + p.comma.length);
    const path = line.slice(split + 3);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !meta.startsWith(p.comma, 10) || !source)
      continue;
    return { date, source, caption: line.slice(end + p.close.length + p.colon.length, split), path };
  }
  return null;
}
function attachmentEntry(line) {
  const entry = attachmentFields(line);
  if (!entry)
    return null;
  const { path } = entry;
  if (/[\\:]/.test(path) || path.split("/").some((part) => !part || part === ".." || part === ".") || !/\.(png|jpe?g|gif|webp|svg)$/i.test(path))
    return null;
  return entry;
}
function translateMeta(meta, from, to) {
  if (from === to)
    return meta;
  const [date, ...rest] = meta.split(from.comma);
  return [date, ...rest.map((part) => {
    const key = Object.keys(from.roles).find((k) => from.roles[k] === part);
    return key ? to.roles[key] : part;
  })].join(to.comma);
}
function threadEntry(line) {
  for (const p of Object.values(protocol)) {
    const start = line.indexOf(p.open);
    if (start < 0)
      continue;
    const kind = Object.keys(kinds).find((k) => line.slice(0, start) === p.kinds[k]);
    const end = line.indexOf(p.close, start + p.open.length);
    if (!kind || end < 0 || !line.startsWith(p.colon.trimEnd(), end + p.close.length))
      continue;
    const separator = line.startsWith(p.colon, end + p.close.length) ? p.colon : p.colon.trimEnd();
    if ((kind === "status" || kind === "report") && !/^\d{4}-\d{2}-\d{2}/.test(line.slice(start + p.open.length)))
      continue;
    return {
      kind: kinds[kind],
      meta: translateMeta(line.slice(start + p.open.length, end), p, protocol.zh),
      text: line.slice(end + p.close.length + separator.length)
    };
  }
  return null;
}
function threadHeading(entry, lang) {
  const key = Object.keys(kinds).find((k) => kinds[k] === entry.kind);
  return { kind: protocol[lang].kinds[key], meta: translateMeta(entry.meta, protocol.zh, protocol[lang]) };
}
function guideSection(lang, file, section) {
  return lang === "zh" ? `见「${file}」中的“${section}”。` : `See “${section}” in \`${file}\`.`;
}
function wakeMessages(lang, leaderGuide, commentTool) {
  const { events, tags: tags2 } = protocol[lang];
  const see = (section) => guideSection(lang, leaderGuide, section);
  if (lang === "zh")
    return {
      confirm: (title) => `${events.confirm}：「${title}」。请重读事项并核对确认标签。${see("确认与派发")}`,
      accept: (title) => `${events.accept}：「${title}」。核对勾选状态，收尾后向用户汇报。${see("验收收尾")}`,
      acceptMany: (titles) => `${events.accept} ${titles.length} 项，请逐条核对勾选状态并收尾，全部处理完后汇总向用户汇报一次：${titles.map((t) => `「${t}」`).join("、")}。${see("验收收尾")}`,
      reject: (title, note, reason) => `${events.reject}「${title}」，意见：${note}。${reason}。请重读已保存的意见。${see("打回后续办")}`,
      decision: (title, note) => `${events.decision}「${title}」：${note}。请核对事项中的决定及 #${tags2.intervention} 的状态。${see("用户拍板")}`,
      comment: (title, note, date, bin, nth, project) => `${events.comment}「${title}」：${note}。请处理${promptHeading(lang, "comment", date, "pending")}，${commentTool ? `再调用 ${commentTool} 工具` : `再运行 bun "${bin}/comment.js" done "<事项当前整行>" --space '${project.replaceAll("'", "'\\''")}'${nth ? ` --nth ${nth}` : ""} "<一句话回复>"`}。${see("处理评论")}`
    };
  return {
    confirm: (title) => `${events.confirm} “${title}” in the panel. Reread the item and check its approval tag. ${see("Confirmation and dispatch")}`,
    accept: (title) => `${events.accept} “${title}”. Verify the checked item and report after wrap-up. ${see("Acceptance and cleanup")}`,
    acceptMany: (titles) => `${events.accept} ${titles.length} ${titles.length === 1 ? "item" : "items"}. Verify and wrap up each checked item, then send the user one combined report: ${titles.map((t) => `“${t}”`).join(", ")}. ${see("Acceptance and cleanup")}`,
    reject: (title, note, reason) => `${events.reject} “${title}” for changes: ${note}. ${reason}. Reread the saved feedback. ${see("Requested changes")}`,
    decision: (title, note) => `${events.decision} “${title}”: ${note}. Check the recorded decision and the #${tags2.intervention} tag. ${see("User decisions")}`,
    comment: (title, note, date, bin, nth, project) => `${events.comment} “${title}”: ${note}. Address the pending comment (${date}), ${commentTool ? `then call the ${commentTool} tool` : `then run bun "${bin}/comment.js" done "<current full item line>" --space '${project.replaceAll("'", "'\\''")}'${nth ? ` --nth ${nth}` : ""} "<one-sentence reply>"`}. ${see("Handling comments")}`
  };
}
var ui = {
  zh: {
    tasks: "Docket",
    newTask: "新建事项",
    projects: "项目进展",
    tree: "事项树实验",
    mapTitle: "事项脑图",
    mapOverview: "全局总览",
    mapAddInbox: "新增到未归属 space",
    mapSession: "关联会话",
    mapDispatch: "派发任务",
    mapAsk: "询问",
    mapSend: "发送",
    mapQuestion: "输入问题，回车发送",
    mapSessionState: "会话状态",
    mapStateAge: (age) => "当前状态已持续 " + age,
    sessionStatus: (state) => "会话 · " + state,
    hideDone: "不显示已完成",
    mapSent: (addr) => "已发给 " + addr,
    mapSentNoLog: (addr) => "已发给 " + addr + "，问答记录写入失败，请勿重复发送",
    mapOwner: "创建负责事项",
    mapOwnerTitle: (title) => "统筹" + title,
    mapOwnerNote: "在原项目新增一条独立事项，用于关联负责会话。已有子项保持原归属。",
    mapOwnerTask: "汇总本分组进度与阻碍，保留原有负责人、审批和暂停约束。未经确认不恢复暂停任务。",
    mapInboxTarget: (name) => "新建会话会把所属整支移至 " + name,
    mapNoParent: "本项目没有可接收汇报的上级会话，此次派发无上级。",
    reportSelf: "汇报上级不能是当前执行会话，请核对事项和会话层级。",
    reportPending: (to, reason) => `未能汇报给直接上级 ${to}，请保留内容，待其可用后重试，不越级转发。${reason}`,
    mapUnlinked: "尚未关联会话",
    mapDetails: "事项详情",
    mapNoSessions: "当前项目暂无可关联的会话",
    treeHint: "单击查看详情和会话    ·    拖动拆分    ·    双击改名    ·    Tab 新增子项",
    mapDemo: "练习图",
    mapTemporary: "仅供练习，不写入项目",
    mapFit: "适应画布",
    mapFold: "收起分支",
    mapExpandLevel: "展开一层",
    mapExpand: "全部展开",
    mapCancel: "取消",
    mapSave: "保存",
    mapRename: "改名",
    mapReopen: "重新打开",
    mapBusy: "事项已更新，请重新选择后再操作",
    mapInvalid: "请只输入标题，并检查原事项是否有重复标记",
    mapBroken: "请检查 Markdown 层级，每级缩进两个空格，子项之间不要插入标题",
    mapMissing: "项目文件已移走，请切换项目",
    mapDrop: "拖到同一项目的事项下拆分，拖到左侧根节点上提升为原项目顶层",
    mapProject: "切换项目",
    mapToggle: "展开或收起分支",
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
    resumeSession: "恢复并跳转",
    resumeError: "未能恢复并跳转",
    resumeMissing: (addr) => `找不到 ${addr} 的原 Codex 会话标识，无法恢复。`,
    resumeConflict: (addr) => `会话或负责人冲突，请先核对 ${addr}。`,
    resumeUnverified: (addr) => `未确认 ${addr} 已恢复原 Codex 对话，请检查该终端。事项关联未变。`,
    missingSpace: "找不到这个 space",
    dispatch: "交给 agent",
    commentTip: "评论：发给负责的 agent 处理",
    deleteTree: "删除（连同子事项）",
    deleteTask: "删除",
    allProjects: "显示全部项目",
    onlyProject: "只看这个项目",
    selectionLost: "选中的事项已经不在了（可能被改名、删掉或归档了）。在左边重新选一条。",
    chooseTask: "在左边点一条事项，这里显示它的详情、依赖和操作。",
    commentButton: "\uD83D\uDCAC 评论",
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
    dispatchUsage: '用法：bun bin/dispatch.js "<事项整行原文>" [--nth N] [--space NAME] [--agent key] | --to <终端>',
    promptUsage: '不再支持 --prompt：把 prompt 写在事项文件中该事项下面的 "> " 引用行，再派发',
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
    pendingCount: (n) => `\uD83D\uDCAC ${n} 待处理`,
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
    askLiaison: (title, script, token, guide) => `新的待拍板事项：「${title}」。请用 bun "${script}" list --space "${token}" 查看事项。${guideSection("zh", guide, "待拍板事项")}`
  },
  en: {
    tasks: "Docket",
    newTask: "New task",
    projects: "Project progress",
    tree: "Task tree experiment",
    mapTitle: "Task map",
    mapOverview: "Global overview",
    mapAddInbox: "Add to unassigned tasks",
    mapSession: "Link session",
    mapDispatch: "Dispatch",
    mapAsk: "Ask",
    mapSend: "Send",
    mapQuestion: "Enter a question and press Return",
    mapSessionState: "Session status",
    mapStateAge: (age) => "Time in this state · " + age,
    sessionStatus: (state) => "Session · " + state,
    hideDone: "Hide completed",
    mapSent: (addr) => "Sent to " + addr,
    mapSentNoLog: (addr) => "Sent to " + addr + ". History could not be saved. Avoid resending.",
    mapOwner: "Create coordinator task",
    mapOwnerTitle: (title) => "Coordinate " + title,
    mapOwnerNote: "Add a separate task to the source project to link a coordinator. Existing tasks keep their owners.",
    mapOwnerTask: "Summarize progress and blockers. Preserve existing assignments and approval requirements. Keep paused tasks on hold.",
    mapInboxTarget: (name) => "A new session moves the entire branch to " + name,
    mapNoParent: "No available parent session in this project. The task has no reporting session.",
    reportSelf: "The reporting parent cannot be the worker itself. Check the task and session hierarchy.",
    reportPending: (to, reason) => `Could not report to direct parent ${to}. Keep the report and retry when it is available. Do not bypass it. ${reason}`,
    mapUnlinked: "No linked session",
    mapDetails: "Task details",
    mapNoSessions: "No sessions available in this project",
    treeHint: "Click for details and sessions    ·    Drag to nest    ·    Double-click to rename    ·    Tab to add a child",
    mapDemo: "Practice",
    mapTemporary: "Practice only · Changes are not saved",
    mapFit: "Fit view",
    mapFold: "Collapse",
    mapExpandLevel: "Expand one level",
    mapExpand: "Expand all",
    mapCancel: "Cancel",
    mapSave: "Save",
    mapRename: "Rename",
    mapReopen: "Reopen",
    mapBusy: "Tasks changed. Please select again.",
    mapInvalid: "Enter a title only and check the task for duplicate metadata.",
    mapBroken: "Use two spaces per level and keep headings outside task branches.",
    mapMissing: "The project file was moved. Switch projects.",
    mapDrop: "Drop on a task in the same project to nest it, or on the root to promote it within its original project",
    mapProject: "Switch project",
    mapToggle: "Expand or collapse branch",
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
    resumeSession: "Resume and open",
    resumeError: "Could not resume and open",
    resumeMissing: (addr) => `No original Codex session ID found for ${addr}.`,
    resumeConflict: (addr) => `Conflicting session or owner. Check ${addr} first.`,
    resumeUnverified: (addr) => `Check terminal ${addr}. The original Codex conversation could not be verified. The task link is unchanged.`,
    missingSpace: "Space not found",
    dispatch: "Assign to agent",
    commentTip: "Send a comment to the owner",
    deleteTree: "Delete task and subtasks",
    deleteTask: "Delete",
    allProjects: "Show all projects",
    onlyProject: "Show only this project",
    selectionLost: "The selected task may have been renamed, deleted or archived. Select another task on the left.",
    chooseTask: "Select a task on the left to see details, dependencies and actions.",
    commentButton: "\uD83D\uDCAC Comment",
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
    dispatchUsage: 'Usage: bun bin/dispatch.js "<full item line>" [--nth N] [--space NAME] [--agent key] | --to <terminal>',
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
    pendingCount: (n) => `\uD83D\uDCAC Pending: ${n}`,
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
    askLiaison: (title, script, token, guide) => `A decision is needed on “${title}”. Run bun "${script}" list --space "${token}" to review the item. ${guideSection("en", guide, "Pending decisions")}`
  }
};
function dispatchTask(lang, item, to, reportCommand, reportHost, reportTool, attachCommand, childDispatchCommand = null, childSpace = null, context = null, review = null) {
  const { approval, intervention, acceptance } = protocol[lang].tags;
  const zh = lang === "zh", separator = zh ? "。" : ". ";
  const instructions = item.prompt.split(`
`).filter((line) => !threadEntry(line)).join(`
`);
  const history = item.prompt.split(`
`).filter((line) => threadEntry(line)).join(`
`);
  const status = (it) => it.status ? [it.status.date, it.status.text].filter(Boolean).join(" · ") : it.detail.split(`
`)[0];
  const body = [
    item.title,
    context && (zh ? "来源文件 " : "Task file ") + context.file + "  " + item.line + (item.nth ? "  --nth " + item.nth : ""),
    context?.parents.length && (zh ? "所属层级 " : "Task path ") + [...context.parents.map((it) => it.title), item.title].join(" / "),
    context?.parents.map((node) => {
      const it = node.owner ?? node;
      return [
        zh ? "上级背景（仅供参考）" : "Parent context (reference only)",
        node.title,
        it.agent && "agent:" + it.agent,
        it.status && status(it),
        it.detail,
        it.prompt.split(`
`).filter((line) => !threadEntry(line)).join(`
`)
      ].filter(Boolean).join(" · ");
    }).join(separator),
    item.detail && (zh ? "详情 " : "Details ") + item.detail,
    item.status && (zh ? "当前进展 " : "Current progress ") + status(item),
    instructions && (zh ? "执行要求 " : "Instructions ") + instructions,
    history && (zh ? "历史记录（保留已有决定与约束） " : "History (preserve existing decisions and constraints) ") + history,
    context?.dependencies.length && (zh ? "前置依赖 " : "Prerequisites ") + context.dependencies.map((it) => {
      const state = !it.title ? zh ? "未找到" : "missing" : it.done ? zh ? "已完成" : "done" : zh ? "未完成" : "open";
      return ["id:" + it.id, it.title, state, it.agent, it.title && status(it)].filter(Boolean).join(" · ");
    }).join(separator),
    context?.children.length && (zh ? "下级事项（仅限本项目，保留负责人、审批和暂停约束）" : "Child tasks (same project only, preserve owners, approvals and holds) ") + context.children.map((it) => [it.line.trim(), status(it)].filter(Boolean).join(" · ")).join(separator)
  ].filter(Boolean).join(separator).replace(/\s*\n\s*/g, " ");
  const childDispatch = childDispatchCommand && childSpace ? lang === "zh" ? `执行前先重读项目文件并用 hc ls 核对已有子事项及其负责会话。已有对应子事项就交由该子事项推进，保留原负责人；会话 working 时只跟进和核实进展，不重复派发。需要续推且会话可用时，用 ${childDispatchCommand} "<子事项整行原文>" --space ${childSpace} --to "<原负责会话>"；已绑定但失效时按既有续办或交接规则处理。没有对应子事项时，小范围工作可自行完成，可独立交付的完整任务先写成缩进子事项，写清范围、执行要求与验收条件，再继续派发。仅对未绑定、依赖满足且获准推进的子事项，用 ${childDispatchCommand} "<子事项整行原文>" --space ${childSpace} --agent "<key>" 新建子会话。同名行用从零起算的 --nth N 区分。保留审批、暂停和用户验收约束，不重复拆项或抢做已有子任务。各层负责会话均按此规则推进，新会话按事项层级挂到最近的负责会话下面，只向直接上级汇报。` : `Before execution, reread the project file and check existing child tasks and their sessions with hc ls. Delegate matching work to the existing child task and preserve its owner. While its session is working, only follow up and verify progress, without dispatching it again. To continue in an available session, use ${childDispatchCommand} "<exact child item line>" --space ${childSpace} --to "<original session>". For an ended bound session, follow the existing continuation or handover rules. Without a matching child task, do small scoped work yourself. First record an independently deliverable task as an indented child with scope, instructions and acceptance criteria, then dispatch it. Only for an unassigned child whose dependencies and approvals allow it, use ${childDispatchCommand} "<exact child item line>" --space ${childSpace} --agent "<key>" to start a child session. Distinguish identical lines with zero-based --nth N. Preserve approvals, holds and user acceptance. Do not duplicate child tasks or take over their assigned work. Owners at every level follow these rules. Each new session is attached to its nearest responsible ancestor and reports only to that direct parent. ` : lang === "zh" ? "不要启动其他 agent；" : "Do not start other agents. ";
  const reviewRule = review ? lang === "zh" ? `常规且已授权范围内的事项由负责会话按验收条件自行确认和验收，记录检查证据，无需默认等待用户点击。缺少授权的对外写入、发布部署、付费、破坏性操作、硬件或远端写入、明显扩大范围，以及用户偏好或明确要求亲自确认的事项仍交用户决定。已有授权不重复确认，暂停和明确保留的人工决定不变。例行事项误挂 #${approval} 时，可用 ${review.command} confirm "<事项当前整行>" --space ${review.space} --reason "<授权范围与判断依据>"。验证完成后用 ${review.command} accept "<事项当前整行>" --space ${review.space} --reason "<验收证据与结论>" 自主验收，可处理未标 #${acceptance} 的常规事项。同名行加 --nth N。命令只写文件，不冒充用户确认或发送通知，之后按原直接上级汇报。保留 agent:，不得自行清除 #${intervention} 或替用户作决定。未完成子事项、依赖或实际验收条件时不勾选。` : `The responsible session confirms and accepts routine work within existing authorization against its acceptance criteria, recording verification evidence without requiring a user click by default. Missing authorization for external writes, publishing, deployment, spending, destructive actions, hardware or remote writes, scope expansion, user preferences and explicitly requested personal approval still require the user. Do not ask again for authorization already granted. Preserve holds and reserved human decisions. For a routine task unnecessarily tagged #${approval}, use ${review.command} confirm "<current full item line>" --space ${review.space} --reason "<authorization and decision basis>". After verification, use ${review.command} accept "<current full item line>" --space ${review.space} --reason "<acceptance evidence and outcome>". Routine tasks need no #${acceptance} tag. Add --nth N for identical lines. These commands only write the file, without claiming user approval or notifying anyone. Then report to the original direct parent. Preserve agent: and never clear #${intervention} or make a reserved user decision. Leave tasks open while child tasks, prerequisites or acceptance criteria remain incomplete. ` : lang === "zh" ? `不要改事项文件里这条事项的 agent:、#${approval}、#${intervention}、#${acceptance} 标记。` : `Do not change this item's agent:, #${approval}, #${intervention}, or #${acceptance} markers in its task file.`;
  const reviewHost = reportHost && review ? lang === "zh" ? `自主处理命令须在派发主机 ${reportHost} 上执行。无法访问时保留验收结论，交直接上级代写，不在远端使用主机本地路径。` : `Run self-review commands on the dispatch host ${reportHost}. If unavailable, keep the outcome for the direct parent to record. Do not use host-local paths on the remote machine. ` : "";
  if (lang === "zh")
    return [
      to ? "接下来请推进这条 todo 事项：" : "",
      body,
      `（这是 todo 事项「${item.title}」。`,
      reportTool ? `完成、卡住或需要用户拍板时，用 ${reportTool} 工具汇报「<事项标题>：<一句话结论或问题>」。` : reportCommand ? `完成、卡住或需要用户拍板时，${reportHost ? `在派发主机 ${reportHost} 上` : ""}用 ${reportCommand} "<事项标题>：<一句话结论或问题>" 汇报。` : "",
      !reportTool && reportCommand && reportHost ? "无法访问派发主机时，将填好的汇报命令交给用户转交。" : "",
      "只向此次指定的直接上级汇报，不抄送或越级。上级需要人处理或离线时，保留汇报等待其可用。收到子事项汇报后，先核实并更新事项，由你自行决定是否向自己的直接上级汇总上报，不自动转发。未指定上级时向用户汇总。",
      attachCommand ? `如需附图，${reportHost ? `在派发主机 ${reportHost} 上` : ""}运行 ${attachCommand}。` : "",
      childDispatch,
      reviewHost,
      reviewRule,
      "）"
    ].join("");
  return [
    to ? "Continue this task. " : "",
    body,
    ` (Task: “${item.title}”. `,
    reportTool ? `When finished, blocked, or in need of a decision, use the ${reportTool} tool to report "<task title>: <one-sentence outcome or question>". ` : reportCommand ? `When finished, blocked, or in need of a decision, report${reportHost ? ` on the dispatch host ${reportHost}` : ""} using ${reportCommand} "<task title>: <one-sentence outcome or question>". ` : "",
    !reportTool && reportCommand && reportHost ? "If you cannot access that host, give the user the completed command to relay. " : "",
    "Report only to your assigned direct parent, without copying or bypassing it. If it is waiting for a person or offline, keep the report until it is available. Verify child reports and update the task, then decide whether to summarize them to your own direct parent. Do not forward them automatically. With no assigned parent, summarize to the user. ",
    attachCommand ? `To attach an image, run ${attachCommand}${reportHost ? ` on the dispatch host ${reportHost}` : ""}. ` : "",
    childDispatch + reviewHost + reviewRule + ")"
  ].join("");
}

// ../mods/docket/todo.js
var ITEM = /^(\s*)- \[([ xX])\] (.*)$/;
var DUE = /(?:^|\s)@(\d{4}-\d{2}-\d{2})(?=\s|$)/;
var dueDate = (line) => DUE.exec(line)?.[1] ?? null;
var attachmentDir = "data/docket/attachments";
var AGENT = /(?:^|\s)agent:(\S+)/;
var DONE = /(?:^|\s)done:(\d{4}-\d{2}-\d{2})(?=\s|$)/;
var ID = /(?:^|\s)id:(\S+)/;
var DEP = /(?:^|\s)dep:(\S+)/g;
var FLAGS = [tags.approval, tags.intervention, tags.acceptance];
var TAG = /(^|\s)#(?!\d+(?=\s|$))([^\s#]+)(?=\s|$)/g;
function parse(text, group = null) {
  const seen = new Map;
  const items = [];
  let last = null;
  const stack = [];
  for (const line of (text ?? "").split(`
`)) {
    const m = ITEM.exec(line);
    if (!m) {
      const deeper = last && line.trim() !== "" && /^\s*/.exec(line)[0].length > last.indent;
      if (!deeper) {
        last = null;
        continue;
      }
      const txt = line.trim();
      const key = txt.startsWith(">") ? "prompt" : "detail";
      const status = key === "detail" && !last.detail && !last.status && threadEntry(txt);
      if (status?.kind === kinds.status) {
        last.status = { date: status.meta.split(protocol.zh.comma)[0], text: status.text };
        continue;
      }
      const body2 = key === "prompt" ? txt.replace(/^>\s?/, "") : txt;
      const attachment = key === "prompt" && attachmentEntry(body2);
      if (attachment) {
        last.attachments.push(attachment);
        continue;
      }
      last[key] += (last[key] ? `
` : "") + body2;
      const th = key === "prompt" && threadEntry(body2);
      if (th) {
        last.thread.push(th);
        if (th.kind === kinds.comment)
          last.comments.push({ date: th.meta.split(protocol.zh.comma)[0], done: th.meta.includes(roles.resolved), text: th.text });
      }
      continue;
    }
    const nth = seen.get(line) ?? 0;
    seen.set(line, nth + 1);
    const body = m[3];
    const labels = [...body.matchAll(TAG)].map((x) => localTag(x[2], "zh"));
    const title = body.replace(DUE, "").replace(AGENT, "").replace(DONE, "").replace(ID, "").replace(DEP, "").replace(TAG, "$1");
    while (stack.length && stack.at(-1).indent >= m[1].length)
      stack.pop();
    last = {
      line,
      nth,
      indent: m[1].length,
      done: m[2] !== " ",
      parent: stack.at(-1)?.title ?? null,
      title: title.replace(/\s+/g, " ").trim(),
      status: null,
      detail: "",
      prompt: "",
      thread: [],
      comments: [],
      attachments: [],
      due: dueDate(body),
      doneAt: DONE.exec(body)?.[1] ?? null,
      id: ID.exec(body)?.[1] ?? null,
      deps: [...body.matchAll(DEP)].flatMap((x) => x[1].split(",")).filter(Boolean),
      agent: AGENT.exec(body)?.[1] ?? null,
      flags: FLAGS.filter((f) => labels.includes(f)),
      tags: labels.filter((tag) => !FLAGS.includes(tag)),
      group
    };
    items.push(last);
    stack.push(last);
  }
  return items;
}
function unmetDeps(items, it) {
  return it.deps.filter((id) => !items.find((x) => x.id === id)?.done);
}
function subProgress(items, i) {
  let done = 0, total = 0;
  for (let k = i + 1;k < items.length && items[k].indent > items[i].indent; k++) {
    if (items[k].virtual)
      continue;
    total++;
    if (items[k].done)
      done++;
  }
  return { done, total };
}
function depGraph(items) {
  const byId = new Map;
  items.forEach((it, i) => it.id && byId.set(it.id, i));
  const up = items.map((it, i) => it.deps.map((d) => byId.get(d)).filter((k) => k !== undefined && k !== i));
  const down = items.map(() => []);
  up.forEach((ks, i) => ks.forEach((k) => down[k].push(i)));
  return { up, down };
}
function reach(edges, i) {
  const seen = new Set;
  const stack = [...edges[i]];
  while (stack.length) {
    const k = stack.pop();
    if (k === i || seen.has(k))
      continue;
    seen.add(k);
    stack.push(...edges[k]);
  }
  return seen;
}
var keyOf = (it) => it.id ? `id:${it.id}` : `${it.group ?? ""}|${it.parent ?? ""}|${it.title}${it.occurrence ? `|${it.occurrence}` : ""}`;
function projectJump(items, key, projectPick) {
  const index = items.findIndex((item) => keyOf(item) === key);
  if (index < 0)
    return null;
  return { index, selected: key, projectPick: projectPick === undefined ? undefined : items[index].group };
}
var RANK = { done: 0, todo: 1, paused: 2, waiting: 3, active: 4, review: 5, blocked: 6 };
function effectiveStates(items, own) {
  return items.map((it, i) => {
    if (it.done)
      return "done";
    let best = own[i];
    for (let k = i + 1;k < items.length && items[k].indent > it.indent; k++)
      if (!items[k].done && RANK[own[k]] > RANK[best])
        best = own[k];
    return best;
  });
}
function progressState(it, agentStatus, unmet) {
  if (it.done)
    return "done";
  if (agentStatus === "blocked" || it.flags.includes(tags.intervention))
    return "blocked";
  if (it.flags.includes(tags.acceptance))
    return "review";
  if (unmet.length || it.flags.includes(tags.approval))
    return "waiting";
  if (agentStatus === "working")
    return "active";
  return agentStatus ? "paused" : "todo";
}
function ownEnd(lines, i) {
  const indent = /^\s*/.exec(lines[i])[0].length;
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== "" && !ITEM.test(lines[j]) && /^\s*/.exec(lines[j])[0].length > indent)
    j++;
  return j;
}
var addComment = (text, line, nth, date, note, lang = "zh") => addPromptLine(text, line, nth, promptLine(lang, "comment", date, note, "pending"));
function resolveComments(text, line, nth, date, reply, lang = "zh") {
  const lines = (text ?? "").split(`
`);
  const i = locate(lines, line, nth);
  if (i < 0)
    return text;
  const end = ownEnd(lines, i);
  for (let k = i + 1;k < end; k++) {
    const quote = /^(\s*>\s?)(.*)$/.exec(lines[k]);
    const entry = quote && threadEntry(quote[2]);
    if (entry?.kind !== kinds.comment)
      continue;
    const [originalDate, state, extra] = entry.meta.split(protocol.zh.comma);
    if (state === roles.pending && extra === undefined)
      lines[k] = quote[1] + promptLine(lang, "comment", originalDate, entry.text, "resolved");
  }
  const out = lines.join(`
`);
  return reply ? addPromptLine(out, line, nth, promptLine(lang, "reply", date, reply, "leader")) : out;
}
var ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
var isDue = (it, today) => !it.done && it.due !== null && it.due <= today;
var fullDate = (date, today) => date.length === 5 ? `${Number(today.slice(0, 4)) - Number(date > today.slice(5))}-${date}` : date;
function summary(it) {
  if (it.status)
    return { ...it.status, rest: it.detail };
  const [text = "", ...rest] = it.detail.split(`
`);
  return { date: null, text, rest: rest.join(`
`) };
}
function timeline(it, today) {
  const rows = [
    ...it.thread.map((entry) => ({ date: entry.meta.split(protocol.zh.comma)[0], entry })),
    ...it.attachments.map((attachment) => ({ date: attachment.date, attachment }))
  ].map((row, k) => ({ row, k, sort: fullDate(row.date, today) }));
  return rows.sort((a, b) => b.sort.localeCompare(a.sort) || b.k - a.k).map((x) => x.row);
}
var entryDate = /^(?:[^()（）:：\n]+?\s*[（(:：]\s*)?((?:\d{4}-)?\d{2}-\d{2})(?=$|[\s,，)）：:])/;
function lastActivity(item, today, statusMs = 0) {
  let latest = item.status?.date > (item.doneAt ?? "") ? item.status.date : item.doneAt ?? "";
  for (const line of (item.detail + `
` + item.prompt).split(`
`)) {
    let date = entryDate.exec(line)?.[1];
    if (!date)
      continue;
    date = fullDate(date, today);
    if (date > latest)
      latest = date;
  }
  for (const image of item.attachments)
    if (image.date > latest)
      latest = image.date;
  return Math.max(latest ? Date.parse(latest + "T00:00:00") : 0, statusMs);
}
function pendingPriority(item, today) {
  if (item.done)
    return null;
  if (item.due && item.due < today)
    return 0;
  if (item.flags.includes(tags.intervention))
    return 1;
  if (item.flags.includes(tags.approval))
    return 2;
  if (item.flags.includes(tags.acceptance))
    return 3;
  if (item.comments.some((c) => !c.done))
    return 4;
  return item.due === today ? 5 : null;
}
function itemViews(items, today, sessionTime = () => 0) {
  const start = new Date(today + "T00:00:00");
  const end = new Date(start);
  start.setDate(start.getDate() - 2);
  end.setDate(end.getDate() + 1);
  const pending = [], recent = [], projects = new Map;
  items.forEach((it, index) => {
    const priority = pendingPriority(it, today);
    if (priority !== null)
      pending.push({ index, priority });
    const time = lastActivity(it, today, sessionTime(it.agent));
    if (time >= start.getTime() && time < end.getTime())
      recent.push({ index, time });
    if (!projects.has(it.file))
      projects.set(it.file, { file: it.file, open: [], done: [] });
    projects.get(it.file)[it.done ? "done" : "open"].push(index);
  });
  return {
    pending: pending.sort((a, b) => a.priority - b.priority).map((row) => row.index),
    recent: recent.sort((a, b) => b.time - a.time).map((row) => row.index),
    project: [...projects.values()]
  };
}
function dueLabel(due, today, lang = "zh") {
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
  if (days < 0)
    return { text: ui[lang].overdue(-days), level: "overdue" };
  if (days === 0)
    return { text: ui[lang].today, level: "today" };
  return { text: days === 1 ? ui[lang].tomorrow : due.slice(5), level: null };
}
var slug = (name) => name.trim().replace(/[\s/\\:*?"<>|]+/g, "-");
var projectFile = (name) => (name ? slug(name) : "_inbox") + ".md";
function parseFile(file, text) {
  const group = file === "_inbox.md" ? null : file.slice(0, -3);
  const seen = new Map;
  return parse(text, group).map((it) => {
    const key = keyOf(it);
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return { ...it, file, occurrence };
  });
}
function locate(lines, line, nth) {
  let i = -1;
  for (let k = 0;k <= nth; k++) {
    i = lines.indexOf(line, i + 1);
    if (i < 0)
      return -1;
  }
  return i;
}
function replaceLine(text, line, nth, f) {
  const lines = (text ?? "").split(`
`);
  const i = locate(lines, line, nth);
  if (i < 0)
    return text;
  lines[i] = f(line);
  return lines.join(`
`);
}
function flip(l, today) {
  const done = ITEM.exec(l)[2] !== " ";
  let flipped = l.replace(/\[[ xX]\]/, done ? "[ ]" : "[x]").replace(DONE, "");
  if (!done)
    flipped = withoutFlag(flipped, tags.acceptance);
  return !done && today ? `${flipped} done:${today}` : flipped;
}
var toggle = (text, line, nth = 0, today = null) => replaceLine(text, line, nth, (l) => flip(l, today));
function owners(items) {
  const stack = [], paths = [];
  const own = items.map((it) => {
    while (stack.length && stack.at(-1).it.indent >= it.indent)
      stack.pop();
    const owner = stack.at(-1)?.path ?? "";
    const path = it.id ? `id:${it.id}` : `${owner}
${it.line}`;
    stack.push({ it, path });
    paths.push(path);
    return owner;
  });
  const blocks = new Map;
  for (const path of paths)
    blocks.set(path, (blocks.get(path) ?? 0) + 1);
  return own.map((owner) => owner && blocks.get(owner) > 1 ? null : owner);
}
var groupOf = (items, own, owner, title) => items.filter((it, i) => own[i] === owner && it.title === title);
function acceptSnapshot(items) {
  const own = owners(items);
  return items.flatMap((it, i) => {
    if (it.done || !it.flags.includes(tags.acceptance))
      return [];
    const group = groupOf(items, own, own[i], it.title);
    return [{ id: it.id, owner: own[i], title: it.title, occurrence: group.indexOf(it), lines: group.map((x) => x.line) }];
  });
}
var acceptFiles = (items, pick) => new Set(items.filter((it) => !it.done && it.flags.includes(tags.acceptance) && (pick === undefined || it.group === pick)).map((it) => it.file));
function acceptMany(text, file, snapshot, today) {
  const items = parseFile(file, text);
  const own = owners(items);
  const lines = (text ?? "").split(`
`);
  const rows = new Map;
  let skipped = 0;
  for (const s of snapshot) {
    const byId = s.id && items.filter((it2) => it2.id === s.id);
    const group = !s.id && s.owner !== null && groupOf(items, own, s.owner, s.title);
    const it = byId ? byId.length === 1 ? byId[0] : null : group && group.length === s.lines.length && group.every((x, k) => x.line === s.lines[k]) ? group[s.occurrence] : null;
    if (!it) {
      skipped++;
      continue;
    }
    if (it.done || !it.flags.includes(tags.acceptance))
      continue;
    rows.set(locate(lines, it.line, it.nth), it.title);
  }
  const titles = [];
  for (const [i, title] of [...rows].sort((a, b) => a[0] - b[0])) {
    const next = flip(lines[i], today);
    if (ITEM.exec(next)?.[2] === " ")
      continue;
    lines[i] = next;
    titles.push(title);
  }
  return { text: titles.length ? lines.join(`
`) : text, titles, skipped };
}
function addPromptLine(text, line, nth, note) {
  const lines = (text ?? "").split(`
`);
  const i = locate(lines, line, nth);
  if (i < 0)
    return text;
  const indent = /^\s*/.exec(line)[0].length;
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== "" && !ITEM.test(lines[j]) && /^\s*/.exec(lines[j])[0].length > indent)
    j++;
  lines.splice(j, 0, `${" ".repeat(indent + 2)}> ${note.replace(/\s*\n\s*/g, " ")}`);
  return lines.join(`
`);
}
function setStatus(text, line, nth, date, status, report, lang = "zh") {
  const lines = (text ?? "").split(`
`);
  const i = locate(lines, line, nth);
  if (i < 0)
    return text;
  const entry = promptLine(lang, "status", date, status.replace(/\s*\n\s*/g, " "), "leader");
  const k = lines.slice(i + 1, ownEnd(lines, i)).findIndex((l) => !l.trim().startsWith(">")) + i + 1;
  if (k > i && threadEntry(lines[k].trim())?.kind === kinds.status)
    lines[k] = /^\s*/.exec(lines[k])[0] + entry;
  else
    lines.splice(i + 1, 0, " ".repeat(/^\s*/.exec(line)[0].length + 2) + entry);
  const out = lines.join(`
`);
  return report ? addPromptLine(out, line, nth, promptLine(lang, "report", date, report, "leader")) : out;
}
var neededIds = (items) => new Set(items.filter((it) => !it.done).flatMap((it) => it.deps));
function archive(text, today, days = 3, needed = neededIds(parse(text))) {
  const lines = (text ?? "").split(`
`);
  const keep = [];
  const moved = {};
  for (let i = 0;i < lines.length; i++) {
    const m = /^- \[[xX]\] /.exec(lines[i]);
    if (!m) {
      keep.push(lines[i]);
      continue;
    }
    const end = blockEnd(lines, i);
    const block = lines.slice(i, end);
    const at = DONE.exec(block[0])?.[1];
    if (!at)
      block[0] += ` done:${today}`;
    const hasOpenChild = block.some((line) => ITEM.exec(line)?.[2] === " ");
    const ids = block.map((l) => ID.exec(l)?.[1]).filter(Boolean);
    if (at && !hasOpenChild && !ids.some((x) => needed.has(x)) && (Date.parse(today) - Date.parse(at)) / 86400000 >= days) {
      const month = at.slice(0, 7);
      moved[month] = (moved[month] ?? "") + block.join(`
`) + `
`;
    } else
      keep.push(...block);
    i = end - 1;
  }
  return { text: keep.join(`
`), moved };
}
function blockEnd(lines, i) {
  const depth = (line) => /^\s*/.exec(line)[0].length;
  const indent = depth(lines[i]);
  let end = i + 1;
  for (let j = end;j < lines.length; j++) {
    if (!lines[j].trim())
      continue;
    if (depth(lines[j]) <= indent)
      break;
    end = j + 1;
  }
  return end;
}
function cutItem(text, line, nth = 0, withParent = false) {
  const lines = (text ?? "").split(`
`);
  const i = locate(lines, line, nth);
  if (i < 0)
    return null;
  let start = i;
  if (withParent) {
    while (start > 0 && !/^\S/.test(lines[start]))
      start--;
    if (!ITEM.test(lines[start]) || /^\s/.test(lines[start]))
      return null;
  }
  const nthInBlock = lines.slice(start, i).filter((l) => l === line).length;
  const block = lines.splice(start, blockEnd(lines, start) - start).join(`
`);
  return { block, rest: lines.join(`
`), nthInBlock };
}
var remove = (text, line, nth = 0) => cutItem(text, line, nth)?.rest ?? text;
var withoutFlag = (line, flag) => line.replace(TAG, (match, space, word) => localTag(word, "zh") === localTag(flag, "zh") ? "" : match);
var unflag = (text, line, nth, flag) => replaceLine(text, line, nth, (l) => withoutFlag(l, flag));
var setAgent = (text, line, nth, addr) => replaceLine(text, line, nth, (l) => AGENT.test(l) ? l.replace(AGENT, (tag, old) => tag.slice(0, -old.length) + addr) : `${l} agent:${addr}`);
function add(text, title, lang = "zh") {
  const t = text ?? "";
  const localized = title.replace(TAG, (_, space, word) => space + "#" + localTag(word, lang));
  return t + (t && !t.endsWith(`
`) ? `
` : "") + `- [ ] ${localized}
`;
}
function addChild(text, line, nth, title, lang = "zh") {
  const lines = (text ?? "").split(`
`);
  const i = locate(lines, line, nth);
  if (i < 0 || !title.trim())
    return text;
  const end = blockEnd(lines, i);
  const indent = /^\s*/.exec(line)[0].length + 2;
  const child = add("", title.trim(), lang).trimEnd();
  lines.splice(end, 0, " ".repeat(indent) + child);
  return lines.join(`
`);
}
function treeContext(items, i) {
  const item = items[i];
  if (!item)
    return {};
  let parent, previous, next;
  for (let k = i - 1;k >= 0; k--) {
    if (items[k].indent < item.indent) {
      parent = items[k];
      break;
    }
    if (!previous && items[k].indent === item.indent)
      previous = items[k];
  }
  for (let k = i + 1;k < items.length; k++) {
    if (items[k].indent < item.indent)
      break;
    if (items[k].indent === item.indent) {
      next = items[k];
      break;
    }
  }
  const grandparent = parent && [...items.slice(0, items.indexOf(parent))].reverse().find((x) => x.indent < parent.indent);
  return { parent, grandparent, previous, next };
}
function shiftIndent(block, amount) {
  return block.map((line) => {
    if (!line.trim() || amount === 0)
      return line;
    const indent = /^\s*/.exec(line)[0];
    return amount > 0 ? " ".repeat(amount) + line : indent.slice(Math.min(indent.length, -amount)) + line.slice(indent.length);
  });
}
function moveItem(text, line, nth, direction) {
  const lines = (text ?? "").split(`
`);
  const items = parse(text);
  const i = items.findIndex((item2) => item2.line === line && item2.nth === nth);
  if (i < 0)
    return text;
  const item = items[i];
  const { parent, previous, next } = treeContext(items, i);
  const start = locate(lines, line, nth);
  const end = blockEnd(lines, start);
  if (direction === "in" && previous) {
    lines.splice(start, end - start, ...shiftIndent(lines.slice(start, end), 2));
  } else if (direction === "out" && parent) {
    const block = shiftIndent(lines.slice(start, end), parent.indent - item.indent);
    lines.splice(start, end - start);
    const parentStart = locate(lines, parent.line, parent.nth);
    lines.splice(blockEnd(lines, parentStart), 0, ...block);
  } else {
    const neighbor = direction === "up" ? previous : direction === "down" ? next : null;
    if (!neighbor)
      return text;
    const otherStart = locate(lines, neighbor.line, neighbor.nth);
    const otherEnd = blockEnd(lines, otherStart);
    if (direction === "up") {
      const moving = lines.slice(start, end), gap = lines.slice(otherEnd, start), other = lines.slice(otherStart, otherEnd);
      lines.splice(otherStart, end - otherStart, ...moving, ...gap, ...other);
    } else {
      const moving = lines.slice(start, end), gap = lines.slice(end, otherStart), other = lines.slice(otherStart, otherEnd);
      lines.splice(start, otherEnd - start, ...other, ...gap, ...moving);
    }
  }
  return lines.join(`
`);
}
function treeShape(items, hideDone = false) {
  const children = new Map(items.map((_item, i) => [i, []]));
  const roots = [];
  const stack = [];
  items.forEach((item, i) => {
    while (stack.length && items[stack.at(-1)].indent >= item.indent)
      stack.pop();
    if (stack.length)
      children.get(stack.at(-1)).push(i);
    else
      roots.push(i);
    stack.push(i);
  });
  if (!hideDone)
    return { roots, children };
  const visible = (indices) => indices.flatMap((i) => {
    const kids = visible(children.get(i));
    children.set(i, kids);
    if (items[i].done)
      return kids;
    return items[i].virtual && !kids.length ? [] : [i];
  });
  return { roots: visible(roots), children };
}
function moveBranch(text, item, target) {
  const lines = text.split(`
`);
  const start = locate(lines, item.line, item.nth);
  const parent = target ? locate(lines, target.line, target.nth) : -1;
  if (start < 0 || target && parent < 0)
    return text;
  const end = blockEnd(lines, start);
  if (parent >= start && parent < end)
    return text;
  let at = target ? blockEnd(lines, parent) : lines.length - (text.endsWith(`
`) ? 1 : 0);
  const block = lines.splice(start, end - start);
  if (at >= end)
    at -= block.length;
  lines.splice(at, 0, ...shiftIndent(block, (target ? target.indent + 2 : 0) - item.indent));
  return lines.join(`
`);
}
function renameItem(text, item, title) {
  const name = title.trim().replace(/\s+/g, " ");
  if (!name || name === item.title || parse("- [ ] " + name)[0].title !== name)
    return text;
  return replaceLine(text, item.line, item.nth, (line) => {
    const body = ITEM.exec(line)[3];
    const fields = body.split(/\s+/).filter((word) => [DUE, AGENT, DONE, ID, DEP, TAG].some((pattern) => word.match(pattern)));
    const next = line.slice(0, line.length - body.length) + [name, ...fields].join(" ");
    return parse(next)[0]?.title === name ? next : line;
  });
}
function intactBranches(text) {
  const stack = [];
  let closed = Infinity;
  for (const line of text.split(`
`)) {
    if (!line.trim())
      continue;
    const depth = /^\s*/.exec(line)[0].length;
    if (!ITEM.test(line)) {
      while (stack.length && stack.at(-1) >= depth)
        closed = Math.min(closed, stack.pop());
      continue;
    }
    if (depth > closed)
      return false;
    closed = Infinity;
    while (stack.length && stack.at(-1) >= depth)
      stack.pop();
    if (depth !== stack.length * 2 || line.slice(0, depth).includes("\t"))
      return false;
    stack.push(depth);
  }
  return true;
}
// ../mods/docket/bin/actions.js
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join as join2, resolve as resolve2 } from "node:path";

// ../mods/docket/map-source.js
function matches(rule, item) {
  if (!item.id)
    return rule.titles?.includes(item.title);
  return rule.ids?.some((id) => id.endsWith("*") ? item.id.startsWith(id.slice(0, -1)) : item.id === id);
}
var ownerId = (file, under, path) => "docket-owner:" + [file, under ?? "", ...path].map(encodeURIComponent).join("/");
function classify(file, items, rules) {
  const owners2 = new Map([[ownerId(file, null, []), null]]);
  for (const rule of rules) {
    for (let i = 1;i <= rule.path.length; i++) {
      const path = rule.path.slice(0, i);
      owners2.set(ownerId(file, rule.under, path), { path, under: rule.under });
    }
  }
  const buckets = new Map([...rules, null].map((rule) => [rule, []]));
  const { roots } = treeShape(items);
  roots.forEach((start, k) => {
    const it = items[start];
    const rule = owners2.has(it.id) ? owners2.get(it.id) : rules.find((r) => matches(r, it));
    if (rule && !buckets.has(rule))
      buckets.set(rule, []);
    buckets.get(rule ?? null).push(...items.slice(start, roots[k + 1]));
  });
  return buckets;
}
function overviewItems(source, groups = {}, { spaceName, fileItems = parseFile } = {}) {
  const items = [], grouped = [], anchors = new Map;
  for (const [file, text] of source) {
    const list = fileItems(file, text), group = groups[file];
    const alias = typeof group === "string" ? group : group?.title;
    if (!list.length && (spaceName || !alias))
      continue;
    const title = spaceName?.(file) ?? (alias || file.slice(0, -3));
    const root = {
      ...parseFile(file, "- [ ] group")[0],
      title,
      virtual: "file",
      id: "docket-overview:" + file,
      ownerId: ownerId(file, null, [])
    };
    items.push(root);
    const sections = group?.sections;
    for (const it of list) {
      const node = sections?.length ? null : { ...it, sourceIndent: it.indent, indent: it.indent + 2 };
      if (node)
        items.push(node);
      if (it.id)
        anchors.set(it.id, anchors.has(it.id) ? null : node);
    }
    if (sections?.length)
      grouped.push({ root, buckets: classify(file, list, sections) });
  }
  const append = (parent, children) => {
    let i = items.indexOf(parent) + 1;
    while (items[i]?.indent > parent.indent)
      i++;
    items.splice(i, 0, ...children);
  };
  for (const { root, buckets } of grouped) {
    const sections = new Map;
    for (const [rule, block] of buckets) {
      if (!block.length)
        continue;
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
      append(parent, block.map((it) => ({ ...it, sourceIndent: it.indent, indent: it.indent + parent.indent + 2 })));
    }
  }
  items.forEach((it, i) => {
    if (!it.virtual)
      return;
    const { done, total } = subProgress(items, i);
    it.done = total > 0 && done === total;
    const owners2 = items.filter((x) => x.file === it.file && x.id === it.ownerId);
    if (owners2.length === 1 && owners2[0].sourceIndent === 0) {
      it.owner = owners2[0];
      it.agent = it.owner.agent;
    }
  });
  return items;
}
function taskContext(text, item, groups) {
  const items = overviewItems(new Map([[item.file, text]]), groups);
  const index = items.findIndex((x) => !x.virtual && x.line === item.line && x.nth === item.nth);
  if (index < 0)
    return null;
  const owner = items.findIndex((x) => x.virtual && x.owner === items[index]);
  const scope = owner >= 0 ? owner : index, parents = [], children = [];
  for (let i = scope - 1, level = items[scope].indent;i >= 0 && level > 0; i--) {
    if (items[i].indent >= level)
      continue;
    if (items[i].virtual !== "file" || groups?.[item.file] || items[i].owner)
      parents.unshift(items[i]);
    level = items[i].indent;
  }
  for (let i = scope + 1;i < items.length && items[i].indent > items[scope].indent; i++)
    if (!items[i].virtual && i !== index)
      children.push(items[i]);
  return { parents, children };
}
// ../mods/docket/mod.json
var mod_default = {
  version: "0.4.0",
  place: "right",
  size: 320,
  title: "Docket",
  overlay: {
    kind: "dialog",
    width: 440
  },
  palette: [
    {
      title: "全局总览 / Global overview",
      command: "docket.overview",
      words: "todo global overview mind map 全局 总览 脑图"
    },
    {
      title: "新建事项 / New task",
      command: "mod.open",
      args: {
        name: "docket"
      },
      words: "todo new task 待办 事项 新增"
    },
    {
      title: "项目进展 / Project progress",
      command: "tab.new",
      args: {
        mod: "docket",
        props: {
          view: "projects"
        },
        name: "项目进展 / Project progress"
      },
      words: "todo project progress dependencies 待办 事项 项目 进展 依赖"
    },
    {
      title: "事项树实验 / Task tree experiment",
      command: "tab.new",
      args: {
        mod: "docket",
        props: {
          view: "tree"
        },
        name: "事项树实验 / Task tree experiment"
      },
      words: "todo tree mind map outline split tasks 子事项 脑图 树状 拆分 整理"
    }
  ]
};

// ../mods/docket/bin/data-home.js
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
function expandHome(path) {
  if (path === "~")
    return homedir();
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}
function resolveDataHome() {
  const override = process.env.DOCKET_HOME || process.env.HERDR_TODO_HOME;
  if (override)
    return resolve(expandHome(override));
  const config = join(homedir(), ".config");
  const current = join(config, "docket");
  const legacy = join(config, "herdr-todo");
  if (!existsSync(current) && statSync(legacy, { throwIfNoEntry: false })?.isDirectory())
    return legacy;
  return current;
}
function resolveAttachmentDir(dataHome) {
  const herdr = process.env.HERDR_APP_HOME || join(homedir(), ".config/herdr-app");
  return process.env.HERDR_APP_HOME || statSync(herdr, { throwIfNoEntry: false })?.isDirectory() ? join(herdr, attachmentDir) : join(dataHome, "attachments");
}
if (false)
  ;

// ../mods/docket/bin/actions.js
var language = (value) => (value ?? process.env.LANG ?? "").startsWith("zh") ? "zh" : "en";
function readJson(path, lang = language()) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT")
      return null;
    throw new Error(ui[lang].configRead(path, err.message));
  }
}
function loadConfig(home, { create = false } = {}) {
  const saved = readJson(join2(home, "config.json"));
  const lang = language(saved?.lang);
  if (saved && Object.hasOwn(saved, "todoFile"))
    throw Error(ui[lang].todoFileRemoved);
  const todoDir = resolve2(home, expandHome(saved?.todoDir ?? "todo"));
  if (create)
    mkdirSync(todoDir, { recursive: true });
  const agents = {};
  const defaults = { claude: { app: "claude-code" }, antigravity: { taskArg: ["-i"] } };
  for (const key of new Set([...Object.keys(defaults), ...Object.keys(saved?.agents ?? {})])) {
    agents[key] = { app: key, extraArgs: [], taskArg: null, ...defaults[key], ...saved?.agents?.[key] };
  }
  return {
    version: saved?.version ?? 1,
    lang,
    dataHome: home,
    todoDir,
    hubSpace: saved?.hubSpace ?? "todo-hub",
    overviewFiles: saved?.overviewFiles,
    overviewGroups: saved?.overviewGroups ?? {},
    agents,
    policy: { defaultAgent: "claude", leaderAgent: "claude", liaisonAgent: null, limits: {}, guide: "", notesFile: null, autoCleanup: true, ...saved?.policy },
    configured: saved !== null
  };
}
function listFiles({ todoDir }) {
  return readdirSync(todoDir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".md")).map((entry) => entry.name).sort();
}
function loadItems(config) {
  return listFiles(config).flatMap((file) => parseFile(file, readFileSync(join2(config.todoDir, file), "utf8")));
}
function findItem(items, line, nth = 0, space, lang = language()) {
  const sameLine = items.filter((it) => it.line === line);
  const matches2 = sameLine.filter((it) => it.nth === nth && (!space || it.file === projectFile(space)));
  if (matches2.length === 1)
    return matches2[0];
  const projects = (rows) => [...new Set(rows.map((it) => it.file.slice(0, -3)))].join(", ");
  if (matches2.length > 1)
    throw Error(ui[lang].ambiguousLine(projects(matches2)));
  throw Error(ui[lang].lineMissing + (sameLine.length ? " (" + projects(sameLine) + ", --nth)" : ""));
}
function checkAction(cmd, it, lang = "zh", selfReview = false) {
  if (selfReview && it.done)
    throw new Error(ui[lang].alreadyDone);
  if (selfReview && (it.flags.includes(tags.intervention) || cmd === "accept" && it.flags.includes(tags.approval)))
    throw new Error(ui[lang].selfReviewHeld);
  if ((cmd === "accept" && !selfReview || cmd === "reject") && (it.done || !it.flags.includes(tags.acceptance)))
    throw new Error(ui[lang].mustReview(protocol[lang].tags.acceptance));
  if (cmd === "confirm" && !it.flags.includes(tags.approval))
    throw new Error(ui[lang].mustConfirm(protocol[lang].tags.approval));
}
async function writeItem({ todoDir, lang, overviewGroups }, selected, cmd, note, date) {
  const selfReview = (cmd === "accept" || cmd === "confirm") && note && typeof note === "object";
  if (selfReview && (typeof note.reason !== "string" || !note.reason.trim() || typeof note.actor !== "string" || !note.actor.trim()))
    throw new Error(ui[lang].selfReviewReason);
  const path = join2(todoDir, selected.file);
  for (let i = 0;i < 3; i++) {
    const cur = await readFile(path, "utf8");
    const items = parseFile(selected.file, cur);
    const it = findItem(items, selected.line, selected.nth, null, lang);
    checkAction(cmd, it, lang, selfReview);
    if (selfReview && cmd === "accept") {
      if (taskContext(cur, it, overviewGroups).children.some((child) => !child.done))
        throw new Error(ui[lang].selfReviewChildren);
      if (it.deps.length && unmetDeps(loadItems({ todoDir }), it).length)
        throw new Error(ui[lang].selfReviewDeps);
    }
    const { line, nth } = it;
    let next;
    switch (cmd) {
      case "toggle":
      case "accept":
        next = toggle(cur, line, nth, date);
        break;
      case "confirm":
        next = unflag(cur, line, nth, tags.approval);
        break;
      case "comment":
        next = addComment(cur, line, nth, date, note, lang);
        break;
      case "status":
        next = setStatus(cur, line, nth, date, note.status, note.report, lang);
        break;
      case "attach":
        if (it.attachments.some((a) => a.path === note.path && a.caption === note.caption))
          return { it, date };
        next = addPromptLine(cur, line, nth, attachmentLine(lang, { ...note, date }));
        break;
      case "reject":
        next = addPromptLine(cur, line, nth, promptLine(lang, "feedback", date, note));
        next = unflag(next, line, nth, tags.acceptance);
        break;
    }
    if (selfReview) {
      const fresh = parseFile(it.file, next)[items.indexOf(it)];
      const result = ui[lang].selfReview(cmd, note.reason.trim());
      next = setStatus(next, fresh.line, fresh.nth, date, result, null, lang);
      next = addPromptLine(next, fresh.line, fresh.nth, promptLine(lang, "report", date, result, note.actor.trim()));
    }
    if (await readFile(path, "utf8") !== cur)
      continue;
    await writeFile(path, next);
    return { it: cmd === "reject" ? parseFile(it.file, next)[items.indexOf(it)] : it, date };
  }
  throw new Error("事项文件一直在被改，本次没有写入，请稍后重试");
}
async function answerDecision(config, it, decision, date) {
  const { line, nth } = it;
  if (!it.flags.includes(tags.intervention))
    throw Error(ui[config.lang].mustDecide(protocol[config.lang].tags.intervention));
  if (!decision)
    throw Error("answer 要带上决定的内容");
  const path = join2(config.todoDir, it.file);
  const note = promptLine(config.lang, "decision", date, decision, "user");
  for (let i = 0;i < 3; i++) {
    const cur = await readFile(path, "utf8");
    if (!parse(cur).some((x) => x.line === line && x.nth === nth))
      throw Error("这一行刚被改过或删掉了，决定没有写回。请重新 list 后再试");
    const next = unflag(addPromptLine(cur, line, nth, note), line, nth, tags.intervention);
    if (await readFile(path, "utf8") !== cur)
      continue;
    await writeFile(path, next);
    return;
  }
  throw Error("事项文件一直在被改，决定没有写回，请稍后重试");
}
async function resolveComment({ todoDir, lang }, selected, reply, date) {
  const { line, nth } = selected;
  const path = join2(todoDir, selected.file);
  for (let i = 0;i < 3; i++) {
    const cur = await readFile(path, "utf8");
    const it = parse(cur).find((x) => x.line === line && x.nth === nth);
    if (!it)
      throw Error(ui[lang].lineMissing);
    if (!it.comments.some((c) => !c.done))
      throw Error(ui[lang].noPendingItem);
    const next = resolveComments(cur, line, nth, date, reply.replace(/\s*\n\s*/g, " "), lang);
    if (await readFile(path, "utf8") !== cur)
      continue;
    await writeFile(path, next);
    return { resolved: it.comments.filter((c) => !c.done).length, item: it.title };
  }
  throw Error("事项文件一直在被改，没写进去，请稍后重试");
}
function checkDispatch(items, item, lang) {
  const words = ui[lang];
  const fail = (message, exitCode) => {
    throw Object.assign(new Error(message), { exitCode });
  };
  if (item.done)
    fail(words.alreadyDone, 1);
  if (item.flags.includes(tags.approval))
    fail(words.dispatchHeld(protocol[lang].tags.approval), 3);
  const unmet = unmetDeps(items, item);
  if (unmet.length)
    fail(words.depsOpen(unmet.map((id) => {
      const dep = items.find((x) => x.id === id);
      return dep ? `${dep.title} (id:${id})` : words.depMissing(id);
    }).join(lang === "zh" ? "、" : ", ")), 5);
}
async function assignAgent(config, item, line, ref) {
  const path = join2(config.todoDir, item.file);
  let wrote = false;
  for (let i = 0;i < 3 && !wrote; i++) {
    const cur = await readFile(path, "utf8");
    const next = setAgent(cur, line, item.nth, ref);
    if (next === cur) {
      wrote = line.includes(`agent:${ref}`) && cur.split(`
`).filter((l) => l === line).length > item.nth;
      break;
    }
    if (await readFile(path, "utf8") !== cur)
      continue;
    await writeFile(path, next);
    wrote = true;
  }
  return wrote;
}
function roleValues(config, bin) {
  const { lang } = config;
  const home = resolveDataHome();
  const { tags: tags2, events } = protocol[lang];
  return {
    BIN: bin.replaceAll("'", "'\\''"),
    TODO_DIR: config.todoDir,
    CONFIG: join2(home, "config.json"),
    SKILL_DIR: join2(home, "skill"),
    HUB_SPACE: config.hubSpace,
    VERSION: mod_default.version,
    ...Object.fromEntries(Object.entries(tags2).map(([k, v]) => [`TAG_${k}`, "#" + v])),
    ...Object.fromEntries(Object.entries(events).map(([k, v]) => [`EVENT_${k}`, v])),
    DECISION_LINE: promptLine(lang, "decision", "YYYY-MM-DD", "…", "user"),
    FEEDBACK_LINE: promptLine(lang, "feedback", "YYYY-MM-DD", "…"),
    COMMENT_LINE: promptLine(lang, "comment", "YYYY-MM-DD", "…", "pending"),
    RESOLVED_LINE: promptLine(lang, "comment", "YYYY-MM-DD", "…", "resolved"),
    REPLY_LINE: promptLine(lang, "reply", "YYYY-MM-DD", "…", "leader"),
    STATUS_LINE: promptLine(lang, "status", "YYYY-MM-DD", "…", "leader"),
    REPORT_LINE: promptLine(lang, "report", "YYYY-MM-DD", "…", "leader")
  };
}
// ../mods/docket/bin/attachments.js
import { createHash } from "node:crypto";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, renameSync, rmSync, statSync as statSync2, writeFileSync } from "node:fs";
import { basename, extname, join as join3 } from "node:path";
var limit = 10 * 1024 * 1024;
function matchesType(bytes, ext) {
  switch (ext) {
    case "png":
      return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "jpg":
      return bytes.subarray(0, 3).toString("hex") === "ffd8ff";
    case "gif":
      return ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
    case "webp":
      return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    case "svg":
      return /^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE\s+svg\b[^>]*>\s*)*<svg(?=[\s/>])/.test(bytes.toString("utf8"));
    default:
      return false;
  }
}
function storeImage(file, dir) {
  const ext = extname(file).slice(1).toLowerCase().replace(/^jpeg$/, "jpg");
  const stat = statSync2(file);
  if (!stat.isFile() || stat.size > limit)
    throw Error("Expected an image file of at most 10 MiB.");
  const bytes = readFileSync2(file);
  if (bytes.length > limit || !matchesType(bytes, ext))
    throw Error("Expected a PNG, JPEG, GIF, WebP or SVG matching its extension (max 10 MiB).");
  const name = createHash("sha256").update(bytes).digest("hex") + "." + ext;
  mkdirSync2(dir, { recursive: true });
  const dest = join3(dir, name);
  if (!existsSync2(dest)) {
    const tmp = dest + "." + process.pid + ".tmp";
    try {
      writeFileSync(tmp, bytes);
      renameSync(tmp, dest);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  return name;
}
async function attachImage(config, selected, file, caption, source) {
  const path = storeImage(file, resolveAttachmentDir(config.dataHome));
  const note = { path, source, caption: (caption?.trim() || basename(file)).replace(/[\r\n]+/g, " ") };
  await writeItem(config, selected, "attach", note, ymd(new Date));
  return path;
}
// roles/zh/leader.md
var leader_default = "# Docket 负责会话说明\n\n你负责 {{PROJECT}}。收到通知后重读 `{{TODO_DIR}}/<项目>.md`，用 Paseo 的 `list_agents`、`get_agent_status` 核对执行会话。只处理当前项目；中枢派发时须指定已有 leader 的项目。\n\n## 现状与汇报\n\n每条事项详情的第一行是现状：`{{STATUS_LINE}}`。用一到三句写清做到哪一步、等用户做什么（没有就不写）、下一步。用户平时只看这一行，它要能脱离对话看懂。派发、核实执行结果、加或去 `{{TAG_approval}}`、`{{TAG_intervention}}`、`{{TAG_acceptance}}`、验收收尾之后，都要改写现状。每条事项只有一条现状，原地改写，不追加。\n\n每次向用户汇报时，同时追加一条 `> {{REPORT_LINE}}` 作为过程记录。面板把汇报、决定、评论、回复、验收意见和附图按时间倒序放在“详细过程”里。不要手改现状行。\n\n改写现状时调用 `docket_status`，传项目、当前整行、nth 和 status；向用户汇报时再传 report。\n\n## 确认与派发\n\n事项标题行用 `- [ ] 标题`，下一行缩进写详情，缩进的引用行写给执行者的指令。子项多缩进两个空格，期限用 `@YYYY-MM-DD`，前置事项用全局唯一的 `id:`，依赖用 `dep:`。需要用户同意的工作先标 `{{TAG_approval}}`，等用户在面板确认。确认后重读当前整行，依赖完成再调用 `docket_dispatch`，传项目键、整行（含缩进）和可选的 provider。同文件完全相同的行用从零起算的 nth 区分。续推原执行者用 to 指定其 Paseo ID。工具会写入 agent: 并给执行者汇报方式。\n\n收到 `[docket 汇报 from …]` 时，核对来源、成果和证据。达到验收条件后写下结论，给事项加 `{{TAG_acceptance}}`，由用户在面板验收。\n\n## 验收收尾\n\n收到验收通知后核对事项已勾选并带有 done: 日期，检查已解锁的依赖，把结果告诉用户。一条通知列出多个标题时（用户按项目全部通过），逐条核对收尾，最后合并成一次汇报。\n\n## 打回后续办\n\n重读事项中的 `> {{FEEDBACK_LINE}}`。面板优先把原任务和意见发回原执行会话。收到改派通知时核实原会话状态，再续推或重新派发。\n\n## 用户拍板\n\n需要用户决定时，加 `{{TAG_intervention}}`，在引用行写明问题。用户在面板拍板后，重读 `> {{DECISION_LINE}}`，按记录的决定推进。\n\n## 处理评论\n\n重读待处理的 `> {{COMMENT_LINE}}`，处理后调用 `docket_comment_done`，传项目、当前整行、nth 和一句话回复。同一事项的待处理评论会一起标为已处理。\n";
// roles/en/leader.md
var leader_default2 = "# Docket leader guide\n\nYou coordinate {{PROJECT}}. On each notification, reread `{{TODO_DIR}}/<project>.md` and check the worker with Paseo's `list_agents` and `get_agent_status`. Work in your assigned project. A hub can dispatch to a project with an appointed leader.\n\n## Status and reports\n\nThe first detail line of every item is its status: `{{STATUS_LINE}}`. In one to three sentences, say where the work stands, what the user needs to do (omit this if nothing) and the next step. The user reads only this line day to day, so it must make sense without the conversation. Rewrite it after you dispatch, verify a worker's result, add or remove `{{TAG_approval}}`, `{{TAG_intervention}}` or `{{TAG_acceptance}}`, and finish acceptance cleanup. Each item has one status, rewritten in place rather than appended.\n\nWhenever you report to the user, also append `> {{REPORT_LINE}}` as a record. The panel lists reports, decisions, comments, replies, review feedback and attachments newest first under History. Do not edit the status line by hand.\n\nTo rewrite the status, call `docket_status` with the project, current full line, nth and status. Add report when you report to the user.\n\n## Confirmation and dispatch\n\nUse `- [ ] Title` for an item, an indented line for details and an indented blockquote for worker instructions. Indent children two more spaces. Use `@YYYY-MM-DD` for a deadline, a globally unique `id:` for a prerequisite and `dep:` for dependencies. Mark work needing approval with `{{TAG_approval}}`. After the user confirms in the panel, reread the exact line. Once dependencies are complete, call `docket_dispatch` with the project key, the entire line including indentation, and an optional provider. Use zero-based nth for identical lines in one file. To continue in an existing session, pass its Paseo ID as to. Dispatch records agent: and tells the worker how to report.\n\nWhen a `[docket 汇报 from …]` message arrives, verify the sender, outcome and evidence. Record the result and add `{{TAG_acceptance}}` when ready for the user to accept in the panel.\n\n## Acceptance and cleanup\n\nOn acceptance, verify the checkbox and done: date, check which dependencies have cleared, and report the result to the user. If one notice lists several titles (the user accepted a whole project), verify and wrap up each, then send one combined report.\n\n## Requested changes\n\nRead the saved `> {{FEEDBACK_LINE}}`. The panel sends the task and feedback to the original worker when available. If you receive a reassignment notice, check the original session before resuming or dispatching again.\n\n## User decisions\n\nAdd `{{TAG_intervention}}` and quote the question when the user needs to decide. After a panel decision, read `> {{DECISION_LINE}}` and follow the recorded answer.\n\n## Handling comments\n\nAddress the pending `> {{COMMENT_LINE}}`, then call `docket_comment_done` with the project, current full line, nth and a one-sentence reply. This resolves all pending comments on the selected item.\n";
export {
  ymd,
  writeItem,
  wakeMessages,
  unmetDeps,
  unflag,
  ui,
  treeShape,
  treeContext,
  toggle,
  timeline,
  threadHeading,
  threadEntry,
  tags,
  summary,
  subProgress,
  slug,
  setStatus,
  setAgent,
  roles,
  roleValues,
  resolveDataHome,
  resolveComments,
  resolveComment,
  resolveAttachmentDir,
  renameItem,
  remove,
  readJson,
  reach,
  protocol,
  promptLine,
  projectJump,
  projectFile,
  progressState,
  pendingPriority,
  parseFile,
  parse,
  neededIds,
  moveItem,
  moveBranch,
  localTag,
  loadItems,
  loadConfig,
  listFiles,
  leader_default as leaderZh,
  leader_default2 as leaderEn,
  lastActivity,
  language,
  kinds,
  keyOf,
  itemViews,
  isDue,
  intactBranches,
  findItem,
  expandHome,
  effectiveStates,
  dueLabel,
  dueDate,
  dispatchTask,
  depGraph,
  cutItem,
  checkDispatch,
  checkAction,
  attachmentLine,
  attachmentFields,
  attachmentEntry,
  attachmentDir,
  attachImage,
  assignAgent,
  archive,
  answerDecision,
  addPromptLine,
  addComment,
  addChild,
  add,
  acceptSnapshot,
  acceptMany,
  acceptFiles,
  FLAGS
};
