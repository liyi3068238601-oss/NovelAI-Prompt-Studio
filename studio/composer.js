// The enhanced generator owns its probability gates. It never starts from a
// completed web draw: a missed category must not survive in a hidden base prompt.
import {classicGroups} from './classic-data.js'
import {groups} from './random.js'
import {poolsFor, fits} from './enhance.js'
import {identify} from './identity.js'
import {themeOf, sceneWeight, relatedOptions} from './scenes.js'

export const themes = {
  '':'自动关联', beach:'海边', cafe:'咖啡馆', library:'图书馆', classroom:'教室',
  cityscape:'城市', bedroom:'室内', castle:'幻想', garden:'花园', forest:'森林', lake:'湖畔',
  'rain, wet street':'雨天街道', 'snow, snowy mountains':'雪景', 'train interior':'列车',
  'concert stage':'舞台', 'space station':'空间站', desert:'沙漠', meadow:'草原'
}
const list=[
 ['人物与外貌',[
  ['subject','人数与性别',100],['character','角色身份',35,false],
  ['hairColor','发色',70],['eyeColor','瞳色',80],['hairLength','发长',80],
  ['hairStyle','发型',50,false],['body','身体特征',25,false],['age','年龄',10,false]
 ]],
 ['造型与表现',[
  ['outfit','服装',100],['expression','表情',100],['pose','动作',100],['object','道具',45]
 ]],
 ['环境与镜头',[
  ['scene','场景',100],['time','时间',75],['light','光影',100],['camera','镜头角度',70],
  ['framing','景别',85],['composition','构图',60],['focus','画面焦点',20,false]
 ]],
 ['风格与特效',[
  ['style','艺术风格',30,false],['year','年代',20,false],['effect','特效',35]
 ]]
]
export const sections=list.map(([name,items])=>({name,items:items.map(([id,label,prob,enabled=true])=>({id,label,prob,enabled}))}))
export const categories=sections.flatMap(section=>section.items)
const labels=Object.fromEntries(categories.map(item=>[item.id,item.label]))
const identityKeys=new Set(['character','hairColor','eyeColor','hairLength','body','age','style','year'])
const oldIds=['outfit','pose','expression','scene','light','camera']
export function configuration(saved,previous=oldIds){
 const rules={}
 for(const {id,prob,enabled} of categories){
  const old=saved?.rules?.[id]
  const migrated=oldIds.includes(id)?previous.includes(id):id==='framing'||id==='composition'?previous.includes('camera'):enabled
  rules[id]={enabled:old?.enabled??migrated,prob:Number.isFinite(old?.prob)?Math.min(100,Math.max(0,Math.round(old.prob))):prob}
 }
 return {protect:saved?.protect!==false,linked:saved?.linked!==false,theme:Object.hasOwn(themes,saved?.theme)?saved.theme:'',rules}
}

const plain=s=>s.toLowerCase().replaceAll('_',' ').replace(/[{}\[\]]|[+-]?(?:\d*\.?\d+)?::/g,'').replace(/\s+/g,' ').trim()
const tags=s=>s.split(/[,，\n]/).map(plain).filter(Boolean)
const isTime=/^(?:early morning|sunrise|dawn|day|daytime|daylight|noon|afternoon|twilight|evening|sunset|dusk|night|midnight|nighttime|morning|nightfall|sunny)$/
const hasAngle=/\b(?:from (?:above|below|side|behind|front)|dutch angle|high angle|low angle|profile|overhead shot|straight-on|side view|front view|bird's-eye view|aerial view|eye-level|perspective|viewpoint|camera angle)\b/
const hasFrame=/\b(?:full body|upper body|cowboy shot|close-up|wide shot|portrait|bust shot|head shot|medium shot|long shot|establishing shot|panoramic|waist up|chest up|knee shot|full shot|american shot)\b/
const hasComposition=/\b(?:composition|rule of thirds|frame within|vanishing point|symmetry|leading lines|negative space|diagonal|centered)\b/
const lightTag=/\b(?:lighting|light|sunlight|moonlight|backlighting|rim light|light rays|sunbeam|god rays|glow|daylight|glowing|neon lights)\b/
const styles=/\b(?:chibi|photorealistic|realistic|surreal|watercolor|sketch|lineart|retro artstyle|film grain|film still|pixel art|monochrome|comic book|dark theme|poster \(medium\)|3d|ai-generated)\b/
const traits=/\b(?:old|elderly|mature|child|loli|shota|athletic|muscular|tan skin|pointy ears|freckles|heterochromia|neat hair|(?:red|brown|black|white|grey|gray|blue|silver|blonde|pink|green|orange|purple|aqua|long|short|medium|two-tone) (?:hair|eyes)|tying hair|adjusting hair|combing hair|brushing hair)\b/
const hasPeople=/\b(?:crowd|multiple (?:girls|boys|people)|[1-9]\d*(?:girl|boy|other)s?|solo|no humans|group of people|background characters|audience|passersby|couple|family photo|people in background)\b/
const catalog=Object.fromEntries(classicGroups.map(group=>[group.semantic,group.entries]))
const local=id=>groups.find(g=>g.id===id).options
const plainRow=(prompt,title=prompt,source='本地候选')=>({prompt,title,source,kind:'tag'})
const basic=rows=>rows.map(([tag,title])=>plainRow(tag,title))
const entries=(key,allow=()=>true)=>catalog[key].filter(([text])=>allow(text)).map(([text,weight])=>({...plainRow(text,text,'基础词表'),weight}))
const staticPools={
 character:local('character').filter(row=>!row.en.includes(',')).map(row=>plainRow(row.en,row.zh,'角色库')),
 hairColor:entries('hairColor'),eyeColor:entries('eyeColor'),hairLength:entries('hairLength'),
 hairStyle:entries('braidedHair',s=>!/(?:short|long) /.test(s)),body:entries('bodyFeature',s=>/^(?:tall|muscular|toned|freckles|curvy|scar|thick eyebrows|collarbone|athletic|mole under eye|plump|slim)$/.test(s)),
 age:basic([['young adult','青年'],['mature','成熟'],['old','老年']]),
 style:entries('style',s=>s!=='ai-generated'&&!/^\d{4}/.test(s)),year:entries('year'),
 time:local('time').map(row=>plainRow(row.en,row.zh)),
 focus:basic([['face focus','面部焦点'],['eye focus','眼睛焦点'],['hand focus','手部焦点'],['foreground focus','前景焦点'],['background focus','背景焦点']]),
 object:basic([['book','书本'],['letter','信件'],['camera','相机'],['bouquet','花束'],['paper airplane','纸飞机'],['pocket watch','怀表'],['notebook','笔记本'],['water bottle','水瓶'],['basket','篮子'],['teacup','茶杯'],['violin','小提琴'],['ribbon','缎带'],['lantern','灯笼'],['bicycle','自行车'],['suitcase','行李箱']]),
 effect:basic([['sparkles','闪光'],['floating particles','漂浮粒子'],['wind','风'],['bokeh','散景'],['motion lines','动态线'],['dust motes','浮尘'],['petals','花瓣'],['mist','薄雾'],['soft glow','微光'],['lens flare','镜头光晕']])
}
const cached=new WeakMap()
function catalogFor(pools){
 if(cached.has(pools))return cached.get(pools)
 const combined={...staticPools,...pools,framing:[],camera:[],composition:[],light:[],focus:[...staticPools.focus],effect:[...staticPools.effect]}
 for(const row of [...pools.camera,...pools.light]){
  const s=plain(row.prompt)
  const id=/ focus$/.test(s)?'focus':
   /^(bokeh|vignette|background blur|sparkle|lens flare)$/.test(s)?'effect':
   pools.light.includes(row)?'light':
   hasFrame.test(s)||s==='panorama'?'framing':
   hasComposition.test(s)||/构图/.test(row.source)&&!['telephoto','wide angle','forced perspective'].includes(s)?'composition':'camera'
  if(!combined[id].some(existing=>existing.prompt===row.prompt))combined[id].push(row)
 }
 cached.set(pools,combined)
 return combined
}

export async function inspect(prefix='',roles=[],config=configuration(),model='N4.5'){
 const identity=await identify(prefix,roles)
 const hasCard=roles.some(r=>r.positive?.trim()||r.name?.trim()&&!/^角色\s*\d+$/.test(r.name.trim()))
 const guarded=config.protect&&!identity.noHumans&&(identity.names.length>0||hasCard)
 const fixed=tags(prefix.replace(/(?:^|[\s,，])-\d*\.?\d+::[\s\S]*?::/g,','))
 const skip=new Set()
 if(guarded)for(const k of identityKeys)skip.add(k)
 if(config.protect&&fixed.some(t=>/^(artist:|artist |by )| \(style\)$/.test(t)||styles.test(t))){
  skip.add('style');skip.add('year')
 }
 if(identity.noHumans)for(const id of ['subject','character','age','body','hairColor','hairLength','hairStyle','eyeColor','pose','expression','outfit'])skip.add(id)
 if(identity.explicit)skip.add('subject')
 if(fixed.some(t=>isTime.test(t)))skip.add('time')
 if(fixed.some(t=>hasAngle.test(t)))skip.add('camera')
 if(fixed.some(t=>hasFrame.test(t)))skip.add('framing')
 if(fixed.some(t=>hasComposition.test(t)))skip.add('composition')
 for(const t of fixed){
  if(/\b(?:hair|eyes)$/.test(t)){
   if(/^(?:very |absurdly )?(?:long|medium|short) hair$/.test(t))skip.add('hairLength')
   else if(/(?:braided|wavy|curly|straight|messy|tied|twintail|spiked) hair$/.test(t))skip.add('hairStyle')
   else if(!/^(?:closed|half-closed|open|wide|narrow|empty|rolling) eyes$/.test(t))skip.add(t.endsWith('eyes')?'eyeColor':'hairColor')
  }
  if(/\b(?:dress|shirt|skirt|uniform|robe|outfit|coat|sweater|sundress|jacket|suit|swimsuit|bikini|armor|gown|clothes|clothing|kimono|hoodie|costume|attire|tuxedo|serafuku)\b/.test(t))skip.add('outfit')
  if(/\b(?:smile|smiling|crying|grin|scowl|smirk|blush|laughing|angry|expressionless)\b/.test(t))skip.add('expression')
  if(/\b(?:walking|standing|sitting|jumping|running|lying|kneeling|reading|wading|stretching|crouching|squatting)\b/.test(t))skip.add('pose')
  if(lightTag.test(t))skip.add('light')
  if(/\b(?:elderly|young|old|child|mature|adult|teenage)\b/.test(t))skip.add('age')
  if(/\b(?:slim|curvy|muscular|breasts|athletic|tall|plump)\b/.test(t))skip.add('body')
 }
 const context=fixed.filter(t=>!identity.names.includes(t)&&!/^artist:|^by /.test(t)).join(', ').replace(/\bstudio lighting\b/g,'')
 const fixedPlace=themeOf(context)||''
 if(fixedPlace||fixed.some(t=>/^(?:beach|cityscape|bedroom|school|aquarium|park)$/.test(t)))skip.add('scene')
 if(fixed.length){
  const catalog=catalogFor(await poolsFor(model))
  for(const [id,rows] of Object.entries(catalog)){
   if(id==='character'||id==='scene')continue
   if(rows.some(row=>fixed.includes(plain(row.prompt))))skip.add(id)
  }
 }
 return {identity,guarded,fixed,skip,fixedPlace,hasCard,context}
}

function getPeople(info,active,random){
 const {identity,guarded,fixed}=info
 if(identity.noHumans)return {count:0,genders:[],subject:''}
 let genders=[],count=1
 if(guarded||identity.explicit){
  count=Math.max(1,identity.count||identity.names.length||1)
  genders=identity.genders.slice(0,count)
 }else if(active.has('subject')){
  // Character identity can be drawn independently. Do not choose an empty scene when a character is requested.
  const ticket=random()*102
  count=ticket<70?1:ticket<90?2:ticket<97?3:active.has('character')?1:0
  genders=Array.from({length:count},()=>random()<.625?'girl':'boy')
 }
 while(genders.length<count)genders.push('other')
 let subject=''
 if(active.has('subject')){
  if(!count)subject='no humans'
  else{
   const pieces=[]
   if(count>1&&genders.includes('other'))pieces.push('multiple people')
   else for(const gender of ['boy','girl']){
    const n=genders.filter(g=>g===gender).length
    if(n)pieces.push(n+gender+(n>1?'s':''))
   }
   if(count===1)pieces.push('solo')
   subject=pieces.filter(p=>!fixed.includes(p)).join(', ')
  }
 }
 return {count,genders,subject}
}

function compatible(id,row,ctx){
 const {context,count,gender,used,active,guarded}=ctx
 const s=plain(row.prompt),words=tags(row.prompt)
 if(!s||words.some(t=>used.has(t))||hasPeople.test(s))return false
 if(!count&&/\b(?:face|hand|eye|portrait|full body|legs?|chest|head|waist|knees?)\b/.test(s))return false
 if(guarded&&(traits.test(s)||styles.test(s)||/\b(?:cyborg|demon horns|extra arms|hair ornament|animal ears|wings|one-eyed|facial hair)\b/.test(s)))return false
 if(row.kind!=='tag'||id==='scene'){
  // A composite is atomic. Drop the whole candidate instead of cutting into a weight span.
  if(!active.has('style')&&styles.test(s))return false
  if(id!=='camera'&&hasAngle.test(s)&&!active.has('camera'))return false
  if(id!=='framing'&&hasFrame.test(s))return false
  if(!active.has('composition')&&hasComposition.test(s))return false
  if(!active.has('time')&&(words.some(t=>isTime.test(t))||/\b(?:sunset|dawn|sunrise|noon|midnight|night|morning|dusk)\b/.test(s)))return false
  if(!active.has('light')&&lightTag.test(s))return false
  if(!active.has('effect')&&/\b(?:film grain|blurry|bokeh|shallow depth of field|light particles|sparkle|glowing particles)\b/.test(s))return false
  if(!active.has('pose')&&/\b(?:looking at viewer|holding|walking|kneeling|standing|wading|sitting|reaching)\b/.test(s))return false
  if(!active.has('object')&&/\b(?:camera|holding tray|instrument|guitar|violin|weapon|sword|drum|staff|parasol|water gun|bag of groceries|book|basket|umbrella)\b/.test(s))return false
 }
 if(id==='time'&&(tags(context).some(t=>isTime.test(t))||/\b(?:sunset|dawn|sunrise|noon|midnight|night|morning|dusk)\b/.test(context)))return false
 if((id==='framing'||id==='camera')&&(!count||count>1)&&hasFrame.test(s)&&!/wide shot|long shot|panoramic|full shot|full body|establishing shot/.test(s))return false
 if(id==='focus'&&/\b(?:wide shot|panoramic|long shot|panorama|establishing shot)\b/.test(context)&&/face|hand|eye/.test(s))return false
 if(id==='pose'&&/\b(?:reading|writing|taking photo)\b/.test(s)&&/\b(?:closed eyes|eyes closed)\b/.test(context))return false
 const close=/\b(?:close-up|portrait|head shot|upper body|face focus|chest up)\b/.test(context)
 return fits(id==='framing'?'camera':id,row,{count,gender,context,close,special:false})
}
function choose(pool,id,ctx,random){
 const {linked,context}=ctx
 const rows=linked?[...pool,...relatedOptions(id,context)]:pool
 const candidates=[],matching=[]
 let sum=0,linkedSum=0
 for(const row of rows){
  if(!compatible(id,row,ctx))continue
  const origin=row.kind==='outfit'||row.kind==='codex'||row.kind==='combo'
  const boost=origin?(id==='outfit'?3:6):1
  const score=linked?sceneWeight(id,row.prompt,context):1
  // Keep relevant outfits competitive even in the much larger clothing catalog.
  const w=(row.weight||1)*boost*score*(score>1&&['pose','outfit','expression'].includes(id)?8:1)
  if(w>0){sum+=w;candidates.push([row,sum])}
  if(score>1){linkedSum+=w;matching.push([row,linkedSum])}
 }
 const prefer=linkedSum>0&&['outfit','object'].includes(id)
 const ticket=random()*(prefer?linkedSum:sum)
 return (prefer?matching:candidates).find(([,edge])=>ticket<edge)?.[0]
}

const peopleKeys=new Set(['character','hairColor','eyeColor','hairLength','hairStyle','body','age','outfit','expression','pose'])
const order=['scene','time','light','framing','camera','composition','focus',
 'hairColor','eyeColor','hairLength','hairStyle','body','age','outfit','expression','pose','object','effect','style','year']
let cast
async function actors(){
 return cast??=Promise.all(staticPools.character.map(async row=>({...row,gender:(await identify(row.prompt)).genders[0]})))
}
export async function composeEnhanced({model='N4.5',prefix='',roles=[],config=configuration(),random=Math.random}={}){
 const [info,pools]=await Promise.all([inspect(prefix,roles,config,model),poolsFor(model)])
 const catalog=catalogFor(pools)
 const active=new Set()
 for(const {id} of categories){
  const {enabled,prob}=config.rules[id]
  if(!info.skip.has(id)&&enabled&&prob>0&&(prob===100||random()*100<prob))active.add(id)
 }
 const {count,genders,subject}=getPeople(info,active,random)
 const parts=[],used=new Set(info.fixed)
 let guarded=info.guarded
 function add(id,row){
  parts.push({id,label:labels[id],prompt:row.prompt,title:row.title||row.prompt,source:row.source})
  for(const t of tags(row.prompt))used.add(t)
 }
 if(subject)add('subject',plainRow(subject))
 if(active.has('character')&&count){
  const available=await actors()
  for(let i=0;i<count;i++){
   const matches=available.filter(r=>!used.has(r.prompt)&&(genders[i]==='other'||r.gender===genders[i]))
   if(!matches.length)continue
   const actor=matches[Math.floor(random()*matches.length)]
   genders[i]=actor.gender
   add('character',actor)
   if(config.protect)guarded=true
  }
  if(guarded)for(const k of identityKeys)active.delete(k)
 }
 const ctx={count,gender:genders[0],used,active,guarded,linked:config.linked,context:info.context}
 let theme=info.fixedPlace
 for(const id of order){
  if(!active.has(id)||(!count&&peopleKeys.has(id)))continue
  const manual=id==='scene'&&config.theme&&config.linked
  const row=manual?plainRow(config.theme,themes[config.theme],'指定主题'):choose(catalog[id],id,ctx,random)
  if(!row)continue
  add(id,row)
  if(id==='framing'&&hasAngle.test(plain(row.prompt)))active.delete('camera')
  if(['scene','time','framing','camera','composition','focus','expression','pose'].includes(id))
   ctx.context=[ctx.context,plain(row.prompt)].filter(Boolean).join(', ')
  if(id==='scene'||id==='time')theme=themeOf(ctx.context)||theme
 }
 const sources=parts.filter(p=>['scene','outfit','pose','expression','light','camera','framing','composition'].includes(p.id)&&p.source!=='基础词表')
 return {parts,sources,prompt:parts.map(p=>p.prompt).join(', '),guarded,theme:config.linked?theme:''}
}
