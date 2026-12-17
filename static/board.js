'use strict';
const $=q=>document.querySelector(q);
const bedLabel=value=>({King:'King bed',Queen:'Queen bed',Twin:'Two single beds'})[value]||value;
let board=null, busy=false, highlighted=null, toastTimer;
function toast(value){const message=$('#action-toast');clearTimeout(toastTimer);message.textContent=value;message.classList.add('shown');toastTimer=setTimeout(()=>{message.classList.remove('shown');message.textContent=''},3800)}
const startingHash=new URLSearchParams(location.hash.slice(1));
const publicBoard=new URLSearchParams(location.search).get('practice')!=='1';
let shiftKey=startingHash.get('shift'), versions='', polling=false, boardTag=null, actionEpoch=0;
function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function btn(text,fn,cls){const n=el('button',text,cls);n.type='button';n.addEventListener('click',fn);return n}
function group(...nodes){const n=el('div',null,'actions');n.append(...nodes);return n}
function field(name,c){const l=el('label',name,'field');l.append(c);return l}
function select(rows,value){const n=el('select');for(const [key,label] of rows){const o=el('option',label);o.value=key;n.append(o)}if(value!=null)n.value=value;return n}
async function request(path,body,conditional=false){let r;try{const headers=shiftKey?{'X-Turnover-Shift':shiftKey}:(publicBoard?{'X-Turnover-Board':'shared'}:{});if(body!=null)headers['Content-Type']='application/json';if(conditional&&boardTag)headers['If-None-Match']=boardTag;r=await fetch(path,body==null?{headers}:{method:'POST',headers,body:JSON.stringify(body)})}catch{throw Error('Could not connect. Check your connection and try again.')}if(r.status===304&&conditional)return null;if(r.ok&&path==='/api/board')boardTag=r.headers.get('ETag');let b;try{b=await r.json()}catch{throw Error('The server returned an unexpected response.')}if(!r.ok)throw Error(b.error||'Could not finish this action.');return b}
function notice(where,text,error){let n=where.querySelector('.notice');if(!n){n=el('p',null,'notice');n.setAttribute('role','status');where.append(n)}n.hidden=!text;n.classList.toggle('error',!!error);n.textContent=text}
const status={dirty:'Needs cleaning',ready:'Ready',occupied:'Occupied'};
const pending=()=>board.messages.filter(m=>m.status==='review');
const tasks=n=>board.tasks.filter(t=>t.room===n&&!t.done);

let roomFilter=window.matchMedia('(min-width: 900px)').matches?'all':'dirty';
function applyRoomFilter(animate=false){
  const content=$('#content');
  content.dataset.filter=roomFilter;
  document.querySelectorAll('[data-room-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.roomFilter===roomFilter)));
  content.querySelectorAll('.lane').forEach(lane=>{
    lane.hidden=roomFilter!=='all'&&!lane.classList.contains(roomFilter);
  });
  const visible=content.querySelector('.room-groups');
  if(animate&&visible&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    visible.animate([{opacity:.5,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'cubic-bezier(.22,.61,.36,1)'});
}
document.querySelectorAll('[data-room-filter]').forEach(button=>button.addEventListener('click',()=>{
  if(roomFilter!==button.dataset.roomFilter){roomFilter=button.dataset.roomFilter;applyRoomFilter(true);}
}));

function render(){
  const active=document.activeElement?.id;
  const grid=el('div',null,'room-groups');
  for(const key of ['dirty','occupied','ready']){
    const rooms=board.rooms.filter(r=>r.status===key).sort((a,b)=>Number(b.arrival===board.today)-Number(a.arrival===board.today)||a.number-b.number);
    const section=el('section',null,'lane '+key), heading=el('div',null,'lane-head'), h=el('h2',status[key]), count=el('span',rooms.length,'count');
    h.id='group-'+key; section.setAttribute('aria-labelledby',h.id);
    const label=el('div',null,'lane-title');label.append(el('span',null,'metric-dot '+key),h,el('span',{dirty:'Turnover queue',occupied:'Guests in house',ready:'Clean and waiting for the next guest'}[key],'lane-caption'));
    heading.append(label,count);section.append(heading);
    if(!rooms.length)section.append(el('p','No '+status[key].toLowerCase()+' rooms.','help empty'));
    for(const r of rooms){
      const clean=tasks(r.number).find(t=>t.kind==='cleaning');
      const reviewCount=board.messages.filter(m=>m.room===r.number&&m.status==='review').length;
      const guestTasks=tasks(r.number).filter(t=>t.kind!=='cleaning');
      const priority=r.status==='dirty'&&r.arrival===board.today;
      const action=r.status==='dirty'?(clean?.assignee?'Open task':'Assign'):r.status==='occupied'?'Manage':'Check in';
      const main=el('span',null,'room-data'), title=el('span',null,'room-name');
      const headline=r.status==='dirty'?(clean?.assignee||'Unassigned'):r.status==='occupied'?(r.guest||'Checked in'):'Ready for arrival';
      title.append(el('strong',headline));
      if(priority)title.append(el('span','Arrival today','arrival'));
      const subtitle=r.status==='dirty'?clean?.assignee||'Unassigned':r.guest||'Available';
      main.append(title,el('span',bedLabel(r.category),'room-meta'));
      if(guestTasks.length||reviewCount)main.append(el('span',reviewCount?reviewCount+' to review':guestTasks.length+' guest '+(guestTasks.length===1?'item':'items'),'room-note'));
      const b=btn('',()=>room(r.number),'room'+(priority?' priority':''));b.id='room-'+r.number;
      const number=el('span',r.number,'room-number');number.setAttribute('aria-hidden','true');
      const cta=el('span',action,'room-action'), svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.65');svg.setAttribute('aria-hidden','true');
      const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','m6 4 4 4-4 4');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
      svg.append(path);cta.append(svg);b.append(number,main,cta);
      b.setAttribute('aria-label',[action+' room '+r.number,status[key],bedLabel(r.category),subtitle,priority?'Arrival today':'',reviewCount?reviewCount+' to review':''].filter(Boolean).join(', '));
      if(highlighted===r.number)b.classList.add('updated');
      section.append(b);
    }
    grid.append(section);
  }
  $('#content').replaceChildren(grid);
  $('.room-links').hidden=false;
  applyRoomFilter();
  drawBuilding();
  const totals={dirty:0,occupied:0,ready:0};
  for(const r of board.rooms)totals[r.status]++;
  for(const [key,value] of Object.entries(totals))$('#count-'+key).textContent=value;
  $('#room-total').textContent=board.rooms.length+' rooms';
  const date = new Date(board.today+'T12:00:00Z');
  if(Number.isFinite(date.valueOf()))$('#shift-date').textContent=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(date);


  const waiting=pending().length, itemsByMessage=new Map();
  for(const item of board.tasks){
    if(item.message_id==null)continue;
    if(!itemsByMessage.has(item.message_id))itemsByMessage.set(item.message_id,[]);
    itemsByMessage.get(item.message_id).push(item);
  }
  const order=(a,b)=>Number(b.status==='review')-Number(a.status==='review')||a.id-b.id;
  const current=[], past=[];
  for(const m of board.messages){
    const items=itemsByMessage.get(m.id)||[];
    const isOpen=m.status==='review'||(m.status==='filed'&&items.some(t=>!t.done));
    (isOpen?current:past).push(m);
  }
  current.sort(order);past.sort((a,b)=>b.id-a.id);
  $('#inbox-summary').textContent=waiting
    ?waiting+(waiting===1?' needs staff review':' need staff review')+(current.length>waiting?' · '+(current.length-waiting)+' filed':'')
    :current.length?current.length+(current.length===1?' filed request':' filed requests')
    :board.rooms.some(r=>r.status==='occupied')?'No open requests. Use Log request to try a sample.':'No occupied rooms can receive requests right now.';
  function row(m){
    const line=el('article',null,'message'+(m.status==='review'?' review-needed':'')), text=el('div',null,'message-copy');
    const labels={review:'Needs review',filed:'Filed',dismissed:'Dismissed',archived:'Archived',completed:'Completed'};
    text.append(el('span','Room '+m.room+' · '+(labels[m.status]||m.status),'message-label'),el('p',m.original));
    const filed=itemsByMessage.get(m.id)||[];
    const owner=filed.find(t=>t.assignee)?.assignee;if(owner)text.append(el('p','Claimed by '+owner,'help'));
    if(filed.length){const list=el('ul',null,'message-results');for(const item of filed)list.append(el('li',item.label));text.append(list)}
    const pendingReview=m.status==='review', outstanding=m.status==='filed'&&filed.some(t=>!t.done);
    const name=pendingReview?'Review':outstanding?'Manage request':'View record';
    const control=btn(name,()=>pendingReview?review(m.id):outstanding?room(m.room,m.id):requestRecord(m.id),'secondary');
    control.id='message-'+m.id;
    control.setAttribute('aria-label',(pendingReview?'Review guest message for room ':outstanding?'Manage guest request for room ':'View request record for room ')+m.room);
    line.append(text,control);return line;
  }
  const inbox=$('#messages'),expanded=inbox.querySelector('details')?.open||false;
  const preview=el('div',null,'message-list');
  preview.append(...current.slice(0,2).map(row));
  if(current.length>2){
    const more=el('details',null,'inbox-more');more.open=expanded;const summary=el('summary','View '+(current.length-2)+' more open '+(current.length===3?'request':'requests'));summary.id='inbox-more-toggle';
    more.append(summary,...current.slice(2).map(row));preview.append(more);
  }
  inbox.replaceChildren(preview);
  $('#history').hidden=!past.length;$('#history-toggle').textContent='Request history ('+past.length+')';
  $('#history-rows').replaceChildren(...past.map(row));
  const occupied=board.rooms.filter(r=>r.status==='occupied');
  $('#guest').disabled=!occupied.length;
  const roomChoice=$('#guest-room');
  if(roomChoice){
    const selected=roomChoice.value, form=roomChoice.form;
    roomChoice.replaceChildren(...select(occupied.map(r=>[r.number,'Room '+r.number])).options);
    roomChoice.value=selected;
    form.querySelector('[type=submit]').disabled=!roomChoice.value;
    if(!roomChoice.value)notice($('#drawer'),occupied.length?'That room is no longer occupied. Choose another room before sending.':'No occupied rooms can receive requests right now.',true);
  }
  if(active&&document.activeElement===document.body)document.getElementById(active)?.focus({preventScroll:true});
  highlighted=null;
}
async function load(){
  if(busy)return;busy=true;$('#content').setAttribute('aria-busy','true');
  try{board=await request('/api/board');versions=JSON.stringify(board);$('#guest').disabled=false;notice($('main'),'');render()}
  catch(e){notice($('main'),e.message,true);if(!board)$('#content').replaceChildren(btn('Could not load rooms. Try again',load))}
  finally{busy=false;$('#content').setAttribute('aria-busy','false')}
}
function drawer(title){const d=$('#dialog'),p=$('#drawer'),h=el('div',null,'dialog-head'),label=el('h2',title),x=btn('×',()=>d.close());label.id='dialog-title';x.setAttribute('aria-label','Close');h.append(label,x);p.replaceChildren(h);if(!d.open)d.showModal();return p}
function requestRecord(id){
  const m=board.messages.find(x=>x.id===id);if(!m)return;
  const p=drawer('Room '+m.room+' · Request record');
  const state=m.status==='completed'?'Completed':m.status==='archived'?'Archived at checkout':m.status==='dismissed'?'Dismissed':'Filed';
  p.append(el('h3',state),el('p',m.original,'request'));
  if(m.status==='archived')p.append(el('p','The stay ended before this request was completed.','help'));
  const items=board.tasks.filter(t=>t.message_id===id);
  if(items.length){
    const list=el('ul',null,'notes');
    for(const item of items)list.append(el('li',item.label+(item.assignee?' · '+item.assignee:'')));
    p.append(list);
  }
}
function showGuestReceipt(where,receipt){
  const m=board.messages.find(x=>x.id===receipt.id);if(!m)return;
  const archived=receipt.status==='archived'||receipt.status==='dismissed';
  const label=receipt.status==='filed'?'Filed':receipt.status==='review'?'Needs staff review':archived?'Archived':'Saved';
  const card=el('section',null,'guest-receipt'+(receipt.status==='review'?' receipt-review':''));
  const title=el('h3','Room '+m.room+' · '+label);title.tabIndex=-1;
  card.append(title);
  if(receipt.status==='filed'){
    const items=board.tasks.filter(t=>t.message_id===m.id);const list=el('ul');
    for(const item of items)list.append(el('li',item.label));card.append(list);
  }else{
    card.append(el('p',archived?'The original is saved in Request history.':'The original message is saved. Staff can review it in Guest requests.'));
  }
  const open=btn(archived?'View request history':'View guest requests',()=>{
    const details=archived?$('#history details'):document.getElementById('message-'+m.id)?.closest('details');
    if(details)details.open=true;
    $('#dialog').close();requestAnimationFrame(()=>{
      const target=document.getElementById('message-'+m.id)||$('#guest');
      target.focus({preventScroll:true});target.scrollIntoView({block:'center'});
    });
  },'secondary');
  card.setAttribute('aria-label','Guest request saved');
  if(receipt.status==='filed')card.append(group(btn('Manage this request',()=>room(m.room,m.id),'primary'),open));
  else card.append(open);
  where.querySelector('.dialog-head')?.after(card);title.focus({preventScroll:true});card.scrollIntoView({block:'nearest'});
}
async function save(path,body,finish){
  if(busy)return;busy=true;actionEpoch++;
  const p=$('#drawer'),controls=[...p.querySelectorAll('button,select,textarea')].map(x=>[x,x.disabled]);
  controls.forEach(([x])=>x.disabled=true);
  notice(p,path.endsWith('/requests')?'Sending request…':'Saving…');
  try{
    const result=await request(path,body);const receipt=result.submitted_message||null;
    delete result.submitted_message;board=result;versions=JSON.stringify(board);boardTag=null;
    const change=path.match(/^\/api\/rooms\/(\d+)\/(checkin|checkout|assign|clean|reclean)$/);
    if(change){
      highlighted=Number(change[1]);
      const destination=board.rooms.find(room=>room.number===highlighted)?.status;
      if(destination&&roomFilter!=='all')roomFilter=destination;
    }
    render();if($('#dialog').open)finish(receipt);
    const feedback=change?{checkin:'Room '+change[1]+' is now occupied.',reclean:'Room '+change[1]+' was sent back for cleaning.',checkout:'Room '+change[1]+' added to the cleaning queue.',assign:body.cleaner+' assigned to room '+change[1]+'.',clean:'Room '+change[1]+' is ready.'}[change[2]]:receipt?(receipt.status==='filed'?'Request saved. Extracted work appears on the room and in Guest requests.':receipt.status==='review'?'Request saved and sent to staff review.':receipt.status==='archived'?'Guest checked out while the request was being processed. The message is in Request history.':'Request saved. Staff have reviewed it.'):path.endsWith('/claim')?'Request claimed by '+body.assignee+'.':path.endsWith('/complete')?'Request completed. The original and work are in Request history.':'Saved.';
    if($('#dialog').open){if(receipt)showGuestReceipt($('#drawer'),receipt);else notice($('#drawer'),feedback);}else toast(feedback);
  }
  catch(e){notice($('#dialog').open?p:$('main'),e.message,true)}
  finally{busy=false;controls.forEach(([x,wasDisabled])=>x.disabled=wasDisabled)}
}
function room(number,requestId){
  const r=board.rooms.find(r=>r.number===number),p=drawer('Room '+number),base='/api/rooms/'+number;
  const brief=el('div',null,'room-brief');
  brief.append(el('span',status[r.status],'room-state '+r.status));
  brief.append(el('p',[bedLabel(r.category),r.guest,r.arrival===board.today?'Guest arrives today':null].filter(Boolean).join(' · '),'help'));
  p.append(brief);
  const go=(op,data={})=>save(base+'/'+op,data,()=>room(number));
  const work=el('section',null,'work-step');
  if(r.status==='occupied'){
    work.append(el('h3','Checkout'),el('p','Checkout moves this room to Needs cleaning and opens one cleaning task.','help'),group(btn('Check guest out',()=>go('checkout'),'primary')));
  }else if(r.status==='dirty'){
    const assigned=tasks(number).find(t=>t.kind==='cleaning')?.assignee;
    work.append(el('h3','Turnover cleaning'),el('p',assigned?'Assigned to '+assigned+'. Mark the room cleaned when the work is done.':'Choose a cleaner to put the turnover task on their list.','help'));
    const chosen=select([['','Choose a cleaner'],...board.cleaners.map(x=>[x,x])],assigned||'');
    const assign=btn(assigned?'Reassign cleaner':'Assign cleaner',()=>go('assign',{cleaner:chosen.value}),assigned?'secondary':'primary');
    const validate=()=>{assign.disabled=!chosen.value||chosen.value===assigned};
    chosen.addEventListener('change',validate); validate();
    if(assigned){
      work.append(group(btn('Mark cleaned',()=>go('clean'),'primary')));
      const change=el('details',null,'reassign');change.append(el('summary','Change cleaner'),field('Cleaner',chosen),group(assign));work.append(change);
    }else{
      const clean=btn('Mark cleaned',()=>go('clean'),'secondary');
      work.append(field('Cleaner',chosen),group(assign,clean));
    }
  }else{
    work.append(el('h3','Ready for arrival'),el('p','Clean and waiting for the next guest.','help'));
    const checkin=el('details',null,'reassign'), guestName=el('input');
    checkin.open=true;
    guestName.type='text';guestName.maxLength=60;guestName.autocomplete='off';guestName.placeholder='Sample guest';
    checkin.append(el('summary','Check in a guest'),el('p','Leave the name blank to use a sample guest.','help'),
      field('Sample guest name',guestName),group(btn('Confirm check-in',()=>go('checkin',{guest:guestName.value}),'primary')));
    const reclean=el('details',null,'reassign');
    reclean.append(el('summary','Send back to cleaning'),el('p','Open a cleaning task without checking in a guest.','help'),
      group(btn('Confirm cleaning task',()=>go('reclean'),'secondary')));
    work.append(checkin,reclean);
  }
  p.append(work);
  if(r.status!=='occupied'){p.append(el('p','Only occupied rooms can receive guest requests.','help'));return;}
  p.append(el('h3','Guest requests & notes'));
  const ns=tasks(number).filter(t=>t.kind!=='cleaning');
  if(ns.length){
    for(const m of board.messages.filter(m=>m.room===number&&m.status==='filed')){
      const items=ns.filter(t=>t.message_id===m.id);if(!items.length)continue;
      const card=el('section',null,'work-step'),heading=el('h3','Guest request');heading.tabIndex=-1;
      const list=el('ul',null,'notes'),owner=items.find(t=>t.assignee)?.assignee;
      for(const n of items){const li=el('li',n.label);li.append(el('small',n.kind==='other'?'Staff note':n.kind));list.append(li)}
      card.append(heading,list);
      const endpoint='/api/requests/'+m.id;
      if(owner){
        card.append(el('p','Claimed by '+owner,'help'),group(btn('Complete request',()=>save(endpoint+'/complete',{},()=>room(number)),'secondary')));
      }else{
        const who=select([['','Choose a staff member'],...board.cleaners.map(n=>[n,n])],'');
        const claim=btn('Claim request',()=>save(endpoint+'/claim',{assignee:who.value},()=>room(number,m.id)),'primary');
        who.addEventListener('change',()=>{claim.disabled=!who.value});claim.disabled=true;
        card.append(el('p','Claim the request, then mark it complete after the work is done.','help'),field('Staff member',who),group(claim));
      }
      p.append(card);
      if(requestId===m.id)requestAnimationFrame(()=>{heading.focus({preventScroll:true});card.scrollIntoView({block:'nearest'})});
    }
  }else p.append(el('p','No open guest requests.','help'));
  for(const m of pending().filter(m=>m.room===number))p.append(group(btn('Review guest message',()=>review(m.id))));
  p.append(group(btn('Guest request',()=>guest(number))));
}
function guest(number){
  if(!board)return;
  const occupied=board.rooms.filter(r=>r.status==='occupied');
  if(!occupied.length)return;
  const p=drawer('Log guest request'),form=el('form'),n=select(occupied.map(r=>[r.number,'Room '+r.number]),occupied.some(r=>r.number===number)?number:occupied[0].number),a=el('textarea'),go=btn('Send request',()=>{},'primary');
  n.id='guest-room';n.required=true;
  n.addEventListener('change',()=>{go.disabled=!n.value;notice(p,'')});
  a.rows=4;a.maxLength=600;a.required=true;a.placeholder='Could I have extra towels? Please skip cleaning today.';go.type='submit';
  form.append(field('Room',n),field('Guest message',a),group(go));
  form.addEventListener('submit',ev=>{ev.preventDefault();save('/api/rooms/'+n.value+'/requests',{message:a.value},()=>room(Number(n.value)))});
  p.append(el('p','Choose an occupied room and enter the guest’s words. This demo simulates the guest message here; it is not a separate guest portal.','help'),form);
}
function review(id){
  const m=board.messages.find(x=>x.id===id),p=drawer('Review room '+m.room),a=el('textarea');
  a.rows=3;a.maxLength=300;a.placeholder='What should staff do for this room?';
  const go=action=>save('/api/requests/'+id+'/review',{action,note:a.value},()=>room(m.room));
  p.append(el('p',m.original,'request'),el('p',m.reason,'help'),field('Staff note',a),group(btn('Record note',()=>go('record'),'primary'),btn('Dismiss',()=>go('dismiss'))));
}
async function syncShift(){
  if((!publicBoard&&!shiftKey)||busy||polling||document.hidden)return;
  polling=true;const token=shiftKey, epoch=actionEpoch;
  try{
    const data=await request('/api/board',undefined,true);if(!data)return;if(busy||token!==shiftKey||epoch!==actionEpoch){boardTag=null;return}const v=JSON.stringify(data);
    if(!busy&&token===shiftKey&&v!==versions){board=data;versions=v;render();notice($('main'),'')}
  }catch(e){if(!busy&&token===shiftKey)notice($('main'),e.message,true)}
  finally{polling=false}
}

document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncShift()});
setTimeout(function tick(){syncShift().finally(()=>setTimeout(tick,8500+Math.random()*3500));},2200);
$('#guest').onclick=()=>guest();
$('#board-mode').textContent=shiftKey?'Shared shift':publicBoard?'Shared demo':'Practice board';
const options = new URLSearchParams(location.search);
const legacyBuilding = /^\/hotel\/?$/.test(location.pathname);
if(legacyBuilding){
 const url=new URL(location.href);url.pathname='/';url.searchParams.set('view','building');
 history.replaceState(history.state,'',url);
}
const buildingTargets=new Map();
function drawBuilding(){
 if(!board || $('#building').hidden)return;
 const overlay=$('#building-targets');
 for(const r of board.rooms){
  let b=buildingTargets.get(r.number);
  if(!b){
   b=btn('',()=>room(r.number),'building-window');
   b.dataset.room=r.number;b.id='building-room-'+r.number;
   const plaque=el('span',null,'building-number'), dot=el('i',null,'metric-dot');
   dot.setAttribute('aria-hidden','true');plaque.append(dot,el('span',r.number));b.append(plaque);
   overlay.append(b);buildingTargets.set(r.number,b);
  }
  b.className='building-window '+r.status;
  b.setAttribute('aria-label','Room '+r.number+', '+status[r.status]);
 }
}
function loadPicture(id){
 const picture=$(id);
 for(const s of picture.querySelectorAll('[data-srcset]'))if(!s.getAttribute('srcset'))s.setAttribute('srcset',s.dataset.srcset);
 const img=picture.querySelector('img');
 if(!img.getAttribute('src'))img.src=img.dataset.src;
 return img;
}
function selectView(view){
 const isBuilding=view==='building';
 $('#building').hidden=!isBuilding;
 $('#room-list').hidden=isBuilding;
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 if(isBuilding){loadPicture('#building-day');drawBuilding()}
}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>selectView(b.dataset.view)));
$('#light-toggle').addEventListener('click',async()=>{
 const scene=$('#building-scene'), button=$('#light-toggle'), message=$('#lighting-note');
 if(scene.dataset.light==='night'){scene.dataset.light='day';button.textContent='Night view';return;}
 button.disabled=true;
 try{
  await loadPicture('#building-night').decode();
  scene.dataset.light='night';button.textContent='Day view';message.hidden=true;
 }catch{
  const picture=$('#building-night');
  for(const s of picture.querySelectorAll('[srcset]'))s.removeAttribute('srcset');
  picture.querySelector('img').removeAttribute('src');
  message.textContent='Night view could not load. Try again.';message.hidden=false;
 }finally{button.disabled=false}
});
if(legacyBuilding || options.get('view')==='building')selectView('building');
load().then(()=>{
 const selectedRoom=options.get('room');
 if(/^\d{3}$/.test(selectedRoom||'')&&board?.rooms.some(r=>r.number===Number(selectedRoom)))room(Number(selectedRoom));
});
