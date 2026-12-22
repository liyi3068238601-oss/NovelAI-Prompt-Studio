"""Build the local classification index. Neither baseline database is modified."""
from collections import Counter, defaultdict
from contextlib import closing
from hashlib import sha256
import csv
import json
import re
import sqlite3
import tempfile
from pathlib import Path

from dictionary import ROOT, PRIMARY, OPTIONAL, key, spaces, readonly
from folio import PRIVATE, require
import danbooru

SRC = ROOT / "sources"
CATS = PRIVATE / "分类"
CATDB = CATS / "基础分类.sqlite"
TOP = {"身体": "人物", "头发": "人物", "人数": "人物", "眼睛": "人物",
       "食物": "物品道具", "物品": "物品道具", "服装": "服饰", "饰品": "服饰",
       "背景": "场景", "画风": "风格画风", "动物": "生物", "动作": "动作姿势",
       "构图": "画面构图", "作品": "主题与关联", "画师": "署名与风格",
       "cosplay": "角色扮演"}
MAP = {"瞳色":"眼睛颜色","张嘴":"嘴型","眼泪":"眼泪","画师":"署名与水印","道具":"道具与杂项",
       "双人":"双人关系","普通":"其他","表情":"面部神态","背景":"场景背景",
       "发饰":"发饰","男性人数":"男性人数","女性人数":"女性人数"}
# Supplement high-frequency terms which are absent or broad in upstream groups.
LOCAL = {
    ("表情","眼神"): "wink blank_stare downcast_eyes pleading_eyes heart-shaped_eyes",
    ("表情","眼泪"): "sobbing",
    ("人物","年龄"): "child",
    ("人物","身材"): "tall_female tall_male",
    ("物品道具","电子设备"): "game_boy game_boy_advance game_boy_color",
    ("表情","视线"): "looking_away looking_at_viewer looking_up looking_down looking_back looking_at_another eye_contact sideways_glance",
    ("表情","情绪"): "expressionless surprised scared blush smile grin laughing crying angry nervous tears embarrassed sad",
    ("动作姿势","手部动作"): "heart_hands hands_on_own_hips v double_v skirt_hold holding_hands waving",
    ("动作姿势","姿势"): "standing sitting lying kneeling squatting pose leaning_forward crossed_legs",
    ("画面构图","视角"): "sideways from_above from_below from_behind from_side dutch_angle pov",
    ("画面构图","景别"): "portrait wide_shot close-up full_body upper_body cowboy_shot",
    ("光影画质","光照"): "backlighting rim_light rim_lighting light light_rays light_particles cinematic_lighting soft_lighting volumetric_lighting dappled_sunlight sunlight sunbeam lens_flare god_rays fireflies",
    ("画面构图","镜头效果"): "depth_of_field bokeh motion_blur lens_flare soft_focus",
    ("场景","地点"): "train_station classroom city rooftop on_grass street beach pool onsen",
    ("场景","自然"): "landscape plain",
    ("人物","对象"): "no_humans duo 1girl 1boy 2girls 2boys multiple_girls multiple_boys solo",
    ("人物","眉睫妆"): "eyebrows makeup eyeliner eyeshadow",
    ("服饰","发饰"): "hairpin no_headwear",
    ("服饰","制服"): "uniform black_serafuku_set school_uniform",
    ("服饰","和风汉服"): "china_dress qipao",
    ("色彩特效","色调"): "muted_color monochrome greyscale limited_palette",
    ("环境天气","时间"): "sunset sunrise dawn dusk night day twilight",
}
WRONG_GROUP = {"no_humans", "sideways", "fireflies", "train_station", "heart_hands",
               "film_grain", "onsen", "updo", "painterly", "landscape", "pool", "plain",
               "blank_stare", "sobbing", "lake_of_rage", "plosion_rage_buckle", "london_eye"}
WORK_ALIASES = {"fate":"fate_(series)", "sao":"sword_art_online", "kancolle":"kantai_collection",
                "honkai_impact":"honkai_impact_3rd", "re:zero":"re:zero_kara_hajimeru_isekai_seikatsu"}
WORK_EDITS = {"gojou_satoru":"jujutsu_kaisen", "itadori_yuuji":"jujutsu_kaisen",
              "getou_suguru":"jujutsu_kaisen", "jing_yuan_(a_flash)":"honkai:_star_rail"}
NUMBERS = {
    "男性人数":set("1boy 2boys 3boys 4boys 5boys 6+boys multiple_boys".split()),
    "女性人数":set("1girl 2girls 3girls 4girls 5girls 6+girls multiple_girls".split()),
    "单人":{"solo","1other"},
    "多人":set("multiple_others 2others 3others 4others 5others 6+others everyone crowd absolutely_everyone".split())
}
EYE_COLOUR = re.compile(r"^(?:(?:light_|dark_|pale_)?(?:blue|green|red|purple|brown|yellow|pink|black|grey|orange|aqua|white|golden|silver|amber|hazel|violet|turquoise|ruby|emerald|sapphire|crimson|rainbow|gradient|two-tone|multicolored)_eyes|heterochromia|alternate_eye_color)$")


def classify_general(t,a,b):
    top,sub = TOP.get(a,a),MAP.get(b,b) or "角色扮演"
    if a=="眼睛" and b in ("眼神","眼泪"):
        top = "表情"
    if sub in NUMBERS:
        if t=="1other":
            return "人物","单人"
        if t not in NUMBERS[sub]:
            return None
    if (top=="表情" or sub=="眼睛颜色") and "_(" in t and not t.endswith("_(animated)"):
        return None
    if sub=="眼睛颜色" and not EYE_COLOUR.fullmatch(t):
        return ("表情","眼神") if t in LOCAL["表情","眼神"].split() else ("人物","眼部特征")
    return top,sub


def role_link(tag,franchise,works):
    if tag.endswith(")"):
        # A series name can contain its own parenthesised suffix.
        for m in re.finditer(r"_\(",tag):
            suffix = tag[m.end():-1]
            if suffix in works and suffix!="original":
                return suffix,"名称后缀"
            if WORK_ALIASES.get(suffix) in works:
                return WORK_ALIASES[suffix],"作品简称"
    if WORK_EDITS.get(tag) in works:
        return WORK_EDITS[tag],"本地补充"
    if franchise in works and franchise!="original":
        return franchise,"StoryAura"
ADD = [
    ("画面构图","视角","dynamic_angle","动态视角"),
    ("画面构图","视角","cinematic_angle","电影感视角"),
    ("光影画质","光照","warm_lighting","暖色光照"),
    ("光影画质","光照","golden_hour_lighting","黄金时刻光照"),
    ("光影画质","光照","dynamic_lighting","动态光照"),
    ("服饰","裤子","light_blue_denim_shorts","浅蓝色牛仔短裤"),
    ("服饰","上衣","beige_knit_cardigan","米色针织开衫"),
    ("服饰","鞋靴","white_canvas_sneakers","白色帆布鞋"),
    ("服饰","图案材质","plain","素面、无花纹"),
    ("服饰","图案材质","cotton","棉质"),
]


def rows(path):
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def check_sources():
    for name in ("storyaura","langbai"):
        folder = SRC/name
        m = json.loads((folder/"manifest.json").read_bytes())
        for r in m["files"] + ([m["output"]] if "output" in m else []):
            path = (folder if name=="storyaura" else ROOT)/r["file"]
            require(sha256(path.read_bytes()).hexdigest()==r["sha256"], path)


def groups_and_characters():
    check_sources()
    general = {r["tag"]:(r["category_l1"],r["category_l2"])
               for r in rows(SRC/"storyaura/danbooru_dataset_general_260820.csv")}
    roles = {r["character_tag"]:(r["copyright"],r["base_character"])
             for r in rows(SRC/"storyaura/danbooru_character_tags_corrected.csv")}
    capsules = defaultdict(list)
    for r in rows(SRC/"langbai/capsules.csv"):
        capsules[r["tag"]].append((r["category"],r["subgroup"],r["zh"],"Langbai"))
    require((len(general),len(roles),len(capsules)) == (106414,329747,4073),"分类源版本不符")
    return general,roles,capsules


SCHEMA = """
CREATE TABLE concepts(id INTEGER PRIMARY KEY, tag TEXT, zh TEXT, prompt TEXT,
    category TEXT, origin TEXT, posts INTEGER, char_base TEXT, norm TEXT);
CREATE TABLE groups_map(concept_id INTEGER REFERENCES concepts, topic TEXT,
    subgroup TEXT, caption TEXT, via TEXT, PRIMARY KEY(concept_id,topic,subgroup,via)) WITHOUT ROWID;
CREATE TABLE series(concept_id INTEGER REFERENCES concepts, work TEXT, work_zh TEXT,
    via TEXT, PRIMARY KEY(concept_id,work)) WITHOUT ROWID;
CREATE VIEW facets AS SELECT c.*,g.topic,g.subgroup,g.caption,g.via FROM concepts c
    JOIN groups_map g ON c.id=g.concept_id;
"""


def index(db):
    general,roles,caps = groups_and_characters()
    local = defaultdict(list)
    for cat, body in LOCAL.items():
        for tag in body.split():
            local[tag].append(cat)
    works = {}
    for path in (PRIMARY, OPTIONAL):
        with closing(readonly(path)) as b:
            works.update(b.execute("SELECT tag,zh FROM entries WHERE category='作品'"))
    with closing(readonly(OPTIONAL)) as b:
        added = dict(b.execute("SELECT tag,zh FROM extra_zh"))
        works.update((t, added[t]) for t in works if t in added)
    db.executescript(SCHEMA)
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA cache_size=-85000")
    count = 0
    known = set()
    def add(tag,zh,prompt,kind,src,n,groups,links=(),parent=""):
        nonlocal count
        count += 1
        db.execute("INSERT INTO concepts VALUES(?,?,?,?,?,?,?,?,?)",
                   (count,tag,zh,prompt,kind,src,n,parent,key(tag)))
        db.executemany("INSERT INTO groups_map VALUES(?,?,?,?,?)",
                       [(count,a,b,z,v) for a,b,z,v in groups])
        for work,how in links:
            db.execute("INSERT INTO series VALUES(?,?,?,?)",(count,work,works[work],how))

    for src,path in [("核心",PRIMARY),("补充",OPTIONAL)]:
        with closing(readonly(path)) as base:
            for t,z,p,k,n,nai in base.execute(
                    "SELECT tag,zh,prompt,category,posts,nai_group FROM entries ORDER BY id"):
                known.add(t)
                z = added.get(t,z)
                group,links,parent = [],[], ""
                if k=="角色":
                    franchise,parent = roles.get(t,("",""))
                    link = role_link(t,franchise,works)
                    if not link and parent and parent!=t:
                        base = role_link(parent,roles.get(parent,("",""))[0],works)
                        if base:
                            link = (base[0],"本体推断")
                    if link:
                        links.append(link)
                    original = franchise=="original" or franchise.startswith("original (")
                    sub = "按作品" if links else "原创角色" if original else "作品未核实"
                    group.append(("角色",sub,z,"原类"))
                elif k in ("作品","画师"):
                    group.append((k,"作品名" if k=="作品" else "画师名",z,"原类"))
                else:
                    group.extend(caps.pop(t,[]))
                    if k=="通用" and t in general and t not in WRONG_GROUP:
                        parts = classify_general(t,*general[t])
                        if parts:
                            group.append((*parts,z,"StoryAura"))
                    if nai:
                        group.append(("NovelAI 专项",nai,z,"文档整理"))
                    if k=="元标签":
                        group.append(("元标签","元信息",z,"原类"))
                    for top,sub in local.get(t,[]):
                        if not any((a,b)==(top,sub) for a,b,_,_ in group):
                            group.append((top,sub,z,"本地补充"))
                    if not group:
                        group.append(("待细分" if k=="通用" else k,"未细分",z,"原类"))
                add(t,z,p,k,src,n,group,links,parent)
    # These are extra concepts, not aliases for similarly named characters/artists.
    for t,group in caps.items():
        for top,sub in local.get(t,[]):
            if not any((a,b)==(top,sub) for a,b,_,_ in group):
                group.append((top,sub,group[0][2],"本地补充"))
        add(t,group[0][2],spaces(t),"胶囊词","Langbai",0,group)
    for cat,sub,t,zh in ADD:
        if t not in known and t not in caps or t in ("plain","cotton"):
            add(t,zh,spaces(t),"自用短语","本地补充",0,[(cat,sub,zh,"本地补充")])
    db.executescript("""
        CREATE INDEX exact_tag ON concepts(tag);
        CREATE INDEX exact_norm ON concepts(norm);
        CREATE INDEX by_caption ON groups_map(caption);
        CREATE INDEX by_group ON groups_map(topic,subgroup,concept_id);
        CREATE INDEX by_series ON series(work,concept_id);
        ANALYZE;
    """)
    danbooru.integrate(db)
    db.commit()


def dump_catalog(db,folder):
    info = {}
    for name,sql in {
        "base":"SELECT count(*) FROM concepts WHERE origin IN ('核心','补充')",
        "base_distinct":"SELECT count(distinct tag) FROM concepts WHERE origin IN ('核心','补充')",
        "all_distinct":"SELECT count(distinct tag) FROM concepts",
        "concepts":"SELECT count(*) FROM concepts",
        "categories":"SELECT count(distinct topic) FROM groups_map",
        "subgroups":"SELECT count(*) FROM (SELECT DISTINCT topic,subgroup FROM groups_map)",
        "capsule_rows":"SELECT count(*) FROM groups_map WHERE via='Langbai'",
        "unmapped_general":"SELECT count(*) FROM groups_map WHERE topic='待细分'",
        "roles_linked":"SELECT count(distinct concept_id) FROM series",
        "works_linked":"SELECT count(distinct work) FROM series",
        "no_group":"SELECT count(*) FROM concepts c WHERE NOT EXISTS (SELECT 1 FROM groups_map g WHERE g.concept_id=c.id)",
    }.items():
        info[name]=db.execute(sql).fetchone()[0]
    require(info["base"]==info["base_distinct"]==672092 and info["no_group"]==0
            and info["capsule_rows"]==4121,"分类计数")
    info["totals"] = dict(db.execute("SELECT topic,count(distinct concept_id) FROM groups_map GROUP BY topic"))
    require(db.execute("pragma integrity_check").fetchone()[0]=="ok" and
            db.execute("pragma foreign_key_check").fetchone() is None,"分类索引校验")
    def sheet(name,header,sql):
        with (folder/name).open("w", encoding="utf-8-sig",newline="") as f:
            writer=csv.writer(f)
            writer.writerow(header.split())
            for row in db.execute(sql):
                writer.writerow(["'"+val if isinstance(val,str) and val.lstrip().startswith(("=","+","-","@"))
                                 else val for val in row])
    sheet("分类目录.csv","一级分类 二级分类 不重复词义数 灵感胶囊数",
          """SELECT topic,subgroup,count(distinct concept_id),sum(via='Langbai')
            FROM groups_map GROUP BY topic,subgroup ORDER BY topic,subgroup""")
    sheet("基础标签分类.csv","一级分类 二级分类 中文 英文写法 英文键 分类依据 原始分类 词表 关联作品",
          """SELECT topic,subgroup,caption,prompt,tag,via,category,origin,
             (SELECT group_concat(work_zh,'、') FROM series WHERE concept_id=facets.id)
             FROM facets ORDER BY topic,subgroup,posts DESC,tag""")
    sheet("灵感胶囊.csv","一级分类 二级分类 中文 英文写法 英文键",
          """SELECT topic,subgroup,caption,prompt,tag FROM facets WHERE via='Langbai'
             ORDER BY topic,subgroup,posts DESC,tag""")
    sheet("角色与作品.csv","角色 英文写法 作品 作品英文键 基础角色英文键 关联依据",
          """SELECT zh,prompt,work_zh,work,char_base,via FROM concepts JOIN series
             ON id=concept_id ORDER BY work_zh,posts DESC,tag""")
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='wiki_groups'").fetchone():
        info["danbooru"] = {k:db.execute(sql).fetchone()[0] for k,sql in {
            "groups":"SELECT count(*) FROM wiki_groups",
            "group_tags":"SELECT count(DISTINCT tag) FROM wiki_tags",
            "linked_keys":"SELECT count(DISTINCT concept_id) FROM wiki_tags",
            "classified_keys":"SELECT count(DISTINCT concept_id) FROM groups_map WHERE via='Danbooru'",
            "aliases":"SELECT count(*) FROM wiki_aliases",
            "linked_aliases":"SELECT count(*) FROM wiki_aliases WHERE concept_id IS NOT NULL",
        }.items()}
        sheet("Danbooru标签组.csv","本地大类 分组译名 原站分组 原站小节 英文键 本地译名 原页 更新日期",
              """SELECT topic,topic_zh,page,section,w.tag,c.zh,source,updated FROM wiki_tags w
              JOIN wiki_groups USING(page) LEFT JOIN concepts c ON w.concept_id=c.id
              ORDER BY topic,topic_zh,page,section,w.tag""")
        sheet("Danbooru别名.csv","别名 指向的英文键 本地译名 关系编号",
              """SELECT alias,w.tag,c.zh,w.id FROM wiki_aliases w LEFT JOIN concepts c
              ON w.concept_id=c.id ORDER BY alias""")
    return info


def build():
    PRIVATE.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=PRIVATE) as tmp:
        folder=Path(tmp)
        with closing(sqlite3.connect(folder/CATDB.name)) as db:
            index(db)
            print("已分类，核对原键和标签分组",flush=True)
            info=dump_catalog(db,folder)
        info["sha256"]={p.name:sha256(p.read_bytes()).hexdigest() for p in sorted(folder.iterdir())}
        (folder/"统计.json").write_text(json.dumps(info,indent=2,ensure_ascii=False)+"\n","utf-8")
        CATS.mkdir(exist_ok=True)
        for p in folder.iterdir():
            p.replace(CATS/p.name)
        print(info)


if __name__=="__main__":
    build()
