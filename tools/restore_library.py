"""Restore the four runtime databases from the curated, data-only snapshot."""
import argparse
from contextlib import closing
from hashlib import file_digest
import json
import lzma
from pathlib import Path
import shutil
import sqlite3
import tempfile

from dictionary import ROOT, PRIMARY, OPTIONAL, readonly
from studio_queries import CAT, LIB

VERSION = 7302
PACK = ROOT / "library"
SCHEMA = (ROOT / "tools/portable.sql").read_text(encoding="utf8")
DATABASES = {
    "core": (PRIMARY, "dictionary"), "extra": (OPTIONAL, "dictionary"),
    "catalog": (CAT, "catalog"), "library": (LIB, "library"),
}


def schema(layout):
    return SCHEMA.split(f"-- [{layout}]\n",1)[1].split("-- [",1)[0].split("-- indexes\n",1)


def definitions(layout):
    with closing(sqlite3.connect(":memory:")) as db:
        db.executescript(schema(layout)[0])
        return {table:[row[1] for row in db.execute(f"PRAGMA table_info({table})")]
                for table, in db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY rowid")}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def manifest():
    meta = json.loads((PACK / "manifest.json").read_bytes())
    require(meta["version"] == VERSION and set(meta["files"]) == set(DATABASES), "词库格式不匹配")
    for name, info in meta["files"].items():
        path = PACK / (name + ".jsonl.xz")
        with path.open("rb") as f:
            digest = file_digest(f, "sha256").hexdigest()
        require(path.stat().st_size == info["bytes"] and digest == info["sha256"],
                f"{name} 数据包校验失败，请重新下载仓库")
    return meta["files"]


def check_file(path, name, info):
    with closing(readonly(path)) as db:
        require(db.execute("PRAGMA user_version").fetchone()[0] == VERSION, f"{name} 不是整理版")
        require(db.execute("PRAGMA quick_check").fetchone() == ("ok",), f"{name} 完整性异常")
        require(not db.execute("PRAGMA foreign_key_check").fetchone(), f"{name} 关联异常")
        layout = DATABASES[name][1]
        for table in definitions(layout):
            expected = info["tables"].get(table,0)
            require(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == expected,
                    f"{name}/{table} 行数不符")
        if name == "library":
            denied = {"lines","blocks","sections"}
            require(not denied.intersection(row[0] for row in db.execute("SELECT name FROM sqlite_master")),
                    "整理版不应包含原文表")
            require(not db.execute("""SELECT 1 FROM combinations c WHERE NOT EXISTS
                (SELECT 1 FROM segments WHERE combo_id=c.id)""").fetchone(), "有组合缺少提示段")


def build(name, info, target):
    layout = DATABASES[name][1]
    before, after = schema(layout)
    tables = definitions(layout)
    if name == "core":
        tables.pop("extra_zh")
    require(tables.keys() == info["tables"].keys(), f"{name} 表清单不匹配")
    with closing(sqlite3.connect(target)) as db, lzma.open(PACK / (name + ".jsonl.xz"),"rt",encoding="utf8") as data:
        # Temporary databases only. Publish after validation of all four.
        db.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-96000;\n"+before)
        for table, columns in tables.items():
            require(json.loads(data.readline()) == table, f"{name} 分段不匹配")
            insert = f"INSERT INTO {table} VALUES({','.join('?' for _ in columns)})"
            count = info["tables"][table]
            db.executemany(insert,(json.loads(data.readline()) for _ in range(count)))
        require(not data.readline(), f"{name} 出现未声明的附加内容")
        db.executescript(after + f"\nPRAGMA user_version={VERSION}; ANALYZE;")
        db.commit()
    check_file(target,name,info)
    print(f"{name} 已验证",flush=True)


def restore(check_only=False):
    files = manifest()
    if check_only:
        for name,(path,_) in DATABASES.items():
            check_file(path,name,files[name])
        print("四个整理版数据库与分包清单核对通过。")
        return
    if any(p.exists() or p.is_symlink() for p,_ in DATABASES.values()):
        raise ValueError("本目录已有词库，未覆盖。已有完整库可直接启动，换机恢复请在全新的项目副本中执行。")
    print("首次启动，正在离线还原词库。请等待四项校验完成…",flush=True)
    with tempfile.TemporaryDirectory(dir=ROOT,prefix=".restore-") as temp:
        stages = {}
        for name,(path,_) in DATABASES.items():
            staged = Path(temp) / (name+".sqlite")
            build(name,files[name],staged)
            stages[path] = staged
        created = []
        try:
            for path,staged in stages.items():
                path.parent.mkdir(parents=True,exist_ok=True)
                # Exclusive creation remains safe if another process won the race.
                with path.open("xb") as dst:
                    created.append(path)
                    with open(staged,"rb") as src:
                        shutil.copyfileobj(src,dst,1024*1024)
        except BaseException:
            for path in created:
                path.unlink(missing_ok=True)
            raise
    print("三层整理词库已还原。原始文档、法典段落及浏览器记录不在数据包内。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check",action="store_true",help="只读核验已恢复的整理版数据库")
    args = parser.parse_args()
    try:
        restore(args.check)
    except (OSError, ValueError, sqlite3.Error, lzma.LZMAError, EOFError) as error:
        parser.exit(1,f"未完成。{error}\n")
