import {classicGroups} from './classic-data.js'

export const enhancements = [
  {id: 'outfit', label: '服装'},
  {id: 'pose', label: '动作'},
  {id: 'expression', label: '表情'},
  {id: 'scene', label: '场景'},
  {id: 'light', label: '光影'},
  {id: 'camera', label: '镜头'},
]
const label = Object.fromEntries(enhancements.map(g => [g.id, g.label]))
const cache = new Map()

export function poolsFor(model) {
  if (!cache.has(model)) {
    const request = fetch('/api/pools?' + new URLSearchParams({model}))
      .then(async response => {
        if (!response.ok) {
          let detail
          try { detail = await response.json() } catch { /* old server / proxy */ }
          throw new Error(detail?.error || '离线增强库读取失败，请重新启动工作台')
        }
        const data = await response.json()
        if (data.model !== model || enhancements.some(({id}) => !data.pools?.[id]?.length)) {
          throw new Error('离线增强库缺少当前模型的候选')
        }
        return data.pools
      })
      .catch(error => {
        cache.delete(model)
        throw error
      })
    cache.set(model, request)
  }
  return cache.get(model)
}

const outfit = new Set(['dress', 'uniform', 'bodysuit', 'swimwear', 'legwear',
  'legwearDecoration', 'topwear', 'bottomwear', 'footwear', 'headwear',
  'headwearDecoration', 'hairAccessory', 'accessoryAndProp'])
const globalTail = new Set(['object', 'effect', 'year', 'focus'])
const join = parts => parts.map(p => p.text).filter(Boolean).join(', ')
const bare = text => text.replace(/[{}]/g, '').toLowerCase().trim()

// 新的经典结果自带分组。仅当传入纯文本旧结果时按原词表查找。
const lookup = new Map(classicGroups.flatMap(({semantic, entries}) =>
  entries.flatMap(([value]) => value.split(', ').map(tag => [tag, semantic]))))
function partsOf(text) {
  return text.split(/,\s*/).filter(Boolean).map(text => {
    const key = bare(text)
    let group = lookup.get(key)
    if (!group && outfit.has(lookup.get(key.slice(key.indexOf(' ') + 1)))) group = 'uniform'
    return {group, text}
  })
}

const peopleShot = /\b(body|face|head shot|bust|chest|hip|waist|knee|portrait|profile|shoulder|cowboy shot|american shot)\b/
const feminine = /\b(dress|gown|skirt|ballgown|sundress|dirndl|aoqun|cheongsam|geisha|ruqun|miko|maid|nun|waitress|cheerleader|serafuku|sari|kebaya|high heels|blouse|pantyhose)\b/
const legAction = /\b(leg|knees|legs|kneeling|squatting|tiptoe|tiptoes|standing|sitting|walking|running|jumping|catwalk|indian style)\b/
const lighting = /\b(light|lighting|sunbeam|sunburst|sunrise|sunlight|moonlight|backlighting|flare|glowing|glint|bloom|shadow|darkness|caustics)\b/
const indoors = /\b(indoors|interior|classroom|room|apartment|office|indoor|hall|studio|kitchen|library|cafe|gallery|museum|shop|supermarket|bookstore|livingroom|bedroom|palace)\b/
export function fits(id, row, {count, gender, special, context, close}) {
  const text = row.prompt
  if (id === 'outfit') {
    if (row.kind === 'outfit' && count !== 1) return false
    if (gender === 'boy' && feminine.test(text)) return false
    if (special && (row.kind !== 'tag' || feminine.test(text))) return false
  }
  if (id === 'pose' && (special || close) && legAction.test(text)) return false
  if (id === 'camera' && count !== 1 && peopleShot.test(text) && !(count && text === 'full body')) return false
  if (id === 'light') {
    if (/\b(night|moon|moonlight|moonlit|dark|neon)\b/.test(context) && /\b(sunlight|dawn|dusk|sunrise|god rays)\b/.test(text)) return false
    if (/\b(day|daylight|sunny|sunlight|dawn)\b/.test(context) && /\b(moonlight|starlight|dusk|twilight)\b/.test(text)) return false
    if (!indoors.test(context) && /\b(indoor|window|fireplace|studio|stage|screen)\b/.test(text)) return false
    if (indoors.test(context) && /\b(streetlight|starlight|dawn)\b/.test(text)) return false
  }
  return true
}

// 给整组和节选独立的抽取机会，避免被数量远多于它们的单标签淹没。
function draw(rows, id, options, random) {
  const choices = rows.filter(row => !options.used.has(row.prompt) && fits(id, row, options))
  const extended = choices.filter(row => row.kind !== 'tag')
  const chance = id === 'outfit' ? Math.min(0.65, extended.length / 10) : id === 'scene' ? 0.45 : 0.12
  const pool = extended.length && random() < chance ? extended : choices
  return pool[Math.floor(random() * pool.length)]
}

export async function enhance(base, {model = 'N4.5', enabled = [], random = Math.random} = {}) {
  const count = base.characters.length
  const active = new Set(enhancements.filter(({id}) =>
    enabled.includes(id) && (count || ['scene', 'light', 'camera'].includes(id))).map(g => g.id))
  if (!active.size) return {...base, sources: []}
  const pools = await poolsFor(model)
  const sources = []
  const used = new Set()
  let globalParts = base.globalParts || partsOf(base.global)
  const roleParts = base.roleParts || base.characters.map(partsOf)
  const replace = (parts, id, options, remove) => {
    if (!active.has(id)) return parts
    const item = draw(pools[id], id, {count, used, ...options}, random)
    if (!item) return parts
    used.add(item.prompt)
    const prefix = count > 1 && options.role != null ? '角色 ' + (options.role + 1) + ' · ' : ''
    sources.push({label: prefix + label[id], source: item.source, title: item.title})
    const drop = p => p.group === id || remove(p, bare(p.text))
    const index = parts.findIndex(p => drop(p) || globalTail.has(p.group))
    const remaining = parts.filter(p => !drop(p))
    remaining.splice(index < 0 ? remaining.length : index, 0, {group: id, text: item.prompt})
    return remaining
  }

  globalParts = replace(globalParts, 'scene', {}, p =>
    ['background', 'noHumanScene', 'environment'].includes(p.group))
  globalParts = replace(globalParts, 'light', {context: join(globalParts)}, (p, text) =>
    (p.group === 'effect' || p.group === 'environment') && lighting.test(text))
  globalParts = replace(globalParts, 'camera', {}, p =>
    ['cameraAngle', 'framing', 'focus'].includes(p.group))

  const close = /\b(close-up|portrait|head shot|upper body|face focus|chest up)\b/.test(join(globalParts))
  const roles = roleParts.map((parts, role) => {
    const gender = base.genders?.[role] || (/\bboy\b/.test(base.characters[role]) ||
      (/\d+boys?\b/.test(base.global) && !/\d+girls?\b/.test(base.global)) ? 'boy' : 'girl')
    const special = /\b(mermaid|lamia|centaur|fish tail)\b/.test(join(parts))
    const options = {role, gender, special, close}
    let result = replace(parts, 'outfit', options, p => outfit.has(p.group))
    result = replace(result, 'expression', options, p => p.group === 'expression')
    return replace(result, 'pose', options, p => p.group === 'action')
  })
  // 网页版把物件、效果、年份和焦点放在角色之后。组合始终作为整体插入。
  const head = globalParts.filter(p => !globalTail.has(p.group))
  const tail = globalParts.filter(p => globalTail.has(p.group))
  return {
    ...base, globalParts, roleParts: roles, global: join(globalParts), characters: roles.map(join),
    prompt: join([...head, ...roles.flat(), ...tail]), sources,
  }
}
