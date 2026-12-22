"""为本机查询保存 Danbooru 当前生效的通用标签别名。仅请求公开的别名元数据。"""
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import time
from urllib.parse import urlencode


OUT = Path(__file__).resolve().parents[1] / "private" / "danbooru"
URL = "https://danbooru.donmai.us/tag_aliases.json"
UA = "NovelAIZHOfflineAliases/1.0 personal anonymous read-only"
INTERVAL, MAX_REQUESTS, LIMIT = 1.6, 20, 1000
QUERY = {
    "search[category]": 0,
    "search[status]": "active",
    "only": "id,antecedent_name,consequent_name,status,updated_at",
    "limit": LIMIT,
}


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def fetch(page):
    query = QUERY.copy()
    if page:
        query["page"] = page
    # 不读取 .curlrc，不重试、不跟随重定向。URL 里只带固定查询和分页游标。
    proc = subprocess.run([
        "curl.exe", "-q", "--compressed", "-fsS", "--proto", "=https",
        "--max-time", "30", "--max-filesize", "5000000", "-A", UA,
        "--write-out", "\\n%{http_code}", URL + "?" + urlencode(query, safe=","),
    ], capture_output=True)
    data, _, code = proc.stdout.rpartition(b"\n")
    status = int(code) if code.isdigit() else 0
    if status != 200 or proc.returncode:
        raise ValueError(f"HTTP {status}, curl {proc.returncode}")
    return data


def validate(items, before, seen):
    if not isinstance(items, list) or len(items) > LIMIT:
        raise ValueError("响应格式或页大小错误")
    rows, updates = {}, []
    for obj in items:
        if not isinstance(obj, dict) or obj.get("status") != "active":
            raise ValueError("发现非活跃或无效记录")
        ident, old, new = obj["id"], obj["antecedent_name"], obj["consequent_name"]
        if type(ident) is not int or ident < 1 or (before is not None and ident >= before):
            raise ValueError("ID 未严格递减或分页重叠")
        if old == new or any(not isinstance(t, str) or not t.strip() or
                             any(c in t for c in "\r\n\0") for t in (old, new)):
            raise ValueError(f"别名字段错误，ID {ident}")
        updated = datetime.fromisoformat(obj["updated_at"])
        if updated.tzinfo is None:
            raise ValueError(f"时间缺少时区，ID {ident}")
        updates.append(updated.astimezone(UTC))
        previous = seen.get(old) or rows.get(old)
        if previous is None:
            rows[old] = {"id": ident, "alias": old, "tag": new}
        elif previous["tag"] != new:
            raise ValueError(f"同一别名对应不同目标，ID {ident}")
        before = ident
    return rows, updates


def collect():
    seen, pages = {}, []
    meta = dict(endpoint=URL, query=QUERY, user_agent=UA, method="GET", started_at=now(),
                interval_seconds=INTERVAL, max_requests=MAX_REQUESTS, pages=pages)
    before = None
    reason = "request_limit"
    for _ in range(MAX_REQUESTS):
        if pages:
            time.sleep(INTERVAL)
        cursor = f"b{before}" if before else ""
        page = {"page": cursor or "first", "requested_at": now()}
        pages.append(page)
        try:
            raw = fetch(cursor)
            data = json.loads(raw)
            rows, updates = validate(data, before, seen)
        except (ValueError, OSError, KeyError, TypeError) as exc:
            page["error"] = str(exc)
            reason = "rate_limited" if str(exc).startswith("HTTP 429,") else "request_or_data_error"
            break
        page.update(count=len(data), added=len(rows), response_sha256=sha256(raw).hexdigest())
        print(f"{page['page']}  {len(data)} records, {len(rows)} new", flush=True)
        if not data:
            reason = "empty_page"
            break
        seen.update(rows)
        before = data[-1]["id"]
        page.update(max_id=data[0]["id"], min_id=before, newest_updated_at=max(updates).isoformat())
        if before == 1:
            reason = "first_id"
            break
    complete = reason in ("empty_page", "first_id")
    meta.update(finished_at=now(), requests=len(pages), count=len(seen),
                targets=len({r["tag"] for r in seen.values()}),
                duplicates=sum(p.get("count", 0) for p in pages) - len(seen),
                complete=complete, truncated=not complete, stop_reason=reason)
    return seen.values(), meta


def main():
    file, manifest = OUT / "aliases.jsonl", OUT / "aliases-meta.json"
    if file.exists() or manifest.exists():
        raise FileExistsError("别名快照已存在，未发起网络请求。请先归档原文件。")
    rows, meta = collect()
    blob = "".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n"
                   for r in rows).encode("utf-8")
    meta.update(file=file.name, size=len(blob), sha256=sha256(blob).hexdigest())
    OUT.mkdir(parents=True, exist_ok=True)
    with file.open("xb") as f:
        f.write(blob)
    with manifest.open("x", encoding="utf-8", newline="\n") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{meta['count']} aliases, {meta['requests']} requests, {meta['stop_reason']}")
    if not meta["complete"]:
        raise SystemExit(meta["pages"][-1].get("error", meta["stop_reason"]))


if __name__ == "__main__":
    main()
