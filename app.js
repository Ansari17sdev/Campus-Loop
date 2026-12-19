import { itemCategories, seedItems, seedStations } from './lib/catalog.mjs';

const grid = document.querySelector('#itemGrid');
const search = document.querySelector('#itemSearch');
const answer = document.querySelector('#answerCard');
const clearButton = document.querySelector('#clearSearch');
const filterSummary = document.querySelector('#filterSummary');
const filterStatus = document.querySelector('#filterStatus');
const clearFilterButton = document.querySelector('#clearFilter');
const toast = document.querySelector('#toast');
const modal = document.querySelector('#modal');
const modalText = document.querySelector('#modalText');
const modalSubmit = document.querySelector('#modalSubmit');
let items = [];
let stations = [];
let metrics = null;
let activeFilter = 'all';
let selectedId = null;
let activeFeedbackMode = 'suggest';
let serviceMode = 'connecting';
let toastTimer;

const streamNames = {recycling:'Recycling',organics:'Organics',general:'General waste',special:'Special drop-off'};
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));

function visitorId(){
  try{
    let id=localStorage.getItem('campus-loop-visitor');
    if(!id){id=crypto.randomUUID();localStorage.setItem('campus-loop-visitor',id)}
    return id;
  }catch{return crypto.randomUUID()}
}

async function api(path, options={}){
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})},cache:'no-store',signal:AbortSignal.timeout(7000)});
  const data=await response.json().catch(()=>({error:'The server returned an unreadable response.'}));
  if(!response.ok){const error=new Error(data.error||'The service could not complete that request.');error.status=response.status;error.code=data.code;throw error}
  return data;
}

function setService(label,state){
  const badge=document.querySelector('#serviceBadge');
  badge.lastChild.textContent=` ${label}`;
  badge.dataset.state=state;
}

function showToast(message){
  toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.classList.remove('show'),3600);
}

function getVisibleItems(){
  const term=search.value.trim().toLowerCase();
  return items.filter(item=>(activeFilter==='all'||item.category===activeFilter)&&(!term||`${item.name} ${streamNames[item.stream]||''} ${itemCategories.find(category=>category.id===item.category)?.label||''} ${item.reason} ${(item.keywords||[]).join(' ')}`.toLowerCase().includes(term)));
}

function renderItems({animate=false,scrollToResults=false}={}){
  renderFilters();
  const term=search.value.trim();
  const visible=getVisibleItems();
  clearButton.classList.toggle('visible',Boolean(search.value));
  const activeCategory=itemCategories.find(category=>category.id===activeFilter);
  const categoryLabel=activeCategory?.label||'all categories';
  const resultCount=`${visible.length} ${visible.length===1?'item':'items'}`;
  filterStatus.textContent=`Showing ${resultCount} in ${categoryLabel}${term?` for “${search.value.trim()}”`:''}`;
  clearFilterButton.hidden=activeFilter==='all';
  filterSummary.classList.remove('category-change');
  if(animate){void filterSummary.offsetWidth;filterSummary.classList.add('category-change')}
  if(!visible.length){
    grid.innerHTML=`<div class="no-results"><strong>${items.length?'No items match this search.':'The guide is loading.'}</strong><span>${items.length?'Try another name or suggest an item for the guide reviewers.':'Check the service connection and retry.'}</span></div>`;
    if(scrollToResults)requestAnimationFrame(()=>filterSummary.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'}));
    return;
  }
  grid.innerHTML=visible.map((item,index)=>`<button class="item-card ${selectedId===item.id?'selected':''} ${animate?'filter-enter':''}" style="--enter-delay:${Math.min(index*32,224)}ms" data-id="${esc(item.id)}" aria-pressed="${selectedId===item.id}"><span class="item-chevron">↗</span><span class="item-emoji" aria-hidden="true">${esc(item.emoji)}</span><span class="item-name">${esc(item.name)}</span><span class="item-stream"><i class="stream-dot ${item.stream==='organics'?'organic':esc(item.stream)}"></i>${esc(streamNames[item.stream]||item.stream)}</span></button>`).join('');
  grid.querySelectorAll('.item-card').forEach(card=>card.addEventListener('click',()=>lookupItem(items.find(item=>item.id===card.dataset.id)?.name||'')));
  if(scrollToResults)requestAnimationFrame(()=>filterSummary.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'}));
}

function renderFilters(){
  const row=document.querySelector('.filter-row');
  const groups=[{id:'all',label:'All items'},...itemCategories];
  if(row.dataset.ready!=='true'||row.querySelectorAll('.filter').length!==groups.length){
    row.innerHTML=groups.map(group=>`<button class="filter" data-filter="${esc(group.id)}" aria-pressed="false">${esc(group.label)} <span>0</span></button>`).join('');
    row.dataset.ready='true';
    row.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{
      activeFilter=button.dataset.filter;
      const firstMatch=activeFilter==='all'?null:getVisibleItems()[0];
      if(firstMatch){
        renderAnswer(firstMatch,{animate:true,scrollToCard:true});
      }else{
        selectedId=null;
        showDefaultAnswer();
        renderItems({animate:true,scrollToResults:true});
      }
    }));
  }
  row.querySelectorAll('.filter').forEach(button=>{
    const group=groups.find(item=>item.id===button.dataset.filter);
    if(!group)return;
    const count=group.id==='all'?items.length:items.filter(item=>item.category===group.id).length;
    const active=activeFilter===group.id;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
    button.querySelector('span').textContent=String(count);
  });
}

function showDefaultAnswer(){
  answer.innerHTML='<div class="answer-top"><span class="answer-label"><i></i> SORTING CARD</span><span class="answer-number">01</span></div><div class="answer-empty"><div class="answer-illustration">♻</div><h3>Your item, sorted.</h3><p>Select an item to see which bin to use, what to do first, and why.</p><span class="answer-arrow">← Pick an item from the list</span></div>';
}

function renderAnswer(item,{animate=false,scrollToCard=false}={}){
  selectedId=item.id;renderItems({animate});
  const index=items.findIndex(entry=>entry.id===item.id)+1;
  const streamClass=item.stream==='organics'?'organic':item.stream;
  answer.classList.remove('answer-change');
  answer.innerHTML=`<div class="answer-top"><span class="answer-label"><i></i> SORTING CARD</span><span class="answer-number">${String(index).padStart(2,'0')}</span></div><div class="answer-filled"><span class="item-emoji" aria-hidden="true">${esc(item.emoji)}</span><h3>${esc(item.name)}</h3><span class="answer-bin ${esc(streamClass)}">${esc(item.bin)}</span><p>${esc(item.reason)}</p><h4>What to do</h4><ol>${(item.steps||[]).map(step=>`<li>${esc(step)}</li>`).join('')}</ol><div class="answer-source">Source: ${esc(item.source)} · verify against local rules</div></div>`;
  if(animate){void answer.offsetWidth;answer.classList.add('answer-change')}
  if(scrollToCard||window.matchMedia('(max-width: 700px)').matches){
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(()=>answer.scrollIntoView({behavior:reducedMotion?'auto':'smooth',block:scrollToCard?'center':'nearest'}));
  }
}

function renderUnknown(query){
  selectedId=null;renderItems();
  const privacyCopy=serviceMode==='database'?'This unmatched search was counted without saving the search text.':'This search stayed on your device and was not sent to the server.';
  answer.innerHTML=`<div class="answer-top"><span class="answer-label"><i></i> SEARCH RESULT</span><span class="answer-number">—</span></div><div class="answer-empty"><div class="answer-illustration">?</div><h3>No guide match yet</h3><p>“${esc(query)}” ${privacyCopy}</p><button class="report-link" id="unknownSuggest">Suggest this item</button></div>`;
  document.querySelector('#unknownSuggest')?.addEventListener('click',()=>openModal('suggest',query));
}

function lookupItem(query){
  if(!query.trim())return;
  const normalized=query.trim().toLowerCase();
  const item=items.find(candidate=>[candidate.name,...(candidate.keywords||[])].some(term=>{
    const key=String(term).toLowerCase();return normalized===key||key.includes(normalized)||normalized.includes(key);
  }))||null;
  if(item)renderAnswer(item);else renderUnknown(query);
  if(serviceMode==='database'){
    api('/api/lookup',{method:'POST',body:JSON.stringify({query})}).catch(()=>{
      setService('LOGGING PAUSED','error');
      showToast('Your result is shown. The server could not save this activity count.');
    });
    return;
  }
  const result=localLookup(query);metrics=result.metrics;renderMetrics();
}

function localMetrics(){
  try{return JSON.parse(localStorage.getItem('campus-loop-local-metrics')||'{"lookups7Days":0,"unmatched7Days":0,"feedback7Days":0,"daily":[]}')}
  catch{return {lookups7Days:0,unmatched7Days:0,feedback7Days:0,daily:[]}}
}

function localLookup(query){
  const normalized=query.trim().toLowerCase();
  const item=items.find(candidate=>[candidate.name,...(candidate.keywords||[])].some(term=>{const key=term.toLowerCase();return normalized===key||key.includes(normalized)||normalized.includes(key)}))||null;
  const stats=localMetrics();stats.lookups7Days=(stats.lookups7Days||0)+1;
  if(!item)stats.unmatched7Days=(stats.unmatched7Days||0)+1;
  try{localStorage.setItem('campus-loop-local-metrics',JSON.stringify(stats))}catch{}
  metrics=stats;
  return {item,matched:Boolean(item),metrics:stats};
}

function renderStations(){
  document.querySelector('#stationGrid').innerHTML=stations.map(point=>`<article class="station-card"><span class="station-icon" aria-hidden="true">${point.id==='battery'?'▣':point.id==='electronics'?'⌘':point.id==='organics'?'♧':'♻'}</span><h3>${esc(point.name)}</h3><p>${esc(point.details)}</p><div class="station-meta"><i></i>${esc(point.location)}</div></article>`).join('');
}

function renderMetrics(){
  if(!metrics)return;
  document.querySelector('#lookupMetric').textContent=`${metrics.lookups7Days} lookups`;
  document.querySelector('#topItemMetric').textContent=metrics.topItem||'No lookups yet';
  document.querySelector('#dashboardBadge').textContent=serviceMode==='database'?'LIVE DATABASE':'THIS DEVICE';
  if(serviceMode==='database')document.querySelector('#analyticsNotice').textContent=`${metrics.feedback7Days} feedback reports received this week. Search phrases are not stored.`;
  else document.querySelector('#analyticsNotice').textContent='Private activity counts are stored in this browser only; they are not shared with the campus database.';
  const daily=metrics.daily||[];
  const counts=daily.map(day=>Number(day.total)||0);
  const peak=Math.max(...counts,1);
  const axisMax=Math.max(4,Math.ceil(peak/4)*4);
  document.querySelector('#chartAxis').innerHTML=[axisMax,Math.round(axisMax*2/3),Math.round(axisMax/3),0].map(value=>`<span>${value}</span>`).join('');
  document.querySelector('#chartLabels').innerHTML=daily.map(day=>`<span>${esc(String(day.label||'').slice(0,3).toUpperCase())}</span>`).join('');
  const points=counts.map((count,index)=>({x:counts.length<2?250:index*500/(counts.length-1),y:150-(count/axisMax)*132}));
  const line=points.length?`M${points.map(point=>`${point.x} ${point.y}`).join(' L')}`:'M0 150L500 150';
  document.querySelector('#chartLine').setAttribute('d',line);
  document.querySelector('#chartArea').setAttribute('d',points.length?`${line} L${points.at(-1).x} 150 L${points[0].x} 150 Z`:'M0 150L500 150Z');
  const last=points.at(-1)||{x:500,y:150};document.querySelector('#chartDot').setAttribute('cx',last.x);document.querySelector('#chartDot').setAttribute('cy',last.y);
  if(serviceMode==='database')setService(metrics.lookups7Days?'SERVICE ONLINE':'DATABASE ONLINE',metrics.lookups7Days?'live':'ready');
  else setService('OFFLINE GUIDE','offline');
}

function renderConnectionError(error){
  const missing=error.code==='DATABASE_NOT_CONFIGURED';
  setService(missing?'DATABASE NEEDED':'SERVICE OFFLINE','error');
  document.querySelector('#dashboardBadge').textContent='NOT CONNECTED';
  document.querySelector('#analyticsNotice').textContent=missing?'Connect a Postgres database in Vercel to enable live searches and saved feedback.':'The database is temporarily unavailable; live metrics will return when it reconnects.';
  document.querySelector('#topItemMetric').textContent=missing?'Database setup required':'Service unavailable';
  document.querySelector('#lookupMetric').textContent='No live data';
  grid.innerHTML=`<div class="no-results"><strong>${missing?'Database connection required':'Service temporarily unavailable'}</strong><span>${esc(error.message)}</span><button class="report-link" id="retryService">Retry connection</button></div>`;
  document.querySelector('#retryService')?.addEventListener('click',loadService);
}

async function loadService(){
  setService('CONNECTING','loading');
  try{
    const data=await api('/api/bootstrap');
    items=data.items;stations=data.stations;metrics=data.metrics;serviceMode='database';
    if(activeFilter!=='all'&&!itemCategories.some(category=>category.id===activeFilter))activeFilter='all';
    renderItems();renderStations();renderMetrics();
  }catch(error){
    serviceMode='offline';items=seedItems;stations=seedStations;metrics=localMetrics();
    renderItems();renderStations();renderMetrics();
    document.querySelector('#dashboardBadge').textContent='THIS DEVICE';
    showOfflineNotice();
    setService('OFFLINE GUIDE','offline');
  }
}

function showOfflineNotice(){
  const notice=document.querySelector('#analyticsNotice');
  notice.innerHTML='Live connection unavailable. The guide and search still work from this device; local activity is not sent to the database.<br><button class="report-link" id="retryService">Retry live connection</button>';
  notice.querySelector('#retryService')?.addEventListener('click',loadService);
}

function openModal(mode='suggest',initialText=''){
  activeFeedbackMode=mode;
  const suggestion=mode==='suggest';
  document.querySelector('#modalTitle').textContent=suggestion?'Suggest an item':'Flag a sorting rule';
  document.querySelector('#modalCopy').textContent=serviceMode==='database'?'Your feedback is saved for campus review. Please do not include names, contact details, or other personal information.':'The live service is unavailable. Feedback will be saved only in this browser and will not reach campus reviewers. Please do not include personal information.';
  modalText.placeholder=suggestion?'Item name and what the guide should include…':'What should we review about this item?';
  modalText.value=initialText;
  modal.classList.add('open');modal.setAttribute('aria-hidden','false');modalText.focus();
}

function closeModal(){modal.classList.remove('open');modal.setAttribute('aria-hidden','true')}

search.addEventListener('input',renderItems);
search.addEventListener('keydown',event=>{if(event.key==='Enter')lookupItem(search.value)});
clearButton.addEventListener('click',()=>{search.value='';search.focus();renderItems()});
clearFilterButton.addEventListener('click',()=>{
  activeFilter='all';selectedId=null;showDefaultAnswer();renderItems({animate:true,scrollToResults:true});
});
document.querySelectorAll('[data-search]').forEach(button=>button.addEventListener('click',()=>{search.value=button.dataset.search;renderItems();lookupItem(button.dataset.search)}));
document.querySelector('#requestItem').addEventListener('click',()=>openModal('suggest'));
document.querySelector('#flagRule').addEventListener('click',()=>openModal('flag'));
document.querySelector('#modalClose').addEventListener('click',closeModal);
document.querySelector('#modalCancel').addEventListener('click',closeModal);
modal.addEventListener('click',event=>{if(event.target===modal)closeModal()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&modal.classList.contains('open'))closeModal()});
modalSubmit.addEventListener('click',async()=>{
  const message=modalText.value.trim();
  if(message.length<3){modalText.focus();return}
  modalSubmit.disabled=true;
  try{
    const data=await api('/api/feedback',{method:'POST',body:JSON.stringify({type:activeFeedbackMode,message,itemId:activeFeedbackMode==='flag'?selectedId:null,itemName:activeFeedbackMode==='suggest'?message.split(/\r?\n/)[0]:null,visitorId:visitorId(),website:document.querySelector('#websiteField').value})});
    serviceMode='database';
    closeModal();modalText.value='';document.querySelector('#websiteField').value='';
    showToast(`${data.message} Receipt ${data.receipt}.`);
    await loadService();
  }catch(error){
    serviceMode='offline';
    const record={type:activeFeedbackMode,message,itemId:activeFeedbackMode==='flag'?selectedId:null,createdAt:new Date().toISOString()};
    let savedLocally=false;
    try{const saved=JSON.parse(localStorage.getItem('campus-loop-pending-feedback')||'[]');saved.push(record);localStorage.setItem('campus-loop-pending-feedback',JSON.stringify(saved.slice(-50)));savedLocally=true}catch{}
    const stats=localMetrics();stats.feedback7Days=(stats.feedback7Days||0)+1;try{localStorage.setItem('campus-loop-local-metrics',JSON.stringify(stats))}catch{}
    closeModal();modalText.value='';document.querySelector('#websiteField').value='';
    showToast(savedLocally?'Saved on this device only. It was not sent to campus reviewers because the service is offline.':'The service is offline and this browser could not save your feedback. Please try again later.');
    renderMetrics();setService('OFFLINE GUIDE','offline');
  }
  finally{modalSubmit.disabled=false}
});

const menu=document.querySelector('#menuToggle'),nav=document.querySelector('.main-nav');
menu.addEventListener('click',()=>{const opened=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(opened));menu.setAttribute('aria-label',opened?'Close navigation':'Open navigation')});
nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>{nav.classList.remove('open');menu.setAttribute('aria-expanded','false')}));
const sections=['guide','stations','insights'].map(id=>document.getElementById(id));
if('IntersectionObserver' in window){
  const sectionObserver=new IntersectionObserver(entries=>{
    const visible=entries.filter(entry=>entry.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];
    if(!visible)return;
    nav.querySelectorAll('.nav-link').forEach(link=>{
      const active=link.getAttribute('href')===`#${visible.target.id}`;
      link.classList.toggle('active',active);
      if(active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');
    });
  },{rootMargin:'-22% 0px -62% 0px',threshold:[0,.15,.4]});
  sections.forEach(section=>sectionObserver.observe(section));
}
items=seedItems;stations=seedStations;
renderItems();renderStations();
setService('CONNECTING','loading');
loadService();
