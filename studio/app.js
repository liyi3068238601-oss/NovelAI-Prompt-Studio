import {icon,face} from './icons.js'
import {groups, defaults, roll, compose} from './random.js'

import {classic, launcher} from './classic.js'
import {enhancements} from './enhance.js'
import {sections,categories as categoriesList,configuration,themes,composeEnhanced,inspect} from './composer.js'

const profiles={web:'LFN 网页版',launcher:'LFN 启动器',plus:'三层词库增强',custom:'自定义'}
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(act,name,title,cls='plain',txt='')=>`<button class="${cls}" data-do="${act}" title="${esc(title)}" aria-label="${esc(title)}">${name?icon(name):''}${esc(txt)}</button>`
const option=(v,label,selected)=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(label)}</option>`
const join=(...pieces)=>pieces.filter(x=>x?.trim()).map(x=>x.trim()).reduce((acc,x)=>acc+(acc?(/[,，]$/.test(acc)?' ':', '):'')+x,'')
const clone=structuredClone
const normal=s=>s.replaceAll('_',' ').trim().toLowerCase()
const blank=(name='主提示词')=>({name,positive:'',negative:''})
const fresh=()=>({model:'N4.5',roles:[blank()],quality:'',uc:'',prefix:'',avoid:''})
const cache='nai.promptdesk.v1'
let data={engine:'web',enhanced:enhancements.map(g=>g.id),highlights:true,doc:fresh(),folders:[],stars:[],history:[],presets:[],config:defaults(),last:{},auto:true,comma:true,caption:true,choices:[],preset:'日常插画'}
let savedData=null,storageConflict=false
try{
 const stored=localStorage.getItem(cache)
 Object.assign(data,JSON.parse(stored||'{}'));savedData=stored
}catch{}
data.plus=configuration(data.plus,data.enhanced)
let doc=data.doc, role=0,field='positive', modes={positive:'文本',negative:'文本'}, tab='tags', focusTag=null
const multi=()=>doc.multi??(doc.roles.length>1)
const isLibrary=()=>location.pathname==='/library'
const engineName=()=>profiles[data.engine]||profiles.web
let comparing=false,pending=false,epoch=0,previewTimer,paintId=0
const versions=new Map()
function recordVersion(i,k,text,time=Date.now()){
 const id=i+'-'+k,rows=versions.get(id)||[]
 if(rows[0]?.text===text)return
 rows.unshift({text,time})
 while(rows.length>1&&rows.at(-1).time<time-60000)rows.pop()
 versions.set(id,rows)
}
function logVersions(){
 for(let i=0;i<doc.roles.length;i++)for(const f of ['positive','negative'])recordVersion(i,f,doc.roles[i][f])
}
function timeString(time){
 return new Date(time).toLocaleTimeString('zh-CN',{hour12:false})+'.'+String(time%1000).padStart(3,'0')
}
function showVersions(k){
 const id=role+'-'+k,now=Date.now()
 const rows=(versions.get(id)||[]).filter((x,i)=>i===0||now-x.time<=60000)
 openDialog(k==='positive'?'提示词版本':'排除内容版本',`<p class="hint">保留当前标签页最近 60 秒的修改，可选择最多 4 个版本并排查看。</p>
 <div class="vlist">${rows.map((v,i)=>`<label><input type="checkbox" data-vid="${i}" ${i?'':'checked'}><span>${timeString(v.time)} ${i?'':' · 最新'}</span><small>${v.text.length} 字符</small><span class="clip">${esc(v.text)||'空白'}</span></label>`).join('')}</div>
 <div class="vgrid"></div>`,btn('close','','关闭','quiet','关闭'),'versions')
 const refresh=()=>{
  const selected=$$('[data-vid]:checked')
  $$('[data-vid]').forEach(b=>b.disabled=!b.checked&&selected.length>=4)
  $('.vgrid').innerHTML=selected.map(b=>{
   const v=rows[+b.dataset.vid]
   return `<div><h3>${timeString(v.time)}<span class="push"></span><small>${v.text.length} 字符</small></h3><textarea aria-label="${timeString(v.time)} 的完整提示词" rows="7" readonly>${esc(v.text)}</textarea><button class="tinted" data-restore="${b.dataset.vid}">恢复此版本</button></div>`
  }).join('')
  $$('[data-restore]').forEach(b=>b.onclick=()=>{modal.close();write(k,rows[+b.dataset.restore].text);toast('已恢复此版本')})
 }
 $$('[data-vid]').forEach(b=>b.onchange=refresh);refresh()
}
let undo=[],redo=[],typing='',typedAt=0,timer,notice
const modal=$('#modal'),active=()=>doc.roles[role],area=(f=field)=>$('#'+f),other=f=>f==='positive'?'negative':'positive'
function toast(s){
 const container=modal.open?modal:document.body
 container.append($('#toast'))
 clearTimeout(notice);$('#toast').hidden=false;$('#toast').textContent=s;notice=setTimeout(()=>$('#toast').hidden=true,2400)
}
function persist(){
 data.doc=doc
 try{
  if(localStorage.getItem(cache)!==savedData)return conflict()
  const encoded=JSON.stringify(data)
  if(encoded!==savedData)localStorage.setItem(cache,encoded)
  savedData=encoded;$('#saved').textContent='已自动保存'
 }catch{$('#saved').textContent='保存失败，请检查浏览器空间'}
}
function conflict(){
 clearTimeout(timer)
 if(storageConflict)return
 storageConflict=true
 $('#saved').textContent='其他页面已更新 · 暂停保存'
 document.body.classList.add('outdated')
}
// A background instance follows the active tab. Never write a delayed history
// snapshot over another tab's newer draft, presets or bookmarks.
window.addEventListener('storage',event=>{
 if(event.key!==cache&&event.key!==null)return
 clearTimeout(timer)
 const stored=localStorage.getItem(cache)
 if(stored===savedData||storageConflict)return
 if(!stored||modal.open||pending||document.hasFocus()&&document.activeElement.matches('textarea,input'))return conflict()
 try{
  const next=JSON.parse(stored)
  if(!next.doc?.roles?.length)return conflict()
  savedData=stored;data=next;data.plus=configuration(data.plus,data.enhanced);doc=data.doc;epoch++
  role=multi()&&doc.roles[role]?role:0;typing='';undo=[];redo=[]
  logVersions();options();renderEditors();review()
  if(isLibrary()&&tab!=='tags')load()
 }catch{conflict()}
})
const historyKey=d=>JSON.stringify(d)
function snapshot(d=doc){
 if(!d.roles.some(r=>r.positive||r.negative))return
 if(historyKey(data.history[0]?.doc)!==historyKey(d)){
  data.history.unshift({name:new Date().toLocaleString('zh-CN',{hour12:false}),doc:clone(d)})
  data.history.length=Math.min(45,data.history.length)
 }
}
function point(source=''){
 if(!source||source!==typing||Date.now()-typedAt>850){
  undo.push({doc:clone(doc),role,field});if(undo.length>70)undo.shift()
 }
 redo=[];typing=source;typedAt=Date.now()
}
function changed(){
 epoch++
 logVersions()
 if(doc.rollInfo&&doc.roles[0].positive!==doc.rollInfo.result)delete doc.rollInfo
 if(doc.generated&&doc.roles[0].positive!==doc.generated.result){
  // Preserve new hand-written text either side of an untouched custom roll.
  const text=doc.roles[0].positive,part=doc.generated.suffix
  const at=part?text.indexOf(part):-1
  if(at>=0&&text.lastIndexOf(part)===at&&(!at||/[,，\s]$/.test(text.slice(0,at)))&&
    (!text.slice(at+part.length)||/^[,，\s]/.test(text.slice(at+part.length)))){
   doc.generated.base=text.slice(0,at).replace(/[,，\s]+$/,'')
   doc.generated.tail=text.slice(at+part.length).replace(/^[,，\s]+/,'')
   doc.generated.result=text
  }else{
   delete doc.generated
   data.last={}
   options()
  }
 }
 persist(); counts();paint();highlight()
 if(role)refreshStatus()
 clearTimeout(timer); timer=setTimeout(()=>{snapshot();persist()},3200)
}
function jump(from,to){
 if(!from.length)return
 to.push({doc:clone(doc),role,field});({doc,role,field}=from.pop())
 data.last=clone(doc.generated?.values||{})
 typing='';changed();renderEditors();options()
 if(tab==='combos'||tab==='codex')load()
}
async function api(endpoint,args={},signal){
 const res=await fetch('/api/'+endpoint+'?'+new URLSearchParams(args),{signal})
 if(!res.ok) throw new Error('本机词库未响应，请重新启动工作台')
 return res.json()
}
setInterval(()=>api('health').catch(()=>{}),60000)
function openDialog(title,body,foot='',cls=''){
 hideSuggest()
 document.body.append($('#toast'))
 $('#toast').hidden=true
 modal.className=cls
 modal.innerHTML=`<div class="dialog-title"><h2>${esc(title)}</h2>${btn('close','close','关闭')}</div><div class="dialog-body">${body}</div>${foot?`<div class="dialog-foot">${foot}</div>`:''}`
 if(!modal.open)modal.showModal()
}
function confirmAction(title,hint,action,label='确认'){
 openDialog(title,`<p>${esc(hint)}</p>`,`<button data-do="close">取消</button><button class="solid" id="ok">${esc(label)}</button>`,'compact')
 $('#ok').onclick=()=>{modal.close();action()}
}
function ask(title,def,action){
 openDialog(title,`<input type="text" class="wide" id="name" maxlength="64" placeholder="名称" value="${esc(def)}">`,'<button data-do="close">取消</button><button id="ok" class="solid">确定</button>','compact')
 const n=$('#name');n.focus();n.select()
 $('#ok').onclick=()=>{if(n.value.trim()){modal.close();action(n.value.trim())}}
 n.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#ok').click()}
}
function pickEngine(name){
 if(!Object.hasOwn(profiles,name))return
 data.engine=name;epoch++;persist();options()
 if(comparing)randomPage()
}
function enginePicker(){
 return `<select class="wide" aria-label="随机模式" id="engine">${Object.entries(profiles).map(([id,label])=>option(id,label,data.engine)).join('')}</select>`
}
function explain(name){
 return {
  web:'替换主正面词，保留负面词与角色卡。',
  launcher:'分开填写场景和每位角色，重建角色卡。可撤销。',
  plus:'按分类概率抽取，保留组合与权重。',
  custom:'追加到手写词后，连续抽取只替换随机段。'
 }[name]
}
function options(){
 $('#profile').innerHTML=`<b>${esc(engineName())}</b> ${doc.model} ${icon('down',12)}`
 $('footer .random').dataset.mode=engineName()
 const pref=`<section class="setting model-panel"><h3>${icon('tune',15)}模型与模式</h3>
 <div class="model-controls"><label>模型<select id="model" class="wide" aria-label="目标模型">${['N4.5','N5'].map(m=>option(m,m,doc.model)).join('')}</select></label>
 <label>随机模式${enginePicker()}</label></div>
 <div class="hint">${explain(data.engine)}</div>
 <div class="flow">${btn('config','tune','随机配置','quiet small','随机配置')}${btn('compare','shuffle','预览三套','quiet small','预览三套')}</div></section>`
 const choices=data.engine==='plus'?plusPanel(data.plus):''
 const roles=`<section class="setting"><div class="row multihead"><h3>多角色</h3><span class="push"></span><label><input type="checkbox" id="multi" ${multi()?'checked':''} aria-label="启用多角色"> 启用</label></div>
 ${multi()?`<p class="hint">主提示词描述整体场景，角色卡可单独编辑。</p>
 ${doc.roles.map((r,i)=>`<button data-role="${i}" class="who ${i===role?'on':''}">${i?icon('user',15):icon('layers',15)}<span class="clip">${esc(r.name)}</span>${i===role?icon('check',16):''}</button>`).join('')}`:''}
 <button data-do="add-role" class="dashed wide">${icon('plus',16)}添加角色</button></section>`
 const pins=`<section class="setting"><h3>固定提示词 ${btn('pins','home','编辑固定提示词')}</h3>
 ${[['prefix','正面'],['avoid','负面']].map(([k,l])=>`<div class="entry"><span>${l}</span><button data-do="pins" class="clip" title="${esc(doc[k])}">${esc(doc[k]||'未设置')}</button>${icon('right',13)}</div>`).join('')}</section>`
 const tools=`<section class="setting shortcuts"><h3>工作台工具</h3>
 ${btn('library','capsule','打开灵感胶囊','quiet','灵感胶囊')}${btn('plans','files','我的方案','quiet','我的方案')}
 ${btn('versions-positive','history','提示词版本','quiet','版本对比')}${btn('related','link','查看相关词','quiet','相关词')}</section>`
 $('#options').innerHTML=pref+choices+(data.engine==='custom'?customPanel():'')+roles+pins+tools
 if(data.engine==='plus')bindPlus($('.plus-side'),data.plus,true)
}
function roleCards(){return multi()?doc.roles.slice(1):[]}
function plusPanel(settings,full=false){
 const {protect,linked,theme,rules}=settings
 const toggles=`<div class="plus-toggles">
 <label><input type="checkbox" data-tuning="protect" ${protect?'checked':''}>角色保护</label>
 <label><input type="checkbox" data-tuning="linked" ${linked?'checked':''}>画面关联</label>
 <select aria-label="场景主题" data-tuning="theme" ${linked?'':'disabled'}>${Object.entries(themes).map(([id,label])=>option(id,label,theme)).join('')}</select>
 </div><div class="plus-status hint" aria-live="polite"></div>`
 if(!full)return `<section class="setting plus-side"><h3>三层词库增强<span class="push"></span><small>${Object.values(rules).filter(v=>v.enabled&&v.prob).length} / ${categoriesList.length} 类开启</small></h3>${toggles}
 <button class="quiet wide" data-do="config">${icon('tune',15)}设置分类与概率</button></section>`
 return `<div class="plus-form">${toggles}
 <div class="rule-bar"><h3>分类与概率</h3><span class="push"></span><button type="button" data-bulk="all">全选</button><button type="button" data-bulk="none">全不选</button><button type="button" data-bulk="defaults">恢复默认</button></div>
 <p class="hint">每类独立抽取。0% 跳过，100% 在有合适候选时必抽。锁定项保留设置，本次跳过。固定词优先。</p>
 <div class="rule-sections">${sections.map(({name,items})=>`<section><h3>${name}</h3>${items.map(({id,label})=>{
   const rule=rules[id]
   return `<div class="rule" data-rule="${id}">
   <label><input type="checkbox" aria-label="${label}参与随机" ${rule.enabled?'checked':''}>${label}<span class="rule-lock" hidden>${icon('lock',12)}</span></label>
   <input type="range" min="0" max="100" value="${rule.prob}" aria-label="${label}概率滑块">
   <input type="number" min="0" max="100" value="${rule.prob}" aria-label="${label}抽取概率"><span>%</span></div>`
  }).join('')}</section>`).join('')}</div>
 <p class="hint">角色保护根据固定词和启用的角色卡判断人数、性别，跳过随机换人、发色、瞳色、发长、身体特征、年龄、艺术风格和年代。发型可单独开启。画面关联会优先选取符合场景、时段和景别的组合。</p></div>`
}
let statusTimer
function refreshStatus(){
 clearTimeout(statusTimer)
 const side=$('.plus-side')
 if(side)statusTimer=setTimeout(()=>describeRules(side,data.plus),180)
}
async function describeRules(root,settings){
 const status=root.querySelector('.plus-status')
 const ticket=Symbol()
 status.ticket=ticket
 try{
  const info=await inspect(doc.prefix,roleCards(),settings,doc.model)
  if(!root.isConnected||status.ticket!==ticket)return
  const {identity,skip,guarded,fixedPlace}=info
  const parts=[]
  if(identity.noHumans)parts.push('已固定无人场景')
  else if(guarded)parts.push('已保护 '+(identity.names.join('、')||identity.count+' 位角色'))
  else parts.push(settings.protect?'固定角色或填写角色卡后自动保护':'角色保护已关闭')
  if(settings.linked){
   if(fixedPlace)parts.push('跟随固定场景「'+fixedPlace+'」')
   else if(!settings.rules.scene.enabled||!settings.rules.scene.prob)parts.push('场景抽取已关闭')
   else if(settings.theme)parts.push('场景命中时使用「'+themes[settings.theme]+'」')
  }
  status.innerHTML=(guarded?icon('lock',13)+' ':'')+esc(parts.join(' · '))
  status.classList.toggle('guarded',guarded)
  for(const el of root.querySelectorAll('[data-rule]')){
   const locked=skip.has(el.dataset.rule)
   el.querySelector('.rule-lock').hidden=!locked
   el.classList.toggle('skipped',locked)
   el.title=locked?'本次受固定词或保护规则限制，修改的设置将在解除限制后生效':''
  }
 }catch(e){if(status.ticket===ticket)status.textContent=e.message||'无法识别固定角色，请检查离线词库'}
}
function bindPlus(root,settings,save){
 describeRules(root,settings)
 for(const input of root.querySelectorAll('[data-tuning]'))input.onchange=()=>{
  settings[input.dataset.tuning]=input.type==='checkbox'?input.checked:input.value
  root.querySelector('[data-tuning="theme"]').disabled=!settings.linked
  describeRules(root,settings)
  if(save){epoch++;persist();if(comparing)randomPage()}
 }
 for(const el of root.querySelectorAll('[data-rule]')){
  const rule=settings.rules[el.dataset.rule]
  const [check,range,number]=el.querySelectorAll('input')
  const sync=()=>{
   el.classList.toggle('off',!rule.enabled||!rule.prob)
   if(el.dataset.rule==='scene')describeRules(root,settings)
  }
  check.onchange=()=>{rule.enabled=check.checked;sync()}
  range.oninput=()=>{rule.prob=+range.value;number.value=range.value;sync()}
  number.oninput=()=>{
   if(number.value==='')return
   rule.prob=Math.round(Math.min(100,Math.max(0,Number(number.value))))
   range.value=rule.prob;sync()
  }
  number.onchange=()=>number.value=rule.prob
  el.classList.toggle('off',!rule.enabled||!rule.prob)
 }
}
function customPanel(){
 return `<section class="setting"><h3>自定义分组 ${btn('config','tune','编辑随机配置','textlink','配置')}</h3>
 <select class="wide" id="preset" aria-label="随机预设">${['日常插画','风景速写','角色穿搭',...Object.keys(data.presetsByName||{}),...(data.preset==='自定义'?['自定义']:[])].map(v=>option(v,v,data.preset)).join('')}</select>
 <div class="mini">${groups.map(g=>{
  const c=data.config.groups[g.id],v=(c.locked?c.value:null)||data.last[g.id]
  return `<div class="entry"><input type="checkbox" data-enable="${g.id}" title="启用${g.label}" ${c.enabled?'checked':''}><span>${g.label}</span><button class="clip ${c.locked?'on':''}" data-group="${g.id}" title="设置${g.label}">${esc(c.enabled?(v?.zh|| (c.custom?'自选':'随机')):'跳过')}</button>
  ${btn('lock-'+g.id,c.locked?'lock':'unlock',(c.locked?'解锁':'锁定')+g.label,'plain '+(c.locked?'on':''))}${btn('roll-'+g.id,'dice','重抽'+g.label)}</div>`
 }).join('')}</div></section>`
}
const quality=[['','不追加质量词'],['best quality, amazing quality, very aesthetic','高质量 · 插画'],['masterpiece, best quality','经典 · 精简'],['best quality, very aesthetic, absurdres','高质量 · 细节']]
const negatives=[['','不追加负面词'],['lowres, bad anatomy, blurry, text, watermark','基础 · 通用'],['worst quality, low quality, bad anatomy, bad hands, extra digits, missing fingers, blurry, watermark','加强 · 人物'],['text, watermark, logo, signature','去文字与水印']]
function pinned(f,r=role){return r?'':(f==='positive'?doc.prefix:doc.avoid)||''}
function pinStrip(f){
 const values=chunks(pinned(f))
 if(!values.length)return ''
 const label=f==='positive'?'正面':'负面'
 return `<div class="pin-strip ${f}" aria-label="固定${label}提示词">${values.map(s=>`<button type="button" data-do="pins" title="已固定 · 点击编辑" aria-label="编辑固定${label}词 ${esc(s)}">${icon('lock',14)}<span>${esc(s)}</span></button>`).join('')}</div>`
}
function withPins(f,...parts){
 const pins=pinned(f,0)
 if(!pins?.trim())return join(...parts)
 const fixed=new Set(chunks(pins).map(normal))
 return join(pins,...parts.map(s=>{
  if(!s)return ''
  const all=chunks(s),rest=all.filter(t=>!fixed.has(normal(t)))
  return all.length===rest.length?s:rest.join(', ')
 }))
}
function final(f,r=role){
 const t=doc.roles[r][f]
 return r?t:f==='positive'?withPins(f,t,doc.quality):withPins(f,doc.uc,t)
}
function bundle(){
 return (multi()?doc.roles:doc.roles.slice(0,1)).map((r,i)=>`${r.name}\n${final('positive',i)}\n排除内容\n${final('negative',i)}`).join('\n\n')
}
function counts(){
 for(const f of ['positive','negative']){
  const counter=$('#count-'+f); if(counter)counter.textContent=`${final(f).length} 字符`
 }
 for(const [name,arr] of [['undo',undo],['redo',redo]])$('button[data-do="'+name+'"]').disabled=!arr.length
}
function target(f){
 field=f;$$('.editor').forEach(e=>e.classList.toggle('active',e.dataset.f===field))
 $('#mainCopy').innerHTML=icon('copy',15)+'复制'+(field==='negative'?'负面':'正面')+'提示词'
 $('#mainCopy').title='复制'+active().name+(field==='negative'?' · 负面':' · 正面')
 markCards();paint()
}
function renderEditors(){
 hideSuggest()
 $('#rolebar').innerHTML=!multi()||doc.roles.length===1?'':doc.roles.map((r,i)=>`<button data-role="${i}" class="${role===i?'on':''}">${esc(r.name)}</button>`).join('')+(role?btn('rename','home','重命名角色')+btn('remove-role','trash','移除角色'):'')
 $('#editors').innerHTML=['positive','negative'].map(f=>{
  const pos=f==='positive',text=modes[f]==='文本',label=pos?'描述画面':'排除内容'
  return `<div class="editor" data-f="${f}"><div class="row"><h3>${pos?icon('spark',15):''}${label}</h3><span class="push"></span>${pos?btn('roll','dice','随机提示词'):''}${btn('clear-'+f,'eraser',pos?'清空提示词':'清空排除内容')}${btn('settings','tune','提示词设置')}${btn('versions-'+f,'history',pos?'提示词版本':'排除内容版本')}${btn('bookmark-'+f,'bookmark',pos?'打开提示词收藏':'打开排除内容收藏','bookmark','收藏')}<div class="seg">${['文本','Tag'].map(m=>`<button data-mode="${m}" class="${m===modes[f]?'on':''}">${m}</button>`).join('')}</div></div>
  ${pinStrip(f)}<div class="edit-stack" ${text?'':'hidden'}><div class="syntax" aria-hidden="true"></div><textarea id="${f}" aria-label="${label}" placeholder="${pos?'输入中文或英文，自动补全标签…':'输入想要排除的内容…'}" spellcheck="false" ${text?'':'hidden'}></textarea></div>
  <div class="tagview" ${text?'hidden':''}></div>
  <div class="foot"><button data-do="preview-${f}">${icon('eye')}预览${pos?'正面':'负面'}</button><span id="count-${f}"></span></div></div>`
 }).join('')
 $('#presetbar').hidden=!!role
 $('#presetbar').innerHTML=[['quality','质量词',quality],['uc','负面预设 (UC)',negatives]].map(([k,name,opts])=>`<label><span>${name} <small>${k==='quality'?'追加到提示词末尾':'添加到排除内容前缀'}</small></span><select data-quality="${k}" title="${esc(doc[k]||name)}">${opts.map(([v,l])=>option(v,l,doc[k])).join('')}</select></label>`).join('')
 for(const f of ['positive','negative']){
  const t=area(f);t.value=active()[f];listen(t,f,false)
  if(modes[f]==='Tag')chips(f)
 }
 target(field);counts();highlight()
}
function highlight(){
 for(const f of ['positive','negative']){
  const t=area(f);if(!t||t.hidden)continue
  const layer=t.previousElementSibling
  const enabled=data.highlights&&/[{}[\]]|::/.test(t.value)&&!t.composing
  t.classList.toggle('colored',enabled)
  layer.innerHTML=enabled?esc(t.value).replace(/([{}[\]]|[-+]?(?:\d*\.?\d+)?::)/g,'<em>$1</em>')+'\n':''
  layer.scrollTop=t.scrollTop
 }
}
function listen(t,f,isTag){
 if(!isTag)t.onscroll=()=>{t.previousElementSibling.scrollTop=t.scrollTop}
 t.onfocus=()=>{if(field!==f)target(f)}
 t.oncompositionstart=()=>{t.composing=true;hideSuggest()}
 t.oncompositionend=()=>{t.composing=false;highlight();schedule(t,f,isTag)}
 t.oninput=()=>{
  if(!isTag){point(f+role);active()[f]=t.value;changed();markCards()}
  if(!t.composing)schedule(t,f,isTag)
 }
 t.onkeydown=e=>{
  if(e.isComposing||t.composing||e.keyCode===229)return
  if(!$('#suggest').hidden&&suggestion?.t===t){
   if(['ArrowUp','ArrowDown','Tab','Enter','Escape'].includes(e.key)){
    e.preventDefault();e.stopPropagation()
    if(e.key==='Escape')return hideSuggest()
    if(e.key==='Tab'||e.key==='Enter')return accept(suggestion.pick)
    const s=suggestion;s.pick=(s.pick+(e.key==='ArrowDown'?1:-1)+s.items.length)%s.items.length
    $$('#suggest button').forEach((b,i)=>{b.classList.toggle('chosen',i===s.pick);if(i===s.pick)b.scrollIntoView({block:'nearest'})})
    return
   }
  }
  if(e.key===' '&&e.ctrlKey){e.preventDefault();schedule(t,f,isTag,true)}
  if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))hideSuggest()
  if(isTag&&['Enter',',','，'].includes(e.key)&&t.value.trim()){
   e.preventDefault();insert(t.value.trim(),f);hideSuggest()
  }
 }
 t.onclick=()=>hideSuggest()
 t.onblur=()=>{if(suggestion?.t===t)hideSuggest()}
}

// A multi-tag weight or a quoted sentence must survive a trip through Tag mode intact.
function chunks(text){
 let start=0,brackets=0,weighted=false,quote=false,parts=[]
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==='\\'){i++;continue}
  if(c==='"')quote=!quote
  if(quote)continue
  if('([{'.includes(c))brackets++
  if(')]}'.includes(c))brackets=Math.max(0,brackets-1)
  if(text.slice(i,i+2)==='::'){weighted=!weighted;i++;continue}
  if(!brackets&&!weighted&&/[,，\n]/.test(c)){
   if(text.slice(start,i).trim())parts.push(text.slice(start,i).trim())
   start=i+1
  }
 }
 if(text.slice(start).trim())parts.push(text.slice(start).trim())
 return parts
}
function markCards(){
 const used=new Set(chunks(join(pinned(field),active()[field])).map(normal))
 $$('.tagcard').forEach(b=>{
  const selected=used.has(normal(b.dataset.prompt||''))
  if(b.classList.contains('selected')!==selected){
   b.classList.toggle('selected',selected)
   b.querySelector('.addsign').innerHTML=icon(selected?'check':'plus',16)
  }
 })
}
const dictionary=new Map()
function remember(items){
 for(const r of items)if(r.prompt&&r.zh)dictionary.set(normal(r.prompt),r.zh)
}
function chips(f){
 const view=area(f).closest('.editor').querySelector('.tagview'),parts=chunks(active()[f])
 const update=()=>{write(f,parts.join(', '));view.scrollTop=view.scrollHeight}
 view.innerHTML=parts.map((s,i)=>`<span class="chip" data-n="${i}" draggable="true" title="${esc(s)} · 点击编辑，滚轮调节权重"><button class="label">${esc(data.caption&&dictionary.get(normal(s))||s)}</button><button title="移除">${icon('close',13)}</button></span>`).join('')+'<input placeholder="输入标签…" aria-label="添加标签">'
 let dragging=-1
 for(const el of view.querySelectorAll('.chip')){
  const i=Number(el.dataset.n)
  el.lastElementChild.onclick=()=>{parts.splice(i,1);update()}
  el.firstElementChild.onclick=()=>ask('编辑标签或权重',parts[i],s=>{parts[i]=s;update()})
  el.ondragstart=e=>{dragging=i;e.dataTransfer.setData('text/plain',parts[i])}
  el.ondragover=e=>e.preventDefault()
  el.ondrop=e=>{if(dragging<0)return;e.preventDefault();parts.splice(i,0,parts.splice(dragging,1)[0]);update()}
  el.title=el.title.replace('滚轮','Alt + 滚轮')
  el.onwheel=e=>{
   if(!e.altKey)return
   e.preventDefault()
   const m=parts[i].match(/^(-?\d+(?:\.\d+)?)::([\s\S]+)::$/)
   const w=Math.round(((m?Number(m[1]):1)-Math.sign(e.deltaY)*.1)*10)/10
   const body=m?m[2]:parts[i]
   parts[i]=w===1?body:`${w}::${body}::`;update()
  }
 }
 listen(view.querySelector('input'),f,true)
}
function write(f,value,at,focus=true){
 point();active()[f]=value;target(f);if(isLibrary())focus=false
 const t=area(f);t.value=value
 if(modes[f]==='Tag'){chips(f);if(focus)t.closest('.editor').querySelector('.tagview').querySelector('input').focus()}
 else if(focus){t.focus();t.setSelectionRange(at??value.length,at??value.length);if(at==null||at===value.length)t.scrollTop=t.scrollHeight}
 changed();markCards()
}
function insert(value,f=field,range=null){
 if(!value)return
 hideSuggest()
 if(chunks(pinned(f)).some(s=>normal(s)===normal(value)))return toast('该标签已固定，可点击锁标识编辑')
 const t=area(f),s=t.value
 let a=range?.a??(isLibrary()||modes[f]==='Tag'?s.length:t.selectionStart), b=range?.b??(isLibrary()||modes[f]==='Tag'?s.length:t.selectionEnd)
 if(!range&&a===b&&a<s.length&&s.slice(0,a).trim()&&!/[,，\n]\s*$/.test(s.slice(0,a))&&!/^\s*[,，\n]/.test(s.slice(a)))a=b=s.length
 const left=s.slice(0,a),right=s.slice(b)
 let before=!range&&left.trim()&&!/[,，\n]\s*$/.test(left)?', ':''
 let after=/^\s*(::|[)\]}，,\n])/.test(right)?'':right.trim()?', ':data.comma?', ':''
 if(/[,，]\s*$/.test(value)){
  if(/^\s*[,，]/.test(right))value=value.replace(/[,，]\s*$/,'')
  else after=/\s$/.test(value)||/^\s/.test(right)?'':' '
 }else if(range&&/(?:^|[,，\s])[-+]?(?:\d+(?:\.\d*)?|\.\d+)::$/.test(left)&&!right.includes('::')){
  after='::'+after
 }
 const mid=before+value+after
 write(f,left+mid+right,left.length+mid.length)
}
let suggestion=null,suggestTimer,seq=0,req
function hideSuggest(){clearTimeout(suggestTimer);seq++;req?.abort();suggestion=null;$('#suggest').hidden=true}
function schedule(t,f,isTag,manual=false){
 hideSuggest()
 if(!manual&&!data.auto)return
 const s=t.value,b=t.selectionStart
 const frag=s.slice(0,b).split(/[,，、\n|{}[\]]|::/).at(-1).trimStart()
 if(!manual&&(!frag.trim()||frag.length>65||(frag.trim().length<2&&!/[\u3400-\u9fff]/.test(frag))))return
 const right=s.slice(t.selectionEnd).split(/[,，、\n|{}[\]]|::/)[0].trimEnd()
 const range={a:b-frag.length,b:t.selectionEnd+right.length}
 const current=seq
 suggestTimer=setTimeout(async()=>{
  req=new AbortController()
  try{
   let {items}=await api('suggest',{q:frag.trim(),field:role&&f==='positive'?'character':f,model:doc.model,limit:10},req.signal)
   if(current!==seq||document.activeElement!==t||s!==t.value||!items.length)return
   const used=chunks(join(pinned(f),active()[f])).map(normal)
   const score=r=>r.kind==='combo'?0:used.includes(normal(r.prompt))?2:data.stars.some(x=>x.prompt===r.prompt)?-.2:0
   items=items.filter(x=>x.kind==='combo'||x.prompt).sort((x,y)=>score(x)-score(y))
   if(!items.length)return
   remember(items);suggestion={items,pick:0,t,f,isTag,range}
   const box=$('#suggest')
   box.innerHTML=`<div class="shelp">标签补全 <span class="push"></span>↑ ↓ 选择　Tab / Enter 插入　Esc 关闭</div>`+items.map((r,i)=>{
    const combo=r.kind==='combo'
    return `<button class="${i?'':'chosen'}" data-pick="${i}">${icon(combo?'layers':r.topic==='角色'?'user':'tag',15)}<b class="clip">${esc(combo?r.title:r.prompt)}</b><span class="clip">${esc(combo?'预览组合 · '+r.model:r.zh)}</span><small>${esc(combo?'组合':used.includes(normal(r.prompt))?'已用':r.topic)}</small></button>`
   }).join('')
   box.hidden=false;box.scrollTop=0
   const rect=t.getBoundingClientRect()
   let x=rect.left,y=rect.bottom
   if(!isTag){
    const mirror=document.createElement('div'),st=getComputedStyle(t)
    Object.assign(mirror.style,{position:'fixed',visibility:'hidden',font:st.font,lineHeight:st.lineHeight,padding:st.padding,width:t.clientWidth+'px',whiteSpace:'pre-wrap',overflowWrap:'break-word'})
    mirror.textContent=s.slice(0,range.a);const mark=document.createElement('span');mark.textContent='|';mirror.append(mark)
    document.body.append(mirror);x+=mark.offsetLeft;y=rect.top+mark.offsetTop+parseFloat(st.lineHeight)-t.scrollTop+3;mirror.remove()
   }
   box.style.left=Math.max(6,Math.min(x,innerWidth-box.offsetWidth-8))+'px'
   box.style.top=Math.max(6,Math.min(y,innerHeight-box.offsetHeight-8))+'px'
  }catch(err){if(err.name!=='AbortError')toast(err.message)}
 },manual?0:75)
}
function accept(i){
 const s=suggestion;if(!s)return
 const row=s.items[i];hideSuggest()
 if(row.kind==='combo')return detail(row.id,s.isTag?null:s.range)
 focusTag=row;insert(row.prompt,s.f,s.isTag?null:s.range)
}
$('#suggest').onmousedown=e=>e.preventDefault()
$('#suggest').onclick=e=>{const b=e.target.closest('[data-pick]');if(b)accept(+b.dataset.pick)}
window.addEventListener('resize',hideSuggest)
function recordStar(r){
 const i=data.stars.findIndex(x=>x.prompt===r.prompt)
 if(i>=0)data.stars.splice(i,1);else data.stars.unshift(r)
 persist();toast(i>=0?'已取消收藏':'已收藏')
}
function copy(value){
 if(!value.trim())return toast('还没有可复制的内容')
 navigator.clipboard.writeText(value).then(()=>{toast('已复制到剪贴板');snapshot();persist()}).catch(()=>{
  openDialog('请按 Ctrl+C 复制',`<textarea id="manual" rows="8" readonly>${esc(value)}</textarea>`)
  $('#manual').select()
 })
}

const primaryTopics=['人物','角色','表情','动作姿势','服饰','场景','环境天气','画面构图','光影画质','风格画风','画师']
const compact={'动作姿势':'动作','光影画质':'光影','环境天气':'天气','画面构图':'构图','风格画风':'画风'}
const emotionSubs=['情绪','笑容','视线','眼神','脸红','眼泪','嘴型','害羞','生气']
const colors=[['#e7f3ff','#3d84bb'],['#fff2d8','#c78316'],['#ffebef','#c7617c'],['#edeaff','#7969b5'],['#dff5f1','#388f86'],['#ffeedf','#c67c45']]
let topics=[],topic='表情',sub='',category='服装',scope='regular',edition='current',capsule=false,taglist=[],page=1,tick=0,searchTimer,allSearch=true
const results=$('#results'), filters=$('#filters'),search=$('#search')
async function categories(){
 try{
  const r=await api('topics',{capsule:capsule?1:0});topics=r.items
  if(!topics.some(t=>t.topic===topic)){topic='表情';sub=''}
  drawFilters()
 }catch(e){toast(e.message)}
}
function drawFilters(){
 search.placeholder=tab==='tags'?'搜索中英文标签':'搜索组合、分类或提示词'
 const q=search.value.trim()
 if(tab!=='tags'){
  filters.innerHTML=`<div class="cats">${['','服装','场景','动作','角色','画师'].map(c=>`<button data-cat="${c}" class="${c===category&&scope!=='outfit'?'on':''}">${c||'全部'}</button>`).join('')}<button data-cat="套装" class="${scope==='outfit'?'on':''}">服装套装</button><span class="push"></span>
  <select id="edition" aria-label="分册版本">${option('current',doc.model,edition)}${option('','所有版本',edition)}</select><label class="check" style="margin:0"><input type="checkbox" id="full" ${scope==='all'?'checked':''}>含成人卷</label></div>`;return
 }
 const visible=primaryTopics.filter(t=>topics.some(a=>a.topic===t))
 const extra=topics.filter(x=>!visible.includes(x.topic))
 const current=topics.find(t=>t.topic===topic)
 let ss=current?.subs?.map(s=>s.name)||[]
 if(topic==='表情')ss=[...emotionSubs.filter(s=>ss.includes(s)),...ss.filter(s=>!emotionSubs.includes(s))]
 const best=ss.slice(0,8),rest=ss.slice(8)
 const tabBtn=(tag,name,pick,show=name)=>`<button data-${tag}="${esc(name)}" class="${pick===name?'on':''}">${esc(show)}</button>`
 const more=(name,items,sel)=>items.length?`<select class="compactselect ${items.includes(sel)?'on':''}" aria-label="更多分类" id="${name}"><option value="">更多</option>${items.map(x=>option(x,x,sel)).join('')}</select>`:''
 const cross=q&&allSearch
 filters.innerHTML=`<div class="cats">${visible.map(t=>tabBtn('topic',t,cross?'':topic,compact[t]||t)).join('')}${more('moretopics',extra.map(x=>x.topic),topic)}
 <label class="check"><input type="checkbox" id="caps" ${capsule?'checked':''}>仅胶囊</label></div>
 <div class="subs">${q?tabBtn('global','all',cross?'all':'','全库搜索'):''}${tabBtn('sub','',cross?'none':sub,'全部')+best.map(s=>tabBtn('sub',s,cross?'none':sub)).join('')+more('moresubs',rest,sub)}<span class="resultcount">${q?'':(sub?current?.subs.find(x=>x.name===sub)?.count:current?.count)?.toLocaleString()||''}${q?'':' 个标签'}</span></div>`
}
function tagHTML(r,i){
 const isFace=r.topic==='表情'
 const [bg,fg]=colors[i%colors.length],pic=({'角色':'user','人物':'user','服饰':'shirt','场景':'image','光影画质':'sun','动作姿势':'spark','画面构图':'layout'})[r.topic]||'tag'
 const star=data.stars.some(s=>s.prompt===r.prompt)
 return `<div role="button" tabindex="0" class="tagcard" data-index="${i}" data-prompt="${esc(r.prompt)}" title="${esc([r.zh,r.prompt,r.topic,r.subgroup,r.note].filter(Boolean).join(' · '))}">
 <span class="badge" style="--bg:${bg};--fg:${fg}">${isFace?face(r.prompt):icon(pic,20)}</span><span class="txt"><strong class="clip">${esc(r.zh||r.tag)}</strong><small class="clip">${esc(r.prompt||r.tag)}</small></span>
 <button class="star plain ${star?'marked':''}" data-fav="${i}" title="收藏标签">${icon('star',15)}</button><span class="addsign">${icon('plus',16)}</span></div>`
}
function itemHTML(r){
 return `<article class="combo" data-detail="${r.id}" tabindex="0"><div class="row"><span class="pill">${esc(r.model)}</span><small class="clip">${esc(tab==='codex'?r.doc+' / '+r.topic:r.topic)}</small><span class="push"></span>${icon('right',15)}</div><h3>${esc(r.title)}</h3><p>${esc(r.description||r.prompt)}</p></article>`
}
function empty(title,hint=''){
 return `<div class="empty">${icon('book',28)}<b>${esc(title)}</b><span>${esc(hint)}</span></div>`
}
async function load(reset=true){
 const id=++tick,word=search.value.trim()
 if(reset){page=1;results.scrollTop=0;drawFilters()}
 const tags=tab==='tags',full=word&&allSearch
 const params=tags?{topic:full?'':topic,sub:full?'':sub,q:word,capsule:+capsule,limit:48,page}:
 {q:word,model:edition?doc.model:'',scope,category,page,limit:24,view:tab}
 const more=$('#more')
 if(more)more.disabled=true
 try{
  const batch=await api(tags?'tags':'combos',params)
  if(id!==tick)return
  if(reset){taglist=[];results.innerHTML=`<div class="${tags?'grid':'combos'}"></div>`}
  more?.remove()
  remember(batch.items)
  const n=taglist.length;taglist.push(...batch.items)
  if(!taglist.length){results.innerHTML=empty('没有找到匹配内容','试试更短的关键词，或切换分类与版本');return}
  results.firstElementChild.insertAdjacentHTML('beforeend',batch.items.map((r,i)=>tags?tagHTML(r,n+i):itemHTML(r)).join(''))
  markCards()
  if(batch.more)results.insertAdjacentHTML('beforeend','<button class="quiet wide" id="more">加载更多</button>')
 }catch(e){if(id===tick)results.innerHTML=empty('词库读取失败',e.message)}
}
function route(open,change=true){
 hideSuggest()
 if(innerWidth<=980)document.body.classList.add('collapsed')
 if(change&&open!==isLibrary())history.pushState(null,'',open?'/library':'/')
 document.body.classList.toggle('library',open)
 if(open){comparing=false;switchView(false)}
 $('#explore').hidden=!open;$('#tray').hidden=!open
 for(const key of ['work','library'])$('#rail [data-do="'+key+'"]').classList.toggle('on',open===(key==='library'))
 document.title=(open?'灵感胶囊':'提示词工作台')+' · NovelAI'
 if(open){
  paintTray()
  if(!topics.length)categories()
  if(!results.children.length||tab!=='tags')load()
 }else{renderEditors();options()}
}
window.addEventListener('popstate',()=>{modal.close();route(isLibrary(),false)})
function paintTray(){
 if(!isLibrary())return
 const text=active()[field], list=multi()?doc.roles:doc.roles.slice(0,1)
 $('#tray').innerHTML=`<div class="row"><h2>${icon('home',16)}插入到</h2><span class="push"></span>
 <select aria-label="词库模型" id="model-choose">${['N4.5','N5'].map(m=>option(m,m,doc.model)).join('')}</select></div>
 <select id="dest" aria-label="目标角色">${list.map((v,i)=>option(i,v.name,role)).join('')}</select>
 <div class="seg"><button data-field="positive" class="${field==='positive'?'on':''}">正面</button><button data-field="negative" class="${field==='negative'?'on':''}">排除内容</button></div>
 ${pinStrip(field)}<div class="row"><small>${chunks(join(pinned(field),text)).length} 个标签</small><span class="push"></span>${btn('undo','undo','撤销插入')}${btn('copy','copy','复制当前提示词')}</div>
 <div class="selected-text">${esc(text)||'<span class="muted">点击标签添加到当前提示词</span>'}</div>
 <button class="solid wide" data-do="work">${icon('left',15)}返回创作</button>`
 $('#tray [data-do=undo]').disabled=!undo.length
 const preview=$('#tray .selected-text');preview.scrollTop=preview.scrollHeight
}
function setTab(name){
 clearTimeout(searchTimer)
 if(tab!==name)search.value=''
 tab=name;category=tab==='combos'?'服装':'';scope='regular';edition=tab==='codex'?'':'current'
 $$('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab))
 load()
}
function setTopic(s){topic=s;sub='';allSearch=false;load()}
filters.onchange=e=>{
 const v=e.target.value,id=e.target.id
 if(id==='caps'){capsule=e.target.checked;sub='';categories().then(()=>load());return}
 if(id==='moretopics'&&v)return setTopic(v)
 if(id==='moresubs'){sub=v;allSearch=false}
 if(id==='edition')edition=v
 if(id==='full'){scope=e.target.checked?'all':'regular';if(scope==='all')edition=''}
 load()
}
filters.onclick=e=>{
 const d=e.target.closest('button')?.dataset;if(!d)return
 if(d.topic)return setTopic(d.topic)
 if('sub'in d){sub=d.sub;allSearch=false;load()}
 if(d.global){allSearch=true;load()}
 if('cat'in d){scope=d.cat==='套装'?'outfit':scope==='outfit'?'regular':scope;category=scope==='outfit'?'':d.cat;load()}
}
search.oninput=e=>{if(!e.isComposing){clearTimeout(searchTimer);allSearch=true;searchTimer=setTimeout(()=>load(),150)}}
results.onkeydown=e=>{if(e.key==='Enter'&&e.target.matches('.tagcard,article'))e.target.click()}
results.onclick=e=>{
 const t=e.target.closest('[data-index],[data-detail],#more');if(!t)return
 if(t.id==='more'){page++;load(false);return}
 if(t.dataset.detail)return detail(t.dataset.detail)
 const item=taglist[+t.dataset.index]
 const star=e.target.closest('[data-fav]')
 if(star){recordStar(item);star.classList.toggle('marked');return}
 if(!item.prompt)return toast('该词写法待核实，请查看原键')
 focusTag=item
 if(e.shiftKey)return related()
 if(t.classList.contains('selected'))return toast('当前提示词中已有该标签')
 insert(item.prompt)
}
async function detail(id,range=null){
 const targetField=field
 try{
  const r=await api('detail',{id})
  const parts=r.parts.filter(p=>['character','character_uc','negative','settings','role_label'].includes(p.kind))
  const control=parts.length?'<button id="split" class="tinted">按角色分配</button>':''
  openDialog(r.title,`<div class="row"><span class="pill">${esc(r.model)}</span>${esc(r.doc+' / '+r.topic)}<span class="push"></span>${r.urls.slice(0,1).map(url=>url.startsWith('https://novelai.quicktagcloud.com/')?`<a class="btn tinted small" href="${esc(url)}" target="_blank" rel="noopener noreferrer">在线图鉴 ↗</a>`:'').join('')}</div>
  ${r.description?`<p class="note">${esc(r.description)}</p>`:''}
  <pre>${esc(r.prompt)}</pre>
  ${r.items.length?`<h3>单品 · 可单独插入</h3><div class="flow">${r.items.map((x,i)=>`<button class="quiet" data-item="${i}" title="${esc(x.prompt)}">＋ ${esc(x.title)}</button>`).join('')}</div>`:''}
  ${r.processed?'<small>整理版词库 · 保留分类与组合，未收录文档原文</small>':`<details ${tab==='codex'?'open':''}><summary>法典原文</summary><pre>${esc(r.raw)}</pre></details>`}`,
  r.prompt?`<button id="starDetail">${icon('star')}收藏</button><button id="copyDetail">复制原组合</button>${control||'<button id="toPool" class="tinted">加入随机库</button>'}<button id="use" class="solid">插入${field==='negative'?'负面':'正面'}</button>`:`<button id="copyRaw" class="solid">${r.processed?'复制说明':'复制原文'}</button>`)
  if(!r.prompt){$('#copyRaw').onclick=()=>copy(r.raw||r.description||r.title);return}
  if($('#toPool'))$('#toPool').onclick=()=>{
    const pre=/服|衣|装/.test(r.topic)?'outfit':/动作|互动|姿势/.test(r.topic)?'action':'scene'
    openDialog('将组合加入自定义候选',`<h3>${esc(r.title)}</h3><select id="poolFor">${groups.map(g=>option(g.id,g.label,pre)).join('')}</select><p class="hint">该类别优先从自定义候选抽取。已有候选会保留，可在随机配置里修改或清空。多行组合需手动整理，以免破坏角色或分镜结构。</p>`,
      '<button data-do="close">取消</button><button id="addToPool" class="solid">加入并配置</button>')
    $('#addToPool').onclick=()=>{
     if(/[\r\n]/.test(r.prompt.trim())){toast('该组合含多行，请复制完整组合或按角色分配');return}
     const id=$('#poolFor').value,line=r.title.replace(/[=\n\r]/g,' ')+'='+r.prompt.trim()
     showConfig(id,line)
    }
  }
  $('#copyDetail').onclick=()=>copy(r.prompt)
  $('#starDetail').onclick=()=>recordStar({zh:r.title,prompt:r.prompt,id:r.id})
  $('#use').onclick=()=>{modal.close();insert(r.prompt,targetField,range)}
  $$('[data-item]').forEach(b=>b.onclick=()=>{modal.close();insert(r.items[b.dataset.item].prompt,targetField,range)})
  if($('#split'))$('#split').onclick=()=>{
   point();modal.close()
   if(range)active()[targetField]=active()[targetField].slice(0,range.a)+active()[targetField].slice(range.b)
   let current=doc.roles[0],members=new Map(),number=''
   for(const p of r.parts){
    if(p.kind==='base'||p.kind==='negative'){
     let k=p.kind==='base'?'positive':'negative';doc.roles[0][k]=join(doc.roles[0][k],p.value)
    }else if(p.kind.startsWith('character')||p.kind==='role_label'){
     number=p.label.match(/\d+/)?.[0]||number||'1'
     if(!members.has(number)){current=blank('角色 '+doc.roles.length);members.set(number,current);doc.roles.push(current)}
     current=members.get(number)
     const k=p.kind==='character_uc'?'negative':'positive';current[k]=join(current[k],p.value)
    }
   }
   doc.multi=true;role=0;field='positive';changed();renderEditors();options();toast('已分配正负词和角色，设置参数保留在组合中')
  }
 }catch(err){toast(err.message)}
}
async function related(){
 const word=focusTag?.tag||chunks(active()[field]).at(-1)||'smile'
 try{
  const {items}=await api('related',{tag:word,limit:24});remember(items)
  openDialog('相关词 · '+word,`<p class="hint">依据常规组合中一起出现的标签推荐。按住 Shift 点击标签可更换查询词。</p><div class="flow">${items.map((x,i)=>`<button data-related="${i}" class="quiet" title="${esc(x.prompt)}">＋ ${esc(x.zh)}</button>`).join('')||'尚未找到相关词'}</div>`)
  $$('[data-related]').forEach(b=>b.onclick=()=>{modal.close();insert(items[b.dataset.related].prompt)})
 }catch(e){toast(e.message)}
}

function editPreset(name){
 if(name==='自定义')return
 const next=clone(data.presetsByName?.[name]||defaults())
 if(['风景速写','角色穿搭'].includes(name)){
  const enabled=name==='风景速写'?['scene','time','light','style']:['subject','character','expression','action','outfit','framing']
  for(const g of groups){const c=next.groups[g.id];c.enabled=enabled.includes(g.id);c.prob=100}
  if(name==='风景速写')next.fixed='no humans, scenery'
 }
 data.config=next;data.preset=name;data.last={};pickEngine('custom')
}
function lock(id){
 const c=data.config.groups[id]
 if(!c.locked){
  const value=data.last[id]||roll(data.config,data.last,id).values[id]
  if(!value){showConfig(id);return}
  c.value=value;c.enabled=true;data.last[id]=value
 }
 c.locked=!c.locked;if(!c.locked)c.value=null
 data.preset='自定义';pickEngine('custom')
}
function config(){
 openDialog('随机提示词',`<div class="choice-grid">${Object.entries(profiles).map(([k,v])=>`<button data-engine="${k}" class="quiet ${data.engine===k?'on':''}"><h3>${icon(k==='plus'?'layers':k==='custom'?'tune':'dice',16)}${v}</h3><span>${explain(k)}</span></button>`).join('')}</div>
 <div id="explained"></div>`,`<button data-do="close">取消</button><button class="tinted" id="use-config">应用配置</button><button class="solid" id="play-config">应用并随机</button>`,'random-config')
 let next=data.engine
 const draft=clone(data.plus)
 function show(){
  $$('[data-engine]').forEach(b=>b.classList.toggle('on',b.dataset.engine===next))
  $('#explained').innerHTML=next==='plus'?plusPanel(draft,true):next==='custom'?`<div class="row"><span>当前预设　${esc(data.preset)}</span><span class="push"></span><button class="tinted" id="groups">编辑分组与概率</button></div>`:`<p class="hint">${next==='web'?'按网页的 39 组词表抽取 0–3 人或场景，保留原有词序、重复词和随机强调。':'按启动器 N4.5 / N5 的角色词表生成。原角色卡将替换，无人场景会清空全部角色卡。'} 可按 Ctrl + Z 撤销。</p>`
  if($('#groups'))$('#groups').onclick=()=>showConfig()
  if(next==='plus'){
   bindPlus($('.plus-form'),draft,false)
   for(const b of $$('[data-bulk]'))b.onclick=()=>{
    if(b.dataset.bulk==='defaults')Object.assign(draft,configuration())
    else for(const rule of Object.values(draft.rules))rule.enabled=b.dataset.bulk==='all'
    show()
   }
  }
 }
 $$('[data-engine]').forEach(b=>b.onclick=()=>{next=b.dataset.engine;show()})
 show()
 function use(run){
  if(next==='plus')data.plus=draft
  modal.close();pickEngine(next)
  if(run)generate()
 }
 $('#use-config').onclick=()=>use(false);$('#play-config').onclick=()=>use(true)
}
function showConfig(focusId,line){
 const draft=clone(data.config)
 if(line){
  const c=draft.groups[focusId]
  c.custom=[...new Set([...c.custom.split(/\r?\n/),line].filter(Boolean))].join('\n')
  c.enabled=true;c.value=null;c.locked=false
 }
 const form=groups.map(g=>{
  const c=draft.groups[g.id],v=c.value||data.last[g.id]
  return `<div class="gline" data-key="${g.id}">
  <div class="row"><input type="checkbox" class="enabled" ${c.enabled?'checked':''} aria-label="启用${g.label}"><b>${g.label}</b>
  <input type="range" min="0" max="100" step="1" class="prob" value="${c.prob}" aria-label="${g.label}抽取概率"><small>${c.prob}%</small>
  <select class="opt" aria-label="锁定${g.label}"><option value="">随机抽取</option>${v&&!g.options.some(o=>o.en===v.en)?option('last',v.zh,c.locked?'last':''):''}${g.options.map((x,i)=>option(String(i),x.zh,c.locked&&x.en===v?.en?String(i):'')).join('')}</select>
  <button class="plain ${c.custom?'on':''}" title="自定义${g.label}候选" data-pool="${g.id}">${icon('home',15)}</button></div>
  <textarea class="pool" rows="3" placeholder="每行一个候选，可写 中文名=英文提示词。留空恢复内置候选。" ${g.id===focusId?'':'hidden'}>${esc(c.custom)}</textarea></div>`
 }).join('')
 openDialog('自定义随机配置',`<p class="hint">勾选要参与的类别，滑块控制出现概率。选定具体内容即锁定，点铅笔可自定义本组候选。</p>
 <div>${form}</div><label>固定前缀<input type="text" id="fixed" class="wide" placeholder="每次抽取都保留的英文提示词" value="${esc(draft.fixed)}"></label><label>排除词<input type="text" id="exclude" class="wide" placeholder="中英文均可，用逗号分隔" value="${esc(draft.exclude)}"></label>
 <label>保存为可复用的预设<input id="presetname" type="text" maxlength="36" class="wide" placeholder="可选，留空仅应用本次配置"></label>`,
 '<button data-do="close">取消</button><button id="apply" class="tinted">应用配置</button><button id="applyroll" class="solid">应用并随机</button>','config')
 $$('.gline').forEach(line=>{
  const input=line.querySelector('.prob')
  input.oninput=()=>line.querySelector('small').textContent=input.value+'%'
  line.querySelector('button').onclick=()=>{const t=line.querySelector('.pool');t.hidden=!t.hidden;if(!t.hidden)t.focus()}
  line.querySelector('select').onchange=()=>{line.querySelector('.enabled').checked=true}
 })
 if(focusId)modal.querySelector('[data-key="'+focusId+'"]').scrollIntoView({block:'center'})
 function apply(run){
  const name=$('#presetname').value.trim()
  if(name&&(['自定义','日常插画','风景速写','角色穿搭'].includes(name)||name in (data.presetsByName||{})))return toast('预设名已存在，请换个名称')
  $$('.gline').forEach((line,i)=>{
   const k=line.dataset.key,c=draft.groups[k],chosen=line.querySelector('select').value
   c.enabled=line.querySelector('.enabled').checked;c.prob=+line.querySelector('.prob').value
   c.value=chosen==='last'?(c.value||data.last[k]):chosen===''?null:groups[i].options[+chosen]
   c.locked=!!c.value;c.custom=line.querySelector('.pool').value.trim()
  })
  draft.fixed=$('#fixed').value.trim();draft.exclude=$('#exclude').value.trim()
  if(name){data.presetsByName??={};data.presetsByName[name]=clone(draft)}
  data.preset=name||'自定义';data.config=draft;modal.close();pickEngine('custom')
  if(run)generate();else toast('随机配置已应用')
 }
 $('#apply').onclick=()=>apply(false);$('#applyroll').onclick=()=>apply(true)
}
function baseText(){
 if(doc.generated)return doc.generated.base
 // A web / launcher roll should never be reinterpreted as a hand-written prefix.
 return doc.rollInfo?.result===doc.roles[0].positive?'':doc.roles[0].positive
}
function drawCustom(only=null){
 const cfg=clone(data.config)
 if(only)cfg.groups[only].prob=100
 cfg.fixed=join(doc.prefix,baseText(),doc.generated?.tail,cfg.fixed)
 const r=roll(cfg,data.last,only)
 r.prompt=compose(data.config,r.values)
 return r
}
async function draw(only=null){
 const engine=data.engine
 if(engine==='custom')return {...drawCustom(only),engine}
 if(engine==='launcher')return {...launcher(),engine}
 if(engine==='plus')return {...await composeEnhanced({model:doc.model,prefix:doc.prefix,roles:roleCards(),config:clone(data.plus)}),engine}
 return {...classic(),engine:'web'}
}
function applyRandom(r){
 if(!r.prompt){
  if(r.engine!=='plus'||(!doc.prefix?.trim()&&doc.rollInfo?.engine!=='plus'))return toast('未抽到内容，保留当前提示词。请检查分类和概率')
  toast('本次没有命中可用类别，仅保留固定词')
 }
 const base=baseText(),tail=doc.generated?.tail||''
 snapshot();point();role=0;field='positive'
 delete doc.generated
 let value=r.prompt
 if(r.engine==='custom'){
  const seen=new Set(chunks(join(doc.prefix,base,tail)).map(normal))
  const suffix=chunks(r.prompt).filter(s=>!seen.has(normal(s))).join(', ')
  value=join(base,suffix,tail)
  doc.generated={base,result:value,values:clone(r.values),suffix,tail}
  data.last=clone(r.values)
 }else if(r.engine==='launcher'){
  value=r.global
  doc.roles=[doc.roles[0],...r.characters.map((v,i)=>({...blank('角色 '+(i+1)),positive:v}))]
  doc.multi=doc.roles.length>1
 }
 if(r.engine!=='custom')data.last={}
 doc.roles[0].positive=value
 doc.rollInfo={engine:r.engine,result:value,sources:r.sources||[],theme:r.theme,guarded:r.guarded}
 changed();review();renderEditors();options()
}
async function generate(only=null){
 if(pending)return
 if(isLibrary())route(false)
 if(only&&data.config.groups[only].locked)return toast('当前组已锁定，请先解锁')
 if(only&&!data.config.groups[only].enabled)return toast('请先启用该组')
 pending=true
 const before=epoch
 $$('[data-do=roll]').forEach(b=>b.disabled=true)
 try{
  const r=await draw(only)
  if(epoch!==before)return toast('提示词或配置已变化，本次未写入')
  if(only&&!r.values[only])return toast('该组没有可用候选，请检查随机配置')
  applyRandom(r)
 }catch(e){toast(e.message||'随机词库加载失败')}
 finally{pending=false;$$('[data-do=roll]').forEach(b=>b.disabled=false)}
}
let sampleId=0
function switchView(compare){
 comparing=compare
 $('#preview').hidden=compare;$('#compare').hidden=!compare
 $('.switch [data-do=review]').classList.toggle('on',!compare)
 $('.switch [data-do=compare]').classList.toggle('on',compare)
}
function review(){sampleId++;switchView(false);paint()}
async function randomPage(){
 const seq=++sampleId
 switchView(true)
 const box=$('#compare')
 box.innerHTML='<span class="hint">正在抽取…</span>'
 try{
  const samples=await Promise.all(Array.from({length:3},()=>draw()))
  if(seq!==sampleId)return
  box.innerHTML=`<div class="row"><h3>${esc(engineName())}</h3><small>选中后写入工作台</small><span class="push"></span>${btn('compare','shuffle','再抽三组','tinted small','再抽三组')}</div>
  <div class="samples">${samples.map((r,i)=>`<article class="combo"><div class="row"><h3>方案 ${String.fromCharCode(i+65)}</h3><span class="push"></span><button data-apply="${i}" class="tinted small">应用</button></div><div class="flow">${(r.values?groups.map(g=>r.values[g.id]?.zh):r.sources?.map(s=>s.title)||[]).filter(Boolean).map(name=>`<span class="pill">${esc(name)}</span>`).join('')}</div><p>${esc(withPins('positive',r.prompt)||'未抽到内容')}</p></article>`).join('')}</div>`
  $$('[data-apply]').forEach(b=>b.onclick=()=>applyRandom(samples[b.dataset.apply]))
 }catch(e){if(seq===sampleId)box.innerHTML=empty('抽取失败',e.message)}
}
function plainKey(s){
 return normal(s.replace(/^[{[\s]+|[}\]\s]+$/g,'').replace(/^[+-]?[\d.]+::|::$/g,''))
}
function paint(){
 clearTimeout(previewTimer)
 const id=++paintId
 if(isLibrary()){paintTray();return}
 if(comparing)return
 const content=final(field),tokens=chunks(content)
 if(!tokens.length){
  $('#preview').innerHTML=`<div class="welcome">${icon('wand',36)}<h2>从一个想法开始</h2><p>输入提示词，或点击骰子随机一组。</p><button class="quiet" data-do="library">${icon('capsule',16)}浏览灵感胶囊${icon('right',14)}</button></div>`
  return
 }
 const heading=active().name+' · '+(field==='negative'?'排除内容':'正面')
 const info=!role&&field==='positive'&&doc.rollInfo?.result===active().positive?doc.rollInfo:null
 const pinCount=chunks(pinned(field)).length
 const drawTokens=()=>tokens.map((s,i)=>{
  const zh=dictionary.get(plainKey(s))
  return `<span class="token ${i<pinCount?'fixed '+field:''} ${s.includes('{')||s.includes('::')?'weighted':''}" title="${esc(s)}">${i<pinCount?icon('lock',14):''}<b>${esc(s)}</b>${zh?`<small>${esc(zh)}</small>`:''}</span>`
 }).join('')
 const box=$('#preview')
 box.innerHTML=`<div class="row caption"><h3>${esc(heading)}</h3><small>${tokens.length} 个标签</small>${info?.guarded?`<span class="pill">${icon('lock',12)} 角色保护</span>`:''}${info?.theme?`<span class="pill">${esc(info.theme)}关联</span>`:''}<span class="push"></span>${btn('preview-'+field,'eye','预览完整提示词','small','原文')}${btn('versions-'+field,'history','最近版本','small','版本')}</div>
 ${info?.sources.length?`<div class="source-row">${info.sources.map(s=>`<span title="${esc(s.source)}">${esc(s.label)} · ${esc(s.title)}</span>`).join('')}</div>`:''}
 <div id="translated">${drawTokens()}</div>${!role&&multi()?`<div class="role-preview">${doc.roles.slice(1).map((r,i)=>`<button data-role="${i+1}">${icon('user',15)}<strong>${esc(r.name)}</strong><span>${esc(r[field]||'点击编辑角色提示词')}</span>${icon('right',15)}</button>`).join('')}</div>`:''}`
 const keys=[...new Set(tokens.map(plainKey).filter(s=>s&&s.length<130&&!dictionary.has(s)))].slice(0,180)
 if(!keys.length)return
 previewTimer=setTimeout(async()=>{
  try{
   while(keys.length){
    let count=0
    const batch=[]
    while(keys.length&&batch.length<80&&count<4500){
     const value=keys.shift();batch.push(value);count+=encodeURIComponent(value).length+10
    }
    const labels=await api('labels',{...batch})
    for(const s of batch)dictionary.set(s,labels[s]||'')
    if(id!==paintId)return
   }
   const translated=$('#translated');if(!translated)return
   translated.innerHTML=drawTokens()
   if(modes[field]==='Tag'&&!document.activeElement.closest('.tagview')&&!modal.open)chips(field)
  }catch{/* The raw English preview remains available when the dictionary is offline. */}
 },120)
}
function shelf(type,saveField=null){
 const names={folders:'我的方案',history:'提示词历史',stars:'我的收藏'}
 const items=data[type],stars=type==='stars'
 openDialog(names[type],(saveField?btn('star-'+saveField,'star','收藏当前内容','tinted','收藏当前内容'):'')+(items.length?items.map((item,i)=>`<article class="savedrow">
 <div class="row"><h3 class="clip">${esc(stars?item.zh:item.name)}</h3><span class="push"></span><button class="small tinted" data-open="${i}">${stars?'插入':'载入'}</button><button class="plain" data-remove="${i}" title="移除">${icon('trash',16)}</button></div>
 <p>${esc(stars?item.prompt:item.doc.roles.map(r=>r.positive||r.negative).filter(Boolean).join(' / '))}</p></article>`).join(''):empty('这里还没有内容',stars?'在标签上点星标，或收藏整段正负提示词':'使用顶部的保存方案，或在编辑后稍等几秒查看历史')))
 $$('[data-open]').forEach(b=>b.onclick=()=>{
  const item=items[b.dataset.open];modal.close()
  if(stars)return insert(item.prompt)
  point();snapshot();doc=clone(item.doc);data.last=clone(doc.generated?.values||{});role=0;field='positive';changed();renderEditors();options();if(tab!=='tags')load()
 })
 $$('[data-remove]').forEach(b=>b.onclick=()=>confirmAction('移除记录','仅从此列表移除，当前编辑内容会保留。',()=>{items.splice(+b.dataset.remove,1);persist();shelf(type);if(tab==='tags')load()},'移除'))
}
function editPins(){
 openDialog('固定提示词',`<p class="hint">固定词会显示在主提示词框顶部，点击锁标识即可编辑。清空和重抽都会保留固定词。选择「三层词库增强」可保护角色并关联画面。</p><label>正面 · 画师串或固定描述<textarea id="pospin" rows="4">${esc(doc.prefix)}</textarea></label><label>负面 · 固定排除内容<textarea id="negpin" rows="3">${esc(doc.avoid)}</textarea></label>`,'<button data-do="close">取消</button><button id="applypins" class="solid">保存</button>')
 $('#applypins').onclick=()=>{point();doc.prefix=$('#pospin').value;doc.avoid=$('#negpin').value;if(doc.rollInfo){delete doc.rollInfo.theme;delete doc.rollInfo.guarded}modal.close();changed();renderEditors();options();if(comparing)randomPage()}
}
function preferences(){
 openDialog('编辑偏好',`<div>${[['auto','输入时自动补全'],['comma','补全后自动添加逗号和空格'],['caption','Tag 模式优先显示已查询的中文名'],['highlights','高亮强调与数字权重']].map(([k,v])=>`<label class="entry"><input type="checkbox" data-pref="${k}" ${data[k]?'checked':''}>${v}</label>`).join('')}</div><p class="hint">词库只读。草稿、收藏、历史和自定义预设保存在本机当前浏览器中，清理站点数据会删除这些记录。</p>`,btn('close','','完成','solid','完成'),'compact')
 $$('[data-pref]').forEach(b=>b.onchange=()=>{data[b.dataset.pref]=b.checked;persist();renderEditors()})
}
function action(cmd){
 if(cmd==='close')return modal.close()
 if(innerWidth<=980&&['roll','compare','add-role'].includes(cmd))document.body.classList.add('collapsed')
 if(cmd==='sync')return confirmAction('载入其他页面的最新内容','当前页面暂停自动保存。请先复制要保留的编辑，重新载入后会显示其他页面保存的内容。',()=>location.reload(),'重新载入')
 if(cmd==='toggle'){if(isLibrary())return route(false);document.body.classList.toggle('collapsed');return}
 if(cmd==='work')return route(false)
 if(cmd==='library')return route(true)
 if(cmd==='review')return review()
 if(cmd==='new')return confirmAction('新建方案','当前草稿会保留在历史中。',()=>{point();snapshot();doc=fresh();role=0;field='positive';data.last={};changed();review();route(false)},'新建')
 if(cmd==='save')return ask('保存方案','未命名方案 '+(data.folders.length+1),name=>{data.folders.unshift({name,doc:clone(doc)});persist();toast('已保存到我的方案')})
 if(cmd==='undo')return jump(undo,redo)
 if(cmd==='redo')return jump(redo,undo)
 if(cmd==='plans')return shelf('folders')
 if(cmd==='history'){snapshot();persist();return shelf('history')}
 if(cmd==='stars')return shelf('stars')
 if(cmd==='related')return related()
 if(cmd==='add-role'){point();doc.multi=true;role=doc.roles.length;doc.roles.push(blank('角色 '+role));field='positive';changed();renderEditors();options();area().focus();return}
 if(cmd==='remove-role')return confirmAction('移除角色',active().name+' 的正负提示词将一起移除，可通过撤销恢复。',()=>{point();doc.roles.splice(role,1);role=0;changed();renderEditors();options()},'移除')
 if(cmd==='rename')return ask('角色名',active().name,v=>{point();active().name=v;changed();renderEditors();options()})
 if(cmd==='pins')return editPins()
 if(cmd==='settings')return preferences()
 if(cmd==='config')return config()
 if(cmd==='roll'){if(isLibrary())route(false);return generate()}
 if(cmd==='compare')return randomPage()
 if(cmd==='copy')return copy(final(field))
 if(cmd==='copy-menu'){
  openDialog('复制范围',`<div class="copychoices">${['当前正面提示词','当前负面提示词','当前正面和负面','全部提示词和角色'].map((v,i)=>`<button class="quiet" data-cp="${i}">${icon('copy')}${v}</button>`).join('')}</div>`,'','compact')
  const pos=final('positive'),neg=final('negative')
  $$('[data-cp]').forEach(b=>b.onclick=()=>{modal.close();copy([pos,neg,pos+'\n\n排除内容\n'+neg,bundle()][b.dataset.cp])})
  return
 }
 if(cmd==='help')return openDialog('使用帮助',`<p>输入中文或两个以上英文字母即可查词。输入「星铁 流萤」试试作品内搜索。词库卡片插入最后聚焦的正面或负面框。</p>
 <p>↑ ↓ 选择候选，Tab 或 Enter 插入，Esc 关闭。按 / 搜索词库。Shift 点击标签查看相关词。Tag 模式可拖动排序，Alt + 滚轮调整权重。</p>
 <p>Alt + R 一键随机。网页版只替换主正面，启动器版还会重建角色卡。三层词库增强可设置角色保护、画面关联与各分类概率，自定义可锁定分组并单组重抽。编辑框上方的时钟可对比最近 60 秒的版本。按 Ctrl + Z 撤销，Ctrl + S 保存方案。</p>
 <p>点击提示词框内的锁标识可编辑固定词。质量词和负面预设在预览或复制时加入。版本用于筛选组合，不会自动改写已有词。组合、角色、画师等词表可能包含成人内容。</p>`)
 const [act,k]=cmd.split('-')
 if(act==='versions')return showVersions(k)
 if(act==='bookmark'){target(k);return shelf('stars',k)}
 if(act==='lock')return lock(k)
 if(act==='roll')return generate(k)
 if(act==='clear'){if(active()[k])write(k,'');return}
 if(act==='preview'){
  openDialog('复制预览',`<pre>${esc(final(k)||'内容为空')}</pre>`,'<button id="cp" class="solid">复制</button>')
  $('#cp').onclick=()=>copy(final(k));return
 }
 if(act==='star'){
  const value=active()[k];if(!value.trim())return toast('请先输入提示词')
  recordStar({zh:active().name+(k==='positive'?' · 正面':' · 负面'),prompt:value});if(modal.open)shelf('stars',k);return
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return
 const d=b.dataset
 if(d.do)return action(d.do)
 if(d.tab)return setTab(d.tab)
 if(d.field){target(d.field);return}
 if(d.role!=null){role=+d.role;field='positive';typing='';if(innerWidth<=980)document.body.classList.add('collapsed');options();renderEditors();return}
 if(d.mode){const f=b.closest('.editor').dataset.f;modes[f]=d.mode;field=f;renderEditors();return}
 if(d.group)showConfig(d.group)
})
document.addEventListener('change',e=>{
 const b=e.target,d=b.dataset
 if(b.id==='engine')return pickEngine(b.value)
 if(b.id==='model'||b.id==='model-choose'){
  point();doc.model=b.value;changed();options()
  if(tab!=='tags'){edition='current';if(isLibrary())load()}
  if(comparing)randomPage()
  return
 }
 if(b.id==='multi'){
  point();doc.multi=b.checked;role=0;field='positive'
  if(doc.multi&&doc.roles.length===1)doc.roles.push(blank('角色 1'))
  changed();renderEditors();options();return
 }
 if(b.id==='dest'){role=+b.value;renderEditors();options();return}
 if(d.quality){point();doc[d.quality]=b.value;b.title=b.value;changed()}
 if(d.enable){data.config.groups[d.enable].enabled=b.checked;data.preset='自定义';pickEngine('custom')}
 if(b.id==='preset')editPreset(b.value)
})
document.addEventListener('keydown',e=>{
 if(modal.open||e.isComposing||e.defaultPrevented)return
 const key=e.key.toLowerCase(),editing=e.target.matches('textarea,input')
 if(e.ctrlKey||e.metaKey){
  if(key==='s'||((key==='y'||key==='z')&&(!editing||e.target.matches('.editor textarea')))){
   e.preventDefault();action(key==='s'?'save':key==='y'||e.shiftKey?'redo':'undo')
  }
 }
 if(e.altKey&&key==='r'){e.preventDefault();action('roll')}
 if(!editing&&key==='/'){e.preventDefault();if(!isLibrary())route(true);search.focus()}
})
modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close()}})
$$('[data-icon]').forEach(b=>{b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon))})
if(innerWidth<980)document.body.classList.add('collapsed')
const grip=$('#grip')
function adjust(width){
 const w=Math.max(240,Math.min(width,440,window.innerWidth-786))
 grip.setAttribute('aria-valuenow',String(w))
 document.documentElement.style.setProperty('--side',w+'px')
}
grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);document.body.classList.add('sizing')}
grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))adjust(e.clientX-$('#rail').offsetWidth)}
grip.onlostpointercapture=()=>{document.body.classList.remove('sizing');data.side=$('#settings').offsetWidth;persist()}
grip.onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight'].includes(e.key))return
 adjust($('#settings').offsetWidth+(e.key==='ArrowLeft'?-10:10));data.side=$('#settings').offsetWidth;persist()
}
grip.ondblclick=()=>{data.side=null;document.documentElement.style.removeProperty('--side');persist()}
if(data.side)adjust(data.side)
const compactView=matchMedia('(max-width: 980px)')
compactView.addEventListener('change',e=>document.body.classList.toggle('collapsed',e.matches))
window.addEventListener('resize',()=>{if(data.side&&innerWidth>980)adjust(data.side)})
if(!Object.hasOwn(profiles,data.engine))data.engine='web'
logVersions();persist();renderEditors();options();route(isLibrary(),false)
