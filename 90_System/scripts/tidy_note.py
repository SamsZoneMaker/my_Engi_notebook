"""笔记排版整理（只改格式，不改内容）：
- 删除旧模板残留：空的「核心内容/示例与实践/问题与思考/相关笔记 Relation/来源 Reference」小节、
  「用一两句话写下…」「正文直接使用…」占位句
- 若正文用 H1 当章节，整体降一级，让标题从 H2 开始
- 代码块外连续 3 个以上空行压成 1 个
用法：python tidy_note.py <笔记路径>...
"""
import re
import sys

RESIDUE = {"核心内容", "示例与实践", "问题与思考", "相关笔记 Relation", "来源 Reference", "相关笔记", "来源"}
PLACEHOLDER = re.compile(r"^(> )?(用一两句话写下这篇笔记最重要的结论。|正文直接使用能够说明实际内容的标题.*)$")


def split_fm(text):
    m = re.match(r"\A---\n.*?\n---\n", text, re.S)
    return (m.group(0), text[m.end():]) if m else ("", text)


def tidy(text):
    fm, body = split_fm(text)
    lines = body.split("\n")
    fence = None
    in_code = []
    for line in lines:
        mk = re.match(r"^\s{0,3}(`{3,}|~{3,})", line)
        if fence is None and mk:
            fence = mk.group(1)
            in_code.append(True)
            continue
        if fence is not None:
            if mk and mk.group(1)[0] == fence[0] and len(mk.group(1)) >= len(fence):
                fence = None
            in_code.append(True)
            continue
        in_code.append(False)
    has_h1 = any(not c and re.match(r"^# \S", l) for l, c in zip(lines, in_code))

    # 1. 删除占位句和空的残留小节
    out = []
    i = 0
    while i < len(lines):
        line, code = lines[i], in_code[i]
        if not code and PLACEHOLDER.match(line.strip()):
            i += 1
            continue
        h = re.match(r"^(#{1,6})\s+(.*?)\s*$", line) if not code else None
        if h and h.group(2) in RESIDUE:
            j = i + 1
            while j < len(lines) and not (not in_code[j] and re.match(r"^#{1,6}\s", lines[j])):
                j += 1
            content = [l for l in lines[i + 1:j] if l.strip() and l.strip() not in ("- [[ ]]", "-", "---")]
            if not content:
                i = j
                continue
        out.append((line, code))
        i += 1

    # 2. 标题降级
    if has_h1:
        out = [(("#" + l) if (not c and re.match(r"^#{1,5}\s", l)) else l, c) for l, c in out]

    # 3. 压缩空行、去掉「> [!abstract]」后只剩空引用的情况
    result, blank = [], 0
    for l, c in out:
        if not c and not l.strip():
            blank += 1
            if blank > 1:
                continue
        else:
            blank = 0
        result.append(l.rstrip() if not c else l)
    body = "\n".join(result).strip("\n") + "\n"
    body = re.sub(r"\n+---\n*\Z", "\n", body)
    return fm + body


if __name__ == "__main__":
    for path in sys.argv[1:]:
        raw = open(path, encoding="utf-8", newline="").read()
        crlf = "\r\n" in raw
        new = tidy(raw.replace("\r\n", "\n"))
        if crlf:
            new = new.replace("\n", "\r\n")
        if new != raw:
            open(path, "w", encoding="utf-8", newline="").write(new)
            print("tidied", path)
