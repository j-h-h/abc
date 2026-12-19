/* Nationwide map-first interaction; all markers come from checked source reports. */
(function(root){'use strict';
 const $=id=>document.getElementById(id),C=root.SafeBusCore,N=root.SafeBusNationalContract,D=root.SafeBusDataset;
 const esc=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const state={ready:false,stationRequest:0,previewVariant:null,previewView:null,map:null,stops:[],station:null,stationData:null,stationError:null,line:null,routeId:null,operatorRef:null,areaData:null,areaError:null,areaBBox:null,revision:0,areaRevision:0,searchRevision:0,busy:false,showStops:true,showBuses:true,traffic:null,trafficEnabled:false,trafficRevision:0,trafficStatus:'unknown',trafficWanted:true,trafficClock:null,previewRevision:0,previewRoutes:[],previewFilter:null,openVehicleId:null,markers:new Map(),index:{},indexVersion:null,searchResults:[],searchHistory:[]};
 let previewLayer,stopsLayer,busesLayer,selectedLayer,areaTimer,busExpiryTimer,arrivalExpiryTimer,searchTimer,stationController,areaController,searchController,trafficTimer,trafficAgeTimer,layoutFrame;
 function coverage(text,partial=false){$('areaCoverage').textContent=text;$('areaCoverage').hidden=!partial;}
 function toast(message){$('notice').textContent=message;$('notice').hidden=false;clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>$('notice').hidden=true,4500);}
 async function json(url,signal){const timeout=AbortSignal.timeout(16000);let r;try{r=await fetch(url,{cache:'no-store',headers:{Accept:'application/json'},signal:signal?AbortSignal.any([signal,timeout]):timeout});}catch(e){if(e.name==='TimeoutError')throw Error('השירות לא השיב בזמן');throw e;}if(r.status===429)throw Object.assign(Error('השירות עמוס. ננסה שוב בעוד דקה'),{retryAt:Date.now()+60000});if(!r.ok)throw Error('שירות הנתונים אינו זמין כרגע');return r.json();}

 function saveSearch(item){state.searchHistory=N.rememberSearch(state.searchHistory,item);try{localStorage.setItem('eifo-search-history',JSON.stringify(state.searchHistory))}catch{}}
 function choosePlace(p){cancelSearch();saveSearch({kind:'place',label:p.name,lat:p.lat,lon:p.lon});closeStation(false);state.map.setView([p.lat,p.lon],16,{animate:false});$('placeSearch').value=p.name;$('searchClear').hidden=false;hideSearch();}
 function showHistory(){hideSearch();const list=$('searchResults');list.replaceChildren();state.searchResults=[];
  if(!state.searchHistory.length){hideSearch();return;}
  const header=document.createElement('li');header.className='search-history-head';const text=document.createElement('span');text.textContent='אחרונים';const clear=document.createElement('button');clear.type='button';clear.textContent='ניקוי';clear.setAttribute('aria-label','ניקוי היסטוריית חיפושים');clear.onclick=()=>{state.searchHistory=[];try{localStorage.removeItem('eifo-search-history')}catch{}hideSearch();$('placeSearch').focus()};header.append(text,clear);list.append(header);
  for(const item of state.searchHistory){const li=document.createElement('li'),b=document.createElement('button');b.type='button';b.className='recent-search';b.innerHTML='<span>'+esc(item.label)+'</span><small>'+(item.kind==='stop'?'תחנה '+esc(item.code):item.kind==='place'?'מקום':item.kind==='route'?'מסלול שמור':'חיפוש')+'</small>';b.onclick=()=>{if(item.kind==='stop'){if(!state.stops.some(s=>s.code===item.code)){toast('התחנה חסרה במאגר הנוכחי');return;}selectStop(item.code);}else if(item.kind==='place')choosePlace({name:item.label,lat:item.lat,lon:item.lon});else if(item.kind==='route'){hideSearch();previewRoute(item.line,item.routeId,item.operatorRef,null,true);}else{$('placeSearch').value=item.label;search();}};li.append(b);list.append(li);state.searchResults.push(b);}
  list.hidden=false;$('placeSearch').setAttribute('aria-expanded','true');
 }
 function catalogStops(){return Object.entries(D.catalog().stops).filter(([code,s])=>D.linesAt(code).length&&C.validCoord(s[0],s[1])).map(([code,s])=>({code,lat:s[0],lon:s[1],name:String(s[2]),search:N.fold(s[2]+' '+code)}));}

 function saveMap(){try{const p=state.map.getCenter();localStorage.setItem('eifo-national-map',JSON.stringify({lat:p.lat,lon:p.lng,zoom:state.map.getZoom()}));}catch{}}
 function viewportStops(){const b=state.map.getBounds();return state.stops.filter(s=>b.contains([s.lat,s.lon]));}
 function renderStops(){stopsLayer.clearLayers();const zoom=state.map.getZoom();$('stopCount').hidden=!state.showStops||zoom<15;if(!state.showStops||zoom<15)return;const route=state.line&&root.SafeBusApp.state.route?.properties.line===state.line?root.SafeBusApp.state.route:null,routes=state.previewRoutes.length?previewFeatures():route?[route]:[],codes=routes.length?new Set(routes.flatMap(r=>r.properties.stopSequence.map(s=>String(s.code)))):null,list=viewportStops().filter(s=>!codes||codes.has(s.code)),buckets=new Map();
  for(const s of list){if(state.station?.code===s.code)continue;const p=state.map.latLngToContainerPoint([s.lat,s.lon]),cell=zoom>=18?44:zoom>=17?80:110,key=Math.floor(p.x/cell)+':'+Math.floor(p.y/cell);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(s)}
  for(const list of buckets.values()){const s=list[0],count=list.length,lat=list.reduce((sum,x)=>sum+x.lat,0)/count,lon=list.reduce((sum,x)=>sum+x.lon,0)/count;
   const icon=L.divIcon({className:'national-stop-pin',html:count>1?'<span class="stop-cluster"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5" cy="5" r="1.4"/><circle cx="11" cy="5" r="1.4"/><circle cx="8" cy="10" r="1.4"/></svg></span>':'<span class="national-stop-dot"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2" width="16" height="14" rx="3" fill="currentColor"/><rect x="7" y="5" width="10" height="5" rx="1" fill="white"/><path d="M12 16v6M8 22h8" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="13" r="1" fill="white"/><circle cx="16" cy="13" r="1" fill="white"/></svg></span>',iconSize:[24,24],iconAnchor:[12,12]});
   L.marker([lat,lon],{icon,title:count>1?count+' תחנות · הגדל לצפייה':s.name+' · '+s.code,keyboard:true}).addTo(stopsLayer).on('click',()=>{if(count===1)return pickRouteStop(s.code);if(zoom<18)return state.map.setView([lat,lon],Math.min(19,zoom+2),{animate:false});L.popup().setLatLng([lat,lon]).setContent('<div class="stop-popup-list">'+list.map(s=>'<button type="button" data-stop-choice="'+esc(s.code)+'">'+esc(s.name)+'<small>תחנה '+esc(s.code)+'</small></button>').join('')+'</div>').openOn(state.map)});
  }
  $('stopCount').textContent=list.length.toLocaleString('he-IL')+(codes?' תחנות מסלול באזור':' תחנות באזור');
 }
 function drawSelected(){selectedLayer.clearLayers();if(!state.station)return;const s=state.station;L.marker([s.lat,s.lon],{icon:L.divIcon({className:'selected-stop-pin',html:'<span></span>',iconSize:[32,32],iconAnchor:[16,16]}),title:s.name+' · התחנה שנבחרה'}).addTo(selectedLayer).bindPopup('<strong>'+esc(s.name)+'</strong><br>תחנה '+esc(s.code));}
 function routeVisible(v){const selection=state.previewFilter||state;return (!selection.line||String(v.line)===selection.line)&&(!selection.routeId||String(v.routeId)===selection.routeId)&&(!selection.operatorRef||String(v.operatorRef)===selection.operatorRef);}
 function visibleVehicles(){const rows=state.station?state.stationData?.vehicles||[]:state.areaData?.vehicles||[],bbox=state.station?null:state.areaBBox;return N.vehicles(rows,{stopCode:state.station?.code}).filter(v=>!bbox||v.id===state.openVehicleId||(v.lon>=bbox[0]&&v.lon<=bbox[2]&&v.lat>=bbox[1]&&v.lat<=bbox[3])).map(v=>{const meta=N.routeMeta(v,state.stationData?.routes,state.indexVersion===D.version()?state.index:{});return !v.line&&meta?.line?{...v,line:meta.line}:v}).filter(routeVisible);}

 function setText(node,text){if(node&&node.textContent!==String(text))node.textContent=String(text);}
 function scheduleLayout(){if(layoutFrame)return;layoutFrame=requestAnimationFrame(()=>{layoutFrame=null;updateLayout();});}
 function popupMetrics(){
  const w=state.map?.getSize().x||root.innerWidth,h=state.map?.getSize().y||root.innerHeight,compact=w<=700,deck=$('controlDeck')?.getBoundingClientRect(),station=!$('stationDock').hidden?$('stationDock').getBoundingClientRect():null,route=!$('routePreview').hidden?$('routePreview').getBoundingClientRect():null;
  const panel=station||route,left=w<350?54:64,right=compact?10:Math.min(Math.max(deck?.width||380,panel?.width||0)+28,Math.max(10,w-300)),top=compact?Math.min((deck?.bottom||160)+10,h-165):12,bottom=compact?Math.max(28,panel?Math.max(0,h-panel.top)+10:28):28;
  return {left,right,top,bottom,width:Math.max(160,Math.min(270,w-left-right-26)),height:Math.max(100,h-top-bottom-38)};
 }
 function configurePopup(m){const r=popupMetrics(),p=m.getPopup();p.options.autoPanPaddingTopLeft=[r.left,r.top];p.options.autoPanPaddingBottomRight=[r.right,r.bottom];p.options.maxWidth=r.width;m._reportElement.style.minWidth=Math.min(205,r.width)+'px';m._reportElement.style.maxWidth=r.width+'px';m._reportElement.style.maxHeight=r.height+'px';}
 function updateLayout(){
  const height=Math.round(root.visualViewport?.height||root.innerHeight);document.documentElement.style.setProperty('--viewport-height',height+'px');
  const deck=$('controlDeck')?.getBoundingClientRect(),panel=!$('stationDock').hidden?$('stationDock'):!$('routePreview').hidden?$('routePreview'):null;
  document.documentElement.style.setProperty('--deck-bottom',Math.ceil(deck?.bottom||170)+'px');document.documentElement.style.setProperty('--bottom-panel-height',root.innerWidth<=700&&panel?Math.ceil(height-panel.getBoundingClientRect().top)+'px':'0px');
  const results=$('searchResults'),bottom=$('searchForm').getBoundingClientRect().bottom;results.style.maxHeight=Math.max(100,height-bottom-14)+'px';
  if(state.map){const container=state.map.getContainer(),size=state.map.getSize();if(container.clientWidth!==size.x||container.clientHeight!==size.y)state.map.invalidateSize({pan:false,debounceMoveend:true});for(const m of state.markers.values())if(m.isPopupOpen())updateOpenPopup(m);}
 }
 function busReport(m){
  const report=m._reportElement;
  if(!report.hasChildNodes())
  report.innerHTML='<strong data-bus-label></strong><div class="bus-destination"><small data-destination-label></small><span data-bus-destination></span></div><div class="bus-reading"><span data-bus-speed></span><small data-report-age></small></div><div class="bus-actions"><button type="button" data-bus-route>הצגת מסלול</button><button type="button" class="archive-link" data-vehicle-history>היסטוריית רכב</button></div><details class="bus-source"><summary>פרטי מקור</summary><dl data-source-fields></dl><p>המיקום והמהירות נמסרו בדיווח המקור. אין זמן GPS עצמאי.</p></details>';
  configurePopup(m);
  updateBusReport(report,m._vehicle,m._meta);
  return report;
 }
 function updateBusReport(report,v,meta){
  const text=(selector,value)=>{const e=report.querySelector(selector);if(e.textContent!==value)e.textContent=value;},stamp=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('he-IL',{timeZone:'Asia/Jerusalem'}):'חסר';
  text('[data-bus-label]',v.line?'קו '+v.line:'רכב מדווח');text('[data-destination-label]',v.directionVerified?'יעד':'יעד מסלול');text('[data-bus-destination]',meta?.headsign||'יעד חסר');text('[data-bus-speed]',v.reportedSpeedKmh===null?'מהירות חסרה':v.reportedSpeedKmh+' קמ״ש');text('[data-report-age]','לפני '+C.ageText(C.gpsAge(v.sourceObservedAt)));
  const route=report.querySelector('[data-bus-route]');route.hidden=!meta?.line;route.dataset.busRoute=String(v.routeId);route.dataset.busOperator=String(v.operatorRef);route.dataset.busLine=meta?.line||'';
  const history=report.querySelector('[data-vehicle-history]');history.dataset.vehicleHistory=String(v.vehicleRef);history.dataset.operatorRef=String(v.operatorRef);
  const fields=[['רכב',v.vehicleRef],['מפעיל במקור',v.operatorRef],['מסלול במקור',v.routeId||'חסר'],['נסיעה במקור',v.tripId||'חסרה'],['ספק',v.source||'חסר'],['זמן דיווח',stamp(v.sourceObservedAt)],['תגובת המקור',stamp(v.sourceResponseAt)],['צילום הארכיון',stamp(v.snapshotAt)]],html=fields.map(([label,value])=>'<dt>'+esc(label)+'</dt><dd><bdi>'+esc(value)+'</bdi></dd>').join('');
  const source=report.querySelector('[data-source-fields]');if(source.innerHTML!==html)source.innerHTML=html;
 }
 function updateOpenPopup(m){const report=m._reportElement,focus=document.activeElement,restore=report.contains(focus),scroll=report.scrollTop;m.getPopup().update();report.scrollTop=scroll;if(restore&&focus.isConnected)focus.focus({preventScroll:true});}
 function renderBuses(){const list=state.showBuses?visibleVehicles():[],visible=new Set();for(const v of list){const meta=N.routeMeta(v,state.stationData?.routes,state.indexVersion===D.version()?state.index:{}),label=v.line?'קו '+v.line:'רכב מדווח',html=root.SafeBusExperience.marker(v,v.line||'?',null,Date.now(),true),icon=()=>L.divIcon({className:'bus-pin',html,iconSize:[44,44],iconAnchor:[22,22]}),destination=meta?.headsign||'חסר',title=label+(destination==='חסר'?'':(v.directionVerified?' · ל־':' · מסלול ל־')+destination);
   visible.add(v.id);let m=state.markers.get(v.id);
   if(!m){
    const report=document.createElement('div');report.className='bus-report';
    m=L.marker([v.lat,v.lon],{icon:icon(),title,zIndexOffset:300,autoPanOnFocus:false}).addTo(busesLayer).bindPopup(()=>busReport(m),{maxWidth:300,autoPanPaddingTopLeft:[12,178],autoPanPaddingBottomRight:[12,44]});
    m._markerHtml=html;m._reportElement=report;m._vehicle=v;m._meta=meta;
    m.on('popupopen',()=>{state.openVehicleId=v.id;$('notice').hidden=true;$('nationalApp').dataset.busOpen='true';m.setZIndexOffset(1000);m.getElement()?.classList.add('is-selected');m.getElement()?.setAttribute('aria-expanded','true')});m.on('popupclose',()=>{if(state.openVehicleId===v.id){state.openVehicleId=null;delete $('nationalApp').dataset.busOpen;}m.setZIndexOffset(300);m.getElement()?.classList.remove('is-selected');m.getElement()?.setAttribute('aria-expanded','false');queueMicrotask(renderBuses)});state.markers.set(v.id,m);
   }else {
    // Keep the same popup, details state and action buttons while adopting the newest validated source report.
    m._vehicle=v;m._meta=meta;m.options.title=title;m.getElement()?.setAttribute('title',title);
    if(m._markerHtml!==html){
     const focused=m.getElement()===document.activeElement;
     m.setIcon(icon());m._markerHtml=html;
     if(focused)m.getElement()?.focus({preventScroll:true});
    }
    const pos=m.getLatLng();
    if(pos.lat!==v.lat||pos.lng!==v.lon){const popup=m.getPopup(),pan=popup.options.autoPan;popup.options.autoPan=false;try{m.setLatLng([v.lat,v.lon]);}finally{popup.options.autoPan=pan;}}
    if(m.isPopupOpen())updateOpenPopup(m);
   }
   m.getElement()?.setAttribute('aria-label',title);m.getElement()?.classList.toggle('is-selected',v.id===state.openVehicleId);m.getElement()?.setAttribute('aria-expanded',String(v.id===state.openVehicleId));
  }for(const [id,m]of state.markers)if(!visible.has(id)){if(m.isPopupOpen())m.closePopup();busesLayer.removeLayer(m);state.markers.delete(id)}
  $('nationalBusCount').textContent=!state.showBuses?'אוטובוסים מוסתרים':list.length?list.length+(state.previewFilter?' אוטובוסים במסלול':' אוטובוסים')+((state.station?state.stationError:state.areaError)?' · רענון חסר':state.stationData?.retainedVehicleCount?' · עדכון חלקי':state.busy?' · רענון…':''):state.busy?'בודק דיווחים…':(state.station?state.stationError:state.areaError)?'הדיווחים אינם זמינים כרגע':!state.station&&(state.map.getZoom()<11||!state.areaBBox)?'חפש מקום או הגדל את המפה':'אין דיווחים עדכניים';$('nationalBusCount').classList.toggle('has-buses',list.length>0);
  $('nationalFocus').disabled=!list.length;
  clearTimeout(busExpiryTimer);if(list.length){const expires=list.map(v=>Math.min(...[v.sourceObservedAt,v.source==='open-bus-stride-siri'?v.snapshotAt:v.sourceResponseAt].map(at=>Date.parse(at)+180000)));busExpiryTimer=setTimeout(renderBuses,Math.max(1,Math.min(...expires)-Date.now()+1));}
 }
 function setStationClock(){
  const data=state.stationData;
  const stamp=data?.sourceResponseAt;
  const current=N.fresh(stamp,Date.now());
  const clock=current?new Date(stamp).toLocaleTimeString('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'}):'';
  setText($('stationUpdated'),state.stationError?'לא זמין':current?'עודכן '+clock:stamp?'דיווח ישן':state.busy?'מתעדכן…':'');
 }
 function selectArrival(a){
  const station=state.station,revision=state.revision;
  const target=a.vehicleRef&&a.operatorRef+':'+a.vehicleRef;
  const same=v=>v.id===target&&a.tripId&&String(v.tripId)===String(a.tripId)&&String(v.routeId)===String(a.routeId);
  const selected=selectLine(String(a.line),String(a.routeId),String(a.operatorRef));
  const token=state.lineRevision;
  selected.then(()=>{
   if(state.revision!==revision||station!==state.station||token!==state.lineRevision)return;
   const match=visibleVehicles().find(same);
   if(!match||!state.showBuses){toast(match?'שכבת האוטובוסים כבויה':'אין מיקום מאומת לנסיעה הזו כרגע');return;}
   const marker=state.markers.get(target);
   if(!marker)return;
   if(root.innerWidth<=700&&!$('stationBody').hidden)$('dockToggle').click();
   state.map.setView(marker.getLatLng(),Math.max(16,state.map.getZoom()),{animate:false});
   configurePopup(marker);marker.openPopup();scheduleLayout();
  });
 }
 const clockFormat=new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 function renderArrivals(){
  clearTimeout(arrivalExpiryTimer);
  const output=$('stationArrivals'),more=$('moreArrivals');
  if(!state.station)return;
  setStationClock();
  const data=state.stationData,now=Date.now();
  const rows=(data?.arrivals||[]).filter(r=>N.fresh(data.sourceResponseAt,now)&&N.fresh(r.sourceObservedAt,now)&&N.fresh(r.sourceResponseAt,now)&&Date.parse(r.reportedArrivalAt)>now-60000&&routeVisible(r))
   .sort((a,b)=>Date.parse(a.reportedArrivalAt)-Date.parse(b.reportedArrivalAt)||String(a.line).localeCompare(String(b.line),'he',{numeric:true}));
  const count=state.arrivalLimit||12;
  more.hidden=rows.length<=count;
  if(!more.hidden)setText(more,'עוד הגעות ('+(rows.length-count)+')');
  if(!rows.length){
   const p=document.createElement('p');p.className='station-empty';
   p.textContent=state.busy?'בודק זמני הגעה…':state.stationError?(state.retryStationAt>now?'שירות ההגעות עמוס. הרענון יתחדש אוטומטית.':'לא ניתן לקבל זמני הגעה כרגע. אפשר לנסות רענון.'):
    data?.sourceResponseAt&&!N.fresh(data.sourceResponseAt,now)?'הדיווח האחרון ישן מדי. ממתינים לעדכון.':
    state.line?'אין תחזית עדכנית לקו '+state.line+' בכיוון הזה.':'אין כרגע תחזיות עדכניות לתחנה הזו.';
   output.replaceChildren(p);
   if(state.line){
    const all=document.createElement('button');all.type='button';all.className='text-action';
    all.textContent='הצגת כל הקווים בתחנה';all.onclick=()=>selectLine(null);output.append(all);
   }
   scheduleLayout();return;
  }
  const existing=new Map([...output.querySelectorAll('.station-arrival')].map(row=>[row.dataset.arrivalKey,row]));
  const seen=new Map(),desired=[],deadlines=[],focus=document.activeElement,focusWasInside=output.contains(focus);
  for(const a of rows.slice(0,count)){
   const base=N.arrivalKey(a),n=seen.get(base)||0,key=base+':'+n;
   seen.set(base,n+1);
   let row=existing.get(key);
   if(!row){
    row=document.createElement('button');row.type='button';row.className='station-arrival';row.dataset.arrivalKey=key;
    row.innerHTML='<span class="line-badge"></span><span class="arrival-destination"><span data-arrival-destination></span><small></small></span><time></time><strong class="arrival-time"><span data-arrival-minutes></span><small>דק׳</small></strong>';
   }
   const quality=N.arrivalUpdate(a,{now,sourceResponseAt:data.sourceResponseAt});
   const dest=N.routeMeta(a,data.routes)?.headsign||'יעד לא ידוע',eta=Date.parse(a.reportedArrivalAt),gap=eta-now;
   const minutes=gap<=30000?'כעת':Math.ceil(gap/60000),arrivalTime=clockFormat.format(eta);
   row.dataset.updateLevel=quality.level;
   setText(row.querySelector('.line-badge'),a.line);
   setText(row.querySelector('[data-arrival-destination]'),dest);
   setText(row.querySelector('.arrival-destination small'),quality.label);
   setText(row.querySelector('[data-arrival-minutes]'),minutes);
   row.querySelector('.arrival-time small').hidden=gap<=30000;
   const time=row.querySelector('time');time.dateTime=a.reportedArrivalAt;setText(time,arrivalTime);
   row.title='תחזית לפי דיווח שהתקבל ב־'+clockFormat.format(Date.parse(a.sourceObservedAt))+' · לחיצה למיקוד בנסיעה';
   row.setAttribute('aria-label','קו '+a.line+' · '+dest+' · '+(gap<=30000?'כעת':minutes+' דקות')+' · '+arrivalTime+' · '+quality.label+' · הצגה במפה');
   row.onclick=()=>selectArrival(a);desired.push(row);
   for(const at of [a.sourceObservedAt,a.sourceResponseAt,data.sourceResponseAt]){
    for(const age of [60000,120000,180000]){
     const deadline=Date.parse(at)+age+1;if(deadline>now)deadlines.push(deadline);
    }
   }
   deadlines.push(gap>60000?eta-(minutes-1)*60000:gap>30000?eta-30000:eta+60000);
  }
  const wanted=new Set(desired);
  for(const child of [...output.children])if(!wanted.has(child))child.remove();
  for(let i=0;i<desired.length;i++)if(output.children[i]!==desired[i])output.insertBefore(desired[i],output.children[i]||null);
  if(focusWasInside&&focus?.isConnected&&document.activeElement!==focus)focus.focus({preventScroll:true});
  arrivalExpiryTimer=setTimeout(renderArrivals,Math.max(10,Math.min(...deadlines)-now));scheduleLayout();
 }
 function renderLineChoices(){
  const output=$('stationLines'),select=$('stationLineSelect');
  const lines=state.station?D.linesAt(state.station.code).sort((a,b)=>a.localeCompare(b,'he',{numeric:true})):[];
  if(select.dataset.lines!==JSON.stringify(lines)){
   select.replaceChildren(new Option('כל הקווים',''));
   for(const line of lines)select.add(new Option('קו '+line,line));
   select.dataset.lines=JSON.stringify(lines);
  }
  select.value=state.line||'';
  const quick=state.line?['']:[...new Set((state.stationData?.arrivals||[]).map(a=>String(a.line)))].slice(0,3);
  output.hidden=!quick.length;
  if(output.dataset.options!==JSON.stringify(quick)){
   output.dataset.options=JSON.stringify(quick);output.replaceChildren();
   for(const line of quick){
    const b=document.createElement('button');b.type='button';b.className='line-choice';
    b.textContent=line||'הכול';b.setAttribute('aria-label',line?'רק קו '+line:'ביטול סינון קו');
    b.onclick=()=>selectLine(line||null);output.append(b);
   }
  }
  state.shortcuts?.update();
 }
 async function selectLine(line,routeId=null,operatorRef=null,shapeId=null){
  if(!state.station)return;
  clearPreview();
  const revision=state.revision,token=state.lineRevision=(state.lineRevision||0)+1;
  Object.assign(state,{line,routeId,operatorRef,arrivalLimit:12});
  state.map.closePopup();$('stationBody').scrollTop=0;
  renderLineChoices();renderArrivals();renderBuses();
  if(!line){root.SafeBusApp.clearSelection();$('directionWrap').hidden=true;renderStops();return;}
  $('line').value=line;$('stop').value=state.station.code;
  await root.SafeBusApp.applySelection();
  if(!state.station||state.line!==line||state.revision!==revision||state.lineRevision!==token)return;
  const app=root.SafeBusApp,choices=app.state.allRoutes;
  if(routeId){
   const matches=r=>String(r.properties.routeId)===routeId&&(!operatorRef||String(r.properties.agencyId)===operatorRef);
   let idx=shapeId!=null?choices.findIndex(r=>matches(r)&&String(r.properties.shapeId)===String(shapeId)):-1;
   if(idx<0)idx=choices.findIndex(matches);
   if(idx<0){
    app.clearSelection();$('directionWrap').hidden=true;toast('התוואי אינו זמין במאגר הנוכחי.');
    renderStops();return;
   }
   $('direction').value=String(idx);$('direction').dispatchEvent(new Event('change'));
  }
  if(app.state.stopMarker)state.map.removeLayer(app.state.stopMarker);
  const route=app.state.route;
  if(!route)toast('לא ניתן לטעון כרגע את התוואי לקו '+line);
  state.routeId=route?String(route.properties.routeId):null;
  state.operatorRef=route?String(route.properties.agencyId):null;
  state.shortcuts?.update();renderArrivals();renderBuses();renderStops();
 }
 function cancelSearch(){
  state.searchRevision++;searchController?.abort();clearTimeout(searchTimer);$('searchSubmit').disabled=false;
 }
 function pickRouteStop(code){
  const filter=state.previewFilter||state;
  const p=state.previewFilter?previewFeatures()[0]?.properties:root.SafeBusApp.state.route?.properties;
  const use=filter.line&&filter.routeId&&D.linesAt(code).includes(filter.line);
  return selectStop(code,use?{line:filter.line,routeId:filter.routeId,operatorRef:filter.operatorRef,shapeId:p?.shapeId}:null);
 }
 async function selectStop(code,filter=null){
  const s=state.stops.find(x=>x.code===String(code));if(!s)return;
  clearPreview();state.map.closePopup();cancelSearch();hideSearch();
  saveSearch({kind:'stop',label:s.name,code:s.code});
  stationController?.abort();areaController?.abort();clearTimeout(areaTimer);state.areaRevision++;state.revision++;
  Object.assign(state,{station:s,stationData:null,stationError:null,line:filter?.line||null,routeId:filter?.routeId||null,operatorRef:filter?.operatorRef||null,arrivalLimit:12});
  root.SafeBusApp.clearSelection();$('stop').value=s.code;$('placeSearch').value=s.name;
  $('searchClear').hidden=false;$('stationTitle').textContent=s.name;$('stationCode').textContent='תחנה '+s.code;
  coverage('דיווחי התחנה '+s.code);$('stationDock').hidden=false;$('stationDock').classList.remove('minimized');
  $('stationBody').hidden=false;$('stationBody').scrollTop=0;$('stationCoverage').hidden=true;
  $('freshLegend').hidden=true;$('freshInfo').setAttribute('aria-expanded','false');
  $('dockToggle').setAttribute('aria-expanded','true');$('directionWrap').hidden=true;
  drawSelected();renderLineChoices();
  state.map.setView([s.lat,s.lon],Math.max(16,state.map.getZoom()),{animate:false});
  renderStops();
  const update=refreshStation(true);
  if(filter)await selectLine(filter.line,filter.routeId,filter.operatorRef,filter.shapeId);
  await update;
 }
 function closeStation(reload=true){
  cancelSearch();hideSearch();clearPreview();stationController?.abort();state.revision++;state.stationRequest++;state.map.closePopup();
  Object.assign(state,{station:null,stationData:null,stationError:null,line:null,routeId:null,operatorRef:null,busy:false});
  clearTimeout(arrivalExpiryTimer);root.SafeBusApp.clearSelection();$('stationDock').hidden=true;
  drawSelected();renderStops();renderBuses();state.shortcuts?.update();
  if(reload)refreshArea();
 }
 async function refreshStation(newSelection=false){
  if(!state.station)return;
  const revision=state.revision,request=++state.stationRequest,code=state.station.code;
  stationController?.abort();
  stationController=new AbortController();
  const {signal}=stationController;
  const current=()=>revision===state.revision&&request===state.stationRequest&&!signal.aborted;
  state.busy=true;renderArrivals();renderBuses();$('stationRefresh').disabled=true;
  try{
   // Immediate map and route, short grace period before contacting a rate-limited provider.
   if(newSelection){
    await new Promise(resolve=>setTimeout(resolve,280));
    if(!current())return;
   }
   const raw=await json('./api/national?kind=station&stopCode='+encodeURIComponent(code),signal);
   if(!current())return;
   state.retryStationAt=0;
   state.stationData=N.mergeStation(state.stationData,raw,code);state.stationError=null;
   renderLineChoices();
   $('stationCoverage').textContent=raw.partial?'כיסוי חלקי':D.linesAt(code).length+' קווים';
   $('stationCoverage').hidden=!raw.partial;
  }catch(e){
   if(e.name==='AbortError'||!current())return;
   state.retryStationAt=e.retryAt||0;state.stationError=e.message;
   state.stationData=state.stationData?{...state.stationData,arrivals:[]}:null;
   $('stationUpdated').textContent='לא זמין';$('stationCoverage').hidden=true;
  }finally{
   if(current()){
    state.busy=false;$('stationRefresh').disabled=false;renderArrivals();renderBuses();
   }
  }
 }
 function currentBBox(){const b=state.map.getBounds();return [Math.max(34,b.getWest()),Math.max(29,b.getSouth()),Math.min(36,b.getEast()),Math.min(34,b.getNorth())].map(n=>Number(n.toFixed(5)))}
 async function refreshArea(){if(state.station||!state.showBuses)return;let bbox=currentBBox(),following=false;const tooWide=bbox[2]-bbox[0]>.4||bbox[3]-bbox[1]>.4;if(tooWide&&(state.openVehicleId||state.previewFilter)){const rows=N.vehicles(state.areaData?.vehicles||[]),v=rows.find(v=>v.id===state.openVehicleId)||rows.find(routeVisible);if(v){bbox=[Math.max(34,v.lon-.06),Math.max(29,v.lat-.06),Math.min(36,v.lon+.06),Math.min(34,v.lat+.06)].map(n=>Number(n.toFixed(5)));following=true;}else if(state.previewFilter&&state.previewRoutes?.length){const seq=previewFeatures()[0].properties.stopSequence,mid=seq[Math.floor(seq.length/2)];bbox=[mid.lon-.09,mid.lat-.09,mid.lon+.09,mid.lat+.09].map(n=>Number(n.toFixed(5)));following=true;}else if(state.areaBBox){bbox=state.areaBBox;following=true;}}if(bbox[2]-bbox[0]>.4||bbox[3]-bbox[1]>.4||bbox[0]>=bbox[2]||bbox[1]>=bbox[3]){areaController?.abort();state.areaRevision++;state.areaData=null;state.areaBBox=null;state.busy=false;state.areaError=null;coverage('חפש מקום או הגדל את המפה');renderBuses();return;}
  const revision=++state.areaRevision;areaController?.abort();areaController=new AbortController();state.busy=true;state.areaError=null;renderBuses();coverage('בודק דיווחי אזור');
  try{const raw=await json('./api/national?kind=area&bbox='+bbox.join(','),areaController.signal);if(revision!==state.areaRevision||state.station)return;const metadataTask=D.routeIndexFor(raw.vehicles).then(metadata=>{if(metadata?.catalogVersion!==D.version())return;state.index=metadata.routes;if(state.indexVersion!==metadata.catalogVersion){state.indexVersion=metadata.catalogVersion;state.stops=catalogStops();renderStops();}renderBuses();}).catch(()=>{});let metadataWait;await Promise.race([metadataTask,new Promise(resolve=>{metadataWait=setTimeout(resolve,1200)})]);clearTimeout(metadataWait);if(revision!==state.areaRevision||state.station)return;state.areaData=N.mergeArea(state.areaData,raw,bbox,{followedId:state.openVehicleId});state.areaBBox=bbox;coverage(following?(state.openVehicleId?'סביב האוטובוס':'כיסוי חלקי לאורך המסלול'):raw.coverage==='nearby-stop-reports'?'כיסוי חלקי · '+(raw.sampledStopCodes?.length||0)+' תחנות':raw.truncated?'כיסוי חלקי':'דיווחי אזור',following||raw.coverage==='nearby-stop-reports'||!!raw.truncated);}
  catch(e){if(e.name==='AbortError'||revision!==state.areaRevision)return;state.areaError=e.message;coverage('המקור אינו זמין');}
  finally{if(revision===state.areaRevision&&!state.station){state.busy=false;renderBuses()}}
 }
 function hideSearch(){clearTimeout(searchTimer);delete $('searchResults').dataset.menu;for(const id of ['favoritesOpen','nearbyOpen'])$(id).setAttribute('aria-expanded','false');$('searchResults').hidden=true;$('placeSearch').setAttribute('aria-expanded','false')}
 function showResults(local,places=[],note=''){hideSearch();const list=$('searchResults');list.replaceChildren();state.searchResults=[];const add=(item,label,detail,action)=>{const li=document.createElement('li'),b=document.createElement('button');b.type='button';b.innerHTML='<span>'+esc(label)+'</span><small>'+esc(detail)+'</small>';b.onclick=action;li.append(b);list.append(li);state.searchResults.push(b)};
  for(const line of N.lineSearch(D.allLines(),$('placeSearch').value))add({line},'קו '+line,'מסלולים ותחנות',()=>searchLine(line));
  for(const p of places)add(p,p.name,'מקום · OpenStreetMap',()=>choosePlace(p));for(const s of local)add(s,s.name,'תחנה '+s.code,()=>selectStop(s.code));
  if(note){const li=document.createElement('li');li.className='search-note';li.textContent=note;list.append(li)}list.hidden=!list.children.length;$('placeSearch').setAttribute('aria-expanded',String(!list.hidden));scheduleLayout();
 }
 function localSearch(){const text=$('placeSearch').value.trim().replace(/^תחנה\s*/,'');const c=state.map.getCenter();return N.stopSearch(state.stops,text,{lat:c.lat,lon:c.lng})}
 async function search(event){clearTimeout(searchTimer);event?.preventDefault();const q=$('placeSearch').value.trim();if(!q||(q.length<2&&!N.lineSearch(D.allLines(),q).some(line=>N.fold(line)===N.fold(q)))){toast('הקלד כתובת, תחנה או מספר קו');return;}
  saveSearch({kind:'query',label:q});const local=localSearch(),lines=N.lineSearch(D.allLines(),q),exact=lines.find(line=>N.fold(line)===N.fold(q).replace(/^קו\s*/,''));if(exact){await searchLine(exact);return;}const requestedStop=/^תחנה\s*(\d{1,7})$/.exec(q)?.[1]||q;if(/^\d{1,7}$/.test(requestedStop)&&state.stops.some(s=>s.code===requestedStop)){selectStop(requestedStop);return;}
  const revision=++state.searchRevision;searchController?.abort();searchController=new AbortController();$('searchSubmit').disabled=true;showResults(local,[],'מחפש כתובות ומקומות…');
  try{const raw=await json('./api/search?q='+encodeURIComponent(q),searchController.signal);if(revision!==state.searchRevision)return;showResults(local,raw.places||[],raw.places?.length?'':'לא נמצא מקום. נסה רחוב ועיר.');}
  catch(e){if(e.name==='AbortError'||revision!==state.searchRevision)return;showResults(local,[],'חיפוש כתובות לא זמין. אפשר לבחור תחנה.');}
  finally{if(revision===state.searchRevision)$('searchSubmit').disabled=false}
 }


 async function searchLine(line){
  const revision=++state.searchRevision;searchController?.abort();hideSearch();$('placeSearch').value='קו '+line;$('searchClear').hidden=false;$('searchSubmit').disabled=true;const list=$('searchResults');list.replaceChildren();const note=document.createElement('li');note.className='search-note';note.textContent='טוען מסלולים…';list.append(note);list.hidden=false;$('placeSearch').setAttribute('aria-expanded','true');
  try{
   const routes=await D.routesFor(line);if(revision!==state.searchRevision)return;
   list.replaceChildren();state.searchResults=[];const point=state.map.getCenter(),nearby=state.map.getZoom()>=11,groups=N.routeGroups(routes,nearby?{lat:point.lat,lon:point.lng}:null),header=document.createElement('li');header.className='search-history-head';header.textContent='קו '+line+' · '+groups.length+' מסלולים'+(nearby?' · קרובים קודם':'');list.append(header);
   const render=query=>{
    for(const row of [...list.querySelectorAll('.route-choice,.route-no-match')])row.remove();state.searchResults=[];
    const filtered=N.filterRouteGroups(groups,query);
    for(const group of filtered){const p=group.variants[0].properties,li=document.createElement('li'),b=document.createElement('button');li.className='route-choice';b.type='button';b.className='route-search-result';b.dataset.routeIdentity=group.key;
     b.innerHTML='<span>'+esc(group.origin)+' ← '+esc(group.destination)+'</span><small>'+esc(group.variants.length>1?group.variants.length+' חלופות':p.stopSequence.length+' תחנות')+' · מפעיל '+esc(p.agencyId)+'</small>';
     b.onclick=()=>{state.searchRevision++;hideSearch();previewRoute(String(line),String(p.routeId),String(p.agencyId),null,true);};li.append(b);list.append(li);state.searchResults.push(b);
    }
    if(!filtered.length){const empty=document.createElement('li');empty.className='search-note route-no-match';empty.textContent=groups.length?'לא נמצא מסלול. נסה שם תחנה אחר':'לא נמצאו מסלולים לקו הזה';list.append(empty);}scheduleLayout();
   };
   if(groups.length>8){const row=document.createElement('li'),filter=document.createElement('input');row.className='route-filter';filter.type='search';filter.id='routeFilter';filter.placeholder='סינון לפי יעד או תחנה';filter.setAttribute('aria-label','סינון מסלולי קו '+line+' לפי יעד או תחנה');filter.oninput=()=>render(filter.value);row.append(filter);list.append(row);}
   render('');
  }catch(e){if(revision!==state.searchRevision)return;list.replaceChildren();note.textContent='המסלולים לא זמינים כרגע. אפשר לנסות שוב';list.append(note);}finally{if(revision===state.searchRevision)$('searchSubmit').disabled=false;}
 }
 function previewFeatures(){return Number.isInteger(state.previewVariant)&&state.previewRoutes[state.previewVariant]?[state.previewRoutes[state.previewVariant]]:state.previewRoutes;}
 function renderRouteStops(){
  const output=$('routeStopsList'),routes=previewFeatures(),filter=$('findStop');
  output.replaceChildren();output.scrollTop=0;
  filter.hidden=routes.length!==1||routes[0].properties.stopSequence.length<7;
  const note=text=>{const p=document.createElement('p');p.className='route-stops-note';p.textContent=text;output.append(p)};
  if(routes.length!==1){note('בחר חלופה להצגת התחנות לפי הסדר');return;}
  const words=filter.hidden?[]:N.fold(filter.value).split(' ').filter(Boolean);
  const seq=routes[0].properties.stopSequence;
  for(const [i,stop]of seq.entries()){
   const title=N.fold(stop.name+' '+stop.code);
   if(!words.every(w=>title.includes(w)))continue;
   const row=document.createElement('button');row.type='button';row.dataset.routeStop=String(stop.code);
   row.innerHTML='<span class="route-stop-order">'+(i+1)+'</span><span>'+esc(stop.name)+'<small>תחנה '+esc(stop.code)+'</small></span><span class="stop-jump" aria-hidden="true">‹</span>';
   if(state.station?.code===String(stop.code))row.setAttribute('aria-current','true');
   row.onclick=()=>pickRouteStop(stop.code);output.append(row);
  }
  if(!output.childElementCount)note('לא נמצאה תחנה מתאימה במסלול הזה');
 }
 function mapPadding(){
  const narrow=root.innerWidth<=700,deck=$('controlDeck').getBoundingClientRect();
  const panel=!$('stationDock').hidden?$('stationDock'):!$('routePreview').hidden?$('routePreview'):null;
  const bottom=narrow&&panel?Math.max(0,root.innerHeight-panel.getBoundingClientRect().top):0;
  return {paddingTopLeft:[58,narrow?deck.bottom+14:40],paddingBottomRight:[narrow?20:deck.width+42,bottom+38]};
 }
 function drawPreview(fit=true){
  previewLayer.clearLayers();const features=previewFeatures(),f=features[0],line=state.previewFilter.line,collection={type:'FeatureCollection',features};
  const paths=L.geoJSON(collection,{interactive:false,style:feature=>({color:'#1765d7',weight:5,opacity:.9,dashArray:features.length>1||feature.properties.suspect?'8 7':null})}).addTo(previewLayer);
  const single=features.length===1,p=f.properties;
  $('routePreviewTitle').textContent=single?'קו '+line+' · '+p.origin+' ← '+p.destination:'קו '+line+' · '+features.length+' חלופות מסלול';
  $('routePreviewNote').textContent='מסלול מתוכנן'+(single?' · '+p.stopSequence.length+' תחנות':'')+(p.suspect?' · תוואי חריג':'');
  if(single){
   for(const [edge,stop] of [['מוצא',p.stopSequence[0]],['יעד',p.stopSequence.at(-1)]]){
    const end=edge==='יעד',title=edge+' · '+stop.name;
    const icon=L.divIcon({className:'route-endpoint'+(end?' destination':''),html:'<span>'+edge+'</span>',iconSize:[40,28],iconAnchor:[20,14]});
    L.marker([stop.lat,stop.lon],{icon,title,keyboard:true,zIndexOffset:50}).addTo(previewLayer).on('click',()=>pickRouteStop(stop.code));
   }
  }
  $('findStop').value='';renderRouteStops();renderStops();state.shortcuts?.update();scheduleLayout();
  if(fit){state.map.closePopup();state.map.fitBounds(paths.getBounds(),{...mapPadding(),maxZoom:16,animate:false});}
 }
 function clearPreview(restoreView=false){
  const active=!!state.previewFilter,view=state.previewView;
  state.previewView=null;state.previewRevision++;state.previewRoutes=[];state.previewFilter=null;state.previewVariant=null;
  previewLayer?.clearLayers();$('routePreview').hidden=true;
  if(!active)return;
  const layer=root.SafeBusApp.state.routeLayer;
  if(layer&&!state.map.hasLayer(layer))layer.addTo(state.map);
  $('stationDock').hidden=!state.station;
  if(restoreView&&view){
   $('placeSearch').value=state.station?.name||view.query||'';
   $('searchClear').hidden=!$('placeSearch').value;
   state.map.setView(view.center,view.zoom,{animate:false});
  }
  drawSelected();renderStops();renderArrivals();renderBuses();state.shortcuts?.update();scheduleLayout();
 }
 async function previewRoute(line,routeId,operatorRef,shapeId=null,standalone=false){
  if(standalone)closeStation(false);else clearPreview();
  const revision=state.previewRevision;
  try{
   const routes=await D.routesFor(line),match=routes.filter(f=>String(f.properties.routeId)===String(routeId)&&String(f.properties.agencyId)===String(operatorRef));
   if(revision!==state.previewRevision)return;
   if(!match.length){toast('לא נמצא מסלול תואם במאגר הנוכחי.');return;}
   const variant=shapeId!=null?match.findIndex(r=>String(r.properties.shapeId)===String(shapeId)):-1;
   state.previewView={center:state.map.getCenter(),zoom:state.map.getZoom(),query:$('placeSearch').value};
   state.previewRoutes=match;state.previewVariant=variant<0?null:variant;
   $('placeSearch').value='קו '+line;$('searchClear').hidden=false;
   state.previewFilter={line:String(line),routeId:String(routeId),operatorRef:String(operatorRef)};
   const previousLayer=root.SafeBusApp.state.routeLayer;if(previousLayer)state.map.removeLayer(previousLayer);
   selectedLayer.clearLayers();$('stationDock').hidden=true;renderArrivals();renderBuses();
   const f=match[0];
   saveSearch({kind:'route',label:('קו '+line+' · '+(match.length>1?match.length+' חלופות':f.properties.headsign||f.properties.destination)).slice(0,200),line:String(line),routeId:String(routeId),operatorRef:String(operatorRef)});
   const select=$('routeVariantSelect');select.replaceChildren(new Option('כל החלופות',''));
   for(const [i,r]of match.entries()){
    select.add(new Option(r.properties.origin+' ← '+r.properties.destination+' · '+r.properties.stopSequence.length+' תחנות',String(i)));
   }
   select.hidden=match.length<2;select.value=variant<0?'':String(variant);
   $('routeStops').open=false;$('routePreview').hidden=false;$('routePreview').scrollTop=0;
   $('closeRoutePreview').textContent=state.station?'לתחנה':'חזרה';
   drawPreview();
   clearTimeout(areaTimer);
   if(!state.station)refreshArea();
  }catch{if(revision===state.previewRevision){clearPreview(true);toast('לא ניתן לטעון כרגע את המסלול.');}}
 }
 function stopTraffic(message=''){
  state.trafficRevision++;state.trafficEnabled=false;clearInterval(trafficTimer);clearTimeout(trafficAgeTimer);
  if(state.traffic)state.map.removeLayer(state.traffic);state.traffic=null;
  $('trafficLayerToggle').setAttribute('aria-pressed','false');$('trafficLegend').hidden=true;state.trafficClock=null;state.trafficStatus=message?message:'off';
  if(message)toast(message);
 }
 async function toggleTraffic({automatic=false}={}){
  if(state.trafficEnabled){if(automatic)return;state.trafficWanted=false;try{localStorage.setItem('eifo-traffic-preference','off')}catch{}stopTraffic();return;}
  state.trafficWanted=true;if(!automatic)try{localStorage.setItem('eifo-traffic-preference','on')}catch{}
  const button=$('trafficLayerToggle'),note=$('trafficLayerNote'),revision=++state.trafficRevision;button.disabled=true;note.hidden=true;
  try{
   const config=await json('./api/traffic?kind=status');if(revision!==state.trafficRevision)return;state.trafficStatus=config.state||'configured';
   if(!config.available){const noCoverage=config.state==='coverage-unavailable';button.title=noCoverage?'TomTom מחובר · אין כיסוי בישראל':'טרם חובר לשרת DEV';if(noCoverage){note.textContent='אין כיסוי';note.hidden=false;}if(!automatic)toast(noCoverage?'אין כיסוי בישראל':'פקקים טרם חוברו לשרת DEV.');return;}
   if(config.state==='quota-exhausted'){button.title='מכסת TomTom נוצלה';if(!automatic)toast('מכסת TomTom נוצלה.');return;}button.title='הצג או הסתר פקקים';
   state.trafficEnabled=true;state.trafficStatus='loading';button.setAttribute('aria-pressed','true');
   const expire=code=>{if(revision!==state.trafficRevision)return;const empty=code==='TRAFFIC_NO_DATA';stopTraffic(empty?(automatic?'':'אין נתונים'):code==='TRAFFIC_QUOTA_EXHAUSTED'?'מכסת TomTom נוצלה.':code==='TRAFFIC_EXPIRED'?'תוקף הפקקים פג.':'פקקים אינם זמינים כרגע.');state.trafficStatus=empty?'no-data':code==='TRAFFIC_QUOTA_EXHAUSTED'?'quota-exhausted':code==='TRAFFIC_EXPIRED'?'expired':'unavailable';if(empty){note.textContent='אין נתונים';note.hidden=false;}};
   state.traffic=root.SafeBusTrafficTiles.create({onFailure:expire,onClock:clock=>{
    if(revision!==state.trafficRevision)return;if(clock.hasData!==true){state.trafficStatus='no-data';state.trafficClock=null;$('trafficLegend').hidden=true;return;}state.trafficStatus='active';note.hidden=true;state.trafficClock=clock;clearTimeout(trafficAgeTimer);$('trafficLegend').hidden=false;
    $('trafficClock').textContent='תגובת ספק '+new Date(clock.originatedAt).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit',second:'2-digit'});$('trafficClock').title='זמן תגובת הספק; זמן מדידת הכביש אינו מסופק';
   }});
   state.traffic.addTo(state.map);trafficAgeTimer=setTimeout(()=>expire(state.trafficStatus==='no-data'?'TRAFFIC_NO_DATA':'TRAFFIC_UNAVAILABLE'),12000);
   trafficTimer=setInterval(()=>{if(revision===state.trafficRevision&&state.traffic&&!document.hidden){$('trafficLegend').hidden=true;state.traffic.redraw();trafficAgeTimer=setTimeout(()=>expire(state.trafficStatus==='no-data'?'TRAFFIC_NO_DATA':'TRAFFIC_UNAVAILABLE'),12000);}},60000);
  }catch{stopTraffic(automatic?'':'פקקים אינם זמינים כרגע.');state.trafficStatus='unavailable';}finally{button.disabled=false}
 }
 function init(){if(state.ready||!root.SafeBusApp?.state.map)return;state.ready=true;state.map=root.SafeBusApp.state.map;$('map').addEventListener('click',e=>{const b=e.target.closest?.('[data-stop-choice]');if(b)pickRouteStop(b.dataset.stopChoice);const route=e.target.closest?.('[data-bus-route]');if(route)previewRoute(route.dataset.busLine,route.dataset.busRoute,route.dataset.busOperator)});state.map.removeLayer(root.SafeBusApp.state.vehicleLayer);state.map.createPane('trafficPane');state.map.getPane('trafficPane').style.zIndex=350;state.map.getPane('trafficPane').style.pointerEvents='none';stopsLayer=L.layerGroup().addTo(state.map);busesLayer=L.layerGroup().addTo(state.map);selectedLayer=L.layerGroup().addTo(state.map);previewLayer=L.layerGroup().addTo(state.map);$('closeRoutePreview').onclick=()=>clearPreview(true);$('routeVariantSelect').onchange=()=>{state.previewVariant=$('routeVariantSelect').value===''?null:Number($('routeVariantSelect').value);drawPreview();state.shortcuts?.update()};$('countryView').onclick=()=>{closeStation();state.map.fitBounds(L.latLngBounds(state.stops.map(s=>[s.lat,s.lon])),{padding:[20,110],animate:false});};
  state.stops=catalogStops();try{state.searchHistory=N.searchHistory(JSON.parse(localStorage.getItem('eifo-search-history')||'[]'))}catch{}
  try{const p=JSON.parse(localStorage.getItem('eifo-national-map')||'null');if(p&&C.validCoord(p.lat,p.lon)&&p.zoom>=7&&p.zoom<=19)state.map.setView([p.lat,p.lon],p.zoom,{animate:false})}catch{}

  $('searchClear').onclick=()=>{state.searchRevision++;searchController?.abort();$('searchSubmit').disabled=false;$('placeSearch').value='';$('searchClear').hidden=true;showHistory();$('placeSearch').focus()};$('searchForm').onsubmit=search;$('placeSearch').onfocus=e=>{state.map.closePopup();if(!$('searchResults').contains(e.relatedTarget))showHistory()};$('placeSearch').oninput=()=>{$('searchClear').hidden=!$('placeSearch').value;state.searchRevision++;searchController?.abort();$('searchSubmit').disabled=false;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(!$('placeSearch').value.trim())showHistory();else showResults(localSearch(),[],$('placeSearch').value.trim().length>=2?'לחיפוש כתובת, לחץ חיפוש או Enter':'')},160)};
  $('placeSearch').onkeydown=e=>{if(e.key==='Escape'){cancelSearch();hideSearch()};if(e.key==='ArrowDown'&&!$('searchResults').hidden&&state.searchResults.length){e.preventDefault();state.searchResults[0].focus()}};$('searchResults').onkeydown=e=>{const i=state.searchResults.indexOf(document.activeElement);if(e.key==='Escape'){const menu=$('searchResults').dataset.menu;cancelSearch();hideSearch();$(menu==='near'?'nearbyOpen':menu==='saved'?'favoritesOpen':'placeSearch').focus();hideSearch();return}if(e.target.id==='routeFilter'&&e.key!=='ArrowDown')return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();state.searchResults[(i+(e.key==='ArrowDown'?1:-1)+state.searchResults.length)%state.searchResults.length]?.focus()}};
  $('stationLineSelect').onchange=()=>selectLine($('stationLineSelect').value||null);$('closeStation').onclick=()=>closeStation();$('stationRefresh').onclick=refreshStation;$('dockToggle').onclick=()=>{const hide=!$('stationBody').hidden;$('stationBody').hidden=hide;$('stationDock').classList.toggle('minimized',hide);$('dockToggle').setAttribute('aria-expanded',String(!hide))};
  $('stationsToggle').onclick=()=>{state.showStops=!state.showStops;$('stationsToggle').setAttribute('aria-pressed',String(state.showStops));renderStops()};$('busesToggle').onclick=()=>{state.showBuses=!state.showBuses;if(!state.showBuses&&!state.station){areaController?.abort();state.areaRevision++;state.busy=false;}$('busesToggle').setAttribute('aria-pressed',String(state.showBuses));renderBuses();if(state.showBuses&&!state.station)refreshArea()};$('trafficLayerToggle').onclick=toggleTraffic;
  $('nationalFocus').onclick=()=>{const list=visibleVehicles();if(list.length){const bounds=L.latLngBounds(list.map(v=>[v.lat,v.lon]));if(state.station)bounds.extend([state.station.lat,state.station.lon]);state.map.fitBounds(bounds.pad(.08),{...mapPadding(),maxZoom:17,animate:false})}};
  $('myLocation').onclick=()=>{if(!navigator.geolocation){toast('הדפדפן אינו תומך בקבלת מיקום');return;}navigator.geolocation.getCurrentPosition(p=>{if(!C.validCoord(p.coords.latitude,p.coords.longitude)){toast('המיקום מחוץ לתחום המפה הארצית');return;}closeStation();state.map.setView([p.coords.latitude,p.coords.longitude],16,{animate:false})},()=>toast('לא התקבל מיקום. אפשר לחפש כתובת או להזיז את המפה.'),{enableHighAccuracy:false,timeout:10000,maximumAge:60000})};
  $('map').addEventListener('toggle',e=>{if(!e.target.matches?.('.bus-source'))return;for(const m of state.markers.values()){const popup=m.getPopup();if(m.isPopupOpen()&&popup.getElement()?.contains(e.target)){updateOpenPopup(m);break;}}},true);
  state.map.on('autopanstart',()=>{state.popupPanning=true;clearTimeout(areaTimer)});state.map.on('movestart',()=>{if(!state.station&&!state.popupPanning){areaController?.abort();state.areaRevision++;state.busy=false;renderBuses()}});state.map.on('moveend',()=>{renderStops();saveMap();if(state.popupPanning){state.popupPanning=false;return;}clearTimeout(areaTimer);areaTimer=setTimeout(refreshArea,550)});state.map.on('click',()=>{cancelSearch();hideSearch()});
  $('direction').addEventListener('change',()=>{if(!state.station||!state.line)return;state.routeId=String(root.SafeBusApp.state.allRoutes[Number($('direction').value)]?.properties.routeId||'');state.operatorRef=String(root.SafeBusApp.state.allRoutes[Number($('direction').value)]?.properties.agencyId||'');if(root.SafeBusApp.state.stopMarker)state.map.removeLayer(root.SafeBusApp.state.stopMarker);state.shortcuts?.update();renderArrivals();renderBuses();renderStops()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(state.trafficEnabled){stopTraffic();toggleTraffic();}state.station?refreshStation():refreshArea()}});setInterval(()=>{if(!document.hidden&&!state.busy){if(!state.station)refreshArea();else if(!(state.retryStationAt>Date.now()))refreshStation()}},20000);setInterval(()=>{if(state.ready&&!document.hidden){renderArrivals();renderBuses()}},15000);renderStops();refreshArea();const params=new URL(location.href).searchParams,a=Number(params.get('lat')),b=Number(params.get('lon'));if(params.has('lat')&&params.has('lon')&&C.validCoord(a,b))state.map.setView([a,b],15,{animate:false});try{state.trafficWanted=localStorage.getItem('eifo-traffic-preference')!=='off'}catch{}if(params.get('traffic')==='1')state.trafficWanted=true;if(state.trafficWanted)toggleTraffic({automatic:true});$('catalogStatus').textContent=state.stops.length.toLocaleString('he-IL')+' תחנות · '+D.allLines().length+' קווים';$('importStatus').textContent='GTFS '+D.version();$('trafficApply').onclick=()=>{root.SafeBusApp.setPanel(false);toggleTraffic()};
  $('moreArrivals').onclick=()=>{state.arrivalLimit+=12;renderArrivals()};
  $('findStop').oninput=renderRouteStops;
  state.shortcuts=root.SafeBusJourney.connect({state,selectStop,previewRoute,hideSearch,cancelSearch,toast,layout:scheduleLayout});
  const observer=new ResizeObserver(scheduleLayout);for(const id of ['controlDeck','stationDock','routePreview'])observer.observe($(id));root.addEventListener('resize',scheduleLayout);root.visualViewport?.addEventListener('resize',scheduleLayout);root.addEventListener('online',()=>{setText($('connectivityNote'),'');state.station?refreshStation():refreshArea()});root.addEventListener('offline',()=>setText($('connectivityNote'),'לא מקוון'));setText($('connectivityNote'),navigator.onLine?'':'לא מקוון');$('dataRetry').hidden=true;$('searchSubmit').disabled=false;scheduleLayout();

 }
 async function services(){const status=$('trafficConnectionStatus');if(!status)return;status.textContent='בודק חיבור…';try{const config=await json('./api/traffic?kind=status');if(!state.trafficEnabled)state.trafficStatus=config.state;status.textContent=config.state==='coverage-unavailable'?'TomTom מחובר · אין כיסוי בישראל':state.trafficStatus==='no-data'?'מחובר · אין נתונים באזור':!config.available?'טרם חובר לשרת DEV':config.state==='quota-exhausted'?'המכסה נוצלה':state.trafficStatus==='active'?'פעיל במפה':state.trafficEnabled?'מחובר · בודק נתונים':'מחובר · שכבה כבויה';}catch{status.textContent='הבדיקה לא זמינה';}}
 function diagnosticText(){
  const app=root.SafeBusApp.state,data=state.station?state.stationData:state.areaData,rows=state.showBuses?visibleVehicles():[],error=state.station?state.stationError:state.areaError;
  const routes=state.previewRoutes.length?previewFeatures():app.route?[app.route]:[],points=routes.reduce((n,r)=>n+(r.geometry?.coordinates?.length||0),0),stamp=at=>at||'חסר';
  const traffic=!state.trafficEnabled&&state.trafficStatus==='unknown'?'טרם נבדק':state.trafficStatus==='coverage-unavailable'?'TomTom מחובר · אין כיסוי בישראל':state.trafficStatus==='no-data'?'אין נתונים באזור':state.trafficStatus==='expired'?'מידע פג':state.trafficStatus==='not-connected'?'טרם חובר לשרת DEV':state.trafficStatus==='active'?'פעיל · TomTom':state.trafficStatus==='configured'||state.trafficStatus==='off'?'כבוי':state.trafficStatus==='quota-exhausted'?'המכסה נוצלה':state.trafficStatus==='loading'?'טוען':state.trafficStatus==='unavailable'?'לא זמין':state.trafficStatus;
  return ['איפה בטוח? DEV-10.0.0 — מצב המערכת',state.station?'תחנה '+state.station.code+(state.line?' · קו '+state.line:' · כל הקווים'):'אזור המפה · ללא תחנה נבחרת','מפה: '+(app.tileSource||'טרם נטענה'),'GTFS: '+D.version()+' · '+(routes.length?routes.length+' תוואים · '+points+' נקודות':'ללא תוואי נבחר'),'אוטובוסים: '+rows.length+(state.showBuses?' דיווחים עדכניים':' · שכבה מוסתרת'),'תחזיות: '+(state.station?$('stationArrivals').querySelectorAll('.station-arrival').length+' עדכניות':'לפי תחנה'),'מקור: '+(error?'כשל · '+error:data?'תגובה התקבלה':state.busy?'בודק':'טרם נבדק'),'תגובת מקור: '+stamp(data?.sourceResponseAt),'זמן דיווח ראשון: '+stamp(rows[0]?.sourceObservedAt),'צילום ארכיון: '+stamp(rows[0]?.snapshotAt),'פקקים: '+traffic,...(state.trafficClock?['תגובת TomTom: '+state.trafficClock.originatedAt]:[]),'שרת: DEV · LIVE-WORK מקור נפרד','כתובת: '+location.origin+location.pathname].join('\n');
 }
 async function diagnose(){
  const out=$('diagnostic');out.textContent=diagnosticText()+'\n\nבודק חיבור…';$('diagnose').disabled=true;
  try{
   const probes=await Promise.all([['LIVE-WORK דרך DEV','./api/live?kind=health'],['TomTom','./api/traffic?kind=status']].map(async([name,url])=>{try{const r=await json(url);if(name==='TomTom'){if(!state.trafficEnabled)state.trafficStatus=r.state;return name+': '+(r.state==='coverage-unavailable'?'מחובר · אין כיסוי בישראל':r.available?'מחובר':'טרם חובר לשרת DEV')}return name+': נגיש'}catch{return name+': לא זמין'}}));
   if(state.station)await refreshStation();else await refreshArea();
   out.textContent=diagnosticText()+'\n\nבדיקות חיבור:\n'+probes.join('\n');
  }finally{$('diagnose').disabled=false;}
 }
 async function retryData(){const button=$('dataRetry');button.disabled=true;setText($('nationalBusCount'),'טוען תחנות…');try{await D.init();init();button.hidden=true;$('notice').hidden=true;clearTimeout(state.toastTimer);}catch{loadError();}finally{button.disabled=false;}}
 function loadError(){ $('dataRetry').hidden=false;$('dataRetry').onclick=retryData;$('nationalBusCount').textContent='מאגר התחנות לא זמין';$('importStatus').textContent='הטעינה נכשלה';toast('לא ניתן לטעון תחנות. נסה לרענן.'); }

 root.SafeBusNational={state,init,selectStop,selectLine,closeStation,refreshArea,refreshStation,renderStops,renderBuses,search,searchLine,toggleTraffic,services,previewRoute,stopTraffic,diagnosticText,diagnose,loadError,retryData,scheduleLayout};
})(window);
