"""工作台的本地查询。每次调用使用自己的只读连接，不启动服务，不修改任何数据库。"""
from collections import Counter
from contextlib import closing
from copy import deepcopy
from functools import lru_cache
import json
import sqlite3

if __package__:
    from .dictionary import ROOT, PRIMARY, OPTIONAL, key, readonly
else:
    from dictionary import ROOT, PRIMARY, OPTIONAL, key, readonly


CAT = ROOT / "private/分类/基础分类.sqlite"
LIB = ROOT / "private/导入/个人资料.sqlite"
TOPICS = {"服装": "服饰", "动作": "动作姿势", "姿势": "动作姿势", "构图": "画面构图",
          "光影": "光影画质", "画风": "风格画风", "天气": "环境天气"}
FIELDS = ("tag", "zh", "prompt", "topic", "subgroup", "posts")


def _int(text, default, maximum):
    if not text:
        return default
    return min(maximum, max(1, int(text)))


def _attach(db, schema, path):
    db.execute(f"ATTACH DATABASE ? AS {schema}", (path.as_uri() + "?mode=ro",))


def _placeholders(items):
    return ",".join("?" for _ in items)


@lru_cache(maxsize=2)
def _topics(capsule):
    clause = "WHERE via='Langbai'" if capsule else ""
    with closing(readonly(CAT)) as db:
        db.execute("PRAGMA temp_store=MEMORY")
        data = {name: dict(topic=name, count=count, subs=[]) for name, count in db.execute(
            f"SELECT topic,count(DISTINCT concept_id) FROM groups_map {clause} GROUP BY topic")}
        for topic, name, count in db.execute(f"""SELECT topic,subgroup,count(DISTINCT concept_id)
               FROM groups_map {clause} GROUP BY topic,subgroup ORDER BY topic,subgroup"""):
            data[topic]["subs"].append(dict(name=name, count=count))
    return list(data.values())


def _group_filter(topic, sub, capsule):
    tests, args = [], []
    for col, value in (("topic", topic), ("subgroup", sub), ("via", "Langbai" if capsule else "")):
        if value:
            tests.append(f"{col}=?")
            args.append(value)
    return " AND ".join(tests) or "1", tuple(args)


@lru_cache(maxsize=2)
def _directory(capsule):
    with closing(readonly(CAT)) as db:
        where = "WHERE via='Langbai'" if capsule else ""
        return tuple(db.execute(f"SELECT DISTINCT topic,subgroup FROM groups_map {where}"))


def _category(word, topic="", sub="", capsule=False):
    """把明确的目录名视为浏览条件，允许输入“表情 笑容”或“角色 星铁”。"""
    if not word:
        return word, topic, sub
    head, _, rest = word.partition(" ")
    name = TOPICS.get(head, head)
    pairs = _directory(capsule)
    if name and (not topic or name == topic) and any(t == name for t, _ in pairs):
        topic, word = name, rest
    if word and not sub:
        matches = [t for t,s in pairs if s == word and (not topic or topic == t)]
        if len(matches) == 1:
            topic, sub, word = matches[0], word, ""
    return word, topic, sub


def _cards(db, ids, filters=("1", ()), field="", hints=None):
    """按候选顺序返回词义，同一词义的多份分类依据仅显示一次。"""
    if not ids:
        return []
    where, args = filters
    rows = db.execute(f"""SELECT id,tag,zh,prompt,topic,subgroup,posts,caption,via,category
        FROM facets WHERE id IN ({_placeholders(ids)}) AND {where}
        ORDER BY (topic='反向提示词')=(?='negative') DESC,
                 via='本地补充' DESC,via='Langbai' DESC,via='Danbooru' DESC,topic,subgroup""",
        (*ids, *args, field))
    cards = {}
    for r in rows:
        i = r["id"]
        if i in cards:
            continue
        item = {k:r[k] for k in FIELDS}
        item["kind"] = "tag"
        if r["caption"] and ("Langbai" in args or not item["zh"]):
            item["zh"] = r["caption"]
        if hints and hints.get(i):
            item["note"] = hints[i]
        elif r["category"] == "角色":
            work = db.execute("SELECT work_zh,via FROM series WHERE concept_id=?", (i,)).fetchone()
            if work:
                item["note"] = work[0] + ("（本体推断）" if work[1] == "本体推断" else "")
        elif not item["prompt"]:
            item["note"] = "原名含特殊符号，写法待核实"
        cards[i] = item
    return [cards[i] for i in ids if i in cards]


def _matches(db, word, *, exact=False, contains=False, cap=200):
    """先走规范键和双语词表的索引，包含查找仅在没有前缀结果时启用。"""
    best, hints = {}, {}
    def keep(i, rank, note=""):
        if i is not None and rank < best.get(i, 100):
            best[i] = rank
            hints[i] = note

    def clause(col):
        if contains:
            return f"instr({col},?)", (word,)
        if exact:
            return f"{col}=?", (word,)
        return f"{col}>=? AND {col}<?", (word, word + chr(0x10ffff))

    for table, col, ident in (("concepts","norm","id"),("groups_map","caption","concept_id")):
        where, args = clause(col)
        if contains and table == "concepts":
            # 两库的 terms 同时包含原键和提示词写法。
            continue
        if contains:
            # 补上两库以外的胶囊译名。
            where += " AND via='Langbai' AND topic NOT IN ('角色','作品','画师')"
        for i, term in db.execute(f"SELECT {ident},{col} FROM {table} WHERE {where} LIMIT ?",
                                  (*args, cap)):
            keep(i, 1 if term == word else 6 if contains else 3)
    where, args = clause("norm")
    for i, alias, term in db.execute(f"""SELECT concept_id,alias,norm FROM wiki_aliases
                                         WHERE {where} LIMIT ?""", (*args, cap)):
        keep(i, 0 if term == word else 5, "Danbooru 别名 · " + alias)
    where, args = clause("t.term")
    order = ""
    if len(word) < 3 and cap > 0 and not exact and not contains:
        # 一字前缀可对应上千条，截断前优先保留精确词和别名，如“星”。
        order = "ORDER BY (t.term=?) DESC,t.entry_id"
        args += (word,)
    for schema, origin in (("core","核心"), ("extra","补充")):
        # 词表与分类库按原键和来源关联。不能假设两份数据的数字 ID 相同。
        sql = f"""SELECT c.id,m.term,m.kind,m.source,m.variant FROM
            (SELECT t.term,t.entry_id,t.kind,t.source,t.variant FROM {schema}.terms t
             INDEXED BY search_key WHERE {where} {order} LIMIT ?) m
            JOIN {schema}.entries e ON e.id=m.entry_id
            JOIN concepts c ON c.tag=e.tag AND c.origin=?"""
        for i, term, kind, source, variant in db.execute(sql, (*args, cap, origin)):
            priority = (0 if source == "本地检索" else 1 if kind < 2 else 2) if term == word else (
                6 if contains else 3 if kind < 2 else 4)
            keep(i, priority, "别名 · " + variant if kind >= 2 else "")
    return best, hints


def _work(db, word):
    # 支持“星铁”“星铁 流萤”和“星铁流萤”，只接受明确的作品原名或别名。
    prefixes = [word[:i].rstrip(" :：") for i in range(min(40, len(word)), 1, -1)
                if i == len(word) or word[i] in " :：" or "\u3400" <= word[i-1] <= "\u9fff"]
    if not prefixes:
        return None, ""
    options = {}
    for schema in ("core","extra"):
        for term, tag in db.execute(f"""SELECT t.term,e.tag FROM {schema}.terms t
            JOIN {schema}.entries e ON e.id=t.entry_id WHERE e.category='作品'
            AND t.term IN ({_placeholders(prefixes)})""", prefixes):
            options.setdefault(term, set()).add(tag)
    for p in prefixes:
        if len(options.get(p, ())) == 1:
            return next(iter(options[p])), word[len(p):].lstrip(" :：")
    return None, ""


def _find(db, word, filters, field, count, suggestions=False, offset=0):
    where, args = filters
    work, tail = _work(db, word)
    scoped = bool(args and args[0] not in ("角色","画师","作品"))
    cap = max(150, count * 3) if suggestions else -1
    best, hints = _matches(db, word, cap=cap)
    if work:
        if tail:
            extra, notes = _matches(db, tail, cap=cap)
            for i, zh, norm in db.execute("""SELECT id,zh,norm FROM series JOIN concepts
                     ON concept_id=id WHERE work=?""", (work,)):
                # 单字如“星”可能同时是作品名的一部分，不能靠全称包含关系匹配。
                name = key(zh).split("(")[0].strip()
                if name == tail:
                    best[i] = 0
                elif i in extra or name.startswith(tail) or norm.startswith(tail):
                    best[i] = extra.get(i, 3)
                elif tail in name:
                    best[i] = 6
                if i in best:
                    hints[i] = notes.get(i)
        else:
            for i, in db.execute("SELECT concept_id FROM series WHERE work=?", (work,)):
                best[i] = min(best.get(i, 3), 1 if field == "character" else 2)
    if scoped:
        # 选定小范围时同时匹配中间词，例如在表情内输入“笑”能找到“微笑”。
        for i, in db.execute(f"""SELECT id FROM groups_map CROSS JOIN concepts
                ON id=concept_id WHERE {where} AND
                (instr(zh,?) OR instr(caption,?) OR instr(norm,?))""", (*args,word,word,word)):
            best.setdefault(i, 6)
    if not best and not work and not scoped and len(word) >= 2:
        best, hints = _matches(db, word, contains=True, cap=cap)
    if not best:
        return []
    priorities = []
    negative = {r[0] for r in db.execute(
        "SELECT concept_id FROM groups_map WHERE topic='反向提示词'")} if field == "negative" else set()
    ids = list(best)
    for start in range(0, len(ids), 800):
        chunk = ids[start:start+800]
        sql = f"""SELECT id,category,posts,tag FROM concepts WHERE id IN ({_placeholders(chunk)})"""
        if where != "1":
            sql += f" AND EXISTS (SELECT 1 FROM groups_map WHERE concept_id=concepts.id AND {where})"
        for i, kind, n, t in db.execute(sql, (*chunk, *args)):
            bias = 0 if kind in ("通用","NAI","补充短语","胶囊词","自用短语") else 1
            if field == "character" and kind == "角色":
                bias = -1
            if i in negative:
                bias = -1
            priorities.append((best[i], bias, -n, t, i))
    chosen = [r[-1] for r in sorted(priorities)[offset:offset+count]]
    return _cards(db, chosen, filters, field, hints)


def _browse_ids(db, filters, offset, count):
    where, args = filters
    if not args or where == "topic=?" and args[0] in ("角色","画师","作品"):
        sql = "SELECT id FROM concepts" + (" WHERE category=?" if args else "")
    else:
        sql = f"""SELECT id FROM groups_map JOIN concepts ON id=concept_id
            WHERE {where} GROUP BY concept_id"""
    sql += " ORDER BY posts DESC,id LIMIT ? OFFSET ?"
    return tuple(r[0] for r in db.execute(sql, (*args, count, offset)))


@lru_cache(maxsize=40)
def _head(filters):
    # 缓存的是目录前几页的数字 ID，不在线程间共享连接或游标。
    with closing(readonly(CAT)) as db:
        db.execute("PRAGMA temp_store=MEMORY")
        return _browse_ids(db, filters, 0, 1000)


def _browse(db, filters, offset, count):
    ids = (_head(filters)[offset:offset+count] if offset+count <= 1000 else
           _browse_ids(db, filters, offset, count))
    return _cards(db, ids, filters)


def _combo(row):
    result = {k:row[k] for k in ("id","title","model","doc","description","prompt")}
    result["topic"] = "服装" if row["doc"] == "服装" else json.loads(row["path_json"])[-1]
    return result


def _detail(db, ident):
    row = db.execute("SELECT * FROM books.codex WHERE id=?", (ident,)).fetchone()
    if not row:
        raise ValueError("找不到该组合")
    result = _combo(row)
    result["parts"] = [dict(r) for r in db.execute("""SELECT kind,label,value FROM books.parts
                    WHERE record_id=? ORDER BY seq""", (ident,))]
    result["raw"] = ""
    result["processed"] = "start" not in row.keys()
    if not result["processed"]:
        result["raw"] = "\n".join(r[0] for r in db.execute("""SELECT text FROM books.lines
            WHERE doc=? AND pos BETWEEN ? AND ? ORDER BY pos""", (row["doc"],row["start"],row["end"])))
    result["urls"] = [r[0] for r in db.execute("SELECT url FROM books.previews WHERE record_id=?", (ident,))]
    result["items"] = [dict(r) for r in db.execute("""SELECT id,title,slot,prompt FROM books.records
                      WHERE parent=? ORDER BY ordinal""", (ident,))]
    return result


def _combos(db, word, params, offset, count, quick=False):
    scope, model, category = (params.get(k,"") for k in ("scope","model","category"))
    codex = params.get("view") == "codex"
    tests = (["type!='空白模板'", "(prompt!='' OR description!='')"] if codex
             else ["combo_id IS NOT NULL"])
    args = []
    if scope == "outfit":
        tests.append("type='套装'")
    elif scope != "all":
        tests.append("adult_book=0")
    if model:
        tests.append("(model=? OR doc='服装')")
        args.append(model)
    if category:
        paths = {"服装": ("服装","服饰"), "场景": ("场景",), "动作": ("动作","互动","姿势","战斗")}
        names = paths.get(category, (category,))
        parts = ["instr(path_json,?)" for _ in names]
        if category == "服装":
            parts.append("doc='服装'")
        if codex:
            parts.append("type=?")
        tests.append("(" + " OR ".join(parts) + ")")
        args.extend(names)
        if codex:
            args.append(category)
    order = ""
    if word:
        terms = ["instr(lower(title),?)","instr(lower(path_json),?)"]
        args.extend([word,word])
        if not quick:
            terms.extend(["instr(lower(description),?)","instr(lower(prompt),?)"])
            args.extend([word,word])
            if codex:
                terms.append("instr(type,?)")
                args.append(word)
            raw = params.get("q", "").strip().lower()
            if raw and raw != word:
                terms.extend(["instr(lower(title),?)","instr(lower(prompt),?)"])
                args.extend([raw,raw])
            ids, _ = _matches(db, word, exact=True, cap=20)
            if ids:
                terms.append(f"""combo_id IN (SELECT cp.combo_id FROM concepts c
                    JOIN books.phrase_tags pt ON pt.tag=c.tag
                    JOIN books.combo_phrases cp ON cp.phrase_id=pt.phrase_id
                    WHERE c.id IN ({_placeholders(ids)}))""")
                args.extend(ids)
            if scope == "outfit":
                terms.append("""id IN (SELECT parent FROM books.records WHERE type='单品'
                    AND (instr(lower(title),?) OR instr(slot,?) OR instr(lower(prompt),?)))""")
                args.extend([word]*3)
        tests.append("("+" OR ".join(terms)+")")
        order = "(lower(title)=?) DESC,(instr(lower(title),?)=1) DESC,(instr(lower(title),?)>0) DESC,"
        args.extend([word]*3)
    # 法典浏览按来源记录逐条展示。普通组合仍在筛选版本后按组合编号去重。
    identity = "id" if codex else "combo_id"
    sql = f"""SELECT id,{identity} FROM books.codex WHERE {' AND '.join(tests)} ORDER BY {order}id"""
    seen, items = set(), []
    for ident, combo in db.execute(sql, args):
        if combo in seen:
            continue
        seen.add(combo)
        if len(seen) <= offset:
            continue
        row = db.execute("SELECT * FROM books.codex WHERE id=?", (ident,)).fetchone()
        item = _combo(row)
        if codex:
            item["type"] = row["type"]
        if quick:
            item = dict(kind="combo", **{k:item[k] for k in ("id","title","model","topic")})
        items.append(item)
        if len(items) == count:
            break
    return items


def _related(db, word, limit):
    ids, _ = _matches(db, word, exact=True, cap=10)
    if not ids:
        return []
    tags = {r[0] for r in db.execute(f"""SELECT tag FROM concepts
            WHERE id IN ({_placeholders(ids)})""", tuple(ids))}
    # 限定常规卷和分享版。相同组合的多份来源只投一票。
    rows = db.execute(f"""WITH hits AS (
        SELECT DISTINCT cp.combo_id FROM books.phrase_tags t
        JOIN books.combo_phrases cp ON t.phrase_id=cp.phrase_id
        WHERE t.tag IN ({_placeholders(tags)}) AND EXISTS
            (SELECT 1 FROM books.records r JOIN books.documents d ON d.id=r.doc
             WHERE r.combo_id=cp.combo_id AND d.adult_book=0))
        SELECT hits.combo_id,p.base_tags FROM hits JOIN books.combo_phrases a USING(combo_id)
        JOIN books.phrases p ON p.id=a.phrase_id WHERE p.base_tags!='[]'""", tuple(tags))
    combos = {}
    for cid, choices in rows:
        combos.setdefault(cid,set()).update(json.loads(choices))
    skip = tags | set("1girl 1boy solo masterpiece highres best_quality very_aesthetic absurdres "
                      "looking_at_viewer multiple_girls 2girls artist_name signature watermark".split())
    freq = Counter(t for group in combos.values() for t in group if t not in skip)
    chosen, hints = [], {}
    for t, n in sorted(freq.items(), key=lambda item: (-item[1],item[0]))[:100]:
        match = db.execute("""SELECT id FROM concepts WHERE tag=? AND category IN
            ('通用','胶囊词','自用短语','补充短语') AND prompt!='' LIMIT 1""", (t,)).fetchone()
        if match:
            chosen.append(match[0])
            hints[match[0]] = f"在 {n} 组常规组合中共同出现"
        if len(chosen) >= limit:
            break
    return _cards(db, chosen, hints=hints)


def _identities(params):
    """Resolve exact, unambiguous character tags. Never use prefix matches for locks."""
    result = {}
    with closing(readonly(CAT)) as db:
        _attach(db, "core", PRIMARY)
        _attach(db, "extra", OPTIONAL)
        for value in [v for k, v in params.items() if k != 'known'][:48]:
            word = key(value)
            if not word or len(word) > 160:
                continue
            rows = db.execute("SELECT prompt,category FROM concepts WHERE norm=?", (word,)).fetchall()
            if not rows:
                matches, _ = _matches(db, word, exact=True, cap=40)
                if matches:
                    best = min(matches.values())
                    ids = [i for i, rank in matches.items() if rank == best]
                    rows = db.execute(f"SELECT prompt,category FROM concepts WHERE id IN ({_placeholders(ids)})",
                                      ids).fetchall()
            choices = {(name, kind) for name, kind in rows}
            if len(choices) == 1 and rows[0][1] == "角色" and rows[0][0]:
                result[value] = rows[0][0]
            elif choices and params.get("known") == "1":
                result[value] = None
    return result


def handle(path, params):
    """接收扁平字符串参数，返回可直接 JSON 编码的结果。"""
    if path == "/api/identities":
        return _identities(params)
    if path == "/api/pools":
        if __package__:
            from . import studio_pools
        else:
            import studio_pools
        return studio_pools.handle(params)
    if path == "/api/labels":
        words = [key(value) for value in list(params.values())[:100] if value.strip()]
        if not words:
            return {}
        with closing(readonly(CAT)) as db:
            # Label an entire roll in one indexed query. Prefer the most used spelling.
            return dict(db.execute(f"""SELECT norm,zh FROM concepts
                    WHERE norm IN ({_placeholders(words)}) AND zh != ''
                    ORDER BY posts ASC""", words))
    capsule = params.get("capsule") == "1"
    if path == "/api/topics":
        return {"items": deepcopy(_topics(capsule))}
    word = key(params.get("q","").strip()[:160])
    page = _int(params.get("page"), 1, 100000)
    defaults = {"suggest":10, "combos":20, "tags":40, "related":12}
    limit = _int(params.get("limit"), defaults.get(path.rsplit("/",1)[-1],10), 100)
    offset = (page-1)*limit
    with closing(readonly(CAT)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA temp_store=MEMORY")
        if path != "/api/tags":
            _attach(db, "books", LIB)
        if path == "/api/detail":
            return _detail(db, int(params.get("id","0")))
        if word or path == "/api/related":
            _attach(db, "core", PRIMARY)
            _attach(db, "extra", OPTIONAL)
        if path == "/api/related":
            tag = key(params.get("tag","")[:160])
            return {"items": _related(db, tag, limit) if tag else []}
        if path == "/api/combos":
            items = _combos(db, word, params, offset, limit + 1)
        elif path == "/api/tags":
            topic = params.get("topic","")
            word, topic, sub = _category(word, TOPICS.get(topic,topic), params.get("sub",""), capsule)
            filters = _group_filter(topic, sub, capsule)
            items = (_find(db,word,filters,"",limit+1,offset=offset) if word
                     else _browse(db,filters,offset,limit+1))
        elif path == "/api/suggest":
            field = params.get("field","positive")
            word, topic, sub = _category(word)
            if not word:
                curated = not topic and field != "character"
                topic = topic or {"negative":"反向提示词", "character":"角色"}.get(field,"表情")
                return {"items": _browse(db,_group_filter(topic,sub,curated),0,limit)}
            items = _find(db, word, _group_filter(topic,sub,False), field, limit, True)
            if len(word) > 1 and field != "negative" and not topic:
                combos = _combos(db, word, {"model": params.get("model","")}, 0, 2, quick=True)
                pos = 0 if combos and not word.isascii() and key(combos[0]["title"]).startswith(word) and not any(
                    word in (key(t["zh"]),key(t["tag"])) for t in items) else min(4, len(items))
                items[pos:pos] = combos
            return {"items": items[:limit]}
        else:
            raise ValueError("未知查询")
        return {"items": items[:limit], "more": len(items) > limit}
