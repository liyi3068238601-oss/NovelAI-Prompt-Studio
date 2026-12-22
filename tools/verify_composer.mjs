// Use the actual offline Python queries for this checkout (sample or personal).
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {categories, configuration, composeEnhanced, inspect} from '../studio/composer.js'

globalThis.fetch = async path => {
 const url = new URL(path, 'http://127.0.0.1')
 assert.match(url.pathname,/^\/api\/(pools|identities)$/)
 const body=execFileSync('python',['-B','-X','utf8','-c',
  'import json, sys; from tools.studio_queries import handle; print(json.dumps(handle(*json.load(sys.stdin))))'
 ],{cwd:new URL('../',import.meta.url),input:JSON.stringify([url.pathname,Object.fromEntries(url.searchParams)]),encoding:'utf8'})
 return new Response(body)
}
const fire='firefly (honkai: star rail)'
const keys=r=>r.parts.map(p=>p.id)
const all=configuration()
for(const rule of Object.values(all.rules))Object.assign(rule,{enabled:true,prob:100})
const blocked=['character','hairColor','eyeColor','hairLength','body','age','style','year']
const previous=configuration(null,['pose','expression'])
assert.ok(!previous.rules.outfit.enabled&&!previous.rules.camera.enabled&&!previous.rules.framing.enabled)
assert.ok(previous.rules.expression.enabled&&previous.rules.pose.enabled)
assert.equal(categories.length,22)
let seed=938
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
for(const model of ['N4.5','N5']){
 const draw=(config,prefix='',rng=random,roles=[])=>composeEnhanced({model,prefix,config,random:rng,roles})
 const only=structuredClone(all)
 for(const rule of Object.values(only.rules))rule.enabled=false
 assert.equal((await draw(only,fire)).prompt,'')
 for(const {id} of categories){
  const rule=only.rules[id]
  rule.enabled=true
  for(const [prob,roll,hit] of [[0,0,false],[37,.369,true],[37,.37,false],[100,.21,true]]){
   rule.prob=prob
   const result=await draw(only,'',()=>roll)
   assert.deepEqual(keys(result),hit?[id]:[],model+' '+id+' '+prob+' '+roll)
  }
  rule.enabled=false
 }
 const settings=structuredClone(all)
 settings.theme='beach'
 for(let i=0;i<45;i++){
  const result=await draw(settings,i%2?fire+',':'1.2::'+fire+'::')
  assert.ok(result.guarded)
  assert.equal(result.theme,'海边')
  assert.ok(result.prompt.startsWith('1girl, solo, beach, '))
  assert.ok(!keys(result).some(id=>blocked.includes(id)))
  assert.doesNotMatch(result.prompt,/\b(?:2girls|1boy|no humans|old|realistic|chibi|blonde hair|green eyes|firefly \(|winter coat)\b/)
  assert.ok(result.parts.find(p=>p.id==='outfit')?.prompt.match(/sundress|summer dress|sandals|straw hat|white dress/))
 }
 const night=await draw(settings,fire+', library, night, smile, white dress, standing, book')
 assert.equal(night.theme,'图书馆')
 for(const id of ['outfit','expression','pose','scene','time','object'])assert.ok(!keys(night).includes(id),id)
 assert.doesNotMatch(night.prompt,/sunlight|sunrise|daylight|sunset/)
 const noPeople=await draw(all,'no humans, beach')
 assert.ok(!keys(noPeople).some(id=>[...blocked.slice(0,6),'subject','outfit','expression','pose','hairStyle'].includes(id)))
 assert.doesNotMatch(noPeople.prompt,/face focus|eye focus|hand focus|portrait/)
 const card=await draw(all,fire,random,[{name:'角色 1',positive:'girl, '+fire},{name:'星',positive:'girl'}])
 assert.ok(card.guarded&&card.prompt.startsWith('2girls, '))
 assert.ok(!keys(card).some(id=>blocked.includes(id)))
 const artist=await draw({...all,rules:{...all.rules,character:{enabled:false,prob:0}}},'artist:example')
 assert.ok(!keys(artist).some(id=>id==='style'||id==='year'))
 const free=await draw({...settings,protect:false,linked:false},fire,()=>.2)
 assert.ok(!free.guarded&&!free.theme&&keys(free).includes('hairColor')&&keys(free).includes('style'))
 assert.equal((await inspect('-1::beach::',[],settings,model)).fixedPlace,'')
}
console.log('增强随机通过，两册各 22 类开关和概率边界、90 次流萤关联、角色卡、固定属性、无人及自由抽取。')
