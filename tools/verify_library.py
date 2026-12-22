"""Read-only checks for the pinned classification, library and Windows entry point."""
from collections import Counter
from contextlib import closing
from hashlib import sha256
import csv
import json
import subprocess
import tempfile

from browse import LIB, CAT
from dictionary import PRIMARY, OPTIONAL, ROOT, readonly
from folio import verified_files, require
from import_library import validate, summary_key, payload


def outputs(path, name):
    stats = json.loads((path.parent/name).read_bytes())
    for filename, digest in stats["sha256"].items():
        p = path.parent/filename
        require(sha256(p.read_bytes()).hexdigest()==digest, p)
    return stats


def catalog():
    stats = outputs(CAT,"统计.json")
    with closing(readonly(CAT)) as db:
        require(db.execute("pragma integrity_check").fetchone()[0]=="ok","分类完整性")
        require(not db.execute("pragma foreign_key_check").fetchall(),"分类外键")
        for src,path in [("核心",PRIMARY),("补充",OPTIONAL)]:
            with closing(readonly(path)) as baseline:
                rows = baseline.execute("SELECT tag,prompt,category FROM entries ORDER BY id")
                current = db.execute("SELECT tag,prompt,category FROM concepts WHERE origin=? ORDER BY id",(src,))
                require(all(r==next(current,None) for r in rows) and next(current,None) is None,src)
        with (ROOT/"sources/langbai/capsules.csv").open(encoding="utf-8-sig",newline="") as f:
            src = Counter((r["category"],r["subgroup"],r["zh"],r["tag"]) for r in csv.DictReader(f))
        current = Counter(db.execute("SELECT topic,subgroup,caption,tag FROM facets WHERE via='Langbai'"))
        require(src==current and sum(src.values())==4121,"胶囊逐条对照")
        for tag,topic,sub in [("smile","表情","笑容"),("wink","表情","眼神"),
                              ("backlighting","光影画质","光照"),("sobbing","表情","眼泪"),
                              ("firefly_(honkai:_star_rail)","角色","按作品")]:
            require(db.execute("SELECT 1 FROM facets WHERE tag=? AND topic=? AND subgroup=?",
                               (tag,topic,sub)).fetchone(),tag)
        no = db.execute("SELECT count(*) FROM concepts WHERE id NOT IN (SELECT concept_id FROM groups_map)")
        require(no.fetchone()[0]==0,"未归类")
        require(not db.execute("SELECT 1 FROM facets WHERE topic='表情' AND tag='lake_of_rage'").fetchone(),
                "专名误配")
        require(db.execute("SELECT count(*) FROM wiki_groups").fetchone()[0]==92, "Wiki 标签组")
        require(db.execute("SELECT count(*) FROM wiki_aliases").fetchone()[0]==8496, "通用别名")
        require(db.execute("SELECT tag FROM wiki_aliases WHERE alias='wink'").fetchone()[0]=="one_eye_closed",
                "别名方向")
        require(not db.execute("""SELECT 1 FROM wiki_tags w JOIN concepts c ON c.id=w.concept_id
                              WHERE c.tag!=w.tag""").fetchone(),"Wiki 键错位")
    print("基础键和原分类、胶囊、分类外键、导出摘要通过", stats["base"], stats["capsule_rows"],flush=True)


def books():
    stats = outputs(LIB,"导入统计.json")
    verified_files()  # Checks all three original SHA-256 digests independent of filenames.
    with closing(readonly(LIB)) as db:
        for k,v in validate(db).items():
            require(stats[k]==v,k)
        combos = dict(db.execute("SELECT id,fingerprint FROM combinations"))
        references = {}
        for rid,cid,prompt in db.execute("SELECT id,combo_id,prompt FROM records WHERE combo_id IS NOT NULL"):
            parts = db.execute("SELECT pos,kind,label,value FROM parts WHERE record_id=? ORDER BY seq",(rid,)).fetchall()
            require(summary_key(parts)==combos[cid] and payload(parts)==prompt, rid)
            references.setdefault(cid,set()).add(rid)
        with (LIB.parent/"完整组合.jsonl").open(encoding="utf-8") as f:
            for line in f:
                obj=json.loads(line)
                cid=obj["combo_id"]
                require(set(obj["records"])==references.pop(cid),cid)
                require(db.execute("SELECT prompt FROM combinations WHERE id=?",(cid,)).fetchone()[0]
                        ==obj["prompt"],cid)
        require(not references,"组合缺失")
        require(not db.execute("""SELECT id FROM phrases WHERE base_tags!='[]'
             EXCEPT SELECT phrase_id FROM phrase_tags""").fetchone(),
                "组合反查缺失")
        require(db.execute("""SELECT count(*) FROM records WHERE doc='N4.5_卷四' AND start=7581
                               AND type='原文与翻译'""").fetchone()[0]==1,"跨段译文")
        require(db.execute("""SELECT count(*) FROM parts p JOIN records r ON r.id=p.record_id
                               WHERE r.doc='N5_常规' AND p.pos=1823 AND p.kind='character'""").fetchone()[0]==2,
                "同段双角色")
    print("原件、来源范围、组合指纹、套装、JSONL 引用通过",stats["records"],stats["combinations"],flush=True)


def cli():
    checks = [
        ("微笑，流萤，剪刀手，warm_lighting",["表情/笑容","firefly (honkai: star rail)","peace sign","暖色光照"]),
        ("/分类",["角色","表情","动作姿势","服饰"]),("/胶囊",["魔法奇幻","反向提示词"]),
        ("/角色 星铁",["流萤","星（崩坏：星穹铁道）"]),("/表情 笑容",["smile","grin"]),
        ("/表情 wink",["wink"]),("/胶囊 表情 视线",["looking"]),("/动作 手势",["peace sign"]),
        ("/分类 NovelAI 专项",["改名"]),("/组合 逆光",["逆光"]),("/N4.5 夏装",["夏装1（"]),
        ("/N4.5 夏装 第2页",["夏装11（"]),("/N5 落斩",["落斩","N5_常规"]),
        ("/全部 N5 落斩",["N5_常规"]),("/旧版",["旧版_2025"]),("/服装 2",["晚宴·黑纱",":1.3)"]),
        ("/图鉴 逆光",["https://novelai.quicktagcloud.com/share/"]),
        ("/详情 983",["water gun","同版图鉴"]),("/原文 983",["夏装28","water gun"]),
        ("/整段 983",["water gun"]),("/法典 书房蝴蝶",["书房蝴蝶"]),
        ("/D站 逆光",["tag_group:lighting","backlighting"]),("/D站 wink",["wink → one_eye_closed"]),
        ("/D站 表情 笑容",["smile"]),("smiling",["Danbooru 别名","微笑"]),
        ("/D站 服饰 上衣",["shirt"]),("/D站 动作 姿势",["standing"]),
    ]
    data = "\n".join(t for t,_ in checks)+"\n\n"
    proc = subprocess.run([str(ROOT/"离线查词.cmd")],input=data.encode(),capture_output=True,
                          cwd=tempfile.gettempdir(),timeout=50,check=True)
    require(not proc.stderr, "命令行有错误")
    sections = proc.stdout.decode().split("查词 > ")[1:]
    require(len(sections)==len(checks)+1, "命令行返回数")
    for (query,words),out in zip(checks,sections):
        require(all(w in out for w in words),query)
    print("Windows 离线入口通过",len(checks),"项")


if __name__=="__main__":
    catalog()
    books()
    cli()
