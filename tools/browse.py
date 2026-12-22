"""Read-only category, combination and full-source queries for the local dictionary."""
from contextlib import closing
import json
import re
import sqlite3
from urllib.parse import quote

from dictionary import key, readonly, ROOT

SIZE = 10
CAT = ROOT / "private" / "分类" / "基础分类.sqlite"
LIB = ROOT / "private" / "导入" / "个人资料.sqlite"
ALIASES = {"动作":"动作姿势","姿势":"动作姿势","构图":"画面构图","服装":"服饰",
           "光影":"光影画质","天气":"环境天气","画风":"风格画风","NovelAI":"NovelAI 专项"}
GUIDE = """分类   /分类    /分类 表情    /表情 笑容    /角色 星铁    /角色 流萤
胶囊   /胶囊    /胶囊 表情 情绪    /胶囊 服饰    /分类 动作 手势
D站    /D站 表情    /D站 逆光    /D站 wink    /D站 流萤
组合   /组合 逆光    /N4.5 夏装    /N5 场景    /服装 2    /图鉴 逆光
原文   /详情 983    /原文 983    /整段 983    /法典 书房    /组合 夏装 第2页
默认查常规分册和服装分享版。用 /全部 关键词、/旧版 关键词 或 /全部 N5 关键词 可查含成人内容的分册。
/服装 按套装查，/服饰 查基础词。图鉴只显示链接，主动打开时需要联网。"""


def connect(stack, path):
    if path.is_file():
        db = stack.enter_context(closing(readonly(path)))
        db.row_factory = sqlite3.Row
        return db


def tags_for(matches):
    return list(dict.fromkeys(r["tag"] for r in matches))


def has_wiki(cat):
    return cat and cat.execute("SELECT 1 FROM sqlite_master WHERE name='wiki_groups'").fetchone()


def aliases(cat,text):
    if not has_wiki(cat):
        return []
    return cat.execute("""SELECT w.alias,w.tag,c.prompt,c.zh,c.category FROM wiki_aliases w
                       LEFT JOIN concepts c ON w.concept_id=c.id WHERE w.norm=?""",(key(text),)).fetchall()


def wiki(cat, text, page, find):
    if not has_wiki(cat):
        print("未加载 Danbooru 分组。")
        return
    topic = text.partition(" ")[0]
    if not text or cat.execute("SELECT 1 FROM groups_map WHERE topic=? AND via='Danbooru' LIMIT 1",
                               (ALIASES.get(topic,topic),)).fetchone():
        return categories(cat,text,"Danbooru",page,find)
    tags = tags_for(find(text))
    for row in aliases(cat,text):
        print(f"  {row['alias']} → {row['tag']}  [Danbooru 通用别名]")
    if not tags:
        tags = [key(text).replace(" ","_")]
    for tag in tags[:SIZE]:
        print("  "+tag+"  https://danbooru.donmai.us/wiki_pages/"+quote(tag,safe=":()"))
        alts = cat.execute("SELECT alias FROM wiki_aliases WHERE tag=? ORDER BY alias",(tag,))
        names = "、".join(a for a, in alts)
        if names:
            print("    别名  "+names)
        for name,part,url in cat.execute("""SELECT topic_zh,section,source FROM wiki_tags
                JOIN wiki_groups USING(page) WHERE tag=? ORDER BY page,section""",(tag,)):
            print(f"    {name} · {part}  {url}")


def labels(cat, tag, origin=None):
    if not cat:
        return ""
    extra = "AND origin=?" if origin else "AND origin IN ('核心','补充')"
    rows = cat.execute("SELECT DISTINCT topic,subgroup FROM facets WHERE tag=? "+extra+
                       " ORDER BY topic,subgroup", (tag,origin) if origin else (tag,))
    return "、".join(f"{t}/{s}" for t,s in rows)


def extra_matches(cat, text):
    if not cat:
        return []
    # A capsule may add another caption even if the spelling is already in the base.
    return cat.execute("""SELECT DISTINCT c.tag,c.origin,c.prompt,g.caption,c.zh
        FROM concepts c JOIN groups_map g ON c.id=g.concept_id
        WHERE c.id IN (SELECT id FROM concepts WHERE norm=?
            UNION SELECT concept_id FROM groups_map WHERE caption=?)
        AND (c.origin IN ('Langbai','本地补充') OR (g.caption=? AND g.caption!=c.zh))
        ORDER BY c.posts DESC,c.tag LIMIT 8""",(key(text),text,text)).fetchall()


def list_page(db, query, args, page, render):
    rows = db.execute(query+" LIMIT ? OFFSET ?", (*args, SIZE+1,(page-1)*SIZE)).fetchall()
    for r in rows[:SIZE]:
        render(r)
    if not rows:
        print("没有匹配项。可以缩短关键词或检查分类。")
    if len(rows)>SIZE:
        print(f"  还有结果，在原查询末尾加「 第{page+1}页」继续。")


def categories(cat, query, provider, page, find):
    via = {"Langbai":"via='Langbai'","Danbooru":"via='Danbooru'"}.get(provider,"1")
    if not query:
        print({"Langbai":"Langbai 灵感胶囊","Danbooru":"Danbooru 匹配分组"}.get(provider,"基础标签分类"),
              " · 同一词义可以跨类")
        rows = cat.execute("SELECT topic,count(DISTINCT concept_id) FROM groups_map WHERE "
                           + via + " GROUP BY topic ORDER BY topic")
        print("  " + "  ".join(f"{k} {n:,}" for k,n in rows))
        return
    topic,_,text = query.partition(" ")
    if topic=="NovelAI":
        text=text.removeprefix("专项").strip()
    topic = ALIASES.get(topic,topic)
    text = text.strip()
    sub = dict(cat.execute("SELECT subgroup,count(DISTINCT concept_id) FROM groups_map "
                           "WHERE topic=? AND "+via+" GROUP BY subgroup",(topic,)))
    if not sub:
        print("没有这个大类。输入 /胶囊 或 /分类 查看目录。")
        return
    if not text:
        print(f"【{topic}】" + "  ".join(f"{k} {n:,}" for k,n in sub.items()))
    where = ["topic=?",via]
    args = [topic]
    first,_,rest = text.partition(" ")
    if first in sub:
        where.append("subgroup=?")
        args.append(first)
        text = rest.strip()
    if text:
        matches = find(text)
        tags = tags_for(matches)
        works = [r["tag"] for r in matches if r["category"]=="作品"]
        clauses = ["instr(caption,?)","instr(zh,?)","instr(norm,?)"]
        args.extend([text,text,key(text)])
        if tags:
            clauses.append("tag IN ("+",".join("?"*len(tags))+")")
            args.extend(tags)
        if topic=="角色" and works:
            clauses.append("id IN (SELECT concept_id FROM series WHERE work IN ("+
                           ",".join("?"*len(works))+"))")
            args.extend(works)
        where.append("("+" OR ".join(clauses)+")")
    def show(r):
        works = ""
        if topic=="角色":
            names = cat.execute("SELECT work_zh,via FROM series WHERE concept_id=?",(r["id"],))
            works = "".join(" · "+w+("（本体推断）" if v=="本体推断" else "") for w,v in names)
        en = r["prompt"] or r["tag"]+"（写法待核）"
        print(f"  {r['caption_text']}  →  {en}  [{r['subs']}{works}]")
    list_page(cat,"""SELECT id,tag,prompt,coalesce(max(CASE WHEN via='Langbai' THEN caption END),
              min(caption)) AS caption_text,group_concat(DISTINCT subgroup) AS subs FROM facets
              WHERE """+" AND ".join(where)+" GROUP BY id ORDER BY posts DESC,tag,id",
              args,page,show)


def details(lib, number, mode="详情"):
    r = lib.execute("SELECT * FROM codex WHERE id=?",(number,)).fetchone()
    if not r:
        print("请输入来源记录编号，例如 /详情 983")
        return
    path = " / ".join(json.loads(r["path_json"]))
    positions = f" · {r['start']}–{r['end']}" if "start" in r.keys() else ""
    print(f"#{r['id']}  {r['title']}  [{r['model']} · {r['doc']}{positions}]")
    print(path)
    if mode in ("原文","整段") and not positions:
        print("当前使用整理版词库，未包含文档原文。以下是整理后的内容。")
    elif mode in ("原文","整段"):
        print(r["member"] or r["source"])
        start,end = r["start"],r["end"]
        if mode=="整段":
            start,end = lib.execute("SELECT start,end FROM blocks WHERE id=?",(r["block_id"],)).fetchone()
        for line, in lib.execute("SELECT text FROM lines WHERE doc=? AND pos BETWEEN ? AND ? ORDER BY pos",
                                 (r["doc"],start,end)):
            print(line)
        return
    if r["description"]:
        print(r["description"])
    if r["prompt"]:
        print(r["prompt"])
    if r["parent"]:
        print(f"所属套装  #{r['parent']}")
    for item in lib.execute("SELECT id,slot,title FROM records WHERE parent=? ORDER BY ordinal",(r["id"],)):
        print(f"  #{item['id']}  {item['slot']}  {item['title']}")
    refs = lib.execute("SELECT id,doc FROM records WHERE combo_id=? AND id<>? ORDER BY id",
                       (r["combo_id"],r["id"]))
    others = "  ".join(f"#{i} {doc}" for i,doc in refs)
    if others:
        print("同组合来源  "+others)
    if r["doc"]!="服装":
        related = lib.execute("SELECT id,title FROM records WHERE block_id=? AND id<>? ORDER BY id",
                              (r["block_id"],r["id"]))
        for i,title in related:
            print(f"同段  #{i}  {title[:55]}")
    for url, in lib.execute("SELECT url FROM previews WHERE record_id=?",(r["id"],)):
        print("同版图鉴  "+url)


def books(lib, command, text, page, find):
    if command in ("详情","原文","整段"):
        return details(lib,text.lstrip("#"),command)
    where = []
    args = []
    if command=="全部":
        model,_,rest = text.partition(" ")
        if model.upper() in ("N4.5","N5","N3"):
            command,text = model.upper(),rest.strip()
    elif command=="旧版":
        where.append("doc='旧版_2025'")
    else:
        where.append("adult_book=0")
    if command in ("N4.5","N5","N3"):
        where.append("model=?")
        args.append(command)
    if command=="法典":
        where.append("doc!='服装'")
    if command=="服装":
        if text.isdecimal():
            row=lib.execute("SELECT id FROM records WHERE type='套装' AND ordinal=?",(text,)).fetchone()
            return details(lib,row[0]) if row else print("套装编号为 1 至 32。")
        where.append("type='套装'")
    if command!="法典":
        where.append("combo_id IS NOT NULL")
    order = ""
    sort_args = []
    if text:
        raw_tags = tags_for(find(text))
        keys = {key(t) for t in raw_tags} | {key(text)}
        alternatives = ["instr(title,?)","instr(description,?)","instr(path_json,?)","instr(lower(prompt),?)",
            """combo_id IN (SELECT combo_id FROM combo_phrases cp JOIN phrases p ON p.id=cp.phrase_id
            WHERE p.normalized IN ("""+",".join("?"*len(keys))+"))"]
        args.extend([text,text,text,key(text),*sorted(keys)])
        if raw_tags:
            alternatives.append("combo_id IN (SELECT cp.combo_id FROM phrase_tags pt JOIN combo_phrases cp "
                                "ON pt.phrase_id=cp.phrase_id WHERE pt.tag IN ("+",".join("?"*len(raw_tags))+"))")
            args.extend(raw_tags)
        if command=="服装":
            alternatives.append("""id IN (SELECT parent FROM records WHERE type='单品' AND
                                 (instr(title,?) OR instr(slot,?) OR instr(lower(prompt),?)))""")
            args.extend([text,text,key(text)])
        where.append("("+" OR ".join(alternatives)+")")
        order = "(title=?) DESC,(instr(title,?)>0) DESC,(instr(path_json,?)>0) DESC,"
        sort_args = [text]*3
    def show(r):
        no = f"套装{r['ordinal']} " if r["type"]=="套装" else ""
        print(f"  #{r['id']}  {no}{r['title'][:64]}  [{r['model']} · {r['doc']} · "
              +json.loads(r["path_json"])[-1]+"]")
    print("用 /详情 编号 查看完整组合和说明，/原文 编号 回看原段。")
    filters = " AND ".join(where)
    if command=="法典":
        sql = "SELECT * FROM codex WHERE "+filters+" ORDER BY "+order+"id"
    else:
        # Apply edition and keyword filters before choosing the representative.
        sql = ("SELECT * FROM (SELECT id,ordinal,type,title,model,doc,path_json,"
               "row_number() OVER (PARTITION BY combo_id ORDER BY "+order+"id) AS rn FROM codex WHERE "+
               filters+") WHERE rn=1 ORDER BY "+order+"id")
        args = sort_args+args
    list_page(lib,sql,args+sort_args,page,show)


def links(lib, text, page, find):
    tags = tags_for(find(text))
    if not text:
        for b,n in lib.execute("SELECT book,count(*) FROM web_refs GROUP BY book"):
            print(f"  {b}  {n}")
        print("可用 /图鉴 逆光 或 /图鉴 更衣人偶 查链接。")
        return
    if not tags:
        tags = [text]
    sql = """WITH hits AS (SELECT book,code,url,row_number() OVER(PARTITION BY book ORDER BY url) AS n
        FROM web_refs WHERE instr(book,?) OR url IN (SELECT url FROM web_tags WHERE tag IN (""" + \
        ",".join("?"*len(tags)) + "))) SELECT * FROM hits ORDER BY n,book"
    list_page(lib,sql,[text,*tags],page,lambda r:print(f"  {r['book']}  {r['url']}"))


def browse(cat,lib,line,find):
    if not line.startswith(("/","／")):
        return False
    command,_,text = line[1:].strip().partition(" ")
    command = command.upper() if command.lower().startswith("n") else command
    text = text.strip()
    page = 1
    suffix = re.search(r"(?:^|\s+)第(\d{1,6})页$",text)
    if suffix:
        page = max(1,int(suffix[1]))
        text = text[:suffix.start()].strip()
    base_lookup = find
    def find(word):
        hits = [a for a in aliases(cat,word) if a["category"]]
        return hits+base_lookup(word)
    if command in ("帮助","?"):
        print(GUIDE)
    elif command.lower() in ("d站","danbooru"):
        wiki(cat,text,page,find)
    elif command in ("组合","法典","N4.5","N5","N3","全部","旧版","服装","详情","原文","整段","图鉴"):
        if not lib:
            print("未加载个人资料库。")
        elif command=="图鉴":
            links(lib,text,page,find)
        else:
            books(lib,command,text,page,find)
    elif command in ("分类","胶囊","灵感胶囊") or command in ALIASES or (
            cat and cat.execute("SELECT 1 FROM groups_map WHERE topic=? LIMIT 1",(command,)).fetchone()):
        if cat:
            if command not in ("分类","胶囊","灵感胶囊"):
                text = (command+" "+text).strip()
            categories(cat,text,"Langbai" if command.endswith("胶囊") else "",page,find)
        else:
            print("未加载分类索引。")
    else:
        return False
    return True
