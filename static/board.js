'use strict';
const $=q=>document.querySelector(q);
let board=null, view='rooms', busy=false, filter='all', inboxFilter='pending';
function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function btn(text,fn,cls){const n=el('button',text,cls);n.type='button';n.addEventListener('click',fn);return n}
function group(...nodes){const n=el('div',null,'actions');n.append(...nodes);return n}
function field(name,c){const l=el('label',name,'field');l.append(c);return l}
function select(rows,value){const n=el('select');for(const [key,label] of rows){const o=el('option',label);o.value=key;n.append(o)}if(value!=null)n.value=value;return n}
async function request(path,body){let r;try{r=await fetch(path,body==null?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}catch{throw Error('Could not connect. Refresh before retrying.')}let b;try{b=await r.json()}catch{throw Error('The server returned an unexpected response.')}if(!r.ok)throw Error(b.error||'Could not finish this action.');return b}
function notice(where,text,error){let n=where.querySelector('.notice');if(!n){n=el('p',null,'notice');n.setAttribute('role','status');where.append(n)}n.hidden=!text;n.classList.toggle('error',!!error);n.textContent=text}
const status={dirty:'Needs cleaning',ready:'Ready',occupied:'Occupied'};
const pending=()=>board.messages.filter(m=>m.status==='review');
const tasks=n=>board.tasks.filter(t=>t.room===n&&!t.done);
function switchView(next){
  view=next;
  const hash=next==='review'?'#guest-inbox':'#room-board';
  if(location.hash!==hash)history.pushState(null,'',hash);
  if(board)render();
}
function renderShift(){
  const shift=$('#shift'), rooms=board.rooms;
  const daily=rooms.filter(r=>r.arrival===board.today), dirty=daily.filter(r=>r.status==='dirty');
  const lead=dirty[0]||rooms.find(r=>r.status==='dirty');
  const wrap=el('div',null,'shift-wrap'), card=el('div',null,'shift-spotlight');
  const copy=el('div',null,'shift-copy');
  copy.append(el('small','SHIFT PRIORITY'),el('h2',lead?'Room '+lead.number:'You’re caught up'));
  if(lead){
    const clean=tasks(lead.number).find(t=>t.kind==='cleaning');
    const reason=lead.arrival===board.today?'Guest arrives today': 'Next room awaiting a turnover clean';
    copy.append(el('p',reason+' · '+(clean?.assignee?clean.assignee+' assigned':'No cleaner assigned')));
    card.append(copy,btn(clean?.assignee?'Open room ↗':'Assign cleaner ↗',()=>room(lead.number),'priority-button'));
  }else{
    copy.append(el('p','There are no rooms waiting for a turnover clean.'));
    card.append(copy);
  }
  const glance=el('div',null,'stat-grid');
  for(const [key,label] of [['dirty','To clean'],['ready','Ready'],['occupied','Occupied']]){
    const n=rooms.filter(r=>r.status===key).length;
    const stat=btn('',()=>{filter=filter===key?'all':key;render();$('#stat-'+key)?.focus()},'stat '+key);
    stat.id='stat-'+key;
    stat.setAttribute('aria-pressed',String(filter===key));
    stat.append(el('strong',n),el('span',label));glance.append(stat);
  }
  const arrival=el('div',null,'stat arrival');
  arrival.append(el('strong',daily.length),el('span','Arrivals today'));
  glance.append(arrival);
  wrap.append(card,glance);shift.replaceChildren(wrap);
}
function render(){
  const pane=$('#content'), listView=view==='review';
  $('#count').textContent=pending().length;
  $('#board').setAttribute('aria-pressed',String(!listView));
  $('#review').setAttribute('aria-pressed',String(listView));
  $('#shift').hidden=listView;
  $('#board-tools').hidden=listView;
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
      card.append(m.status==='review'?btn('Review request ↗',()=>review(m.id),'inbox-action'):btn('Open room ↗',()=>room(m.room),'inbox-action'));
      list.append(card);
    }
    pane.replaceChildren(list);return;
  }
  renderShift();
  $('#board-tools h2').textContent=filter==='all'?'All rooms':status[filter];
  const term=$('#room-search').value.trim().toLowerCase();
  const grid=el('div',null,'grid'+(filter==='all'?'':' filtered'));
  let matches=0;
  for(const key of ['dirty','ready','occupied']){
    if(filter!=='all'&&key!==filter)continue;
    const lane=el('section',null,'lane '+key),top=el('div',null,'lane-head');
    const rows=board.rooms.filter(r=>r.status===key&&(!term||[r.number,r.category,r.guest,...tasks(r.number).map(t=>t.assignee)].filter(Boolean).join(' ').toLowerCase().includes(term)));
    matches+=rows.length;
    top.append(el('h2',status[key]),el('span',rows.length,'pill'));lane.append(top);
    if(!rows.length)lane.append(el('p',term?'No matching rooms.':'No rooms in this status.','empty'));
    for(const r of rows){
      const c=btn('',()=>room(r.number),'room'),top=el('span',null,'room-line'), row=el('span',null,'room-line room-footer');
      const ts=tasks(r.number),cl=ts.find(t=>t.kind==='cleaning'),nreviews=pending().filter(m=>m.room===r.number).length;
      const occupant=r.guest||(cl?(cl.assignee||'Unassigned'):(r.status==='occupied'?'Guest checked in':'Available'));
      c.dataset.room=r.number;
      top.append(el('span',r.number,'room-title'),r.arrival===board.today?el('span','Arrives today','tag'):el('span',r.category,'room-type'));
      row.append(el('span',occupant,'room-note'),el('span','↗','room-arrow'));
      c.append(top,row);
      if(nreviews||ts.some(t=>t.kind!=='cleaning'))c.append(el('span',nreviews?nreviews+' to review':'Guest notes','room-badge'));
      lane.append(c);
    }
    grid.append(lane);
  }
  if(!matches&&term){const block=el('div',null,'empty');block.append(el('p','No rooms match “'+term+'” in this view.'),btn('Clear search',()=>{$('#room-search').value='';filter='all';render();$('#room-search').focus()}));pane.replaceChildren(block)}
  else pane.replaceChildren(grid);
}
async function load(){
  if(busy)return;busy=true;$('#refresh').disabled=true;$('#content').setAttribute('aria-busy','true');
  try{board=await request('/api/board');notice($('main'),'');render()}
  catch(e){notice($('main'),e.message,true);if(!board)$('#content').replaceChildren(btn('Could not load rooms. Try again',load))}
  finally{busy=false;$('#refresh').disabled=false;$('#content').setAttribute('aria-busy','false')}
}
function drawer(title){const d=$('#dialog'),p=$('#drawer'),h=el('div',null,'dialog-head'),label=el('h2',title),x=btn('×',()=>d.close());label.id='dialog-title';x.setAttribute('aria-label','Close');h.append(label,x);p.replaceChildren(h);if(!d.open)d.showModal();return p}
async function save(path,body,finish){
  if(busy)return;busy=true;
  const p=$('#drawer'),controls=[...p.querySelectorAll('button,select,textarea')];controls.forEach(x=>x.disabled=true);
  notice(p,'Saving…');
  try{board=await request(path,body);render();if($('#dialog').open)finish();notice($('#dialog').open?$('#drawer'):$('main'),'Saved.')}
  catch(e){notice($('#dialog').open?p:$('main'),e.message,true)}
  finally{busy=false;controls.forEach(x=>x.disabled=false)}
}
function room(number){
  const r=board.rooms.find(r=>r.number===number),p=drawer('Room '+number),base='/api/rooms/'+number;
  p.append(el('p',[status[r.status],r.category,r.guest,r.arrival===board.today?'Arrives today':null].filter(Boolean).join(' · '),'help'));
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
  p.append(group(btn('＋ Guest request',()=>guest(number))));
}
function guest(number){
  if(!board)return;
  const p=drawer('Guest request'),form=el('form'),n=select(board.rooms.map(r=>[r.number,'Room '+r.number]),number),a=el('textarea'),go=btn('Save request',()=>{},'primary');
  a.rows=4;a.maxLength=600;a.required=true;a.placeholder='Could I have extra towels? Please skip cleaning today.';go.type='submit';
  form.append(field('Room',n),field('Guest message',a),group(go));
  form.addEventListener('submit',ev=>{ev.preventDefault();save('/api/rooms/'+n.value+'/requests',{message:a.value},()=>room(Number(n.value)))});
  p.append(el('p','Use a made-up message. Unclear requests stay in the staff review queue.','help'),form);
}
function review(id){
  const m=board.messages.find(x=>x.id===id),p=drawer('Review room '+m.room),a=el('textarea');
  a.rows=3;a.maxLength=300;a.value=m.original.slice(0,300);
  const go=action=>save('/api/requests/'+id+'/review',{action,note:a.value},()=>room(m.room));
  p.append(el('p',m.original,'request'),el('p',m.reason,'help'),field('Staff note',a),group(btn('Record note',()=>go('record'),'primary'),btn('Dismiss',()=>go('dismiss'))));
}
view=location.hash==='#guest-inbox'?'review':'rooms';
window.addEventListener('popstate',()=>{view=location.hash==='#guest-inbox'?'review':'rooms';if(board)render()});
$('#board').onclick=()=>switchView('rooms');
$('#review').onclick=()=>switchView('review');
$('#pending-only').onclick=()=>{inboxFilter='pending';if(board)render()};
$('#all-messages').onclick=()=>{inboxFilter='all';if(board)render()};
$('#room-search').addEventListener('input',()=>{if(board)render()});
$('#guest').onclick=()=>guest();
$('#refresh').onclick=load;
load();
