"""Offline smoke checks of the running read-only studio, without changing drafts."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import argparse
import json
from urllib.parse import urlencode

PORT = 18749


def request(path, params=None, headers=None, expected=200):
    client = HTTPConnection("127.0.0.1", PORT, timeout=12)
    try:
        client.request("GET",path+("?"+urlencode(params) if params else ""),headers=headers or {})
        res = client.getresponse()
        body = res.read()
        assert res.status==expected,(path,res.status)
        if expected==200 and path.startswith("/api/"):
            return json.loads(body)
        return body
    finally:
        client.close()


def rows(name,**params):
    return request("/api/"+name,params)["items"]


def main():
    assert request("/api/health")["app"]=="novelai-local-prompt-studio-v2"
    for page in ["/","/library","/logo.svg","/app.js","/random.js","/icons.js","/style.css","/panels.css",
                 "/desktop.css","/classic.js","/classic-data.js","/enhance.js","/composer.js","/identity.js","/scenes.js"]:
        assert request(page)
    assert request("/library")==request("/")
    assert request("/api/labels",{"0":"blue eyes","1":"1girl"})["blue eyes"]=="蓝瞳"
    assert request("/api/identities",{"0":"流萤","1":"smile"}) == {"流萤":"firefly (honkai: star rail)"}
    request("/api/pools",{"model":"unknown"},expected=400)
    for model in ("N4.5","N5"):
        pools=request("/api/pools",{"model":model})
        assert pools["model"]==model and len(pools["pools"])==6 and all(pools["counts"].values())
        for term in ("校服","夏装","雪景"):
            combos=[item["model"] for item in rows("suggest",q=term,model=model) if item["kind"]=="combo"]
            assert combos and all(value==model for value in combos),(term,combos)
    request("/private/data.sqlite",expected=404)
    request("/api/topics",headers={"Origin":"https://example.org"},expected=403)
    request("/api/topics",headers={"Host":"example.org"},expected=403)
    demo = any(row["source"].startswith("示例组合") for row in pools["pools"]["scene"])
    assert (demo or len(rows("topics"))==24) and len(rows("topics",capsule=1))==14
    assert rows("tags",topic="表情",sub="笑容")[0]["prompt"]=="smile"
    assert rows("related",tag="smile")
    if demo:
        record = rows("combos", q="夏装", model="N5", view="codex")[0]
        item = request("/api/detail", {"id":record["id"]})
        assert item["model"]=="N5" and item["raw"] and item["parts"]
    else:
        assert len(rows("combos",model="N5",scope="outfit",limit=40))==32
        assert rows("combos",q="落斩",model="N5")[0]["title"]=="落斩"
        assert rows("combos",q="术语说明",view="codex")[0]["type"]=="术语说明"
        item=request("/api/detail",{"id":983})
        assert item["model"]=="N4.5" and "water gun" in item["prompt"] and item["urls"]
        if item.get("processed"):
            assert not item["raw"] and item["parts"]
        else:
            assert "water gun" in item["raw"]
        assert rows("suggest",q="夏装")[0]["kind"]=="combo"
    cases=[("backl","backlighting"),("星铁 星","stelle"),("回眸","looking back"),("流萤","firefly")]
    def check(pair):
        word,candidate=pair
        assert rows("suggest",q=word,field="character")[0]["prompt"].startswith(candidate),word
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(check,cases*3))
    print("工作台资源、查询、分册、并发与本地访问限制通过")


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=PORT)
    PORT = parser.parse_args().port
    main()
