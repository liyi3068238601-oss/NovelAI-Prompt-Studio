"""Shared by the offline builder and the read-only dictionary check."""
from pathlib import Path
import re
import sqlite3
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
PRIMARY = ROOT / "data" / "核心词库.sqlite"
OPTIONAL = ROOT / "optional" / "langbai" / "补充词库.sqlite"
HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
RESERVED = re.compile(r"[|{}\[\]]|::")
FACES = re.compile(r"(?:[^\w\s]|[ouxt0])_(?:[^\w\s]|[ouxt0])\Z")


def spaces(tag):
    return tag if FACES.fullmatch(tag) else tag.replace("_", " ")


def key(s):
    return " ".join(spaces(unicodedata.normalize("NFKC", s).casefold().strip()).split())


def readonly(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("PRAGMA query_only=ON")
    return db
