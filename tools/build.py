"""Rebuild from the pinned local copies. No network or third-party packages."""
import argparse
from collections import Counter
from contextlib import closing, ExitStack
import csv
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile

from dictionary import ROOT, PRIMARY, OPTIONAL, HAN, RESERVED, spaces, key, readonly

SRC = ROOT / "sources"
CATEGORIES = {0: "通用", 1: "画师", 3: "作品", 4: "角色", 5: "元标签"}
URL = "https://docs.novelai.net/en/image/"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def table(path, sep=","):
    with path.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f, delimiter=sep):
            check(None not in r and None not in r.values(), (path, r))
            yield r


def unique(rows):
    items = {}
    for r in rows:
        check(r["tag"] not in items, r["tag"])
        items[r["tag"]] = r
    return items


def sources():
    for r in json.loads((SRC / "manifest.json").read_bytes())["files"]:
        check(digest(ROOT / r["file"]) == r["sha256"], r["file"])
    with closing(readonly(SRC / "ffdkj/tag.sqlite")) as db:
        check(db.execute("PRAGMA integrity_check").fetchone() == ("ok",), "ffdkj")
        ff = {t: (k, z, n) for t, k, z, n in db.execute(
            "SELECT name, category, cn_name, post_count FROM tags")}
    am = unique(r for p in sorted((SRC / "amenorira/tags").glob("*.csv")) for r in table(p))
    lf = unique(json.loads((SRC / "lfn/zh_translations.json").read_bytes())["entries"])
    docs = unique(table(SRC / "local/novelai.tsv", "\t"))
    edits = unique(table(SRC / "local/edits.tsv", "\t"))
    tags = set(ff).union(am, lf, docs)
    check(not edits.keys() - tags, edits.keys() - tags)
    check((len(ff), len(am), len(lf)) == (343807, 100708, 517), "unrecognized snapshots")
    legacy = {}
    with (SRC / "aliases/danbooru_e621_merged.csv").open(encoding="utf-8-sig", newline="") as f:
        for t, k, _, al in csv.reader(f):
            if al and t in ff and int(k) == ff[t][0]:
                legacy[t] = al.split(",")
    print("核心原始键", len(tags), flush=True)

    def order(t):
        if t in ff:
            cat, _, posts = ff[t]
            return (0, 4, 3, 5, 1).index(cat), -posts, t
        return 5, 0, t

    def rows():
        for t in sorted(tags, key=order):
            a, l, d, e = (s.get(t, {}) for s in (am, lf, docs, edits))
            cat, z, posts = ff.get(t, (int(a.get("category", -1)), "", int(a.get("count", 0))))
            # Keep both translations. A different category can indicate an ambiguous name.
            conflict = bool(a and cat != int(a["category"]))
            choices = [("本地校订", e.get("zh")), ("文档整理", d.get("zh"))]
            if conflict:
                choices.extend([("ffdkj", z), ("amenorira", a.get("zh"))])
            else:
                choices.extend([("amenorira", a.get("zh")), ("ffdkj", z)])
            choices.append(("LFN", l.get("zhCn")))
            choices = [(s, v.strip()) for s, v in choices if v and v.strip()]
            source, zh = next(((s, v) for s, v in choices if HAN.search(v)), choices[0])
            category = CATEGORIES.get(cat, "NAI" if d else "补充短语")
            prompt = d.get("prompt", spaces(t))
            note = a.get("notes", "") if not conflict else "分类有分歧，采用 ffdkj。"
            if t == "extra":
                note = "单独作为标签可指配角。修饰其他词时有“额外的”之意。"
            if t in {"badhandv4", "bad_hands_v4", "easynegative"}:
                note = "其他绘图工具使用的嵌入名称，仅供辨认。"
            if cat == 1 and not d:
                prompt = t  # Artist signatures can contain meaningful underscores.
            if RESERVED.search(prompt):
                note = "原名含提示词分隔符或权重符号，请先核实写法。" + note
                prompt = ""
            synonyms = [(s, v) for s, v in choices if v != zh and
                        not (s == "LFN" and t == "fewer_digits_on_hand")]
            synonyms.extend(("本地检索", x) for x in e.get("search", "").split("|") if x)
            if not conflict:
                synonyms.extend(("amenorira", x) for x in a.get("aliases", "").split("|") if x)
            synonyms.extend(("旧别名", x) for x in legacy.get(t, ()) if x not in tags)
            yield t, prompt, zh, category, posts, source, note, d, synonyms
    return tags, rows()


def extra_rows(known):
    home = OPTIONAL.parent
    info = json.loads((home / "manifest.json").read_bytes())
    path = home / info["url"].rsplit("/", 1)[1]
    check(digest(path) == info["sha256"], "langbai gzip")
    with closing(readonly(PRIMARY)) as db:
        untranslated = {t for t, in db.execute("SELECT tag FROM entries WHERE has_han=0")}
    with tempfile.TemporaryDirectory(dir=home) as folder:
        raw = Path(folder) / "original.sqlite"
        raw.write_bytes(gzip.decompress(path.read_bytes()))
        check(digest(raw) == info["unpacked_sha256"], "langbai sqlite")
        with closing(readonly(raw)) as db:
            check(db.execute("PRAGMA quick_check").fetchone() == ("ok",), "langbai")
            check(db.execute("SELECT count(*) FROM terms").fetchone() == (510583,), "langbai rows")
            for t, z, cat, n in db.execute(
                    "SELECT tag,translated,category,count FROM terms ORDER BY category,count DESC,tag"):
                if t not in known or (t in untranslated and HAN.search(z)):
                    p = spaces(t)
                    note = "补充核心库原名的译文。" if t in known else ""
                    if RESERVED.search(p):
                        p, note = "", "原名含提示词分隔符或权重符号，请先核实写法。"
                    yield t, p, z.strip(), CATEGORIES[cat], n, "Langbai", note, {}, []


def safe(x):
    # Preserve the lossless version in SQLite. Neutralize spreadsheet formulas in CSV.
    if isinstance(x, str) and x.lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠")):
        return "'" + x
    return x


def writer(stack, path, fields):
    out = csv.writer(stack.enter_context(path.open("w", encoding="utf-8-sig", newline="")))
    out.writerow(fields)
    return lambda row: out.writerow([safe(x) for x in row])


SCHEMA = """
CREATE TABLE entries(
    id INTEGER PRIMARY KEY, tag TEXT UNIQUE NOT NULL, prompt TEXT NOT NULL,
    zh TEXT NOT NULL, category TEXT NOT NULL, posts INTEGER NOT NULL,
    zh_source TEXT NOT NULL, note TEXT NOT NULL, nai_group TEXT NOT NULL,
    models TEXT NOT NULL, usage TEXT NOT NULL, doc TEXT NOT NULL,
    has_han INTEGER NOT NULL CHECK(has_han IN (0,1)),
    name_han INTEGER NOT NULL CHECK(name_han IN (0,1))
);
CREATE TABLE terms(
    term TEXT NOT NULL, entry_id INTEGER NOT NULL REFERENCES entries(id),
    kind INTEGER NOT NULL, variant TEXT NOT NULL, source TEXT NOT NULL
);
"""


def build(path, rows, existing=None):
    main = path == PRIMARY
    path.parent.mkdir(exist_ok=True)
    n = Counter()
    categories, chinese = Counter(), Counter()
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        folder = Path(tmp)
        with ExitStack() as stack:
            export = writer(stack, folder / ("中英对照.csv" if main else "补充对照.csv"),
                            ["中文或专名", "英文写法", "分类", "原始标签", "其他译名和检索词",
                             "释义", "使用提示", "版本说明", "译名来源", "来源帖子数", "汉字位置"])
            if main:
                selections = {}
                nai = writer(stack, folder / "NovelAI专项.csv",
                             ["分组", "中文", "NovelAI 写法", "原始标签", "版本说明", "用法", "官方参考"])
            db = stack.enter_context(closing(sqlite3.connect(folder / path.name)))
            db.executescript(SCHEMA)
            if not main:
                db.execute("CREATE TABLE extra_zh(tag TEXT PRIMARY KEY, zh TEXT, term TEXT, name_han INTEGER)")
                db.execute("CREATE INDEX translation_text ON extra_zh(term)")
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA cache_size=-65536")
            for tag, prompt, zh, cat, posts, src, note, doc, alt in rows:
                check(tag and zh and posts >= 0 and not RESERVED.search(prompt), (tag, zh, posts, prompt))
                han = int(bool(HAN.search(zh)))
                name_han = int(bool(HAN.search(zh.split("（", 1)[0].split("(", 1)[0])))
                position = "主名" if name_han else "首个括号起"
                if existing is not None and tag in existing:
                    check(han, tag)
                    db.execute("INSERT INTO extra_zh VALUES(?,?,?,?)", (tag, zh, key(zh), name_han))
                    export([zh, prompt, cat, tag, "", note, "", "", src, posts or "", position])
                    n.update(extra_zh=1, extra_name_han=name_han)
                    continue
                i = n["entries"] + 1
                group, models, usage = (doc.get(k, "") for k in ("group", "models", "usage"))
                url = URL + doc["doc"] + "/" if doc else ""
                db.execute("INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                           (i, tag, prompt, zh, cat, posts, src, note, group, models, usage, url, han, name_han))
                # Kind 0: raw/English, 1: display name, 2: alias or alternative, 3: legacy alias.
                terms = {}
                for value, kind, source in [(tag, 0, ""), (prompt, 0, ""), (zh, 1, src)] + [
                        (v, 3 if s == "旧别名" else 2, s) for s, v in alt]:
                    k = key(value)
                    if k and k not in terms:
                        terms[k] = (k, i, kind, value, source)
                db.executemany("INSERT INTO terms VALUES(?,?,?,?,?)", terms.values())
                aliases = [v for _, _, k, v, _ in terms.values() if k >= 2]
                if han:
                    export([zh, prompt, cat, tag, "、".join(aliases), note, usage, models, src, posts or "", position])
                if doc:
                    selections[tag] = [group, zh, prompt, tag, models, usage, url]
                n.update(entries=1, with_han=han, aliases=len(aliases), notes=int(bool(note)),
                         novelai=int(bool(doc)), held_back=int(not prompt), name_han=name_han)
                categories[cat] += 1
                chinese[cat] += han
            if main:
                for spec in table(SRC / "local/novelai.tsv", "\t"):
                    nai(selections[spec["tag"]])
            db.executescript("""
                CREATE UNIQUE INDEX search_key ON terms(term, entry_id);
                CREATE INDEX aliases_by_id ON terms(entry_id) WHERE kind >= 2;
                ANALYZE;
            """)
            check(db.execute("PRAGMA integrity_check").fetchone() == ("ok",), "integrity")
            check(db.execute("PRAGMA foreign_key_check").fetchone() is None, "foreign keys")
        data = dict(n, by_category=dict(categories), han_by_category=dict(chinese))
        data["sha256"] = {p.name: digest(p) for p in sorted(folder.iterdir())}
        (folder / "stats.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf-8")
        for p in folder.iterdir():
            p.replace(path.parent / p.name)
        print(path.name, data, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--core-only", action="store_true", help="skip the optional local supplement")
    args = parser.parse_args()
    known, rows = sources()
    build(PRIMARY, rows)
    if not args.core_only and (OPTIONAL.parent / "manifest.json").is_file():
        build(OPTIONAL, extra_rows(known), existing=known)
