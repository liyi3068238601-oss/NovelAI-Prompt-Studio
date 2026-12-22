// Adapted from L.F.Novel.launcher, Copyright (c) 2026 NAI Launcher Contributors.
// MIT license and separate data attribution: ../sources/lfn/classic-notices.md
import {classicGroups, launcherGroups} from './classic-data.js'

// LFN web uses legacyAnime for all models. Store the origin of each tag as we go
// so the editor can target a group without guessing the meaning of its words.
const legacy = Object.fromEntries(classicGroups.map(g => [g.semantic, g.entries]))

function legacyDraw(random, group, parts) {
  const entries = legacy[group].filter(([, , needs]) =>
    !needs?.length || needs.some(tag => parts.some(part => part.text === tag)))
  if (!entries.length) return ''
  return choose(random, entries)
}

function legacyRole(random, gender, count, framing) {
  const parts = []
  const add = group => parts.push({group, text: legacyDraw(random, group, parts)})
  const female = gender === 'girl'
  if (random() < 0.1) add('nonHumanFeature')
  const specialBody = parts.some(p => ['mermaid', 'centaur', 'lamia'].includes(p.text))
  if (random() < 0.4) add('skinTone')
  if (random() < 0.8) add('eyeColor')
  if (random() < 0.1) add('specialEyes')
  if (random() < 0.2) add('eyeShape')
  if (random() < 0.8) add('hairLength')
  if (random() < 0.5) add('braidedHair')
  if (random() < 0.7) add('hairColor')
  if (random() < 0.1) {
    add('multicolorHair')
    add('hairColor')
  }
  if (random() < 0.1) add('specialHairStyle')
  if (random() < 0.2) add('bangs')
  if (female && random() < 0.5) add('breastSize')
  const features = webChoice(random, detailCounts[count])
  for (let i = 0; i < features; i++) add('bodyFeature')
  if (random() < 0.2) {
    add('headwear')
    if (random() < 0.2) add('headwearDecoration')
  } else if (random() < 0.3) {
    add('hairAccessory')
  }
  const outfit = webChoice(random, [['uniform', 10], ['swimwear', 5], ['bodysuit', 5], ['separates', 40]])
  if (outfit !== 'separates') {
    add(outfit)
  } else {
    if (female && random() < 0.5) {
      add('legwear')
      if (random() < 0.2) add('legwearDecoration')
    }
    if (female && random() < 0.2) {
      add('dress')
    } else {
      if (random() < 0.85) add('topwear')
      if (!specialBody) {
        if (random() < 0.85 && framing !== 'portrait') add('bottomwear')
        if (random() < 0.6 && (framing === 'full body' || framing == null)) add('footwear')
      }
    }
  }
  if (random() < 0.6) add('expression')
  if (random() < 0.4) add('action')
  const props = webChoice(random, detailCounts[count])
  for (let i = 0; i < props; i++) add('accessoryAndProp')
  return parts
}

// Web literals include the last ticket, while web wordlists and the launcher exclude it.
function webChoice(random, entries) {
  return choose(random, entries, true)
}

export function classic(random = Math.random) {
  const parts = []
  const genders = []
  const add = group => {
    const text = legacyDraw(random, group, parts)
    parts.push({group, text})
    return text
  }
  const count = webChoice(random, [[1, 70], [2, 20], [3, 7], [0, 5]])
  if (!count) {
    parts.push({group: 'subject', text: 'no humans'})
    if (random() < 0.3) add('style')
    add('noHumanScene')
    const details = webChoice(random, [[2, 15], [3, 50], [4, 15], [5, 5]])
    for (let i = 0; i < details; i++) add('environment')
    const objects = webChoice(random, [[0, 15], [1, 10], [2, 20], [3, 20], [4, 20], [5, 15]])
    for (let i = 0; i < objects; i++) add('object')
  } else {
    if (random() < 0.3) add('style')
    const counts = {girl: 0, boy: 0}
    for (let i = 0; i < count; i++) counts[webChoice(random, [['boy', 30], ['girl', 50]])]++
    for (const [gender, n] of Object.entries(counts)) {
      if (n) parts.unshift({group: 'subject', text: n + gender + (n > 1 ? 's' : '')})
      for (let i = 0; i < n; i++) genders.push(gender)
    }
    if (random() < 0.8 && add('background') === 'scenery' && random() < 0.5) {
      const details = 1 + Math.floor(random() * 2)
      for (let i = 0; i < details; i++) add('environment')
    }
    if (random() < 0.3) add('cameraAngle')
    const framing = random() < 0.7 ? add('framing') : null
    for (const [role, gender] of genders.entries()) {
      for (const part of legacyRole(random, gender, count, framing)) parts.push({...part, role})
    }
    if (random() < 0.2) {
      let objects = Math.floor(random() * 4)
      if (count === 2) objects = Math.floor(random() * 3)
      for (let i = 0; i < objects; i++) add('object')
    }
    if (random() < 0.25) {
      const effects = 1 + Math.floor(random() * 2)
      for (let i = 0; i < effects; i++) add('effect')
    }
    if (random() < 0.2) add('year')
    if (random() < 0.1) add('focus')
  }

  // LFN web retains duplicate tags. Apply the 2% emphasis draw in original
  // prompt order, including late global tags, and skip it for no-human scenes.
  const globalParts = []
  const roleParts = genders.map(() => [])
  const ordered = []
  for (const {group, text, role} of parts) {
    for (const tag of text.split(', ')) {
      const value = count && random() < 0.02 ? '{' + tag + '}' : tag
      if (count && !value) continue
      ordered.push(value)
      const target = role == null ? globalParts : roleParts[role]
      target.push({group, text: value})
    }
  }
  const join = list => list.map(p => p.text).join(', ')
  return {
    global: join(globalParts), characters: roleParts.map(join), prompt: ordered.join(', '),
    globalParts, roleParts, genders,
  }
}

// LFN launcher's Character Prompts mode for N4.5 / N5.

// Match full original entries. The two ^_^ records have different flags in the asset.
const eyesClosed = [['eyes'], [], ['eyes', 'noeyes']]
const corrections = {
  dk: [['socks', 12, [], ['feel'], []], [[], ['feet'], []]],
  dT: [['opaque glasses', 12, 12, [], [], ['eyes']], [[], [], ['eyes']]],
  dz: [['ocean', 12, 'location', [], ['location']], [['location'], [], ['location']]],
  dE: [['sleeping', 12, [], [], []], eyesClosed],
  dR: [['^_^', 12, [], [], []], eyesClosed],
}
const legClothing = new Set(launcherGroups
  .filter(group => ['bottomwear', 'footwear', 'legwear'].includes(group.semantic))
  .flatMap(group => group.entries.flatMap(([value]) => value.split(', '))))

const pools = Object.fromEntries(launcherGroups.map(({id, semantic, entries}) => {
  const fix = corrections[id]
  const records = entries.map(row => {
    const [value, weight] = row
    const [provides, requires, excludes] = fix && JSON.stringify(row) === JSON.stringify(fix[0])
      ? fix[1] : row.slice(2)
    const coversLegs = value.split(', ').some(tag => legClothing.has(tag))
    return {value, weight, provides, requires, excludes, coversLegs}
  })
  return [semantic, records]
}))

// The launcher uses [1, totalWeight) for both literal choices and wordlist draws.
// Keep the upper bound exclusive, including when a last record weighs only one.
function ticket(random, totalWeight) {
  return 1 + Math.floor(random() * (totalWeight - 1))
}

function choose(random, entries, includeLast = false) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
  let remaining = ticket(random, total + (includeLast ? 1 : 0))
  for (const [value, weight] of entries) {
    remaining -= weight
    if (remaining <= 0) return value
  }
  throw new RangeError('Random source must return a number in [0, 1)')
}

function draw(random, pool, state) {
  const noLegs = state.has('nolegs')
  const eligible = []
  let total = 0
  for (const entry of pools[pool]) {
    if (noLegs && entry.coversLegs) continue
    if (entry.excludes.some(flag => state.has(flag))) continue
    if (!entry.requires.every(flag => state.has(flag))) continue
    eligible.push(entry)
    total += entry.weight
  }
  // Even an empty pool consumes one draw in the original sequence.
  let remaining = ticket(random, total)
  for (const entry of eligible) {
    remaining -= entry.weight
    if (remaining <= 0) {
      for (const flag of entry.provides) state.add(flag)
      return entry.value
    }
  }
  return ''
}

const detailCounts = {
  1: [[0, 10], [1, 30], [2, 15], [3, 5]],
  2: [[0, 20], [1, 40], [2, 10]],
  3: [[0, 30], [1, 30]],
}

function dressInSeparates(random, state, tags, female) {
  function colored(pool) {
    // Both branches draw a color, even when it won't be printed.
    const useColor = random() < 0.5
    const color = draw(random, 'clothingColor', state)
    const value = draw(random, pool, state)
    if (value) tags.push(useColor ? color + ' ' + value : value)
    return !!value
  }
  let legwear = ''
  if (female && random() < 0.5) {
    legwear = draw(random, 'legwear', state)
    tags.push(legwear)
    if (random() < 0.2) tags.push(draw(random, 'legwearDecoration', state))
  }
  let shoes = false
  if (female && random() < 0.2) {
    colored('dress')
  } else {
    if (random() < 0.85) colored('topwear')
    if (state.has('legs')) {
      if (random() < 0.85) colored('bottomwear')
      if (state.has('feet') && random() < 0.6) shoes = colored('footwear')
    }
  }
  return shoes || !['', 'leggings', 'leg warmers'].includes(legwear)
}

function character(random, shared, gender, count) {
  const state = new Set(shared)
  const female = gender === 'girl'
  if (female) state.add('female')
  if (gender === 'boy') state.add('male')
  const tags = [gender]
  const add = pool => tags.push(draw(random, pool, state))
  if (random() < 0.1) add('nonHumanFeature')
  if (state.has('nolegs')) {
    state.delete('legs')
    state.delete('feet')
  }
  if (random() < 0.4) add('skinTone')
  if (random() < 0.05) add('specialEyes')
  if (!state.has('noeyes')) {
    if (random() < 0.2) add('eyeShape')
    if (random() < 0.8 && !state.has('nocoloreyes')) add('eyeColor')
  }
  if (random() < 0.8) add('hairLength')
  if (random() < 0.7) add('hairStyle')
  if (random() < 0.7) add('hairColor')
  if (random() < 0.1) {
    add('multicolorHair')
    add('hairColor')
  }
  if (random() < 0.3) add('specialHairStyle')
  if (random() < 0.4) add('bangs')
  if (female && random() < 0.8) add('breastSize')
  const features = choose(random, detailCounts[count])
  for (let i = 0; i < features; i++) add('bodyFeature')
  if (random() < 0.2) {
    add('headwear')
    if (random() < 0.2) add('headwearDecoration')
  } else if (random() < 0.3) {
    add('hairAccessory')
  }
  const outfit = choose(random, [['uniform', 25], ['swimwear', 5], ['bodysuit', 5], ['separates', 40]])
  let feetCovered = false
  if (outfit === 'separates') feetCovered = dressInSeparates(random, state, tags, female)
  else add(outfit)
  if (state.has('feet') && !feetCovered) state.add('barefoot')
  if (random() < 0.6) add('expression')
  if (random() < 0.4) add('action')
  const props = choose(random, detailCounts[count])
  for (let i = 0; i < props; i++) add('accessoryAndProp')
  return tags.filter(Boolean).join(', ')
}

// Pass a source yielding numbers in [0, 1) to replay a sequence deterministically.
export function launcher(random = Math.random) {
  const state = new Set()
  const tags = []
  const characters = []
  const add = pool => {
    const value = draw(random, pool, state)
    tags.push(value)
    return value
  }
  const count = choose(random, [[1, 70], [2, 20], [3, 7], [0, 5]])
  if (!count) {
    tags.push('no humans')
    if (random() < 0.5) add('style')
    add('noHumanScene')
    const details = choose(random, [[2, 15], [3, 50], [4, 15], [5, 5]])
    for (let i = 0; i < details; i++) add('environment')
    const objects = choose(random, [[0, 15], [1, 10], [2, 20], [3, 20], [4, 20], [5, 15]])
    for (let i = 0; i < objects; i++) add('object')
    // The launcher returns early here, before the main prompt deduplication pass.
    const global = tags.join(', ')
    return {global, characters, prompt: global}
  }

  if (random() < 0.5) add('style')
  const counts = {girl: 0, boy: 0, other: 0}
  for (let i = 0; i < count; i++) {
    counts[choose(random, [['boy', 30], ['girl', 60], ['other', 0]])]++
  }
  // Counts are prepended, roles appended. Mixed groups therefore have opposite orders.
  for (const [gender, n] of Object.entries(counts)) {
    if (n) tags.unshift(n + gender + (n > 1 ? 's' : ''))
  }
  if (random() < 0.8 && add('background') === 'scenery' && random() < 0.5) {
    const details = 1 + Math.floor(random() * 2)
    for (let i = 0; i < details; i++) add('environment')
  }
  if (random() < 0.3) add('cameraAngle')
  if (random() < 0.7) add('framing')
  for (const [gender, n] of Object.entries(counts)) {
    for (let i = 0; i < n; i++) characters.push(character(random, state, gender, count))
  }
  if (random() < 0.2) {
    let objects = Math.floor(random() * 4)
    if (count === 2) objects = Math.floor(random() * 3)
    for (let i = 0; i < objects; i++) add('object')
  }
  if (random() < 0.25) {
    const effects = 1 + Math.floor(random() * 2)
    for (let i = 0; i < effects; i++) add('effect')
  }
  if (random() < 0.2) add('year')
  if (random() < 0.1) add('focus')
  const global = [...new Set(tags.join(', ').split(', '))].filter(Boolean).join(', ')
  return {global, characters, prompt: [global, ...characters].join(', ')}
}
