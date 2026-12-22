"""Build all three linked layers from verified local inputs, without modifying base data."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import tempfile
import time

from dictionary import key, PRIMARY, OPTIONAL, readonly, HAN
from folio import (PRIVATE, OUTPUT, DB, PINNED, CLOTHES, CHAR, NEGATIVE, ORIGINAL,
                   HEAD, read_word, groups, classify, split_group, doc_files, snapshot, require)
from wardrobe import parse_wardrobe
from quicktag_match import load_links, fingerprint, signature, MATCH

WEB = PRIVATE / "web" / "links.jsonl"
FIELDS = {"base", "character", "character_uc", "role_label", "negative", "settings"}
LABELS = {"character": CHAR, "character_uc": CHAR, "negative": NEGATIVE, "base": re.compile(
    "(?:" + ORIGINAL.pattern + "|" + HEAD.pattern + ")", re.I)}
NUMBERED = re.compile(r"^\s*\d+[，、]\s*")


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def summary_key(parts):
    # Intentionally conservative. Changes to words, weights, punctuation, role labels,
    # order, settings, or line structure remain distinct.
    canonical = []
    for pos, role, label, value in parts:
        if role in FIELDS and (value.strip() or role=="role_label"):
            canonical.append([role, label.strip() if role.startswith("character") or role=="role_label" else "",
                              re.sub(r"[ \t]+", " ", value.strip())])
    return sha256(dump(canonical).encode()).hexdigest() if canonical else None


def payload(parts):
    rows = {}
    for pos,role,label,value in parts:
        if role in FIELDS and (value.strip() or label.strip()):
            raw = label + value
            rows[pos] = rows[pos]+raw if pos in rows else raw.lstrip("\n")
    return "\n".join(rows.values())


def for_preview(parts):
    base, negative, chars = [], [], []
    for pos, role, label, value in parts:
        if role == "base":
            base.append(value)
        elif role == "negative":
            negative.append(value)
        elif role == "character":
            chars.append(value)
    return fingerprint("".join(base), "".join(negative), chars)


def details(group, artist):
    parts = []
    pending_role = None
    for p, role in classify(group):
        raw = p.raw
        if role == "inline":
            title, raw = raw.split("：", 1)
            parts.append((p.number, "title", "", title))
            role = "base"
        label = ""
        if pending_role and role in ("base","note","title"):
            role, pending_role = pending_role, None
        elif role in LABELS:
            match = LABELS[role].match(raw.lstrip())
            if match:
                offset = len(raw) - len(raw.lstrip()) + match.end()
                label, raw = raw[:offset], raw[offset:]
                if role.startswith("character") and not raw.strip():
                    pending_role, role = role, "role_label"
        if artist and role == "base" and NUMBERED.match(raw):
            number = NUMBERED.match(raw)[0]
            parts.append((p.number, "number", "", number))
            raw = raw[len(number):]
        parts.append((p.number, role, label, raw))
    return parts


class Library:
    def __init__(self, db):
        self.db = db
        self.links = load_links()
        self.combos = {}
        self.doc = ""
        self.rows = 0

    def insert(self, table, *values):
        placeholder = ",".join("?" for _ in values)
        return self.db.execute(f"INSERT INTO {table} VALUES({placeholder})", values).lastrowid

    def record(self, section, block, start, end, model, kind, title, notes, parts,
               parent=None, slot="", number=None, flag=""):
        prompt = payload(parts)
        fp = summary_key(parts)
        combo = None
        if fp:
            if fp not in self.combos:
                self.combos[fp] = self.insert("combinations", None, fp, prompt)
            combo = self.combos[fp]
        else:
            prompt = ""
        rid = self.insert("records", None, self.doc, section, block, start, end, model, kind,
                          title, notes, prompt, combo, parent, slot, number, flag)
        self.db.executemany("INSERT INTO parts VALUES(?,?,?,?,?,?)",
                            ((rid, n, *line) for n, line in enumerate(parts, 1)))
        self.rows += 1
        if fp and self.links and self.doc.endswith("_常规"):
            options = self.links.get((self.doc, for_preview(parts)), [])
            exact = {url for name, url in options if signature(title) == name}
            for url in exact or ({options[0][1]} if len(options) == 1 else set()):
                self.insert("previews", rid, url)
        return rid

    def book(self, doc, source, member, model, day, adult, raw):
        self.doc = doc
        ps = read_word(raw)
        self.insert("documents", doc, source, member, day, model, adult, sha256(raw).hexdigest(), len(ps))
        idx, stack = {}, []
        for p in ps:
            if p.level is not None:
                stack[p.level:] = []
                sec = self.insert("sections", None, doc, stack[-1][0] if stack else None,
                                  p.number, p.text, p.level + 1, dump([x[1] for x in stack] + [p.text]))
                idx[p.number] = sec
                stack.append((sec, p.text))
            self.insert("lines", doc, p.number, p.raw, stack[-1][0] if stack else None, p.level, p.size, p.marks)
        before = self.rows
        pending = ""
        for path, period, g in groups(ps):
            section = idx[path[-1].number]
            block = self.insert("blocks", None, doc, g[0].number, g[-1].number)
            artist = "画师组" in path[-1].text
            if g[0].text in ("常规视角tag","常规光影tag","常规色彩tag"):
                parts = [(p.number, "note" if i else "title", "", p.raw) for i,p in enumerate(g)]
                rid = self.record(section,block,g[0].number,g[-1].number,period or model,
                                  "术语说明",g[0].text,"\n".join(p.raw for p in g[1:]),parts)
                n=0
                for p in g[1:]:
                    for text in p.raw.split("\n"):
                        en, zh = text.split("：",1)
                        n+=1
                        self.insert("glossary",rid,n,p.number,en,zh)
                continue
            for small in split_group(g,doc):
                parts = details(small, artist)
                roles = [k for _, k, _, _ in parts]
                title = next((v.strip() for _, k, _, v in parts if k == "title"), "")
                notes = "\n".join(label + v for _, k, label, v in parts if k in ("translation", "note"))
                flag = ""
                if not summary_key(parts):
                    kind = "空白模板" if "translation" in roles else "说明"
                    if "以下二者择一" in notes:
                        pending = notes
                elif artist:
                    kind = "画师组"
                    number = next((v.strip("，、 ") for _, k, _, v in parts if k == "number"), "")
                    title = f"{period or model} 画师组 {number}".strip()
                elif "translation" in roles:
                    kind = "原文与翻译"
                    if not title:
                        title = notes.removeprefix("翻译：").strip()[:38]
                else:
                    kind = "法典"
                    if pending and not title:
                        title = pending
                    if not title:
                        flag = "无独立标题"
                if pending and title and title != pending:
                    pending = ""
                if not title:
                    title = f"{path[-1].text} · 第{small[0].number}段"
                self.record(section, block, small[0].number, small[-1].number, period or model, kind,
                            title, notes, parts, flag=flag)
        print(doc, len(ps), "段", len(idx), "目录节点", self.rows - before, "条来源记录", flush=True)

    def wardrobe(self, path):
        self.doc = doc = "服装"
        raw = path.read_bytes()
        md = parse_wardrobe(raw)
        rows = raw.decode("utf-8-sig").splitlines()
        model = "未标注"
        self.insert("documents", doc, CLOTHES, "", "", model, 0, sha256(raw).hexdigest(), len(rows))
        root = self.insert("sections", None, doc, None, 1, md["title"], 1, dump([md["title"]]))
        sections = {1: root}
        for outfit in [md["common"], *md["outfits"]]:
            start, end = outfit["start"], outfit["end"]
            label = rows[start-1][3:]
            sections[start] = self.insert("sections", None, doc, root, start, label, 2,
                                          dump([md["title"], label]))
        sec = root
        for i, line in enumerate(rows, 1):
            sec = sections.get(i, sec)
            self.insert("lines", doc, i, line, sec, None, None, "")
        for outfit in [md["common"], *md["outfits"]]:
            start, end = outfit["start"], outfit["end"]
            sec = sections[start]
            block = self.insert("blocks", None, doc, start, end)
            kind = "套装" if "items" in outfit else "通用画质与画师"
            prompt_line = next(j+1 for j in range(start, end) if rows[j-1].startswith(chr(96)*3))
            parts = [(prompt_line, "base", "", outfit["prompt"])]
            rid = self.record(sec, block, start, end, model, kind, outfit["title"],
                              outfit.get("description", md["intro"]), parts,
                              slot=outfit.get("category", ""), number=outfit.get("number"))
            for n, bit in enumerate(outfit.get("items", []), 1):
                j = bit["line"]
                self.record(sec, block, j, j, model, "单品", bit["name"], "",
                            [(j, "base", "", bit["prompt"])], parent=rid, slot=bit["slot"], number=n)

# Index English fragments for navigation only. Never use this tokenization to rebuild prompts.
TOKEN = re.compile(r"[a-zA-Z0-9!?#:.'/+_()@%&\\\-\s]+")
BREAKS = re.compile(r"[,，|\n;\r、]|(?<![\w.])[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*::|::")
ARTIST = re.compile(r"^(?:-?[\d.]+:\s*)?artists?\s*:\s*", re.I)
SD = re.compile(r"^\((.+?):\s*-?[\d.]+\)$")


def fragments(value):
    value = value.replace("\xa0", " ").translate(str.maketrans("", "", "{}[]"))
    for raw in BREAKS.split(value):
        raw = ARTIST.sub("", SD.sub(r"\1", raw.strip())).strip()
        if (0 < len(raw) <= 96 and len(raw.split()) <= 8 and TOKEN.fullmatch(raw)
                and re.search("[a-zA-Z]", raw)):
            yield raw


def index_phrases(db):
    from categories import CATDB
    db.execute("ATTACH DATABASE ? AS main_tags", (PRIMARY.as_uri() + "?mode=ro",))
    aliases = defaultdict(set)
    if CATDB.is_file():
        db.execute("ATTACH DATABASE ? AS catalog", (CATDB.as_uri() + "?mode=ro",))
        additions = defaultdict(set)
        for term, tag in db.execute("""SELECT norm,tag FROM catalog.concepts
                     WHERE origin IN ('Langbai','本地补充')"""):
            additions[term].add(tag)
        if db.execute("SELECT 1 FROM catalog.sqlite_master WHERE name='wiki_aliases'").fetchone():
            for term,tag in db.execute("SELECT norm,tag FROM catalog.wiki_aliases WHERE concept_id IS NOT NULL"):
                aliases[term].add(tag)
    else:
        additions = {}
    schemas = ["main_tags"]
    if OPTIONAL.is_file():
        db.execute("ATTACH DATABASE ? AS extra_tags", (OPTIONAL.as_uri() + "?mode=ro",))
        schemas.append("extra_tags")
    cache = {}
    seen = set()
    batch = []
    for cid, raw in db.execute("""SELECT r.combo_id, p.value FROM parts p
        JOIN records r ON r.id=p.record_id WHERE p.kind IN ('base','character','character_uc','negative')
          AND r.combo_id IS NOT NULL ORDER BY r.id,p.seq"""):
        for sample in fragments(raw):
            norm = key(sample)
            if norm not in cache:
                pid = len(cache)+1
                cache[norm] = pid
                found = []
                for schema in schemas:
                    found.extend(db.execute(f"""SELECT t.kind, e.tag FROM {schema}.terms t
                        JOIN {schema}.entries e ON e.id=t.entry_id WHERE t.term=?""", (norm,)))
                raw_hits = sorted({t for k, t in found if k == 0})
                extra = sorted(additions.get(norm, ()))
                alias_tags = aliases.get(norm,set())
                candidates = sorted(set(raw_hits + extra) | alias_tags) or sorted({t for _, t in found})
                status = ("原名" if raw_hits else "分类补充" if extra else
                          "Danbooru 别名" if alias_tags else "检索词" if candidates else "仅原文")
                db.execute("INSERT INTO phrases VALUES(?,?,?,?,?)",
                           (pid, norm, sample, status, dump(candidates)))
                db.executemany("INSERT INTO phrase_tags VALUES(?,?)",[(tag,pid) for tag in candidates])
            row = (cid, cache[norm])
            if row not in seen:
                seen.add(row)
                batch.append(row)
                if len(batch) >= 5000:
                    db.executemany("INSERT INTO combo_phrases VALUES(?,?)", batch)
                    batch.clear()
    db.executemany("INSERT INTO combo_phrases VALUES(?,?)", batch)


def import_links(db):
    if not WEB.is_file():
        return
    manifest = json.loads((WEB.parent/"manifest.json").read_bytes())
    require(manifest["links_sha256"]==sha256(WEB.read_bytes()).hexdigest(), "例图索引校验失败")
    with WEB.open(encoding="utf-8-sig") as f:
        for line in f:
            row = json.loads(line)
            require(row["url"].startswith("https://novelai.quicktagcloud.com/"), "外部链接不符合预期")
            db.execute("INSERT INTO web_refs VALUES(?,?,?,?,?)",
                       (row["url"], row["book"], row["author"], row["version"], row["code"]))
            db.executemany("INSERT OR IGNORE INTO web_tags VALUES(?,?)",
                           [(t, row["url"]) for t in row["tags"]])


def validate(db):
    def one(sql):
        return db.execute(sql).fetchone()[0]
    require(one("pragma main.integrity_check") == "ok", "数据库完整性")
    require(db.execute("pragma main.foreign_key_check").fetchone() is None, "外键")
    require(one("SELECT count(*) FROM sections WHERE doc!='服装'") == 557, "Word 分类数")
    require(one("SELECT count(*) FROM documents") == 10, "文档数")
    require(one("SELECT count(*) FROM outfits") == 154, "单品数")
    require(one("SELECT count(DISTINCT outfit_id) FROM outfits") == 32, "套装数")
    require(one("SELECT count(*) FROM parts WHERE kind LIKE 'character%' AND trim(value)=''") == 0,
            "角色分段缺少内容")
    require(one("""SELECT count(*) FROM records r JOIN documents d ON d.id=r.doc
             WHERE r.model!=d.source_model AND r.type!='画师组'""") == 0, "模型异常")
    require(one("""SELECT count(*) FROM records WHERE type='原文与翻译' AND prompt=''""") == 0, "翻译失联")
    for doc,start,end in (
            ("N4.5_常规",16125,16128),("N4.5_卷四",7581,7591),("N5_常规",976,983),
            ("N5_上",777,781),("N5_上",1040,1057),("N5_上",2929,2937),("N5_上",3223,3226),
            ("N5_下",2400,2406),("N5_下",2453,2462),("N5_下",3107,3113)):
        require(db.execute("SELECT 1 FROM records WHERE doc=? AND start=? AND end=? AND combo_id IS NOT NULL",
                           (doc,start,end)).fetchone(),(doc,start,end))
    require(one("""SELECT count(DISTINCT combo_id) FROM records WHERE doc='N4.5_常规'
                AND (title LIKE '夏装28（%' OR title LIKE '夏装29（%')""")==2,"软换行分隔的标题")
    for outfit, in db.execute("SELECT id FROM records WHERE type='套装'"):
        rows = db.execute("SELECT item_prompt,full_prompt FROM outfits WHERE outfit_id=? ORDER BY item_no",
                          (outfit,)).fetchall()
        require(", ".join(r[0] for r in rows) == rows[0][1], outfit)
    # Validate all lines and the extracted structure, including paragraphs with manual weights.
    for doc, total in db.execute("SELECT id,total_lines FROM documents"):
        require(db.execute("SELECT count(*) FROM lines WHERE doc=?", (doc,)).fetchone()[0]==total, doc)
        if doc == "服装":
            continue
        lines = dict(db.execute("SELECT pos,text FROM lines WHERE doc=?", (doc,)))
        rebuilt = defaultdict(str)
        for pos, kind, label, val in db.execute("""SELECT pos,kind,label,value FROM parts
              JOIN records ON record_id=records.id WHERE doc=? ORDER BY pos,record_id,seq""", (doc,)):
            rebuilt[pos] += label + val
        for j,t in rebuilt.items():
            require(t == lines[j] or t==lines[j].replace("：","",1), (doc,j))
        body_start = db.execute("SELECT pos FROM sections WHERE doc=? ORDER BY pos LIMIT 1 OFFSET 6",
                                (doc,)).fetchone()[0]
        heads = {j for j, in db.execute("SELECT pos FROM sections WHERE doc=?", (doc,))}
        body_end = db.execute("SELECT pos FROM sections WHERE doc=? AND title='页尾'", (doc,)).fetchone()
        stop = body_end[0] if body_end else total + 1
        uncovered = [j for j,t in lines.items() if body_start<=j<stop and j not in heads and t.strip()
                     and "特别感谢@" not in t and j not in rebuilt]
        require(not uncovered, (doc, uncovered[:10]))
    stats = {table: one("SELECT count(*) FROM " + table)
             for table in ("documents", "sections", "lines", "blocks", "records", "combinations",
                           "parts", "previews", "phrases", "phrase_tags", "combo_phrases", "web_refs", "web_tags", "glossary")}
    stats["prompt_records"] = one("SELECT count(combo_id) FROM records")
    stats["duplicate_occurrences"] = stats["prompt_records"]-stats["combinations"]
    stats["preview_records"] = one("SELECT count(DISTINCT record_id) FROM previews")
    stats["by_source"] = [dict(zip(("book","model","records","prompt_records","distinct_combos","previews"),row))
          for row in db.execute("""SELECT doc,source_model,count(*),count(combo_id),count(DISTINCT combo_id),
             sum(EXISTS(SELECT 1 FROM previews WHERE record_id=codex.id)) FROM codex GROUP BY doc""")]
    for column in ("type", "flag", "model"):
        stats[column] = dict(db.execute(f"SELECT {column},count(*) FROM records GROUP BY {column}"))
    stats["part_kinds"] = dict(db.execute("SELECT kind,count(*) FROM parts GROUP BY kind"))
    stats["phrase_match"] = dict(db.execute("SELECT match,count(*) FROM phrases GROUP BY match"))
    stats["web_books"] = dict(db.execute("SELECT book,count(*) FROM web_refs GROUP BY book"))
    return stats


def exports(db, folder):
    import csv
    def safe(x):
        return "'"+x if isinstance(x, str) and x.lstrip().startswith(("=","+","-","@")) else x
    def sheet(name, headers, query):
        with (folder/name).open("w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(headers.split())
            for row in db.execute(query):
                w.writerow([safe(v) for v in row])
    sheet("分册目录.csv", "分册 层级 原分类 完整路径 位置 直属记录数", """
        SELECT s.doc,s.depth,s.title,s.path_json,s.pos,count(r.id) FROM sections s
        LEFT JOIN records r ON r.section=s.id GROUP BY s.id ORDER BY s.id""")
    sheet("服装套装.csv", "编号 套装 分类 说明 完整组合 原文首行 原文末行 记录ID", """
        SELECT ordinal,title,slot,description,prompt,start,end,id FROM records
        WHERE type IN ('套装','通用画质与画师') ORDER BY id""")
    sheet("服装单品.csv", "套装编号 套装 顺序 槽位 单品 单品提示词 套装记录ID", """
        SELECT outfit_no,outfit,item_no,slot,item,item_prompt,outfit_id FROM outfits ORDER BY outfit_no,item_no""")
    sheet("来源索引.csv", "记录ID 组合ID 分册 分册版本 段落版本 分类路径 类型 标题 说明 首段 末段 标记 图鉴链接", """
        SELECT id,combo_id,doc,source_model,model,path_json,type,title,description,start,end,flag,
        (SELECT min(url) FROM previews WHERE record_id=codex.id) FROM codex ORDER BY id""")
    with (folder/"完整组合.jsonl").open("w", encoding="utf-8") as f:
        for cid, prompt, refs in db.execute("""SELECT c.id,c.prompt,group_concat(r.id)
                FROM combinations c JOIN records r ON r.combo_id=c.id GROUP BY c.id ORDER BY c.id"""):
            f.write(dump(dict(combo_id=cid,prompt=prompt,records=list(map(int,refs.split(",")))))+"\n")


def build(folder=None):
    sources = snapshot(folder)
    started = time.monotonic()
    with tempfile.TemporaryDirectory(dir=PRIVATE) as tmp:
        stage = Path(tmp)
        with closing(sqlite3.connect(stage/DB.name,uri=True)) as db:
            db.executescript(Path(__file__).with_name("library.sql").read_text(encoding="utf-8"))
            lib = Library(db)
            for args in doc_files(sources):
                lib.book(*args)
            lib.wardrobe(sources[CLOTHES])
            print("正在建立短语与基础库的关联", flush=True)
            index_phrases(db)
            import_links(db)
            db.commit()
            print("正在校验目录、正文、单品与来源", flush=True)
            stats = validate(db)
            exports(db, stage)
        stats["sources"] = {alias: digest for alias, (_, digest) in PINNED.items()}
        stats["sha256"] = {p.name:sha256(p.read_bytes()).hexdigest() for p in sorted(stage.iterdir())}
        (stage/"导入统计.json").write_text(json.dumps(stats,ensure_ascii=False,indent=2)+"\n","utf-8")
        OUTPUT.mkdir(exist_ok=True)
        for file in stage.iterdir():
            file.replace(OUTPUT/file.name)
        print(stats["records"], "条记录",stats["combinations"],"个组合",
              stats["previews"],"个同版链接", round(time.monotonic()-started,2),"秒")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, help="首次导入时指定三份原件的目录")
    try:
        build(parser.parse_args().source)
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
