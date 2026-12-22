"""Export processed rows only. Never copy a source database or a document."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from hashlib import sha256
import json
import lzma
from pathlib import Path
import re

from dictionary import readonly
from restore_library import DATABASES, PACK, VERSION, definitions

# A fixed projection and a fresh data stream prevent filenames, passwords,
# deleted SQLite pages, document lines and repeated prompt bodies from escaping.
QUERIES = {
    "catalog_rows": """SELECT id,doc,block_id,model,type,title,description,combo_id,
                       parent,slot,ordinal,path_json FROM codex ORDER BY id""",
    "segments": """WITH first AS (SELECT combo_id,min(id) rid FROM records
                    WHERE combo_id IS NOT NULL GROUP BY combo_id)
                    SELECT first.combo_id,p.seq,p.kind,p.label,p.value FROM first
                    JOIN parts p ON p.record_id=first.rid
                    WHERE kind IN ('base','character','character_uc','negative','role_label','settings')
                    ORDER BY first.combo_id,p.seq""",
}
FORBIDDEN = re.compile(r"解压密码|[a-z]:[\\/]+(?:users|qq)[\\/]|github_pat_|gh[pousr]_[A-Za-z0-9]{32,}|BEGIN (?:OPENSSH |RSA )?PRIVATE KEY|\.docx\b",re.I)


def export(name, output):
    source, layout = DATABASES[name]
    destination = output / (name + ".jsonl.xz")
    tables = definitions(layout)
    if name == "core":
        tables.pop("extra_zh")
    counts = {}
    with closing(readonly(source)) as db, lzma.open(destination, "xb", preset=2) as out:
        if db.execute("PRAGMA user_version").fetchone()[0] in (7301, VERSION):
            raise ValueError("请使用本地完整词库导出，不能使用示例库或已还原的数据包")
        for table, cols in tables.items():
            sql = QUERIES.get(table, f"SELECT {','.join(cols)} FROM {table}")
            out.write((json.dumps(table)+"\n").encode())
            count = 0
            for row in db.execute(sql):
                line = json.dumps(row, ensure_ascii=False, separators=(",",":"))
                if FORBIDDEN.search(line):
                    raise ValueError(f"请检查 {table} 第 {count+1} 条，包含不应公开的标记")
                out.write((line+"\n").encode())
                count += 1
            counts[table] = count
        if name == "library":
            expected = db.execute("SELECT count(*) FROM combinations").fetchone()[0]
            if counts["combinations"] != expected or counts["catalog_rows"] < expected:
                raise ValueError("组合数量不匹配")
    print(name, counts, destination.stat().st_size, flush=True)
    return name, dict(tables=counts, bytes=destination.stat().st_size,
                      sha256=sha256(destination.read_bytes()).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=PACK)
    folder = parser.parse_args().output
    folder.mkdir(exist_ok=True, parents=True)
    if any(folder.iterdir()):
        parser.error("请用 --output 指定空目录，确认核对后再更新仓库数据")
    with ThreadPoolExecutor(max_workers=4) as pool:
        files = dict(pool.map(lambda key: export(key,folder), DATABASES))
    manifest = {"version":VERSION, "files":files}
    (folder / "manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf8",newline="\n")


if __name__ == "__main__":
    main()
