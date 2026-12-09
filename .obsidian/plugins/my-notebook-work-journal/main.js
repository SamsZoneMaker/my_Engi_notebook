// My Notebook 工作台：任务工单、每日记录、任务总览（甘特图）、周期报告、Dashboard、图片粘贴命名、编辑热力图。
// 数据全部是普通 Markdown：任务 = 10_Work/任务/*.md，记录 = 80_Periodic/Daily/YYYY-MM-DD.md 的「## 工作记录」小节。

//#region pure —— 纯函数，tests/run-tests.js 会单独抽出来测试，不要在这里引用 obsidian
const PERIODS = ["week", "month", "quarter", "half", "year"];
const LABELS = { week: "周报", month: "月报", quarter: "季度报", half: "半年报", year: "年报" };
const KINDS = ["进展", "成果", "阻塞", "下一步"];
const REPORT_ORDER = ["成果", "阻塞", "进展", "下一步"];
const STATUSES = ["待开始", "进行中", "暂停", "已完成"];
const STATUS_ORDER = ["进行中", "待开始", "暂停", "已完成"];
const MISC = "杂项";
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function pad(n, width = 2) {
  return String(n).padStart(width, "0");
}

function dateKey(date) {
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

function dayFrom(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const date = new Date(key + "T12:00:00");
  return dateKey(date) === key ? date : null;
}

function addDays(date, count) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count, 12);
}

function diffDays(fromKey, toKey) {
  const a = dayFrom(fromKey), b = dayFrom(toKey);
  if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
}

function periodRange(date, period) {
  const year = date.getFullYear();
  const month = date.getMonth();
  if (period === "week") {
    const start = addDays(date, -((date.getDay() + 6) % 7));
    return [dateKey(start), dateKey(addDays(start, 6))];
  }
  const width = { month: 1, quarter: 3, half: 6, year: 12 }[period];
  if (!width) throw new Error("未知的汇报周期：" + period);
  const startMonth = Math.floor(month / width) * width;
  return [dateKey(new Date(year, startMonth, 1, 12)), dateKey(new Date(year, startMonth + width, 0, 12))];
}

// 任务总览的时间段：week/month/quarter 取自然周期，half6 = 近 6 个月（含本月）
function rangePreset(preset, today) {
  if (preset === "half6") {
    return [dateKey(new Date(today.getFullYear(), today.getMonth() - 5, 1, 12)), periodRange(today, "month")[1]];
  }
  return periodRange(today, preset);
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return [d.getUTCFullYear(), Math.ceil(((d - yearStart) / 86400000 + 1) / 7)];
}

function reportName(period, date) {
  const y = date.getFullYear();
  if (period === "week") {
    const [wy, w] = isoWeek(date);
    return wy + "-W" + pad(w) + "·" + LABELS.week;
  }
  if (period === "month") return y + "-" + pad(date.getMonth() + 1) + "·" + LABELS.month;
  if (period === "quarter") return y + "-Q" + (Math.floor(date.getMonth() / 3) + 1) + "·" + LABELS.quarter;
  if (period === "half") return y + "-H" + (date.getMonth() < 6 ? 1 : 2) + "·" + LABELS.half;
  if (period === "year") return y + "·" + LABELS.year;
  throw new Error("未知的汇报周期：" + period);
}

function isFence(line) {
  return /^ {0,3}(`{3,}|~{3,})/.exec(line);
}

// 解析 Daily 的「## 工作记录」小节：- [[任务]]｜类型｜内容 或 - 杂项｜类型｜内容
function parseEntries(content) {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex(line => /^## 工作记录\s*$/.test(line));
  if (start < 0) return [];
  const entries = [];
  let fence = null;
  for (const line of lines.slice(start + 1)) {
    const marker = isFence(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    if (/^#{1,2}(?:\s|$)/.test(line)) break;
    const row = /^[-*] (\[\[[^\]\r\n]+\]\]|杂项)\s*｜\s*(进展|成果|阻塞|下一步)\s*｜(.+)$/.exec(line);
    if (!row || !row[3].trim()) continue;
    const target = row[1] === MISC ? MISC : row[1].slice(2, -2).split("|")[0].split("#")[0].trim();
    entries.push({ target, kind: row[2], text: row[3].trim() });
  }
  return entries;
}

// 把一行记录追加到「## 工作记录」小节末尾（没有该小节就建一个）
function insertEntry(content, line) {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex(l => /^## 工作记录\s*$/.test(l));
  if (start < 0) {
    return content.replace(/\s*$/, "") + newline + newline + "## 工作记录" + newline + newline + line + newline;
  }
  let end = lines.length;
  let fence = null;
  for (let i = start + 1; i < lines.length; i++) {
    const marker = isFence(lines[i]);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (!fence && /^#{1,6}\s/.test(lines[i])) { end = i; break; }
  }
  let last = end - 1;
  while (last > start && !lines[last].trim()) last--;
  const before = lines.slice(0, last + 1);
  if (last === start) before.push("");
  const after = lines.slice(end);
  const tail = after.length ? ["", ...after] : [""];
  return [...before, line, ...tail].join(newline);
}

function dailyContent(key) {
  return "---\ntype: daily\ndate: " + key + "\n---\n## 工作记录\n\n## 随手记\n\n";
}

function taskContent({ name, project, start, due, goal }) {
  const yaml = value => (value ? " " + (/[:#\[\]{}&*!|>'"%@`,]/.test(value) ? JSON.stringify(value) : value) : "");
  return "---\n" +
    "type: task\n" +
    "status: 进行中\n" +
    "project:" + yaml(project) + "\n" +
    "start:" + yaml(start) + "\n" +
    "due:" + yaml(due) + "\n" +
    "end:\n" +
    "---\n" +
    "> [!abstract] 目标\n> " + (goal || "") + "\n\n" +
    "## 待办\n\n- [ ] #task \n\n" +
    "## 工作台\n\n```work-journal\n{\"view\":\"task\"}\n```\n";
}

function invalidName(name) {
  return !name || /[\\/:*?"<>|#^[\]]/.test(name) || name.startsWith(".") || name.endsWith(".");
}

function safeFileName(name) {
  return name.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "");
}

function stamp(date) {
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) +
    pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
}

// 图片名：用户输入优先；留空用「笔记名-YYYYMMDDHHmmss」
function imageBaseName(input, noteName, date) {
  const typed = safeFileName(input || "");
  return typed || safeFileName(noteName) + "-" + stamp(date);
}

// 附件目录镜像笔记所在目录：10_Work/Taishan/a.md -> assets/10_Work/Taishan
function assetFolder(notePath, root = "assets") {
  const parts = notePath.split("/");
  parts.pop();
  if (parts[0] === root) parts.shift();
  return [root, ...parts].join("/");
}

function imageExtension(file) {
  const fromName = /\.([A-Za-z0-9]+)$/.exec(file.name || "");
  if (fromName) return fromName[1].toLowerCase();
  const fromType = /^image\/([a-z0-9+.-]+)/.exec(file.type || "");
  if (!fromType) return "png";
  return { jpeg: "jpg", "svg+xml": "svg" }[fromType[1]] || fromType[1];
}

// 重名自动加 -1、-2
function uniquePath(exists, folder, base, ext) {
  let path = folder + "/" + base + "." + ext;
  for (let i = 1; exists(path); i++) path = folder + "/" + base + "-" + i + "." + ext;
  return path;
}

const PRIORITY = { "🔺": 5, "⏫": 4, "🔼": 3, "🔽": 1, "⏬": 0 };

// 解析一个复选框行（Tasks 插件 emoji 格式）
function parseTodo(line) {
  const m = /^(\s*(?:[-*+]|\d+[.)]) \[)(.)(\] )(.*)$/.exec(line);
  if (!m) return null;
  const body = m[4];
  const due = /📅\s*(\d{4}-\d{2}-\d{2})/.exec(body);
  const prio = /[🔺⏫🔼🔽⏬]/u.exec(body);
  const text = body
    .replace(/#task\b/g, "")
    .replace(/[📅⏳🛫➕✅❌]\s*\d{4}-\d{2}-\d{2}/gu, "")
    .replace(/🆔\s*\S+/gu, "")
    .replace(/[🔺⏫🔼🔽⏬🔁]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    status: m[2],
    done: m[2] !== " " && m[2] !== "/",
    isTask: /#task\b/.test(body),
    due: due ? due[1] : null,
    priority: prio ? PRIORITY[prio[0]] : 2,
    text,
  };
}

function completeTodoLine(line, todayKey) {
  return line.replace(/^(\s*(?:[-*+]|\d+[.)]) \[)[ /](\] )/, "$1x$2").replace(/\s*$/, "") + " ✅ " + todayKey;
}

function relativeDay(key, todayKey) {
  const n = diffDays(key, todayKey);
  if (n === null) return "暂无记录";
  if (n === 0) return "今天";
  if (n === 1) return "昨天";
  if (n < 0) return key;
  return n + " 天前";
}

// 报告纯文本：按任务分组，再按 成果/阻塞/进展/下一步
function reportPlainText(title, groups) {
  const out = [title];
  for (const group of groups) {
    out.push("");
    out.push("【" + group.name + "】" + (group.project ? "（" + group.project + "）" : ""));
    for (const kind of REPORT_ORDER) {
      const rows = group.rows.filter(row => row.kind === kind);
      if (!rows.length) continue;
      out.push(kind + "：");
      for (const row of rows) out.push("  - " + row.day.slice(5) + " " + plainMarkdown(row.text));
    }
  }
  return out.join("\n");
}

function plainMarkdown(text) {
  return text
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/!?\[\[([^\]]+)\]\]/g, (_, p) => p.split("#")[0].split("/").pop())
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "");
}
//#endregion pure

const { Plugin, Modal, Notice, TFile, TFolder, MarkdownRenderer, MarkdownRenderChild, debounce } = require("obsidian");

const TASK_DIR = "10_Work/任务";
const WORK_DIR = "10_Work";
const OVERVIEW = "10_Work/任务总览.md";
const DAILY = "80_Periodic/Daily";
const REPORTS = "80_Periodic/Reports";
const INBOX = "00_Inbox";
const INDEX = "90_System/笔记索引.base";
const TODO_LIST = "90_System/任务清单.md";
const KNOWLEDGE_TEMPLATE = "90_System/Templates/知识笔记.md";
const ASSETS = "assets";
const DASHBOARD = "Dashboard.md";
const ACTIVITY_DIR = "90_System/activity";
const HEAT_WEEKS = 53;

function basePath(path) {
  return path.replace(/\.md$/i, "");
}

function noteTitle(path) {
  return basePath(path).split("/").at(-1);
}

function today() {
  return dateKey(new Date());
}

function chineseDate(date) {
  return (date.getMonth() + 1) + "月" + date.getDate() + "日 星期" + WEEKDAYS[date.getDay()];
}

// ---------------------------------------------------------------- 弹窗

class FormModal extends Modal {
  constructor(app, title) {
    super(app);
    this.title = title;
  }

  field(form, label, tag, attr = {}) {
    const wrap = form.createEl("label", { cls: "wj-field" });
    wrap.createSpan({ text: label, cls: "wj-field-label" });
    return wrap.createEl(tag, { attr });
  }

  onClose() {
    this.contentEl.empty();
  }
}

class EntryModal extends FormModal {
  constructor(plugin, taskPath) {
    super(plugin.app, "记一条");
    this.plugin = plugin;
    this.taskPath = taskPath;
  }

  onOpen() {
    const { contentEl, plugin } = this;
    this.modalEl.addClass("wj-modal");
    contentEl.createEl("h3", { text: "记一条" });
    const form = contentEl.createEl("form", { cls: "wj-form" });
    const task = this.field(form, "任务", "select");
    const tasks = plugin.tasks().filter(t => t.status !== "已完成");
    for (const t of tasks) {
      task.createEl("option", { text: t.name + (t.status === "进行中" ? "" : "（" + t.status + "）"), value: t.path });
    }
    task.createEl("option", { text: MISC, value: MISC });
    const done = plugin.tasks().filter(t => t.status === "已完成");
    if (this.taskPath && done.some(t => t.path === this.taskPath)) {
      const t = done.find(x => x.path === this.taskPath);
      task.createEl("option", { text: t.name + "（已完成）", value: t.path });
    }
    if (this.taskPath && [...task.options].some(o => o.value === this.taskPath)) task.value = this.taskPath;
    const row = form.createDiv({ cls: "wj-form-row" });
    const kind = this.field(row, "类型", "select");
    for (const k of KINDS) kind.createEl("option", { text: k, value: k });
    const date = this.field(row, "日期", "input", { type: "date", required: "" });
    date.value = today();
    const text = this.field(form, "内容", "textarea", { rows: "3", required: "", placeholder: "做了什么 / 结果是什么。可以写 [[双链]]。Ctrl+Enter 保存" });
    const actions = form.createDiv({ cls: "wj-form-actions" });
    const submit = actions.createEl("button", { text: "保存", cls: "mod-cta", attr: { type: "submit" } });
    const save = async () => {
      submit.disabled = true;
      try {
        await plugin.capture(date.value, task.value, kind.value, text.value);
        new Notice("已记到 " + date.value);
        this.close();
      } catch (error) {
        new Notice(error.message);
      } finally {
        submit.disabled = false;
      }
    };
    form.addEventListener("submit", event => { event.preventDefault(); save(); });
    text.addEventListener("keydown", event => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(); }
    });
    window.setTimeout(() => text.focus(), 0);
  }
}

class TaskModal extends FormModal {
  constructor(plugin) {
    super(plugin.app, "新建任务");
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl, plugin } = this;
    this.modalEl.addClass("wj-modal");
    contentEl.createEl("h3", { text: "新建任务" });
    const form = contentEl.createEl("form", { cls: "wj-form" });
    const name = this.field(form, "任务名", "input", { required: "", placeholder: "例如：Taishan·EVB 回归测试" });
    const project = this.field(form, "所属项目（可空）", "input", { list: "wj-projects", placeholder: "选择或直接输入" });
    const list = form.createEl("datalist", { attr: { id: "wj-projects" } });
    for (const p of plugin.projects()) list.createEl("option", { value: p });
    const row = form.createDiv({ cls: "wj-form-row" });
    const start = this.field(row, "开始", "input", { type: "date", required: "" });
    start.value = today();
    const due = this.field(row, "截止（可空）", "input", { type: "date" });
    const goal = this.field(form, "一句话目标（可空）", "input", { placeholder: "做完是什么样子" });
    const actions = form.createDiv({ cls: "wj-form-actions" });
    const submit = actions.createEl("button", { text: "建立任务", cls: "mod-cta", attr: { type: "submit" } });
    form.addEventListener("submit", event => {
      event.preventDefault();
      submit.disabled = true;
      plugin.createTask({ name: name.value.trim(), project: project.value.trim(), start: start.value, due: due.value, goal: goal.value.trim() })
        .then(file => { this.close(); return plugin.open(file); })
        .catch(error => new Notice(error.message))
        .finally(() => { submit.disabled = false; });
    });
    window.setTimeout(() => name.focus(), 0);
  }
}

class NoteModal extends FormModal {
  constructor(plugin, task) {
    super(plugin.app, "新建关联笔记");
    this.plugin = plugin;
    this.task = task;
  }

  onOpen() {
    const { contentEl, plugin, task } = this;
    this.modalEl.addClass("wj-modal");
    contentEl.createEl("h3", { text: "新建关联笔记" });
    contentEl.createEl("p", { cls: "wj-muted", text: "笔记会带上 task: [[" + task.name + "]]，在任务工作台的「相关笔记」里出现。" });
    const form = contentEl.createEl("form", { cls: "wj-form" });
    const name = this.field(form, "笔记名", "input", { required: "", placeholder: "主题·子题" });
    const folder = this.field(form, "放在", "select");
    const folders = plugin.noteFolders();
    for (const f of folders) folder.createEl("option", { text: f, value: f });
    const preferred = task.project && folders.find(f => f === WORK_DIR + "/" + task.project);
    folder.value = preferred || INBOX;
    const actions = form.createDiv({ cls: "wj-form-actions" });
    const submit = actions.createEl("button", { text: "创建并打开", cls: "mod-cta", attr: { type: "submit" } });
    form.addEventListener("submit", event => {
      event.preventDefault();
      submit.disabled = true;
      plugin.createRelatedNote(task, folder.value, name.value.trim())
        .then(() => this.close())
        .catch(error => new Notice(error.message))
        .finally(() => { submit.disabled = false; });
    });
    window.setTimeout(() => name.focus(), 0);
  }
}

class ImageNameModal extends Modal {
  constructor(app, file, fallback, resolve) {
    super(app);
    this.file = file;
    this.fallback = fallback;
    this.resolve = resolve;
    this.answered = false;
  }

  onOpen() {
    this.modalEl.addClass("wj-modal", "wj-image-modal");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "图片命名" });
    const url = URL.createObjectURL(this.file);
    this.url = url;
    contentEl.createEl("img", { cls: "wj-image-preview", attr: { src: url } });
    const form = contentEl.createEl("form", { cls: "wj-form" });
    const input = form.createEl("input", { attr: { placeholder: this.fallback, "aria-label": "图片名" } });
    form.createEl("p", { cls: "wj-muted", text: "回车确认；留空回车使用上面的默认名；Esc 取消粘贴。" });
    form.addEventListener("submit", event => {
      event.preventDefault();
      this.answered = true;
      this.resolve(input.value);
      this.close();
    });
    window.setTimeout(() => input.focus(), 0);
  }

  onClose() {
    if (this.url) URL.revokeObjectURL(this.url);
    if (!this.answered) this.resolve(null);
    this.contentEl.empty();
  }
}

// ---------------------------------------------------------------- 插件

class WorkJournal extends Plugin {
  async onload() {
    this.entryCache = new Map();
    this.pending = new Map();

    // 热力图：每台电脑写自己的 activity-<设备>.json，显示时合并（git 同步不冲突）
    let device = this.app.loadLocalStorage("work-journal-device");
    if (!device) {
      device = Math.random().toString(36).slice(2, 10);
      this.app.saveLocalStorage("work-journal-device", device);
    }
    this.activityPath = ACTIVITY_DIR + "/activity-" + device + ".json";
    this.activity = {};
    this.otherActivity = {};
    await this.loadActivity();
    this.writeActivity = Promise.resolve();
    this.flushActivity = debounce(() => {
      const text = JSON.stringify({ device: this.activityPath, activity: this.activity }, null, 1);
      this.writeActivity = this.writeActivity.catch(() => {}).then(async () => {
        const adapter = this.app.vault.adapter;
        if (!(await adapter.exists(ACTIVITY_DIR))) await adapter.mkdir(ACTIVITY_DIR);
        await adapter.write(this.activityPath, text);
      });
      this.writeActivity.catch(error => console.error("Work Journal activity save failed", error));
    }, 1000, true);

    this.refresh = debounce(() => this.app.workspace.trigger("work-journal:refresh"), 400, true);

    this.registerMarkdownCodeBlockProcessor("work-journal", (source, el, ctx) => this.mountView(source, el, ctx));

    // 只统计在编辑器里真正改过的笔记；git pull / 脚本改写不计入
    this.registerEvent(this.app.workspace.on("editor-change", (editor, info) => {
      const file = info?.file;
      if (!(file instanceof TFile) || file.extension !== "md") return;
      if (this.trackEdit(today(), file.path)) this.flushActivity();
    }));
    this.registerEvent(this.app.workspace.on("editor-paste", (evt, editor, info) => this.onPaste(evt, editor, info)));
    this.registerEvent(this.app.workspace.on("editor-drop", (evt, editor, info) => this.onDrop(evt, editor, info)));

    this.registerEvent(this.app.metadataCache.on("changed", () => this.refresh()));
    this.registerEvent(this.app.vault.on("create", () => this.refresh()));
    this.registerEvent(this.app.vault.on("rename", () => this.refresh()));
    this.registerEvent(this.app.vault.on("delete", () => this.refresh()));

    this.app.workspace.onLayoutReady(() => {
      this.run(() => this.daily(today()));
      this.refresh();
    });

    this.addRibbonIcon("pencil-line", "记一条工作", () => new EntryModal(this, this.activeTask()).open());

    this.command("quick-entry", "记一条工作", () => new EntryModal(this, this.activeTask()).open());
    this.command("new-task", "新建任务", () => new TaskModal(this).open());
    this.command("open-today", "打开今日日志", async () => this.open(await this.daily(today())));
    this.command("open-overview", "打开任务总览", async () => this.open(await this.overview()));
    this.command("open-dashboard", "打开 Dashboard", async () => {
      const file = this.app.vault.getAbstractFileByPath(DASHBOARD);
      if (file instanceof TFile) await this.open(file);
    });
    for (const period of PERIODS) {
      this.command("report-" + period, "打开本期" + LABELS[period], () => this.report(period));
    }
  }

  onunload() {
    this.flushActivity?.run?.();
  }

  command(id, name, action) {
    this.addCommand({ id, name, callback: () => this.run(action) });
  }

  run(action) {
    return Promise.resolve().then(action).catch(error => {
      console.error(error);
      new Notice(error.message);
    });
  }

  // ------------------------------------------------------------ 热力图数据

  async loadActivity() {
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(ACTIVITY_DIR))) return;
    const { files } = await adapter.list(ACTIVITY_DIR);
    for (const path of files) {
      if (!path.endsWith(".json")) continue;
      try {
        const activity = JSON.parse(await adapter.read(path))?.activity || {};
        if (path === this.activityPath) this.activity = activity;
        else for (const [day, list] of Object.entries(activity)) {
          const merged = this.otherActivity[day] ??= [];
          for (const item of list) if (!merged.includes(item)) merged.push(item);
        }
      } catch (error) {
        console.error("Work Journal activity read failed: " + path, error);
      }
    }
  }

  trackEdit(day, path) {
    const list = this.activity[day] ??= [];
    if (list.includes(path)) return false;
    list.push(path);
    return true;
  }

  dayActivity(day) {
    return new Set([...(this.activity[day] || []), ...(this.otherActivity[day] || [])]).size;
  }

  // ------------------------------------------------------------ 文件工具

  async folder(path) {
    if (!path) return;
    const entry = this.app.vault.getAbstractFileByPath(path);
    if (entry instanceof TFolder) return;
    if (entry) throw new Error("目录路径已被文件占用：" + path);
    await this.folder(path.split("/").slice(0, -1).join("/"));
    try { await this.app.vault.createFolder(path); } catch (error) {
      if (!(this.app.vault.getAbstractFileByPath(path) instanceof TFolder)) throw error;
    }
  }

  ensure(path, content) {
    if (this.pending.has(path)) return this.pending.get(path);
    const operation = this.createMissing(path, content).finally(() => this.pending.delete(path));
    this.pending.set(path, operation);
    return operation;
  }

  async createMissing(path, content) {
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    if (existing) throw new Error("笔记路径已被目录占用：" + path);
    await this.folder(path.split("/").slice(0, -1).join("/"));
    try { return await this.app.vault.create(path, content); } catch (error) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) return file;
      throw error;
    }
  }

  open(file, newLeaf = false) {
    return this.app.workspace.getLeaf(newLeaf).openFile(file);
  }

  openPath(path, from, event) {
    return this.app.workspace.openLinkText(basePath(path), from || "", !!(event && (event.ctrlKey || event.metaKey)));
  }

  daily(key) {
    return this.ensure(DAILY + "/" + key + ".md", dailyContent(key));
  }

  overview() {
    return this.ensure(OVERVIEW, "---\ntype: dashboard\n---\n```work-journal\n{\"view\":\"overview\"}\n```\n");
  }

  noteFolders() {
    const skip = /^(\.|assets|80_Periodic|90_System|99_Archive)|\/任务$/;
    return this.app.vault.getAllLoadedFiles()
      .filter(f => f instanceof TFolder && f.path !== "/" && !skip.test(f.path))
      .map(f => f.path)
      .sort((a, b) => a.localeCompare(b, "zh-CN"));
  }

  // ------------------------------------------------------------ 任务

  tasks() {
    return this.app.vault.getMarkdownFiles()
      .filter(file => file.path.startsWith(TASK_DIR + "/"))
      .map(file => {
        const fm = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
        if (fm.type && fm.type !== "task") return null;
        const str = v => (v == null ? "" : String(v).trim());
        return {
          path: file.path, file, name: file.basename,
          status: STATUSES.includes(str(fm.status)) ? str(fm.status) : "进行中",
          project: str(fm.project), start: str(fm.start) || dateKey(new Date(file.stat.ctime)),
          due: str(fm.due), end: str(fm.end),
        };
      })
      .filter(Boolean)
      .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.start.localeCompare(b.start));
  }

  task(path) {
    return this.tasks().find(t => t.path === path);
  }

  projects() {
    const set = new Set();
    for (const t of this.tasks()) if (t.project) set.add(t.project);
    const work = this.app.vault.getAbstractFileByPath(WORK_DIR);
    if (work instanceof TFolder) for (const child of work.children) {
      if (child instanceof TFolder && child.name !== "任务") set.add(child.name);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "zh-CN"));
  }

  activeTask() {
    const path = this.app.workspace.getActiveFile()?.path;
    return path && this.task(path) ? path : undefined;
  }

  async createTask({ name, project, start, due, goal }) {
    if (invalidName(name)) throw new Error("任务名不能为空，也不能包含 \\ / : * ? \" < > | # ^ [ ]");
    if (!dayFrom(start)) throw new Error("请填写开始日期");
    if (due && !dayFrom(due)) throw new Error("截止日期无效");
    const path = TASK_DIR + "/" + name + ".md";
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error("同名任务已存在：" + name);
    await this.folder(TASK_DIR);
    const file = await this.app.vault.create(path, taskContent({ name, project, start, due, goal }));
    new Notice("已建立任务：" + name);
    return file;
  }

  async setStatus(task, status) {
    await this.app.fileManager.processFrontMatter(task.file, fm => {
      fm.status = status;
      if (status === "已完成") fm.end = fm.end || today();
      else fm.end = null;
    });
  }

  linkFor(task) {
    const same = this.app.vault.getMarkdownFiles().filter(f => f.basename === task.name);
    return same.length > 1 ? "[[" + basePath(task.path) + "|" + task.name + "]]" : "[[" + task.name + "]]";
  }

  async capture(key, taskPath, kind, input) {
    const text = input.replace(/\s*\r?\n\s*/g, " ").trim();
    if (!dayFrom(key) || !KINDS.includes(kind) || !text) throw new Error("请填写日期、类型和内容");
    let scope = MISC;
    if (taskPath !== MISC) {
      const task = this.task(taskPath);
      if (!task) throw new Error("任务不存在或已移动，请重新选择");
      scope = this.linkFor(task);
    }
    const file = await this.daily(key);
    await this.app.vault.process(file, content => insertEntry(content, "- " + scope + "｜" + kind + "｜" + text));
    if (this.trackEdit(today(), file.path)) this.flushActivity();
  }

  async createRelatedNote(task, folder, name) {
    if (invalidName(name)) throw new Error("笔记名不能为空，也不能包含 \\ / : * ? \" < > | # ^ [ ]");
    const path = folder + "/" + name + ".md";
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error("同名笔记已存在");
    let file;
    const templater = this.app.plugins?.plugins?.["templater-obsidian"]?.templater;
    const template = this.app.vault.getAbstractFileByPath(KNOWLEDGE_TEMPLATE);
    if (templater?.create_new_note_from_template && template instanceof TFile) {
      const parent = this.app.vault.getAbstractFileByPath(folder);
      file = await templater.create_new_note_from_template(template, parent, name, false);
    }
    if (!(file instanceof TFile)) {
      file = await this.app.vault.create(path, "---\ntype: knowledge\ncreated: " + today() + "\n---\n> [!abstract] 要点\n> \n");
    }
    await this.app.fileManager.processFrontMatter(file, fm => {
      const link = this.linkFor(task);
      const current = Array.isArray(fm.task) ? fm.task : fm.task ? [fm.task] : [];
      if (!current.includes(link)) current.push(link);
      fm.task = current;
    });
    await this.open(file, true);
  }

  // ------------------------------------------------------------ 日志与待办数据

  dailyFiles(start, end) {
    const folder = this.app.vault.getAbstractFileByPath(DAILY);
    if (!(folder instanceof TFolder)) return [];
    return folder.children
      .filter(f => f instanceof TFile && f.extension === "md" && dayFrom(f.basename))
      .filter(f => (!start || f.basename >= start) && (!end || f.basename <= end))
      .sort((a, b) => b.basename.localeCompare(a.basename));
  }

  async entries(start, end) {
    const files = this.dailyFiles(start, end);
    const rows = await Promise.all(files.map(async file => {
      const cached = this.entryCache.get(file.path);
      let parsed;
      if (cached && cached.mtime === file.stat.mtime) parsed = cached.entries;
      else {
        parsed = parseEntries(await this.app.vault.cachedRead(file));
        this.entryCache.set(file.path, { mtime: file.stat.mtime, entries: parsed });
      }
      return parsed.map(entry => {
        const dest = entry.target === MISC ? null : this.app.metadataCache.getFirstLinkpathDest(entry.target, file.path);
        return { ...entry, day: file.basename, file, taskPath: entry.target === MISC ? MISC : dest?.path || entry.target };
      });
    }));
    return rows.flat();
  }

  async todos(filter) {
    const out = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (/^(90_System\/Templates|99_Archive)\//.test(file.path)) continue;
      const cache = this.app.metadataCache.getFileCache(file);
      const items = cache?.listItems?.filter(item => item.task === " " || item.task === "/");
      if (!items?.length || (filter && !filter(file, cache))) continue;
      const lines = (await this.app.vault.cachedRead(file)).split(/\r?\n/);
      for (const item of items) {
        const line = lines[item.position.start.line];
        const todo = line && parseTodo(line);
        if (todo && !todo.done) out.push({ ...todo, file, line: item.position.start.line, raw: line });
      }
    }
    return out;
  }

  async completeTodo(todo) {
    let changed = false;
    await this.app.vault.process(todo.file, content => {
      const newline = content.includes("\r\n") ? "\r\n" : "\n";
      const lines = content.split(/\r?\n/);
      if (lines[todo.line] !== todo.raw) return content;
      lines[todo.line] = completeTodoLine(todo.raw, today());
      changed = true;
      return lines.join(newline);
    });
    if (!changed) new Notice("这条待办刚被修改过，请刷新后再试");
  }

  relatedNotes(task) {
    const result = new Set();
    const resolved = this.app.metadataCache.resolvedLinks;
    const isNoise = path => path === task.path || path.startsWith(DAILY + "/") || path.startsWith(REPORTS + "/") || path === DASHBOARD || path === OVERVIEW;
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (isNoise(file.path)) continue;
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const values = fm?.task ? (Array.isArray(fm.task) ? fm.task : [fm.task]) : [];
      for (const value of values) {
        const link = /\[\[([^\]|#]+)/.exec(String(value))?.[1] || String(value);
        if (this.app.metadataCache.getFirstLinkpathDest(link.trim(), file.path)?.path === task.path) result.add(file.path);
      }
      if (resolved[file.path]?.[task.path]) result.add(file.path);
    }
    for (const target of Object.keys(resolved[task.path] || {})) {
      if (!isNoise(target) && target.endsWith(".md")) result.add(target);
    }
    return [...result].sort((a, b) => noteTitle(a).localeCompare(noteTitle(b), "zh-CN"));
  }

  // ------------------------------------------------------------ 报告

  async report(period, date = new Date()) {
    const [start, end] = periodRange(date, period);
    const name = reportName(period, date);
    const content = "---\ntype: report\nperiod: " + period + "\nstart: " + start + "\nend: " + end + "\n---\n" +
      "> [!note] 覆盖 " + start + " ~ " + end + "。下方「自动汇总」随日志实时更新，对外结论写在「汇报稿」。\n\n" +
      "## 汇报稿\n\n- \n\n## 自动汇总\n\n```work-journal\n" +
      JSON.stringify({ view: "report", start, end, title: name }) + "\n```\n";
    await this.open(await this.ensure(REPORTS + "/" + name + ".md", content));
  }

  // ------------------------------------------------------------ 视图挂载

  mountView(source, el, ctx) {
    let settings;
    try { settings = JSON.parse(source); } catch { el.setText("工作视图配置无效（需要 JSON）"); return; }
    const component = new MarkdownRenderChild(el);
    ctx.addChild(component);
    let revision = 0;
    let child;
    const state = {};
    const render = async () => {
      const current = ++revision;
      try {
        const holder = createDiv({ cls: "wj wj-view-" + settings.view });
        const next = new MarkdownRenderChild(holder);
        await this.draw(holder, settings, ctx.sourcePath, next, state, render);
        if (current !== revision) return;
        if (child) component.removeChild(child);
        el.empty();
        el.appendChild(holder);
        child = next;
        component.addChild(next);
      } catch (error) {
        console.error(error);
        if (current === revision) el.setText("工作视图加载失败：" + error.message);
      }
    };
    component.registerEvent(this.app.workspace.on("work-journal:refresh", render));
    component.register(() => { revision++; });
    render();
  }

  async draw(root, settings, from, component, state, rerender) {
    if (settings.view === "dashboard") return this.drawDashboard(root, from, component);
    if (settings.view === "task") return this.drawTask(root, from, component);
    if (settings.view === "overview") return this.drawOverview(root, from, component, state, rerender);
    if (settings.view === "report") return this.drawReport(root, settings, from, component);
    root.setText("未知的工作视图：" + settings.view);
  }

  // ------------------------------------------------------------ 小组件

  button(parent, label, action, cls = "") {
    const button = parent.createEl("button", { text: label, cls: "wj-btn " + cls, attr: { type: "button" } });
    button.addEventListener("click", event => { event.stopPropagation(); this.run(() => action(event)); });
    return button;
  }

  link(parent, path, label, from, cls = "") {
    const a = parent.createEl("a", { text: label, cls: "internal-link " + cls, attr: { href: basePath(path), "data-href": basePath(path) } });
    a.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      this.run(() => this.openPath(path, from, event));
    });
    return a;
  }

  card(parent, title, cls = "") {
    const card = parent.createDiv({ cls: "wj-card " + cls });
    if (title) card.createDiv({ cls: "wj-card-title", text: title });
    return card;
  }

  chip(parent, text, cls = "") {
    return parent.createSpan({ cls: "wj-chip " + cls, text });
  }

  kindChip(parent, kind) {
    return this.chip(parent, kind, "wj-kind wj-kind-" + KINDS.indexOf(kind));
  }

  async renderText(parent, text, sourcePath, component) {
    const span = parent.createSpan({ cls: "wj-md" });
    await MarkdownRenderer.render(this.app, text, span, sourcePath, component);
    const p = span.querySelector("p");
    if (p && span.childElementCount === 1) span.replaceChildren(...p.childNodes);
    return span;
  }

  todoRow(parent, todo, from, showFile = true) {
    const row = parent.createDiv({ cls: "wj-todo" });
    const box = row.createEl("input", { attr: { type: "checkbox", "aria-label": "完成" } });
    box.addEventListener("click", event => {
      event.stopPropagation();
      box.disabled = true;
      this.run(() => this.completeTodo(todo));
    });
    const body = row.createDiv({ cls: "wj-todo-body" });
    body.createSpan({ text: todo.text || "（空待办）", cls: "wj-todo-text" });
    const meta = body.createDiv({ cls: "wj-todo-meta" });
    if (todo.due) {
      const late = todo.due < today();
      this.chip(meta, (late ? "逾期 " : todo.due === today() ? "今天 " : "") + todo.due.slice(5), late ? "wj-chip-danger" : todo.due === today() ? "wj-chip-warn" : "");
    }
    if (todo.priority >= 4) this.chip(meta, "高优先级", "wj-chip-accent");
    if (showFile) this.link(meta, todo.file.path, todo.file.basename, from, "wj-muted-link");
    return row;
  }

  // ------------------------------------------------------------ Dashboard

  async drawDashboard(root, from, component) {
    const now = new Date();
    const todayKey = dateKey(now);
    const tasks = this.tasks();
    const [weekStart, weekEnd] = periodRange(now, "week");
    const allEntries = await this.entries();
    const lastByTask = new Map();
    for (const row of allEntries) if (!lastByTask.has(row.taskPath) || lastByTask.get(row.taskPath) < row.day) lastByTask.set(row.taskPath, row.day);
    const todos = await this.todos();

    // 1. 顶部
    const head = root.createDiv({ cls: "wj-hero" });
    const title = head.createDiv({ cls: "wj-hero-title" });
    title.createDiv({ cls: "wj-hero-date", text: chineseDate(now) });
    const [, week] = isoWeek(now);
    const todayRows = allEntries.filter(r => r.day === todayKey).length;
    title.createDiv({ cls: "wj-muted", text: "第 " + week + " 周 · 今天已记 " + todayRows + " 条" });
    const actions = head.createDiv({ cls: "wj-hero-actions" });
    this.button(actions, "记一条", () => new EntryModal(this).open(), "mod-cta");
    this.button(actions, "新建任务", () => new TaskModal(this).open());
    this.button(actions, "今日日志", async () => this.open(await this.daily(todayKey)));

    // 2. 进行中的任务
    const active = tasks.filter(t => t.status === "进行中");
    const section = root.createDiv({ cls: "wj-section" });
    const sectionHead = section.createDiv({ cls: "wj-section-head" });
    sectionHead.createDiv({ cls: "wj-section-title", text: "进行中的任务" });
    this.link(sectionHead, OVERVIEW, "全部任务 →", from, "wj-muted-link");
    if (!active.length) {
      const empty = this.card(section, null, "wj-empty");
      empty.createDiv({ text: "还没有进行中的任务。接到新任务时点「新建任务」，之后每天在 Dashboard 点「记一条」。" });
    } else {
      const grid = section.createDiv({ cls: "wj-task-grid" });
      for (const task of active.slice(0, 6)) {
        const openTodos = todos.filter(t => t.file.path === task.path).length;
        const card = this.card(grid, null, "wj-task-card");
        card.addEventListener("click", event => this.run(() => this.openPath(task.path, from, event)));
        const top = card.createDiv({ cls: "wj-task-card-top" });
        top.createDiv({ cls: "wj-task-name", text: task.name });
        if (task.project) this.chip(top, task.project, "wj-chip-project");
        const stats = card.createDiv({ cls: "wj-task-stats" });
        const days = diffDays(task.start, todayKey);
        const stat = (label, value, cls = "") => {
          const s = stats.createDiv({ cls: "wj-stat " + cls });
          s.createDiv({ cls: "wj-stat-value", text: value });
          s.createDiv({ cls: "wj-stat-label", text: label });
        };
        stat("已进行", days === null ? "—" : Math.max(days, 0) + 1 + " 天");
        const last = lastByTask.get(task.path);
        const stale = last ? diffDays(last, todayKey) >= 3 : true;
        stat("最后更新", last ? relativeDay(last, todayKey) : "暂无", stale ? "wj-stale" : "");
        stat("待办", String(openTodos));
        if (task.due) {
          const left = diffDays(todayKey, task.due);
          card.createDiv({ cls: "wj-task-due " + (left < 0 ? "wj-danger" : left <= 3 ? "wj-warn" : ""), text: left < 0 ? "已逾期 " + -left + " 天" : left === 0 ? "今天截止" : "距截止 " + left + " 天" });
        }
      }
      if (active.length > 6) this.link(section, OVERVIEW, "还有 " + (active.length - 6) + " 个任务 →", from, "wj-muted-link");
    }

    // 3. 两栏：本周记录 / 待办
    const cols = root.createDiv({ cls: "wj-cols" });
    const weekCard = this.card(cols, "本周记录");
    const weekRows = allEntries.filter(r => r.day >= weekStart && r.day <= weekEnd);
    const byDay = new Map();
    for (const row of weekRows) {
      if (!byDay.has(row.day)) byDay.set(row.day, []);
      byDay.get(row.day).push(row);
    }
    if (!byDay.has(todayKey)) {
      const p = weekCard.createDiv({ cls: "wj-empty-line" });
      p.createSpan({ text: weekRows.length ? "今天还没有记录。" : "本周还没有记录。" });
      this.button(p, "记一条", () => new EntryModal(this).open(), "wj-btn-link");
    }
    for (const [day, rows] of [...byDay].sort((a, b) => b[0].localeCompare(a[0]))) {
      const details = weekCard.createEl("details", { cls: "wj-day", attr: day === todayKey ? { open: "" } : {} });
      const summary = details.createEl("summary");
      const d = dayFrom(day);
      summary.createSpan({ text: (day === todayKey ? "今天" : "周" + WEEKDAYS[d.getDay()]) + " · " + day.slice(5) });
      summary.createSpan({ cls: "wj-count", text: rows.length + " 条" });
      for (const row of rows) await this.entryLine(details, row, from, component, true);
    }

    const todoCard = this.card(cols, "待办");
    const picked = todos
      .filter(t => t.isTask && ((t.due && t.due <= todayKey) || t.priority >= 4))
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || b.priority - a.priority);
    if (!picked.length) todoCard.createDiv({ cls: "wj-muted", text: "没有逾期、今天到期或高优先级的待办 🎉" });
    for (const todo of picked.slice(0, 8)) this.todoRow(todoCard, todo, from);
    if (picked.length > 8) todoCard.createDiv({ cls: "wj-muted", text: "还有 " + (picked.length - 8) + " 条，见任务清单" });
    this.link(todoCard.createDiv({ cls: "wj-card-foot" }), TODO_LIST, "任务清单 →", from, "wj-muted-link");

    // 4. 底部小链接 + 热力图
    const foot = root.createDiv({ cls: "wj-footlinks" });
    this.link(foot, OVERVIEW, "任务总览", from);
    const weekly = foot.createEl("a", { text: "本周周报", cls: "internal-link" });
    weekly.addEventListener("click", event => { event.preventDefault(); this.run(() => this.report("week")); });
    const select = foot.createEl("select", { cls: "dropdown wj-report-select", attr: { "aria-label": "打开报告" } });
    select.createEl("option", { text: "报告…", value: "" });
    for (const p of PERIODS) select.createEl("option", { text: "本期" + LABELS[p], value: p });
    select.addEventListener("change", () => { const p = select.value; select.value = ""; if (p) this.run(() => this.report(p)); });
    const inboxCount = this.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(INBOX + "/")).length;
    const inbox = foot.createEl("a", { text: "Inbox 待整理 " + inboxCount, cls: inboxCount ? "wj-inbox-busy" : "" });
    inbox.addEventListener("click", event => {
      event.preventDefault();
      const folder = this.app.vault.getAbstractFileByPath(INBOX);
      const explorer = this.app.internalPlugins?.getPluginById?.("file-explorer")?.instance;
      if (folder && explorer?.revealInFolder) explorer.revealInFolder(folder);
    });
    this.link(foot, INDEX, "笔记索引", from);

    const heat = this.card(root, "笔记编辑热力图", "wj-heat-card");
    this.drawHeatmap(heat);
  }

  async entryLine(parent, row, from, component, showTask) {
    const line = parent.createDiv({ cls: "wj-entry" });
    this.kindChip(line, row.kind);
    if (showTask) {
      if (row.taskPath === MISC) this.chip(line, MISC, "wj-chip-misc");
      else this.link(line, row.taskPath, noteTitle(row.taskPath), from, "wj-entry-task");
    }
    await this.renderText(line, row.text, row.file.path, component);
    return line;
  }

  // ------------------------------------------------------------ 任务工作台

  async drawTask(root, from, component) {
    const task = this.task(from);
    if (!task) {
      root.createDiv({ cls: "wj-muted", text: "任务工作台只在 " + TASK_DIR + "/ 下、type: task 的笔记里生效。" });
      return;
    }
    const todayKey = today();
    const rows = (await this.entries()).filter(r => r.taskPath === task.path);
    const last = rows[0]?.day;
    const ownTodos = await this.todos(file => file.path === task.path);
    const related = this.relatedNotes(task);
    const relatedTodos = await this.todos(file => related.includes(file.path));

    // 状态条
    const bar = root.createDiv({ cls: "wj-statusbar" });
    const status = bar.createEl("select", { cls: "dropdown wj-status wj-status-" + STATUSES.indexOf(task.status), attr: { "aria-label": "任务状态" } });
    for (const s of STATUSES) status.createEl("option", { text: s, value: s });
    status.value = task.status;
    status.addEventListener("change", () => this.run(() => this.setStatus(task, status.value)));
    const meta = bar.createDiv({ cls: "wj-statusbar-meta" });
    const item = (label, value, cls = "") => {
      const s = meta.createDiv({ cls: "wj-meta " + cls });
      s.createSpan({ cls: "wj-meta-label", text: label });
      s.createSpan({ cls: "wj-meta-value", text: value });
    };
    if (task.project) item("项目", task.project);
    item("开始", task.start || "—");
    if (task.due) {
      const left = diffDays(todayKey, task.due);
      item("截止", task.due + (task.status !== "已完成" && left !== null ? (left < 0 ? "（逾期 " + -left + " 天）" : "（剩 " + left + " 天）") : ""), left < 0 && task.status !== "已完成" ? "wj-danger" : "");
    }
    if (task.end) item("完成", task.end);
    const days = diffDays(task.start, task.end || todayKey);
    item("已进行", days === null ? "—" : Math.max(days, 0) + 1 + " 天");
    item("最后更新", last ? relativeDay(last, todayKey) : "暂无");
    item("记录", rows.length + " 条 / " + new Set(rows.map(r => r.day)).size + " 天");
    const actions = bar.createDiv({ cls: "wj-statusbar-actions" });
    this.button(actions, "记一条进展", () => new EntryModal(this, task.path).open(), "mod-cta");
    if (task.status !== "已完成") this.button(actions, "标记完成", () => this.setStatus(task, "已完成"));

    const cols = root.createDiv({ cls: "wj-cols wj-cols-task" });

    // 每日进展
    const progress = this.card(cols, "每日进展");
    if (!rows.length) progress.createDiv({ cls: "wj-muted", text: "还没有记录。点「记一条进展」，或在 Daily 的「工作记录」里写一行 - [[" + task.name + "]]｜进展｜…" });
    const byDay = new Map();
    for (const row of rows) {
      if (!byDay.has(row.day)) byDay.set(row.day, []);
      byDay.get(row.day).push(row);
    }
    let index = 0;
    for (const [day, list] of byDay) {
      const details = progress.createEl("details", { cls: "wj-day", attr: index++ < 5 ? { open: "" } : {} });
      const summary = details.createEl("summary");
      const d = dayFrom(day);
      summary.createSpan({ text: day + " 周" + WEEKDAYS[d.getDay()] });
      const go = summary.createSpan({ cls: "wj-count" });
      this.link(go, list[0].file.path, "打开日志", from, "wj-muted-link");
      for (const row of list) await this.entryLine(details, row, from, component, false);
    }

    // 右栏：待办 + 相关笔记
    const side = cols.createDiv({ cls: "wj-side" });
    const todoCard = this.card(side, "待办");
    const ownCount = ownTodos.length;
    todoCard.createDiv({ cls: "wj-muted", text: ownCount ? "本页「待办」小节还有 " + ownCount + " 条未完成。" : "本页「待办」小节已清空。" });
    if (relatedTodos.length) {
      todoCard.createDiv({ cls: "wj-subtitle", text: "关联笔记里的待办" });
      for (const todo of relatedTodos.slice(0, 12)) this.todoRow(todoCard, todo, from);
    }

    const notes = this.card(side, "相关笔记");
    if (!related.length) notes.createDiv({ cls: "wj-muted", text: "给笔记加属性 task: \"[[" + task.name + "]]\"，或在笔记里链接到本任务，就会出现在这里。" });
    const list = notes.createDiv({ cls: "wj-note-list" });
    for (const path of related) {
      const row = list.createDiv({ cls: "wj-note" });
      this.link(row, path, noteTitle(path), from);
      row.createSpan({ cls: "wj-muted", text: path.split("/").slice(0, -1).join("/") });
    }
    this.button(notes, "＋ 新建关联笔记", () => new NoteModal(this, task).open(), "wj-btn-ghost");
  }

  // ------------------------------------------------------------ 任务总览（甘特图）

  async drawOverview(root, from, component, state, rerender) {
    const now = new Date();
    const todayKey = dateKey(now);
    state.preset ??= "month";
    if (state.preset !== "custom") [state.start, state.end] = rangePreset(state.preset, now);
    const head = root.createDiv({ cls: "wj-hero" });
    const title = head.createDiv({ cls: "wj-hero-title" });
    title.createDiv({ cls: "wj-hero-date", text: "任务总览" });
    const actions = head.createDiv({ cls: "wj-hero-actions" });
    this.button(actions, "新建任务", () => new TaskModal(this).open(), "mod-cta");
    this.button(actions, "记一条", () => new EntryModal(this).open());

    const controls = root.createDiv({ cls: "wj-segment" });
    const presets = [["week", "本周"], ["month", "本月"], ["quarter", "本季度"], ["half6", "近 6 个月"], ["custom", "自定义"]];
    for (const [value, label] of presets) {
      const b = this.button(controls, label, () => { state.preset = value; if (value === "custom") { state.start ??= todayKey; state.end ??= todayKey; } return rerender(); }, state.preset === value ? "is-active" : "");
      b.setAttr("aria-pressed", String(state.preset === value));
    }
    if (state.preset === "custom") {
      const custom = controls.createDiv({ cls: "wj-custom-range" });
      const s = custom.createEl("input", { attr: { type: "date", "aria-label": "开始" } });
      custom.createSpan({ text: "~" });
      const e = custom.createEl("input", { attr: { type: "date", "aria-label": "结束" } });
      s.value = state.start; e.value = state.end;
      const apply = () => {
        if (!dayFrom(s.value) || !dayFrom(e.value) || s.value > e.value) return;
        state.start = s.value; state.end = e.value;
        this.run(rerender);
      };
      s.addEventListener("change", apply);
      e.addEventListener("change", apply);
    }
    const { start, end } = state;
    const total = diffDays(start, end) + 1;
    if (total > 400) { root.createDiv({ cls: "wj-muted", text: "时间段太长（最多 400 天）。" }); return; }

    const rows = await this.entries(start, end);
    const tasks = this.tasks();
    const byTask = new Map();
    for (const row of rows) {
      if (!byTask.has(row.taskPath)) byTask.set(row.taskPath, new Map());
      const days = byTask.get(row.taskPath);
      if (!days.has(row.day)) days.set(row.day, []);
      days.get(row.day).push(row);
    }
    const visible = tasks.filter(t => {
      const tEnd = t.end || (t.status === "已完成" ? t.start : todayKey);
      return (t.start <= end && tEnd >= start) || byTask.has(t.path);
    }).sort((a, b) => a.start.localeCompare(b.start));

    root.createDiv({ cls: "wj-muted wj-range-note", text: start + " ~ " + end + " · " + visible.length + " 个任务 · " + new Set(rows.map(r => r.day)).size + " 天有记录 · " + rows.length + " 条记录" });

    const cell = total <= 10 ? 44 : total <= 35 ? 24 : total <= 100 ? 12 : 7;
    const wrap = root.createDiv({ cls: "wj-gantt-wrap" });
    const grid = wrap.createDiv({ cls: "wj-gantt" });
    grid.style.setProperty("--wj-cell", cell + "px");
    grid.style.gridTemplateColumns = "minmax(140px, 220px) repeat(" + total + ", var(--wj-cell))";
    const days = [];
    for (let i = 0; i < total; i++) days.push(dateKey(addDays(dayFrom(start), i)));

    // 表头：月份行 + 日期行
    grid.createDiv({ cls: "wj-g-corner", text: "任务" }).style.gridRow = "1 / span 2";
    let i = 0;
    while (i < total) {
      const month = days[i].slice(0, 7);
      let j = i;
      while (j < total && days[j].slice(0, 7) === month) j++;
      const m = grid.createDiv({ cls: "wj-g-month", text: (j - i) * cell >= 34 ? Number(month.slice(5)) + "月" : "" });
      m.style.gridColumn = (i + 2) + " / span " + (j - i);
      m.style.gridRow = "1";
      i = j;
    }
    days.forEach((day, k) => {
      const d = dayFrom(day);
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      const h = grid.createDiv({ cls: "wj-g-day" + (weekend ? " wj-g-weekend" : "") + (day === todayKey ? " wj-g-today" : ""), text: cell >= 20 ? String(d.getDate()) : "", attr: { title: day + " 周" + WEEKDAYS[d.getDay()] } });
      h.style.gridColumn = String(k + 2);
      h.style.gridRow = "2";
    });

    const drawRow = (label, path, spanStart, spanEnd, dayMap, cls) => {
      const name = grid.createDiv({ cls: "wj-g-name " + cls });
      if (path) this.link(name, path, label, from);
      else name.setText(label);
      days.forEach(day => {
        const d = dayFrom(day);
        const hits = dayMap?.get(day);
        const inSpan = spanStart && day >= spanStart && day <= spanEnd;
        const classes = ["wj-g-cell"];
        if (d.getDay() === 0 || d.getDay() === 6) classes.push("wj-g-weekend");
        if (day === todayKey) classes.push("wj-g-today");
        if (inSpan) classes.push("wj-g-span");
        if (hits) classes.push("wj-g-hit", "wj-g-hit-" + Math.min(hits.length, 3));
        const c = grid.createDiv({ cls: classes.join(" ") });
        if (hits) {
          c.setAttr("title", day + "\n" + hits.map(h => h.kind + "：" + plainMarkdown(h.text)).join("\n"));
          c.addEventListener("click", event => this.run(() => this.openPath(hits[0].file.path, from, event)));
        } else if (inSpan) c.setAttr("title", label + " · " + day);
      });
    };
    for (const t of visible) {
      const tEnd = t.end || (t.status === "已完成" ? t.start : todayKey);
      drawRow(t.name, t.path, t.start, tEnd, byTask.get(t.path), "wj-status-" + STATUSES.indexOf(t.status));
    }
    if (byTask.has(MISC)) drawRow(MISC, null, null, null, byTask.get(MISC), "wj-g-misc");
    const unknown = [...byTask.keys()].filter(k => k !== MISC && !tasks.some(t => t.path === k));
    for (const k of unknown) drawRow(noteTitle(k) + "（非任务）", k.endsWith(".md") ? k : null, null, null, byTask.get(k), "wj-g-misc");
    if (!visible.length && !byTask.size) wrap.createDiv({ cls: "wj-muted wj-pad", text: "这个时间段没有任务，也没有记录。" });

    const legend = root.createDiv({ cls: "wj-legend" });
    legend.createSpan({ cls: "wj-legend-box wj-g-span" }); legend.createSpan({ text: "任务进行期间" });
    legend.createSpan({ cls: "wj-legend-box wj-g-hit wj-g-hit-1" }); legend.createSpan({ text: "当天有记录（悬停看内容，点击打开日志）" });

    // 下方：按状态分组的任务表
    const all = this.tasks();
    const entriesAll = await this.entries();
    for (const status of ["进行中", "待开始", "暂停", "已完成"]) {
      const group = all.filter(t => t.status === status);
      if (!group.length) continue;
      const card = this.card(root, status + "（" + group.length + "）", "wj-table-card");
      const table = card.createEl("table", { cls: "wj-table" });
      const tr = table.createEl("thead").createEl("tr");
      for (const h of ["任务", "项目", "开始", status === "已完成" ? "完成" : "截止", "记录天数", "最后更新"]) tr.createEl("th", { text: h });
      const body = table.createEl("tbody");
      for (const t of group) {
        const mine = entriesAll.filter(r => r.taskPath === t.path);
        const row = body.createEl("tr");
        this.link(row.createEl("td"), t.path, t.name, from);
        row.createEl("td", { text: t.project || "—" });
        row.createEl("td", { text: t.start || "—" });
        row.createEl("td", { text: (status === "已完成" ? t.end : t.due) || "—" });
        row.createEl("td", { text: String(new Set(mine.map(r => r.day)).size) });
        row.createEl("td", { text: mine[0] ? relativeDay(mine[0].day, todayKey) : "—" });
      }
    }
  }

  // ------------------------------------------------------------ 报告视图

  async drawReport(root, settings, from, component) {
    if (!dayFrom(settings.start) || !dayFrom(settings.end)) { root.setText("报告缺少 start / end"); return; }
    const rows = await this.entries(settings.start, settings.end);
    const tasks = this.tasks();
    const groups = new Map();
    for (const row of [...rows].sort((a, b) => a.day.localeCompare(b.day))) {
      if (!groups.has(row.taskPath)) {
        const task = tasks.find(t => t.path === row.taskPath);
        groups.set(row.taskPath, { path: row.taskPath, name: row.taskPath === MISC ? MISC : noteTitle(row.taskPath), project: task?.project || "", rows: [] });
      }
      groups.get(row.taskPath).rows.push(row);
    }
    const list = [...groups.values()].sort((a, b) => (a.path === MISC) - (b.path === MISC) || a.project.localeCompare(b.project, "zh-CN") || a.name.localeCompare(b.name, "zh-CN"));

    const bar = root.createDiv({ cls: "wj-report-bar" });
    bar.createSpan({ cls: "wj-muted", text: settings.start + " ~ " + settings.end + " · " + list.length + " 个任务 · " + rows.length + " 条记录" });
    this.button(bar, "复制为纯文本", async () => {
      const title = (settings.title || "工作汇报") + "（" + settings.start + " ~ " + settings.end + "）";
      await navigator.clipboard.writeText(reportPlainText(title, list));
      new Notice("已复制，可直接粘贴到邮件 / IM");
    }, "mod-cta");
    if (!list.length) { root.createDiv({ cls: "wj-muted", text: "这个周期还没有工作记录。" }); return; }

    for (const group of list) {
      const card = this.card(root, null, "wj-report-group");
      const head = card.createDiv({ cls: "wj-card-title" });
      if (group.path === MISC) head.setText(MISC);
      else this.link(head, group.path, group.name, from);
      if (group.project) this.chip(head, group.project, "wj-chip-project");
      for (const kind of REPORT_ORDER) {
        const selected = group.rows.filter(row => row.kind === kind);
        if (!selected.length) continue;
        const block = card.createDiv({ cls: "wj-report-kind" });
        this.kindChip(block, kind);
        const ul = block.createEl("ul");
        for (const row of selected) {
          const li = ul.createEl("li");
          this.link(li, row.file.path, row.day.slice(5), from, "wj-muted-link wj-day-link");
          await this.renderText(li, row.text, row.file.path, component);
        }
      }
    }
  }

  // ------------------------------------------------------------ 热力图

  drawHeatmap(parent) {
    const now = new Date();
    const end = addDays(now, 6 - (now.getDay() + 6) % 7);
    const start = addDays(end, 1 - HEAT_WEEKS * 7);
    const wrap = parent.createDiv({ cls: "wj-heat" });
    const months = wrap.createDiv({ cls: "wj-heat-months" });
    const body = wrap.createDiv({ cls: "wj-heat-body" });
    const weekdays = body.createDiv({ cls: "wj-heat-weekdays" });
    for (const label of ["一", "", "三", "", "五", "", ""]) weekdays.createSpan({ text: label });
    const grid = body.createDiv({ cls: "wj-heat-grid" });
    const level = n => n === 0 ? 0 : n <= 1 ? 1 : n <= 3 ? 2 : n <= 6 ? 3 : 4;
    let total = 0, activeDays = 0, lastMonth = -1;
    const todayKey = dateKey(now);
    for (let week = 0; week < HEAT_WEEKS; week++) {
      const monday = addDays(start, week * 7);
      const label = months.createSpan();
      if (monday.getMonth() !== lastMonth) {
        lastMonth = monday.getMonth();
        if (week < HEAT_WEEKS - 2) label.setText((lastMonth + 1) + "月");
      }
      for (let d = 0; d < 7; d++) {
        const key = dateKey(addDays(monday, d));
        if (key > todayKey) { grid.createSpan({ cls: "wj-heat-cell wj-heat-future" }); continue; }
        const count = this.dayActivity(key);
        total += count;
        if (count) activeDays++;
        const tip = key + "：编辑了 " + count + " 篇笔记";
        grid.createSpan({ cls: "wj-heat-cell wj-heat-l" + level(count), attr: { title: tip, "aria-label": tip } });
      }
    }
    const foot = wrap.createDiv({ cls: "wj-heat-foot" });
    foot.createSpan({ text: "过去一年 " + activeDays + " 天有编辑，累计 " + total + " 篇次" });
    const legend = foot.createDiv({ cls: "wj-heat-legend" });
    legend.createSpan({ text: "少" });
    for (let n = 0; n <= 4; n++) legend.createSpan({ cls: "wj-heat-cell wj-heat-l" + n });
    legend.createSpan({ text: "多" });
  }

  // ------------------------------------------------------------ 图片粘贴 / 拖入

  imageFiles(list) {
    const files = [...(list || [])];
    return files.length && files.every(f => f.type?.startsWith("image/")) ? files : null;
  }

  onPaste(evt, editor, info) {
    if (evt.defaultPrevented || !evt.clipboardData) return;
    if ((evt.clipboardData.getData("text/plain") || "").trim()) return; // 表格/文档复制时保持默认行为
    const files = this.imageFiles(evt.clipboardData.files);
    if (!files || !info?.file) return;
    evt.preventDefault();
    this.run(() => this.saveImages(files, editor, info.file));
  }

  onDrop(evt, editor, info) {
    if (evt.defaultPrevented || !evt.dataTransfer) return;
    const files = this.imageFiles(evt.dataTransfer.files);
    if (!files || !info?.file) return;
    evt.preventDefault();
    const pos = editor.cm?.posAtCoords?.({ x: evt.clientX, y: evt.clientY });
    if (pos != null && editor.offsetToPos) editor.setCursor(editor.offsetToPos(pos));
    this.run(() => this.saveImages(files, editor, info.file));
  }

  askImageName(file, fallback) {
    return new Promise(resolve => new ImageNameModal(this.app, file, fallback, resolve).open());
  }

  async saveImages(files, editor, note) {
    const links = [];
    for (const file of files) {
      const now = new Date();
      const fallback = imageBaseName("", note.basename, now);
      const typed = await this.askImageName(file, fallback);
      if (typed === null) break; // Esc：取消剩余图片
      const folder = assetFolder(note.path, ASSETS);
      await this.folder(folder);
      const path = uniquePath(p => !!this.app.vault.getAbstractFileByPath(p), folder, imageBaseName(typed, note.basename, now), imageExtension(file));
      const saved = await this.app.vault.createBinary(path, await file.arrayBuffer());
      links.push("!" + this.app.fileManager.generateMarkdownLink(saved, note.path));
    }
    if (links.length) editor.replaceSelection(links.join("\n"));
  }
}

module.exports = WorkJournal;
