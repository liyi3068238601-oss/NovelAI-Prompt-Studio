"""Rebuild Langbai's capsule taxonomy offline from the pinned TypeScript data."""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
HOME = ROOT / "sources" / "langbai"
HEADER = ("category", "subgroup", "tag", "zh")


def literal(source, name):
    """Read only the four static array literals. Never evaluate TypeScript."""
    pattern = rf"^(?:export )?const {name}: CapsuleCategory\[\] = (\[.*?^\]);"
    match = re.search(pattern, source, re.M | re.S)
    if not match:
        raise ValueError(f"未找到 {name} 数组")

    # Preserve quoted values intact. Convert object keys and cat()/sg() argument
    # lists to JSON, dropping trailing commas. Other expressions fail decoding.
    def convert(token):
        value = token[0]
        if value.startswith('"'):
            return value
        if value.endswith("("):
            return "["
        if value == ")":
            return "]"
        if value == ",":
            return ""
        return json.dumps(value)

    tokens = r'"(?:[^"\\]|\\.)*"|\b(?:name|subgroups|tags|en|zh)(?=:)|\b(?:cat|sg)\(|\)|,(?=\s*[\]})])'
    return json.loads(re.sub(tokens, convert, match[1]))


def unpack(packed):
    for raw in packed.split("|"):
        tag, _, zh = raw.strip().partition("=")
        tag = tag.strip()
        if tag:
            yield tag, zh.strip() or tag


def merge(prompt, capsule):
    """Match mergeCapsules order and exact, category-local English tag equality."""
    groups = {}
    seen = {}
    count = 0
    for base in literal(prompt, "CAPSULE_BUILTIN"):
        name = base["name"]
        groups[name] = {}
        seen[name] = set()
        for subgroup in base["subgroups"]:
            tags = [(t["en"], t["zh"]) for t in subgroup["tags"]]
            groups[name][subgroup["name"]] = tags
            seen[name].update(tag for tag, _ in tags)
            count += len(tags)

    stats = [dict(name="CAPSULE_BUILTIN", input=count, added=count)]
    for batch in ("CAPSULE_EXTRA", "CAPSULE_EXTRA2", "CAPSULE_EXTRA3"):
        count = added = 0
        for name, *subgroups in literal(capsule, batch):
            unique = seen.setdefault(name, set())
            category = groups.setdefault(name, {})
            for subgroup, packed in subgroups:
                tags = category.setdefault(subgroup, [])
                for tag, zh in unpack(packed):
                    count += 1
                    if tag not in unique:
                        tags.append((tag, zh))
                        unique.add(tag)
                        added += 1
        stats.append(dict(name=batch, input=count, added=added))

    rows = [(name, subgroup, tag, zh)
            for name, category in groups.items()
            for subgroup, tags in category.items()
            for tag, zh in tags]
    return rows, stats


def verify(data, record):
    if len(data) != record["bytes"] or hashlib.sha256(data).hexdigest() != record["sha256"]:
        raise ValueError(f"文件长度或 SHA-256 不符 {record['file']}")


def rebuild():
    manifest = json.loads((HOME / "manifest.json").read_bytes())
    sources = {}
    for record in manifest["files"]:
        path = ROOT / record["file"]
        raw = path.read_bytes()
        verify(raw, record)
        sources[path.name] = raw.decode("utf-8")
    rows, stats = merge(sources["prompt-data.ts"], sources["capsule-data.ts"])
    result = manifest["output"]
    counts = dict(categories=len({r[0] for r in rows}), subgroups=len({r[:2] for r in rows}),
                  rows=len(rows), distinct_tags=len({r[2] for r in rows}))
    if stats != manifest["batches"] or any(result[k] != v for k, v in counts.items()):
        raise ValueError(f"灵感胶囊合并统计与快照不符 {stats} {counts}")
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(HEADER)
    writer.writerows(rows)
    data = output.getvalue().encode("utf-8-sig")
    verify(data, result)
    return data, counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="核对 CSV，不写文件")
    args = parser.parse_args()
    data, counts = rebuild()
    path = HOME / "capsules.csv"
    if args.check:
        if path.read_bytes() != data:
            raise ValueError("灵感胶囊 CSV 与离线重建结果不一致")
    elif not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)
    print("灵感胶囊", counts)


if __name__ == "__main__":
    main()
