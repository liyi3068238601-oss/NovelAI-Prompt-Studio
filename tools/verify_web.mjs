// Independent offline reference for the web dice button. No network or web bundle is used here.
// The expectations were derived separately from the published behavior of module 131582 in
// https://nai.lycoris-radiata.fans/_next/static/chunks/28-zk1tc088gt.js and the legacyAnime
// entries of https://nai.lycoris-radiata.fans/data/random-wordlists.json (e832224acd91).
// Each case checks both visible text and the number of random draws.
import assert from 'node:assert/strict'
import { classic } from '../studio/classic.js'

const cases = [
  [0, 72, "1girl, minimalism, bubble background, upper body, purple eyes, tareme, short hair, folded ponytail, dark green hair, hair over eyes, scar, witch hat, hat flower, cardigan vest, spoken heart, arm warmers, flower trim, camera, year 2008"],
  [30, 52, "1boy, heart background, from above, full body, yellow eyes, {short hair}, light blue hair, mature, shrug (clothing), :<, wing collar"],
  [123, 51, "1boy, beige background, upper body, cow ears, cow horns, absurdly long hair, black hair, ribs, scar, bustier, kilt"],
  [270, 58, "1girl, checkered background, lamia, very dark skin, green eyes, very short hair, braid, blonde hair, toned, veil, raincoat, {halftone}, solo focus"],
  [1191, 109, "1boy, 1girl, two-tone background, dark skin, aqua eyes, very short hair, curly hair, petite, hooded cloak, leg warmers, striped shirt, baggy pants, armored boots, dark skin, heterochromia, short hair, blue hair, knees, abs, long coat, pleated skirt, ankle boots, expressionless, sleeves past wrists, bench, rope"],
  [1248, 92, "1boy, 1girl, scenery, couch, moon, from behind, white eyes, jitome, big hair, hakama, !?, looking back, shoulder bag, white eyes, bags under eyes, medium hair, multiple braids, forehead, third eye, cowboy western, :3"],
  [1737, 118, "2boys, 1girl, blurry background, upper body, very dark skin, purple eyes, very short hair, forehead, straw hat, {sailor}, tareme, long hair, light green hair, shiny skin, full armor, dark skin, green eyes, long hair, split ponytail, pink hair, veil, striped shirt, suspender skirt, :t, on floor"],
  [1910, 11, "no humans, scenery, forest, fog, flower field, innertube, broom, water bottle"],
  [1929, 11, "no humans, ai-generated, landscape, veranda, ceiling, sunrise, ceiling, cloud"],
  [4294967295, 74, "1girl, jaggy lines, scenery, dark skin, yellow eyes, tareme, very short hair, ahoge, biceps, off-shoulder shirt, long skirt, armored boots, ;d, thought bubble, lipstick, road sign, baseball mitt, summer, multiple monochrome"],
]

function draw(seed) {
  let state = seed
  let calls = 0
  const random = () => {
    calls++
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const { prompt } = classic(random)
  return [calls, prompt]
}

for (const [seed, calls, prompt] of cases) {
  assert.deepEqual(draw(seed), [calls, prompt], `网页版随机结果有差异，seed=${seed}`)
}

// FNV-1a over UTF-16 code units for each run of 100 seeds. These independent
// checksums cover less common combinations without storing 2400 full prompts.
const checksums = [
  0xc6e8d9be, 0xe5a93177, 0x2ac0bf6d, 0x0585153e, 0xf9f575f3, 0x4588bdb1,
  0x4eee0f5f, 0x30a32fe7, 0x1093378e, 0xfda9315d, 0xa5891132, 0x898ea962,
  0xd8cb9f22, 0x56e5c652, 0xba51ef6b, 0x57c90159, 0x56e7691e, 0xdf45c522,
  0x50e0f89c, 0xcbc63733, 0x9618e56e, 0x74f8f6d4, 0x48b6f014, 0xbdeb50ad,
]

function update(sum, seed, calls, prompt) {
  const text = `${seed}\t${calls}\t${prompt}\n`
  for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 16777619)
  return sum >>> 0
}

for (const [index, expected] of checksums.entries()) {
  const start = index * 100
  let value = 2166136261
  for (let seed = start; seed < start + 100; seed++) {
    value = update(value, seed, ...draw(seed))
  }
  assert.equal(value, expected, `网页版随机批量校验有差异，seeds=${start}–${start + 99}`)
}
console.log(`网页版随机通过 ${cases.length} 条逐字核对和 ${checksums.length * 100} 个固定种子的分批校验，覆盖无人、1–3 人、加权和重复词。`)
