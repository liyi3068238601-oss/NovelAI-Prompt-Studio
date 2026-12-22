// 固定词在前，已选候选在后。只计算关联，不抽签，也不替调用者打开任何分类。
const clean = text => String(text ?? '').toLowerCase()
  .replace(/-\d+(?:\.\d+)?::.*?::/g, ' ').replace(/\d+(?:\.\d+)?::|::|[{}\[\]()]/g, '')
  .replace(/[_\s-]+/g, ' ').replace(/café/g, 'cafe').trim()

// 先找具体地点。天气与时间独立识别，支持“雨天的咖啡馆”和“夜里的海滩”。
const places = [
  ['海边', /\b(beach|seaside|seashore|coast|coastline|shoreline|shore|ocean|sea|lighthouse|pier|harbo[u]?r|dock|fishing village|port town|island)\b/],
  ['咖啡馆', /\b(cafe|coffee shop|coffeehouse|bakery|restaurant|tea room|menu board)\b/],
  ['图书馆', /\b(library|bookstore|bookshop|reading room|bookshelves|study room)\b/],
  ['教室', /\b(classroom|school hallway|school corridor|lecture hall|campus)\b/],
  ['花园', /\b(garden|orchard|greenhouse|park|vineyard|courtyard|flower shop|(?:sunflower|flower|wildflower|lavender) fields?|cherry blossoms?|cherry blossom tree|sakura)\b/],
  ['森林', /\b(forest|woods|woodland|grove|jungle|tree lined path)\b/],
  ['湖畔', /\b(lake|lakeside|river|riverside|riverbank|pond|waterfall|stream|canal|marsh|swamp)\b/],
  ['沙漠', /\b(desert|sand dunes?|oasis)\b/],
  ['山野', /\b(mountains?|mountainous horizon|cliff(?:side)?|hill(?:top)?|meadow|valley|(?:wheat |rice |terraced )?fields?|prairie|grassland|savanna|gorge|canyon|ravine|plateau|nature|rice terraces|rice paddy|landscape)\b/],
  ['旅途', /\b(train (?:interior|station|platform|tracks)|airport|railway|subway|railroad|bus stop|tram stop|streetcar|tram|bullet train)\b/],
  ['舞台', /\b(theater|theatre|stage|ballroom|concert hall|music hall|recording studio|dance studio|cinema)\b/],
  ['星际', /\b(space|planet|spaceship|astral plane|cryo lab|server room|cyberspace|starship|cockpit|moon base|reactor core|hangar|alien planet|orbital station|mars colony|android factory|control room|observatory|planetarium|data center|escape pod|nebula|asteroids|mecha?)\b/],
  ['幻想', /\b(fantasy|ruins|sky city|castle|temple|shrine|tower|palace|chapel|cathedral|church|cave|grotto|heaven|portal room|dungeon|fairy tale|wonderland|dreamscape|floating islands?|magic academy|realm|spirit world|elven city|dwarven hall|torii|fortress|monastery|post apocalypse|wasteland|ruined metropolis)\b/],
  ['城市', /\b(city|cityscape|town|street|alley(?:way)?|rooftop|shopping district|bridge|skyscraper|balcony|crosswalk|ferris wheel|stadium|sidewalk|fountain|carousel|village|tunnel|parking lot|market|highway|construction site|zoo|suburb|terrace|downtown|plaza|train platform|archway|festival stall|megacity|skyline|storefront|urban|skyscrapers|neon signs?)\b/],
]
const interior = /\b(indoors?|interior|room|bedroom|bookstore|library|classroom|kitchen|store|shop|apartment|office|hospital|elevator|cafe|restaurant|gym|arcade|laboratory|greenhouse|bakery|stairwell|studio|workshop|theater|museum|courtroom|ballroom|gallery|planetarium|basement|attic|apothecary|hallway|dormitory|closet|banquet hall|cinema|chapel|shopping mall|aquarium|bunker)\b/
const rain = /\b(rain|rainy|raining|rainfall|raindrops?|drizzle|downpour|puddles?|wet pavement|wet street)\b/
const snow = /\b(snow|snowy|snowing|snowfall|snowflakes?|snowfield|winter|frozen|blizzard|glacier|tundra)\b/
const night = /\b(night|nighttime|midnight|moonlit|moonlight|full moon|starry sky|starlight|nightfall)\b/
const dawn = /\b(dawn|sunrise|morning|daybreak)\b/
const dusk = /\b(dusk|sunset|twilight|evening|sundown)\b/
const day = /\b(day|daytime|daylight|noon|midday|afternoon|sunny)\b/
const close = /\b(close up|portrait|head shot|bust shot|face focus|chest up|upper body|waist up)\b/
const full = /\b(full body|full shot|wide shot|long shot|panoramic|panorama)\b/
const legs = /\b(wading|walking|running|skipping|jumping|kneeling|squatting|crossed legs|tiptoes|standing on one leg|knees up)\b/
const placeByTag = new Map()
function location(text) {
  for (let tag of text.split(/[,，\n]/)) {
    tag = tag.trim()
    if (!placeByTag.has(tag)) {
      // 花海、云海、衣物色名、发型和构图术语都不代表地点。
      const place = tag.replace(/\b(sea of (?:clouds|flowers)|ocean blue|space buns?|negative space|empty space|space suit|floating islands?|city lights|stage lighting|stage lights|field of view|depth of field|flower field print|dress shirt)\b/g, '')
      const name = /^floating islands?$/.test(tag) ? '幻想' : places.find(([, re]) => re.test(place))?.[0]
      if (placeByTag.size >= 1024) placeByTag.clear()
      placeByTag.set(tag, name || '')
    }
    if (placeByTag.get(tag)) return placeByTag.get(tag)
  }
  if (/\b(dirt road|power lines|flying ships|monastery|grazing fields)\b/.test(text)) return '山野'
  return ''
}

function analyse(text) {
  const place = location(text)
  const inside = interior.test(text) && !/\b(outdoors?|cafe terrace|outside)\b/.test(text)
  const period = night.test(text) ? 'night' : dawn.test(text) ? 'dawn' : dusk.test(text) ? 'dusk'
    : day.test(text) ? 'day' : /\b(neon|city lights)\b/.test(text) ? 'night' : ''
  const weather = snow.test(text) ? '雪景' : rain.test(text) ? '雨天' : ''
  const city = place === '城市' || (!place && /\bcity lights\b/.test(text))
  const theme = weather && !inside ? weather : city && period === 'night' ? '城市夜景'
    : place || weather || (inside ? '室内' : '')
  return {text, place, inside, period, weather, theme}
}

// 每个分类一次要算几十至几百条，复用同一份上下文。
let lastContext, last
function describe(context) {
  if (!last || context !== lastContext) {
    lastContext = context
    last = analyse(clean(context))
  }
  return last
}
export function themeOf(text) {
  return describe(text).theme
}

// 以下串为手工搭配，单个候选只写一种属性。单标签从原池加权，不复刻整个词库。
const links = {
  海边: {
    scene: '浅滩沙岸=sandy beach, shoreline|海边礁石=rocky coast, sea cliffs',
    outfit: '白裙与草帽=white sundress, straw hat, sandals|亚麻衬衣与凉鞋=linen shirt, shorts, sandals|海风蓝裙=light blue summer dress, sun hat',
    pose: '踩水=wading|踮脚小跑=skipping|伸展双臂=outstretched arms',
    object: '海螺与贝壳=conch, seashells|漂流瓶=message in a bottle|帆船=sailboat',
    light: '粼粼反光=reflected light, specular highlights|金色轮廓=golden backlight, rim light',
    effect: '海风=sea breeze, wind|水面倒影=water reflection, ripples|浪花=sea foam, splashing water',
  },
  雨天: {
    scene: '石板小巷=cobblestone street, alley|街角站台=bus stop, sidewalk',
    outfit: '雨衣和雨靴=yellow raincoat, rain boots|防雨风衣=hooded raincoat, boots',
    pose: '摊开手掌=palm up, outstretched hand|抬头=looking up',
    object: '透明雨伞=transparent umbrella|长柄伞=closed umbrella',
    light: '柔和散射=diffused light, soft shadows|反射的微光=reflected light, soft glow',
    effect: '雨滴与涟漪=raindrops, ripples|雨丝=rain streaks, mist',
  },
  咖啡馆: {
    scene: '临窗咖啡座=cafe, window seat',
    outfit: '暖色针织装=beige cardigan, white shirt|格裙搭针织衫=knit sweater, plaid skirt',
    pose: '倚桌托腮=resting chin on hand, leaning forward|安坐=sitting, hands together',
    object: '拿铁与碟子=coffee cup, saucer, latte art|甜品与红茶=teacup, strawberry cake',
    light: '窗边柔光=soft window light, soft shadows',
    effect: '蒸汽与散景=steam, bokeh',
  },
  图书馆: {
    scene: '挑高书架=library, tall bookshelves',
    outfit: '学院针织衫=sweater vest, collared shirt|开衫配长裙=cardigan, long skirt',
    pose: '低头阅读=reading, looking down|伏案书写=writing, leaning forward',
    object: '摊开的书=open book, bookmark|藏书与台灯=book stack, desk lamp',
    light: '桌边暖光=lamplight, warm lighting',
    effect: '浮尘=dust motes',
  },
  教室: {
    scene: '窗边座位=classroom, window seat',
    outfit: '学院套装=school uniform, blazer, necktie|水手服=serafuku, pleated skirt',
    pose: '低头写字=writing, looking down|举手=hand up, sitting',
    object: '课本与铅笔=textbook, pencil|笔记与橡皮=notebook, eraser',
    light: '窗格投影=window light, cast shadow',
    effect: '粉笔灰=chalk dust',
  },
  雪景: {
    scene: '雪山松林=snowy mountains, pine forest|冬日小镇=snowy village',
    outfit: '围巾与长靴=winter coat, scarf, gloves, boots|毛线帽与大衣=knit hat, duffel coat, mittens',
    pose: '呵手取暖=warming hands, hands together|抬头仰望=looking up',
    object: '雪人=snowman|雪团=snowball',
    light: '冷调漫射光=diffused light, blue shadows',
    effect: '雪花与白雾=snowflakes, visible breath|飘雪=falling snow',
  },
  城市夜景: {
    scene: '天台远眺=rooftop, city skyline|街角小巷=alley, storefront',
    outfit: '都市夹克=black jacket, jeans, sneakers|简洁风衣=long coat, ankle boots',
    pose: '侧身回望=turning head, looking back',
    object: '路灯与霓虹招牌=street lamp, neon sign|出租车=taxi',
    light: '霓虹轮廓=neon lighting, colored rim light|路灯逆光=streetlight, backlighting',
    effect: '车流光轨=light trails, bokeh|镜头光晕=lens flare, bloom',
  },
  城市: {
    scene: '石板街道=old town, cobblestone street',
    outfit: '牛仔日常=denim jacket, white shirt, sneakers|通勤风衣=trench coat, trousers, loafers',
    pose: '迈步回望=walking, looking back',
    object: '单车=bicycle|随身相机=camera',
    effect: '街头动感=motion blur, bokeh',
  },
  花园: {
    scene: '玫瑰庭院=rose garden, courtyard',
    outfit: '花纹长裙=floral dress, straw hat|棉麻衬衣=linen shirt, vest',
    pose: '微微俯身=leaning forward, head tilt',
    object: '花篮=wicker basket, bouquet|植物图册=botanical illustration, open book',
    light: '斑驳柔光=dappled light, soft shadows',
    effect: '飞花=falling petals, wind',
  },
  森林: {
    scene: '林间小径=forest, winding path',
    outfit: '林间旅行装=hooded cloak, tunic, leather boots|徒步装=field jacket, hiking boots',
    pose: '驻足回望=standing, looking back',
    object: '木杖=wooden staff|松果与蘑菇=pine cone, mushroom',
    light: '林间光束=volumetric lighting, light rays',
    effect: '林雾=mist, floating particles',
  },
  湖畔: {
    scene: '湖上木桥=lake, wooden bridge',
    outfit: '浅色长裙=white dress, cardigan|轻便衬衣=striped shirt, rolled up sleeves',
    pose: '俯看水面=leaning forward, looking down',
    object: '小舟=rowboat|睡莲=water lily',
    light: '水光=reflected light, caustics',
    effect: '涟漪=water reflections, ripples',
  },
  室内: {
    outfit: '居家针织装=loose sweater, soft trousers|亚麻长裙=linen dress, cardigan',
    pose: '倚坐=sitting, leaning back',
    object: '茶杯与花瓶=teacup, vase|桌灯=table lamp',
    light: '窗边侧光=window light, sidelighting',
    effect: '微尘=dust motes',
  },
  山野: {
    outfit: '远足外套=windbreaker, cargo pants, hiking boots',
    pose: '远眺=standing, looking afar',
    object: '远足装备=compass, backpack',
    effect: '风与薄雾=wind, mist',
  },
  沙漠: {
    outfit: '挡沙斗篷=hooded cloak, scarf, boots',
    pose: '遮阳远眺=hand shading eyes, looking afar',
    object: '旅行水壶=canteen',
    effect: '扬沙=blowing sand, heat haze',
  },
  旅途: {
    outfit: '旅行衬衣=collared shirt, trousers, loafers',
    pose: '侧身等候=waiting, looking to the side',
    object: '旅行箱与车票=suitcase, ticket',
    effect: '窗外掠影=motion blur',
  },
  舞台: {
    outfit: '礼服套装=tuxedo, bowtie|晚礼服=evening gown, long gloves',
    pose: '张开双臂=dancing, arms outstretched',
    object: '话筒=microphone, microphone stand|提琴=violin',
    light: '舞台聚光=stage lighting, spotlight',
    effect: '彩纸与闪光=confetti, sparkle',
  },
  幻想: {
    outfit: '绣金披风=embroidered cloak, tunic, leather boots|银色铠甲=silver armor, cape',
    pose: '伸出手掌=palm up, outstretched hand',
    object: '魔法书=grimoire, crystal ball|仪式法杖=magic staff',
    light: '神秘辉光=ethereal glow, rim lighting',
    effect: '萤光粒子=glowing particles, magical aura',
  },
  星际: {
    outfit: '太空制服=spacesuit, gloves, boots|机能夹克=futuristic jacket, utility belt',
    pose: '伸手=outstretched hand, reaching',
    object: '全息面板=holographic display|探测机=drone',
    light: '冷色边光=blue rim light, colored lighting',
    effect: '电子微光=glowing particles, chromatic aberration',
  },
}

// 预编译手选条目及其关键词。原词池命中关联词也会提高权重。
for (const [theme, groups] of Object.entries(links)) {
  for (const [id, entries] of Object.entries(groups)) {
    const rows = entries.split('|').map(line => {
      const [title, prompt] = line.split('=')
      return {prompt, title, source: '自编关联 · ' + theme, kind: 'theme'}
    })
    groups[id] = {
      rows,
      exact: new Set(rows.map(item => clean(item.prompt))),
      terms: new Set(rows.flatMap(item => clean(item.prompt).split(', '))),
    }
  }
}

const moods = {
  '海边 花园 湖畔 山野': /smile|happy|cheerful|giggling|relaxed|joy|playful|gentle|peaceful/,
  '咖啡馆 室内 图书馆 教室': /smile|calm|curious|tender|pensive|gentle|shy|peaceful|focused|serious/,
  '城市夜景 雨天 雪景 旅途': /wistful|pensive|melancholy|calm|dreamy|thoughtful|gentle|serene|bittersweet/,
  '城市 舞台': /confident|playful|smile|cheerful|determined|excited/,
  '幻想 森林 沙漠 星际': /awe|curious|wonder|determined|serene|gentle|serious/,
}
const times = {
  '海边 湖畔 山野 沙漠': /sunrise|sunset|golden hour|dusk/,
  '咖啡馆 室内 图书馆 教室 花园': /morning|afternoon|day/,
  '雨天 雪景 旅途 城市': /evening|dusk|afternoon|night/,
  '森林 幻想': /dawn|morning|twilight/,
  '城市夜景 舞台 星际': /night|midnight/,
}
function preferred(table, theme, text) {
  return Object.entries(table).some(([names, pattern]) => names.split(' ').includes(theme) && pattern.test(text))
}

function clash(id, value, info) {
  const {text, period, inside, weather, theme} = info
  if (['scene', 'light', 'time', 'effect'].includes(id)) {
    if (period === 'night' && (day.test(value) || dawn.test(value) || dusk.test(value) ||
      /\b(sunlight|sunbeam|sunshine|golden hour|god rays)\b/.test(value))) return true
    if (period && period !== 'night' && night.test(value)) return true
    if ((period === 'dawn' && dusk.test(value)) || (period === 'dusk' && dawn.test(value))) return true
    if (id === 'time' && period === 'day' && dusk.test(value)) return true
    if (id === 'time' && (period === 'dawn' || period === 'dusk') && day.test(value)) return true
    if (weather === '雨天' && /\b(sunny|sunlight|sunbeam|clear sky|harsh shadows|snow|snowflakes)\b/.test(value)) return true
    if (weather === '雪景' && /\b(summer|tropical|heat haze|falling petals|rain)\b/.test(value)) return true
    if (/\b(summer|tropical)\b/.test(text) && snow.test(value)) return true
  }
  if (id === 'light') {
    if (inside && /\b(streetlight|street lamp|starlight)\b/.test(value)) return true
    if (!inside && (theme || /\boutdoors?\b/.test(text)) &&
      /\b(window|fireplace|indoor|studio|screen)\b/.test(value)) return true
    if (theme && theme !== '舞台' && /\bstage lighting\b/.test(value)) return true
  }
  if (id === 'outfit') {
    if ((weather === '雪景' || /\bcold weather\b/.test(text)) &&
      /\b(sundress|summer|sandals|straw hat|shorts|sleeveless|swimwear|bikini)\b/.test(value)) return true
    if ((/\b(summer|tropical)\b/.test(text) || (!weather && ['海边', '沙漠'].includes(theme))) &&
      /\b(winter|puffer|fur|woolen|earmuffs|mittens|duffel coat|snow boots)\b/.test(value)) return true
    if (inside && /\b(raincoat|rain boots)\b/.test(value)) return true
  }
  if (id === 'pose') {
    if (close.test(text) && legs.test(value)) return true
    if (/\bwading\b/.test(value) && theme && !['海边','湖畔'].includes(theme)) return true
    if (/\b(sitting|lying)\b/.test(text) && /\b(standing|running|walking|jumping)\b/.test(value)) return true
    if (/\bstanding\b/.test(text) && /\b(sitting|lying|kneeling)\b/.test(value)) return true
    if (inside && /\b(running|jumping|skipping|sprinting)\b/.test(value)) return true
  }
  if (id === 'framing' || id === 'camera') {
    if ((close.test(text) && full.test(value)) || ((full.test(text) || legs.test(text)) && close.test(value))) return true
    if (/\b(from above|high angle|top down view)\b/.test(text) && /\b(from below|low angle)\b/.test(value)) return true
    if (/\b(from below|low angle)\b/.test(text) && /\b(from above|high angle|top down view)\b/.test(value)) return true
    if (/\b(facing viewer|from front|front view)\b/.test(text) && /\b(from behind|rear view)\b/.test(value)) return true
    if (/\b(from behind|rear view)\b/.test(text) && /\b(from front|front view|straight on)\b/.test(value)) return true
  }
  return false
}

export function sceneWeight(id, text, context = '') {
  const value = clean(text)
  if (!value) return 0
  const info = describe(context)
  const {theme, place, inside, period} = info
  if (clash(id, value, info)) return 0
  if (id === 'scene') {
    const next = analyse(value)
    if (inside && !next.inside && next.place && !['旅途', '幻想', '星际', '舞台'].includes(next.place)) return 0
    if (!inside && /\boutdoors?\b/.test(info.text) && next.inside) return 0
    if (place && next.place !== place) return 0
    if (theme === '城市夜景' && !place && next.place !== '城市') return 0
    if (theme === '室内' && !next.inside) return 0
  }
  if (!theme) return 1
  const link = links[theme]?.[id]
  if (link?.exact.has(value)) return id === 'scene' ? 30 : 48
  if (link && value.split(/,\s*/).some(term => link.terms.has(term))) return 10
  switch (id) {
    case 'scene':
      if (theme === '雨天' && /street|alley|city|station|cafe|bus stop|bridge/.test(value)) return 12
      if (theme === '雪景' && /mountain|village|forest|cabin|town|lake/.test(value)) return 12
      if (theme === analyse(value).theme) return 10
      break
    case 'time':
      if (period && analyse(value).period === period) return 9
      if (preferred(times, theme, value)) return 6
      break
    case 'light':
      if (theme === '海边' && /rim light|sunlight|sunbeam|backlight|reflected|golden|caustics/.test(value)) return 12
      if (['花园','森林'].includes(theme) && /sunlight|dappled|god rays|volumetric|firefly/.test(value)) return 10
      if (inside && /window|lamp|warm light|soft light/.test(value)) return 8
      if (period === 'night' && /moonlight|lantern|starlight|neon/.test(value)) return 8
      if (period === 'dusk' && /golden|rim light|backlight|warm light/.test(value)) return 9
      break
    case 'camera':
    case 'framing':
      if (inside && /medium shot|upper body|eye level|side view|three quarter|frame within|depth of field/.test(value)) return 8
      if (!inside && /wide shot|full body|panoram|long shot|wide angle|low angle|rule of thirds|leading lines/.test(value)) return 8
      break
    case 'expression':
      if (preferred(moods, theme, value)) return 7
      break
    case 'outfit':
      if (theme === '海边' && /\b(sundress|white dress|summer dress|straw hat|sandals)\b/.test(value)) return 16
      if (theme === '雪景' && /coat|scarf|winter|gloves|boots/.test(value)) return 12
      if (theme === '雨天' && /coat|boots/.test(value)) return 10
      if (['幻想','星际'].includes(theme) && /armor|cloak|cape|spacesuit|pilot suit/.test(value)) return 10
      if (['海边','教室','图书馆','咖啡馆','室内','花园'].includes(theme) &&
          /\b(armor|military|spacesuit|maid|wizard|mage|knight|camouflage|hazmat|pilot suit)\b/.test(value)) return 0
      break
    case 'object':
      if (theme === '海边' && /shell|starfish|beachball|surfboard|beach towel/.test(value)) return 15
      if (theme === '雨天' && /umbrella/.test(value)) return 15
      if (['图书馆','教室'].includes(theme) && /book|pen|pencil|chalk|desk/.test(value)) return 12
      if (theme === '咖啡馆' && /coffee|mug|teacup|cake|pastry/.test(value)) return 12
      break
    case 'effect':
      if (theme === '海边' && /wind|breeze|reflection|ripples|water/.test(value)) return 14
      if (theme === '雨天' && /rain|water drop|reflection|ripples/.test(value)) return 12
      break
  }
  return 1
}

export function relatedOptions(id, context = '') {
  const info = describe(context)
  const group = links[info.theme]?.[id]
  if (!group?.rows) return []
  return group.rows.filter(row => sceneWeight(id, row.prompt, context) > 0).map(row => ({...row}))
}
