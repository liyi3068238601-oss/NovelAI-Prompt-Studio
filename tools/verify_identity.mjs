// Test the real read-only Python handler without starting another HTTP server.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {identify} from '../studio/identity.js'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const requests = []
const query = [
  'import json, sys',
  'from tools.studio_queries import handle',
  'print(json.dumps(handle("/api/identities",json.load(sys.stdin))))',
].join('\n')
globalThis.fetch = async (path, options) => {
  assert.ok(path.startsWith('/api/identities?'))
  assert.equal(options.mode, 'same-origin')
  const params = Object.fromEntries(new URL(path, 'http://127.0.0.1').searchParams)
  requests.push(params)
  const result = execFileSync('python', ['-B', '-X', 'utf8', '-c', query], {
    cwd, input: JSON.stringify(params), encoding: 'utf8',
  })
  return {ok: true, json: async () => JSON.parse(result)}
}

const firefly = 'firefly (honkai: star rail)'
const stelle = 'stelle (honkai: star rail)'
const nobody = {names: [], genders: [], count: 0, explicit: false, noHumans: false}
for (const tag of ['流萤', '1.2::firefly_(honkai:_star_rail)::', '{{Firefly \\(Honkai: Star Rail\\)}}',
  '((firefly (honkai: star rail):1.2))', '[firefly（honkai：star rail）]']) {
  assert.deepEqual(await identify(tag), {...nobody, names: [firefly], genders: ['girl'], count: 1})
}
assert.deepEqual(await identify('1.4::流萤, 星::, 流萤, 2girls'), {
  names: [firefly, stelle], genders: ['girl', 'girl'], count: 2, explicit: true, noHumans: false,
})
assert.deepEqual(await identify('stars, star (symbol), artist:流萤, firefly, blade, sunday, red dress, sky, paint (style), ink (medium), blue eyes, by 星, "流萤"'), nobody)
assert.deepEqual(await identify('no_humans, 流萤', [{positive: 'boy'}]), {...nobody, noHumans: true, explicit: true})
assert.deepEqual(await identify('solo'), {...nobody, count: 1, genders: ['other'], explicit: true})
assert.deepEqual(await identify('1girl, 1boy, 穹, 流萤').then(x => x.genders), ['boy', 'girl'])
assert.deepEqual(await identify('', [{name: '角色 1', positive: '', negative: firefly}]), nobody)
assert.deepEqual(await identify('流萤', [
  {name: '角色 1', positive: 'girl, silver hair'}, {name: '丹恒', positive: 'black hair'},
]).then(x => [x.count, x.genders, x.names]), [2, ['girl', 'boy'], [firefly, 'dan heng (honkai: star rail)']])
const before = requests.length
const checks = await Promise.all(Array.from({length: 3}, () => identify('初音未来, hatsune_miku, aria (my custom IP)')))
assert.equal(requests.length, before + 1)
for (const result of checks) {
  assert.deepEqual(result, {...nobody, names: ['hatsune miku', 'aria (my custom ip)'], genders: ['other', 'other'], count: 2})
}
await identify('初音未来')
assert.equal(requests.length, before + 1)
assert.deepEqual((await identify('1boy, 2girls, solo')).genders, ['boy', 'girl', 'girl'])
assert.ok(requests.every(r => r.known === '1' && Object.keys(r).length <= 25))
console.log('角色识别通过，已检查本地词库、权重写法、人数、角色卡、误匹配和并行缓存。')
