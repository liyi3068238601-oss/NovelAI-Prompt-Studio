"""Public, read-only Danbooru wiki group metadata. No posts, images or local prompts."""
from collections import defaultdict
from datetime import datetime
from hashlib import sha256
import json
import re
import subprocess
from urllib.parse import urlencode

from dictionary import key
from folio import PRIVATE, require

DIR = PRIVATE/"danbooru"
SITE = "https://danbooru.donmai.us/"
WIKI = SITE+"wiki_pages/"
GROUPS = DIR/"groups.json"
# Project navigation names for the public wiki lists, separate from the original page keys.
TOPICS = {
    "人物": "body_parts 身体部位|character_count 人数|ears_tags 耳朵|eyes_tags 眼部特征|feet 脚|hair 头发状态|hair_color 发色|hair_styles 发型|hands 手|makeup 眉睫妆|shoulders 肩部|skin_color 肤色|wings 翅膀|jobs 职业|family_relationships 家庭关系|gender_nonconformity 性别表达|transgender 性别|breasts_tags 胸部|ass 臀部|pussy 性器官",
    "表情":"face_tags 面部神态",
    "动作姿势":"dances 舞蹈|gestures 手势|holding_tags 持物|posture 姿势|verbs_and_gerunds 动作|covering 遮挡|sports 运动|sex_acts 性行为|sexual_positions 性行为|simulated_sex_acts 性行为|bdsm_and_torture 束缚与拷问",
    "服饰":"accessories 配饰|attire 服装|cultural_clothing 民族风格|eyewear 眼镜|fashion_style 风格服饰|handwear 手套|headwear 头饰帽子|legwear 腿袜|neck_and_neckwear 颈饰|sleeves 袖子|sexual_attire 情趣服饰|nudity 服装状态|patterns 图案材质|prints 印花",
    "画面构图":"image_composition 构图|focus_tags 焦点|text 文字|symbols 符号",
    "光影画质":"lighting 光照",
    "色彩特效":"colors 色调",
    "场景":"backgrounds 场景背景|locations 地点|real_world_locations 现实地点|holidays_and_celebrations 节庆|water 水景|fire 火焰",
    "生物":"birds 鸟|cats 猫|dogs 狗|legendary_creatures 幻想生物",
    "风格画风":"visual_aesthetic 风格氛围|artistic_license 艺术处理|censorship 审查|fine_art_parody 名画致敬",
    "物品道具":"board_games 桌游|cards 卡牌|doors_and_gates 门|flowers 植物花卉|food_tags 食物|technology 电子科技|sex_objects 成人用品",
    "主题与关联":"audio_tags 声音|companies_and_brand_names 品牌|groups 团体|history 历史|japanese_dialects 方言|people 人物相关|phrases 短句|pixiv_projects 创作企划|theme 主题|video_game 游戏|year_tags 年份|subjective 主观标签",
    "元标签":"drawing_software 绘画软件|metatags 元信息",
    "作品":"visual_novel_games 视觉小说|role-playing_games 角色扮演游戏|fighting_games 格斗游戏|platform_games 平台游戏|shooter_games 射击游戏",
}
MAP = {item.split()[0]:(topic,item.split()[1]) for topic,items in TOPICS.items() for item in items.split("|")}
SECTIONS = {
    "face_tags":{"emotions":"情绪","smile":"笑容","smug":"笑容","looking at...":"视线",
                 "emotes":"符号表情","surprised / scared / sad":"情绪","meme faces":"表情梗"},
    "attire":{"shirts and topwear":"上衣","pants and bottomwear":"下装","shoes and footwear":"鞋靴",
              "uniforms and costumes":"制服","swimsuits and bodysuits":"泳装","traditional clothing":"民族风格",
              "headwear and headgear":"头饰帽子","jewelry and accessories":"配饰"},
    "image_composition":{"view angle":"视角","perspective/depth":"镜头效果","body in frame":"景别"},
    "posture":{"hand position":"手部动作","posture of the head":"头颈姿态","hugging":"互动",
               "carrying someone":"互动","movement of the body":"动态","arms":"手臂","legs":"腿部动作"},
}
LINK = re.compile(r"\[\[([^\]|\r\n]+)(?:\|[^\]]*)?\]\]")
HEADING = re.compile(r"^h\d[^.]*\.\s*(.+)")
IGNORE = ("see also","external links","related tag groups","related tags","more references","references")

def listed(body):
    section = ""
    links = set()
    for row in body.splitlines():
        row = row.strip()
        heading = HEADING.match(row)
        if heading:
            section = LINK.sub(r"\1",heading[1]).strip().casefold()
        if section.startswith(IGNORE) or not (heading or row.startswith(("*","|","- "))):
            continue
        # Ignore explanatory prose, example media, footnotes and See also lists.
        if not heading and row.startswith("*") and not re.match(
                r"^\*+\s*(?:!?(?:post|asset) #\d+\s*:?\s*)?(?:\[\[|\[b\]\[\[)",row,re.I):
            continue
        links,sep,_ = row.partition("]]:")
        for term in LINK.findall(links+("]]" if sep else "")):
            tag = term.lower().strip().replace(" ","_")
            if tag and not tag.startswith(("tag_group:","list_of_","help:","about:","howto:","template:","#")):
                links.add((section,tag))
    return sorted(links)


def download():
    fields = {"search[title_normalize]":"tag_group:*","search[hide_deleted]":"true",
              "only":"id,title,updated_at,body","limit":"200"}
    url = SITE+"wiki_pages.json?"+urlencode(fields)
    raw = subprocess.check_output(["curl.exe","--compressed","-A",
          "NovelAIZHOfflineLexicon/1.0 (personal, anonymous read-only)","-fsS","--max-time","45",url])
    data = json.loads(raw)
    require(0<len(data)<200 and all(r["title"].startswith("tag_group:") for r in data),"分组请求有误或截断")
    out = {"source":url,"downloaded":datetime.now().astimezone().isoformat(timespec="seconds"),
           "response_sha256":sha256(raw).hexdigest(),"pages":[]}
    for row in sorted(data,key=lambda x:x["title"]):
        body = row.pop("body")
        out["pages"].append(dict(row,links=listed(body),source=WIKI+row["title"]))
    require(all(p["title"][10:] in MAP for p in out["pages"]),"发现新分类，需先复核")
    DIR.mkdir(exist_ok=True,parents=True)
    blob=json.dumps(out,ensure_ascii=False,separators=(",",":")).encode()
    GROUPS.write_bytes(blob)
    (DIR/"groups.sha256").write_text(sha256(blob).hexdigest()+"\n",encoding="ascii")
    print(len(data),"个标签组",sum(len(p["links"]) for p in out["pages"]),"个分节链接")


def load():
    raw = GROUPS.read_bytes()
    require(sha256(raw).hexdigest()==(DIR/"groups.sha256").read_text().strip(),"Danbooru 分组摘要")
    return json.loads(raw)["pages"]


def classify(name,section,tag):
    topic,sub = MAP[name]
    if name=="eyes_tags" and section in ("emotions and expressions","one or two eyes closed","gazes"):
        return "表情","视线" if section=="gazes" else "眼神"
    if name=="character_count" and section not in ("girls","boys","others","counter tags"):
        return None
    return topic,SECTIONS.get(name,{}).get(section,sub)


def integrate(db):
    """Index source facts separately. Only project exact, type-compatible keys into facets."""
    if not GROUPS.exists():
        return
    db.executescript("""
        CREATE TABLE wiki_groups(page TEXT PRIMARY KEY,source TEXT,updated TEXT,topic TEXT,topic_zh TEXT);
        CREATE TABLE wiki_tags(page TEXT REFERENCES wiki_groups,section TEXT,tag TEXT,
            concept_id INTEGER REFERENCES concepts,PRIMARY KEY(page,section,tag)) WITHOUT ROWID;
        CREATE INDEX wiki_by_concept ON wiki_tags(concept_id);
        CREATE TABLE wiki_aliases(id INTEGER PRIMARY KEY,alias TEXT UNIQUE,norm TEXT,tag TEXT,
            concept_id INTEGER REFERENCES concepts);
        CREATE INDEX wiki_by_norm ON wiki_aliases(norm);
        CREATE INDEX wiki_by_target ON wiki_aliases(concept_id);
    """)
    def local_tag(tag,kind):
        return db.execute("""SELECT id,zh FROM concepts WHERE tag=? AND category=? AND
                          origin IN ('核心','补充')""",(tag,kind)).fetchone()

    for page in load():
        name = page["title"].removeprefix("tag_group:")
        topic,sub = MAP[name]
        db.execute("INSERT INTO wiki_groups VALUES(?,?,?,?,?)",
                   (name,page["source"],page["updated_at"],topic,sub))
        kind = ("作品" if topic=="作品" else "角色" if name=="people" else
                "元标签" if name=="metatags" else "通用")
        for section,tag in page["links"]:
            row = local_tag(tag,kind)
            db.execute("INSERT INTO wiki_tags VALUES(?,?,?,?)",(name,section,tag,row[0] if row else None))
            group = classify(name,section,tag)
            if row and group and name!="people":
                db.execute("DELETE FROM groups_map WHERE concept_id=? AND topic='待细分'",(row[0],))
                db.execute("INSERT OR IGNORE INTO groups_map VALUES(?,?,?,?,?)",
                           (row[0],*group,row[1],"Danbooru"))
    alias_file = DIR/"aliases.jsonl"
    if alias_file.exists():
        meta = json.loads((DIR/"aliases-meta.json").read_bytes())
        require(sha256(alias_file.read_bytes()).hexdigest()==meta["sha256"],"Danbooru 别名摘要")
        with alias_file.open(encoding="utf-8") as f:
            for line in f:
                src = json.loads(line)
                tag = src["tag"]
                row = local_tag(tag,"通用")
                db.execute("INSERT INTO wiki_aliases VALUES(?,?,?,?,?)",
                           (src["id"],src["alias"],key(src["alias"]),tag,row[0] if row else None))


if __name__=="__main__":
    download()
