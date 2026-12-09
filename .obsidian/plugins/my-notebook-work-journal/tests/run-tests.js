// 纯函数单元测试：node .obsidian/plugins/my-notebook-work-journal/tests/run-tests.js
const fs = require("fs");
const path = require("path");
const assert = require("assert/strict");

const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const region = /\/\/#region pure[^\n]*\n([\s\S]*?)\/\/#endregion pure/.exec(source)[1];
const names = ["dateKey", "dayFrom", "addDays", "diffDays", "periodRange", "rangePreset", "isoWeek", "reportName",
  "parseEntries", "insertEntry", "dailyContent", "taskContent", "invalidName", "safeFileName", "stamp",
  "imageBaseName", "assetFolder", "imageExtension", "uniquePath", "parseTodo", "completeTodoLine", "relativeDay",
  "reportPlainText", "plainMarkdown"];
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
  assert.deepEqual(lib.parseEntries(md), [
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
  assert.match(text, /^---\ntype: task\nstatus: 进行中\nproject: Taishan\nstart: 2026-12-09\ndue:\nend:\n---\n/);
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

console.log((process.exitCode ? "有失败；" : "全部通过；") + passed + " 组测试通过");
