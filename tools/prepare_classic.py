"""从锁定的 LFN 词表生成本机随机模块，来源和声明见 sources/lfn/classic-notices.md。"""
import argparse
import hashlib
import json
import urllib.request
from http.client import HTTPException
from pathlib import Path


COMMIT = "3b6c08351871476fc344b8d6144f70ab7686afa9"
URL = (f"https://raw.githubusercontent.com/fuilyha56-wq/L.F.Novel.launcher/{COMMIT}/"
       "assets/data/nai_official_random_wordlists.json")
SOURCE_SHA256 = "12d0a25ab6c0a675e2a7e9c204086cb644edff1f85f51d1e71c9a42e2bc06e23"
MODULE_SHA256 = "3440e21658399c7b4330fb4941fa9210b7a4525ded1736337ef01e377e636254"
OUTPUT = Path(__file__).resolve().parents[1] / "studio" / "classic-data.js"


def _module(raw: bytes) -> bytes:
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
        raise ValueError(f"词表 SHA-256 不符，请使用原始 JSON 文件 {URL}")
    groups = {g["id"]: g["groups"] for g in json.loads(raw)["generators"]}
    lines = [
        "// NovelAI wordlist data (c) Anlatan. Provenance and notices: ../sources/lfn/classic-notices.md",
        f"// L.F.Novel.launcher {COMMIT}. Original order, duplicates and flags retained.",
    ]
    for key, name in (("legacyAnime", "classicGroups"), ("characterPrompts", "launcherGroups")):
        lines.extend(["", f"// {key}", f"export const {name} = ["])
        for group in groups[key]:
            lines.append('  { "id": "%s", "semantic": "%s", "entries": [' %
                         (group["id"], group["semantic"]))
            lines.append(",\n".join("    " + json.dumps(row, ensure_ascii=False, separators=(",", ":"))
                                    for row in group["entries"]))
            lines.append("  ] },")
        lines.append("]")
    result = ("\n".join(lines) + "\n").encode("utf-8")
    if hashlib.sha256(result).hexdigest() != MODULE_SHA256:
        raise ValueError("生成的词表模块与参考版本不一致，未写入文件。")
    return result


def prepare(source: str | Path | None = None) -> Path:
    """首次生成时才下载。指定 source 后仅校验并读取本机 JSON。"""
    ready = OUTPUT.exists()
    if ready:
        if hashlib.sha256(OUTPUT.read_bytes()).hexdigest() != MODULE_SHA256:
            raise FileExistsError(f"已有不同版本的 {OUTPUT}，请先备份并移走再运行。")
        if source is None:
            return OUTPUT
    if source is not None:
        with Path(source).open("rb") as file:
            raw = file.read(1024 * 1024)
    else:
        try:
            with urllib.request.urlopen(URL, timeout=30) as response:
                raw = response.read(1024 * 1024)
        except (OSError, HTTPException) as exc:
            raise OSError(f"下载失败，可用 --source 指定离线 JSON。\n{URL}\n{exc}") from exc
    data = _module(raw)
    if not ready:
        with OUTPUT.open("xb") as out:
            out.write(data)
    return OUTPUT


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="离线原版 JSON 路径，省略时从上游固定提交下载")
    args = parser.parse_args()
    try:
        print(f"随机词表已就绪 {prepare(args.source)}")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
