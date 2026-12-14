'use strict';
const $=q=>document.querySelector(q);
let board=null, view='rooms', busy=false;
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
function render(){
  const pane=$('#content');$('#count').textContent=pending().length;
  $('#board').setAttribute('aria-pressed',String(view==='rooms'));$('#review').setAttribute('aria-pressed',String(view==='review'));
  if(view==='review'){
    const list=el('div');
    if(!pending().length)list.append(el('p','All caught up. Requests that need staff judgment will appear here.','empty'));
    for(const m of pending()){const row=el('article',null,'request');row.append(el('h2','Room '+m.room),el('p',m.original),el('p',m.reason,'help'),btn('Review request',()=>review(m.id)));list.append(row)}
    pane.replaceChildren(list);return;
  }
  const grid=el('div',null,'grid');
  for(const key of ['dirty','ready','occupied']){
    const lane=el('section',null,'lane '+key),top=el('div',null,'lane-head'),rooms=board.rooms.filter(r=>r.status===key);
    top.append(el('h2',status[key]),el('span',rooms.length,'pill'));lane.append(top);
    if(!rooms.length)lane.append(el('p','No rooms in this status.','empty'));
    for(const r of rooms){
      const c=btn('',()=>room(r.number),'room'),row=el('span',null,'card-line'),ts=tasks(r.number),cl=ts.find(x=>x.kind==='cleaning'),reviewCount=pending().filter(m=>m.room===r.number).length;
      c.dataset.room=r.number;
      row.append(el('span','Room '+r.number,'room-title'),el('span',r.arrival===board.today?'Arrives today':r.category,r.arrival===board.today?'tag':'room-note'));
      const note=[r.guest||(cl?(cl.assignee||'Unassigned'):(r.status==='occupied'?'Guest checked in':'Available')),ts.some(x=>x.kind!=='cleaning')?'Guest notes':null,reviewCount?reviewCount+' to review':null].filter(Boolean).join(' · ');
      c.append(row,el('span',note,'room-note'));lane.append(c);
    }grid.append(lane);
  }pane.replaceChildren(grid);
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
$('#board').onclick=()=>{view='rooms';if(board)render()};
$('#review').onclick=()=>{view='review';if(board)render()};
$('#guest').onclick=()=>guest();
$('#refresh').onclick=load;
load();
