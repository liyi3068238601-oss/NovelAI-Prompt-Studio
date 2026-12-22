"""为本机词典建立 Quick Tag Cloud 公开例图链接。只下载固定版的公开 JSON 到内存。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
from contextlib import closing


HOME = Path(__file__).resolve().parents[1]
OUTPUT = HOME / "private/web"
DICTIONARIES = ("data/核心词库.sqlite", "optional/langbai/补充词库.sqlite")
RELEASE = "r2-95e256dd858b0673adca0b1db7418d22ed90f2cb959a97e79a82d3b2cc566b0f"
WEB = "https://novelai.quicktagcloud.com/"
ASSETS = "https://assets.quicktagcloud.com/data/v2/"
ROOT = ASSETS + "releases/" + RELEASE + "/"
BOOKS = ("kisegaeningyou", "qianteng", "composition_style", "raven_composition")
SKIP = frozenset("""
    solo solo_focus multiple_girls multiple_boys multiple_others no_humans 1other
    female male girl boy best_quality amazing_quality very_aesthetic highres absurdres
    masterpiece newest recent general safe rating:general rating:safe
""".split())
RESTRICTED_PATH = re.compile(r"nsfw|r[-_ ]?18|重口|受限|成人", re.I)
WEIGHT = re.compile(r"(-?(?:\d+(?:\.\d*)?|\.\d+))\s*::")
PAREN_WEIGHT = re.compile(r"(?<!\\)\(([^()]+):\s*(-?(?:\d+(?:\.\d*)?|\.\d+))\)")


def remote(name):
    # 只允许常量文件名。禁读 .curlrc，禁重定向，不发送本机词典或用户输入。
    url = ROOT + name
    body = subprocess.check_output([
        "curl.exe", "-q", "-fsS", "--proto", "=https", "--max-time", "30",
        "--max-filesize", "10000000", "--retry", "1", url,
    ])
    return body


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verified_catalog():
    blob = remote("manifest.json")
    manifest = json.loads(blob)
    files = manifest["files"]
    # 上游 tools/r2_data_protocol.py 的 v2 发布摘要覆盖每个文件名、摘要和字节数。
    h = hashlib.sha256(b"r2-cas-v2\n")
    for name, item in sorted(files.items()):
        h.update(f"{name}\0{item['sha256']}\0{item['size']}\n".encode())
    if (manifest["schemaVersion"] != 2 or manifest["release"] != RELEASE
            or manifest["contentHash"] != h.hexdigest() or RELEASE != "r2-" + h.hexdigest()):
        raise ValueError("版本清单与固定发布摘要不符")
    sources = {"manifest.json": {"sha256": digest(blob), "size": len(blob)}}

    def read(name):
        expected = files[name]
        raw = remote(name)
        if len(raw) != expected["size"] or digest(raw) != expected["sha256"]:
            raise ValueError(f"{name} 长度或 SHA-256 不符")
        sources[name] = expected
        return json.loads(raw)

    return read, sources


def normalize(word):
    return "_".join(word.lower().replace("_", " ").split())


def dictionary():
    # 只匹配原键和本地表给出的英文写法。不同原键冲突时不猜测。
    keys, characters = {}, {}
    for rel in DICTIONARIES:
        dbfile = HOME / rel
        if not dbfile.exists() and rel.startswith("optional/"):
            continue
        with closing(sqlite3.connect(dbfile.as_uri() + "?mode=ro", uri=True)) as db:
            for key, prompt, category in db.execute(
                "SELECT tag,prompt,category FROM entries WHERE category IN ('通用','补充短语','NAI','角色')"
            ):
                if (not key.isascii() or key in SKIP
                        or re.fullmatch(r"\d+\+?(girls?|boys?|others?)", key)):
                    continue
                lookup = characters if category == "角色" else keys
                for literal in (key, prompt):
                    if literal:
                        word = normalize(literal)
                        if word and lookup.setdefault(word, key) != key:
                            lookup[word] = None
    for word in keys.keys() & characters.keys():
        if keys[word] != characters[word]:
            characters[word] = None
    return keys, keys | characters


def find_keys(positive, keys):
    # 只做逐词完整匹配，不做子串匹配或翻译。负权重不当作正向示例。
    result = set()
    excluded = []
    # Sol 提供的词中有 (tag:1.2) 和 (tag1, tag2:1.1) 写法。
    positive = PAREN_WEIGHT.sub(lambda m: m[1] if float(m[2]) > 0 else "", positive)
    for token in re.split(r"[,，\n\r]", positive):
        token = token.strip(" {}[]\t")
        while (weight := WEIGHT.match(token)):
            excluded.append(float(weight[1]) <= 0)
            token = token[weight.end():].strip(" {}[]\t")
        end = 0
        while token.endswith("::"):
            end += 1
            token = token[:-2].strip(" {}[]\t")
        if not any(excluded):
            token = token.replace(r"\(", "(").replace(r"\)", ")")
            key = keys.get(normalize(token))
            if key:
                result.add(key)
        if end:
            del excluded[-end:]
    # 仅保留去重后的字典键，不保存原文、词序、权重、标题、目录或图片。
    return sorted(result)


def eligible(entry, share):
    if (entry.get("nsfw") or entry.get("_srcCodexId") or entry.get("locked")
            or not isinstance(entry.get("path"), list)
            or any(not isinstance(p, str) or RESTRICTED_PATH.search(p) for p in entry["path"])):
        return False
    ratings = [str(entry[k]).lower() for k in ("rating", "level") if k in entry]
    if any(v != "safe" for v in ratings):
        return False
    if any(im.get("label") == "nsfw" or im.get("nsfw") for im in entry.get("images", [])):
        return False
    # 两本旧册没有 rating。仅在官方逐条分享名单明确允许时纳入。
    if share.get("schema") == 1:
        card = share["entries"].get(entry["id"], {})
        return (card.get("shareable") is True and card.get("id") == entry["id"]
                and bool(card.get("image")))
    return share.get("schema") == 2 and bool(ratings)


def collect(read, lookups):
    books = {book["id"]: book for book in read("codexes.json")}
    public = read("share-index.json")["codexes"]
    rows, stats = [], []
    seen = set()
    for code in BOOKS:
        keys = lookups[1] if code == "raven_composition" else lookups[0]
        meta = books[code]
        if meta.get("nsfw") or meta.get("locked") or public[code].get("shareable") is not True:
            raise ValueError(f"{code} 未明确公开")
        share = read(f"share/{code}.json")
        if (share["id"] != code or share.get("shareable") is not True
                or share["shareCount"] != meta["entryCount"]):
            raise ValueError(f"{code} 分享范围不完整，请复核")
        book = read(code + ".json")
        if (book["id"] != code or book.get("nsfw") or book.get("locked")
                or book["version"] != meta["version"] or len(book["entries"]) != meta["entryCount"]):
            raise ValueError(f"{code} 公开书目与数据不一致")
        origin = {"book": meta.get("selectorTitle") or meta["title"],
                  "author": meta["author"], "version": meta["version"], "code": code}
        counts = dict(total=len(book["entries"]), public=share["shareCount"],
                      skipped=0, unmatched=0, linked=0)
        start = len(rows)
        for item in book["entries"]:
            if not item.get("image") or not eligible(item, share):
                counts["skipped"] += 1
                continue
            eid = item["id"]
            if not re.fullmatch(code + r"[-_]\d+", eid):
                raise ValueError(f"{code} 分享路径格式异常")
            url = WEB + "share/" + code + "/" + eid
            if url in seen:
                raise ValueError(f"{code} 词条链接重复")
            seen.add(url)
            tags = find_keys(item["tags"], keys)
            if not tags:
                counts["unmatched"] += 1
                continue
            rows.append(dict(origin, url=url, tags=tags))
            counts["linked"] += 1
        distinct = set(k for row in rows[start:] for k in row["tags"])
        stats.append(dict(origin, url=WEB + "?c=" + code, **counts, unique_tags=len(distinct)))
    return rows, stats


def main():
    read, files = verified_catalog()
    rows, books = collect(read, dictionary())
    if any(not b["linked"] for b in books):
        raise ValueError("部分图鉴没有匹配结果，未更新")
    lines = b"".join((json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
                     for r in rows)
    manifest = {
        "site": WEB, "publisher": "AgIzT · 法典图鉴", "release": RELEASE,
        "published_at": "2026-12-19T16:36:59.483720+00:00",
        "source": ROOT, "pointer": ASSETS + "current.json", "files": files, "books": books,
        "license": "https://github.com/AgIzT/NovelAI-Tag/blob/main/LICENSE",
        "notice": "仅供本机按已有英文词查阅公开例图。原词条归各编纂者，汇编结构归 AgIzT，软件 MIT 许可不覆盖这些材料。请勿再分发。",
        "method": "仅处理明确公开且有例图的记录。正向词与本机通用词、短语及 NAI 专项完整匹配，渡鸦另含角色原键。按原键去重排序。链接指向原网页，未保存图片或原提示词串。",
        "dictionaries": [f for f in DICTIONARIES if (HOME / f).exists()],
        "links": len(rows), "unique_tags": len({tag for r in rows for tag in r["tags"]}),
        "pairs": sum(len(row["tags"]) for row in rows), "links_sha256": digest(lines),
    }
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "links.jsonl").write_bytes(lines)
    (OUTPUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf-8", newline="\n")
    print(books)
    print(manifest["links"], manifest["unique_tags"], manifest["pairs"])


if __name__ == "__main__":
    main()
