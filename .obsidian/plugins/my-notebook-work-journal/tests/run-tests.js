// 纯函数与插件行为测试：node .obsidian/plugins/my-notebook-work-journal/tests/run-tests.js
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");

const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const region = /\/\/#region pure[^\n]*\n([\s\S]*?)\/\/#endregion pure/.exec(source)[1];
const names = ["dateKey", "dayFrom", "addDays", "diffDays", "periodRange", "previousPeriodDate", "rangePreset", "isoWeek", "reportName",
  "parseEntries", "insertEntry", "dailyContent", "taskContent", "invalidName", "safeFileName", "stamp",
  "imageBaseName", "assetFolder", "imageExtension", "uniquePath", "parseTodo", "taskTodoRows", "completeTodoLine", "relativeDay",
  "reportPlainText", "plainMarkdown", "resolveEntryLine", "shortLinkLabel", "reminderDue", "recentFromActivity",
  "reportDraft", "reviewSummary", "reviewDraft", "savedReportDraft", "replaceSection", "jotText", "noteNameFromText", "meetingContent", "takeCursorMarker",
  "appendValue", "shortPath", "splitLongPaths", "shortenPathsMarkdown", "monthGrid", "mergeActivity", "dayNotes",
  "weekSpans", "taskSummary", "setTaskSummary", "similarProjects", "taskFolderName"];
const lib = new Function(region + "\nreturn {" + names.join(",") + "};")();

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (error) { console.error("✗ " + name + "\n  " + error.message); process.exitCode = 1; }
}
const d = key => lib.dayFrom(key);

test("dayFrom 校验日期", () => {
  assert.equal(lib.dateKey(d("2026-12-09")), "2026-12-09");
  assert.equal(lib.dayFrom("2026-02-30"), null);
  assert.equal(lib.dayFrom("2026-12-9"), null);
});

test("diffDays", () => {
  assert.equal(lib.diffDays("2026-12-01", "2026-12-09"), 8);
  assert.equal(lib.diffDays("2026-12-09", "2026-12-01"), -8);
  assert.equal(lib.diffDays("2026-03-28", "2026-03-30"), 2); // 跨夏令时也稳定
});

test("periodRange 周从周一开始", () => {
  assert.deepEqual(lib.periodRange(d("2026-12-09"), "week"), ["2026-12-07", "2026-12-13"]);
  assert.deepEqual(lib.periodRange(d("2026-12-13"), "week"), ["2026-12-07", "2026-12-13"]);
  assert.deepEqual(lib.periodRange(d("2026-12-09"), "month"), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(lib.periodRange(d("2026-02-10"), "month"), ["2026-02-01", "2026-02-28"]);
  assert.deepEqual(lib.periodRange(d("2026-12-09"), "quarter"), ["2026-10-01", "2026-12-31"]);
  assert.deepEqual(lib.periodRange(d("2026-12-09"), "half"), ["2026-07-01", "2026-12-31"]);
  assert.deepEqual(lib.periodRange(d("2026-05-09"), "year"), ["2026-01-01", "2026-12-31"]);
});

test("上期报告按自然周期回退（跨年、闰月、季度与半年）", () => {
  const previous = (date, period) => lib.reportName(period, lib.previousPeriodDate(d(date), period));
  assert.equal(previous("2026-01-05", "week"), "2026-W01·周报");
  assert.equal(previous("2024-03-31", "month"), "2024-02·月报");
  assert.equal(lib.dateKey(lib.previousPeriodDate(d("2024-03-31"), "month")), "2024-02-29");
  assert.equal(previous("2026-01-20", "quarter"), "2025-Q4·季度报");
  assert.equal(previous("2026-02-01", "half"), "2025-H2·半年报");
  assert.equal(previous("2026-08-01", "half"), "2026-H1·半年报");
  assert.equal(previous("2026-12-31", "year"), "2025·年报");
});

test("rangePreset 近 6 个月", () => {
  assert.deepEqual(lib.rangePreset("half6", d("2026-12-09")), ["2026-07-01", "2026-12-31"]);
  assert.deepEqual(lib.rangePreset("half6", d("2026-03-09")), ["2025-10-01", "2026-03-31"]);
});

test("isoWeek / reportName", () => {
  assert.deepEqual(lib.isoWeek(d("2026-12-07")), [2026, 50]);
  assert.deepEqual(lib.isoWeek(d("2027-01-01")), [2026, 53]);
  assert.equal(lib.reportName("week", d("2026-12-09")), "2026-W50·周报");
  assert.equal(lib.reportName("month", d("2026-12-09")), "2026-12·月报");
  assert.equal(lib.reportName("quarter", d("2026-12-09")), "2026-Q4·季度报");
  assert.equal(lib.reportName("half", d("2026-03-09")), "2026-H1·半年报");
  assert.equal(lib.reportName("year", d("2026-03-09")), "2026·年报");
});

test("parseEntries 只读「工作记录」小节，跳过代码块", () => {
  const md = [
    "---", "type: daily", "---",
    "## 工作记录", "",
    "- [[Taishan·AVB QA]]｜进展｜盘点 EVB 入口",
    "- [[10_Work/任务/CICD|CICD]]｜成果｜流水线跑通",
    "- 杂项｜阻塞｜等待板卡",
    "- [[X]]｜未知｜不会被解析",
    "```", "- [[Y]]｜进展｜代码块里的不算", "```",
    "- 普通列表",
    "## 随手记",
    "- [[Z]]｜进展｜随手记里的不算",
  ].join("\n");
  assert.deepEqual(lib.parseEntries(md).map(({ target, kind, text }) => ({ target, kind, text })), [
    { target: "Taishan·AVB QA", kind: "进展", text: "盘点 EVB 入口" },
    { target: "10_Work/任务/CICD", kind: "成果", text: "流水线跑通" },
    { target: "杂项", kind: "阻塞", text: "等待板卡" },
  ]);
  assert.deepEqual(lib.parseEntries("# 没有工作记录"), []);
});

test("insertEntry 追加到小节末尾", () => {
  const base = lib.dailyContent("2026-12-09");
  const once = lib.insertEntry(base, "- 杂项｜进展｜A");
  const twice = lib.insertEntry(once, "- 杂项｜进展｜B");
  assert.match(twice, /## 工作记录\n\n- 杂项｜进展｜A\n- 杂项｜进展｜B\n\n## 随手记/);
  assert.deepEqual(lib.parseEntries(twice).map(e => e.text), ["A", "B"]);
  const none = lib.insertEntry("# 标题\n正文\n", "- 杂项｜进展｜C");
  assert.match(none, /## 工作记录\n\n- 杂项｜进展｜C\n$/);
  const crlf = lib.insertEntry("## 工作记录\r\n\r\n## 随手记\r\n", "- 杂项｜进展｜D");
  assert.equal(crlf, "## 工作记录\r\n\r\n- 杂项｜进展｜D\r\n\r\n## 随手记\r\n");
});

test("taskContent 生成合法 frontmatter", () => {
  const text = lib.taskContent({ name: "A", project: "Taishan", start: "2026-12-09", due: "", goal: "跑通回归" });
  assert.match(text, /^---\ntype: task\nstatus: 进行中\nproject: Taishan\nstart: 2026-12-09\ndue:\nend:\ncssclasses:\n  - wj-wide\n---\n/);
  assert.match(text, /> \[!abstract\] 目标\n> 跑通回归/);
  assert.match(text, /```work-journal\n\{"view":"task"\}\n```/);
  assert.match(lib.taskContent({ name: "A", project: "a: b", start: "2026-12-09" }), /project: "a: b"/);
});

test("文件名校验与清洗", () => {
  assert.equal(lib.invalidName("Taishan·EVB 回归"), false);
  assert.equal(lib.invalidName("a/b"), true);
  assert.equal(lib.invalidName(""), true);
  assert.equal(lib.safeFileName(" a:b?c  d "), "a-b-c d");
});

test("图片默认名与目录", () => {
  const t = new Date(2026, 11, 9, 8, 5, 3);
  assert.equal(lib.stamp(t), "20261209080503");
  assert.equal(lib.imageBaseName("", "CodeChecker·开发调试", t), "CodeChecker·开发调试-20261209080503");
  assert.equal(lib.imageBaseName("  ", "笔记", t), "笔记-20261209080503");
  assert.equal(lib.imageBaseName("dllp/格式", "笔记", t), "dllp-格式");
  assert.equal(lib.assetFolder("10_Work/Taishan/capi.md"), "assets/10_Work/Taishan");
  assert.equal(lib.assetFolder("Dashboard.md"), "assets");
  assert.equal(lib.imageExtension({ name: "image.PNG", type: "image/png" }), "png");
  assert.equal(lib.imageExtension({ name: "", type: "image/jpeg" }), "jpg");
  assert.equal(lib.imageExtension({ name: "", type: "image/svg+xml" }), "svg");
  const taken = new Set(["assets/a/x.png", "assets/a/x-1.png"]);
  assert.equal(lib.uniquePath(p => taken.has(p), "assets/a", "x", "png"), "assets/a/x-2.png");
  assert.equal(lib.uniquePath(p => taken.has(p), "assets/a", "y", "png"), "assets/a/y.png");
});

test("parseTodo / completeTodoLine", () => {
  const todo = lib.parseTodo("- [ ] 整理 gen_clang_cfg.py #task 🔼 🛫 2026-11-19 📅 2026-12-18 🆔 hodql7");
  assert.equal(todo.done, false);
  assert.equal(todo.isTask, true);
  assert.equal(todo.due, "2026-12-18");
  assert.equal(todo.priority, 3);
  assert.equal(todo.text, "整理 gen_clang_cfg.py");
  assert.equal(lib.parseTodo("  - [x] 完成").done, true);
  assert.equal(lib.parseTodo("- [ ] 高 ⏫").priority, 4);
  assert.equal(lib.parseTodo("普通文字"), null);
  assert.equal(lib.completeTodoLine("- [ ] A #task", "2026-12-09"), "- [x] A #task ✅ 2026-12-09");
});

test("relativeDay", () => {
  assert.equal(lib.relativeDay("2026-12-09", "2026-12-09"), "今天");
  assert.equal(lib.relativeDay("2026-12-08", "2026-12-09"), "昨天");
  assert.equal(lib.relativeDay("2026-12-01", "2026-12-09"), "8 天前");
  assert.equal(lib.relativeDay(undefined, "2026-12-09"), "暂无记录");
});

test("reportPlainText 按任务和类型分组", () => {
  const text = lib.reportPlainText("2026-W50·周报", [
    { name: "Taishan·AVB QA", project: "Taishan", rows: [
      { day: "2026-12-08", kind: "进展", text: "梳理 [[01_指南|上手指南]]" },
      { day: "2026-12-09", kind: "成果", text: "**跑通** EVB 基线" },
    ] },
    { name: "杂项", project: "", rows: [{ day: "2026-12-09", kind: "进展", text: "组会" }] },
  ]);
  assert.equal(text, [
    "2026-W50·周报", "",
    "【Taishan·AVB QA】（Taishan）", "成果：", "  - 12-09 跑通 EVB 基线", "进展：", "  - 12-08 梳理 上手指南", "",
    "【杂项】", "进展：", "  - 12-09 组会",
  ].join("\n"));
});

test("阻塞标记解决", () => {
  const md = "## 工作记录\n\n- [[A]]｜阻塞｜等板卡\n- [[A]]｜阻塞｜等权限 ✅2026-12-10\n- [[A]]｜阻塞｜旧格式 ✅ 2026-12-11 \n";
  const rows = lib.parseEntries(md);
  assert.deepEqual(rows.map(r => [r.text, r.resolved, r.line]), [["等板卡", null, 2], ["等权限", "2026-12-10", 3], ["旧格式", "2026-12-11", 4]]);
  assert.equal(rows[0].raw, "- [[A]]｜阻塞｜等板卡");
  const fixed = lib.resolveEntryLine(rows[0].raw, "2026-12-12");
  assert.equal(fixed, "- [[A]]｜阻塞｜等板卡 ✅2026-12-12");
  assert.equal(lib.parseEntries("## 工作记录\n" + fixed)[0].resolved, "2026-12-12");
  assert.equal(lib.parseEntries("## 工作记录\n- 杂项｜进展｜ ✅2026-12-12").length, 0);
});

test("外部链接短标签", () => {
  const L = url => lib.shortLinkLabel(url)?.label ?? null;
  assert.equal(L("https://jira.example.com/browse/AVB-123"), "AVB-123");
  assert.equal(L("https://jira.example.com/secure/RapidBoard.jspa?rapidView=1&selectedIssue=FW-9"), "FW-9");
  assert.equal(L("https://gerrit.example.com/c/fw/taishan/+/45678"), "Gerrit 45678");
  assert.equal(L("https://gerrit.example.com/c/fw/taishan/+/45678/3"), "Gerrit 45678");
  assert.equal(L("https://review.example.com/#/c/1234/"), "Gerrit 1234");
  assert.equal(L("https://gitlab.example.com/fw/taishan-fw/-/merge_requests/88"), "taishan-fw!88");
  assert.equal(L("https://gitlab.example.com/fw/taishan-fw/-/issues/7"), "taishan-fw#7");
  assert.equal(L("https://gitlab.example.com/fw/taishan-fw/-/commit/0123456789abcdef"), "taishan-fw@0123456");
  assert.equal(L("https://github.com/owner/repo/pull/12"), "repo#12");
  assert.equal(L("https://github.com/owner/repo/commit/abcdef1234567"), "repo@abcdef1");
  assert.equal(L("https://example.com/c/123"), null);
  assert.equal(L("https://example.com/page"), null);
  assert.equal(lib.shortLinkLabel("https://jira.x/browse/AB-1").kind, "jira");
});

test("漏记提醒时间", () => {
  assert.equal(lib.reminderDue(new Date(2026, 11, 9, 17, 59), "18:00"), false); // 周三
  assert.equal(lib.reminderDue(new Date(2026, 11, 9, 18, 0), "18:00"), true);
  assert.equal(lib.reminderDue(new Date(2026, 11, 12, 20, 0), "18:00"), false); // 周六
  assert.equal(lib.reminderDue(new Date(2026, 11, 13, 20, 0), "18:00"), false); // 周日
  assert.equal(lib.reminderDue(new Date(2026, 11, 11, 17, 31), "17:30"), true);
});

test("最近编辑按 activity 倒序去重", () => {
  const mine = { "2026-12-08": ["a.md", "b.md"], "2026-12-09": ["c.md", "a.md"] };
  const other = { "2026-12-09": ["d.md"], "2026-12-07": ["e.md"] };
  const list = lib.recentFromActivity([mine, other], 4, p => p !== "c.md");
  assert.deepEqual(list, [
    { path: "d.md", day: "2026-12-09" }, { path: "a.md", day: "2026-12-09" },
    { path: "b.md", day: "2026-12-08" }, { path: "e.md", day: "2026-12-07" },
  ]);
});

test("汇报稿草稿与小节替换", () => {
  const draft = lib.reportDraft([
    { name: "Taishan·AVB QA", project: "Taishan", rows: [
      { day: "2026-12-08", kind: "进展", text: "梳理 [[01_指南|上手指南]]。" },
      { day: "2026-12-09", kind: "成果", text: "跑通 EVB 基线" },
      { day: "2026-12-09", kind: "阻塞", text: "等板卡", resolved: null },
      { day: "2026-12-09", kind: "阻塞", text: "等权限", resolved: "2026-12-10" },
      { day: "2026-12-10", kind: "下一步", text: "补 VB 用例" },
    ] },
  ]);
  assert.equal(draft, [
    "- **Taishan·AVB QA**（Taishan）",
    "  - 成果：跑通 EVB 基线",
    "  - 进展：梳理 上手指南",
    "  - 阻塞：等板卡",
    "  - 已解决：等权限",
    "  - 下一步：补 VB 用例",
  ].join("\n"));
  const report = "---\ntype: report\n---\n> note\n\n## 汇报稿\n\n- \n\n## 自动汇总\n\n```work-journal\n{}\n```\n";
  assert.equal(lib.savedReportDraft(report), "");
  const replaced = lib.replaceSection(report, "汇报稿", "- A\n- B");
  assert.equal(replaced, "---\ntype: report\n---\n> note\n\n## 汇报稿\n\n- A\n- B\n\n## 自动汇总\n\n```work-journal\n{}\n```\n");
  assert.equal(lib.savedReportDraft(replaced), "- A\n- B");
  assert.equal(lib.savedReportDraft("# x"), "");
  const crlf = lib.replaceSection("## 汇报稿\r\n\r\n- \r\n\r\n## 自动汇总\r\n", "汇报稿", "- X");
  assert.equal(crlf, "## 汇报稿\r\n\r\n- X\r\n\r\n## 自动汇总\r\n");
});

test("复制汇报稿只取手改正文并保留格式，跳过代码里的伪标题", () => {
  const fake = ["```markdown", "## 汇报稿", "- 伪稿", "```", ""];
  const draft = ["**最终结论**", "", "- 线上链接：https://example.com/result", "### 验收", "已验证。"];
  const report = [...fake, "## 汇报稿", "", ...draft, "", "## 复盘", "- 内部复盘", "## 自动汇总", "- 原始记录"].join("\n");
  assert.equal(lib.savedReportDraft(report), draft.join("\n"));
  assert.equal(lib.savedReportDraft("## 汇报稿\r\n\r\n- \r\n\r\n## 自动汇总\r\n- 记录"), "");
  assert.equal(lib.savedReportDraft("## 自动汇总\n- 记录"), "");
  assert.equal(lib.savedReportDraft("## 汇报稿\n\n    保留首行缩进\n\n## 自动汇总\n"), "    保留首行缩进");
});

test("随手记转笔记", () => {
  assert.equal(lib.jotText("- 看到硅光的 CPO 方案，回头查"), "看到硅光的 CPO 方案，回头查");
  assert.equal(lib.jotText("  - [ ] 问一下 FW 版本"), "问一下 FW 版本");
  assert.equal(lib.jotText("1. 第一条"), "第一条");
  assert.equal(lib.noteNameFromText("CPO 封装：光电共封装。细节见 https://x.com"), "CPO 封装：光电共封装");
  assert.equal(lib.noteNameFromText("看 [[硅光芯片|硅光]] 的资料"), "看 硅光 的资料");
});

test("会议纪要模板", () => {
  const text = lib.meetingContent({ date: "2026-12-09", title: "AVB 周会", task: "[[Taishan·AVB QA]]", project: "Taishan" });
  assert.match(text, /^---\ntype: meeting\ncreated: 2026-12-09\nproject: Taishan\ntask:\n  - "\[\[Taishan·AVB QA\]\]"\n---\n/);
  assert.match(text, /## Action Items\n\n<!--[^\n]*#task[^\n]*-->\n$/);
  assert.doesNotMatch(text, /^- \[ \]/m);
  assert.doesNotMatch(lib.meetingContent({ date: "2026-12-09", title: "x" }), /task:|project:/);
});

test("Templater 光标与多值属性", () => {
  const r = lib.takeCursorMarker("---\na: 1\n---\n> [!abstract] 要点\n> <% tp.file.cursor() %>\n");
  assert.equal(r.content, "---\na: 1\n---\n> [!abstract] 要点\n> \n");
  assert.deepEqual(r.cursor, { line: 4, ch: 2 });
  assert.deepEqual(lib.takeCursorMarker("abc"), { content: "abc", cursor: null });
  assert.deepEqual(lib.appendValue(undefined, "[[A]]"), ["[[A]]"]);
  assert.deepEqual(lib.appendValue("[[B]]", "[[A]]"), ["[[B]]", "[[A]]"]);
  assert.deepEqual(lib.appendValue(["[[A]]"], "[[A]]"), ["[[A]]"]);
});

test("parseTodo 里程碑", () => {
  const ms = lib.parseTodo("- [x] 确认仓库入口 #task #milestone 📅 2026-12-20 ✅ 2026-12-18");
  assert.equal(ms.isMilestone, true);
  assert.equal(ms.done, true);
  assert.equal(ms.due, "2026-12-20");
  assert.equal(ms.doneOn, "2026-12-18");
  assert.equal(ms.text, "确认仓库入口");
  assert.equal(lib.parseTodo("- [ ] 普通 #task").isMilestone, false);
});

test("工作台只读真实 #task；任务笔记限待办章节", () => {
  const lines = [
    "```markdown", "## 待办", "- [ ] 示例 #task", "```",
    "## 待办", "- [ ] 正式待办 #task", "- [ ] 阅读清单", "- [ ]  #task 📅 2026-12-02",
    "- [ ] #task/sub", "### 子标题", "- [x] 完成节点 #task #milestone ✅ 2026-12-10",
    "```", "- [ ] 代码示例 #task", "```",
    "## 资料", "- [ ] 放在其他章节的行动 #task",
  ];
  const item = line => ({ task: line === 10 ? "x" : " ", position: { start: { line } } });
  // listItems 与 Obsidian 一样仅含实际 Markdown 列表，不含围栏代码
  const items = [5, 6, 7, 8, 10, 15].map(item);
  assert.deepEqual(lib.taskTodoRows(lines, items, "待办").map(r => r.line), [5, 10]);
  assert.deepEqual(lib.taskTodoRows(lines, items).map(r => r.line), [5, 10, 15]);
  assert.deepEqual(lib.taskTodoRows(lines, items, "其他"), []);
  assert.equal(lib.parseTodo("- [ ] 非同一标签 #task-other").isTask, false);
});

test("长路径 / 长 URL 显示缩短", () => {
  const win = "C:\\Users\\desen.li\\Documents\\Codex\\2026-07-28\\andes-n25f-3\\outputs\\Andes_N25F_PLIC_中断深度学习笔记.md";
  assert.equal(lib.shortPath(win), "…\\Andes_N25F_PLIC_中断深度学习笔记.md");
  assert.equal(lib.shortPath("C:\\a\\b.md"), "C:\\a\\b.md");
  assert.equal(lib.shortPath("https://wiki.example.com/display/TEAM/Some+Very+Long+Page+Name+Here"), "wiki.example.com/…/Some+Very+Long+Page+Name+Here");
  const parts = lib.splitLongPaths("把" + win + "补充进本笔记");
  assert.deepEqual(parts, [{ text: "把" }, { text: "…\\Andes_N25F_PLIC_中断深度学习笔记.md", full: win }, { text: "补充进本笔记" }]);
  assert.deepEqual(lib.splitLongPaths("普通文字"), [{ text: "普通文字" }]);
  assert.equal(lib.shortenPathsMarkdown("见 " + win), '见 <span class="wj-path" title="' + win + '">…\\Andes_N25F_PLIC_中断深度学习笔记.md</span>');
  const url = "https://jira.example.com/browse/AVB-12?focusedCommentId=1234567890";
  assert.equal(lib.shortenPathsMarkdown("见 " + url), "见 " + url); // URL 留给链接渲染
});

test("待重新安排的待办", () => {
  const todo = lib.parseTodo("- [ ] 读懂 start.s #task #待重新安排 ⏫");
  assert.equal(todo.rescheduled, true);
  assert.equal(todo.text, "读懂 start.s");
  assert.equal(lib.parseTodo("- [ ] 普通 #task").rescheduled, false);
});

test("月度复盘概览", () => {
  const groups = [
    { name: "A", rows: [{ kind: "成果", text: "x" }, { kind: "阻塞", day: "2026-12-01", text: "b1", resolved: "2026-12-05" }, { kind: "阻塞", day: "2026-12-22", text: "b2", resolved: "2027-01-01" }] },
    { name: "B", rows: [{ kind: "进展", text: "y" }] },
  ];
  const tasks = [{ name: "A", status: "已完成", end: "2026-12-08" }, { name: "B", status: "进行中", end: "" }, { name: "C", status: "已完成", end: "2026-11-30" }];
  const ms = [{ task: "A", text: "跑通", doneOn: "2026-12-03" }, { task: "B", text: "旧", doneOn: "2026-11-01" }];
  const history = [
    ...groups.flatMap(g => g.rows),
    { kind: "阻塞", day: "2026-11-30", resolved: "2026-12-01" }, // 跨月解决
    { kind: "阻塞", day: "2026-11-20", resolved: null },         // 跨月仍未解决
    { kind: "阻塞", day: "2026-11-29", resolved: "2026-11-30" }, // 以前已解决
    { kind: "阻塞", day: "2027-01-01", resolved: null },         // 未来新增
  ];
  const sum = lib.reviewSummary(groups, tasks, ms, "2026-12-01", "2026-12-31", history);
  assert.deepEqual(sum.finished, ["A"]);
  assert.equal(sum.milestones.length, 1);
  assert.equal(sum.results, 1);
  assert.deepEqual([sum.blockersNew, sum.blockersResolved, sum.blockersOpen], [2, 2, 2]);
  assert.deepEqual(sum.top.map(t => t.name), ["A", "B"]);
  const draft = lib.reviewDraft(sum);
  assert.ok(draft.includes("完成任务：A") && draft.includes("A·跑通") && draft.includes("阻塞新增 2、解决 2、期末未解决 2") && draft.includes("记录最多："));
});

test("复盘草稿带上完成总结", () => {
  const tasks = [{ name: "A", status: "已完成", end: "2026-12-08", summary: "流水线跑通\n提速 6 倍" }, { name: "B", status: "已完成", end: "2026-12-09" }];
  const sum = lib.reviewSummary([], tasks, [], "2026-12-01", "2026-12-31", []);
  assert.deepEqual(sum.finished, ["A", "B"]);
  assert.match(lib.reviewDraft(sum), /- 完成任务：\n  - A：流水线跑通 提速 6 倍\n  - B\n/);
});

test("甘特图周表头按自然周合并", () => {
  const days = [];
  for (let i = 0; i < 12; i++) days.push(lib.dateKey(lib.addDays(d("2026-10-01"), i)));
  assert.deepEqual(lib.weekSpans(days).map(s => [s.week, s.index, s.count, s.start, s.end]), [
    [40, 0, 4, "2026-10-01", "2026-10-04"],
    [41, 4, 7, "2026-10-05", "2026-10-11"],
    [42, 11, 1, "2026-10-12", "2026-10-12"],
  ]);
  // 跨年：2026-12-28 ~ 2027-01-03 是 2026 年第 53 周
  const cross = lib.weekSpans(["2026-12-31", "2027-01-01", "2027-01-04"]);
  assert.deepEqual(cross.map(s => [s.year, s.week, s.count]), [[2026, 53, 2], [2027, 1, 1]]);
});

test("相似项目名提醒", () => {
  const projects = ["Taishan", "Songshan", "CICD", "Dragon", "fw release platform"];
  assert.deepEqual(lib.similarProjects("Taishan", projects), []);          // 完全一样 = 就是它
  assert.deepEqual(lib.similarProjects("", projects), []);
  assert.deepEqual(lib.similarProjects("taishan", projects), ["Taishan"]); // 大小写
  assert.deepEqual(lib.similarProjects("Tai shan", projects), ["Taishan"]); // 空格 / 分隔符
  assert.deepEqual(lib.similarProjects("Taishan_fw", projects), ["Taishan"]); // 包含
  assert.deepEqual(lib.similarProjects("Taisan", projects), ["Taishan"]);  // 差一个字
  assert.deepEqual(lib.similarProjects("cicd", projects), ["CICD"]);
  assert.deepEqual(lib.similarProjects("fw-release-platfrom", projects), ["fw release platform"]); // 长名字允许差两个字
  assert.deepEqual(lib.similarProjects("Huangshan", projects), []);
  assert.deepEqual(lib.similarProjects("CI", projects), []);               // 太短不按包含算
  assert.deepEqual(lib.similarProjects("Emei", projects), []);
});

test("任务子文件夹默认名与 folder 属性", () => {
  assert.equal(lib.taskFolderName("FW·release platform", "FW"), "release platform");
  assert.equal(lib.taskFolderName("fw release platform", "FW"), "release platform");
  assert.equal(lib.taskFolderName("Taishan_fw·CICD", "Taishan"), "fw·CICD");
  assert.equal(lib.taskFolderName("FWtool", "FW"), "FWtool");            // 不是「项目名 + 分隔符」开头就不动
  assert.equal(lib.taskFolderName("release platform", "FW"), "release platform");
  assert.equal(lib.taskFolderName("FW", "FW"), "FW");
  assert.match(lib.taskContent({ name: "A", project: "FW", start: "2026-12-10", folder: "10_Work/FW/release platform" }),
    /project: FW\nfolder: 10_Work\/FW\/release platform\nstart:/);
  assert.doesNotMatch(lib.taskContent({ name: "A", project: "FW", start: "2026-12-10" }), /folder:/);
});

test("任务完成总结读写", () => {
  const task = lib.taskContent({ name: "A", project: "P", start: "2026-12-01", goal: "跑通" });
  assert.equal(lib.taskSummary(task), "");
  const once = lib.setTaskSummary(task, "流水线跑通，提速 6 倍");
  assert.match(once, /> 跑通\n\n## 完成总结\n\n流水线跑通，提速 6 倍\n\n## 待办/);
  assert.equal(lib.taskSummary(once), "流水线跑通，提速 6 倍");
  const twice = lib.setTaskSummary(once, "改过的总结");
  assert.equal(lib.taskSummary(twice), "改过的总结");
  assert.equal((twice.match(/## 完成总结/g) || []).length, 1);
  assert.match(twice, /## 待办\n\n<!--/);
  assert.match(twice, /```work-journal/);
  // 没有「待办」「工作台」时放到文末；HTML 注释不算正文
  assert.match(lib.setTaskSummary("---\ntype: task\n---\n正文", "x"), /正文\n\n## 完成总结\n\nx\n$/);
  assert.equal(lib.taskSummary("## 完成总结\n<!-- 提示 -->\n\n## 待办\n"), "");
  // CRLF 保持
  assert.ok(!lib.setTaskSummary(task.replace(/\n/g, "\r\n"), "y").replace(/\r\n/g, "").includes("\n"));
});

test("日历月视图与当天笔记", () => {
  const dec = lib.monthGrid(2026, 11); // 2026-12-01 是周二
  assert.equal(dec.length, 5);
  assert.deepEqual(dec[0], [null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(dec[4], ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null, null]);
  assert.equal(lib.monthGrid(2026, 1).flat().filter(Boolean).length, 28); // 2026-02
  const { byDay, firstSeen } = lib.mergeActivity([
    { "2026-12-08": ["a.md", "b.md"], "2026-12-09": ["a.md"] },
    { "2026-12-07": ["b.md"], "2026-12-09": ["c.md", "a.md"] },
  ]);
  assert.deepEqual([...byDay.get("2026-12-09")], ["a.md", "c.md"]);
  assert.equal(firstSeen.get("b.md"), "2026-12-07");
  const notes = lib.dayNotes("2026-12-09", [...byDay.get("2026-12-09")], ["n.md"], firstSeen);
  assert.deepEqual(notes, [{ path: "c.md", kind: "新增" }, { path: "n.md", kind: "新增" }, { path: "a.md", kind: "编辑" }]);
  // 有 created 属性时以它为准：c.md 早就建了，今天只是编辑
  const withCreated = lib.dayNotes("2026-12-09", ["c.md"], [], firstSeen, new Map([["c.md", "2026-10-01"]]));
  assert.deepEqual(withCreated, [{ path: "c.md", kind: "编辑" }]);
});

// 用最小 Obsidian/剪贴板替身测试实际按钮回调；不读写真实笔记或剪贴板。
async function testReportActions() {
  class TFile { constructor(path) { this.path = path; } }
  class Element {
    setText(text) { this.text = text; }
    createDiv() { return new Element(); }
    createSpan() { return new Element(); }
    createEl() { return new Element(); }
    appendText() {}
  }
  const notices = [], copied = [], buttons = new Map(), opens = [];
  const fakeObsidian = { Plugin: class {}, Modal: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {},
    MarkdownView: class {}, TFile, Notice: class { constructor(text) { notices.push(text); } } };
  const mod = { exports: {} };
  new Function("require", "module", "navigator", source)(
    id => { assert.equal(id, "obsidian"); return fakeObsidian; },
    mod, { clipboard: { writeText: async text => copied.push(text) } },
  );
  const plugin = new mod.exports();
  const reportPath = "80_Periodic/Reports/2026-12·月报.md";
  let note = "## 汇报稿\n\n- 上次保存的稿\n\n## 自动汇总\n";
  let live = "## 汇报稿\n\n**手改的终稿**\n\n## 自动汇总\n";
  plugin.app = {
    workspace: { getActiveViewOfType: () => live == null ? null : { file: { path: reportPath }, getMode: () => "source", editor: { getValue: () => live } } },
    vault: {
      getAbstractFileByPath: file => new TFile(file),
      read: async () => note,
      process: async (file, fn) => { note = fn(note); },
    },
  };
  const carried = { kind: "阻塞", day: "2026-11-30", resolved: "2026-12-01", taskPath: "A.md", file: new TFile("2026-11-30.md"), text: "上月阻塞" };
  const calls = [];
  let history = [
    carried,
    { kind: "成果", day: "2026-12-02", taskPath: "A.md", file: new TFile("2026-12-02.md"), text: "本月原始成果" },
    { kind: "阻塞", day: "2026-12-05", resolved: "2027-01-01", taskPath: "A.md", file: new TFile("2026-12-05.md"), text: "期后才解决" },
  ];
  plugin.entries = async (start, end) => { calls.push([start, end]); return history.filter(r => (!start || r.day >= start) && r.day <= end); };
  plugin.tasks = () => [];
  plugin.button = (parent, label, action) => buttons.set(label, action);
  plugin.card = () => new Element();
  plugin.link = plugin.chip = plugin.kindChip = plugin.renderText = () => {};
  plugin.confirm = async () => true;
  plugin.ensure = async (path, content) => ({ path, content });
  plugin.open = async file => opens.push(file);
  const settings = { start: "2026-12-01", end: "2026-12-31", title: "12 月报" };
  await plugin.drawReport(new Element(), settings, reportPath);
  assert.deepEqual(calls, [[undefined, "2026-12-31"]]);
  await buttons.get("复制汇报稿")();
  assert.equal(copied.pop(), "**手改的终稿**");
  live = "## 汇报稿\n\n- \n\n## 自动汇总\n";
  await buttons.get("复制汇报稿")();
  assert.equal(copied.length, 0);
  assert.match(notices.at(-1), /为空/);
  await buttons.get("复制原始记录")();
  const raw = copied.pop();
  assert.match(raw, /本月原始成果/);
  assert.match(raw, /期后才解决/);
  assert.doesNotMatch(raw, /上月阻塞|手改的终稿|已解决/);
  await buttons.get("生成草稿")();
  assert.match(note, /阻塞新增 1、解决 1、期末未解决 1/);
  assert.match(note, /阻塞：期后才解决/);
  await plugin.previousReport("month", d("2027-01-12"));
  assert.equal(opens[0].path, reportPath);
  assert.match(opens[0].content, /start: 2026-12-01\nend: 2026-12-31/);
  // 即便本期无新工作记录，跨月解决的阻塞也能生成复盘概览。
  history = [carried];
  await plugin.drawReport(new Element(), settings, reportPath);
  await buttons.get("生成草稿")();
  assert.match(note, /阻塞新增 0、解决 1、期末未解决 0/);
}

testReportActions().then(() => { passed++; }, error => {
  console.error("✗ 报告按钮与跨期复盘\n  " + error.stack);
  process.exitCode = 1;
}).finally(() => {
  console.log((process.exitCode ? "有失败；" : "全部通过；") + passed + " 组测试通过");
});
