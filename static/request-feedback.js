'use strict';
let actionToastTimer;
const isGuestProcessing = m => m?.status === 'review' && m.reason === 'No Gemini result yet. Staff can act on the original if needed.';
function showActionToast(text,tone='saved'){
  const alert=document.querySelector('#action-toast');
  if(!alert)return;
  clearTimeout(actionToastTimer);
  alert.dataset.tone=tone;
  alert.classList.add('shown');
  alert.textContent=text;
  actionToastTimer=setTimeout(()=>{
    alert.classList.remove('shown');
    alert.textContent='';
  },tone==='pending'?5500:4200);
}
function watchGuestResult(id,messages,refresh){
  // Show quick completions promptly without increasing the idle polling rate.
  const delays=[300,500,700,950,1250,1650,2100,2300];
  let next=0;
  const find=()=>messages()?.find(m=>m.id===id);
  const step=async()=>{
    if(!isGuestProcessing(find()))return done();
    if(!document.hidden)await refresh();
    if(!isGuestProcessing(find()))return done();
    if(next<delays.length)setTimeout(step,delays[next++]);
    else showActionToast('Request saved. If needed, staff can open the original now.','review');
  };
  function done(){
    const m=find();
    if(m?.status==='filed')showActionToast('Guest request ready for staff.');
    if(m?.status==='review')showActionToast('Request saved for staff review.','review');
  }
  setTimeout(step,delays[next++]);
}
