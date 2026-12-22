"""本地增强候选、来源和浏览器合成模块的离线回归。不会启动工作台。"""
from collections import Counter
from contextlib import closing
import json
import re
import shutil
import subprocess

if __package__:
    from .studio_pools import GROUPS, LIB, handle, readonly
else:
    from studio_pools import GROUPS, LIB, handle, readonly


JS = r"""
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {classic} from './studio/classic.js'
import {enhance, enhancements} from './studio/enhance.js'

const data = JSON.parse(readFileSync(0, 'utf8'))
let calls = 0, seed = 12
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2**32)
globalThis.fetch = async url => {
  calls++
  const endpoint = new URL(url, 'http://localhost')
  assert.equal(endpoint.pathname, '/api/pools')
  return {ok: calls > 1, json: () => data[endpoint.searchParams.get('model')]}
}
const enabled = enhancements.map(g => g.id)
const first = classic(random)
assert.equal((await enhance(first, {enabled: []})).prompt, first.prompt)
assert.equal(calls, 0)
await assert.rejects(enhance(first, {enabled, random}), /读取失败/)
const tail = p => ['object', 'effect', 'year', 'focus'].includes(p.group)
for (const model of Object.keys(data)) {
  const counts = new Set()
  for (let i = 0; i < 600; i++) {
    const base = classic(random)
    const saved = JSON.stringify(base)
    const result = await enhance(base, {model, enabled, random})
    const n = base.characters.length
    counts.add(n)
    assert.equal(JSON.stringify(base), saved)
    assert.equal(result.characters.length, n)
    assert.equal(result.sources.length, 3 + n * 3)
    assert.deepEqual(result.globalParts.filter(p => p.group === 'subject'),
                     base.globalParts.filter(p => p.group === 'subject'))
    assert.ok(result.sources.every(s => s.title && s.label && s.source &&
      !s.source.includes(model === 'N5' ? 'N4.5' : 'N5')))
    const parts = [...result.globalParts.filter(p => !tail(p)), ...result.roleParts.flat(),
                   ...result.globalParts.filter(tail)]
    assert.equal(result.prompt, parts.map(p => p.text).filter(Boolean).join(', '))
    for (const role of result.roleParts) {
      for (const group of ['outfit','pose','expression']) {
        assert.equal(role.filter(p => p.group === group).length, 1)
      }
      assert.ok(!role.some(p => ['uniform','swimwear','legwear','topwear','bottomwear','action'].includes(p.group)))
    }
    if (!n) {
      const skip = await enhance(base, {model, enabled: ['pose','outfit','expression']})
      assert.equal(skip.prompt, base.prompt)
    }
    const justScene = await enhance(base, {model, enabled: ['scene'], random})
    assert.deepEqual(justScene.characters, base.characters)
    assert.equal(justScene.sources.length, 1)
    assert.ok(!justScene.globalParts.some(p => ['background','noHumanScene','environment'].includes(p.group)))
  }
  assert.equal(counts.size, 4)
}
assert.equal(calls, 3)
console.log('JS OK · 1200 draws, 0–3 roles, selective groups, model cache, retry')
"""


def check():
    samples = {}
    with closing(readonly(LIB)) as db:
        for model in ("N4.5", "N5"):
            data = handle({"model": model})
            samples[model] = data
            assert data["pools"].keys() == GROUPS.keys()
            summary = Counter()
            for group, rows in data["pools"].items():
                assert len({r["prompt"] for r in rows}) == len(rows) == data["counts"][group] > 0
                for row in rows:
                    prompt, kind = row["prompt"], row["kind"]
                    assert not re.search(r"[\r\n\u3400-\u9fff]|\b(?:nsfw|nude|solo|\d*(?:girl|boy)s?)\b", prompt, re.I)
                    assert prompt.count("::") % 2 == 0
                    assert all(prompt.count(a) == prompt.count(b) for a, b in zip("({[", ")}]"))
                    summary[kind] += 1
                    if kind != "tag":
                        doc, adult, text = db.execute(
                            "SELECT doc,adult_book,prompt FROM codex WHERE id=?", (row["id"],)
                        ).fetchone()
                        assert doc == ("服装" if kind == "outfit" else model + "_常规") and not adult
                        assert prompt in text if kind == "codex" else prompt == text.rstrip(", ")
            assert set(summary) == {"tag", "combo", "outfit", "codex"}
            print(model, sum(summary.values()), dict(summary), flush=True)
    if shutil.which("node"):
        subprocess.run(["node", "--input-type=module", "--eval", JS], check=True,
                       input=json.dumps(samples).encode(), cwd=LIB.parents[2])
    else:
        print("未找到 Node，已跳过合成模块测试。")


if __name__ == "__main__":
    check()
