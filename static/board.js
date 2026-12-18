'use strict';
const $=q=>document.querySelector(q);
const bedLabel=value=>value==='Suite'?'':({King:'King bed',Queen:'Queen bed',Twin:'Twin'})[value]||value;
let board=null, busy=false, highlighted=null, openRoomNumber=null, openRequestId=null;
const toast=showActionToast;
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
const turnoverNote=t=>t.kind==='other'&&/^(?:cleaning(?: required| needed)?|needs? cleaning|clean(?: the| this)? room|please clean(?: the| this)? room|(?:the )?room needs? cleaning|room cleaning)[.!]?$/i.test(t.label.trim());
const pending=()=>board.messages.filter(m=>m.status==='review'&&!isGuestProcessing(m));
const tasks=n=>board.tasks.filter(t=>t.room===n&&!t.done);

function render(){
  const active=document.activeElement?.id;
  const grid=el('div',null,'room-groups');
  for(const key of ['dirty','occupied','ready']){
    const rooms=board.rooms.filter(r=>r.status===key).sort((a,b)=>Number(b.arrival===board.today)-Number(a.arrival===board.today)||a.number-b.number);
    const section=el('section',null,'lane '+key), heading=el('div',null,'lane-head'), h=el('h2',status[key]), count=el('span',rooms.length,'count');
    h.id='group-'+key; section.setAttribute('aria-labelledby',h.id);
    const label=el('div',null,'lane-title');label.append(h,el('span',{dirty:'Turnover queue',occupied:'Guests in house',ready:'Available for arrival'}[key],'lane-caption'));
    heading.append(label,count);section.append(heading);
    if(!rooms.length)section.append(el('p','No '+status[key].toLowerCase()+' rooms.','help empty'));
    for(const r of rooms){
      const clean=tasks(r.number).find(t=>t.kind==='cleaning');
      const reviewCount=board.messages.filter(m=>m.room===r.number&&m.status==='review').length;
      const guestTasks=tasks(r.number).filter(t=>t.kind!=='cleaning');
      const priority=r.status==='dirty'&&r.arrival===board.today;
      const action=r.status==='dirty'?(clean?.assignee?'Open task':'Assign'):r.status==='ready'?'Check in':'Open';
      const main=el('span',null,'room-data'), title=el('span',null,'room-name');
      title.append(el('strong','Room '+r.number));
      if(priority)title.append(el('span','Arrival today','arrival'));
      const subtitle=r.status==='dirty'?(clean?.assignee||'Unassigned'):r.status==='ready'?'Available':'';
      const roomMeta=[bedLabel(r.category),subtitle].filter(Boolean).join(' · ');
      main.append(title);
      if(roomMeta)main.append(el('span',roomMeta,'room-meta'));
      if(guestTasks.length||reviewCount)main.append(el('span',reviewCount?reviewCount+' to review':guestTasks.length+' guest '+(guestTasks.length===1?'item':'items'),'room-note'));
      const b=btn('',()=>room(r.number),'room'+(priority?' priority':''));b.id='room-'+r.number;
      const pictogram=el('span',null,'room-icon');pictogram.setAttribute('aria-hidden','true');
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.45');
      const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M6 20h12M8 20V5h8v15m-2.4-7h.1');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
      svg.append(path);pictogram.append(svg);
      const cta=el('span',action,'room-action');
      b.append(pictogram,main,cta);
      b.setAttribute('aria-label',[action+' room '+r.number,status[key],bedLabel(r.category),subtitle,priority?'Arrival today':'',reviewCount?reviewCount+' to review':''].filter(Boolean).join(', '));
      if(highlighted===r.number)b.classList.add('updated');
      section.append(b);
    }
    grid.append(section);
  }
  $('#content').replaceChildren(grid);
  const totals={dirty:0,occupied:0,ready:0};
  for(const r of board.rooms)totals[r.status]++;
  for(const [key,value] of Object.entries(totals))$('#count-'+key).textContent=value;
  $('#room-total').textContent=board.rooms.length+' rooms';

  const waiting=pending().length, processing=board.messages.filter(isGuestProcessing).length, itemsByMessage=new Map();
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
  const filedCount=current.length-waiting-processing;
  $('#inbox-summary').textContent=[
    processing?processing+' processing':null,
    waiting?waiting+(waiting===1?' needs staff review':' need staff review'):null,
    filedCount?filedCount+(filedCount===1?' filed request':' filed requests'):null
  ].filter(Boolean).join(' · ')||'No open requests. Use Log request to try a sample.';
  function row(m){
    const processing=isGuestProcessing(m);
    const line=el('article',null,'message'+(processing?' message-processing':m.status==='review'?' review-needed':'')), text=el('div',null,'message-copy');
    const labels={review:'Needs review',filed:'Filed',dismissed:'Dismissed',archived:'Archived',completed:'Completed'};
    text.append(el('span','Room '+m.room+' · '+(processing?'Processing':labels[m.status]||m.status),'message-label'),el('p',m.original));
    const filed=itemsByMessage.get(m.id)||[];
    if(filed.length){const list=el('ul',null,'message-results');for(const item of filed)list.append(el('li',item.label));text.append(list)}
    const pendingReview=m.status==='review', outstanding=m.status==='filed'&&filed.some(t=>!t.done);
    const turnover=outstanding&&board.rooms.some(r=>r.number===m.room&&r.status==='dirty')&&filed.filter(t=>!t.done).every(turnoverNote);
    const name=pendingReview?(processing?'Open request':'Review & claim'):turnover?'Open cleaning task':outstanding?'Manage request':'View record';
    const control=btn(name,()=>pendingReview?review(m.id):turnover?room(m.room):outstanding?room(m.room,m.id):requestRecord(m.id),'secondary');
    control.id='message-'+m.id;
    control.setAttribute('aria-label',(pendingReview?(processing?'Open guest message for room ':'Review and claim guest message for room '):turnover?'Open cleaning task for room ':outstanding?'Manage guest request for room ':'View request record for room ')+m.room);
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
  $('#guest').disabled=!board.rooms.length;
  const roomChoice=$('#guest-room');
  if(roomChoice){
    const selected=roomChoice.value;
    roomChoice.replaceChildren(...select(requestChoices()).options);
    roomChoice.value=selected;
    roomChoice.dispatchEvent(new Event('change'));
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
function drawer(title){openRoomNumber=null;openRequestId=null;const d=$('#dialog'),p=$('#drawer'),h=el('div',null,'dialog-head'),label=el('h2',title),x=btn('×',()=>d.close());label.id='dialog-title';x.setAttribute('aria-label','Close');h.append(label,x);p.replaceChildren(h);if(!d.open)d.showModal();return p}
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
async function save(path,body,finish){
  if(busy)return;busy=true;actionEpoch++;
  const p=$('#drawer'),controls=[...p.querySelectorAll('button,select,textarea')].map(x=>[x,x.disabled]);
  controls.forEach(([x])=>x.disabled=true);
  notice(p,path.endsWith('/requests')?'Sending request…':'Saving…');
  try{
    const result=await request(path,body);const receipt=result.submitted_message||null;
    delete result.submitted_message;
    const received=mergeRequestReceipt(board,result,receipt);
    board=received;versions=JSON.stringify(board);boardTag=null;
    const change=path.match(/^\/api\/rooms\/(\d+)\/(checkin|checkout|assign|clean)$/);
    if(change)highlighted=Number(change[1]);
    render();if($('#dialog').open)finish(receipt);
    if(receipt?.processing)refreshGuestResult(receipt.id);
    else if(receipt?.original)setTimeout(()=>syncShift(true),0);
    const feedback=change?{checkin:'Room '+change[1]+' is now occupied.',checkout:'Room '+change[1]+' added to the cleaning queue.',assign:body.cleaner+' assigned to room '+change[1]+'.',clean:'Room '+change[1]+' is ready.'}[change[2]]:receipt?(receipt.processing?'Request saved. Gemini is checking it.':receipt.status==='filed'?'Request saved. The tasks are under Guest requests.':receipt.status==='review'?'Request saved and sent to staff review.':receipt.status==='archived'?'Guest checked out while the request was being processed. The message is in Request history.':'Request saved. Staff have reviewed it.'):(path.endsWith('/claim')||path.endsWith('/review')&&body.action==='claim')?'Request claimed.':path.endsWith('/complete')?'Request completed. The original and work are in Request history.':'Saved.';
    if($('#dialog').open)notice($('#drawer'),feedback);else toast(feedback,receipt?.processing?'pending':receipt?.status==='review'?'review':'saved');
  }
  catch(e){if($('#dialog').open)notice(p,e.message,true);else toast(e.message,'error')}
  finally{busy=false;controls.forEach(([x,wasDisabled])=>x.disabled=wasDisabled)}
}
function room(number,requestId){
  const r=board.rooms.find(r=>r.number===number);
  const focused=tasks(number).filter(t=>t.message_id===requestId);
  const requestOnly=requestId!=null&&!(r.status==='dirty'&&focused.length&&focused.every(turnoverNote));
  const p=drawer((requestOnly?'Guest request · Room ':'Room ')+number),base='/api/rooms/'+number;
  openRoomNumber=number;openRequestId=requestId??null;
  const brief=el('div',null,'room-brief');
  brief.append(el('span',status[r.status],'room-state '+r.status));
  const roomDetails=[bedLabel(r.category),r.arrival===board.today?'Guest arrives today':null].filter(Boolean).join(' · ');
  if(roomDetails)brief.append(el('p',roomDetails,'help'));
  if(!requestOnly)p.append(brief);
  const go=(op,data={})=>save(base+'/'+op,data,()=>{
    if(op!=='clean'){room(number);return}
    $('#dialog').close();
    $('#room-'+number)?.focus({preventScroll:true});
  });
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
  }else work.append(el('h3','Ready for arrival'),el('p','No open turnover cleaning task.','help'),
    group(btn('Check in',()=>go('checkin'),'primary')));
  if(!requestOnly){
    p.append(work);
    if(r.status==='occupied')p.append(group(btn('Log guest request',()=>guest(number))));
    else if(r.status==='ready'&&r.arrival===board.today)p.append(group(btn('Log pre-arrival request',()=>guest(number))));
    return;
  }
  const ns=tasks(number).filter(t=>t.kind!=='cleaning');
  if(ns.length){
    for(const m of board.messages.filter(m=>m.room===number&&m.status==='filed'&&m.id===requestId)){
      const items=ns.filter(t=>t.message_id===m.id);if(!items.length)continue;
      const card=el('section',null,'work-step'),heading=el('h3','Guest request');heading.tabIndex=-1;
      const list=el('ul',null,'notes'),owner=items.find(t=>t.assignee)?.assignee;
      for(const n of items){const li=el('li',n.label);li.append(el('small',n.kind==='manual'?'Original message':n.kind==='other'?'Staff note':n.kind));list.append(li)}
      card.append(heading,list);
      const endpoint='/api/requests/'+m.id;
      if(owner){
        if(items.some(t=>t.kind==='manual'))card.append(el('p','If the request is unclear, confirm what the guest needs before completing it.','help'));
        card.append(el('p','Claimed by '+owner,'help'),group(btn('Complete request',()=>save(endpoint+'/complete',{},()=>{$('#dialog').close();$('#guest').focus({preventScroll:true});}),'secondary')));
      }else{
        const who=select([['','Select your name'],...board.cleaners.map(n=>[n,n])],'');
        const claim=btn('Claim request',()=>save(endpoint+'/claim',{assignee:who.value},()=>room(number,m.id)),'primary');
        who.addEventListener('change',()=>{claim.disabled=!who.value});claim.disabled=true;
        card.append(el('p','Claim the request, then mark it complete after the work is done.','help'),field('Your name',who),group(claim));
      }
      p.append(card);
      if(requestId===m.id)requestAnimationFrame(()=>heading.focus({preventScroll:true}));
    }
  }
  if(!ns.some(t=>t.message_id===requestId))p.append(el('p','This request is no longer open.','help'));
}
function requestChoices(){return [...board.rooms].sort((a,b)=>a.number-b.number).map(r=>[r.number,'Room '+r.number+' · '+status[r.status]])}
function guest(number){
  if(!board?.rooms.length)return;
  const choices=requestChoices();
  const p=drawer('Log guest request'),form=el('form'),n=select(choices,board.rooms.some(r=>r.number===number)?number:choices[0][0]),a=el('textarea'),go=btn('Send request',()=>{},'primary'),guide=el('p','','help');
  n.id='guest-room';n.required=true;
  const chosenRoom=()=>board.rooms.find(r=>r.number===Number(n.value));
  const update=()=>{
    const r=chosenRoom();go.disabled=!r;
    guide.textContent=r?.status==='occupied'?'Enter the guest’s message for their current stay.':'For a vacant room, log what staff should prepare before check-in.';
    notice(p,'');
  };
  n.addEventListener('change',update);
  a.rows=4;a.maxLength=600;a.required=true;a.placeholder='Could I have extra towels?';go.type='submit';
  form.append(field('Room',n),field('Guest message',a),group(go));
  form.addEventListener('submit',ev=>{
    ev.preventDefault();
    const r=chosenRoom();if(!r)return;
    const message=a.value.trim();
    if(!message){notice(p,'Enter a guest message.',true);return;}
    save('/api/rooms/'+r.number+'/requests',{message,pre_arrival:r.status!=='occupied',background:true,receipt_only:true},()=>{
      $('#dialog').close();
      $('#guest').focus({preventScroll:true});
    });
  });
  p.append(guide,form);update();
}
function review(id){
  const m=board.messages.find(x=>x.id===id),p=drawer('Review room '+m.room),a=el('textarea');
  a.rows=3;a.maxLength=300;a.placeholder='What should staff do for this room?';
  const who=select([['','Select your name'],...board.cleaners.map(n=>[n,n])],'');
  const go=action=>save('/api/requests/'+id+'/review',{action,note:a.value,assignee:who.value},()=>{
    if(action==='claim'){room(m.room,id);return;}
    $('#dialog').close();$('#message-'+id)?.focus({preventScroll:true});
  });
  const claim=btn('Claim request',()=>go('claim'),'primary');
  claim.disabled=true;who.addEventListener('change',()=>{claim.disabled=!who.value});
  const more=el('details',null,'reassign');
  more.append(el('summary','Other review actions'),field('Staff note',a),group(btn('Record note',()=>go('record')),btn('Dismiss',()=>go('dismiss'))));
  p.append(el('p',m.original,'request'),el('p',m.reason,'help'),
    el('p','Read the original before claiming. If it’s unclear, confirm what the guest needs before completing it.','help'),
    field('Your name',who),group(claim),more);
}
function refreshGuestResult(id){
  watchGuestResult(id,()=>board?.messages,syncShift.bind(null,true));
}
async function syncShift(force=false){
  if((!force&&!publicBoard&&!shiftKey)||busy||polling||document.hidden)return;
  polling=true;const token=shiftKey, epoch=actionEpoch;
  try{
    const data=await request('/api/board',undefined,true);if(!data)return;if(busy||token!==shiftKey||epoch!==actionEpoch){boardTag=null;return}const v=JSON.stringify(data);
    if(!busy&&token===shiftKey&&v!==versions){
      const number=$('#dialog').open?openRoomNumber:null;
      const view=(b,n)=>JSON.stringify([
        b.rooms.find(r=>r.number===n),b.today,b.cleaners,
        b.tasks.filter(t=>t.room===n&&!t.done),
        b.messages.filter(m=>m.room===n&&(m.status==='filed'||m.status==='review'))
      ]);
      const changed=number!=null&&board&&data.rooms.some(r=>r.number===number)&&view(board,number)!==view(data,number);
      board=data;versions=v;render();notice($('main'),'');
      if(changed){
        const d=$('#dialog'), oldFocus=document.activeElement, scroll=d.scrollTop;
        room(number,openRequestId);
        d.scrollTop=scroll;
        if(oldFocus&&!oldFocus.isConnected){
          const heading=$('#dialog-title');
          heading.tabIndex=-1;
          heading.focus({preventScroll:true});
        }
        notice($('#drawer'),'Room updated from the shared board.');
      }
    }
  }catch(e){if(!busy&&token===shiftKey)notice($('main'),e.message,true)}
  finally{polling=false}
}

document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncShift(!!board?.messages.some(isGuestProcessing))});
setTimeout(function tick(){syncShift().finally(()=>setTimeout(tick,8500+Math.random()*3500));},2200);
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
dismissOnBackdrop($('#dialog'),()=>!busy);
$('#guest').onclick=()=>guest(104);
const hotelUrl=new URL('/hotel',location.href);
if(!publicBoard)hotelUrl.searchParams.set('practice','1');
if(shiftKey)hotelUrl.hash=new URLSearchParams({shift:shiftKey}).toString();
$('#hotel-link').href=hotelUrl.pathname+hotelUrl.search+hotelUrl.hash;
load().then(()=>{
 const selectedRoom=new URLSearchParams(location.search).get('room');
 if(/^\d{3}$/.test(selectedRoom||'')&&board?.rooms.some(r=>r.number===Number(selectedRoom)))room(Number(selectedRoom));
});

