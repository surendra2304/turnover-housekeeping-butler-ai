'use strict';
const $=q=>document.querySelector(q);
let board=null, view='today', busy=false, filter='all', inboxFilter='all', highlighted=null, toastTimer;
function toast(value){const message=$('#action-toast');clearTimeout(toastTimer);message.textContent=value;message.classList.add('shown');toastTimer=setTimeout(()=>{message.classList.remove('shown');message.textContent=''},3800)}
const startingHash=new URLSearchParams(location.hash.slice(1));
const publicBoard=new URLSearchParams(location.search).get('practice')!=='1';
let shiftKey=startingHash.get('shift'), versions='', polling=false, boardTag=null;
function activeView(){
  const param=new URLSearchParams(location.hash.slice(1)).get('view');
  return location.hash==='#guest-inbox'||param==='inbox'?'review':location.hash==='#room-board'||param==='rooms'?'rooms':'today';
}
function inviteUrl(token,next='today'){const u=new URL(location.href);u.hash=new URLSearchParams({shift:token,view:next==='review'?'inbox':next}).toString();return u.href}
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
function switchView(next){
  view=next;
  const hash=shiftKey?new URL(inviteUrl(shiftKey,next)).hash:({review:'#guest-inbox',rooms:'#room-board',today:'#today'}[next]);
  if(location.hash!==hash)history.pushState(null,'',hash);
  if(board)render();
  window.scrollTo({top:0,behavior:'instant'});
}
function setFilter(key,id){
  filter=key;
  render();
  document.getElementById(id)?.focus();
}
function renderShift(){
  const target=$('#overview');
  const rooms=board.rooms, todayRooms=rooms.filter(r=>r.arrival===board.today);
  const order=xs=>[...xs].sort((a,b)=>Number(b.arrival===board.today)-Number(a.arrival===board.today)||a.number-b.number);
  const queue=order(rooms.filter(r=>r.status==='dirty'));
  const choice=(key)=>{filter=key;$('#room-search').value='';switchView('rooms');$('#tab-'+key)?.focus({preventScroll:true})};
  const glance=el('div',null,'glance');
  for(const [key,label,n,handler] of [
    ['dirty','To clean',queue.length,()=>choice('dirty')],
    ['ready','Ready',rooms.filter(r=>r.status==='ready').length,()=>choice('ready')],
    ['occupied','Occupied',rooms.filter(r=>r.status==='occupied').length,()=>choice('occupied')]
  ]){
    const metric=btn('',handler,'metric '+key);
    metric.append(el('span',null,'status-dot'),el('span',label,'metric-label'),el('strong',n),el('span',null,'room-arrow'));
    glance.append(metric);
  }
  const area=el('div',null,'shift-wrap'), panel=el('section',null,'queue');
  const heading=el('div',null,'queue-heading'), intro=el('div');
  intro.append(el('h2','Cleaning queue'));
  heading.append(intro,el('span',queue.length+' waiting','pill queue-count'));
  panel.append(heading);
  const previousRoom=target.querySelector('.featured-room')?.dataset.room;
  if(queue.length){
    const r=queue[0], cleaner=tasks(r.number).find(t=>t.kind==='cleaning')?.assignee;
    const featured=el('div',null,'featured-room'), index=el('div',null,'featured-index');
    featured.dataset.room=r.number;
    if(previousRoom&&previousRoom!==String(r.number))featured.classList.add('feature-changed');
    index.append(el('span','ROOM'),el('strong',r.number));
    const detail=el('div',null,'featured-detail');
    detail.append(el('span',r.arrival===board.today?'Guest arrives today':'Next in queue','featured-note'),el('strong',r.category),el('span',cleaner||'Unassigned','featured-cleaner'));
    const primary=btn(cleaner?'Open':'Assign',()=>room(r.number),'feature-action');
    primary.setAttribute('aria-label',(cleaner?'Open room ':'Assign cleaner for room ')+r.number);
    featured.append(index,detail,primary);panel.append(featured);
  }
  const list=el('ol',null,'queue-list');
  for(const r of queue.slice(1)){
    const cleaner=tasks(r.number).find(t=>t.kind==='cleaning')?.assignee;
    const arrival=r.arrival===board.today, li=el('li',null,arrival?'priority-row':null);
    const meta=el('div',null,'queue-room'), title=el('div',null,'queue-title');
    title.append(el('strong',r.category));
    if(arrival)title.append(el('span','Due today','tag'));
    meta.append(title,el('span',cleaner||'Unassigned','queue-assignee'));
    const control=btn(cleaner?'Open':'Assign',()=>room(r.number),'queue-action'+(arrival?' queue-priority':''));
    control.setAttribute('aria-label',(cleaner?'Open room ':'Assign cleaner for room ')+r.number);
    const key=el('span',r.number,'room-key');key.setAttribute('aria-label','Room '+r.number);
    li.append(key,meta,control);list.append(li);
  }
  if(queue.length>1)panel.append(list);
  else if(!queue.length)panel.append(el('p','All caught up. No rooms are waiting for cleaning.','empty'));
  const extras=el('div',null,'extras'), arrive=el('section',null,'summary'), aHead=el('div',null,'queue-heading');
  aHead.append(el('h2','Arrivals today'),el('span',todayRooms.length,'pill'));arrive.append(aHead);
  const arrivalList=el('ul',null,'arrival-list');
  for(const r of order(todayRooms)){
    const row=el('li'), action=btn('',()=>room(r.number),'arrival-action');
    action.append(el('strong','Room '+r.number),el('span',status[r.status],'arrival-status '+r.status),el('span',null,'room-arrow'));row.append(action);arrivalList.append(row);
  }
  arrive.append(todayRooms.length?arrivalList:el('p','No arrivals on today’s board.','empty'));
  const team=el('section',null,'summary team'), tHead=el('div',null,'queue-heading'), members=el('ul',null,'team-list');
  tHead.append(el('h2','Cleaner workload'),el('span',board.cleaners.length+' on roster','pill'));
  for(const name of board.cleaners){
    const row=el('li'), count=board.tasks.filter(t=>t.kind==='cleaning'&&!t.done&&t.assignee===name).length;
    const initials=name.split(' ').map(word=>word[0]).slice(0,2).join('');
    const avatar=el('span',initials,'team-avatar');avatar.setAttribute('aria-hidden','true');
    row.append(avatar,el('strong',name),el('span',count+' assigned','team-count'));members.append(row);
  }
  team.append(tHead,members);
  const queueColumn=el('div',null,'queue-column');
  const strip=el('section',null,'status-strip');strip.setAttribute('aria-label','Rooms by status');strip.append(glance);
  const inbox=el('section',null,'summary shift-inbox'), inboxHead=el('div',null,'queue-heading');
  inboxHead.append(el('h2','Guest messages'),el('span',pending().length+' to review','pill'));
  const inboxLink=btn('Open guest inbox',()=>{inboxFilter='all';switchView('review')},'link-button');
  inbox.append(inboxHead,el('p',board.messages.length?board.messages.length+' received on this board.':'Incoming guest messages appear here.','request-preview'),inboxLink);
  queueColumn.append(panel,strip);extras.append(inbox,arrive,team);area.append(queueColumn,extras);target.replaceChildren(area);
}
function renderTabs(){
  const nav=$('#status-tabs');
  nav.replaceChildren();
  for(const [key,label] of [['all','All'],['dirty','To clean'],['ready','Ready'],['occupied','Occupied']]){
    const n=key==='all'?board.rooms.length:board.rooms.filter(r=>r.status===key).length;
    const b=btn(label,()=>setFilter(key,'tab-'+key));b.id='tab-'+key;
    b.append(el('span',n));b.setAttribute('aria-pressed',String(filter===key));nav.append(b);
  }
}
function render(){
  const pane=$('#content'), listView=view==='review', todayView=view==='today';
  const unread=pending().length;$('#count').hidden=!unread;
  $('#today').setAttribute('aria-pressed',String(todayView));
  $('#count').textContent=pending().length;
  $('#board').setAttribute('aria-pressed',String(view==='rooms'));
  $('#review').setAttribute('aria-pressed',String(listView));
  $('#shift').hidden=!todayView;
  pane.hidden=todayView;
  $('#crumb').textContent=listView?'Guest inbox':todayView?'Today':'Rooms';
  $('#board-tools').hidden=view!=='rooms';
  $('#inbox-tools').hidden=!listView;
  if(board.today){
    $('#shift-date').dateTime=board.today;
    $('#shift-date').textContent=new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(board.today+'T12:00:00Z'));
  }
  if(listView){
    $('#pending-only').setAttribute('aria-pressed',String(inboxFilter==='pending'));
    $('#all-messages').setAttribute('aria-pressed',String(inboxFilter==='all'));
    const list=el('div',null,'inbox-list'), rows=inboxFilter==='pending'?pending():board.messages;
    if(!rows.length)list.append(el('p',inboxFilter==='pending'?'All caught up. Unclear guest requests will appear here.':'No guest messages yet.','empty'));
    for(const m of rows){
      const card=el('article',null,'request inbox-card'), header=el('div',null,'card-line');
      const labels={review:'Needs review',filed:'Filed',dismissed:'Dismissed'};
      header.append(el('h3','Room '+m.room),el('span',labels[m.status]||m.status,m.status==='review'?'tag':'pill'));
      card.append(header,el('p',m.original));
      if(m.reason)card.append(el('p',m.reason,'help'));
      card.append(m.status==='review'?btn('Review request',()=>review(m.id),'inbox-action'):btn('Open room',()=>room(m.room),'inbox-action'));
      list.append(card);
    }
    pane.replaceChildren(list);return;
  }
  if(todayView){renderShift();return}
  renderTabs();
  $('#board-tools h2').textContent=filter==='all'?'All rooms':status[filter];
  const term=$('#room-search').value.trim().toLowerCase();
  const grid=el('div',null,'grid'+(filter==='all'?'':' filtered'));
  let matches=0;
  for(const key of ['dirty','ready','occupied']){
    if(filter!=='all'&&key!==filter)continue;
    const lane=el('section',null,'lane '+key),top=el('div',null,'lane-head');
    const rows=board.rooms.filter(r=>r.status===key&&(!term||[r.number,r.category,r.guest,...tasks(r.number).map(t=>t.assignee)].filter(Boolean).join(' ').toLowerCase().includes(term)));
    matches+=rows.length;
    top.append(el('span',null,'status-dot'),el('h3',status[key]),el('span',rows.length,'pill'));lane.append(top);
    if(!rows.length)lane.append(el('p',term?'No matching rooms.':'No rooms in this status.','empty'));
    for(const r of rows){
      const c=btn('',()=>room(r.number),'room'),top=el('span',null,'room-line');
      const ts=tasks(r.number),cl=ts.find(t=>t.kind==='cleaning'),nreviews=pending().filter(m=>m.room===r.number).length;
      const occupant=r.guest||(cl?(cl.assignee||'Unassigned'):(r.status==='occupied'?'Guest checked in':'Available'));
      c.dataset.room=r.number;
      if(highlighted===r.number)c.classList.add('room-updated');
      const details=el('span',null,'room-detail');details.append(el('span',r.category,'room-type'),el('span',occupant,'room-note'));top.append(el('span',r.number,'room-title'),details,el('span',null,'room-arrow'));
      c.setAttribute('aria-label','Room '+r.number+', '+r.category+', '+status[key]);
      c.append(top);
      if(r.arrival===board.today)c.append(el('span','Arrives today','tag'));
      if(nreviews||ts.some(t=>t.kind!=='cleaning'))c.append(el('span',nreviews?nreviews+' to review':'Guest notes','room-badge'));
      lane.append(c);
    }
    grid.append(lane);
  }
  if(!matches&&term){const block=el('div',null,'empty');block.append(el('p','No rooms match “'+term+'” in this view.'),btn('Clear search',()=>{$('#room-search').value='';filter='all';render();$('#room-search').focus()}));pane.replaceChildren(block)}
  else pane.replaceChildren(grid);
  highlighted=null;
}
async function load(){
  if(busy)return;busy=true;$('#content').setAttribute('aria-busy','true');
  try{board=await request('/api/board');versions=JSON.stringify(board);$('#share').disabled=false;$('#guest').disabled=false;notice($('main'),'');render()}
  catch(e){notice($('main'),e.message,true);if(!board)$('#content').replaceChildren(btn('Could not load rooms. Try again',load))}
  finally{busy=false;$('#content').setAttribute('aria-busy','false')}
}
function drawer(title){const d=$('#dialog'),p=$('#drawer'),h=el('div',null,'dialog-head'),label=el('h2',title),x=btn('×',()=>d.close());label.id='dialog-title';x.setAttribute('aria-label','Close');h.append(label,x);p.replaceChildren(h);if(!d.open)d.showModal();return p}
async function save(path,body,finish){
  if(busy)return;busy=true;
  const p=$('#drawer'),controls=[...p.querySelectorAll('button,select,textarea')];controls.forEach(x=>x.disabled=true);
  notice(p,'Saving…');
  try{
    board=await request(path,body);versions=JSON.stringify(board);boardTag=null;
    const change=path.match(/^\/api\/rooms\/(\d+)\/(checkout|assign|clean)$/);
    if(change)highlighted=Number(change[1]);
    render();if($('#dialog').open)finish();
    const feedback=change?{checkout:'Room '+change[1]+' added to the cleaning queue.',assign:body.cleaner+' assigned to room '+change[1]+'.',clean:'Room '+change[1]+' is ready.'}[change[2]]:'Saved.';
    if($('#dialog').open)notice($('#drawer'),feedback);else toast(feedback);
  }
  catch(e){notice($('#dialog').open?p:$('main'),e.message,true)}
  finally{busy=false;controls.forEach(x=>x.disabled=false)}
}
function room(number){
  const r=board.rooms.find(r=>r.number===number),p=drawer('Room '+number),base='/api/rooms/'+number;
  const brief=el('div',null,'room-brief');
  brief.append(el('span',status[r.status],'room-state '+r.status));
  brief.append(el('p',[r.category,r.guest,r.arrival===board.today?'Guest arrives today':null].filter(Boolean).join(' · '),'help'));
  p.append(brief);
  const go=(op,data={})=>save(base+'/'+op,data,()=>room(number));
  if(r.status==='occupied')p.append(group(btn('Check guest out',()=>go('checkout'),'primary')));
  if(r.status==='dirty'){
    const chosen=select([['','Choose a cleaner'],...board.cleaners.map(x=>[x,x])],tasks(number).find(t=>t.kind==='cleaning')?.assignee||'');
    p.append(field('Cleaner',chosen),group(btn('Assign cleaner',()=>go('assign',{cleaner:chosen.value})),btn('Mark cleaned',()=>go('clean'),'primary')));
  }
  p.append(el('h3','Guest requests & notes'));
  const ns=tasks(number).filter(t=>t.kind!=='cleaning');
  if(ns.length){const list=el('ul',null,'notes');for(const n of ns){const li=el('li',n.label);li.append(el('small',n.kind==='other'?'Staff note':n.kind));list.append(li)}p.append(list)}
  else p.append(el('p','No guest requests yet.','help'));
  for(const m of pending().filter(m=>m.room===number))p.append(group(btn('Review guest message',()=>review(m.id))));
  p.append(group(btn('Simulate guest message',()=>guest(number))));
}
function guest(number){
  if(!board)return;
  const p=drawer('Simulate guest message'),form=el('form'),n=select(board.rooms.map(r=>[r.number,'Room '+r.number]),number),a=el('textarea'),go=btn('Send sample message',()=>{},'primary');
  a.rows=4;a.maxLength=600;a.required=true;a.placeholder='Could I have extra towels? Please skip cleaning today.';go.type='submit';
  form.append(field('Room',n),field('Guest message',a),group(go));
  form.addEventListener('submit',ev=>{ev.preventDefault();save('/api/rooms/'+n.value+'/requests',{message:a.value},()=>room(Number(n.value)))});
  p.append(el('p','This demo simulates a message from a guest. Use fictional details. Unclear requests are kept for staff review.','help'),form);
}
function review(id){
  const m=board.messages.find(x=>x.id===id),p=drawer('Review room '+m.room),a=el('textarea');
  a.rows=3;a.maxLength=300;a.value=m.original.slice(0,300);
  const go=action=>save('/api/requests/'+id+'/review',{action,note:a.value},()=>room(m.room));
  p.append(el('p',m.original,'request'),el('p',m.reason,'help'),field('Staff note',a),group(btn('Record note',()=>go('record'),'primary'),btn('Dismiss',()=>go('dismiss'))));
}
view=activeView();
async function syncShift(){
  if((!publicBoard&&!shiftKey)||busy||polling||document.hidden)return;
  polling=true;const token=shiftKey;
  try{
    const data=await request('/api/board',undefined,true);if(!data)return;if(busy||token!==shiftKey){boardTag=null;return}const v=JSON.stringify(data);
    if(!busy&&token===shiftKey&&v!==versions){board=data;versions=v;render();if(!$('#dialog').open)toast('Shared shift updated.')}
  }catch(e){if(!busy&&token===shiftKey)notice($('main'),e.message,true)}
  finally{polling=false}
}
async function share(){
  if(busy||!board)return;
  const p=drawer('Share this board');p.append(el('p','Anyone who opens this link can edit the same ten demo rooms. Use made-up guest details only.','help'));
  try{
    if(!publicBoard&&!shiftKey){const v=await request('/api/share',{});shiftKey=v.token;history.replaceState(null,'',inviteUrl(shiftKey,view))}
    if(!$('#dialog').open||!p.contains($('#dialog-title'))||$('#dialog-title').textContent!=='Share this board')return;
    const address=el('input');address.readOnly=true;address.value=shiftKey?inviteUrl(shiftKey):new URL('/',location.href).href;
    const copy=btn('Copy link',async()=>{try{await navigator.clipboard.writeText(address.value);notice(p,'Link copied.')}catch{address.focus();address.select();notice(p,'Select and copy the link above.')}},'primary');
    p.append(field('Shared shift link',address),group(copy));
  }catch(e){notice(p,e.message,true)}
}
window.addEventListener('popstate',()=>{const next=new URLSearchParams(location.hash.slice(1)).get('shift');view=activeView();if(next!==shiftKey){shiftKey=next;boardTag=null;load()}else if(board)render()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncShift()});
setTimeout(function tick(){syncShift().finally(()=>setTimeout(tick,8500+Math.random()*3500));},1000+Math.random()*2500);
$('#share').hidden=publicBoard;
$('#practice').hidden=!publicBoard;
$('#share').onclick=share;
$('#today').onclick=()=>switchView('today');
$('#board').onclick=()=>switchView('rooms');
$('#review').onclick=()=>switchView('review');
$('#pending-only').onclick=()=>{inboxFilter='pending';if(board)render()};
$('#all-messages').onclick=()=>{inboxFilter='all';if(board)render()};
$('#room-search').addEventListener('input',()=>{if(board)render()});
$('#guest').onclick=()=>guest();
load();
