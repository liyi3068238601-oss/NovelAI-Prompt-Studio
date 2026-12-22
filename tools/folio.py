"""Read the three pinned, personal sources locally. Paragraph positions are one-based."""
from dataclasses import dataclass, replace
from hashlib import file_digest, sha256
from io import BytesIO
import os
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from dictionary import ROOT, HAN

PRIVATE = ROOT / "private"
INPUT = PRIVATE / "来源"
OUTPUT = PRIVATE / "导入"
DB = OUTPUT / "个人资料.sqlite"
CURRENT, LEGACY, CLOTHES = "分册.zip", "旧版.zip", "服装.md"
# Keys are neutral identifiers. Names on disk may include private information.
PINNED = {
    CURRENT: (41778944, "8388d30561981c3672a2d313540fc18503bad4b88c822e48c48ec334117223ed"),
    LEGACY: (1547687, "c94677efce870f456d932b17e632880d309b6ffcd2c87d89f4c765858dfaf59c"),
    CLOTHES: (57060, "f1a6154737bcc555e9da98054d745fa223284e4d44798cdd9ab46f28eaeb2df1"),
}


def require(value, msg):
    if not value:
        raise ValueError(msg)


def verified_files(folder=None):
    """Resolve only the expected sources, on demand, regardless of filenames."""
    wanted = {(Path(alias).suffix, size): alias for alias, (size, _) in PINNED.items()}
    found = {}
    for directory in (INPUT, folder):
        if directory is None or not directory.is_dir():
            continue
        for path in directory.iterdir():
            if path.suffix.lower() not in {".zip", ".md"} or not path.is_file():
                continue
            alias = wanted.get((path.suffix.lower(), path.stat().st_size))
            if not alias or alias in found:
                continue
            with path.open("rb") as stream:
                if file_digest(stream, "sha256").hexdigest() == PINNED[alias][1]:
                    found[alias] = path
        if len(found) == len(PINNED):
            return found
    missing = "、".join(alias for alias in PINNED if alias not in found)
    raise ValueError(f"未找到版本匹配的原件（{missing}）。仅从原件重建时需要将三份文件放在"
                     " private/来源，或用 --source 指定目录。使用整理版词库不需要原件。")


def snapshot(folder=None):
    sources = verified_files(folder)
    for alias, origin in sources.items():
        if origin.parent == INPUT:
            continue
        target = INPUT / origin.name
        require(not target.exists(), f"{alias} 同名文件已存在，未覆盖")
        data = origin.read_bytes()
        require(sha256(data).hexdigest() == PINNED[alias][1], f"{alias} 在复制前已变化")
        INPUT.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as f:
            f.write(data)
        sources[alias] = target
    return sources


def doc_files(sources=None):
    sources = sources or verified_files()
    new, old = sources[CURRENT], sources[LEGACY]
    with ZipFile(new) as z:
        files = [m for m in z.infolist() if not m.is_dir()]
    require(len(files) == 8 and all(m.filename.endswith(".docx") for m in files), "分卷发生变化")
    # Stream the eight verified members to memory. Never unpack archive paths to disk.
    marker = re.search(r"密码[:：]\s*(\d+)", new.stem)
    pwd = os.environ.get("NAI_FOLIO_PASSWORD") or (marker[1] if marker else None)
    require(pwd, "分册已改名，请临时设置本机环境变量 NAI_FOLIO_PASSWORD 再导入。")
    try:
        data = subprocess.run(["tar.exe", "-xOf", str(new), "--passphrase", pwd], check=True,
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=90).stdout
    except (OSError, subprocess.SubprocessError):
        # The default subprocess exception includes all command arguments.
        raise ValueError("读取分册失败，请检查本机 tar.exe 和分册解压口令。") from None
    require(sum(m.file_size for m in files) == len(data), "解包长度不符")
    start = 0
    books = []
    for item in files:
        name = item.filename
        if not item.flag_bits & 2048 and not HAN.search(name):
            name = name.encode("cp437").decode("gb18030")
        short = name.rsplit("/", 1)[-1]
        model = "N4.5" if short.startswith("N4.5") else "N5"
        volume = next((v for v in ("常规", "卷一", "卷二", "卷三", "卷四", "上", "下")
                       if v in short), None)
        require(volume and short.startswith(model), short)
        end = start + item.file_size
        doc = model + "_" + volume
        books.append((doc, CURRENT, doc + ".docx", model, "2026-11-30",
                      volume != "常规", data[start:end]))
        start = end
    ranks = ["常规", "卷一", "卷二", "卷三", "卷四", "上", "下"]
    yield from sorted(books, key=lambda r: (r[3], ranks.index(r[0].split("_")[1])))
    with ZipFile(old) as z:
        name, = z.namelist()
        yield "旧版_2025", LEGACY, "旧版_2025.docx", "N3/N4.5", "2025-10-27", True, z.read(name)


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


@dataclass
class Paragraph:
    number: int
    raw: str
    level: int | None
    size: int | None
    marks: str
    page_ref: str
    bookmarks: tuple
    override: str = ""

    @property
    def text(self):
        return self.raw.strip()


def read_word(chunk):
    def val(container, path):
        node = container.find(path)
        return node.get(W + "val") if node is not None else None

    paragraphs = []
    with ZipFile(BytesIO(chunk)) as doc:
        xml = doc.read("word/document.xml")
    require(b"<!DOCTYPE" not in xml and b"<w:tbl>" not in xml, "文档结构不兼容")
    for _, p in ET.iterparse(BytesIO(xml), events=("end",)):
        if p.tag != W + "p":
            continue
        level = val(p, W + "pPr/" + W + "outlineLvl")
        size = val(p, ".//" + W + "sz")
        parts, refs, colors, bookmarks = [], [], set(), []
        for e in p.iter():
            if e.tag == W + "t":
                parts.append(e.text or "")
            elif e.tag == W + "br":
                parts.append("\f" if e.get(W + "type") == "page" else "\n")
            elif e.tag == W + "cr":
                parts.append("\n")
            elif e.tag == W + "tab" and not e.attrib:
                parts.append("\t")
            elif e.tag == W + "instrText":
                refs.append(e.text or "")
            elif e.tag == W + "bookmarkStart":
                bookmarks.append(e.get(W + "name", ""))
            elif e.tag == W + "highlight":
                colors.add(e.get(W + "val", "none"))
        ref = re.search(r"PAGEREF\s+(\S+)", "".join(refs))
        paragraphs.append(Paragraph(len(paragraphs) + 1, "".join(parts),
                                    int(level) if level in ("0", "1", "2", "3") else None,
                                    int(size) if size else None, ",".join(sorted(colors - {"none"})),
                                    ref[1] if ref else "", tuple(bookmarks)))
        p.clear()
    heads = [p for p in paragraphs if p.level is not None]
    refs = [p.page_ref for p in paragraphs if p.page_ref]
    require(len(heads) == len(refs) and all(r in p.bookmarks for p, r in zip(heads, refs)),
            "目录引用与正文大纲未对齐")
    require(heads[2].text == "编纂者杂项", "前置材料位置改变")
    return paragraphs


# Preserve original paragraphs separately. These rules only classify searchable fields.
PERIOD = re.compile(r"^NAI(4\.5|5|3)时期[:：]?$", re.I)
CHAR = re.compile(r"^(?:char(?:acter)?|chara|c|人物|角色)\s*(\d+(?:-\d+)?)\s*(prompt|uc)?\s*(?:[:：](?!:)|$)", re.I)
TRANSLATION = re.compile(r"^(?:(?:附带)?(?:翻译|译文|中文翻译|中文)\s*[:：]|附带一点翻译$)", re.I)
ORIGINAL = re.compile(r"^原\s*tag\s*[:：]", re.I)
NEGATIVE = re.compile(r"^(?:负面(?:提示词|词|tag)?|原版负面|反向提示词|negative prompt|uc)(?:\s*[:：]|$)", re.I)
CONFIG = re.compile(r"^(?:设置|steps:|sampler:|prompt guidance|undesired content strength|seed:|scale:)", re.I)
INFO = re.compile(r"^(?:ps|注[意释]?|附注|备注|说明|提示)[:：]", re.I)
HTML = re.compile(r"^https?://", re.I)
HEAD = re.compile(r"^(?:主|正面|正向|主提示词|正面提示词|正向提示词|主画面|base prompt|prompt)\s*[:：]", re.I)
EN = re.compile(r"[a-zA-Z]")


def kind(t):
    if ORIGINAL.match(t):
        return "original"
    if TRANSLATION.match(t):
        return "translation"
    if CHAR.match(t):
        return "character_uc" if (CHAR.match(t)[2] or "").lower()=="uc" else "character"
    if NEGATIVE.match(t):
        return "negative"
    if CONFIG.match(t):
        return "settings"
    if HEAD.match(t) or t in ("附带tag", "正面", "主提示词"):
        return "base"
    if INFO.match(t) or HTML.match(t):
        return "note"
    if t in ("bad apple!!!", "Here's johnny!", "Padoru！Padoru！"):
        return "caption"
    if ("对话框" in t and "写着" in t) or re.match(r"^[\u3400-\u9fff]{0,16}text\s*[:：]",t,re.I):
        return "base"
    if not HAN.search(t):
        return "base" if EN.search(t) or "," in t else "note"
    # A title can contain optional prompt snippets in a long Chinese parenthesis.
    if re.match(r"^[^,，:：]{1,40}[【（(]", t) and (t.endswith(("】", "）", ")")) or "【" in t) and len(t) <= 210:
        return "caption"
    if ("::" in t or t.count(",") >= 2 or len(t) > 110 or
            (t.count("，") >= 3 and len(t) > 28) or
            (t.count(",") and len(EN.findall(t)) >= 6)):
        return "base"
    return "caption"


# Reviewed exceptions in these SHA-pinned files. Some parallel translations have
# no label at all, and a few titles contain commas or run into the first prompt.
TRANSLATED = {
    "N4.5_卷四": {6379,6382,6648,6782,6785,6788,6859,7104,7105,*range(7587,7592),
                7868,7871,8229,8232},
    "旧版_2025": {18785,18788},
}
CONTINUATIONS = {
    "N5_常规": {978,980,982,1147},
    "N5_上": {779,780,1145,*range(2531,2535),2668,2669,2670,2933,2937,4111,4112,4113},
    "N5_下": {1260,3111,3113},
}


def split_group(group, doc=""):
    """A blank-delimited source group may contain several caption/prompt pairs."""
    # Keep the source position. A manual break can separate a title from the first
    # prompt, or two independently labelled roles in one physical Word paragraph.
    expanded = []
    for p in group:
        if p.number in TRANSLATED.get(doc,()):
            p = replace(p,override="translation")
        if p.number in CONTINUATIONS.get(doc,()):
            p = replace(p,override="base")
        if doc=="N5_上" and 1042<=p.number<=1051:
            p = replace(p,override="character")
        if doc=="旧版_2025" and p.number in (18423,18429,18435):
            p = replace(p,override="caption")
        if doc=="N4.5_卷四" and p.number==5631:
            require(p.raw[11:].startswith("1girl"),"标题边界变化")
            expanded.append(replace(p,raw=p.raw[:11],override="caption"))
            p = replace(p,raw=p.raw[11:])
        # Keep blank separators with the following nonblank row, or the final row at EOF.
        starts = [m.start() for m in re.finditer(r"\n[^\n]*",p.raw) if m[0].strip()]
        if not p.raw.partition("\n")[0].strip() and starts:
            starts.pop(0)
        for i,j in zip([0,*starts], [*starts,len(p.raw)]):
            line = p.raw[i:j]
            if CHAR.match(line.strip()):
                for part in re.split(r"(?<=[,，])(?=char(?:acter)?\s*\d+\s*[:：])",line,flags=re.I):
                    expanded.append(replace(p,raw=part))
            else:
                expanded.append(replace(p,raw=line))
    group = expanded
    labels = [p.override or kind(p.text) for p in group]
    start = 0
    emitted = False
    translating = False
    for j, (p, part) in enumerate(zip(group, labels)):
        nxt = labels[j + 1] if j + 1 < len(labels) else None
        if (part == "original" and emitted) or (
                part == "caption" and emitted and nxt in ("base", "character", "original")
                and not translating and p.text not in ("负面", "设置", "附带tag")):
            yield group[start:j]
            start, emitted, translating = j, False, False
        if part in ("base", "character", "original"):
            emitted = True
        if part == "translation":
            translating = True
    yield group[start:]


def classify(group):
    """Keep labels, order and literal text. Unknown cases remain viewable as source records."""
    parts = []
    mode = "base"
    for i, p in enumerate(group):
        t, k = p.text, p.override or kind(p.text)
        if len(group) == 1 and k == "caption" and re.match(r"^.{1,48}：[a-zA-Z]", t):
            k = "inline"
        if k == "translation":
            mode = "translation"
        elif k == "original":
            mode, k = "base", "base"
        elif mode == "translation":
            k = "translation"
        elif k in ("negative", "settings"):
            mode = k
        elif k in ("character","character_uc"):
            mode = "base"
        elif k == "caption":
            if not i and len(group) > 1:
                k = "title"
            elif not i:
                k = "note"
            elif i == 1 and parts[0][1] == "title" and len(group) == 2 and not INFO.match(t):
                k = "base"
            else:
                k = "note"
        elif k == "base":
            if HEAD.match(t) or t in ("附带tag", "正面", "主提示词"):
                mode = "base"
            k = mode
        parts.append((p, k))
    return parts


def groups(paras):
    """Yield consecutive source blocks, with section and explicit local model markers."""
    stack, group = [], []
    section_no = 0
    period = ""
    for p in paras:
        marker = PERIOD.fullmatch(p.text) if stack and "画师组" in stack[-1].text else None
        # A blank may precede the translation or the last English line of the original.
        if (not p.text and group and p.number < len(paras)
                and (TRANSLATION.match(paras[p.number].text) or (
                    p.number+1 < len(paras) and kind(paras[p.number].text)=="base"
                    and TRANSLATION.match(paras[p.number+1].text)))
                and any(ORIGINAL.match(row.text) for row in group)
                and not any(TRANSLATION.match(row.text) for row in group[-4:])):
            continue
        if group and (not p.text or p.level is not None or marker or "特别感谢@" in p.text):
            yield tuple(stack), period, group
            group = []
        if p.level is not None:
            section_no += 1
            require(p.level <= len(stack), f"目录跳级，段落 {p.number}")
            stack[p.level:] = [p]
            period = ""
        elif marker:
            period = "N" + marker[1]
        elif (p.text and section_no >= 3 and section_no != 6 and "特别感谢@" not in p.text
              and stack[-1].text != "页尾" and "以下正文" not in p.text):
            group.append(p)
    if group:
        yield tuple(stack), period, group
