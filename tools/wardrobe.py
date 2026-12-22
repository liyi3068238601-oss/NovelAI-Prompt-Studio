"""Read the pinned wardrobe Markdown template without rewriting its prompts."""
import re


def parse_wardrobe(raw: bytes) -> dict:
    """Return the source sections with inclusive, one-based Markdown line numbers."""
    lines = raw.decode("utf-8-sig").splitlines(keepends=True)
    pos = 0

    def peek():
        nonlocal pos
        while pos < len(lines) and not lines[pos].strip():
            pos += 1
        return lines[pos].rstrip("\r\n") if pos < len(lines) else ""

    def read(pattern, field):
        nonlocal pos
        match = re.fullmatch(pattern, peek())
        if not match or any(not value.strip() for value in match.groups()):
            raise ValueError(f"衣服提示词第 {pos + 1} 行缺少或无法识别{field}")
        pos += 1
        return match.groups()

    def expect(text):
        read(re.escape(text), text)

    def code_block():
        nonlocal pos
        expect("```")
        first = pos
        while pos < len(lines) and not lines[pos].startswith("```"):
            pos += 1
        prompt = "".join(lines[first:pos]).strip("\r\n")
        expect("```")
        if not prompt.strip():
            raise ValueError(f"衣服提示词第 {first + 1} 行代码块为空")
        return prompt

    title, = read(r"# (.+)", "文档标题")
    read(r"> (.+)", "引言")
    first = pos - 1
    while peek().startswith("> "):
        read(r"> (.+)", "引言")
    intro = "".join(lines[first:pos]).rstrip("\r\n")

    common_title, = read(r"## (通用画质 / 画师标签)", "通用标签标题")
    start = pos
    common_prompt = code_block()
    common = dict(title=common_title, prompt=common_prompt, start=start, end=pos)
    outfits = []
    while peek():
        expect("---")
        number, name = read(r"## ([1-9][0-9]*)\. (.+)", "套装编号和标题")
        start = pos
        if int(number) != len(outfits) + 1:
            raise ValueError(f"衣服提示词第 {start} 行套装编号不连续")
        parts = re.split("[:：]", name, maxsplit=1)
        category = parts[0].strip() if len(parts) == 2 and parts[1].strip() else ""
        description = ""
        if not peek().startswith("|"):
            description, = read(r"([^#`*>|].*)", "套装说明")
        expect("| 槽位 | 单品 | tags |")
        expect("|---|---|---|")
        items = []
        while peek().startswith("|"):
            slot, label, prompt = read(r"\| ([^|]+) \| ([^|]+) \| `([^`]+)` \|", "单品行")
            items.append(dict(slot=slot, name=label, prompt=prompt, line=pos))
        if not items:
            raise ValueError(f"衣服提示词第 {start} 行套装无单品")
        expect("**合并提示词（直接复制）**")
        merged = code_block()
        if merged != ", ".join(item["prompt"] for item in items):
            raise ValueError(f"衣服提示词第 {start}–{pos} 行合并提示词与单品不符")
        outfits.append(dict(number=int(number), title=name, category=category,
                            description=description, prompt=merged, start=start,
                            end=pos, items=items))

    count = sum(len(outfit["items"]) for outfit in outfits)
    if (len(outfits), count) != (32, 154):
        raise ValueError(f"衣服提示词应有 32 套、154 件，实际 {len(outfits)} 套、{count} 件")
    return dict(title=title, intro=intro, common=common, outfits=outfits)
