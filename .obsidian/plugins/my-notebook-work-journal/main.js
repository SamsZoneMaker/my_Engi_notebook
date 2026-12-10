// My Notebook 工作台：任务工单、每日记录、任务总览（甘特图）、周期报告、Dashboard、图片粘贴命名、编辑热力图。
// 数据全部是普通 Markdown：任务 = 10_Work/任务/<状态>/*.md，记录 = 80_Periodic/Daily/YYYY-MM-DD.md 的「## 工作记录」小节。

//#region pure —— 纯函数，tests/run-tests.js 会单独抽出来测试，不要在这里引用 obsidian
const PERIODS = ["week", "month", "quarter", "half", "year"];
const LABELS = { week: "周报", month: "月报", quarter: "季度报", half: "半年报", year: "年报" };
const PREVIOUS_LABELS = { week: "上周周报", month: "上月月报", quarter: "上季度报", half: "上期半年报", year: "上年年报" };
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

function previousPeriodDate(date, period) {
  const [start] = periodRange(date, period);
  return addDays(dayFrom(start), -1);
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
// 阻塞解决后在行尾加 ✅YYYY-MM-DD，解析为 resolved
function parseEntries(content) {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex(line => /^## 工作记录\s*$/.test(line));
  if (start < 0) return [];
  const entries = [];
  let fence = null;
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index];
    const marker = isFence(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    if (/^#{1,2}(?:\s|$)/.test(line)) break;
    const row = /^[-*] (\[\[[^\]\r\n]+\]\]|杂项)\s*｜\s*(进展|成果|阻塞|下一步)\s*｜(.+)$/.exec(line);
    if (!row) continue;
    let text = row[3].trim();
    const done = /\s*✅\s*(\d{4}-\d{2}-\d{2})$/u.exec(text);
    if (done) text = text.slice(0, done.index).trim();
    if (!text) continue;
    const target = row[1] === MISC ? MISC : row[1].slice(2, -2).split("|")[0].split("#")[0].trim();
    entries.push({ target, kind: row[2], text, resolved: done ? done[1] : null, line: index, raw: line });
  }
  return entries;
}

function resolveEntryLine(line, key) {
  return line.replace(/\s*$/, "") + " ✅" + key;
}

// 外部链接短标签：JIRA / Gerrit / GitLab / GitHub，认不出返回 null
function shortLinkLabel(url) {
  let m;
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) return null;
  if ((m = /\/browse\/([A-Z][A-Z0-9_]+-\d+)(?:[/?#]|$)/.exec(url)) || (m = /[?&]selectedIssue=([A-Z][A-Z0-9_]+-\d+)/.exec(url))) {
    return { kind: "jira", label: m[1] };
  }
  if ((m = /^https?:\/\/github\.com\/[^/\s]+\/([^/\s]+)\/(pull|issues|commit)\/([0-9a-f]+)/i.exec(url))) {
    return { kind: "github", label: m[1] + (m[2] === "commit" ? "@" + m[3].slice(0, 7) : "#" + m[3]) };
  }
  if ((m = /\/([^/\s]+)\/-\/(merge_requests|issues|commit)\/([0-9a-f]+)/i.exec(url))) {
    const sep = { merge_requests: "!", issues: "#", commit: "@" }[m[2]];
    return { kind: "gitlab", label: m[1] + sep + (m[2] === "commit" ? m[3].slice(0, 7) : m[3]) };
  }
  if ((m = /\/c\/(?:[^\s?#]+\/\+\/)(\d+)(?:[/?#]|$)/.exec(url)) || (m = /#\/c\/(\d+)/.exec(url)) ||
      (/^https?:\/\/[^/]*gerrit/i.test(url) && (m = /\/c\/(\d+)(?:[/?#]|$)/.exec(url)))) {
    return { kind: "gerrit", label: "Gerrit " + m[1] };
  }
  return null;
}

// 漏记提醒：周一到周五，到点（HH:mm）之后
function reminderDue(now, at = "18:00") {
  const day = now.getDay();
  if (day === 0 || day === 6) return false;
  const [h, m] = String(at).split(":").map(Number);
  return now.getHours() * 60 + now.getMinutes() >= (h || 0) * 60 + (m || 0);
}

// 最近编辑：按 activity（日期 → 路径列表）倒序取，跳过 keep 返回 false 的
function recentFromActivity(maps, limit, keep) {
  const days = [...new Set(maps.flatMap(m => Object.keys(m || {})))].sort().reverse();
  const out = [];
  const seen = new Set();
  for (const day of days) {
    const paths = maps.flatMap(m => m?.[day] || []).reverse();
    for (const path of paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      if (!keep(path)) continue;
      out.push({ path, day });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// 日历月视图：周一开头，每格是 YYYY-MM-DD 或 null（月外补位），按周分行
function monthGrid(year, month) {
  const first = new Date(year, month, 1, 12);
  const days = new Date(year, month + 1, 0, 12).getDate();
  const cells = Array((first.getDay() + 6) % 7).fill(null);
  for (let d = 1; d <= days; d++) cells.push(dateKey(new Date(year, month, d, 12)));
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// 合并多台设备的 activity：每天的笔记集合 + 每篇笔记最早出现的日期
function mergeActivity(maps) {
  const byDay = new Map();
  const firstSeen = new Map();
  for (const map of maps) {
    for (const [day, list] of Object.entries(map || {})) {
      if (!byDay.has(day)) byDay.set(day, new Set());
      for (const path of list) {
        byDay.get(day).add(path);
        if (!firstSeen.has(path) || firstSeen.get(path) > day) firstSeen.set(path, day);
      }
    }
  }
  return { byDay, firstSeen };
}

// 某一天的笔记：created 属性等于当天 → 新增；没有 created 属性时看它最早出现在 activity 的日期；其余编辑。新增排前
function dayNotes(day, edited, createdOn, firstSeen, createdOf = new Map()) {
  const out = new Map();
  for (const path of createdOn) out.set(path, "新增");
  for (const path of edited) {
    if (out.has(path)) continue;
    const born = createdOf.has(path) ? createdOf.get(path) : firstSeen.get(path);
    out.set(path, born === day ? "新增" : "编辑");
  }
  return [...out].map(([path, kind]) => ({ path, kind }))
    .sort((a, b) => (a.kind === "新增" ? 0 : 1) - (b.kind === "新增" ? 0 : 1) || a.path.localeCompare(b.path, "zh-CN"));
}

// 报告「汇报稿」草稿：每个任务压成几行
function reportDraft(groups) {
  const clean = row => plainMarkdown(row.text).replace(/[。；;，,.\s]+$/u, "");
  const join = rows => rows.map(clean).join("；");
  const out = [];
  for (const group of groups) {
    const of = kind => group.rows.filter(row => row.kind === kind);
    const blocked = of("阻塞");
    const lines = [
      ["成果", of("成果")],
      ["进展", of("进展").slice(-3)],
      ["阻塞", blocked.filter(row => !row.resolved)],
      ["已解决", blocked.filter(row => row.resolved)],
      ["下一步", of("下一步").slice(-2)],
    ].filter(([, rows]) => rows.length);
    if (!lines.length) continue;
    out.push("- **" + group.name + "**" + (group.project ? "（" + group.project + "）" : ""));
    for (const [label, rows] of lines) out.push("  - " + label + "：" + join(rows));
  }
  return out.join("\n");
}

function blockerResolvedOn(row) {
  return row.resolved && row.resolved >= row.day && dayFrom(row.resolved) ? row.resolved : null;
}

// groups 只包含本期记录；history 包含期末及之前的记录，避免漏掉跨期阻塞。
function reviewSummary(groups, tasks, milestones, start, end, history) {
  const inRange = day => !!day && day >= start && day <= end;
  const rows = groups.flatMap(group => group.rows);
  const blockers = history.filter(row => row.kind === "阻塞" && row.day <= end);
  return {
    finished: tasks.filter(task => task.status === "已完成" && inRange(task.end)).map(task => task.name),
    finishedNotes: tasks.filter(task => task.status === "已完成" && inRange(task.end)).map(task => ({ name: task.name, summary: task.summary || "" })),
    milestones: milestones.filter(ms => inRange(ms.doneOn)).sort((a, b) => a.doneOn.localeCompare(b.doneOn)),
    results: rows.filter(row => row.kind === "成果").length,
    blockersNew: blockers.filter(row => inRange(row.day)).length,
    blockersResolved: blockers.filter(row => inRange(blockerResolvedOn(row))).length,
    blockersOpen: blockers.filter(row => {
      const resolved = blockerResolvedOn(row);
      return !resolved || resolved > end;
    }).length,
    top: groups.filter(group => group.name !== MISC)
      .map(group => ({ name: group.name, count: group.rows.length }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN")).slice(0, 3),
  };
}

function reviewDraft(summary) {
  const out = [];
  const notes = summary.finishedNotes || [];
  if (notes.some(n => n.summary)) {
    out.push("- 完成任务：");
    for (const n of notes) out.push("  - " + n.name + (n.summary ? "：" + n.summary.replace(/\s*\r?\n\s*/g, " ") : ""));
  } else if (summary.finished.length) out.push("- 完成任务：" + summary.finished.join("、"));
  if (summary.milestones.length) out.push("- 达成里程碑：" + summary.milestones.map(ms => ms.task + "·" + plainMarkdown(ms.text)).join("；"));
  out.push("- 成果 " + summary.results + " 条；阻塞新增 " + summary.blockersNew + "、解决 " + summary.blockersResolved + "、期末未解决 " + summary.blockersOpen);
  if (summary.top.length) out.push("- 记录最多：" + summary.top.map(t => t.name + "（" + t.count + " 条）").join("、"));
  return out.join("\n");
}

// 取 / 换「## 标题」小节正文（到下一个一、二级标题为止）
function sectionBounds(lines, heading) {
  let start = -1;
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = isFence(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    if (start < 0) {
      if (/^ {0,3}## /.test(line) && line.trim() === "## " + heading) start = i;
    } else if (/^ {0,3}#{1,2}\s/.test(line)) {
      return [start, i];
    }
  }
  return start < 0 ? null : [start, lines.length];
}

function savedReportDraft(content) {
  const lines = content.split(/\r?\n/);
  const bounds = sectionBounds(lines, "汇报稿");
  if (!bounds) return "";
  let [start, end] = bounds;
  start++;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  const body = lines.slice(start, end).join("\n");
  return body.trim() === "-" ? "" : body;
}

function replaceSection(content, heading, body) {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const bounds = sectionBounds(lines, heading);
  const block = ["", ...body.split(/\r?\n/), ""];
  if (!bounds) return content.replace(/\s*$/, "") + newline + newline + "## " + heading + newline + block.join(newline);
  return [...lines.slice(0, bounds[0] + 1), ...block, ...lines.slice(bounds[1])].join(newline);
}

// 随手记一行 → 正文 / 笔记名
function jotText(line) {
  return line.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/, "").trim();
}

function noteNameFromText(text, max = 30) {
  const plain = plainMarkdown(text).replace(/https?:\/\/\S+/g, "").replace(/[#*_~=>]/g, "");
  const first = plain.split(/[。！？!?；;\n]/)[0];
  return safeFileName(first).slice(0, max).trim();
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

function taskContent({ name, project, start, due, goal, folder }) {
  const yaml = value => (value ? " " + (/[:#\[\]{}&*!|>'"%@`,]/.test(value) ? JSON.stringify(value) : value) : "");
  return "---\n" +
    "type: task\n" +
    "status: 进行中\n" +
    "project:" + yaml(project) + "\n" +
    (folder ? "folder:" + yaml(folder) + "\n" : "") +
    "start:" + yaml(start) + "\n" +
    "due:" + yaml(due) + "\n" +
    "end:\n" +
    "cssclasses:\n  - wj-wide\n" +
    "---\n" +
    "> [!abstract] 目标\n> " + (goal || "") + "\n\n" +
    "## 待办\n\n<!-- 每行一件事：- [ ] 做什么 #task 📅 日期；里程碑再加 #milestone -->\n\n" +
    "## 工作台\n\n```work-journal\n{\"view\":\"task\"}\n```\n";
}

// 会议纪要：Action Items 写成 #task 复选框，会出现在关联任务的工作台「待办」里
function meetingContent({ date, title, task, project }) {
  const quote = value => JSON.stringify(value);
  return "---\n" +
    "type: meeting\n" +
    "created: " + date + "\n" +
    (project ? "project: " + (/[:#\[\]{}&*!|>'"%@`,]/.test(project) ? quote(project) : project) + "\n" : "") +
    (task ? "task:\n  - " + quote(task) + "\n" : "") +
    "---\n" +
    "> [!info] " + (title || "会议") + "\n" +
    "> 时间：" + date + "　参会：\n\n" +
    "## 议题\n\n- \n\n" +
    "## 结论\n\n- \n\n" +
    "## Action Items\n\n<!-- 有行动项才新增一行：- [ ] 负责人做什么 #task 📅 YYYY-MM-DD -->\n";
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
  const due = /📅\s*(\d{4}-\d{2}-\d{2})/u.exec(body);
  const doneOn = /✅\s*(\d{4}-\d{2}-\d{2})/u.exec(body);
  const prio = /[🔺⏫🔼🔽⏬]/u.exec(body);
  const text = body
    .replace(/(^|\s)#(?:task|milestone)(?=\s|$)/g, "$1")
    .replace(/#待重新安排/gu, "")
    .replace(/[📅⏳🛫➕✅❌]\s*\d{4}-\d{2}-\d{2}/gu, "")
    .replace(/🆔\s*\S+/gu, "")
    .replace(/[🔺⏫🔼🔽⏬🔁]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    status: m[2],
    done: m[2] !== " " && m[2] !== "/",
    isTask: /(?:^|\s)#task(?=\s|$)/.test(body),
    isMilestone: /(?:^|\s)#milestone(?=\s|$)/.test(body),
    rescheduled: /#待重新安排/u.test(body),
    due: due ? due[1] : null,
    doneOn: doneOn ? doneOn[1] : null,
    priority: prio ? PRIORITY[prio[0]] : 2,
    text,
  };
}

// 只检查 Obsidian 索引中的复选框，排除代码示例、注释和没有动作文字的占位。
function taskTodoRows(lines, items, heading) {
  const bounds = heading ? sectionBounds(lines, heading) : [-1, lines.length];
  if (!bounds) return [];
  const [start, end] = bounds;
  const rows = [];
  for (const item of items) {
    const line = item.position.start.line;
    if (item.task == null || line <= start || line >= end) continue;
    const raw = lines[line];
    const todo = raw && parseTodo(raw);
    if (todo?.isTask && todo.text) rows.push({ ...todo, line, raw });
  }
  return rows;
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
      for (const row of rows) out.push("  - " + row.day.slice(5) + " " + plainMarkdown(row.text) + (row.resolved ? "（已解决 " + row.resolved.slice(5) + "）" : ""));
    }
  }
  return out.join("\n");
}

// Templater 的光标占位：去掉并返回它的位置（行、列）
function takeCursorMarker(content) {
  const m = /<%\s*tp\.file\.cursor\(\s*\d*\s*\)\s*%>/.exec(content);
  if (!m) return { content, cursor: null };
  const before = content.slice(0, m.index).split("\n");
  return {
    content: content.slice(0, m.index) + content.slice(m.index + m[0].length),
    cursor: { line: before.length - 1, ch: before.at(-1).length },
  };
}

// 给多值属性追加一个值（字符串也转成数组），已存在就不动
function appendValue(current, value) {
  const list = Array.isArray(current) ? [...current] : current ? [current] : [];
  return list.includes(value) ? list : [...list, value];
}

// 长路径 / 长 URL 只在显示时缩短：「…\文件名」，完整内容放 title。不改笔记原文
const LONG_PATH = /https?:\/\/[^\s<>()\]]+|[A-Za-z]:\\[^\s<>"|*?]+|(?<=^|\s)\/[^\s/]+(?:\/[^\s/]+){2,}/g;

function shortPath(full, max = 40) {
  if (full.length <= max) return full;
  if (/^https?:\/\//.test(full)) {
    const url = full.replace(/[/?#]+$/, "");
    const host = /^https?:\/\/([^/?#]+)/.exec(url)[1];
    const last = url.split(/[/?#]/).filter(Boolean).at(-1);
    return last && last !== host ? host + "/…/" + last : host + "/…";
  }
  const sep = full.includes("\\") ? "\\" : "/";
  return "…" + sep + full.split(/[\\/]/).filter(Boolean).at(-1);
}

function splitLongPaths(text, max = 40) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(LONG_PATH)) {
    let full = m[0];
    // 路径后面紧跟中文（没有空格）时，在扩展名处截断：…笔记.md补充进本笔记
    if (!/^https?:/.test(full)) full = /^(.*?\.[A-Za-z0-9]{1,8})(?=[　-鿿＀-￯])/u.exec(full)?.[1] || full;
    if (full.length <= max) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: shortPath(full, max), full });
    last = m.index + full.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// 渲染前把长的本地路径换成带 title 的短文本（URL 交给链接渲染后再缩短）
function shortenPathsMarkdown(text, max = 40) {
  const escape = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return splitLongPaths(text, max)
    .map(part => (part.full && !/^https?:/.test(part.full) ? '<span class="wj-path" title="' + escape(part.full) + '">' + escape(part.text) + "</span>" : part.full || part.text))
    .join("");
}

function plainMarkdown(text) {
  return text
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/!?\[\[([^\]]+)\]\]/g, (_, p) => p.split("#")[0].split("/").pop())
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "");
}

// 甘特图第二行表头（格子太窄放不下日期时）：连续日期按自然周（周一起）合并
function weekSpans(days) {
  const spans = [];
  for (let i = 0; i < days.length; i++) {
    const [year, week] = isoWeek(dayFrom(days[i]));
    const last = spans[spans.length - 1];
    if (last && last.year === year && last.week === week) { last.count++; last.end = days[i]; }
    else spans.push({ index: i, count: 1, year, week, start: days[i], end: days[i] });
  }
  return spans;
}

// 新建任务填项目名时，找出和已有项目「像但不一样」的：大小写 / 空格 / 分隔符不同、互相包含、差一两个字
function projectKey(name) {
  return String(name).toLowerCase().replace(/[\s·_\-.・]+/g, "");
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

function similarProjects(name, projects) {
  const input = String(name || "").trim();
  if (!input || projects.includes(input)) return [];
  const key = projectKey(input);
  if (!key) return [];
  return projects.filter(p => {
    const other = projectKey(p);
    if (!other) return false;
    if (other === key) return true;
    const short = Math.min(key.length, other.length);
    if (short >= 3 && (other.includes(key) || key.includes(other))) return true;
    const allowed = short >= 8 ? 2 : short >= 4 ? 1 : 0;
    return allowed > 0 && editDistance(key, other) <= allowed;
  });
}

// 任务子文件夹默认名：去掉开头的「项目名·」，例如 FW·release platform → release platform
function taskFolderName(name, project) {
  const text = String(name || "").trim();
  const p = String(project || "").trim();
  if (p && text.toLowerCase().startsWith(p.toLowerCase())) {
    const rest = text.slice(p.length).replace(/^[\s·・_\-:：]+/, "");
    if (rest && rest !== text.slice(p.length)) return rest;
  }
  return text;
}

// 任务页「## 完成总结」：一两句话的成果，任务完成时写
const SUMMARY_HEADING = "完成总结";

function taskSummary(content) {
  const lines = content.split(/\r?\n/);
  const bounds = sectionBounds(lines, SUMMARY_HEADING);
  if (!bounds) return "";
  return lines.slice(bounds[0] + 1, bounds[1]).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim();
}

// 已有小节就替换；没有就插在「## 待办」前面（紧跟目标），再不行放到文末
function setTaskSummary(content, text) {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  if (sectionBounds(lines, SUMMARY_HEADING)) return replaceSection(content, SUMMARY_HEADING, text.trim());
  const anchor = sectionBounds(lines, "待办") || sectionBounds(lines, "工作台");
  if (!anchor) return replaceSection(content, SUMMARY_HEADING, text.trim());
  const block = ["## " + SUMMARY_HEADING, "", ...text.trim().split(/\r?\n/), ""];
  return [...lines.slice(0, anchor[0]), ...block, ...lines.slice(anchor[0])].join(newline);
}
//#endregion pure

const {
  Plugin, Modal, Notice, TFile, TFolder, MarkdownView, MarkdownRenderer, MarkdownRenderChild, debounce,
  FuzzySuggestModal, PluginSettingTab, Setting, prepareFuzzySearch, getLinkpath,
} = require("obsidian");

const DEFAULT_SETTINGS = { openInNewTab: true, remind: true, remindAt: "18:00" };
const MEETING_DIR = "10_Work/会议纪要";
const TEMPLATES = { knowledge: "90_System/Templates/知识笔记.md", inbox: "90_System/Templates/Inbox 速记.md", moc: "90_System/Templates/MOC.md" };
const NOTE_KINDS = [["knowledge", "知识笔记"], ["inbox", "Inbox 速记"], ["meeting", "会议纪要"], ["moc", "MOC"]];
const TASK_DIR = "10_Work/任务";          // 下面按状态分子目录：待开始 / 进行中 / 暂停 / 已完成，改状态自动移动
const WORK_DIR = "10_Work";
const LESSONS_DIR = "10_Work/任务完成总结"; // 所有「经验总结」统一放这里
const OVERVIEW = "10_Work/任务总览.md";
const DAILY = "80_Periodic/Daily";
const REPORTS = "80_Periodic/Reports";
const INBOX = "00_Inbox";
const INDEX = "90_System/笔记索引.base";
const TODO_LIST = "90_System/任务清单.md";
const LESSONS_BODY = "## 背景\n\n- \n\n## 做法\n\n- \n\n## 踩坑\n\n- \n\n## 可复用结论\n\n- ";
const ASSETS = "assets";
const DASHBOARD = "Dashboard.md";
const ACTIVITY_DIR = "90_System/activity";
const HEAT_WEEKS = 53;

function basePath(path) {
  return path.replace(/\.md$/i, "");
}

function safeDecode(text) {
  try { return decodeURI(text); } catch { return text; }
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

// 输入框 / 文本框下方的轻量候选列表（[[ 补全、目录选择共用）
class InlineSuggest {
  constructor(el, source) {
    this.el = el;
    this.source = source;
    this.items = [];
    this.index = 0;
    const host = el.parentElement;
    host.addClass("wj-suggest-host");
    this.box = host.createDiv({ cls: "wj-suggest" });
    this.box.hide();
    el.addEventListener("input", () => this.update());
    el.addEventListener("focus", () => this.update());
    el.addEventListener("keydown", event => this.key(event));
    el.addEventListener("blur", () => window.setTimeout(() => this.close(), 150));
  }

  get isOpen() {
    return this.box.isShown();
  }

  update() {
    const ctx = this.source.context(this.el);
    if (!ctx) return this.close();
    this.ctx = ctx;
    this.items = this.source.items(ctx.query).slice(0, 8);
    if (!this.items.length) return this.close();
    this.index = 0;
    this.render();
    this.box.show();
  }

  render() {
    this.box.empty();
    this.items.forEach((item, i) => {
      const row = this.box.createDiv({ cls: "wj-suggest-item" + (i === this.index ? " is-selected" : "") });
      row.createDiv({ text: item.label });
      if (item.note) row.createDiv({ cls: "wj-suggest-note", text: item.note });
      row.addEventListener("mousedown", event => { event.preventDefault(); this.pick(i); });
    });
  }

  key(event) {
    if (!this.isOpen) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.index = (this.index + (event.key === "ArrowDown" ? 1 : -1) + this.items.length) % this.items.length;
      this.render();
    } else if ((event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      this.pick(this.index);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  }

  pick(i) {
    const item = this.items[i];
    if (!item) return;
    this.source.pick(this.el, this.ctx, item);
    this.close();
  }

  close() {
    this.box.hide();
  }
}

// 模糊匹配：先按名字，再按路径
function fuzzyPick(query, list, text, note) {
  const match = prepareFuzzySearch(query);
  return list
    .map(item => {
      const a = match(text(item));
      const b = a ? null : match(note(item));
      const score = a ? a.score + 1 : b ? b.score : null;
      return score === null ? null : { item, score };
    })
    .filter(Boolean)
    .sort((x, y) => y.score - x.score)
    .map(x => x.item);
}

// 在文本框里输入 [[ 弹出笔记搜索
function linkSource(plugin, sourcePath = "") {
  return {
    context(el) {
      const pos = el.selectionStart;
      const m = /\[\[([^[\]|#\n]*)$/.exec(el.value.slice(0, pos));
      return m ? { query: m[1], from: pos - m[1].length, to: pos } : null;
    },
    items(query) {
      const files = plugin.linkableFiles();
      const list = query.trim()
        ? fuzzyPick(query.trim(), files, f => f.basename, f => f.path)
        : plugin.recentNotes(8).map(r => plugin.app.vault.getAbstractFileByPath(r.path)).filter(f => f instanceof TFile);
      return list.map(file => ({
        label: file.basename,
        note: file.parent?.path === "/" ? "" : file.parent?.path,
        value: plugin.app.metadataCache.fileToLinktext(file, sourcePath, true),
      }));
    },
    pick(el, ctx, item) {
      const after = el.value.slice(ctx.to).replace(/^[^\]\n]*\]\]/, "");
      el.value = el.value.slice(0, ctx.from) + item.value + "]]" + after;
      const caret = ctx.from + item.value.length + 2;
      el.setSelectionRange(caret, caret);
      el.focus();
    },
  };
}

// 目录输入框：按大类 / 子目录模糊选择
function folderSource(plugin) {
  return {
    context: el => ({ query: el.value.trim() }),
    items(query) {
      const folders = plugin.noteFolders();
      const list = query ? fuzzyPick(query, folders, f => f.split("/").at(-1), f => f) : folders;
      return list.map(f => ({ label: f.split("/").at(-1), note: f, value: f }));
    },
    pick(el, ctx, item) {
      el.value = item.value;
    },
  };
}

class EntryModal extends FormModal {
  constructor(plugin, taskPath, kind) {
    super(plugin.app, "记一条");
    this.plugin = plugin;
    this.taskPath = taskPath;
    this.kind = kind;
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
    if (this.kind) kind.value = this.kind;
    const date = this.field(row, "日期", "input", { type: "date", required: "" });
    date.value = today();
    const text = this.field(form, "内容", "textarea", { rows: "3", required: "", placeholder: "做了什么 / 结果是什么。输入 [[ 搜索笔记插入双链。Ctrl+Enter 保存" });
    new InlineSuggest(text, linkSource(plugin, DAILY + "/" + date.value + ".md"));
    const count = form.createDiv({ cls: "wj-muted" });
    let saved = 0;
    const actions = form.createDiv({ cls: "wj-form-actions" });
    const again = actions.createEl("button", { text: "保存，再记一条", attr: { type: "button", title: "Ctrl+Shift+Enter" } });
    const submit = actions.createEl("button", { text: "保存", cls: "mod-cta", attr: { type: "submit" } });
    const save = async keepOpen => {
      submit.disabled = again.disabled = true;
      try {
        await plugin.capture(date.value, task.value, kind.value, text.value);
        saved++;
        if (keepOpen) {
          new Notice("已记到 " + date.value);
          text.value = "";
          count.setText("这次已记 " + saved + " 条，继续写下一条；写完点「保存」或按 Esc 关闭。");
          text.focus();
        } else {
          new Notice("已记到 " + date.value);
          this.close();
        }
      } catch (error) {
        new Notice(error.message);
      } finally {
        submit.disabled = again.disabled = false;
      }
    };
    form.addEventListener("submit", event => { event.preventDefault(); save(false); });
    again.addEventListener("click", () => save(true));
    text.addEventListener("keydown", event => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(event.shiftKey); }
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
    const projects = plugin.projects();
    const list = form.createEl("datalist", { attr: { id: "wj-projects" } });
    for (const p of projects) list.createEl("option", { value: p });
    // 和已有项目很像时提示，一键改用已有的
    const hint = form.createDiv({ cls: "wj-project-hint" });
    // 项目还没有 10_Work/<项目>/ 目录时，可选顺手建一个（默认不建）
    const folderRow = form.createEl("label", { cls: "wj-check" });
    const makeFolder = folderRow.createEl("input", { attr: { type: "checkbox" } });
    const folderText = folderRow.createSpan();
    // 再在项目文件夹里建一个任务子文件夹（默认不建），名字可改
    const subRow = form.createDiv({ cls: "wj-check wj-sub-folder" });
    const subLabel = subRow.createEl("label", { cls: "wj-check" });
    const makeSub = subLabel.createEl("input", { attr: { type: "checkbox" } });
    const subText = subLabel.createSpan();
    const subName = subRow.createEl("input", { attr: { type: "text", "aria-label": "任务子文件夹名" } });
    let subEdited = false;
    subName.addEventListener("input", () => { subEdited = true; if (subName.value.trim()) makeSub.checked = true; syncChecks(); });
    const syncChecks = () => {
      const value = project.value.trim();
      // 勾子文件夹但项目文件夹还没有 → 连项目文件夹一起建；取消项目文件夹 → 子文件夹也取消
      if (makeSub.checked && value && !plugin.projectFolder(value)) makeFolder.checked = true;
      subName.disabled = !makeSub.checked;
    };
    makeSub.addEventListener("change", syncChecks);
    makeFolder.addEventListener("change", () => { if (!makeFolder.checked) makeSub.checked = false; syncChecks(); });
    const update = () => {
      const value = project.value.trim();
      const similar = similarProjects(value, projects);
      hint.empty();
      hint.toggle(similar.length > 0);
      if (similar.length) {
        hint.appendText("⚠ 和已有项目很像：");
        similar.forEach((p, i) => {
          if (i) hint.appendText("、");
          const pick = hint.createEl("a", { text: p, attr: { href: "#", title: "改用「" + p + "」" } });
          pick.addEventListener("click", event => { event.preventDefault(); project.value = p; update(); });
        });
        hint.appendText("。点名字改用它；确实是新项目就不用管。");
      }
      const needsFolder = !!value && !plugin.projectFolder(value);
      folderRow.toggle(needsFolder);
      if (!needsFolder) makeFolder.checked = false;
      folderText.setText("在 " + WORK_DIR + "/ 下新建文件夹「" + value + "」（以后放这个项目的资料笔记）");
      subRow.toggle(!!value);
      subText.setText("再建任务子文件夹 " + WORK_DIR + "/" + value + "/");
      if (!subEdited) subName.value = taskFolderName(name.value, value);
      syncChecks();
    };
    project.addEventListener("input", update);
    project.addEventListener("change", update);
    name.addEventListener("input", update);
    update();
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
      const value = project.value.trim();
      const similar = similarProjects(value, projects);
      const ask = similar.length
        ? plugin.confirm("项目「" + value + "」和已有的「" + similar.join("」「") + "」很像。确定要作为一个新项目吗？", "就用「" + value + "」")
        : Promise.resolve(true);
      ask.then(ok => {
        if (!ok) { project.focus(); return; }
        return plugin.createTask({ name: name.value.trim(), project: value, start: start.value, due: due.value, goal: goal.value.trim(),
          makeFolder: makeFolder.checked, subFolder: makeSub.checked ? subName.value.trim() || taskFolderName(name.value, value) : "" })
          .then(file => { this.close(); return plugin.open(file); });
      })
        .catch(error => new Notice(error.message))
        .finally(() => { submit.disabled = false; });
    });
    window.setTimeout(() => name.focus(), 0);
  }
}

// 完成任务：一两句话的完成总结（写进任务页「## 完成总结」），可顺带开一篇经验总结。
// done = 任务已经是「已完成」（看板拖过去的、或事后补写），只改总结不改状态。
class FinishModal extends FormModal {
  constructor(plugin, task, { done, summary, results, resolve }) {
    super(plugin.app, "完成任务");
    this.plugin = plugin;
    this.task = task;
    this.done = done;
    this.summary = summary || "";
    this.results = results || [];
    this.resolve = resolve;
    this.answer = null;
  }

  onOpen() {
    const { contentEl, task } = this;
    this.modalEl.addClass("wj-modal", "wj-finish-modal");
    contentEl.createEl("h3", { text: this.done ? "「" + task.name + "」的完成总结" : "完成「" + task.name + "」🎉" });
    const form = contentEl.createEl("form", { cls: "wj-form" });
    let end = null;
    if (!this.done) {
      end = this.field(form, "完成日期", "input", { type: "date", required: "" });
      end.value = task.end || today();
    }
    const text = this.field(form, "完成总结：一两句话说清做成了什么", "textarea", {
      rows: "3", placeholder: "交付了什么、效果如何。例如：mcu 固件接入 CI，提交后自动编译 + 冒烟测试，验证从 30 分钟缩到 5 分钟",
    });
    text.value = this.summary;
    if (this.results.length) {
      const ref = form.createEl("details", { cls: "wj-finish-ref" });
      ref.createEl("summary", { text: "参考：这个任务记过的成果（" + this.results.length + "）" });
      const ul = ref.createEl("ul");
      for (const r of this.results) ul.createEl("li", { text: r.day.slice(5) + "　" + plainMarkdown(r.text) });
    }
    const lessonsRow = form.createEl("label", { cls: "wj-check" });
    const lessons = lessonsRow.createEl("input", { attr: { type: "checkbox" } });
    lessonsRow.appendText(" 再写一篇经验总结（放到 " + LESSONS_DIR + "/）");
    form.createEl("p", { cls: "wj-muted", text: "总结写在任务页顶部「完成总结」小节，月报 / 季度复盘会直接引用；可以先空着，之后在工作台点「写完成总结」补。Ctrl+Enter 提交。" });
    const actions = form.createDiv({ cls: "wj-form-actions" });
    actions.createEl("button", { text: "取消", attr: { type: "button" } }).addEventListener("click", () => this.close());
    actions.createEl("button", { text: this.done ? "保存" : "完成任务", cls: "mod-cta", attr: { type: "submit" } });
    text.addEventListener("keydown", event => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (end && !dayFrom(end.value)) { new Notice("完成日期无效"); return; }
      this.answer = { end: end ? end.value : "", summary: text.value.trim(), lessons: lessons.checked };
      this.close();
    });
    window.setTimeout(() => text.focus(), 0);
  }

  onClose() {
    this.contentEl.empty();
    this.resolve(this.answer);
  }
}

// 新建笔记：知识笔记 / Inbox 速记 / 会议纪要 / MOC
class NewNoteModal extends FormModal {
  constructor(plugin, kind = "knowledge", options = {}) {
    super(plugin.app, "新建笔记");
    this.plugin = plugin;
    this.kind = kind;
    this.options = options; // { task, name, body, after(file) }
  }

  onOpen() {
    const { contentEl, plugin, options } = this;
    this.modalEl.addClass("wj-modal");
    contentEl.createEl("h3", { text: options.title || "新建笔记" });
    const form = contentEl.createEl("form", { cls: "wj-form" });

    const kinds = form.createDiv({ cls: "wj-segment wj-kind-switch" });
    const buttons = new Map();
    for (const [value, label] of NOTE_KINDS) {
      const b = kinds.createEl("button", { text: label, cls: "wj-btn", attr: { type: "button" } });
      b.addEventListener("click", () => { this.kind = value; sync(); });
      buttons.set(value, b);
    }

    const name = this.field(form, "名字", "input");
    if (options.name) name.value = options.name;
    const folderWrap = form.createDiv();
    const folder = this.field(folderWrap, "放在（输入大类或子目录名筛选）", "input", { placeholder: "例如 PCIe、Verification、Taishan" });
    new InlineSuggest(folder, folderSource(plugin));
    folder.value = plugin.defaultFolder(options.task);
    const taskWrap = form.createDiv();
    const task = this.field(taskWrap, "关联任务（可空）", "select");
    task.createEl("option", { text: "（不关联）", value: "" });
    for (const t of plugin.tasks()) {
      task.createEl("option", { text: t.name + (t.status === "进行中" ? "" : "（" + t.status + "）"), value: t.path });
    }
    if (options.task) task.value = options.task.path;
    task.addEventListener("change", () => {
      if (this.kind === "knowledge" && task.value) folder.value = plugin.defaultFolder(plugin.task(task.value));
    });
    const hint = form.createEl("p", { cls: "wj-muted" });

    const actions = form.createDiv({ cls: "wj-form-actions" });
    const submit = actions.createEl("button", { text: "创建并打开", cls: "mod-cta", attr: { type: "submit" } });

    const sync = () => {
      for (const [value, b] of buttons) b.toggleClass("is-active", value === this.kind);
      folderWrap.toggle(this.kind === "knowledge" || this.kind === "moc");
      taskWrap.toggle(this.kind === "knowledge" || this.kind === "meeting");
      name.required = this.kind !== "inbox";
      name.placeholder = {
        knowledge: "主题·子题，例如 PCIe·LTSSM",
        inbox: "可空，留空用时间戳",
        meeting: "会议主题，例如 AVB 周会",
        moc: "主题，自动加前缀 MOC·",
      }[this.kind];
      hint.setText({
        knowledge: "套「知识笔记」模板，按目录自动补 topic 标签。",
        inbox: "放进 00_Inbox，之后再整理归类。",
        meeting: "放进 " + MEETING_DIR + "，文件名自动加日期；Action Items 写成 - [ ] … #task，会出现在关联任务的工作台待办里。",
        moc: "套 MOC 模板，适合同一主题攒到 5 篇以后建。",
      }[this.kind]);
    };
    sync();

    form.addEventListener("submit", event => {
      event.preventDefault();
      submit.disabled = true;
      plugin.createNote({
        kind: this.kind,
        name: name.value.trim(),
        folder: folder.value.trim().replace(/^\/+|\/+$/g, ""),
        task: (this.kind === "knowledge" || this.kind === "meeting") && task.value ? plugin.task(task.value) : null,
        body: options.body,
      })
        .then(async file => { this.close(); if (options.after) await options.after(file); })
        .catch(error => new Notice(error.message))
        .finally(() => { submit.disabled = false; });
    });
    window.setTimeout(() => name.focus(), 0);
  }
}

// 选一篇已有笔记（链接到任务）
class NotePickModal extends FuzzySuggestModal {
  constructor(plugin, exclude, onPick) {
    super(plugin.app);
    this.plugin = plugin;
    this.exclude = exclude;
    this.onPick = onPick;
    this.setPlaceholder("搜索要关联到本任务的笔记…");
  }

  getItems() {
    return this.plugin.linkableFiles().filter(f => !this.exclude(f.path));
  }

  getItemText(file) {
    return file.basename + "　" + (file.parent?.path === "/" ? "" : file.parent?.path || "");
  }

  onChooseItem(file) {
    this.plugin.run(() => this.onPick(file));
  }
}

class ConfirmModal extends Modal {
  constructor(app, text, confirm, resolve) {
    super(app);
    this.text = text;
    this.confirm = confirm;
    this.resolve = resolve;
    this.answer = false;
  }

  onOpen() {
    this.modalEl.addClass("wj-modal");
    this.contentEl.createEl("p", { text: this.text });
    const actions = this.contentEl.createDiv({ cls: "wj-form-actions" });
    actions.createEl("button", { text: "取消" }).addEventListener("click", () => this.close());
    const ok = actions.createEl("button", { text: this.confirm, cls: "mod-cta" });
    ok.addEventListener("click", () => { this.answer = true; this.close(); });
    window.setTimeout(() => ok.focus(), 0);
  }

  onClose() {
    this.contentEl.empty();
    this.resolve(this.answer);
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
    this.data = (await this.loadData()) || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, this.data.settings);
    this.addSettingTab(new WorkJournalSettings(this));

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

    this.moving = new Set();
    this.moveWarned = new Set();
    this.registerEvent(this.app.metadataCache.on("changed", file => {
      // 要补 end 时先别挪：等补完 end 再触发一次 changed，那时再挪，避免写文件和移动同时进行
      if (!this.syncTaskEnd(file)) this.run(() => this.placeFile(file));
      this.refresh();
    }));
    this.registerEvent(this.app.vault.on("create", () => this.refresh()));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      this.renameActivity(oldPath, file.path);
      if (file instanceof TFolder) this.run(() => this.renameTaskFolders(oldPath, file.path));
      this.refresh();
    }));
    this.registerEvent(this.app.vault.on("delete", () => this.refresh()));

    // 外部链接（JIRA / Gerrit / GitLab / GitHub）显示成短标签
    this.registerMarkdownPostProcessor(el => this.shortenLinks(el));

    // 随手记一行转成笔记：Daily 里右键
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
      const jot = this.jotAt(editor, info?.file);
      if (!jot) return;
      menu.addItem(item => item.setTitle("随手记转笔记…").setIcon("file-plus-2").onClick(() => this.convertJot(jot)));
    }));

    this.patchLinkOpening();

    // 启动时把放错目录的任务 / 经验总结归位；索引还没建完的等首次 resolved 再补一遍
    this.registerEvent(this.app.metadataCache.on("resolved", () => {
      if (this.placedAfterIndex) return;
      this.placedAfterIndex = true;
      this.run(() => this.placeAll());
    }));
    this.app.workspace.onLayoutReady(() => {
      this.run(() => this.daily(today()));
      this.run(() => this.placeAll());
      this.refresh();
      this.checkReminder();
      this.registerInterval(window.setInterval(() => this.checkReminder(), 60 * 1000));
    });

    this.addRibbonIcon("pencil-line", "记一条工作", () => new EntryModal(this, this.activeTask()).open());

    this.command("quick-entry", "记一条工作", () => new EntryModal(this, this.activeTask()).open());
    this.command("new-task", "新建任务", () => new TaskModal(this).open());
    this.command("new-note", "新建笔记…", () => new NewNoteModal(this, "knowledge").open());
    for (const [kind, label] of NOTE_KINDS) {
      this.command("new-note-" + kind, "新建" + (/^[A-Za-z]/.test(label) ? " " : "") + label, () => new NewNoteModal(this, kind).open());
    }
    this.addCommand({
      id: "jot-to-note",
      name: "随手记转笔记（当前行）",
      editorCheckCallback: (checking, editor, info) => {
        const jot = this.jotAt(editor, info?.file);
        if (checking) return !!jot;
        if (jot) this.convertJot(jot);
      },
    });
    this.command("open-today", "打开今日日志", async () => this.open(await this.daily(today())));
    this.command("open-overview", "打开任务总览", async () => this.open(await this.overview()));
    this.command("open-dashboard", "打开 Dashboard", async () => {
      const file = this.app.vault.getAbstractFileByPath(DASHBOARD);
      if (file instanceof TFile) await this.open(file);
    });
    for (const period of PERIODS) {
      this.command("report-" + period, "打开本期" + LABELS[period], () => this.report(period));
      this.command("report-previous-" + period, "打开" + PREVIOUS_LABELS[period], () => this.previousReport(period));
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

  async saveSettings() {
    this.data.settings = this.settings;
    await this.saveData(this.data);
    this.refresh();
  }

  confirm(text, label = "确定") {
    return new Promise(resolve => new ConfirmModal(this.app, text, label, resolve).open());
  }

  // ------------------------------------------------------------ 单击链接：已打开就切换，否则新标签页

  findLeaf(path) {
    let found = null;
    this.app.workspace.iterateRootLeaves(leaf => {
      if (!found && leaf.getViewState()?.state?.file === path) found = leaf;
    });
    return found;
  }

  reuseEmpty() {
    return this.app.workspace.getMostRecentLeaf?.()?.view?.getViewType?.() === "empty";
  }

  patchLinkOpening() {
    const plugin = this;
    const workspace = this.app.workspace;
    const original = workspace.openLinkText;
    const patched = function (linktext, sourcePath, newLeaf, openViewState) {
      try {
        if (!newLeaf && plugin.settings.openInNewTab && typeof linktext === "string") {
          const path = getLinkpath(linktext);
          const dest = path ? plugin.app.metadataCache.getFirstLinkpathDest(path, sourcePath || "") : null;
          // 页内跳转（#标题、链接到自己）保持原样
          if (path && !(dest && dest.path === sourcePath)) {
            const leaf = dest && plugin.findLeaf(dest.path);
            if (leaf) {
              workspace.setActiveLeaf(leaf, { focus: true });
              if (linktext.includes("#")) return original.call(this, linktext, sourcePath, false, openViewState);
              return Promise.resolve();
            }
            if (!plugin.reuseEmpty()) newLeaf = "tab";
          }
        }
      } catch (error) {
        console.error("Work Journal link open", error);
      }
      return original.call(this, linktext, sourcePath, newLeaf, openViewState);
    };
    workspace.openLinkText = patched;
    this.register(() => { if (workspace.openLinkText === patched) workspace.openLinkText = original; });
  }

  // ------------------------------------------------------------ 漏记提醒

  async missingToday() {
    const key = today();
    const hit = new Set((await this.entries(key, key)).map(row => row.taskPath));
    return this.tasks().filter(t => t.status === "进行中" && !hit.has(t.path));
  }

  async checkReminder() {
    if (!this.settings.remind) return;
    const now = new Date();
    const key = dateKey(now);
    if (!reminderDue(now, this.settings.remindAt)) return;
    if (this.app.loadLocalStorage("work-journal-reminded") === key) return;
    this.app.saveLocalStorage("work-journal-reminded", key);
    this.refresh();
    const missing = await this.missingToday();
    if (!missing.length) return;
    // 整条通知可点：点任意位置打开「记一条」（Obsidian 点通知本身会关闭它）
    const fragment = createFragment(f => {
      f.createDiv({ text: "今天还没记：" + missing.map(t => t.name).join("、") });
      f.createDiv({ cls: "wj-notice-hint", text: "点这里现在记 →" });
    });
    const notice = new Notice(fragment, 60 * 1000);
    const el = notice.noticeEl || notice.messageEl;
    el?.addClass?.("wj-notice-click");
    el?.addEventListener?.("click", () => new EntryModal(this, missing[0].path).open());
  }

  // ------------------------------------------------------------ 看板拖动改状态后补 end

  syncTaskEnd(file) {
    if (!(file instanceof TFile) || !file.path.startsWith(TASK_DIR + "/")) return false;
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm || fm.type !== "task" || fm.status !== "已完成" || fm.end) return false;
    this.run(async () => {
      await this.app.fileManager.processFrontMatter(file, f => { if (!f.end) f.end = today(); });
      // 看板拖到「已完成」不经过弹窗：提示补一句完成总结，点通知直接写
      if (taskSummary(await this.app.vault.cachedRead(file))) return;
      const fragment = createFragment(f => {
        f.createDiv({ text: "「" + file.basename + "」已完成 🎉" });
        f.createDiv({ cls: "wj-notice-hint", text: "点这里写一两句完成总结 →" });
      });
      const notice = new Notice(fragment, 30 * 1000);
      const el = notice.noticeEl || notice.messageEl;
      el?.addClass?.("wj-notice-click");
      el?.addEventListener?.("click", () => {
        const task = this.tasks().find(t => t.file === file);
        if (task) this.run(() => this.finishTask(task, true));
      });
    });
    return true;
  }

  // ------------------------------------------------------------ 外部链接短标签

  shortenLinks(el) {
    for (const a of el.querySelectorAll("a.external-link")) {
      const href = a.getAttribute("href");
      const text = a.textContent.trim();
      if (!href || (text !== href && text !== safeDecode(href))) continue;
      const short = shortLinkLabel(href);
      if (!short) {
        if (text.length > 40 && el.closest?.(".wj")) { a.setText(shortPath(text)); a.setAttr("title", href); }
        continue;
      }
      a.setText(short.label);
      a.addClass("wj-ref", "wj-ref-" + short.kind);
      a.setAttr("title", href);
    }
  }

  // ------------------------------------------------------------ 随手记转笔记

  jotAt(editor, file) {
    if (!(file instanceof TFile) || !file.path.startsWith(DAILY + "/")) return null;
    const line = editor.getCursor().line;
    const raw = editor.getLine(line);
    if (!/^\s*(?:[-*+]|\d+[.)])\s+\S/.test(raw) || /｜(进展|成果|阻塞|下一步)｜/.test(raw)) return null;
    const text = jotText(raw);
    if (!text || /^!?\[\[[^\]]+\]\]$/.test(text)) return null;
    return { file, line, raw, text };
  }

  convertJot(jot) {
    new NewNoteModal(this, "inbox", {
      title: "随手记转笔记",
      name: noteNameFromText(jot.text),
      body: jot.text,
      after: async note => {
        const link = this.app.fileManager.generateMarkdownLink(note, jot.file.path);
        let changed = false;
        await this.app.vault.process(jot.file, content => {
          const newline = content.includes("\r\n") ? "\r\n" : "\n";
          const lines = content.split(/\r?\n/);
          if (lines[jot.line] !== jot.raw) return content;
          lines[jot.line] = /^\s*/.exec(jot.raw)[0] + "- " + link;
          changed = true;
          return lines.join(newline);
        });
        if (!changed) new Notice("笔记已建好，但 Daily 那一行刚被改过，没有替换成链接");
      },
    }).open();
  }

  // ------------------------------------------------------------ 笔记

  linkableFiles() {
    return this.app.vault.getMarkdownFiles().filter(f => !/^(90_System\/Templates|99_Archive)\//.test(f.path));
  }

  recentNotes(limit) {
    const keep = path => {
      if (path === DASHBOARD || path === OVERVIEW || path.startsWith(DAILY + "/") || path.startsWith("90_System/Templates/")) return false;
      return this.app.vault.getAbstractFileByPath(path) instanceof TFile;
    };
    return recentFromActivity([this.activity, this.otherActivity], limit, keep);
  }

  defaultFolder(task) {
    const folders = this.noteFolders();
    if (task?.folder && folders.includes(task.folder)) return task.folder;
    if (task?.project && folders.includes(WORK_DIR + "/" + task.project)) return WORK_DIR + "/" + task.project;
    const last = this.app.loadLocalStorage("work-journal-last-folder");
    if (last && folders.includes(last)) return last;
    const active = this.app.workspace.getActiveFile()?.parent?.path;
    if (active && folders.includes(active)) return active;
    return INBOX;
  }

  async addTaskLink(file, task) {
    const link = this.linkFor(task);
    await this.app.fileManager.processFrontMatter(file, fm => { fm.task = appendValue(fm.task, link); });
  }

  async createNote({ kind, name, folder, task, body }) {
    const now = new Date();
    const date = dateKey(now);
    if (kind === "inbox") { folder = INBOX; name = name || dateKey(now) + "-" + pad(now.getHours()) + pad(now.getMinutes()); }
    else if (kind === "meeting") { folder = MEETING_DIR; name = date + "·" + (name || "会议"); }
    else if (kind === "moc" && name && !/^MOC/i.test(name)) name = "MOC·" + name;
    if (invalidName(name)) throw new Error("名字不能为空，也不能包含 \\ / : * ? \" < > | # ^ [ ]");
    folder = folder || INBOX;
    if (folder.split("/").some(part => !part || part.startsWith(".") || part === "..")) throw new Error("目录无效：" + folder);
    const path = folder + "/" + name + ".md";
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error("同名笔记已存在：" + path);
    await this.folder(folder);

    const type = { knowledge: "knowledge", inbox: "inbox", meeting: "meeting", moc: "moc" }[kind];
    let file = null;
    if (kind === "meeting") {
      file = await this.app.vault.create(path, meetingContent({ date, title: name.slice(11), task: task ? this.linkFor(task) : "", project: task?.project }));
    } else {
      const templater = this.app.plugins?.plugins?.["templater-obsidian"]?.templater;
      const template = this.app.vault.getAbstractFileByPath(TEMPLATES[kind]);
      if (templater?.create_new_note_from_template && template instanceof TFile) {
        try {
          file = await templater.create_new_note_from_template(template, this.app.vault.getAbstractFileByPath(folder), name, false);
        } catch (error) {
          console.error("Templater 创建失败，改用内置模板", error);
        }
      }
      if (!(file instanceof TFile)) {
        const existing = this.app.vault.getAbstractFileByPath(path);
        const cursor = "<% tp.file.cursor() %>";
        const fallback = {
          knowledge: "---\ntype: knowledge\ncreated: " + date + "\ntags: []\n---\n> [!abstract] 要点\n> " + cursor + "\n",
          inbox: "---\ntype: inbox\ncreated: " + date + "\n---\n" + cursor + "\n",
          moc: "---\ntype: moc\ncreated: " + date + "\ntags: []\n---\n> [!abstract] 范围\n> " + cursor + "\n\n## 入口\n\n- \n",
        }[kind];
        file = existing instanceof TFile ? existing : await this.app.vault.create(path, fallback);
      }
    }
    await this.app.fileManager.processFrontMatter(file, fm => {
      fm.type = fm.type || type;
      fm.created = fm.created || date;
      if (task && kind !== "meeting") fm.task = appendValue(fm.task, this.linkFor(task));
    });
    let cursor = null;
    await this.app.vault.process(file, content => {
      const taken = takeCursorMarker(content);
      cursor = taken.cursor;
      return body ? taken.content.replace(/\n*$/, "\n") + "\n" + body + "\n" : taken.content;
    });
    if (kind === "knowledge" || kind === "moc") this.app.saveLocalStorage("work-journal-last-folder", folder);
    const leaf = await this.open(file);
    const editor = leaf?.view?.editor;
    if (editor) {
      if (cursor) editor.setCursor(cursor);
      editor.focus();
    }
    new Notice("已创建：" + path);
    return file;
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

  // 改名 / 移动后热力图、日历仍能对上同一篇笔记
  renameActivity(oldPath, newPath) {
    let changed = false;
    for (const map of [this.activity, this.otherActivity]) {
      for (const list of Object.values(map)) {
        const i = list.indexOf(oldPath);
        if (i < 0) continue;
        if (list.includes(newPath)) list.splice(i, 1);
        else list[i] = newPath;
        if (map === this.activity) changed = true;
      }
    }
    if (changed) this.flushActivity();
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

  // 打开笔记：设置开启时，已打开就切换过去，否则新标签页
  async open(file, newLeaf = false) {
    if (!newLeaf && this.settings.openInNewTab) {
      const existing = this.findLeaf(file.path);
      if (existing) {
        this.app.workspace.setActiveLeaf(existing, { focus: true });
        return existing;
      }
      if (!this.reuseEmpty()) newLeaf = "tab";
    }
    const leaf = this.app.workspace.getLeaf(newLeaf);
    await leaf.openFile(file);
    return leaf;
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
    const skip = /^(\.|assets|80_Periodic|90_System|99_Archive)|\/任务(\/|$)/;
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
          due: str(fm.due), end: str(fm.status) === "已完成" ? str(fm.end) : "",
          folder: str(fm.folder), // 任务资料子文件夹（可空），新建关联笔记默认放这里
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
      if (child instanceof TFolder && ![TASK_DIR, LESSONS_DIR, MEETING_DIR].includes(child.path)) set.add(child.name);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "zh-CN"));
  }

  activeTask() {
    const path = this.app.workspace.getActiveFile()?.path;
    return path && this.task(path) ? path : undefined;
  }

  // 任务子文件夹（或它的上级）被改名 / 移动后，同步任务的 folder 属性
  async renameTaskFolders(oldPath, newPath) {
    for (const t of this.tasks()) {
      if (t.folder !== oldPath && !t.folder.startsWith(oldPath + "/")) continue;
      await this.app.fileManager.processFrontMatter(t.file, fm => { fm.folder = newPath + t.folder.slice(oldPath.length); });
    }
  }

  // 项目对应的 10_Work/<项目>/ 目录；没有返回 null
  projectFolder(project) {
    const entry = project && this.app.vault.getAbstractFileByPath(WORK_DIR + "/" + project);
    return entry instanceof TFolder ? entry : null;
  }

  async createTask({ name, project, start, due, goal, makeFolder = false, subFolder = "" }) {
    if (invalidName(name)) throw new Error("任务名不能为空，也不能包含 \\ / : * ? \" < > | # ^ [ ]");
    if (!dayFrom(start)) throw new Error("请填写开始日期");
    if (due && !dayFrom(due)) throw new Error("截止日期无效");
    const folder = TASK_DIR + "/进行中";
    const path = folder + "/" + name + ".md";
    if (this.app.vault.getAbstractFileByPath(path) || this.tasks().some(t => t.name === name)) throw new Error("同名任务已存在：" + name);
    const projectDir = WORK_DIR + "/" + project;
    if (makeFolder && project && !this.projectFolder(project)) {
      if (invalidName(project) || project.startsWith(".")) throw new Error("项目名要当文件夹名，不能包含 \\ / : * ? \" < > | # ^ [ ]");
      if ([TASK_DIR, LESSONS_DIR, MEETING_DIR].includes(projectDir)) throw new Error("「" + project + "」是系统文件夹，换个项目名");
      // Windows 下文件夹名不分大小写：已有 Taishan 时不能再建 taishan
      const work = this.app.vault.getAbstractFileByPath(WORK_DIR);
      const clash = work instanceof TFolder && work.children.find(c => c.name.toLowerCase() === project.toLowerCase());
      if (clash) throw new Error(WORK_DIR + "/ 下已有「" + clash.name + "」，只是大小写不同；请直接用「" + clash.name + "」");
    } else makeFolder = false;
    // 任务子文件夹：10_Work/<项目>/<子文件夹>，需要项目文件夹已有或这次一起建
    let taskDir = "";
    if (subFolder && project) {
      if (invalidName(subFolder) || subFolder.startsWith(".")) throw new Error("子文件夹名不能为空，也不能包含 \\ / : * ? \" < > | # ^ [ ]");
      if (!makeFolder && !this.projectFolder(project)) throw new Error("要建任务子文件夹，请同时勾选新建项目文件夹");
      taskDir = projectDir + "/" + subFolder;
      const parent = this.projectFolder(project);
      const clash = parent?.children.find(c => c.name.toLowerCase() === subFolder.toLowerCase() && c.name !== subFolder);
      if (clash) throw new Error(projectDir + "/ 下已有「" + clash.name + "」，只是大小写不同；请直接用「" + clash.name + "」");
      const existing = this.app.vault.getAbstractFileByPath(taskDir);
      if (existing && !(existing instanceof TFolder)) throw new Error("已有同名文件：" + taskDir);
    }
    await this.folder(folder);
    if (makeFolder) {
      await this.folder(projectDir);
      if (!taskDir) new Notice("已建立项目文件夹：" + projectDir);
    }
    if (taskDir) {
      const existed = this.app.vault.getAbstractFileByPath(taskDir) instanceof TFolder;
      await this.folder(taskDir);
      new Notice((existed ? "沿用已有文件夹：" : "已建立文件夹：") + taskDir);
    }
    const file = await this.app.vault.create(path, taskContent({ name, project, start, due, goal, folder: taskDir }));
    new Notice("已建立任务：" + name);
    return file;
  }

  // 改状态只改 frontmatter；挪到对应状态目录由 metadataCache 的 changed 事件统一处理（看板拖动也走这条路）
  async setStatus(task, status, end = "") {
    await this.app.fileManager.processFrontMatter(task.file, fm => {
      fm.status = status;
      if (status === "已完成") fm.end = end || fm.end || today();
      else fm.end = null;
    });
  }

  async summaryOf(task) {
    return taskSummary(await this.app.vault.cachedRead(task.file));
  }

  // 「标记完成」/ 补写完成总结：弹窗写一两句完成总结，可顺带开一篇经验总结。取消返回 false。
  async finishTask(task, done = task.status === "已完成") {
    const old = await this.summaryOf(task);
    const results = (await this.entries()).filter(r => r.taskPath === task.path && r.kind === "成果").slice(0, 8);
    const answer = await new Promise(resolve => new FinishModal(this, task, { done, summary: old, results, resolve }).open());
    if (!answer) return false;
    // 先写总结再改状态：改状态会触发移动目录
    if (answer.summary !== old) await this.app.vault.process(task.file, content => setTaskSummary(content, answer.summary));
    if (!done) {
      await this.setStatus(task, "已完成", answer.end);
      new Notice("「" + task.name + "」已完成 🎉");
    } else if (answer.summary !== old) new Notice("已保存完成总结");
    if (answer.lessons) await this.writeLessons(task);
    return true;
  }

  // 经验总结统一放 10_Work/任务完成总结/，关联到任务
  async writeLessons(task) {
    let name = task.name + " 经验总结";
    for (let i = 2; this.app.vault.getAbstractFileByPath(LESSONS_DIR + "/" + name + ".md"); i++) name = task.name + " 经验总结 " + i;
    await this.folder(LESSONS_DIR);
    const file = await this.createNote({ kind: "knowledge", name, folder: LESSONS_DIR, task, body: LESSONS_BODY });
    if (task.project) await this.app.fileManager.processFrontMatter(file, fm => { fm.project = fm.project || task.project; });
  }

  // ------------------------------------------------------------ 自动归位：任务按状态分目录、经验总结集中放

  // 文件应该在的目录；不需要动返回 null
  homeOf(file) {
    if (!(file instanceof TFile) || file.extension !== "md") return null;
    if (file.path.startsWith(TASK_DIR + "/")) {
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!fm || (fm.type && fm.type !== "task")) return null;
      const status = fm.status == null ? "" : String(fm.status).trim();
      return STATUSES.includes(status) ? TASK_DIR + "/" + status : null;
    }
    if (file.path.startsWith(WORK_DIR + "/") && !file.path.startsWith(LESSONS_DIR + "/") && file.basename.includes("经验总结")) return LESSONS_DIR;
    return null;
  }

  async placeFile(file) {
    const folder = this.homeOf(file);
    if (!folder || file.parent?.path === folder) return;
    const from = file.path;
    const target = folder + "/" + file.name;
    if (this.moving.has(from)) return;
    if (this.app.vault.getAbstractFileByPath(target)) {
      if (!this.moveWarned.has(from)) new Notice("没能把「" + file.basename + "」移到 " + folder + "：那里已有同名笔记");
      this.moveWarned.add(from);
      return;
    }
    this.moving.add(from);
    try {
      await this.folder(folder);
      await this.app.fileManager.renameFile(file, target);
    } finally {
      this.moving.delete(from);
    }
  }

  async placeAll() {
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (file.path.startsWith(WORK_DIR + "/")) await this.placeFile(file);
    }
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
      const heading = file.path.startsWith(TASK_DIR + "/") ? "待办" : null;
      for (const todo of taskTodoRows(lines, items, heading)) out.push({ ...todo, file });
    }
    return out;
  }

  // 「待办」里的真实里程碑（含已完成）；统计达成日期时还要检查是否已勾选。
  async milestones(task) {
    const items = this.app.metadataCache.getFileCache(task.file)?.listItems;
    if (!items?.length) return [];
    const lines = (await this.app.vault.cachedRead(task.file)).split(/\r?\n/);
    return taskTodoRows(lines, items, "待办").filter(todo => todo.isMilestone);
  }

  async resolveBlocker(row) {
    let changed = false;
    await this.app.vault.process(row.file, content => {
      const newline = content.includes("\r\n") ? "\r\n" : "\n";
      const lines = content.split(/\r?\n/);
      if (lines[row.line] !== row.raw) return content;
      lines[row.line] = resolveEntryLine(row.raw, today());
      changed = true;
      return lines.join(newline);
    });
    if (!changed) new Notice("这条记录刚被修改过，请刷新后再试");
    else new Notice("已标记为解决");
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
    const content = "---\ntype: report\nperiod: " + period + "\nstart: " + start + "\nend: " + end + "\ncssclasses:\n  - wj-wide\n---\n" +
      "> [!note] 覆盖 " + start + " ~ " + end + "。下方「自动汇总」随日志实时更新；点「生成草稿」把汇总压缩进「汇报稿」，再按需删改。\n\n" +
      "## 汇报稿\n\n- \n\n" +
      (period === "week" ? "" : "## 复盘\n\n- 做得好的：\n- 问题与教训：\n- 下期重点：\n\n") +
      "## 自动汇总\n\n```work-journal\n" +
      JSON.stringify({ view: "report", start, end, title: name }) + "\n```\n";
    await this.open(await this.ensure(REPORTS + "/" + name + ".md", content));
  }

  previousReport(period, date = new Date()) {
    return this.report(period, previousPeriodDate(date, period));
  }

  async copyDraft(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error("找不到报告笔记：" + path);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const live = view?.file?.path === path && view.getMode() === "source" ? view.editor?.getValue() : null;
    const draft = savedReportDraft(live ?? await this.app.vault.read(file));
    if (!draft) { new Notice("汇报稿为空，请先生成或填写"); return; }
    await navigator.clipboard.writeText(draft);
    new Notice("已复制汇报稿");
  }

  // 「生成草稿」：按任务压缩写进「## 汇报稿」，已有内容先确认
  async fillDraft(path, groups, summary = null) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error("找不到报告笔记：" + path);
    const body = reportDraft(groups);
    const draft = summary && (body || summary.finished.length || summary.milestones.length || summary.blockersResolved || summary.blockersOpen)
      ? "**概览**\n\n" + reviewDraft(summary) + (body ? "\n\n**分任务**\n\n" + body : "")
      : body;
    if (!draft) { new Notice("这个周期还没有可汇总的记录"); return; }
    const current = savedReportDraft(await this.app.vault.read(file));
    if (current && !(await this.confirm("「汇报稿」里已经有内容，用新草稿覆盖吗？", "覆盖"))) return;
    await this.app.vault.process(file, content => replaceSection(content, "汇报稿", draft));
    new Notice("草稿已写入「汇报稿」");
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
    // 任务改状态会被挪目录：跟着改名更新来源路径，工作台才不会失效
    let from = ctx.sourcePath;
    component.registerEvent(this.app.vault.on("rename", (file, oldPath) => { if (oldPath === from) from = file.path; }));
    const render = async () => {
      const current = ++revision;
      try {
        const holder = createDiv({ cls: "wj wj-view-" + settings.view });
        const next = new MarkdownRenderChild(holder);
        await this.draw(holder, settings, from, next, state, render);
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
    if (settings.view === "dashboard") return this.drawDashboard(root, from, component, state);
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
    await MarkdownRenderer.render(this.app, shortenPathsMarkdown(text), span, sourcePath, component);
    this.shortenLinks(span);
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
    const label = body.createSpan({ cls: "wj-todo-text" });
    for (const part of splitLongPaths(todo.text || "（空待办）")) {
      if (part.full) label.createSpan({ text: part.text, cls: "wj-path", attr: { title: part.full } });
      else label.appendText(part.text);
    }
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

  async drawDashboard(root, from, component, state = {}) {
    const now = new Date();
    const todayKey = dateKey(now);
    const tasks = this.tasks();
    const [weekStart, weekEnd] = periodRange(now, "week");
    const allEntries = await this.entries();
    const lastByTask = new Map();
    for (const row of allEntries) if (!lastByTask.has(row.taskPath) || lastByTask.get(row.taskPath) < row.day) lastByTask.set(row.taskPath, row.day);
    const todos = await this.todos();
    const blockers = allEntries.filter(row => row.kind === "阻塞" && !row.resolved);
    const weekRows = allEntries.filter(r => r.day >= weekStart && r.day <= weekEnd);

    // 1. 顶部：日期 + 本周统计 + 按钮
    const head = root.createDiv({ cls: "wj-hero" });
    const title = head.createDiv({ cls: "wj-hero-title" });
    title.createDiv({ cls: "wj-hero-date", text: chineseDate(now) });
    const [, week] = isoWeek(now);
    const todayRows = allEntries.filter(r => r.day === todayKey).length;
    const stats = title.createDiv({ cls: "wj-weekstats" });
    stats.createSpan({ text: "第 " + week + " 周 · 本周" });
    const stat = (value, label) => {
      const s = stats.createSpan({ cls: "wj-weekstat" });
      s.createSpan({ cls: "wj-weekstat-value", text: String(value) });
      s.createSpan({ text: label });
    };
    stat(new Set(weekRows.map(r => r.day)).size, "天有记录");
    stat(weekRows.length, "条记录");
    stat(new Set(weekRows.filter(r => r.taskPath !== MISC).map(r => r.taskPath)).size, "个任务");
    stats.createSpan({ cls: "wj-weekstat-today", text: "今天已记 " + todayRows + " 条" });
    const actions = head.createDiv({ cls: "wj-hero-actions" });
    this.button(actions, "记一条", () => new EntryModal(this).open(), "mod-cta");
    this.button(actions, "新建任务", () => new TaskModal(this).open());
    this.button(actions, "新建笔记", () => new NewNoteModal(this, "knowledge").open());
    this.button(actions, "今日日志", async () => this.open(await this.daily(todayKey)));

    // 2. 漏记提醒（工作日到点后才出现）
    if (this.settings.remind && reminderDue(now, this.settings.remindAt)) {
      const recorded = new Set(allEntries.filter(r => r.day === todayKey).map(r => r.taskPath));
      const missing = tasks.filter(t => t.status === "进行中" && !recorded.has(t.path));
      if (missing.length) {
        const bar = root.createDiv({ cls: "wj-remind" });
        const text = bar.createDiv({ cls: "wj-remind-text" });
        text.createSpan({ text: "今天还没记：" });
        missing.forEach((t, i) => {
          if (i) text.createSpan({ text: "、" });
          this.link(text, t.path, t.name, from);
        });
        this.button(bar, "现在记", () => new EntryModal(this, missing[0].path).open(), "mod-cta");
      }
    }

    // 3. 进行中的任务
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
      for (const task of active.slice(0, 8)) {
        const related = new Set(this.relatedNotes(task));
        const openTodos = todos.filter(t => t.file.path === task.path || related.has(t.file.path)).length;
        const blocked = blockers.filter(b => b.taskPath === task.path).length;
        const card = this.card(grid, null, "wj-task-card" + (blocked ? " wj-task-blocked" : ""));
        card.addEventListener("click", event => this.run(() => this.openPath(task.path, from, event)));
        const top = card.createDiv({ cls: "wj-task-card-top" });
        top.createDiv({ cls: "wj-task-name", text: task.name });
        if (task.project) this.chip(top, task.project, "wj-chip-project");
        const statsRow = card.createDiv({ cls: "wj-task-stats" });
        const days = diffDays(task.start, todayKey);
        const item = (label, value, cls = "") => {
          const s = statsRow.createDiv({ cls: "wj-stat " + cls });
          s.createDiv({ cls: "wj-stat-value", text: value });
          s.createDiv({ cls: "wj-stat-label", text: label });
        };
        item("已进行", days === null ? "—" : Math.max(days, 0) + 1 + " 天");
        const last = lastByTask.get(task.path);
        const stale = last ? diffDays(last, todayKey) >= 3 : true;
        item("最后更新", last ? relativeDay(last, todayKey) : "暂无", stale ? "wj-stale" : "");
        item("待办", String(openTodos));
        const foot = card.createDiv({ cls: "wj-task-foot" });
        if (blocked) this.chip(foot, "阻塞 " + blocked, "wj-chip-danger");
        if (task.due) {
          const left = diffDays(todayKey, task.due);
          foot.createSpan({ cls: "wj-task-due " + (left < 0 ? "wj-danger" : left <= 3 ? "wj-warn" : ""), text: left < 0 ? "已逾期 " + -left + " 天" : left === 0 ? "今天截止" : "距截止 " + left + " 天" });
        }
      }
      if (active.length > 8) this.link(section, OVERVIEW, "还有 " + (active.length - 8) + " 个任务 →", from, "wj-muted-link");
    }

    // 4. 三栏：本周记录 / 待办 / 阻塞 + 最近编辑
    const cols = root.createDiv({ cls: "wj-cols3" });
    const weekCard = this.card(cols, "本周记录", "wj-area-week");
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

    const todoCard = this.card(cols, "待办", "wj-area-todo");
    const picked = todos
      .filter(t => !t.rescheduled && ((t.due && t.due <= todayKey) || t.priority >= 4))
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || b.priority - a.priority);
    if (!picked.length) todoCard.createDiv({ cls: "wj-muted", text: "没有逾期、今天到期或高优先级的待办 🎉" });
    for (const todo of picked.slice(0, 8)) this.todoRow(todoCard, todo, from);
    if (picked.length > 8) todoCard.createDiv({ cls: "wj-muted", text: "还有 " + (picked.length - 8) + " 条，见任务清单" });
    const todoFoot = todoCard.createDiv({ cls: "wj-card-foot" });
    const parked = todos.filter(t => t.rescheduled).length;
    if (parked) {
      const a = todoFoot.createEl("a", { text: "待重新安排 " + parked + " 条 →", cls: "wj-muted-link", attr: { title: "带 #待重新安排 标签的待办：去掉标签、补上新日期后会回到这里" } });
      a.addEventListener("click", event => {
        event.preventDefault();
        const search = this.app.internalPlugins?.getPluginById?.("global-search")?.instance;
        if (search?.openGlobalSearch) search.openGlobalSearch("tag:#待重新安排");
        else new Notice("在搜索里输入 tag:#待重新安排");
      });
    }
    this.link(todoFoot, TODO_LIST, "任务清单 →", from, "wj-muted-link");

    const calCard = this.card(cols, null, "wj-cal-card wj-area-cal");
    const side = cols.createDiv({ cls: "wj-side wj-area-side" });
    const blockCard = this.card(side, "未解决阻塞", blockers.length ? "wj-block-card" : "");
    if (!blockers.length) blockCard.createDiv({ cls: "wj-muted", text: "没有未解决的阻塞 ✓" });
    for (const row of [...blockers].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 6)) await this.blockerRow(blockCard, row, from, component, todayKey);
    if (blockers.length > 6) blockCard.createDiv({ cls: "wj-muted", text: "还有 " + (blockers.length - 6) + " 条，见各任务工作台" });

    await this.drawCalendar(calCard, from, state);
    const recentCard = this.card(side, "最近编辑", "wj-recent-card");
    const recent = this.recentNotes(5);
    if (!recent.length) recentCard.createDiv({ cls: "wj-muted", text: "在编辑器里改过的笔记会出现在这里。" });
    const list = recentCard.createDiv({ cls: "wj-note-list" });
    for (const r of recent) {
      const row = list.createDiv({ cls: "wj-note" });
      this.link(row, r.path, noteTitle(r.path), from);
      row.createSpan({ cls: "wj-muted", text: relativeDay(r.day, todayKey) });
    }

    // 5. 底部小链接 + 热力图
    const foot = root.createDiv({ cls: "wj-footlinks" });
    this.link(foot, OVERVIEW, "任务总览", from);
    const weekly = foot.createEl("a", { text: "本周周报", cls: "internal-link" });
    weekly.addEventListener("click", event => { event.preventDefault(); this.run(() => this.report("week")); });
    const monthly = foot.createEl("a", { text: "本月复盘", cls: "internal-link" });
    monthly.addEventListener("click", event => { event.preventDefault(); this.run(() => this.report("month")); });
    const select = foot.createEl("select", { cls: "dropdown wj-report-select", attr: { "aria-label": "打开报告" } });
    select.createEl("option", { text: "报告…", value: "" });
    const current = select.createEl("optgroup", { attr: { label: "本期" } });
    const previous = select.createEl("optgroup", { attr: { label: "上期" } });
    for (const p of PERIODS) {
      current.createEl("option", { text: "本期" + LABELS[p], value: "current:" + p });
      previous.createEl("option", { text: PREVIOUS_LABELS[p], value: "previous:" + p });
    }
    select.addEventListener("change", () => {
      const [which, period] = select.value.split(":");
      select.value = "";
      if (period) this.run(() => which === "previous" ? this.previousReport(period) : this.report(period));
    });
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

  // ------------------------------------------------------------ 日历：每天编辑 / 新增了哪些笔记

  createdIndex() {
    const index = new Map();
    const of = new Map();
    index.of = of;
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (this.calendarSkip(file.path)) continue;
      const value = this.app.metadataCache.getFileCache(file)?.frontmatter?.created;
      const day = value ? String(value).slice(0, 10) : "";
      if (!dayFrom(day)) continue;
      of.set(file.path, day);
      if (!index.has(day)) index.set(day, []);
      index.get(day).push(file.path);
    }
    return index;
  }

  calendarSkip(path) {
    return path.startsWith(DAILY + "/") || path.startsWith("90_System/Templates/") || path === DASHBOARD || path === OVERVIEW;
  }

  async drawCalendar(card, from, state) {
    const todayKey = today();
    state.calMonth ??= todayKey.slice(0, 7);
    state.calDay ??= todayKey;
    const redraw = () => this.drawCalendar(card, from, state);
    const [y, m] = state.calMonth.split("-").map(Number);
    const weeks = monthGrid(y, m - 1);
    const monthDays = weeks.flat().filter(Boolean);

    const { byDay, firstSeen } = mergeActivity([this.activity, this.otherActivity]);
    const created = this.createdIndex();
    const exists = path => this.app.vault.getAbstractFileByPath(path) instanceof TFile;
    const notesFor = day => dayNotes(
      day,
      [...(byDay.get(day) || [])].filter(p => !this.calendarSkip(p) && exists(p)),
      created.get(day) || [],
      firstSeen,
      created.of,
    );
    const rangeStart = [monthDays[0], state.calDay].sort()[0];
    const rangeEnd = [monthDays.at(-1), state.calDay].sort()[1];
    const logCount = new Map();
    for (const row of await this.entries(rangeStart, rangeEnd)) logCount.set(row.day, (logCount.get(row.day) || 0) + 1);

    card.empty();
    const body = card.createDiv({ cls: "wj-cal-body" });
    const left = body.createDiv({ cls: "wj-cal-left" });
    const head = left.createDiv({ cls: "wj-card-title wj-cal-head" });
    head.createSpan({ cls: "wj-cal-title", text: y + " 年 " + m + " 月" });
    const nav = head.createDiv({ cls: "wj-cal-nav" });
    const shift = n => { state.calMonth = dateKey(new Date(y, m - 1 + n, 1, 12)).slice(0, 7); return redraw(); };
    this.button(nav, "‹", () => shift(-1), "wj-btn-small wj-cal-arrow").setAttr("aria-label", "上个月");
    this.button(nav, "今天", () => { state.calMonth = todayKey.slice(0, 7); state.calDay = todayKey; state.calPage = 0; return redraw(); }, "wj-btn-small");
    this.button(nav, "›", () => shift(1), "wj-btn-small wj-cal-arrow").setAttr("aria-label", "下个月");

    const grid = left.createDiv({ cls: "wj-cal-grid" });
    for (const w of ["一", "二", "三", "四", "五", "六", "日"]) grid.createDiv({ cls: "wj-cal-weekday", text: w });
    const level = n => (n === 0 ? 0 : n <= 1 ? 1 : n <= 3 ? 2 : n <= 6 ? 3 : 4);
    for (const day of weeks.flat()) {
      if (!day) { grid.createDiv({ cls: "wj-cal-cell is-empty" }); continue; }
      const count = notesFor(day).length;
      const logs = logCount.get(day) || 0;
      const classes = ["wj-cal-cell", "wj-cal-l" + level(count)];
      if (day === todayKey) classes.push("is-today");
      if (day === state.calDay) classes.push("is-selected");
      if (day > todayKey) classes.push("is-future");
      const cell = grid.createDiv({ cls: classes.join(" "), attr: { role: "button", tabindex: "0", title: day + "：" + count + " 篇笔记" + (logs ? "，" + logs + " 条工作记录" : "") } });
      cell.createSpan({ cls: "wj-cal-num", text: String(Number(day.slice(8))) });
      if (logs) cell.createSpan({ cls: "wj-cal-log" });
      const pick = () => { state.calDay = day; state.calPage = 0; this.run(redraw); };
      cell.addEventListener("click", pick);
      cell.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(); } });
    }
    const legend = left.createDiv({ cls: "wj-cal-legend" });
    legend.createSpan({ text: "底色越深编辑越多" });
    legend.createSpan({ cls: "wj-cal-log wj-cal-log-inline" });
    legend.createSpan({ text: "有工作记录" });

    // 选中那天的详情
    const day = state.calDay;
    const detail = body.createDiv({ cls: "wj-cal-detail" });
    const d = dayFrom(day);
    const top = detail.createDiv({ cls: "wj-cal-detail-head" });
    top.createSpan({ cls: "wj-cal-detail-date", text: (day === todayKey ? "今天 · " : "") + (d.getMonth() + 1) + "月" + d.getDate() + "日 周" + WEEKDAYS[d.getDay()] });
    const logs = logCount.get(day) || 0;
    const daily = this.app.vault.getAbstractFileByPath(DAILY + "/" + day + ".md");
    const meta = top.createSpan({ cls: "wj-muted" });
    meta.setText("工作记录 " + logs + " 条 ");
    if (daily instanceof TFile) this.link(meta, daily.path, "当天日志 →", from, "wj-muted-link");
    const notes = notesFor(day);
    if (!notes.length) detail.createDiv({ cls: "wj-muted", text: "这一天没有新增或编辑笔记。" });
    const list = detail.createDiv({ cls: "wj-note-list" });
    const PAGE = 8;
    const pages = Math.max(1, Math.ceil(notes.length / PAGE));
    state.calPage = Math.min(Math.max(state.calPage || 0, 0), pages - 1);
    for (const note of notes.slice(state.calPage * PAGE, state.calPage * PAGE + PAGE)) {
      const row = list.createDiv({ cls: "wj-note wj-cal-note" });
      this.chip(row, note.kind, note.kind === "新增" ? "wj-chip-ok" : "");
      this.link(row, note.path, noteTitle(note.path), from, "wj-cal-note-link");
      const folder = note.path.split("/").slice(0, -1).join("/");
      row.createSpan({ cls: "wj-muted", text: shortPath(folder), attr: folder.length > 40 ? { title: folder } : {} });
    }
    if (pages > 1) {
      const pager = detail.createDiv({ cls: "wj-cal-pager" });
      const prev = this.button(pager, "‹", () => { state.calPage--; return redraw(); }, "wj-btn-small");
      pager.createSpan({ cls: "wj-muted", text: (state.calPage + 1) + " / " + pages + "（共 " + notes.length + " 篇）" });
      const next = this.button(pager, "›", () => { state.calPage++; return redraw(); }, "wj-btn-small");
      prev.disabled = state.calPage === 0;
      next.disabled = state.calPage >= pages - 1;
    }
  }

  async blockerRow(parent, row, from, component, todayKey) {
    const line = parent.createDiv({ cls: "wj-blocker" });
    const body = line.createDiv({ cls: "wj-blocker-body" });
    await this.renderText(body, row.text, row.file.path, component);
    const meta = body.createDiv({ cls: "wj-todo-meta" });
    if (row.taskPath === MISC) this.chip(meta, MISC, "wj-chip-misc");
    else this.link(meta, row.taskPath, noteTitle(row.taskPath), from, "wj-muted-link");
    const age = diffDays(row.day, todayKey);
    this.chip(meta, age ? "已卡 " + age + " 天" : "今天", age >= 3 ? "wj-chip-danger" : "");
    this.button(line, "已解决", () => this.resolveBlocker(row), "wj-btn-small");
    return line;
  }

  async entryLine(parent, row, from, component, showTask) {
    const line = parent.createDiv({ cls: "wj-entry" + (row.resolved ? " wj-entry-resolved" : "") });
    this.kindChip(line, row.kind);
    if (showTask) {
      if (row.taskPath === MISC) this.chip(line, MISC, "wj-chip-misc");
      else this.link(line, row.taskPath, noteTitle(row.taskPath), from, "wj-entry-task");
    }
    await this.renderText(line, row.text, row.file.path, component);
    if (row.kind === "阻塞") {
      if (row.resolved) this.chip(line, "已解决 " + row.resolved.slice(5), "wj-chip-ok");
      else this.button(line, "已解决", () => this.resolveBlocker(row), "wj-btn-small");
    }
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
    const milestones = await this.milestones(task);
    const blockers = rows.filter(r => r.kind === "阻塞" && !r.resolved);

    // 状态条
    const bar = root.createDiv({ cls: "wj-statusbar" });
    const status = bar.createEl("select", { cls: "dropdown wj-status wj-status-" + STATUSES.indexOf(task.status), attr: { "aria-label": "任务状态" } });
    for (const s of STATUSES) status.createEl("option", { text: s, value: s });
    status.value = task.status;
    status.addEventListener("change", () => this.run(async () => {
      // 改成「已完成」走完成弹窗（写完成总结）；取消就退回原状态
      if (status.value === "已完成") {
        if (!(await this.finishTask(task, false))) status.value = task.status;
      } else await this.setStatus(task, status.value);
    }));
    const meta = bar.createDiv({ cls: "wj-statusbar-meta" });
    const item = (label, value, cls = "") => {
      const s = meta.createDiv({ cls: "wj-meta " + cls });
      s.createSpan({ cls: "wj-meta-label", text: label });
      s.createSpan({ cls: "wj-meta-value", text: value });
    };
    if (task.project) item("项目", task.project);
    if (task.folder) item("资料", task.folder.split("/").pop());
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
    if (blockers.length) item("未解决阻塞", String(blockers.length), "wj-danger");
    const actions = bar.createDiv({ cls: "wj-statusbar-actions" });
    this.button(actions, "记一条进展", () => new EntryModal(this, task.path).open(), "mod-cta");
    this.button(actions, "会议纪要", () => new NewNoteModal(this, "meeting", { task }).open());
    if (task.status !== "已完成") this.button(actions, "标记完成", () => this.finishTask(task, false));
    else {
      const hasSummary = !!(await this.summaryOf(task));
      this.button(actions, hasSummary ? "改完成总结" : "写完成总结", () => this.finishTask(task, true), hasSummary ? "" : "wj-btn-nudge");
    }

    const cols = root.createDiv({ cls: "wj-cols wj-cols-task" });

    // 左栏：未解决阻塞 + 每日进展
    const main = cols.createDiv({ cls: "wj-side" });
    if (blockers.length) {
      const blockCard = this.card(main, "未解决阻塞", "wj-block-card");
      for (const row of [...blockers].reverse()) await this.blockerRow(blockCard, row, from, component, todayKey);
    }
    const progress = this.card(main, "每日进展");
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

    // 右栏：里程碑 + 待办 + 相关笔记
    const side = cols.createDiv({ cls: "wj-side" });
    if (milestones.length) {
      const msCard = this.card(side, "里程碑");
      for (const ms of [...milestones].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))) {
        const row = msCard.createDiv({ cls: "wj-milestone" + (ms.done ? " is-done" : "") });
        row.createSpan({ cls: "wj-diamond" + (ms.done ? " is-done" : "") });
        row.createSpan({ cls: "wj-milestone-text", text: ms.text || "（未命名）" });
        const late = !ms.done && ms.due && ms.due < todayKey;
        row.createSpan({ cls: "wj-muted" + (late ? " wj-danger" : ""), text: ms.done ? "完成 " + (ms.doneOn || "").slice(5) : ms.due ? (late ? "逾期 " : "") + ms.due.slice(5) : "日期待定" });
      }
    }

    const todoCard = this.card(side, "待办");
    const ownCount = ownTodos.length;
    todoCard.createDiv({ cls: "wj-muted", text: ownCount ? "本页「待办」小节还有 " + ownCount + " 条未完成。" : "本页「待办」小节已清空。" });
    if (relatedTodos.length) {
      todoCard.createDiv({ cls: "wj-subtitle", text: "会议纪要 / 关联笔记里的待办" });
      for (const todo of relatedTodos.slice(0, 12)) this.todoRow(todoCard, todo, from);
    }

    const notes = this.card(side, "相关笔记");
    if (!related.length) notes.createDiv({ cls: "wj-muted", text: "新建关联笔记、链接已有笔记，或在笔记里链接到本任务，就会出现在这里。" });
    const list = notes.createDiv({ cls: "wj-note-list" });
    for (const path of related) {
      const row = list.createDiv({ cls: "wj-note" });
      this.link(row, path, noteTitle(path), from);
      row.createSpan({ cls: "wj-muted", text: path.split("/").slice(0, -1).join("/") });
    }
    const noteActions = notes.createDiv({ cls: "wj-note-actions" });
    this.button(noteActions, "＋ 新建关联笔记", () => new NewNoteModal(this, "knowledge", { task }).open(), "wj-btn-ghost");
    this.button(noteActions, "🔗 链接已有笔记", () => {
      const skip = new Set(related);
      const exclude = path => skip.has(path) || path === task.path || path.startsWith(TASK_DIR + "/") || path.startsWith(DAILY + "/") ||
        path.startsWith(REPORTS + "/") || path === DASHBOARD || path === OVERVIEW;
      new NotePickModal(this, exclude, async file => {
        await this.addTaskLink(file, task);
        new Notice("已关联：" + file.basename);
      }).open();
    }, "wj-btn-ghost");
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
    // 截止日 + 里程碑（#milestone 📅）画成菱形
    const marks = new Map();
    for (const t of tasks) {
      const map = new Map();
      const add = (day, mark) => {
        if (!day || day < start || day > end) return;
        if (!map.has(day)) map.set(day, []);
        map.get(day).push(mark);
      };
      if (t.due) add(t.due, { type: "due", done: t.status === "已完成", text: "截止" });
      for (const ms of await this.milestones(t)) if (ms.due) add(ms.due, { type: "ms", done: ms.done, text: "里程碑：" + (ms.text || "") + (ms.done ? "（已完成）" : "") });
      if (map.size) marks.set(t.path, map);
    }
    const visible = tasks.filter(t => {
      const tEnd = t.end || (t.status === "已完成" ? t.start : todayKey);
      return (t.start <= end && tEnd >= start) || byTask.has(t.path) || marks.has(t.path);
    }).sort((a, b) => a.start.localeCompare(b.start));

    root.createDiv({ cls: "wj-muted wj-range-note", text: start + " ~ " + end + " · " + visible.length + " 个任务 · " + new Set(rows.map(r => r.day)).size + " 天有记录 · " + rows.length + " 条记录" });

    const cell = total <= 10 ? 44 : total <= 35 ? 24 : total <= 100 ? 12 : 7;
    const wrap = root.createDiv({ cls: "wj-gantt-wrap" });
    const grid = wrap.createDiv({ cls: "wj-gantt" });
    grid.style.setProperty("--wj-cell", cell + "px");
    // 日期列最小宽 --wj-cell，有富余就平分铺满（右边不留白）；放不下时横向滚动
    grid.style.gridTemplateColumns = "minmax(140px, 220px) repeat(" + total + ", minmax(var(--wj-cell), 1fr))";
    const days = [];
    for (let i = 0; i < total; i++) days.push(dateKey(addDays(dayFrom(start), i)));
    // 格子窄到放不下日期（季度 / 半年）时，第二行改成按周合并的 W49
    const byWeek = cell < 20;
    if (byWeek) grid.addClass("wj-gantt-weekly");

    // 表头：月份行 + 日期行（或周行）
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
    if (byWeek) {
      for (const w of weekSpans(days)) {
        const current = todayKey >= w.start && todayKey <= w.end;
        const h = grid.createDiv({
          cls: "wj-g-week" + (current ? " is-current" : ""),
          text: w.count * cell >= 22 ? "W" + w.week : "",
          attr: { title: w.year + " 第 " + w.week + " 周 · " + w.start.slice(5) + " ~ " + w.end.slice(5) },
        });
        h.style.gridColumn = (w.index + 2) + " / span " + w.count;
        h.style.gridRow = "2";
      }
    } else days.forEach((day, k) => {
      const d = dayFrom(day);
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      const h = grid.createDiv({ cls: "wj-g-day" + (weekend ? " wj-g-weekend" : "") + (day === todayKey ? " wj-g-today" : ""), text: String(d.getDate()), attr: { title: day + " 周" + WEEKDAYS[d.getDay()] } });
      h.style.gridColumn = String(k + 2);
      h.style.gridRow = "2";
    });

    const drawRow = (label, path, spanStart, spanEnd, dayMap, cls, markMap) => {
      const name = grid.createDiv({ cls: "wj-g-name " + cls });
      if (path) this.link(name, path, label, from);
      else name.setText(label);
      days.forEach(day => {
        const d = dayFrom(day);
        const hits = dayMap?.get(day);
        const inSpan = spanStart && day >= spanStart && day <= spanEnd;
        const classes = ["wj-g-cell"];
        if (d.getDay() === 0 || d.getDay() === 6) classes.push("wj-g-weekend");
        if (byWeek && d.getDay() === 1) classes.push("wj-g-monday");
        if (day === todayKey) classes.push("wj-g-today");
        if (inSpan) classes.push("wj-g-span");
        if (hits) classes.push("wj-g-hit", "wj-g-hit-" + Math.min(hits.length, 3));
        const c = grid.createDiv({ cls: classes.join(" ") });
        const dayMarks = markMap?.get(day) || [];
        const tips = dayMarks.map(m => "◆ " + m.text);
        for (const m of dayMarks.slice(0, 1)) {
          const overdue = m.type === "due" && !m.done && day < todayKey;
          c.createSpan({ cls: "wj-g-mark wj-g-mark-" + m.type + (m.done ? " is-done" : "") + (overdue ? " is-late" : "") });
        }
        if (hits) {
          c.setAttr("title", day + "\n" + [...tips, ...hits.map(h => h.kind + "：" + plainMarkdown(h.text))].join("\n"));
          c.addEventListener("click", event => this.run(() => this.openPath(hits[0].file.path, from, event)));
        } else if (tips.length) c.setAttr("title", label + " · " + day + "\n" + tips.join("\n"));
        else if (inSpan) c.setAttr("title", label + " · " + day);
      });
    };
    for (const t of visible) {
      const tEnd = t.end || (t.status === "已完成" ? t.start : todayKey);
      drawRow(t.name, t.path, t.start, tEnd, byTask.get(t.path), "wj-status-" + STATUSES.indexOf(t.status), marks.get(t.path));
    }
    if (byTask.has(MISC)) drawRow(MISC, null, null, null, byTask.get(MISC), "wj-g-misc");
    const unknown = [...byTask.keys()].filter(k => k !== MISC && !tasks.some(t => t.path === k));
    for (const k of unknown) drawRow(noteTitle(k) + "（非任务）", k.endsWith(".md") ? k : null, null, null, byTask.get(k), "wj-g-misc");
    if (!visible.length && !byTask.size) wrap.createDiv({ cls: "wj-muted wj-pad", text: "这个时间段没有任务，也没有记录。" });

    const legend = root.createDiv({ cls: "wj-legend" });
    legend.createSpan({ cls: "wj-legend-box wj-g-span" }); legend.createSpan({ text: "任务进行期间" });
    legend.createSpan({ cls: "wj-legend-box wj-g-hit wj-g-hit-1" }); legend.createSpan({ text: "当天有记录（悬停看内容，点击打开日志）" });
    legend.createSpan({ cls: "wj-legend-box" }).createSpan({ cls: "wj-g-mark wj-g-mark-due" }); legend.createSpan({ text: "截止日" });
    legend.createSpan({ cls: "wj-legend-box" }).createSpan({ cls: "wj-g-mark wj-g-mark-ms" }); legend.createSpan({ text: "里程碑（完成后实心）" });

    // 下方：按状态分组的任务表
    const all = this.tasks();
    const entriesAll = await this.entries();
    for (const status of ["进行中", "待开始", "暂停", "已完成"]) {
      const group = all.filter(t => t.status === status);
      if (!group.length) continue;
      const card = this.card(root, status + "（" + group.length + "）", "wj-table-card");
      const table = card.createEl("table", { cls: "wj-table" });
      const tr = table.createEl("thead").createEl("tr");
      const finished = status === "已完成";
      const heads = ["任务", "项目", "开始", finished ? "完成" : "截止", "记录天数", finished ? "完成总结" : "最后更新"];
      for (const h of heads) tr.createEl("th", { text: h });
      const body = table.createEl("tbody");
      if (finished) group.sort((a, b) => (b.end || "").localeCompare(a.end || ""));
      for (const t of group) {
        const mine = entriesAll.filter(r => r.taskPath === t.path);
        const row = body.createEl("tr");
        this.link(row.createEl("td"), t.path, t.name, from);
        row.createEl("td", { text: t.project || "—" });
        row.createEl("td", { text: t.start || "—" });
        row.createEl("td", { text: (finished ? t.end : t.due) || "—" });
        row.createEl("td", { text: String(new Set(mine.map(r => r.day)).size) });
        if (!finished) { row.createEl("td", { text: mine[0] ? relativeDay(mine[0].day, todayKey) : "—" }); continue; }
        const summary = await this.summaryOf(t);
        const td = row.createEl("td", { cls: "wj-summary-cell" });
        if (summary) td.setText(plainMarkdown(summary));
        else this.button(td, "补一句", () => this.finishTask(t, true), "wj-btn-small wj-btn-ghost");
      }
    }
  }

  // ------------------------------------------------------------ 报告视图

  async drawReport(root, settings, from, component) {
    const length = diffDays(settings.start, settings.end);
    if (length === null || length < 0) { root.setText("报告的 start / end 日期范围无效"); return; }
    // 周报只读本期；复盘需要读取截至期末的历史日志，才能统计跨期的阻塞。
    const isReview = length > 13;
    const history = isReview ? await this.entries(undefined, settings.end) : [];
    const rows = isReview ? history.filter(row => row.day >= settings.start) : await this.entries(settings.start, settings.end);
    const tasks = this.tasks();
    const groups = new Map();
    for (const row of [...rows].sort((a, b) => a.day.localeCompare(b.day))) {
      if (!groups.has(row.taskPath)) {
        const task = tasks.find(t => t.path === row.taskPath);
        groups.set(row.taskPath, { path: row.taskPath, name: row.taskPath === MISC ? MISC : noteTitle(row.taskPath), project: task?.project || "", rows: [] });
      }
      const resolved = row.kind === "阻塞" ? blockerResolvedOn(row) : null;
      groups.get(row.taskPath).rows.push({ ...row, resolved: resolved && resolved <= settings.end ? resolved : null });
    }
    const list = [...groups.values()].sort((a, b) => (a.path === MISC) - (b.path === MISC) || a.project.localeCompare(b.project, "zh-CN") || a.name.localeCompare(b.name, "zh-CN"));

    // 超过两周的报告（月 / 季 / 半年 / 年）算复盘：多一张概览卡
    let summary = null;
    if (isReview) {
      const milestones = [];
      for (const task of tasks) {
        for (const ms of await this.milestones(task)) {
          if (ms.done && ms.doneOn) milestones.push({ task: task.name, text: ms.text, doneOn: ms.doneOn });
        }
      }
      // 本期完成的任务带上任务页里的「完成总结」
      const withSummary = [];
      for (const task of tasks) {
        const done = task.status === "已完成" && task.end >= settings.start && task.end <= settings.end;
        withSummary.push(done ? { ...task, summary: plainMarkdown(await this.summaryOf(task)) } : task);
      }
      summary = reviewSummary(list, withSummary, milestones, settings.start, settings.end, history);
    }

    const bar = root.createDiv({ cls: "wj-report-bar" });
    bar.createSpan({ cls: "wj-muted", text: settings.start + " ~ " + settings.end + " · " + list.length + " 个任务 · " + rows.length + " 条记录" });
    const buttons = bar.createDiv({ cls: "wj-hero-actions" });
    this.button(buttons, "生成草稿", () => this.fillDraft(from, list, summary), "mod-cta");
    this.button(buttons, "复制汇报稿", () => this.copyDraft(from));
    this.button(buttons, "复制原始记录", async () => {
      const title = (settings.title || "工作汇报") + "（" + settings.start + " ~ " + settings.end + "）";
      await navigator.clipboard.writeText(reportPlainText(title, list));
      new Notice("已复制原始记录");
    });
    if (summary) {
      const card = this.card(root, "本期复盘", "wj-review");
      const stats = card.createDiv({ cls: "wj-review-stats" });
      for (const [n, label] of [[summary.finished.length, "完成任务"], [summary.milestones.length, "里程碑"], [summary.results, "成果"], [summary.blockersResolved + " / " + summary.blockersNew, "阻塞 解决/新增"]]) {
        const stat = stats.createDiv({ cls: "wj-review-stat" });
        stat.createDiv({ cls: "wj-review-num", text: String(n) });
        stat.createDiv({ cls: "wj-muted", text: label });
      }
      const ul = card.createEl("ul", { cls: "wj-review-list" });
      if (summary.finishedNotes.some(n => n.summary)) {
        const li = ul.createEl("li", { text: "完成任务：" });
        const sub = li.createEl("ul");
        for (const n of summary.finishedNotes) sub.createEl("li", { text: n.name + (n.summary ? "：" + n.summary : "") });
      } else if (summary.finished.length) ul.createEl("li", { text: "完成任务：" + summary.finished.join("、") });
      for (const ms of summary.milestones) {
        const li = ul.createEl("li");
        li.appendText("◆ " + ms.doneOn.slice(5) + " " + ms.task + "：");
        await this.renderText(li, ms.text, from, component);
      }
      if (summary.top.length) ul.createEl("li", { text: "记录最多：" + summary.top.map(t => t.name + "（" + t.count + " 条）").join("、") });
      ul.createEl("li", { cls: summary.blockersOpen ? "wj-danger" : "wj-muted", text: "期末未解决阻塞：" + summary.blockersOpen + " 个" });
    }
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
          if (row.kind === "阻塞" && row.resolved) li.createSpan({ cls: "wj-muted", text: "（已解决 " + row.resolved + "）" });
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
    months.createSpan();
    const grid = wrap.createDiv({ cls: "wj-heat-grid" });
    for (const label of ["一", "", "三", "", "五", "", ""]) grid.createSpan({ cls: "wj-heat-weekday", text: label });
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

class WorkJournalSettings extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("单击链接在新标签页打开")
      .setDesc("单击内部链接时：目标已在某个标签页打开就切换过去，否则开新标签页。Ctrl+单击、悬停预览、嵌入不受影响；页内 #标题 跳转保持原样。")
      .addToggle(t => t.setValue(plugin.settings.openInNewTab).onChange(async value => {
        plugin.settings.openInNewTab = value;
        await plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName("工作日漏记提醒")
      .setDesc("周一到周五到点后，如果有进行中的任务当天还没有记录：Dashboard 顶部显示提醒条，并弹一次通知（每天一次）。")
      .addToggle(t => t.setValue(plugin.settings.remind).onChange(async value => {
        plugin.settings.remind = value;
        await plugin.saveSettings();
      }));
    new Setting(containerEl)
      .setName("提醒时间")
      .setDesc("24 小时制，例如 18:00")
      .addText(t => t.setPlaceholder("18:00").setValue(plugin.settings.remindAt).onChange(async value => {
        if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(value.trim())) return;
        plugin.settings.remindAt = value.trim();
        await plugin.saveSettings();
      }));
  }
}

module.exports = WorkJournal;
