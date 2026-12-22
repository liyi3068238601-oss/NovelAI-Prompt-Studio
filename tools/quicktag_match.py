"""Optional references to public previews of the two user-supplied regular books.

Reads only public data files; never sends a local prompt, opens images, or logs in.
Keeps comparison fingerprints and outbound links, not the site's prompt texts.
"""
from collections import defaultdict
from hashlib import sha256
import json
import re
import subprocess
from urllib.parse import quote
from folio import PRIVATE, require

RELEASE = "r2-95e256dd858b0673adca0b1db7418d22ed90f2cb959a97e79a82d3b2cc566b0f"
ROOT = "https://assets.quicktagcloud.com/data/v2/releases/" + RELEASE + "/"
MATCH = PRIVATE / "同版链接.json"
BOOKS = {"N4.5_常规": "suozhang", "N5_常规": "suozhang_nai5"}


def signature(value):
    # Only for comparison, never for merging entries. Omit spacing and trailing commas.
    normalized = re.sub(r"\s+", "", value).strip(",")
    return sha256(normalized.encode("utf-8")).hexdigest()


def fingerprint(base, negative, chars):
    return signature("\0".join(signature(v) for v in [base, negative, *chars]))


def download():
    def source(name, check=None):
        raw = subprocess.check_output(["curl.exe", "-fsS", "--retry", "2", "--max-time", "45", ROOT + name])
        if check:
            require(sha256(raw).hexdigest() == check, name)
        return json.loads(raw)

    files = source("manifest.json")["files"]
    out = {"release": ROOT, "books": {}}
    for doc, code in BOOKS.items():
        filename = code + ".json"
        checksum = files[filename]["sha256"]
        book = source(filename, checksum)
        require(book["version"] == "2026.11.30" and book["id"] == code, code)
        links = []
        for e in book["entries"]:
            if e.get("rating") or e.get("locked"):
                continue
            chars = [part.get("prompt", "") for part in e.get("characterPrompts", [])]
            base = e.get("tags", "")
            negative = e.get("negative", "")
            if not (base or negative or any(chars)):
                continue
            url = f"https://novelai.quicktagcloud.com/share/{code}/" + quote(e["id"], safe="/-_.")
            links.append([fingerprint(base, negative, chars), signature(e["title"]), url])
        out["books"][doc] = dict(links=links, source=ROOT + filename, sha256=checksum, version=book["version"])
        print(doc, len(links))
    MATCH.parent.mkdir(exist_ok=True, parents=True)
    MATCH.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def load_links():
    links = defaultdict(list)
    if MATCH.exists():
        for doc, info in json.loads(MATCH.read_bytes())["books"].items():
            for fp, title, url in info["links"]:
                links[doc, fp].append((title, url))
    return links


if __name__ == "__main__":
    download()
