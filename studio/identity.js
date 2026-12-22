import {groups} from './random.js'

// Keep spellings (including work qualifiers) in one place. Only assign genders
// for known individuals. A new entry in the local catalog may have any gender.
const girls = new Set('流萤 星 遐蝶 绯英 卡芙卡 黄泉 知更鸟 姬子 大黑塔 阮·梅 黑天鹅 镜流 飞霄 符玄 忘归人 希儿 托帕 翡翠 布洛妮娅·兰德 甘雨 申鹤 夜兰 琴 优菈 凝光 娜维娅 长离 守岸人'.split(' '))
const boys = new Set('穹 丹恒 砂金 星期日 刃 白厄 万敌 真理医生 那刻夏 钟离 艾尔海森 那维莱特 迪卢克 卡维'.split(' '))
const known = new Map(), genderOf = new Map(), shortNames = new Map()
for (const {zh, en} of groups.find(g => g.id === 'character').options) {
  if (en.includes(',')) continue // Skip presets pairing two people.
  known.set(zh, en)
  known.set(en, en)
  shortNames.set(en.split(' (')[0], en)
  genderOf.set(en, girls.has(zh) ? 'girl' : boys.has(zh) ? 'boy' : 'other')
}

function normalize(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/\\([()[\]{}])/g, '$1')
    .replace(/[\s_]+/g, ' ').replace(/\s*\(\s*/g, ' (').replace(/\s*\)/g, ')')
    .replace(/:\s+(?!:)/g, ': ').trim()
}

function tokens(value) {
  // A weighted span may cover several tags. Quoted captions aren't tags.
  const text = String(value || '').normalize('NFKC').replace(/"(?:\\.|[^"\\])*"/g, '')
    .replace(/(?:^|[\s,])-\d*\.?\d+::[\s\S]*?::/g, ',')
    .replace(/[+-]?\d*\.?\d+\s*::|::|[{}\[\]]/g, '')
  return text.split(/[,;\n]/).map(value => {
    let tag = normalize(value)
    while (tag.startsWith('(') && tag.endsWith(')')) {
      tag = tag.slice(1, -1).replace(/:\s*[+-]?\d*\.?\d+$/, '').trim()
    }
    return tag.replace(/(^|[^:]):(?=[a-z])/g, '$1: ')
  }).filter(Boolean)
}

const noPeople = new Set(['no humans', 'no human', 'zero pictured', '无人', '无人物'])
const genders = new Map([['girl', 'girl'], ['boy', 'boy'], ['other', 'other'],
  ['female', 'girl'], ['male', 'boy'], ['女性', 'girl'], ['男性', 'boy']])
const solo = new Set(['solo', '单人'])
const countTag = /^([1-9]\d?)\s*(girl|boy|other|person|people)s?\+?$/
const notPerson = /^(?:artist|style|artstyle|art style|medium|copyright|series|quality|text|by|画师|画风|作品)\s*:|^by\s|\((?:artist|style|artstyle|art style|medium|symbol|meme|cosplay|object|food|animal|bird|flower|brand|clothing|weapon|song|copyright|game|series|anime|manga|voice actor|pixiv|画师|风格|媒介)\)$/
const ignored = new Set(['stars', 'star', 'starry sky', 'sky', 'original', '星空', '星星'])
function candidate(tag) {
  return tag.length <= 128 && !ignored.has(tag) && !notPerson.test(tag) &&
    !noPeople.has(tag) && !solo.has(tag) && !countTag.test(tag) && !genders.has(tag)
}

// Cache the pending request as well as its result. Parallel previews can then
// reuse a single local lookup. Never cache network failures or use storage.
const cache = new Map()
function request(words) {
  const query = new URLSearchParams({known: '1'})
  words.forEach((word, i) => query.set(String(i), word))
  const pending = fetch('/api/identities?' + query, {
    mode: 'same-origin', cache: 'no-store', redirect: 'error',
  }).then(response => {
    if (!response.ok) throw new Error('Local identity lookup failed')
    return response.json()
  })
  for (const word of words) {
    const reply = pending.then(data => Object.hasOwn(data, word) ? data[word] : undefined)
      .catch(() => {
        if (cache.get(word) === reply) cache.delete(word)
        return undefined
      })
    cache.set(word, reply)
    if (cache.size > 1024) cache.delete(cache.keys().next().value)
  }
}

async function lookup(words) {
  const result = new Map()
  if (!words.length || typeof fetch !== 'function') return result
  if (typeof location !== 'undefined' && !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return result
  let batch = [], size = 0
  function flush() {
    if (!batch.length) return
    request(batch)
    for (const word of batch) result.set(word, cache.get(word))
    batch = []
    size = 0
  }
  for (const word of words) {
    if (cache.has(word)) {
      result.set(word, cache.get(word))
      continue
    }
    const length = new URLSearchParams({'00': word}).toString().length + 1
    if (batch.length >= 24 || size + length > 3500) flush()
    size += length
    batch.push(word)
  }
  flush()
  await Promise.all([...result].map(async ([word, reply]) => result.set(word, await reply)))
  return result
}

function resolve(tag, catalog, cardName = false) {
  if (!candidate(tag)) return ''
  if (known.has(tag)) return known.get(tag)
  if (cardName && shortNames.has(tag)) return shortNames.get(tag)
  const hit = catalog.get(tag)
  if (hit === null) return '' // Exact ordinary term, artist, work or ambiguous alias.
  if (typeof hit === 'string') return normalize(hit)
  const explicit = tag.match(/^(?:character|角色):\s*(.+)$/)
  if (explicit) return known.get(explicit[1]) || shortNames.get(explicit[1]) || explicit[1]
  // Short English words such as firefly and blade can also describe objects.
  if (shortNames.has(tag) && !['firefly', 'blade', 'sunday', 'black swan', 'robin', 'jade', 'topaz', 'fugue', 'jean'].includes(tag)) {
    return shortNames.get(tag)
  }
  // Preserve custom IP syntax when the dictionary has no entry. Plain unknown
  // words, captions and the names of media/styles never imply a character.
  if (/^[\p{L}\d][\p{L}\d .·'-]* \([^()]*\p{L}[^()]*\)$/u.test(tag)) return tag
  return ''
}

function countHints(tags) {
  const amounts = new Map()
  for (const tag of tags) {
    const hit = tag.match(countTag)
    if (!hit) continue
    const gender = genders.get(hit[2]) || 'other'
    amounts.set(gender, Math.max(Number(hit[1]), amounts.get(gender) || 0))
  }
  return [...amounts].flatMap(([gender, n]) => Array(n).fill(gender))
}

export async function identify(prefix, roles = []) {
  const main = tokens(prefix)
  if (main.some(tag => noPeople.has(tag))) {
    return {names: [], genders: [], count: 0, explicit: true, noHumans: true}
  }
  const cards = roles.map(card => ({
    tags: tokens(card.positive),
    label: /^(?:角色|character|role)\s*#?\s*\d*$/i.test((card.name || '').trim()) ? [] : tokens(card.name),
  })).filter(card => card.tags.length || card.label.length)
  const words = [...new Set([...main, ...cards.flatMap(c => [...c.tags, ...c.label])])]
  const catalog = await lookup(words.filter(tag => candidate(tag) && !known.has(tag)))
  const names = new Set()
  const slots = []
  for (const {tags, label} of cards) {
    const matches = tags.map(t => resolve(t, catalog)).filter(Boolean)
    if (!matches.length) matches.push(...label.map(t => resolve(t, catalog, true)).filter(Boolean))
    for (const name of matches) names.add(name)
    const hint = tags.map(t => genders.get(t)).find(Boolean) || countHints(tags)[0]
    slots.push({name: matches[0], gender: hint || genderOf.get(matches[0]) || 'other'})
  }
  for (const tag of main) {
    const name = resolve(tag, catalog)
    if (!name || names.has(name)) continue
    names.add(name)
    const gender = genderOf.get(name) || 'other'
    // A name in the fixed text may describe a card that only contains traits.
    const vacant = slots.find(s => !s.name && s.gender === gender) ||
      slots.find(s => !s.name && (s.gender === 'other' || gender === 'other'))
    if (vacant) {
      vacant.name = name
      if (vacant.gender === 'other') vacant.gender = gender
    } else slots.push({name, gender})
  }
  const hints = countHints(main)
  const declared = hints.length || (main.some(t => solo.has(t)) ? 1 : 0)
  const count = declared || slots.length
  const ordered = slots.slice(0, count).map(slot => slot.gender)
  if (hints.length) {
    // Explicit counts win. Keep matching card genders in their original slots.
    for (let i = 0; i < ordered.length; i++) {
      const index = hints.indexOf(ordered[i])
      if (index < 0) ordered[i] = null
      else hints.splice(index, 1)
    }
    for (let i = 0; i < count; i++) ordered[i] ??= hints.shift()
  }
  while (ordered.length < count) ordered.push('other')
  // A fixed tag may have filled an earlier unnamed card after a later named
  // card was read. Report resolved names in the final card order.
  const resolved = new Set(slots.map(slot => slot.name).filter(Boolean))
  for (const name of names) resolved.add(name)
  return {names: [...resolved], genders: ordered, count, explicit: !!declared, noHumans: false}
}
