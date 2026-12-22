"""Small offline check for bilingual data. Opens both databases read-only."""
from contextlib import closing, ExitStack
import re
import sqlite3
import sys

from dictionary import key, PRIMARY, OPTIONAL, readonly
from browse import browse, CAT, LIB, connect, labels, extra_matches, aliases


def search(dbs, text, limit=8):
    word = key(text)
    if not word:
        return []
    modes = [
        ("t.term = ?", (word,)),
        ("t.term >= ? AND t.term < ?", (word, word + "\U0010ffff")),
        ("instr(t.term, ?) > 0", (word,)),
    ]
    for clause, params in modes:
        results = {}
        for db in dbs:
            query = """
                SELECT e.*, min(t.kind) AS matched, t.variant, t.source
                FROM terms t JOIN entries e ON e.id=t.entry_id
                WHERE """ + clause + """
                GROUP BY e.id ORDER BY matched=0 DESC, t.source='本地检索' DESC,
                                       matched, e.posts DESC, e.id LIMIT ?
            """
            for r in db.execute(query, (*params, limit)):
                results[r["tag"]] = dict(r)
        if len(dbs) == 2:
            core, optional = dbs
            for (tag,) in optional.execute("SELECT t.tag FROM extra_zh t WHERE " + clause +
                                           " ORDER BY t.term, t.tag LIMIT ?", (*params, limit)):
                if tag not in results:
                    row = core.execute("SELECT * FROM entries WHERE tag=?", (tag,)).fetchone()
                    if row:
                        results[tag] = dict(row, matched=1, source="Langbai", variant="")
            for tag, r in results.items():
                if not r["has_han"] and r["zh_source"] != "Langbai":
                    alt = optional.execute("SELECT zh FROM extra_zh WHERE tag=?", (tag,)).fetchone()
                    if alt:
                        r.update(zh=alt[0], zh_source="Langbai", has_han=1)
        if results:
            return sorted(results.values(), key=lambda r: (
                r["matched"] != 0, r["source"] != "本地检索", r["matched"],
                r["zh_source"] == "Langbai", -r["posts"], r["tag"]))[:limit]
    return []


def show(dbs, line, cat=None, lib=None):
    if browse(cat,lib,line.strip(),lambda t:search(dbs,t)):
        return
    for text in re.split(r"[,，、\n]", line):
        if not text.strip():
            continue
        found = search(dbs, text)
        print(f"\n【{text.strip()}】")
        extra = extra_matches(cat,text.strip())
        links = aliases(cat,text)
        for r in links:
            target = r["prompt"] or r["tag"]
            print(f"  Danbooru 别名  {r['alias']} → {target}  [{r['zh'] or '本地译名待补'}]")
        if not found and not extra and not links:
            print("  未收录。")
        for r in extra:
            print(f"  {r['caption']}  →  {r['prompt'] or r['tag']}  [{labels(cat,r['tag'],r['origin'])}]")
        for r in found:
            en = r["prompt"] or f"原名 {r['tag']}（写法待核）"
            model = " · " + r["models"] if r["models"] else ""
            via = f" · 检索词 {r['variant']}" if r["matched"] >= 2 else ""
            group = labels(cat,r["tag"]) or r["category"]
            print(f"  {r['zh']}  →  {en}  [{group} · {r['zh_source']}{model}{via}]")
            if r["usage"] or r["note"]:
                print("    " + (r["usage"] or r["note"]))


def main():
    with ExitStack() as stack:
        paths = [PRIMARY] + ([OPTIONAL] if OPTIONAL.is_file() else [])
        dbs = [stack.enter_context(closing(readonly(path))) for path in paths]
        for db in dbs:
            db.row_factory = sqlite3.Row
        cat,lib = connect(stack,CAT),connect(stack,LIB)
        if len(sys.argv) > 1:
            show(dbs, " ".join(sys.argv[1:]),cat,lib)
            return
        print("离线中英查词  ·  " + " + ".join(p.stem for p in paths))
        print("输入中文、英文或别名，多个词用逗号隔开。直接按回车退出。")
        print("示例   流萤，逆光，depth_of_field，剪刀手")
        if cat:
            print("分类   /分类    /胶囊    /角色 星铁    /表情 笑容    /动作 手势    /D站 逆光")
        if lib:
            print("组合   /N4.5 夏装    /N5 场景    /服装 2    /图鉴 逆光    /帮助")
        print("词库含成人向词条。英文写法供参考，未验证每个模型的识别效果。")
        while True:
            try:
                line = input("\n查词 > ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if not line:
                break
            show(dbs,line,cat,lib)


if __name__ == "__main__":
    main()
