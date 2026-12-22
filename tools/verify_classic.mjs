// Offline checks for the two LFN random modes. No browser, network or file writes.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {classic, launcher} from '../studio/classic.js'
import {classicGroups, launcherGroups} from '../studio/classic-data.js'

function verifyGroups(groups, count, sha256) {
  assert.equal(groups.length, 39)
  assert.equal(new Set(groups.map(g => g.semantic)).size, 39)
  assert.equal(groups.reduce((sum, g) => sum + g.entries.length, 0), count)
  assert.equal(createHash('sha256').update(JSON.stringify(groups)).digest('hex'), sha256)
}
verifyGroups(classicGroups, 1865, '1e6337d348c08c52af73a71fcf30c9ec29657402fa3d765db9f2e7b329e7d944')
verifyGroups(launcherGroups, 2456, '6602f296d205b92d9f43002d5ffeff9734b8998157d40f0d4d22bd2244987053')

function source(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
for (const [mode, total] of [[classic, 102], [launcher, 101]]) {
  for (const [index, count] of [[0, 1], [69, 1], [70, 2], [89, 2], [90, 3], [96, 3], [97, 0]]) {
    let first = true
    const result = mode(() => first ? (first = false, (index + 0.1) / total) : 0.25)
    assert.equal(result.characters.length, count)
  }
  assert.deepEqual(mode(source(1729)), mode(source(1729)))
}

const words = name => launcherGroups.find(g => g.semantic === name).entries.map(row => row[0])
const eyes = new Set(words('eyeColor'))
const hidden = new Set(['closed eyes', 'no eyes', 'sleeping', '^_^', 'opaque glasses'])
const shoes = new Set(words('footwear'))
const legwear = new Set(words('legwear'))
const locations = new Set(launcherGroups.find(g => g.semantic === 'environment').entries
  .filter(row => row[4].includes('location')).map(row => row[0]))
for (const tag of words('noHumanScene')) locations.delete(tag)
const join = parts => parts.map(p => p.text).join(', ')
const histogram = [0, 0, 0, 0]
let hiddenEyes = 0, legless = 0, socks = 0, ocean = 0
const random = source(20261222)
const samples = 10000
for (let i = 0; i < samples; i++) {
  const web = classic(random)
  const n = web.characters.length
  histogram[n]++
  assert.equal(n, web.genders.length)
  assert.equal(web.global, join(web.globalParts))
  assert.deepEqual(web.characters, web.roleParts.map(join))
  assert.equal(web.global.startsWith('no humans'), n === 0)
  assert.deepEqual(web.prompt.split(', ').sort(), [...web.globalParts, ...web.roleParts.flat()].map(p => p.text).sort())
  if (!n) assert.equal(web.prompt, web.global)

  const result = launcher(random)
  assert.equal(result.prompt, [result.global, ...result.characters].join(', '))
  assert.equal(result.global.startsWith('no humans'), result.characters.length === 0)
  const shared = result.global.split(', ')
  if (shared.includes('ocean')) {
    ocean++
    assert.deepEqual(shared.filter(x => locations.has(x)), ['ocean'])
  }
  for (const prompt of result.characters) {
    const tags = prompt.split(', ')
    assert.ok(['girl', 'boy'].includes(tags[0]))
    if (tags.some(t => hidden.has(t))) {
      hiddenEyes++
      assert.ok(!tags.some(t => eyes.has(t)), prompt)
    }
    if (tags.includes('socks')) {
      socks++
      assert.ok(shared.includes('full body'), prompt)
    }
    if (tags.some(t => ['lamia', 'mermaid', 'centaur', 'scylla'].includes(t))) {
      legless++
      assert.ok(!tags.some(t => legwear.has(t) || shoes.has(t)), prompt)
    }
  }
}
assert.ok(histogram.every(n => n > 0) && hiddenEyes && socks && legless && ocean)
console.log({samplesPerMode: samples, webByPeople: histogram, hiddenEyes, socks, legless, ocean})
