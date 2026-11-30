#!/usr/bin/env python3
"""Flatten hard-wrapped markdown prose to one line per paragraph.

Usage:
    python3 unwrap_markdown.py FILE.md          # rewrite in place
    python3 unwrap_markdown.py FILE.md --check  # only verify, no write

Why a script: doing this by hand or with a naive joiner silently breaks three
things at once.

1. Frontmatter. `name:`, `version:` etc. do not start with `#`, `-` or `>`, so a
   naive joiner merges the whole YAML block into one line. The block is copied
   out verbatim here.
2. CJK. Joining two lines with a space is right for English and wrong for
   Chinese: it leaves "文件权 限" in the middle of a word. Join without a space
   only when both boundary characters are CJK.
3. Indentation. Continuation lines are usually indented, so `line[0]` is a
   space and every check against the first real character fails. Strip first,
   decide on the stripped character, then append it stripped.

Fenced code blocks, tables, headings, blockquotes and list items each keep
starting a new block; only their continuation lines are joined.
"""
import sys

BLOCK_PREFIXES = ("#", "|", ">", "- ", "* ", "+ ")

def starts_block(text: str) -> bool:
    if text.startswith(BLOCK_PREFIXES):
        return True
    head = text.split(". ", 1)[0]
    return head.isdigit() and len(head) <= 2 and ". " in text

def is_cjk(ch: str) -> bool:
    return bool(ch) and ord(ch) > 0x2000

def flatten(lines):
    out, buf, fence = [], None, False

    def flush():
        nonlocal buf
        if buf is not None:
            out.append(buf)
            buf = None

    for raw in lines:
        stripped = raw.rstrip()
        if stripped.strip().startswith("```"):
            flush()
            out.append(stripped)
            fence = not fence
            continue
        if fence:
            out.append(raw)
            continue
        if not stripped.strip():
            flush()
            out.append("")
            continue
        text = stripped.lstrip()
        if starts_block(text):
            flush()
            buf = stripped if stripped.startswith("#") else text
        elif buf is None:
            buf = text
        else:
            joiner = "" if is_cjk(buf[-1]) and is_cjk(text[0]) else " "
            buf = buf + joiner + text
    flush()

    collapsed = []
    for line in out:
        if line == "" and collapsed and collapsed[-1] == "":
            continue
        collapsed.append(line)
    return collapsed

def split_frontmatter(lines):
    if lines and lines[0].strip() == "---":
        for idx in range(1, len(lines)):
            if lines[idx].strip() == "---":
                return lines[: idx + 1], lines[idx + 1 :]
    return [], lines

def content_signature(lines):
    return "".join(line.split() for line in lines)

def main():
    path = sys.argv[1]
    check_only = "--check" in sys.argv[2:]
    original = open(path, encoding="utf-8").read().split("\n")
    front, body = split_frontmatter(original)
    result = front + ([""] if front and body and body[0].strip() else []) + flatten(body)
    text = "\n".join(result).rstrip("\n") + "\n"

    before, after = content_signature(original), content_signature(text.split("\n"))
    if before != after:
        print("CONTENT CHANGED - do not write; inspect the joiner and the frontmatter split")
        return 1
    if not check_only:
        open(path, "w", encoding="utf-8").write(text)
    print(f"{'verified' if check_only else 'rewrote'}: {len(original)} -> {len(text.split(chr(10)))} lines")
    return 0

if __name__ == "__main__":
    sys.exit(main())
