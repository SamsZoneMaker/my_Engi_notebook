"""2026-12-09 笔记系统重构：目录重组 + 命名统一 + 全库链接改写 + 属性/标签迁移。

用法：python 90_System/scripts/migrate_20261209.py [--dry-run]
只运行一次。回滚：git reset --hard <快照提交>。
"""
import os
import re
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DRY = "--dry-run" in sys.argv
SKIP_DIRS = {".git", ".obsidian", ".trash", ".claudian", ".agents", "tmp"}
TEXT_EXT = {".md", ".canvas"}

DIR_MAP = [
    ("10_Projects/Taishan/", "10_Work/Taishan/"),
    ("10_Projects/CICD/", "10_Work/CICD/"),
    ("10_Projects/Dragon/", "10_Work/Dragon/"),
    ("10_Projects/Songshan/", "10_Work/Songshan/"),
    ("21_C/", "20_Programming/C/"),
    ("22_Python/", "20_Programming/Python/"),
    ("23_Shell/", "20_Programming/Shell/"),
    ("30_Computer_Systems/", "30_Systems/"),
    ("31_RISC-V/", "30_Systems/RISC-V/"),
    ("32_Computer_Architecture/", "30_Systems/Computer_Architecture/"),
    ("33_Operating_Systems/", "30_Systems/Operating_Systems/"),
    ("40_Embedded_Systems/", "30_Systems/Embedded/"),
    ("41_PCIe/", "40_Hardware/PCIe/"),
    ("42_SerDes/", "40_Hardware/SerDes/"),
    ("43_Hardware/", "40_Hardware/"),
    ("44_Digital_Design/", "40_Hardware/Digital_Design/"),
    ("50_Toolchain/", "50_Engineering/Toolchain/"),
    ("51_Build_Systems/", "50_Engineering/Build_Systems/"),
    ("52_Development_Tools/", "50_Engineering/Dev_Tools/"),
    ("80_Periodic/Weekly/", "99_Archive/Periodic/Weekly/"),
]

FILE_MAP = {
    "10_Projects/Taishan·AVB QA 工作台.md": "10_Work/任务/Taishan·AVB QA.md",
    "10_Projects/CICD/cicd - working framwork.md": "10_Work/CICD/CICD·框架与代码解析.md",
    "50_Toolchain/CICD - 搭建与使用.md": "10_Work/CICD/CICD·搭建与使用.md",
    "00_Inbox/2026-11-10-1059.md": "10_Work/CICD/CICD·开发问题与疑问.md",
    "00_Inbox/2026-11-18-1615.md": "60_Personal/随想·2026-11-18.md",
    "00_Inbox/202608271709-spi异常处理.md": "30_Systems/Embedded/SPI·异常处理思路.md",
    "11_AndesTech/N25F 中断机制.md": "30_Systems/RISC-V/N25F·中断机制.md",
    "11_AndesTech/WDT200 看门狗.md": "30_Systems/Embedded/watchdog/WDT200 看门狗.md",
    "11_AndesTech/ATCWDT200_spec精读.md": "30_Systems/Embedded/watchdog/ATCWDT200_spec精读.md",
    "26_Tech/硅光芯片.md": "40_Hardware/硅光芯片.md",
    "20_Programming/markdown语法.md": "50_Engineering/Dev_Tools/Markdown·语法.md",
    "90_System/Obsidian User Notes.md": "50_Engineering/Dev_Tools/Obsidian·使用笔记.md",
    "任务.md": "90_System/任务清单.md",
    "笔记索引.base": "90_System/笔记索引.base",
    "80_Periodic/工作日志/2026-12-08·工作日志.md": "80_Periodic/Daily/2026-12-08.md",
    "80_Periodic/工作汇报/2026-12-07·周报.md": "80_Periodic/Reports/2026-W50·周报.md",
    "80_Periodic/Daily/2025-10-22.md": "99_Archive/Periodic/Daily/2025-10-22.md",
    "80_Periodic/Daily/2026-07-27.md": "99_Archive/Periodic/Daily/2026-07-27.md",
    "90_System/笔记系统重构方案·草案.md": "99_Archive/System/笔记系统重构方案·草案.md",
    "90_System/笔记工作流.md": "99_Archive/System/笔记工作流.md",
    "90_System/Dashboard·旧版备份·2026-12-08T08-50-12-922Z.md": "99_Archive/System/Dashboard·旧版备份·2026-12-08.md",
    "assets/附件管理.md": "99_Archive/System/附件管理.md",
}
DELETE = {
    "90_System/Templates/Template for daily notes.md",
    "90_System/Templates/Template for MOC.md",
    "90_System/Templates/Template for notes.md",
    "90_System/Templates/Template for project notes.md",
    "90_System/Templates/template for quick notes.md",
    "90_System/Templates/Template for weekly review.md",
}

TOPIC_BY_DIR = [
    ("20_Programming/C/", "topic/programming/c"),
    ("20_Programming/Python/", "topic/programming/python"),
    ("20_Programming/Shell/", "topic/programming/shell"),
    ("20_Programming/", "topic/programming"),
    ("30_Systems/RISC-V/", "topic/risc-v"),
    ("30_Systems/Computer_Architecture/", "topic/computer-architecture"),
    ("30_Systems/Operating_Systems/", "topic/operating-systems"),
    ("30_Systems/Embedded/watchdog/", "topic/watchdog"),
    ("30_Systems/Embedded/", "topic/embedded"),
    ("30_Systems/", "topic/computer-systems"),
    ("40_Hardware/PCIe/", "topic/pcie"),
    ("40_Hardware/SerDes/", "topic/serdes"),
    ("40_Hardware/Digital_Design/", "topic/digital-design"),
    ("40_Hardware/Verification/", "topic/verification"),
    ("40_Hardware/", "topic/hardware"),
    ("50_Engineering/Toolchain/", "topic/toolchain"),
    ("50_Engineering/Build_Systems/", "topic/build-systems"),
    ("50_Engineering/Dev_Tools/", "topic/development-tools"),
    ("60_Personal/", "topic/personal-development"),
]
TAG_RENAME = {
    "topic/tools": "topic/development-tools",
    "spec/gen5": "topic/pcie/gen5",
    "spec/gen6": "topic/pcie/gen6",
    "spec/andesWDT": "topic/andes",
    "spec/andesN25f": "topic/andes",
}
PROJECT_NAMES = {"dragon": "Dragon", "songshan": "Songshan", "taishan": "Taishan"}
TYPE_MAP = {"knowledge": "knowledge", "reference": "reference", "moc": "moc", "guide": "reference",
            "inbox": "inbox", "daily": "daily", "weekly": "report", "dashboard": "dashboard", "project": "knowledge"}
KEY_ORDER = ["type", "status", "project", "start", "due", "end", "period", "created", "updated", "date", "aliases", "tags", "task"]


def rel(path):
    return os.path.relpath(path, ROOT).replace(os.sep, "/")


def all_files():
    out = []
    for root, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if not (rel(os.path.join(root, d)) in SKIP_DIRS)]
        for f in files:
            out.append(rel(os.path.join(root, f)))
    return sorted(out)


def rename_base(name):
    n = name.replace(" - ", "·").replace("・", "·").replace("•", "·")
    n = re.sub(r"\s*·\s*", "·", n)
    n = n.replace("C 标准库·", "C标准库·").replace("RISCV·", "RISC-V·")
    return n


def new_path(old):
    if old in FILE_MAP:
        return FILE_MAP[old]
    path = old
    is_asset = path.startswith("assets/")
    inner = path[len("assets/"):] if is_asset else path
    for a, b in DIR_MAP:
        if inner.startswith(a):
            inner = b + inner[len(a):]
            break
    path = ("assets/" + inner) if is_asset else inner
    folder, base = os.path.split(path)
    stem, ext = os.path.splitext(base)
    if ext == ".md" and not path.startswith("99_Archive/") and not path.startswith("80_Periodic/"):
        stem = rename_base(stem)
    return (folder + "/" if folder else "") + stem + ext


def git_first_dates():
    out = subprocess.run(["git", "log", "--diff-filter=A", "--format=@%ad", "--date=short", "--name-only", "--reverse"],
                         cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout
    dates, current = {}, None
    for line in out.splitlines():
        if line.startswith("@"):
            current = line[1:]
        elif line.strip():
            name = line.strip().strip('"')
            dates.setdefault(name, current)
    return dates


# ---------------------------------------------------------------- 链接解析

class Resolver:
    def __init__(self, files):
        self.files = files
        self.by_name = {}
        for f in files:
            base = os.path.basename(f)
            keys = {base.lower()}
            if base.endswith(".md"):
                keys.add(base[:-3].lower())
            for k in keys:
                self.by_name.setdefault(k, []).append(f)
        self.lower = {f.lower(): f for f in files}

    def resolve(self, linkpath, source):
        lp = linkpath.strip()
        if not lp:
            return None
        lp_l = lp.lower().lstrip("/")
        for cand in (lp_l, lp_l + ".md"):
            if cand in self.lower:
                return self.lower[cand]
        if "/" in lp_l:
            hits = [f for f in self.files if f.lower().endswith("/" + lp_l) or f.lower().endswith("/" + lp_l + ".md")]
        else:
            hits = self.by_name.get(lp_l, [])
        if not hits:
            return None
        src_dir = os.path.dirname(source)
        same = [h for h in hits if os.path.dirname(h) == src_dir]
        if same:
            return same[0]
        return sorted(hits, key=lambda h: (h.count("/"), h))[0]


def link_text(target, all_new):
    base = os.path.basename(target)
    stem = base[:-3] if base.endswith(".md") else base
    same = [f for f in all_new if os.path.basename(f).lower() == base.lower()]
    if len(same) <= 1:
        return stem
    return target[:-3] if target.endswith(".md") else target


WIKI = re.compile(r"(!?)\[\[([^\[\]\n]+?)\]\]")


def split_link(inner):
    alias = None
    if "|" in inner:
        inner, alias = inner.split("|", 1)
    sub = ""
    m = re.search(r"#", inner)
    if m:
        inner, sub = inner[:m.start()], inner[m.start():]
    return inner, sub, alias


def rewrite_links(text, source_old, resolver, mapping, all_new, is_canvas=False, stats=None):
    def fix(segment):
        def repl(m):
            bang, inner = m.group(1), m.group(2)
            path, sub, alias = split_link(inner.replace("\\|", "|") if is_canvas or "\\|" in inner else inner)
            escaped = "\\|" in inner
            if not path.strip():
                return m.group(0)
            target = resolver.resolve(path, source_old)
            if target is None:
                if stats is not None:
                    stats["unresolved"].append((source_old, path))
                return m.group(0)
            dest = mapping.get(target, target)
            if dest == target and "/" not in path:
                return m.group(0)
            new_lp = link_text(dest, all_new)
            if new_lp == path.strip():
                return m.group(0)
            out = new_lp + sub + (("\\|" if escaped else "|") + alias if alias is not None else "")
            if stats is not None:
                stats["rewritten"] += 1
            return bang + "[[" + out + "]]"
        return WIKI.sub(repl, segment)

    if is_canvas:
        return fix(text)
    out, buf, fence = [], [], None

    def flush():
        if buf:
            out.extend(fix_inline(fix, "\n".join(buf)).split("\n"))
            buf.clear()

    for line in text.split("\n"):
        mark = re.match(r"^\s{0,3}(`{3,}|~{3,})", line)
        if fence is None:
            if mark:
                flush()
                fence = mark.group(1)
                out.append(line)
            else:
                buf.append(line)
            continue
        if mark and mark.group(1)[0] == fence[0] and len(mark.group(1)) >= len(fence):
            fence = None
        out.append(line)
    flush()
    return "\n".join(out)


def fix_inline(fix, segment):
    parts = re.split(r"(`[^`\n]*`)", segment)
    return "".join(p if p.startswith("`") and p.endswith("`") and len(p) > 1 else fix(p) for p in parts)


# ---------------------------------------------------------------- frontmatter

FM = re.compile(r"\A---\r?\n(.*?)\r?\n---[ \t]*(\r?\n|\Z)", re.S)


def parse_fm(text):
    m = FM.match(text)
    if not m:
        return None, text
    keys, order, cur = {}, [], None
    for line in m.group(1).split("\n"):
        line = line.rstrip("\r")
        km = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if km:
            cur = km.group(1)
            order.append(cur)
            val = km.group(2)
            keys[cur] = {"scalar": val, "list": []}
        elif cur and re.match(r"^\s+-\s*(.*)$", line):
            keys[cur]["list"].append(re.match(r"^\s+-\s*(.*)$", line).group(1))
        elif cur and line.strip():
            keys[cur]["scalar"] += "\n" + line
    return {"keys": keys, "order": order}, text[m.end():]


def list_value(entry):
    if entry is None:
        return []
    items = [x for x in entry["list"] if x.strip()]
    s = entry["scalar"].strip()
    if s.startswith("[") and s.endswith("]"):
        items += [x.strip().strip("'\"") for x in s[1:-1].split(",") if x.strip()]
    elif s:
        items.append(s)
    return items


def dump_fm(fm):
    keys, order = fm["keys"], fm["order"]
    ordered = [k for k in KEY_ORDER if k in keys] + [k for k in order if k not in KEY_ORDER]
    lines = []
    for k in ordered:
        e = keys[k]
        if e["list"]:
            lines.append(k + ":" + ((" " + e["scalar"]) if e["scalar"].strip() else ""))
            lines += ["  - " + x for x in e["list"]]
        else:
            lines.append(k + ":" + ((" " + e["scalar"]) if e["scalar"] != "" else ""))
    return "---\n" + "\n".join(lines) + "\n---\n"


def migrate_fm(text, new, created_guess):
    if new.startswith(("90_System/Templates/",)) or not new.endswith(".md"):
        return text
    fm, body = parse_fm(text)
    archive = new.startswith("99_Archive/")
    if fm is None:
        if archive or new in ("Dashboard.md",) or new.startswith(("80_Periodic/", "90_System/", "10_Work/任务/")):
            return text
        fm = {"keys": {}, "order": []}
        body = text
    keys = fm["keys"]
    tags = list_value(keys.get("tags"))
    new_tags, typ, project = [], None, None
    for t in tags:
        t = t.lstrip("#")
        if t.startswith("type/"):
            typ = TYPE_MAP.get(t[5:], t[5:])
            if t == "type/project" and ("项目主页" in new):
                typ = "moc"
        elif t.startswith("project/"):
            project = PROJECT_NAMES.get(t[8:].lower(), t[8:])
        else:
            t = TAG_RENAME.get(t, t)
            if t not in new_tags:
                new_tags.append(t)
    existing_type = keys.get("type", {}).get("scalar", "").strip() if "type" in keys else ""
    if not existing_type:
        if typ is None and not archive:
            typ = "inbox" if new.startswith("00_Inbox/") else "knowledge"
        if typ:
            keys["type"] = {"scalar": typ, "list": []}
    m = re.match(r"^10_Work/([^/]+)/", new)
    if m and m.group(1) != "任务" and not project:
        project = m.group(1)
    if project and "project" not in keys:
        keys["project"] = {"scalar": project, "list": []}
    if not archive and not any(t.startswith("topic/") for t in new_tags) and not new.startswith(("10_Work/", "00_Inbox/", "70_Resources/")):
        for prefix, topic in TOPIC_BY_DIR:
            if new.startswith(prefix):
                new_tags.append(topic)
                break
    if new_tags:
        keys["tags"] = {"scalar": "", "list": new_tags}
    elif "tags" in keys:
        del keys["tags"]
        fm["order"].remove("tags")
    if "created" not in keys and not archive and created_guess and keys.get("type", {}).get("scalar") not in ("daily", "report"):
        keys["created"] = {"scalar": created_guess, "list": []}
    if "aliases" in keys and not list_value(keys["aliases"]):
        del keys["aliases"]
        fm["order"].remove("aliases")
    return dump_fm(fm) + body


# ---------------------------------------------------------------- main

def main():
    files = all_files()
    mapping = {f: new_path(f) for f in files if f not in DELETE}
    news = list(mapping.values())
    dup = {n for n in news if news.count(n) > 1}
    if dup:
        sys.exit("目标路径冲突：" + ", ".join(sorted(dup)))
    resolver = Resolver(files)
    dates = git_first_dates()
    stats = {"rewritten": 0, "unresolved": []}
    moved = [(o, n) for o, n in mapping.items() if o != n]
    print("移动/改名 %d 个文件，删除 %d 个" % (len(moved), len(DELETE)))
    for o, n in moved:
        print("  %s -> %s" % (o, n))
    outputs = {}
    for old, new in mapping.items():
        ext = os.path.splitext(old)[1].lower()
        if ext not in TEXT_EXT:
            continue
        with open(os.path.join(ROOT, old), encoding="utf-8", newline="") as fh:
            raw = fh.read()
        crlf = "\r\n" in raw
        text = raw.replace("\r\n", "\n")
        text2 = rewrite_links(text, old, resolver, mapping, news, is_canvas=(ext == ".canvas"), stats=stats)
        if ext == ".md":
            text2 = migrate_fm(text2, new, dates.get(old))
        if crlf:
            text2 = text2.replace("\n", "\r\n")
        if text2 != raw or old != new:
            outputs[old] = (new, text2)
    print("改写链接 %d 处；无法解析（迁移前就断开）%d 处" % (stats["rewritten"], len(stats["unresolved"])))
    for s, p in stats["unresolved"]:
        print("  [断链-原有] %s -> %s" % (s, p))
    if DRY:
        return
    for old in DELETE:
        os.remove(os.path.join(ROOT, old))
    for old, (new, text) in outputs.items():
        dst = os.path.join(ROOT, new)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "w", encoding="utf-8", newline="") as fh:
            fh.write(text)
        if old != new:
            os.remove(os.path.join(ROOT, old))
    for old, new in moved:
        if os.path.splitext(old)[1].lower() in TEXT_EXT:
            continue
        dst = os.path.join(ROOT, new)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        os.replace(os.path.join(ROOT, old), dst)
    for root, dirs, fs in os.walk(ROOT, topdown=False):
        r = rel(root)
        if r == "." or r.split("/")[0] in SKIP_DIRS or r == "00_Inbox":
            continue
        if not os.listdir(root):
            os.rmdir(root)
            print("  删除空目录 " + r)


if __name__ == "__main__":
    main()
