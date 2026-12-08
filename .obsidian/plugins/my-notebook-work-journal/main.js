const PERIODS = ["week", "month", "quarter", "half", "year"];
const LABELS = { week: "周报", month: "月报", quarter: "季度报", half: "半年报", year: "年报" };
const KINDS = ["进展", "成果", "阻塞", "下一步"];
const MISC = "杂项";

function dateKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

function dayFrom(key) {
  const date = new Date(key + "T12:00:00");
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && dateKey(date) === key ? date : null;
}

function addDays(date, count) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count, 12);
}

function periodRange(date, period) {
  const year = date.getFullYear();
  const month = date.getMonth();
  if (period === "week") {
    const start = addDays(date, -((date.getDay() + 6) % 7));
    return [dateKey(start), dateKey(addDays(start, 6))];
  }
  const width = { month: 1, quarter: 3, half: 6, year: 12 }[period];
  if (!width) throw new Error("未知的汇报周期");
  const startMonth = Math.floor(month / width) * width;
  return [dateKey(new Date(year, startMonth, 1)), dateKey(new Date(year, startMonth + width, 0))];
}

function parseEntries(content) {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex(line => /^## 工作记录\s*$/.test(line));
  if (start < 0) return [];
  const entries = [];
  let fence = null;
  for (const line of lines.slice(start + 1)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    if (/^#{1,2}(?:\s|$)/.test(line)) break;
    const row = /^- (\[\[[^\]\r\n]+\]\]|杂项)｜(进展|成果|阻塞|下一步)｜(.+)$/.exec(line);
    if (!row || !row[3].trim()) continue;
    const target = row[1] === MISC ? MISC : row[1].slice(2, -2).split("|")[0].split("#")[0];
    entries.push({ target, kind: row[2], text: row[3].trim() });
  }
  return entries;
}

function insertEntry(content, line) {
  const heading = /^## 工作记录[ \t]*\r?$/m;
  const match = heading.exec(content);
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  if (!match) return content.trimEnd() + newline.repeat(2) + "## 工作记录" + newline.repeat(2) + line + newline;
  const split = match.index + match[0].length - (match[0].endsWith("\r") ? 1 : 0);
  return content.slice(0, split) + newline.repeat(2) + line + content.slice(split);
}


const { Plugin, Modal, Notice, TFile, TFolder, MarkdownRenderer, MarkdownRenderChild, debounce } = require("obsidian");

const DAILY = "80_Periodic/工作日志";
const REPORTS = "80_Periodic/工作汇报";
const PROJECTS = "10_Projects";
const PILOT = PROJECTS + "/Taishan·AVB QA 工作台.md";
const GUIDE = "90_System/工作流·使用说明";
const DASHBOARD = "Dashboard.md";
const MARKER = "<!-- work-journal-dashboard -->";
const BLOCK = "\x60\x60\x60work-journal\n";
const END = "\x60\x60\x60\n";
const DATE_RANGE = 182;

function block(settings) {
  return BLOCK + JSON.stringify(settings) + "\n" + END;
}

function basePath(path) {
  return path.replace(/\.md$/i, "");
}

function noteTitle(path) {
  return basePath(path).split("/").at(-1);
}

function dashboardContent() {
  return MARKER + "\n# 工作首页\n\n" +
    block({ view: "dashboard" }) +
    "\n## 知识和待办\n\n- [[笔记索引.base|笔记索引]] · [[任务]] · [[" + GUIDE + "|工作流使用说明]]\n";
}

function projectContent(name) {
  return "---\nwork_project: true\n---\n\n# " + name +
    "\n\n## 当前阶段\n\n- 目标\n- 当前基线\n- 待确认\n\n## 里程碑\n\n| 目标日期 | 里程碑 | 状态 |\n| --- | --- | --- |\n" +
    "\n## 资料与相关笔记\n\n" + block({ view: "related" }) +
    "\n## 工作日历与进展\n\n" + block({ view: "project" });
}

class EntryModal extends Modal {
  constructor(plugin, project) {
    super(plugin.app);
    this.plugin = plugin;
    this.project = project;
  }

  onOpen() {
    const { contentEl, plugin } = this;
    contentEl.createEl("h2", { text: "记录工作" });
    const form = contentEl.createEl("form", { cls: "work-journal-form" });
    const field = (name, tag, attr = {}) => form.createEl("label", { text: name }).createEl(tag, { attr });
    const date = field("日期", "input", { type: "date", required: "" });
    date.value = dateKey(new Date());
    const project = field("项目", "select");
    project.createEl("option", { text: MISC, value: MISC });
    for (const file of plugin.projectFiles()) {
      project.createEl("option", { text: file.basename, value: file.path });
    }
    if ([...project.options].some(option => option.value === this.project)) project.value = this.project;
    const kind = field("类型", "select");
    for (const item of KINDS) kind.createEl("option", { text: item, value: item });
    const description = field("记录", "textarea", { rows: "3", required: "", placeholder: "做了什么 → 得到什么结果，可粘贴笔记双链" });
    const submit = form.createEl("button", { text: "保存", attr: { type: "submit" } });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await plugin.capture(date.value, project.value, kind.value, description.value);
        this.close();
        new Notice("已记到 " + date.value);
      } catch (error) {
        new Notice(error.message);
      } finally {
        submit.disabled = false;
      }
    });
    description.focus();
  }

  onClose() {
    this.contentEl.empty();
  }
}

class WorkJournal extends Plugin {
  async onload() {
    this.activity = (await this.loadData())?.activity || {};
    this.pending = new Map();
    this.writeActivity = Promise.resolve();
    this.onChange = debounce(() => this.app.workspace.trigger("work-journal:refresh"), 200, true);
    this.flushActivity = debounce(() => {
      const data = { activity: JSON.parse(JSON.stringify(this.activity)) };
      this.writeActivity = this.writeActivity.catch(() => {}).then(() => this.saveData(data));
      this.writeActivity.catch(error => console.error("Work Journal activity save failed", error));
    }, 250, true);
    this.registerMarkdownCodeBlockProcessor("work-journal", (source, el, ctx) => {
      let settings;
      try { settings = JSON.parse(source); } catch { el.setText("工作视图配置无效"); return; }
      const component = new MarkdownRenderChild(el);
      ctx.addChild(component);
      let revision = 0;
      let renderedContent;
      const render = async () => {
        const current = ++revision;
        try {
          const model = await this.viewData(settings, ctx.sourcePath);
          if (current !== revision) return;
          if (renderedContent) component.removeChild(renderedContent);
          el.empty();
          el.addClass("work-journal");
          renderedContent = new MarkdownRenderChild(el.createDiv());
          component.addChild(renderedContent);
          await this.draw(renderedContent.containerEl, settings, ctx, renderedContent, model);
        } catch (error) {
          if (current === revision) el.setText("工作视图加载失败：" + error.message);
        }
      };
      component.registerEvent(this.app.workspace.on("work-journal:refresh", render));
      component.register(() => { revision++; });
      queueMicrotask(render);
    });

    const onFileChange = file => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      this.trackEdit(dateKey(new Date()), file.path);
      this.flushActivity();
      this.onChange();
    };
    this.registerEvent(this.app.vault.on("create", onFileChange));
    this.registerEvent(this.app.vault.on("modify", onFileChange));
    this.registerEvent(this.app.vault.on("rename", () => this.onChange()));
    this.registerEvent(this.app.vault.on("delete", () => this.onChange()));
    this.registerEvent(this.app.metadataCache.on("changed", () => this.onChange()));
    this.app.workspace.onLayoutReady(() => {
      const start = dateKey(addDays(new Date(), 1 - DATE_RANGE));
      for (const file of this.app.vault.getMarkdownFiles()) {
        for (const timestamp of [file.stat.ctime, file.stat.mtime]) {
          if (!timestamp) continue;
          const key = dateKey(new Date(timestamp));
          if (key >= start && key <= dateKey(new Date())) this.trackEdit(key, file.path);
        }
      }
      this.flushActivity();
      this.onChange();
    });

    this.command("setup-dashboard", "启用工作首页并备份旧 Dashboard", () => this.setupDashboard());
    this.command("quick-entry", "快速记录工作", () => new EntryModal(this, this.activeProject()).open());
    this.command("open-today", "打开或创建今日工作日志", async () => this.open(await this.daily(dateKey(new Date()))));
    this.command("open-pilot", "打开或创建 Taishan QA 工作台", async () => this.open(await this.pilot()));
    this.command("new-project", "新建项目工作台", () => this.newProject());
    for (const period of PERIODS) {
      this.command("report-" + period, "打开或创建本期" + LABELS[period], () => this.report(period));
    }
  }

  command(id, name, action) {
    this.addCommand({ id, name, callback: () => this.run(action) });
  }

  run(action) {
    Promise.resolve().then(action).catch(error => new Notice(error.message));
  }

  trackEdit(day, path) {
    const list = this.activity[day] ??= [];
    if (!list.includes(path)) list.push(path);
    const start = dateKey(addDays(new Date(), 1 - DATE_RANGE));
    for (const key of Object.keys(this.activity)) if (key < start) delete this.activity[key];
  }

  onunload() {
    this.flushActivity?.cancel?.();
    const data = { activity: JSON.parse(JSON.stringify(this.activity || {})) };
    this.writeActivity?.catch(() => {}).then(() => this.saveData(data))
      .catch(error => console.error("Work Journal activity save failed", error));
  }

  projectFiles() {
    return this.app.vault.getMarkdownFiles()
      .filter(file => file.path === PILOT || this.app.metadataCache.getFileCache(file)?.frontmatter?.work_project === true)
      .sort((a, b) => a.basename.localeCompare(b.basename, "zh-CN"));
  }

  activeProject() {
    const path = this.app.workspace.getActiveFile()?.path;
    return this.projectFiles().some(file => file.path === path) ? path : undefined;
  }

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

  open(file) {
    return this.app.workspace.getLeaf(false).openFile(file);
  }

  daily(day) {
    return this.ensure(DAILY + "/" + day + "·工作日志.md",
      "# " + day + "·工作日志\n\n## 工作记录\n\n## 随手记\n");
  }

  pilot() {
    return this.ensure(PILOT, projectContent(noteTitle(PILOT)));
  }

  async setupDashboard() {
    await this.pilot();
    const existing = this.app.vault.getAbstractFileByPath(DASHBOARD);
    const next = dashboardContent();
    if (!existing) {
      await this.open(await this.ensure(DASHBOARD, next));
      return;
    }
    if (!(existing instanceof TFile)) throw new Error("Dashboard.md 路径已被目录占用");
    const original = await this.app.vault.read(existing);
    if (!original.includes(MARKER)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const backupPath = "90_System/Dashboard·旧版备份·" + stamp + ".md";
      const backup = await this.ensure(backupPath, original);
      if (await this.app.vault.read(backup) !== original) throw new Error("旧 Dashboard 备份校验失败");
      await this.app.vault.process(existing, current => {
        if (current !== original) throw new Error("Dashboard 刚被修改，请重新运行命令");
        return next;
      });
    }
    await this.open(existing);
  }

  newProject() {
    const dialog = new Modal(this.app);
    dialog.onOpen = () => {
      dialog.contentEl.createEl("h2", { text: "新建项目工作台" });
      const form = dialog.contentEl.createEl("form");
      const name = form.createEl("input", { attr: { required: "", placeholder: "项目·工作流", "aria-label": "项目名称" } });
      const button = form.createEl("button", { text: "打开工作台", attr: { type: "submit" } });
      form.addEventListener("submit", event => {
        event.preventDefault();
        this.run(async () => {
          const title = name.value.trim();
          if (!title || /[\\/:*?"<>|[\]#^]/.test(title) || title.startsWith(".") || title.endsWith(".")) {
            throw new Error("请输入有效的项目名称");
          }
          const path = PROJECTS + "/" + title + ".md";
          const existing = this.app.vault.getAbstractFileByPath(path);
          if (existing instanceof TFile && this.app.metadataCache.getFileCache(existing)?.frontmatter?.work_project !== true) {
            throw new Error("同名笔记已存在，请换一个工作台标题");
          }
          button.disabled = true;
          try {
            await this.open(await this.ensure(path, projectContent(title)));
            dialog.close();
          } finally {
            button.disabled = false;
          }
        });
      });
      name.focus();
    };
    dialog.open();
  }

  async capture(key, projectPath, kind, input) {
    const description = input.replace(/\s*\r?\n\s*/g, " ").trim();
    if (!dayFrom(key) || !KINDS.includes(kind) || !description) throw new Error("请填写有效的日期、类型和记录");
    const project = this.projectFiles().find(file => file.path === projectPath);
    if (projectPath !== MISC && !project) throw new Error("项目工作台已移动或不存在，请重新选择");
    const scope = project ? "[[" + basePath(project.path) + "]]" : MISC;
    const file = await this.daily(key);
    await this.app.vault.process(file, content => insertEntry(content, "- " + scope + "｜" + kind + "｜" + description));
  }

  async report(period, date = new Date()) {
    const [start, end] = periodRange(date, period);
    const name = start + "·" + LABELS[period];
    const content = "# " + name + "\n\n覆盖 " + start + " 至 " + end +
      "\n\n## 汇报稿\n\n### 主要成果\n\n### 风险与需要协助\n\n### 下一阶段\n\n## 来自工作日志\n\n" +
      block({ view: "report", start, end });
    await this.open(await this.ensure(REPORTS + "/" + name + ".md", content));
  }

  async entries(start, end, projectPath) {
    const sources = this.app.vault.getMarkdownFiles().flatMap(file => {
      if (file.parent?.path !== DAILY) return [];
      const match = /^(\d{4}-\d{2}-\d{2})·工作日志$/.exec(file.basename);
      return match && match[1] >= start && match[1] <= end ? [{ file, day: match[1] }] : [];
    }).sort((a, b) => b.day.localeCompare(a.day));

    return (await Promise.all(sources.map(async ({ file, day }) => {
      const content = await this.app.vault.cachedRead(file);
      return parseEntries(content).flatMap(entry => {
        if (entry.target === MISC) return projectPath ? [] : [{ ...entry, day, file, project: MISC }];
        const target = this.app.metadataCache.getFirstLinkpathDest(entry.target, file.path);
        if (projectPath && projectPath !== target?.path) return [];
        return [{ ...entry, day, file, project: target?.path || entry.target }];
      });
    }))).flat();
  }

  async viewData(settings, sourcePath) {
    const now = new Date();
    if (settings.view === "dashboard") {
      const [start, end] = periodRange(now, "week");
      return { rows: await this.entries(start, end) };
    }
    if (settings.view === "project") {
      const [start] = periodRange(new Date(now.getFullYear(), now.getMonth() - 11, 1), "month");
      const [, end] = periodRange(now, "month");
      return { rows: await this.entries(start, end, sourcePath) };
    }
    if (settings.view === "report" && dayFrom(settings.start) && dayFrom(settings.end)) {
      return { rows: await this.entries(settings.start, settings.end) };
    }
    if (settings.view === "related") {
      const source = this.app.vault.getAbstractFileByPath(sourcePath);
      if (!(source instanceof TFile)) return { links: [] };
      const cache = this.app.metadataCache.getFileCache(source);
      const outgoing = (cache?.links || []).map(link => this.app.metadataCache.getFirstLinkpathDest(link.link, sourcePath)?.path);
      const incoming = Object.entries(this.app.metadataCache.resolvedLinks)
        .filter(([path, links]) => !path.startsWith(DAILY + "/") && links[sourcePath])
        .map(([path]) => path);
      return { links: [...new Set([...outgoing, ...incoming])].filter(path => path && path !== sourcePath).sort() };
    }
    throw new Error("未知的工作视图");
  }

  button(parent, label, action) {
    const button = parent.createEl("button", { text: label, attr: { type: "button" } });
    button.addEventListener("click", () => this.run(action));
    return button;
  }

  link(parent, path, label, from) {
    const link = parent.createEl("a", { text: label, cls: "internal-link", attr: { href: basePath(path), "data-href": basePath(path) } });
    link.addEventListener("click", event => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      this.run(() => this.app.workspace.openLinkText(basePath(path), from, event.ctrlKey || event.metaKey));
    });
  }

  async draw(parent, settings, ctx, component, model) {
    const from = ctx.sourcePath;
    if (settings.view === "related") {
      if (!model.links.length) parent.createEl("p", { text: "在这里链接资料，或从资料笔记链接到工作台。" });
      const list = parent.createEl("ul");
      for (const path of model.links) this.link(list.createEl("li"), path, noteTitle(path), from);
      return;
    }
    if (settings.view === "dashboard") {
      const actions = parent.createDiv({ cls: "work-journal-actions" });
      this.button(actions, "快速记录", () => new EntryModal(this).open());
      this.button(actions, "今天的日志", async () => this.open(await this.daily(dateKey(new Date()))));
      parent.createEl("h2", { text: "项目" });
      const list = parent.createEl("ul");
      for (const file of this.projectFiles()) this.link(list.createEl("li"), file.path, file.basename, from);
      this.button(parent, "新建项目工作台", () => this.newProject());
      parent.createEl("h2", { text: "周会与周期汇报" });
      const tools = parent.createDiv({ cls: "work-journal-actions" });
      const date = tools.createEl("input", { attr: { type: "date", "aria-label": "汇报所在日期" } });
      date.value = dateKey(new Date());
      for (const period of PERIODS) this.button(tools, LABELS[period], () => {
        const value = dayFrom(date.value);
        if (!value) throw new Error("请选择汇报所在日期");
        return this.report(period, value);
      });
      await this.drawRows(parent, model.rows.slice(0, 12), from, component);
      parent.createEl("h2", { text: "笔记编辑热力图" });
      this.drawHeatmap(parent);
      return;
    }
    if (settings.view === "project") {
      this.button(parent, "记录本项目进展", () => new EntryModal(this, from).open());
      await this.drawCalendar(parent, model.rows, from, component);
      parent.createEl("h3", { text: "最近 20 条项目记录" });
      await this.drawRows(parent, model.rows.slice(0, 20), from, component);
      return;
    }
    const groups = new Map();
    for (const row of model.rows) {
      if (!groups.has(row.project)) groups.set(row.project, []);
      groups.get(row.project).push(row);
    }
    if (!groups.size) parent.createEl("p", { text: "这个周期还没有工作记录。" });
    for (const [path, rows] of groups) {
      const title = parent.createEl("h3");
      if (path === MISC) title.setText(MISC);
      else this.link(title, path, noteTitle(path), from);
      for (const kind of ["成果", "阻塞", "进展", "下一步"]) {
        const selected = rows.filter(row => row.kind === kind);
        if (!selected.length) continue;
        const section = parent.createEl("details", { attr: kind === "成果" || kind === "阻塞" ? { open: "" } : {} });
        section.createEl("summary", { text: kind + "（" + selected.length + "）" });
        await this.drawRows(section, selected, from, component, false);
      }
    }
  }

  async drawRows(parent, rows, from, component, showProject = true) {
    if (!rows.length) {
      parent.createEl("p", { text: "暂无工作记录。" });
      return;
    }
    const table = parent.createEl("table");
    const head = table.createEl("thead").createEl("tr");
    for (const label of ["日期", ...(showProject ? ["项目"] : []), "类型", "记录"]) head.createEl("th", { text: label });
    const body = table.createEl("tbody");
    for (const row of rows) {
      const tr = body.createEl("tr");
      this.link(tr.createEl("td"), row.file.path, row.day, from);
      if (showProject) {
        const cell = tr.createEl("td");
        if (row.project === MISC) cell.setText(MISC);
        else this.link(cell, row.project, noteTitle(row.project), from);
      }
      tr.createEl("td", { text: row.kind });
      await MarkdownRenderer.render(this.app, row.text, tr.createEl("td"), row.file.path, component);
    }
  }

  async drawCalendar(parent, rows, from, component) {
    const now = new Date();
    const controls = parent.createDiv({ cls: "work-journal-actions" });
    const month = controls.createEl("input", { attr: { type: "month", "aria-label": "项目日历月份" } });
    month.value = dateKey(now).slice(0, 7);
    month.min = dateKey(new Date(now.getFullYear(), now.getMonth() - 11, 1)).slice(0, 7);
    month.max = month.value;
    const grid = parent.createDiv({ cls: "work-journal-calendar" });
    const detail = parent.createDiv();
    const byDay = new Map();
    for (const row of rows) {
      if (!byDay.has(row.day)) byDay.set(row.day, []);
      byDay.get(row.day).push(row);
    }
    const drawMonth = async () => {
      const first = dayFrom(month.value + "-01");
      if (!first || month.value < month.min || month.value > month.max) return;
      grid.empty();
      detail.empty();
      for (const label of ["一", "二", "三", "四", "五", "六", "日"]) grid.createEl("strong", { text: label });
      const [, end] = periodRange(first, "month");
      for (let index = 0; index < (first.getDay() + 6) % 7; index++) grid.createSpan();
      const showDay = async key => {
        detail.empty();
        detail.createEl("h4", { text: key });
        await this.drawRows(detail, byDay.get(key) || [], from, component, false);
      };
      let latest;
      for (let day = first; dateKey(day) <= end; day = addDays(day, 1)) {
        const key = dateKey(day);
        const count = byDay.get(key)?.length || 0;
        const label = String(day.getDate());
        if (count) {
          latest = key;
          const button = this.button(grid, label + " · " + count, () => showDay(key));
          button.setAttribute("aria-label", key + "，" + count + " 条工作记录");
        } else grid.createSpan({ text: label });
      }
      if (latest) await showDay(latest);
      else detail.createEl("p", { text: "这个月暂无项目记录。" });
    };
    month.addEventListener("change", () => this.run(drawMonth));
    await drawMonth();
  }

  drawHeatmap(parent) {
    const today = new Date();
    const grid = parent.createDiv({ cls: "work-journal-heatmap" });
    const start = addDays(today, 1 - DATE_RANGE);
    for (let index = 0; index < (start.getDay() + 6) % 7; index++) grid.createSpan();
    for (let index = 0; index < DATE_RANGE; index++) {
      const day = dateKey(addDays(start, index));
      const count = this.activity[day]?.length || 0;
      const label = day + "，编辑或创建 " + count + " 篇笔记";
      grid.createSpan({ cls: "work-journal-heat-cell work-journal-level-" + Math.min(count, 4),
        attr: { title: label, "aria-label": label } });
    }
    parent.createEl("small", { text: "过去 26 周。当天同一篇计一次，启用前按文件可见的创建和最近修改日期回填。" });
  }
}

module.exports = WorkJournal;
