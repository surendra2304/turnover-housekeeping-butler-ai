'use strict';
const $=s=>document.querySelector(s);
const statuses={occupied:'Occupied',dirty:'Needs cleaning',ready:'Ready'};
const params=new URLSearchParams(location.search), hash=new URLSearchParams(location.hash.slice(1));
const practice=params.get('practice')==='1', shift=hash.get('shift');
const headers=shift?{'X-Turnover-Shift':shift}:practice?{}:{'X-Turnover-Board':'shared'};
let data=null, selected=null, light=false, etag='', loading=false;
const windows=new Map();
function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function boardUrl(room){
  const url=new URL('/',location.href);
  if(practice)url.searchParams.set('practice','1');
  if(room)url.searchParams.set('room',String(room));
  if(shift)url.hash=new URLSearchParams({shift}).toString();
  return url.pathname+url.search+url.hash;
}
$('#board-link').href=boardUrl();
function openRoom(number){
  selected=number;renderDetail();
  const d=$('#room-detail');
  if(!d.open)d.showModal();
}
$('#close').onclick=()=>$('#room-detail').close();
$('#room-detail').addEventListener('close',()=>{selected=null});
$('#light').onclick=()=>{
  light=!light;
  $('#scene').dataset.light=$('#property').dataset.light=light?'evening':'day';
  $('#light').setAttribute('aria-pressed',String(light));
  $('#light').lastChild.nodeValue=light?' Daylight view':' Evening view';
};
const full=$('#fullscreen'), property=$('#property');
if(document.fullscreenEnabled&&property.requestFullscreen){
  full.hidden=false;
  full.addEventListener('click',async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await property.requestFullscreen()}
    catch{full.hidden=true}
  });
  document.addEventListener('fullscreenchange',()=>{
    const label=document.fullscreenElement?'Exit full screen':'Enter full screen';
    full.setAttribute('aria-label',label);full.title=label;
  });
}
function renderDetail(){
  const room=data?.rooms.find(x=>x.number===selected);
  if(!room)return;
  $('#detail-title').textContent='Room '+room.number;
  const open=data.tasks.filter(t=>t.room===room.number&&!t.done),clean=open.find(t=>t.kind==='cleaning');
  const review=data.messages.filter(m=>m.room===room.number&&m.status==='review').length;
  const state=node('span',statuses[room.status],'detail-state '+room.status);
  const body=$('#detail-body');
  const beds={King:'King bed',Queen:'Queen bed',Twin:'Two single beds'};
  body.replaceChildren(state,node('p',(beds[room.category]||room.category)+(room.arrival===data.today?' · Arrival today':''),'detail-line'));
  if(room.guest)body.append(node('p','Guest: '+room.guest,'detail-line'));
  body.append(node('p',clean?(clean.assignee?'Assigned cleaner: '+clean.assignee:'Assigned cleaner: Unassigned'):'No open cleaning assignment.','detail-line'));
  const section=node('section',null,'task-section');section.append(node('h3','Open work'));
  if(open.length){
    const list=node('ul');
    for(const t of open){
      const label=(t.kind==='cleaning'?'Turnover cleaning':t.label)+(t.assignee?' · '+t.assignee:'');
      list.append(node('li',label));
    }
    section.append(list);
  }else section.append(node('p','No open work for this room.','detail-line'));
  if(review)section.append(node('p',review+' guest '+(review===1?'message needs':'messages need')+' review.','detail-line'));
  body.append(section);
  $('#edit-link').href=boardUrl(room.number);
}
function render(){
 const ordered=[...data.rooms].sort((a,b)=>a.number-b.number);
 for(const r of ordered){
   let b=windows.get(r.number);
   if(!b){
     b=node('button',null,'window');b.type='button';b.dataset.room=r.number;
     const pane=node('span',null,'pane');pane.setAttribute('aria-hidden','true');
     const plaque=node('span',null,'number'),dot=node('i',null,'indicator');dot.setAttribute('aria-hidden','true');
     plaque.append(dot,node('span',r.number));b.append(pane,plaque);
     b.addEventListener('click',()=>openRoom(r.number));
     (r.number>=200?$('#upper'):$('#lower')).append(b);windows.set(r.number,b);
   }
   const work=data.tasks.filter(t=>t.room===r.number&&!t.done);
   const clean=work.find(t=>t.kind==='cleaning');
   const changed=b.dataset.state&&(b.dataset.state!==r.status||b.dataset.cleaner!==(clean?.assignee||''));
   if(changed){b.classList.remove('changed');requestAnimationFrame(()=>b.classList.add('changed'))}
   for(const s of Object.keys(statuses))b.classList.toggle(s,r.status===s);
   b.dataset.state=r.status;b.dataset.cleaner=clean?.assignee||'';
   b.setAttribute('aria-label',['Room '+r.number,statuses[r.status],clean?.assignee?'Cleaner '+clean.assignee:clean?'Unassigned':null].filter(Boolean).join(', '));
 }
 if(selected!=null)renderDetail();
}
async function refresh(){
 if(loading)return;loading=true;
 try{
   const req=etag?{...headers,'If-None-Match':etag}:headers;
   const response=await fetch('/api/board',{headers:req,signal:AbortSignal.timeout(14000)});
   if(response.status!==304){
     if(!response.ok)throw Error(response.status===404&&shift?'This practice link has expired. Open the staff board to start again.':'Could not load hotel rooms.');
     data=await response.json();etag=response.headers.get('ETag')||'';render();
   }
   $('#connection').textContent=data.rooms.length+' rooms · '+(practice||shift?'Practice board':'Shared staff board');
   $('#retry').hidden=true;
 }catch(e){
   $('#connection').textContent=data?'Connection interrupted. Showing the last room data.':(e.message==='This practice link has expired. Open the staff board to start again.'?e.message:'Could not load rooms. Check your connection and try again.');
   $('#retry').hidden=false;
 }finally{loading=false}
}
$('#retry').onclick=refresh;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
refresh();
setInterval(()=>{if(!document.hidden)refresh()},9500);

