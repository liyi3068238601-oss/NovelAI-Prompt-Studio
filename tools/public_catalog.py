"""Build a small offline example from Langbai capsules and original sample prompts."""
from contextlib import ExitStack, closing
import csv
from hashlib import sha256
import json
import re
import sqlite3

if __package__:
    from .dictionary import ROOT, PRIMARY, OPTIONAL, key, spaces
    from .studio_queries import CAT, LIB
else:
    from dictionary import ROOT, PRIMARY, OPTIONAL, key, spaces
    from studio_queries import CAT, LIB


VERSION = 7301
CATALOG = """
CREATE TABLE concepts(id INTEGER PRIMARY KEY, tag TEXT UNIQUE, zh TEXT, prompt TEXT,
                      category TEXT, origin TEXT, posts INTEGER, norm TEXT);
CREATE TABLE groups_map(concept_id INTEGER, topic TEXT, subgroup TEXT, caption TEXT, via TEXT,
                        PRIMARY KEY(concept_id,topic,subgroup,via));
CREATE VIEW facets AS SELECT * FROM concepts JOIN groups_map ON id=concept_id;
CREATE TABLE series(concept_id INTEGER, work TEXT, work_zh TEXT, via TEXT);
CREATE TABLE wiki_aliases(concept_id INTEGER, alias TEXT, tag TEXT, norm TEXT);
CREATE INDEX exact_norm ON concepts(norm);
CREATE INDEX by_caption ON groups_map(caption);
CREATE INDEX by_group ON groups_map(topic,subgroup);
"""
DICTIONARY = """
CREATE TABLE entries(id INTEGER PRIMARY KEY, tag TEXT UNIQUE, prompt TEXT, zh TEXT, category TEXT,
                     posts INTEGER, zh_source TEXT, has_han INTEGER, models TEXT, usage TEXT, note TEXT);
CREATE TABLE terms(term TEXT, entry_id INTEGER, kind INTEGER, variant TEXT, source TEXT);
CREATE UNIQUE INDEX search_key ON terms(term,entry_id);
CREATE TABLE extra_zh(tag TEXT PRIMARY KEY, zh TEXT, term TEXT);
"""


def catalog(cat, core):
    cat.executescript(CATALOG)
    ids = {}

    def add(tag, zh, topic, sub, category="胶囊词", source="Langbai", aliases=()):
        if tag not in ids:
            ident = ids[tag] = len(ids) + 1
            prompt = spaces(tag)
            label = {"blue_eyes": "蓝瞳", "1girl": "一个女孩"}.get(tag, zh)
            values = (ident, tag, label, prompt, category)
            cat.execute("INSERT INTO concepts VALUES(?,?,?,?,?,'核心',0,?)", (*values, key(tag)))
            core.execute("INSERT INTO entries(id,tag,zh,prompt,category,posts,zh_source,has_han,models,usage,note)"
                         " VALUES(?,?,?,?,?,0,?,1,'','','')", (*values, source))
            for i, term in enumerate((tag, label, *aliases)):
                core.execute("INSERT OR IGNORE INTO terms VALUES(?,?,?,?,?)",
                             (key(term), ident, i, term, source))
        ident = ids[tag]
        cat.execute("INSERT INTO groups_map VALUES(?,?,?,?,?)", (ident, topic, sub, zh, source))
        core.execute("INSERT OR IGNORE INTO terms VALUES(?,?,1,?,?)", (key(zh), ident, zh, source))
        return ident

    with (ROOT / "sources/langbai/capsules.csv").open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            add(row["tag"], row["zh"], row["category"], row["subgroup"])
    add("smile", "微笑", "表情", "笑容", source="示例")
    for work, title, alias, people in (
        ("honkai:_star_rail", "崩坏：星穹铁道", "星铁",
         [("firefly", "流萤"), ("stelle", "星"), ("caelus", "穹"), ("dan_heng", "丹恒")]),
        ("vocaloid", "VOCALOID", "术力口", [("hatsune_miku", "初音未来")]),
    ):
        add(work, title, "作品", "示例", "作品", "示例", (alias,))
        for name, zh in people:
            tag = name if work == "vocaloid" else f"{name}_({work})"
            ident = add(tag, zh, "角色", title, "角色", "示例")
            cat.execute("INSERT INTO series VALUES(?,?,?,'示例')", (ident, work, title))
    return ids


# Each pair is an original example for N4.5 and N5. Full prompts stay out of random slots.
EXAMPLES = [
    ("outfit", "服装", "夏装", "sundress, straw hat, sandals", "summer dress, sun hat, sneakers"),
    ("outfit", "服装", "校服", "school uniform, blazer, necktie", "school uniform, pleated skirt, loafers"),
    ("scene", "场景", "雪景", "snow, forest, mountain", "snow, village, cloudy sky"),
    ("pose", "动作", "问候", "head tilt, waving", "hand up, looking back"),
    ("expression", "表情", "轻笑", "smile, blush", "smile, parted lips"),
    ("light", "光影", "轮廓光", "soft lighting, rim lighting", "backlighting, rim lighting"),
    ("camera", "构图", "人物视角", "three-quarter view", "from side"),
    ("", "场景", "流萤的海边散步",
     "firefly (honkai: star rail), beach, walking, {smile}, sunset",
     "firefly (honkai: star rail), coast, looking back, 1.1::smile::, ocean"),
]


def books(db, tags):
    db.executescript((ROOT / "tools/library.sql").read_text(encoding="utf-8"))
    db.executescript("""
        CREATE TABLE demo_groups(id INTEGER PRIMARY KEY, group_id TEXT);
        CREATE VIEW demo_pools AS SELECT model,group_id,title,prompt,id
            FROM records JOIN demo_groups USING(id);
    """)
    for index, model in enumerate(("N4.5", "N5")):
        doc = model + "_示例"
        lines = [f"{row[2]} · {row[3+index]}" for row in EXAMPLES]
        digest = sha256("\n".join(lines).encode()).hexdigest()
        db.execute("INSERT INTO documents VALUES(?,'示例','','示例',?,0,?,?)",
                   (doc, model, digest, len(lines)))
        for pos, (group, topic, title, *variants) in enumerate(EXAMPLES, 1):
            i = index * len(EXAMPLES) + pos
            prompt = variants[index]
            path = json.dumps(["示例", topic], ensure_ascii=False)
            db.execute("INSERT INTO sections VALUES(?,?,NULL,?,?,1,?)", (i, doc, pos, topic, path))
            db.execute("INSERT INTO lines VALUES(?,?,?,?,NULL,NULL,'[]')", (doc, pos, lines[pos-1], i))
            db.execute("INSERT INTO blocks VALUES(?,?,?,?)", (i, doc, pos, pos))
            db.execute("INSERT INTO combinations VALUES(?,?,?)", (i, sha256(prompt.encode()).hexdigest(), prompt))
            db.execute("INSERT INTO records VALUES(?,?,?,?,?,?,?,'法典',?,'',?,?,NULL,'',NULL,'')",
                       (i, doc, i, i, pos, pos, model, title, prompt, i))
            db.execute("INSERT INTO parts VALUES(?,1,?,'base','正面',?)", (i, pos, prompt))
            if group:
                db.execute("INSERT INTO demo_groups VALUES(?,?)", (i, group))
            for token in prompt.split(", "):
                tag = re.sub(r"^[\d.]+::|::$", "", token.strip("{}")).replace(" ", "_")
                pid = tags[tag]
                db.execute("INSERT OR IGNORE INTO phrases VALUES(?,?,?,'exact',?)",
                           (pid, key(tag), spaces(tag), json.dumps([tag])))
                db.execute("INSERT OR IGNORE INTO phrase_tags VALUES(?,?)", (tag, pid))
                db.execute("INSERT INTO combo_phrases VALUES(?,?)", (i, pid))


def main():
    paths = (PRIMARY, OPTIONAL, CAT, LIB)
    if any(p.exists() or p.is_symlink() for p in paths):
        raise SystemExit("已存在词库，未写入任何文件。请在全新的项目副本中初始化示例库。")
    # Validate all inputs in memory, then create each destination exclusively.
    with ExitStack() as stack:
        dbs = [stack.enter_context(closing(sqlite3.connect(":memory:"))) for _ in paths]
        core, extra, cat, lib = dbs
        core.executescript(DICTIONARY)
        extra.executescript(DICTIONARY)
        tags = catalog(cat, core)
        books(lib, tags)
        # Rank equal prefix matches by appearances in our examples.
        frequency = lib.execute("SELECT count(*),phrase_id FROM combo_phrases GROUP BY phrase_id").fetchall()
        cat.executemany("UPDATE concepts SET posts=? WHERE id=?", frequency)
        core.executemany("UPDATE entries SET posts=? WHERE id=?", frequency)
        for db in dbs:
            db.execute(f"PRAGMA user_version={VERSION}")
            db.commit()
        images = [db.serialize() for db in dbs]
        for path, image in zip(paths, images):
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as f:
                f.write(image)
    print(f"示例词库已就绪，共 {len(tags)} 个标签，{len(EXAMPLES)*2} 条组合。")


if __name__ == "__main__":
    main()
