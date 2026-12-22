// One candidate per line. Commas belong to the candidate, including for custom pools.
function options(text) {
  const entries = [];
  for (const line of text.split(/\r\n?|\n/)) {
    const split = line.indexOf("=");
    const en = line.slice(split + 1).trim();
    if (!/[^,，\s]/.test(en)) continue;
    const zh = split < 0 ? en : line.slice(0, split).trim() || en;
    entries.push({ zh, en });
  }
  return entries;
}

// Spellings follow the local character table, including the work qualifier.
function cast(work, text) {
  return options(text).map(({ zh, en }) => ({ zh, en: en + " (" + work + ")" }));
}

const women = [
  ...cast("honkai: star rail", `
    流萤=firefly
    星=stelle
    遐蝶=castorice
    绯英=evanescia
    卡芙卡=kafka
    黄泉=acheron
    知更鸟=robin
    姬子=himeko
    大黑塔=the herta
    阮·梅=ruan mei
    黑天鹅=black swan
    镜流=jingliu
    飞霄=feixiao
    符玄=fu xuan
    忘归人=fugue
    希儿=seele
    托帕=topaz
    翡翠=jade
  `),
  { zh: "布洛妮娅·兰德", en: "bronya rand" },
  ...cast("genshin impact", `
    甘雨=ganyu
    申鹤=shenhe
    夜兰=yelan
    琴=jean
    优菈=eula
    凝光=ningguang
    娜维娅=navia
  `),
  ...cast("wuthering waves", `
    长离=changli
    守岸人=shorekeeper
  `),
];
const men = [
  ...cast("honkai: star rail", `
    穹=caelus
    丹恒=dan heng
    砂金=aventurine
    星期日=sunday
    刃=blade
    白厄=phainon
    万敌=mydei
    真理医生=dr. ratio
    那刻夏=anaxa
  `),
  ...cast("genshin impact", `
    钟离=zhongli
    艾尔海森=alhaitham
    那维莱特=neuvillette
    迪卢克=diluc
    卡维=kaveh
  `),
];
const actors = [...women, ...men];
const pairs = [
  "流萤与星", "星与遐蝶", "流萤与卡芙卡", "希儿与布洛妮娅·兰德", "黄泉与黑天鹅",
  "大黑塔与阮·梅", "镜流与飞霄", "甘雨与申鹤", "夜兰与凝光", "琴与优菈",
  "流萤与穹", "星与丹恒", "知更鸟与星期日", "托帕与砂金", "卡芙卡与刃",
  "钟离与凝光", "娜维娅与那维莱特", "穹与丹恒", "白厄与万敌",
  "砂金与真理医生", "刃与丹恒", "艾尔海森与卡维",
].map(zh => ({
  zh,
  en: zh.split("与").map(name => actors.find(actor => actor.zh === name).en).join(", "),
}));

export const groups = [
  { id: "subject", label: "人数/主体", prob: 100, options: options(`
    单人女性=1girl, solo
    单人男性=1boy, solo
    两位女性=2girls
    一女一男=1girl, 1boy
    两位男性=2boys
  `) },
  { id: "character", label: "角色", prob: 75, options: [...actors, ...pairs] },
  { id: "expression", label: "表情", prob: 100, options: options(`
    浅浅一笑=slight smile
    笑弯了眼=smile, closed eyes
    开怀大笑=laughing, open mouth
    俏皮眨眼=one eye closed, smile
    忍住笑意=stifled laugh, hand over mouth
    得意的笑=smug, grin
    安静凝望=calm expression, looking at viewer
    含羞微笑=shy, blush, smile
    眼含泪光=watery eyes, bittersweet smile
    若有所思=pensive, looking away
    望向远方=looking afar, serene expression
    眼神坚定=determined, furrowed brow
    屏息专注=focused, serious
    好奇歪头=curious, head tilt
    惊喜睁眼=surprised, sparkling eyes
    轻轻鼓腮=pouting, puffed cheeks
    困倦半睁眼=sleepy, half-closed eyes
    低眉惆怅=melancholy, downcast eyes
    释然闭眼=closed eyes, peaceful expression
    冷静自信=confident smile, raised eyebrow
  `) },
  { id: "outfit", label: "服装", prob: 92, options: options(`
    米白开衫与牛仔裤=cream cardigan, white shirt, blue jeans
    藏蓝针织背心=navy sweater vest, collared shirt, pleated trousers
    卷袖亚麻衬衫=linen shirt, rolled up sleeves, high-waist pants
    条纹衫与帆布包=striped shirt, jeans, canvas tote bag
    棕色灯芯绒外套=brown corduroy jacket, turtleneck, black pants
    格纹围巾与长大衣=plaid scarf, long coat, wool gloves
    浅色双排扣风衣=beige trench coat, double-breasted, leather belt
    运动夹克与长裤=track jacket, track pants, sneakers
    宽松连帽衫=oversized hoodie, cargo pants, high-top sneakers
    复古牛仔外套=denim jacket, white t-shirt, brown pants
    酒红丝绒西装=burgundy velvet suit, white shirt, brooch
    衬衫与吊带裤=button-up shirt, suspenders, dress pants
    橄榄绿旅行装=green jacket, backpack, lace-up boots
    深色礼服西装=black suit, waistcoat, bowtie
    剑士短披风=short cape, leather armor, bracers, boots
    星纹法袍=navy robe, star print, gold trim, high collar
    兜帽旅行斗篷=hooded cloak, tunic, leather satchel
    银甲配蓝披风=silver armor, blue cape, gauntlets
    林间游侠=green cloak, embroidered tunic, belt pouch
    白金祭礼长袍=white robe, gold embroidery, layered sleeves
    绣竹汉服=hanfu, wide sleeves, bamboo print, sash
    靛蓝和服=indigo kimono, obi, wave print
    白色机能夹克=white techwear jacket, utility belt, black gloves
    轻型星际制服=futuristic uniform, high collar, glowing trim
    淡蓝衬衫裙=blue shirt dress, braided belt, long skirt
    茶色长裙与贝雷帽=brown skirt, cream blouse, beret
    蕾丝领复古裙=long dress, lace collar, puff sleeves, ribbon
    小碎花长裙=floral print, sundress, straw hat
    墨绿丝绒晚礼服=green evening gown, long sleeves, pearl earrings
    深色格纹长裙=plaid skirt, long skirt, knit sweater
    云肩与马面裙=hanfu, cloud collar, mamianqun, embroidered hem
    月白斗篷长裙=white dress, capelet, silver embroidery
  `) },
  { id: "action", label: "动作", prob: 100, options: options(`
    转身回望=looking back, turning around
    抬手招呼=waving, hand up
    拢起耳边碎发=tucking hair behind ear
    摊开手心=palm up, outstretched hand
    将花束抱在怀里=holding bouquet, flowers
    轻嗅一朵花=smelling flower, holding flower
    双手捧杯=holding cup, both hands
    拆开来信=holding letter, open envelope
    端详纸鹤=holding origami crane, looking down
    翻到下一页=reading, open book, turning a page
    认真写字=writing, holding pen, notebook
    低头速写=sketching, sketchbook, pencil
    举起相机=holding camera, taking picture
    拉小提琴=playing violin, violin bow
    弹奏吉他=playing guitar, sitting
    靠着栏杆=leaning on railing
    轻快漫步=walking, mid-stride
    小跑着向前=running, dynamic pose
    舒展双臂=stretching, arms up
    坐着抱膝=sitting, hugging own knees
    随旋律起舞=dancing, graceful pose
    手指绕起光带=hand up, magic, glowing ribbon
    托起一颗星星=holding glowing star, light particles
    伸手迎接蝴蝶=outstretched hand, butterfly on finger
    并肩而行=walking, side by side
    背靠背站立=standing, back-to-back
    两人相视=looking at another, facing each other
    牵着手=holding hands
    分享一本书=reading together, open book
    递出小礼物=offering gift, gift box
  `) },
  { id: "scene", label: "场景", prob: 100, options: options(`
    临街咖啡馆=indoors, cafe, window seat, potted plant
    独立书店=indoors, bookstore, wooden shelves, stacked books
    拱顶图书馆=indoors, library, vaulted ceiling, tall bookshelves
    暖木画室=indoors, art studio, easel, paint tubes
    花店的玻璃房=indoors, greenhouse, flowers, glass ceiling
    唱片店=indoors, record store, vinyl records, posters
    列车窗边=indoors, train interior, window, passing scenery
    公寓起居室=indoors, living room, sofa, houseplant
    老式面包房=indoors, bakery, bread, wooden counter
    旋转楼梯=indoors, spiral staircase, stained glass
    音乐厅=indoors, concert hall, grand piano, stage curtains
    太空观景舱=indoors, spaceship interior, viewing window, planet
    星象仪大厅=indoors, observatory, celestial globe, brass gears
    古堡长廊=indoors, castle corridor, arches, tapestry
    水族馆隧道=indoors, aquarium, underwater tunnel, school of fish
    雨后石板街=outdoors, cobblestone street, puddles, reflection
    河畔樱花道=outdoors, riverside, cherry blossoms, falling petals
    小镇电车站=outdoors, tram stop, tram, overhead wires
    海边灯塔=outdoors, seaside, lighthouse, waves
    山坡风车=outdoors, grassy hill, windmill, wildflowers
    海港栈桥=outdoors, pier, harbor, sailboat
    向日葵花田=outdoors, sunflower field, summer, blue sky
    银杏林荫道=outdoors, tree-lined path, ginkgo, autumn leaves
    竹林石径=outdoors, bamboo forest, stone path
    湖心木桥=outdoors, wooden bridge, lake, water lilies
    雪中小镇=outdoors, winter, snowing, snow-covered rooftops
    城市天台=outdoors, rooftop, cityscape, rooftop fence
    霓虹夜市=outdoors, night market, night, neon signs, food stalls
    花灯河岸=outdoors, floating lanterns, river, night
    高山星野=outdoors, mountain, starry sky, milky way
    浮岛与云海=outdoors, floating islands, sea of clouds, ruins
    水晶遗迹=outdoors, ancient ruins, glowing crystals, moss
    萤火森林=outdoors, forest, fireflies, night
    天空列车站=outdoors, sky, elevated railway, airship
    沙海古城=outdoors, desert, sand dunes, sandstone architecture
    玫瑰庭院=outdoors, rose garden, stone fountain, archway
  `) },
  { id: "time", label: "时间", prob: 90, options: options(`
    拂晓=dawn
    日出=sunrise
    清晨=early morning
    白昼=day
    正午=noon
    午后=afternoon
    日落=sunset
    暮色=dusk
    入夜=night
    午夜=midnight
  `) },
  { id: "light", label: "光影", prob: 100, options: options(`
    柔和漫射光=soft lighting, diffused light
    逆光勾边=backlighting, rim light
    细腻侧光=side lighting, soft shadows
    明暗对照=chiaroscuro, dramatic lighting
    电影感轮廓光=cinematic lighting, rim light
    朦胧辉光=soft glow, bloom
    体积光束=volumetric lighting, light rays
    粒子微光=glowing particles, ambient light
    暖冷交错=warm light, cool shadows
    水面反光=reflected light, caustics
    窗格日影=sunlight, window shadow
    斑驳树影=dappled sunlight, leaf shadow
    晴日天光=sunlight, cast shadow
    低角度金辉=golden hour, long shadows
    柔和月光=moonlight, blue shadows
    城市灯影=city lights, bokeh
    温暖烛光=candlelight, warm lighting
    霓虹边光=neon lights, rim light
  `) },
  { id: "framing", label: "构图", prob: 100, options: options(`
    面部特写=portrait, close-up
    半身浅景深=upper body, depth of field
    腰部以上=waist up, medium shot
    大腿以上=cowboy shot
    全身居中=full body, centered composition
    环境远景=wide shot, scenery
    前景虚化=blurry foreground, depth of field
    三分构图=rule of thirds, negative space
    斜线构图=diagonal composition, dutch angle
    低机位仰拍=from below, perspective
    高机位俯拍=from above, foreshortening
    侧面轮廓=side view, profile
    三分之二侧面=three-quarter view
    框景构图=framing, frame within a frame
    对称构图=symmetrical composition
    纵深引导线=leading lines, vanishing point
  `) },
  { id: "style", label: "画风", prob: 100, options: options(`
    清透赛璐璐=anime coloring, cel shading, clean lineart
    柔彩动画插画=anime style, pastel colors, soft shading
    水彩纸本=watercolor (medium), paper texture, soft edges
    不透明水粉=gouache (medium), textured brushstrokes
    彩色铅笔=color pencil (medium), hatching
    钢笔淡彩=pen (medium), fine lineart, watercolor wash
    水墨淡设色=ink wash painting, limited palette, negative space
    厚涂油彩=oil painting (medium), impasto, brushstrokes
    复古动画=retro artstyle, 1990s (style), film grain
    新艺术装饰=art nouveau, ornamental border, flowing lines
    童话绘本=storybook illustration, soft textures
    幻想概念绘=high fantasy, concept art, painterly
    书封插画=cover illustration, intricate detail
    日系平涂=flat color, bold outlines, graphic design
    数字厚涂=digital painting, painterly, detailed shading
    木版套色=woodblock print, flat color, limited palette
    剪纸层叠=paper cutout, layered paper, paper texture
    柔焦粉彩=soft pastel (medium), textured paper
  `) },
];

export function defaults() {
  const entries = groups.map(({ id, prob }) => [id, {
    enabled: true, prob, locked: false, value: null, custom: "",
  }]);
  return { groups: Object.fromEntries(entries), exclude: "", fixed: "" };
}

const splitTags = text => text.split(/[,，\r\n]/).map(s => s.trim()).filter(Boolean);
const key = text => text.normalize("NFKC").toLowerCase().replace(/[\s_]+/g, " ").trim();
const tagKey = text => key(text).replace(/^[+-]?(?:\d*\.)?\d+::|::$/g, "").trim();

function filters(config) {
  const blocked = new Set(splitTags(config.exclude || "").map(tagKey));
  if (blocked.size) {
    for (const { zh, en } of actors) {
      const short = en.split(" (")[0];
      if (blocked.has(zh) || blocked.has(short)) blocked.add(en);
    }
  }
  return blocked;
}

function excluded(value, blocked) {
  if (!blocked.size) return false;
  return blocked.has(key(value.zh || "")) || splitTags(value.en).some(s => blocked.has(tagKey(s)));
}

// Internal traits are used only for matching. Keep them out of the exported options.
const castType = new Map([
  ...women.map(({ en }) => [en, "f"]),
  ...men.map(({ en }) => [en, "m"]),
]);
const persons = ["subject", "character", "expression", "outfit", "action"];

function traits(id, en) {
  const tags = new Set(splitTags(en).map(tagKey));
  if (persons.includes(id) && !tags.has("no humans")) tags.add("@person");
  const names = [...tags].map(tag => castType.get(tag)).filter(Boolean);
  if (names.length && id === "fixed") tags.add("@fixedCast");
  if (id === "character") tags.add("@character");
  let shape = names.sort().join("");
  if (tags.has("2girls")) shape = "ff";
  else if (tags.has("2boys")) shape = "mm";
  else if (tags.has("1girl") && tags.has("1boy")) shape = "fm";
  else if (tags.has("1girl")) shape = "f";
  else if (tags.has("1boy")) shape = "m";
  if (shape) {
    tags.add("@" + shape);
    tags.add(shape.length > 1 ? "@multiple" : "solo");
  }
  return tags;
}

// Symmetric rules also cover the reverse situation, e.g. a locked light before a new time.
const incompatible = new Map();
function separate(left, right) {
  const a = splitTags(left);
  const b = splitTags(right);
  for (const [from, to] of [[a, b], [b, a]]) {
    for (const tag of from) {
      if (!incompatible.has(tag)) incompatible.set(tag, new Set());
      for (const other of to) incompatible.get(tag).add(other);
    }
  }
}

const shapes = ["@f", "@m", "@ff", "@fm", "@mm"];
for (const shape of shapes) separate(shape, shapes.filter(s => s !== shape).join(","));
separate("@fixedCast", "@character");
separate("no humans", "@person, portrait, upper body, waist up, cowboy shot, full body, side view");
separate("solo", "@multiple, multiple girls, multiple boys, side by side, back-to-back, looking at another, holding hands, reading together");
separate("@m, @mm, @fm", "skirt, brown skirt, long skirt, shirt dress, long dress, sundress, green evening gown, mamianqun, white dress");
separate("indoors", "outdoors, dappled sunlight, running, snowing");
separate("outdoors", "window shadow");
separate("winter, snow, snowing", "summer, sundress, straw hat, rolled up sleeves");
separate("summer, desert", "wool gloves, long coat, turtleneck");
separate("night, nighttime, midnight, moonlight, starry sky, city lights, neon lights", "day, daytime, noon, afternoon, morning, early morning, dawn, sunrise, sunset, sunlight, dappled sunlight, golden hour, blue sky");
separate("night, midnight, starry sky", "dusk");
separate("early morning, morning, dawn, sunrise", "noon, afternoon, sunset, dusk");
separate("noon", "golden hour, sunset, dusk");
separate("dusk, candlelight", "sunlight, dappled sunlight");
separate("rain, raining, snowing", "sunlight, dappled sunlight, golden hour, blue sky");
separate("desert, snowing, spaceship interior, train interior", "caustics");
separate("underwater tunnel, train interior", "candlelight, dancing, arms up");
separate("closed eyes, looking at viewer, looking away, looking afar", "reading, reading together, writing, sketching, taking picture, looking down, looking at another");
separate("looking at viewer", "profile");
separate("hand over mouth", "holding hands, playing violin, playing guitar, both hands, arms up, holding camera");
separate("running, walking, dancing, hugging own knees, full body, wide shot, @multiple", "close-up");
separate("running, dancing, hugging own knees", "upper body, waist up");
separate("sitting", "standing, running, walking");
separate("from above", "from below");

function prepare(id, values) {
  return values.map(value => ({ value, tags: traits(id, value.en) }));
}
const builtins = new Map(groups.map(group => [group.id, prepare(group.id, group.options)]));

export function compose(config, values) {
  const blocked = filters(config);
  const fixed = (config.fixed || "").trim().replace(/[,，]+$/, "");
  const output = fixed ? [fixed] : [];
  const seen = new Set(splitTags(fixed).map(key));
  for (const { id } of groups) {
    const value = values[id];
    if (config.groups[id]?.enabled === false || !value?.en || excluded(value, blocked)) continue;
    // A weighted span can contain several commas. Keep it intact.
    const tags = value.en.includes("::") ? [value.en.trim()] : splitTags(value.en);
    for (const tag of tags) {
      const normalized = key(tag);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        output.push(tag);
      }
    }
  }
  return output.join(", ");
}

export function roll(config, previous = {}, onlyId = null) {
  const values = {};
  const blocked = filters(config);
  const forbidden = new Set();
  const pending = [];
  function reserve(tags) {
    for (const tag of tags) {
      for (const other of incompatible.get(tag) || []) forbidden.add(other);
    }
  }

  reserve(traits("fixed", config.fixed || ""));
  for (const { id, prob } of groups) {
    const state = config.groups[id] || {};
    values[id] = null;
    if (state.enabled === false) continue;
    if (state.locked || (onlyId !== null && id !== onlyId)) {
      const kept = state.locked ? state.value ?? previous[id] : previous[id] ?? state.value;
      if (kept?.en && !excluded(kept, blocked)) {
        values[id] = { zh: kept.zh, en: kept.en };
        reserve(traits(id, kept.en));
      }
      continue;
    }
    const chance = Math.max(0, Math.min(100, Number(state.prob ?? prob)));
    if (!chance || (chance < 100 && Math.random() * 100 >= chance)) continue;
    const custom = (state.custom || "").trim();
    const pool = custom ? prepare(id, options(custom)) : builtins.get(id);
    pending.push({ id, pool, priority: custom ? pool.length : Number.MAX_SAFE_INTEGER });
  }

  // Satisfy narrower user pools first. Built-ins otherwise keep the displayed order.
  pending.sort((a, b) => a.priority - b.priority);
  for (const { id, pool } of pending) {
    const last = key(previous[id]?.en || "");
    const choices = [];
    let repeat = null;
    for (const entry of pool) {
      if (excluded(entry.value, blocked)) continue;
      if ([...entry.tags].some(tag => forbidden.has(tag))) continue;
      if (last && key(entry.value.en) === last) repeat = entry;
      else choices.push(entry);
    }
    const selection = choices.length ? choices[Math.floor(Math.random() * choices.length)] : repeat;
    if (selection) {
      values[id] = { ...selection.value };
      reserve(selection.tags);
    }
  }
  return { values, prompt: compose(config, values) };
}
