const $ = s => document.querySelector(s)
const paths = {
 book:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15M6 2q4 0 6 4 2-4 6-4',
 plane:'M2 10 22 3l-4 18-8-6 7-7-9 6zM10 15v5l3-3',
 moon:'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
 left:'M15 6l-6 6 6 6', right:'M9 6l6 6-6 6',x:'M6 6l12 12M6 18 18 6',
 expand:'M14 4h6v6m0-6-7 7M4 14v6h6m-6 0 7-7',
 mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3',
 pen:'M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-6 2zM15 5l4 4M4 16l4 4',
 play:'M8 5l11 7-11 7Z',pause:'M7 5h3v14H7zM14 5h3v14h-3z',
 check:'M4 12l5 5 11-11', double:'M1 12l5 5 10-11M10 15l2 2L23 6',
 undo:'M9 5 3 11l6 6M3 11h11q7 0 7 8',
 more:'M5 12h.1m6.9 0h.1m6.9 0h.1'
}
function icon(name){
 return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${['play','pause'].includes(name)?'currentColor':'none'}" stroke="currentColor" stroke-width="${name==='more'?3.7:1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
const pad = n=>String(n).padStart(2,'0')
const key = d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const today = ()=>key(new Date())
const local = s=>new Date(s+'T12:00:00')
const fmt = (d,options)=>local(d).toLocaleDateString('en-US',options)
const full = d=>fmt(d,{dateStyle:'full'})
const time = d=>new Date(d.at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:d.timeZone})
let selected=today(), timer
function seed(){
 const entries=[]
 function add(offset,h,m,text,clip){
  const date=new Date()
  date.setDate(date.getDate()+offset)
  date.setHours(h,m,0,0)
  entries.push({id:entries.length+1,day:key(date),at:+date,text,clip})
 }
 add(0,8,24,'Woke up before the alarm and made coffee while the house was still quiet. Sat by the window and watched the light move across the floor.')
 add(0,17,42,null,'walk')
 add(0,20,15,'Called Mum after dinner. She’s finally planted the basil seeds I sent her.')
 const samples=['Finished the last chapter on the train. Almost missed my stop.','Bought a bunch of sunflowers at the market.','A slow breakfast with Sam. We stayed until the lunch crowd arrived.','The first page of a new sketchbook. I drew the view from the kitchen.','Made soup from scratch. A little too much pepper, but everyone had seconds.','Found an old photo of us at the beach tucked inside a book.','The sky turned pink on my way home.']
 ;[1,3,5,6,9,12,14,17,18,22,25,27,31,34,38,42,48,51,57].forEach((n,i)=>{
  if(i%4===1)add(-n,9,11,null,'morning')
  else add(-n,11,35,samples[i%samples.length])
 })
 return {entries,last:2,next:entries.length+1}
}
const storageKey='journal-demo-v1'
const state=JSON.parse(localStorage.getItem(storageKey))||seed()
const archiveEdits=state.archiveEdits??={}
let archiveEntries=[]
function entries(){
 return state.entries.concat(archiveEntries.filter(entry=>archiveEdits[entry.id]!==null)
  .map(entry=>({...entry,day:archiveEdits[entry.id]??entry.day})))
}
function save(){localStorage.setItem(storageKey,JSON.stringify(state))}
save()
function theme(dark){
 document.documentElement.classList.toggle('dark',dark)
 $('#theme').innerHTML=icon(dark?'sun':'moon')
}
theme(localStorage.theme==='dark')
$('#theme').onclick=()=>{
 const dark=!document.documentElement.classList.contains('dark')
 localStorage.theme=dark?'dark':'light'
 theme(dark)
}
function toast(text){
 clearTimeout(timer)
 $('#toast').textContent=text
 timer=setTimeout(()=>$('#toast').textContent='',2300)
}
function calendar(){
 const date=local(selected), y=date.getFullYear(), m=date.getMonth()
 const start=new Date(y,m,1).getDay()
 const count=Math.ceil((start+new Date(y,m+1,0).getDate())/7)*7
 const days=new Set(entries().map(e=>e.day))
 $('#month').textContent=fmt(selected,{month:'long',year:'numeric'})
 const grid=$('#grid')
 grid.innerHTML='Sun Mon Tue Wed Thu Fri Sat'.split(' ').map(d=>'<small>'+d+'</small>').join('')
 for(let i=0;i<count;i++){
  const dt=new Date(y,m,1-start+i), day=key(dt), b=document.createElement('button')
  b.textContent=dt.getDate()
  if(days.has(day))b.classList.add('dot')
  if(dt.getMonth()!==m)b.classList.add('other')
  if(day===today())b.setAttribute('aria-current','date')
  b.setAttribute('aria-pressed',day===selected)
  b.setAttribute('aria-label',full(day)+(days.has(day)?', has entries':''))
  b.onclick=()=>show(day)
  grid.append(b)
 }
}
function shift(n){
 const d=local(selected)
 d.setDate(1)
 d.setMonth(d.getMonth()+n)
 show(key(d))
}
$('#prev').onclick=()=>shift(-1)
$('#next').onclick=()=>shift(1)
$('#today').onclick=()=>show(today())
$('#expand').onclick=()=>show(selected,true)
$('#back').onclick=()=>show(selected)
$('#chatToggle').onclick=()=>document.body.classList.toggle('showChat')
$('#closeChat').onclick=()=>document.body.classList.remove('showChat')
$('#open').onclick=()=>{
 document.body.classList.remove('showChat')
 show(state.entries.find(e=>e.id===state.last)?.day||today(),true)
 window.scrollTo(0,0)
}
const audio=new Audio()
let active=null
const clock=t=>Math.floor(t/60)+':'+pad(Math.floor(t%60))
function update(){
 if(!active)return
 const playing=!audio.paused
 active.querySelector('button').innerHTML=icon(playing?'pause':'play')
 active.querySelector('button').ariaLabel=playing?'Pause':'Play'
 const progress=audio.currentTime/audio.duration||0
 active.querySelector('input').value=progress*1000
 const bars=active.querySelectorAll('i')
 bars.forEach((el,i)=>el.classList.toggle('filled',i<progress*bars.length))
 active.querySelector('span').textContent=clock(Math.round((audio.duration||0)-audio.currentTime))
}
audio.ontimeupdate=audio.onpause=audio.onplay=audio.onloadedmetadata=update
audio.onended=()=>{audio.currentTime=0;update()}
function stop(){
 audio.pause()
 if(active){audio.currentTime=0;update();active=null}
}
function player(source,small=false,duration=null){
 const el=document.createElement('div')
 el.className='player'
 const n=small?28:78
 el.innerHTML=`<button aria-label="Play">${icon('play')}</button><div class="wave"><input aria-label="Playback position" type="range" min="0" max="1000" value="0"></div><span></span>`
 const button=el.querySelector('button')
 button.className='play'
 const wave=el.querySelector('.wave')
 for(let i=0;i<n;i++){
  const bar=document.createElement('i')
  bar.style.height=(4+Math.abs(Math.sin(i*.37)*Math.cos(i*7.2))*(small?24:32))+'px'
  wave.append(bar)
 }
 const position=el.querySelector('input')
 const label=el.querySelector('span')
 const showDuration=()=>{if(active!==el)label.textContent=duration===null?'–:––':clock(Math.round(duration))}
 showDuration()
 if(duration===null){
  const metadata=new Audio()
  metadata.preload='metadata'
  metadata.onloadedmetadata=()=>{
   if(Number.isFinite(metadata.duration))duration=metadata.duration
   showDuration()
  }
  metadata.src=source
 }
 function load(){
  if(active===el)return
  stop()
  active=el
  audio.src=source
 }
 button.onclick=()=>{
  load()
  if(audio.paused)audio.play().catch(()=>toast('Unable to play this clip'))
  else audio.pause()
 }
 position.oninput=e=>{
  if(duration===null){position.value=0;return}
  const fraction=e.target.value/1000
  load()
  audio.currentTime=fraction*duration
 }
 return el
}
function show(day,detail=false){
 stop()
 selected=day
 $('#journal').classList.toggle('detail',detail)
 calendar()
 $('#date').textContent=detail?full(day):(day===today()?'Today, ':'')+fmt(day,{month:'long',day:'numeric',weekday:day===today()?undefined:'long'})
 const list=$('#entries')
 list.replaceChildren()
 const minutes=e=>Number(new Date(e.at).toLocaleTimeString('en-GB',{
  hour:'2-digit',minute:'2-digit',hour12:false,timeZone:e.timeZone
 }).replace(':',''))
 const items=entries().filter(e=>e.day===day).sort((a,b)=>minutes(a)-minutes(b)||a.at-b.at)
 if(!items.length)list.innerHTML='<div class="empty paper">'+icon('book')+'<p>A quiet page. No entries this day.</p></div>'
 for(const entry of items){
  const card=document.createElement('article')
  card.className='paper'
  const audioSource=entry.audio||(entry.clip?entry.clip+'.wav':null)
  card.innerHTML=`<div class="meta">${icon(audioSource?'mic':'pen')}${time(entry)}<button aria-label="Entry options at ${time(entry)}">${icon('more')}</button></div>`
  if(entry.name){
   const name=document.createElement('div')
   name.className='recording-name'
   name.textContent=entry.name+(entry.dateSource==='File modified'?' · File modified date':'')
   card.append(name)
  }
  if(entry.text){const p=document.createElement('p');p.textContent=entry.text;card.append(p)}
  if(audioSource)card.append(player(audioSource,false,entry.duration??null))
  card.querySelector('button').onclick=()=>menu(entry,detail)
  list.append(card)
 }
}
const modal=$('#modal')
function menu(entry,detail){
 function options(title,body){
  modal.innerHTML='<h2>'+title+'</h2>'+body+'<button id="cancel">Cancel</button>'
  $('#cancel').onclick=()=>modal.close()
  if(!modal.open)modal.showModal()
 }
 options('Entry at '+time(entry),'<button id="move">Move to another day</button><button id="delete" class="danger">Delete</button>')
 $('#move').onclick=()=>{
  options('Move to another day','<input type="date" aria-label="New date" min="1000-01-01" max="9999-12-31" required id="target"><button class="primary" id="confirm">Move</button>')
  $('#target').value=entry.day
  $('#confirm').onclick=()=>{
   if(!$('#target').reportValidity())return
   const day=$('#target').value
   if(typeof entry.id==='string')archiveEdits[entry.id]=day
   else state.entries.find(item=>item.id===entry.id).day=day
   modal.close()
   save()
   show(day,detail)
   toast('Entry moved')
  }
 }
 $('#delete').onclick=()=>{
  const detailText=typeof entry.id==='string'
   ?'The original recording will stay in your archive folder.':'This can’t be undone.'
  options('Delete this entry?',detailText+'<button id="confirm" class="danger">Delete</button>')
  $('#confirm').onclick=()=>{
   modal.close()
   remove(entry.id,detail)
   toast('Entry deleted')
  }
 }
}
function remove(id,detail){
 if(typeof id==='string')archiveEdits[id]=null
 else state.entries=state.entries.filter(e=>e.id!==id)
 if(state.last===id)state.last=state.entries.filter(e=>e.sent||e.id===2).at(-1)?.id??null
 save()
 show(selected,detail)
 chat()
}
function chat(){
 const e=state.entries.find(e=>e.id===state.last)
 const log=$('#messages')
 log.innerHTML='<div class="stamp"></div>'
 $('.stamp').textContent=e&&key(new Date(e.at))!==today()?fmt(key(new Date(e.at)),{month:'short',day:'numeric'}):'Today'
 if(!e){
  log.insertAdjacentHTML('beforeend','<div class="response">Send a note to save it here.</div>')
  return
 }
 const out=document.createElement('div')
 out.className='out'
 if(e.clip){
  out.classList.add('audio')
  out.append(player(e.clip+'.wav',true))
 }else out.textContent=e.text
 out.insertAdjacentHTML('beforeend','<small>'+time(e)+icon('double')+'</small>')
 log.append(out)
 log.insertAdjacentHTML('beforeend','<div class="response">'+icon('check')+'Saved<button id="undo">'+icon('undo')+'Undo</button></div>')
 $('#undo').onclick=()=>{
  remove(e.id,$('#journal').classList.contains('detail'))
  toast('Save undone')
 }
 log.scrollTop=log.scrollHeight
}
const input=$('#message')
input.oninput=()=>{
 const text=input.value.trim()
 $('#send').innerHTML=icon(text?'plane':'mic')
 $('#send').ariaLabel=text?'Send message':'Send sample voice note'
}
$('#composer').onsubmit=event=>{
 event.preventDefault()
 const text=input.value.trim()
 const entry={id:state.next++,day:today(),at:Date.now(),text,clip:text?null:'morning',sent:true}
 state.entries.push(entry)
 state.last=entry.id
 input.value=''
 input.oninput()
 save()
 show(today())
 chat()
}
show(today())
chat()

async function loadArchive(){
 if(location.protocol==='file:')return
 if(document.body.classList.contains('telegramMiniApp')){
  const webApp=window.Telegram?.WebApp
  webApp?.ready()
  const login=await fetch('/telegram/session',{
   method:'POST',headers:{'X-Telegram-Init-Data':webApp?.initData||''}
  })
  if(!login.ok){
   $('#journal').textContent='Open Journal from your paired Telegram account.'
   return
  }
 }
 const response=await fetch('/archive/index.json')
 if(!response.ok)return
 const archive=await response.json()
 const telegramResponse=await fetch('/telegram/index.json').catch(()=>null)
 if(telegramResponse?.ok){
  const inbox=await telegramResponse.json()
  if(inbox.enabled){
   archive.enabled=true
   archive.entries.push(...inbox.entries)
  }
 }
 if(!archive.enabled)return
 archiveEntries=archive.entries
 $('#archiveBar').hidden=false
 $('#archiveCount').textContent=archive.entries.length+' archived'
 $('#archiveJump').onclick=()=>{
  const dates=[...new Set(entries().filter(entry=>typeof entry.id==='string').map(entry=>entry.day))].sort().reverse()
  modal.innerHTML='<h2>Browse archive</h2><p id="archiveHelp"></p><label for="archiveDate">Recording date</label><select id="archiveDate"></select><button class="primary" id="archiveGo">Open date</button><button id="archiveCancel">Cancel</button>'
  const skipped=archive.skippedDays
  const fallback=archive.modifiedDates
  const missing=archive.missingMedia
  $('#archiveHelp').textContent=[
   skipped&&skipped+' dates with multiple recordings skipped.',
   fallback&&fallback+' recordings use file modified dates.',
   missing&&missing+' Telegram audio files were unavailable.',
   dates.length===0&&'There are no archived dates to open.',
  ].filter(Boolean).join(' ')
  const select=$('#archiveDate')
  for(const day of dates)select.add(new Option(full(day),day))
  $('#archiveGo').disabled=select.disabled=dates.length===0
  $('#archiveGo').onclick=()=>{
   modal.close()
   show(select.value,true)
  }
  $('#archiveCancel').onclick=()=>modal.close()
  modal.showModal()
 }
 show(selected,$('#journal').classList.contains('detail'))
}
loadArchive().catch(()=>toast('Unable to load the recording archive'))

// Draw a repeatable misty ridgeline at the viewport's pixel density.
function landscape(){
 const canvas=$('#landscape'),w=canvas.clientWidth,h=canvas.clientHeight
 const scale=Math.min(devicePixelRatio,2)
 canvas.width=w*scale
 canvas.height=h*scale
 const ctx=canvas.getContext('2d')
 ctx.scale(scale,scale)
 let seed=123
 const rand=()=> (seed=seed*16807%2147483647)/2147483647
 const sun=w*.67
 ctx.fillStyle='#e4c899'
 ctx.beginPath()
 ctx.arc(sun,54,25,0,7)
 ctx.fill()
 const colors=['#dbded0','#c2cdbf','#a6b9a8','#7c9985']
 colors.forEach((color,j)=>{
  ctx.fillStyle=color
  let noise=0
  for(let x=0;x<w;x++){
   noise=noise*.92+rand()*1.8-.9
   const t=x/w
   const y=75+j*24+34*Math.sin(t*5.4+.1)+14*Math.sin(t*18+j*2)+5*Math.cos(t*38+j)+noise
   ctx.fillRect(x,y,1,h-y)
   if(j<2||rand()>.22)continue
   const size=(j===3?60:23)*(.2+rand()**2)
   const top=y-size+4
   ctx.fillRect(x,top,1,size)
   for(let k=1;k<size;k+=1.4){
    const r=k*(.06+.15*rand())
    ctx.beginPath()
    ctx.moveTo(x,top+k-4)
    ctx.lineTo(x-r,top+k+2)
    ctx.lineTo(x+r,top+k+2)
    ctx.fill()
   }
  }
 })
 ctx.strokeStyle='#617269'
 for(const [x,y,s] of [[sun-77,35,7],[sun-55,25,5],[sun-47,41,4]]){
  ctx.beginPath()
  ctx.moveTo(x-s,y-2)
  ctx.quadraticCurveTo(x-2,y-2,x,y+2)
  ctx.quadraticCurveTo(x+2,y-3,x+s,y-4)
  ctx.stroke()
 }
}
landscape()
window.addEventListener('resize',landscape)

