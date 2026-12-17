'use strict';
const $=s=>document.querySelector(s);
const statuses={occupied:'Occupied',dirty:'Needs cleaning',ready:'Ready'};
const params=new URLSearchParams(location.search), hash=new URLSearchParams(location.hash.slice(1));
const practice=params.get('practice')==='1', shift=hash.get('shift');
const headers=shift?{'X-Turnover-Shift':shift}:practice?{}:{'X-Turnover-Board':'shared'};
let data=null, selected=null, etag='', loading=false;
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
  if(saving)return;selected=number;controlsKey='';feedback();renderDetail();
  const d=$('#room-detail');
  if(!d.open)d.showModal();
}
$('#close').onclick=()=>$('#room-detail').close();
function dismissOnBackdrop(dialog,canClose){
  const outside=e=>{
    const b=dialog.getBoundingClientRect();
    return e.target===dialog&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom);
  };
  let startedOutside=false;
  dialog.addEventListener('pointerdown',e=>{startedOutside=outside(e)});
  dialog.addEventListener('click',e=>{
    if(startedOutside&&outside(e)&&canClose())dialog.close();
    startedOutside=false;
  });
}
dismissOnBackdrop($('#room-detail'),()=>!saving);
$('#room-detail').addEventListener('close',()=>{selected=null;controlsKey='';feedback()});
const property=$('#property'), scene=$('#scene'), lightToggle=$('#light-toggle');
function setLight(value){
  property.dataset.light=scene.dataset.light=value;
  $('#light-label').textContent=value==='day'?'Night view':'Day view';
}
setLight('night');
lightToggle.addEventListener('click',()=>setLight(scene.dataset.light==='night'?'day':'night'));
let saving=false, actionEpoch=0, controlsKey='';
function feedback(message='', error=false){
 const p=$('#room-feedback');p.textContent=message;p.hidden=!message;p.classList.toggle('error',error);
}
function button(label,click,primary=false){
 const b=node('button',label,'room-btn'+(primary?' primary':''));b.type='button';b.addEventListener('click',click);return b
}
function field(label,input){
 const wrap=node('label',null,'room-field');input.setAttribute('aria-label',label);wrap.append(node('span',label),input);return wrap
}
function actions(...buttons){
 const group=node('div',null,'room-buttons');group.append(...buttons);return group
}
function disclosure(label,...children){
 const d=node('details',null,'room-disclosure');d.append(node('summary',label),...children);return d
}
async function saveRoom(path, payload, resultMessage){
 if(saving||!selected)return;
 const number=selected, panel=$('#room-actions');
 const buttons=[...panel.querySelectorAll('button,input,select,textarea')].map(el=>[el,el.disabled]);
 saving=true;actionEpoch++;buttons.forEach(([el])=>el.disabled=true);
 panel.setAttribute('aria-busy','true');feedback(path.endsWith('/requests')?'Sending guest request…':'Saving…');
 try{
  const reply=await fetch(path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  let result;try{result=await reply.json()}catch{throw Error('Could not read the server response. Check the room before retrying.')}
  if(!reply.ok)throw Error(result.error||'Could not save the change.');
  const receipt=result.submitted_message;delete result.submitted_message;
  const claim=path.match(/^\/api\/requests\/(\d+)\/(?:claim|review)$/);
  const claimedId=claim&&(path.endsWith('/claim')||payload.action==='claim')?claim[1]:null;
  const closeOnSuccess=(path.endsWith('/clean')||path.endsWith('/requests')||path.endsWith('/review')&&!claimedId)&&selected===number&&$('#room-detail').open;
  if(closeOnSuccess){selected=null;$('#room-detail').close()}
  data=result;etag='';controlsKey='';render();
  if(receipt?.processing)refreshGuestResult(receipt.id);
  if(closeOnSuccess){
   $('#connection').textContent=typeof resultMessage==='function'?resultMessage(receipt):resultMessage;
   windows.get(number)?.focus({preventScroll:true});
  }else if(selected===number){
   feedback(typeof resultMessage==='function'?resultMessage(receipt):resultMessage);
   const claimed=claimedId&&$('#hotel-request-'+claimedId);
   if(claimed){claimed.open=true;claimed.querySelector('summary')?.focus({preventScroll:true});claimed.scrollIntoView({block:'nearest'});}
   else $('#room-feedback').scrollIntoView({block:'nearest'});
  }
 }catch(e){if(selected===number){feedback(e instanceof TypeError?'Connection interrupted. Check the room before retrying.':e.message,true);$('#room-feedback').scrollIntoView({block:'nearest'});}}
 finally{saving=false;buttons.forEach(([el,initial])=>el.disabled=initial);panel.removeAttribute('aria-busy');if(selected===number&&controlsKey==='')renderDetail();}
}
function renderControls(room,clean,reviewMessages,open){
 const root=$('#room-actions');
 const key=JSON.stringify([room.number,room.status,clean?.id,clean?.assignee,reviewMessages.map(x=>x.id),open.filter(t=>t.message_id!=null).map(t=>[t.id,t.assignee])]);
 if(key===controlsKey)return;
 // Don't wipe a guest message or staff review already being drafted.
 const drafting=[...root.querySelectorAll('textarea')].some(x=>x.value.trim());
 const currentRoom=root.dataset.room===String(room.number);
 if(currentRoom&&controlsKey&&drafting&&root.dataset.roomStatus===room.status)return;
 controlsKey=key;root.dataset.room=room.number;root.dataset.roomStatus=room.status;
 const base='/api/rooms/'+room.number;
 const work=node('section',null,'room-section');work.append(node('h3','Turnover'));
 const go=(action,body,message)=>saveRoom(base+'/'+action,body,message);
 if(room.status==='occupied'){
  const prompt=disclosure('Check guest out',node('p','This marks the room dirty and adds one cleaning task.','detail-line'),actions(button('Confirm checkout',()=>go('checkout',{},'Checkout saved. One cleaning task is open.'),true)));
  work.append(prompt);
 }else if(room.status==='dirty'&&clean){
  const chosen=node('select');const selectDefault=node('option','Choose a cleaner');selectDefault.value='';chosen.append(selectDefault);
  for(const name of data.cleaners){const option=node('option',name);option.value=name;chosen.append(option);}
  chosen.value=clean.assignee||'';
  const assign=button(clean.assignee?'Reassign cleaner':'Assign cleaner',()=>go('assign',{cleaner:chosen.value},'Cleaner assigned: '+chosen.value+'.'),!clean.assignee);
  function validate(){assign.disabled=!chosen.value||chosen.value===clean.assignee}
  chosen.addEventListener('change',validate);validate();
  const mark=button('Mark cleaned',()=>go('clean',{},'Room marked Ready.'),Boolean(clean.assignee));
  if(clean.assignee)work.append(actions(mark),disclosure('Change cleaner',field('Cleaner',chosen),actions(assign)));
  else work.append(field('Cleaner',chosen),actions(assign,mark));
 }else if(room.status==='dirty')work.append(node('p','No open cleaning task was found.','detail-line'));
 else{
  work.append(node('p','Clean and ready for the next check-in.','detail-line'));
  work.append(actions(button('Check in',()=>go('checkin',{},'Room '+room.number+' is now occupied.'),true)));
 }
 if(room.status==='dirty'){root.replaceChildren(work);return;}
 const preArrival=room.status!=='occupied';
 const guest=node('section',null,'room-section');guest.append(node('h3','Guest requests'));
 for(const m of reviewMessages){
  const note=node('textarea');note.rows=2;note.maxLength=300;note.minLength=2;
  const record=button('Record note',()=>{const value=note.value.trim();if(value.length<2){feedback('Enter a short staff note first.',true);note.focus();return;}saveRoom('/api/requests/'+m.id+'/review',{action:'record',note:value},'Staff note saved.');},true);
  const dismiss=button('Dismiss request',()=>saveRoom('/api/requests/'+m.id+'/review',{action:'dismiss'},'Request dismissed.'));
  const who=node('select'),first=node('option','Select your name');first.value='';who.append(first);
  for(const name of data.cleaners){const option=node('option',name);option.value=name;who.append(option);}
  const claim=button('Claim request',()=>saveRoom('/api/requests/'+m.id+'/review',{action:'claim',assignee:who.value},'Request claimed by '+who.value+'.'),true);
  who.addEventListener('change',()=>{claim.disabled=!who.value});claim.disabled=true;
  guest.append(disclosure('Review & claim',node('p',m.original,'guest-original'),node('p',m.reason||'Staff judgment needed.','detail-line'),
    node('p','If it’s unclear, confirm what the guest needs before completing it.','detail-line'),
    field('Your name',who),actions(claim),disclosure('Other review actions',field('Staff note',note),actions(record,dismiss))));
 }
 for(const m of data.messages.filter(m=>m.room===room.number&&m.status==='filed')){
  const items=open.filter(t=>t.message_id===m.id);if(!items.length)continue;
  const title='Manage: '+items[0].label+(items.length>1?' + '+(items.length-1)+' more':'');
  const owner=items.find(t=>t.assignee)?.assignee,endpoint='/api/requests/'+m.id;
  if(owner){
   const claimed=disclosure(title,node('p','Claimed by '+owner,'detail-line'),...(items.some(t=>t.kind==='manual')?[node('p','Confirm any unclear details with the guest before completing.','detail-line')]:[]),actions(button('Complete request',()=>saveRoom(endpoint+'/complete',{},'Request completed. The original and work are in Request history.'),true)));
   claimed.id='hotel-request-'+m.id;
   guest.append(claimed);
  }else{
   const who=node('select'),first=node('option','Select your name');first.value='';who.append(first);
   for(const name of data.cleaners){const option=node('option',name);option.value=name;who.append(option);}
   const claim=button('Claim request',()=>saveRoom(endpoint+'/claim',{assignee:who.value},'Request claimed by '+who.value+'.'),true);
   who.addEventListener('change',()=>{claim.disabled=!who.value});claim.disabled=true;
   guest.append(disclosure(title,field('Your name',who),actions(claim)));
  }
 }
 const form=node('form'), box=node('textarea');box.rows=3;box.maxLength=600;box.required=true;box.placeholder='Example: Could I have extra towels?';
 const send=button('Send request',()=>{},true);send.type='submit';
 form.append(node('p',preArrival?'Log what staff should prepare before check-in.':'Enter what the guest said during their stay.','detail-line'),field('Guest message',box),actions(send));
 form.addEventListener('submit',ev=>{ev.preventDefault();const message=box.value.trim();if(!message){feedback('Enter a guest message.',true);return;}saveRoom(base+'/requests',{message,pre_arrival:preArrival,background:true},r=>r?.processing?'Request saved. Gemini is checking it.':r?.status==='filed'?'Request saved. Staff can claim it on the board.':r?.status==='archived'?'Guest checked out while the request was being processed. The message is in Request history.':'Guest request saved for staff review.');});
 guest.append(disclosure('Log guest request',form));root.replaceChildren(work,guest);
}

function renderDetail(){
  const room=data?.rooms.find(x=>x.number===selected);
  if(!room)return;
  $('#detail-title').textContent='Room '+room.number;
  const open=data.tasks.filter(t=>t.room===room.number&&!t.done),clean=open.find(t=>t.kind==='cleaning');
  const pending=data.messages.filter(m=>m.room===room.number&&m.status==='review');
  const review=pending.length;
  const state=node('span',statuses[room.status],'detail-state '+room.status);
  const body=$('#detail-body');
  const beds={King:'King bed',Queen:'Queen bed',Twin:'Twin'};
  body.replaceChildren(state);
  const roomDetails=[room.category==='Suite'?'':beds[room.category]||room.category,room.arrival===data.today?'Arrival today':''].filter(Boolean).join(' · ');
  if(roomDetails)body.append(node('p',roomDetails,'detail-line'));
  body.append(node('p',clean?(clean.assignee?'Assigned cleaner: '+clean.assignee:'Assigned cleaner: Unassigned'):'No open cleaning assignment.','detail-line'));
  if(room.status==='dirty'){renderControls(room,clean,pending,open);return;}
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
  renderControls(room,clean,pending,open);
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
function refreshGuestResult(id,remaining=7){
  setTimeout(async()=>{
    const pending=()=>data?.messages.some(m=>m.id===id&&m.reason==='No Gemini result yet. Staff can act on the original if needed.'&&m.status==='review');
    if(!pending())return;
    await refresh();
    if(remaining>1&&pending())refreshGuestResult(id,remaining-1);
  },1600);
}
async function refresh(){
 if(loading||saving)return;loading=true;const epoch=actionEpoch;
 try{
   const req=etag?{...headers,'If-None-Match':etag}:headers;
   const response=await fetch('/api/board',{headers:req,signal:AbortSignal.timeout(14000)});
   if(response.status!==304){
     if(!response.ok)throw Error(response.status===404&&shift?'This practice link has expired. Open the staff board to start again.':'Could not load hotel rooms.');
     const next=await response.json();if(saving||epoch!==actionEpoch)return;
     data=next;etag=response.headers.get('ETag')||'';render();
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
