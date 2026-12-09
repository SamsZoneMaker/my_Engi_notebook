"""断链检查：python 90_System/scripts/check_links.py
扫描全部 .md / .canvas 中代码块以外的 [[ ]] 与 ![[ ]]，报告无法解析的链接。
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from migrate_20261209 import ROOT, all_files, Resolver, WIKI, split_link, fix_inline  # noqa: E402


def links_outside_code(text):
    found, fence = [], None
    buf = []
    for line in text.split("\n"):
        mk = re.match(r"^\s{0,3}(`{3,}|~{3,})", line)
        if fence is None:
            if mk:
                fence = mk.group(1)
            else:
                buf.append(line)
            continue
        if mk and mk.group(1)[0] == fence[0] and len(mk.group(1)) >= len(fence):
            fence = None
    segment = "\n".join(buf)
    for part in re.split(r"(`[^`\n]*`)", segment):
        if part.startswith("`") and part.endswith("`") and len(part) > 1:
            continue
        found += [m.group(2) for m in WIKI.finditer(part)]
    return found


def main():
    files = all_files()
    resolver = Resolver(files)
    broken = []
    total = 0
    for f in files:
        ext = os.path.splitext(f)[1]
        if ext not in (".md", ".canvas"):
            continue
        text = open(os.path.join(ROOT, f), encoding="utf-8").read()
        inners = [m.group(2) for m in WIKI.finditer(text)] if ext == ".canvas" else links_outside_code(text)
        for inner in inners:
            path, _, _ = split_link(inner.replace("\\|", "|"))
            if not path.strip():
                continue
            total += 1
            if resolver.resolve(path, f) is None:
                broken.append((f, path))
    archive = [b for b in broken if b[0].startswith("99_Archive/")]
    live = [b for b in broken if not b[0].startswith("99_Archive/")]
    print("链接总数 %d；断链 %d（其中 99_Archive 内 %d）" % (total, len(broken), len(archive)))
    for f, p in live + archive:
        print("  %s -> %s" % (f, p))


if __name__ == "__main__":
    main()
