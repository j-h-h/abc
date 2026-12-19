'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');

(async()=>{
 const base=path.resolve(__dirname,'../dist'),server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'),file=path.resolve(base,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
  try{
   if(!file.startsWith(base+path.sep))throw Error('outside dist');
   const type={'.json':'application/json','.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)];
   const bytes=await fs.readFile(file);
   res.writeHead(200,{'Content-Type':type||'application/octet-stream'});res.end(bytes);
  }catch{res.writeHead(404);res.end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true});
 let page;
 try{
  const root='http://127.0.0.1:'+server.address().port,errors=[];
  const p=page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/New_York',hasTouch:true});
  p.setDefaultTimeout(6000);
  p.on('pageerror',e=>errors.push(e.message));
  let frame=null,delay=false,resolveStop,started;
  const historyCalls=[];
  await p.addInitScript(()=>{
   window.shared=null;
   Object.defineProperty(navigator,'share',{value:async data=>window.shared=data});
  });
  await p.route('**/*',async route=>{
   const url=new URL(route.request().url()),q=url.searchParams;
   if(url.origin!==root)return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e5edef"/></svg>'});
   if(url.pathname==='/api/dataset')return route.fulfill({contentType:'application/json',path:path.join(base,'data',q.get('file'))});
   if(url.pathname==='/api/national'){
    if(q.get('kind')==='area')return route.fulfill({json:{schemaVersion:1,vehicles:[],bbox:q.get('bbox').split(',').map(Number)}});
    if(delay)await new Promise(r=>{resolveStop=r;started()});
    return route.fulfill({json:frame||{schemaVersion:1,arrivals:[],vehicles:[],routes:[],stopCode:q.get('stopCode')}});
   }
   if(url.pathname==='/api/traffic')return route.fulfill({json:{state:'coverage-unavailable',available:false}});
   if(url.pathname==='/api/live'&&q.get('kind')==='history'){
    const vehicleRef=q.get('vehicleRef'),operatorRef=q.get('operatorRef'),offset=Number(q.get('offset'));
    const id={vehicleRef,operatorRef,vehicleKey:'il-mot-siri:'+operatorRef+':'+vehicleRef};
    const to=q.get('to')||new Date().toISOString(),from=q.get('from')||new Date(Date.parse(to)-86400000).toISOString();
    const t=new Date((Date.parse(from)+Date.parse(to))/2).toISOString();
    historyCalls.push({from,to,offset});
    return route.fulfill({json:{schemaVersion:1,...id,from,to,
     rides:[{...id,routeId:'34120',rideId:'392',scheduledStartAt:t,sourceObservedAt:null,gpsMeasuredAt:null,clockType:'scheduled-trip-start',evidenceKind:'archive-vehicle-trip-association'}],
     observations:[{...id,observationId:'obs-'+offset,rideId:'392',routeId:'34120',gpsMeasuredAt:null,sourceObservedAt:t,clockType:'source-report',lat:31.75,lon:35.2}],
     observationStatus:'available',nextOffset:offset?null:200}});
   }
   if(url.pathname==='/api/live')return route.fulfill({status:503,json:{error:'TEST_UNAVAILABLE'}});
   return route.continue();
  });
  const ready=()=>p.waitForFunction(()=>window.SafeBusNational?.state.ready);
  const snap=async name=>{await p.waitForTimeout(250);await p.screenshot({path:'dev-national-journey-'+name+'.png'})};
  const data=JSON.parse(await fs.readFile(path.join(base,'data/line/72.json'),'utf8'));
  const ref=data.find(r=>r.c.includes('2360'));
  await p.goto(root+'/?stop=2360&line=72&operatorRef='+ref.a+'&routeId='+ref.r);
  await ready();
  await p.waitForFunction(()=>SafeBusApp.state.route?.properties.line==='72'&&!SafeBusNational.state.busy);
  const identity=await p.evaluate(()=>{
   const r=SafeBusApp.state.route.properties,s=SafeBusNational.state.station;
   return {line:r.line,routeId:String(r.routeId),operatorRef:String(r.agencyId),lat:s.lat,lon:s.lon,headsign:r.headsign};
  });
  const at=age=>new Date(Date.now()-age*1000).toISOString();
  const trip=(i,age)=>({...identity,stopCode:'2360',directionVerified:true,directionEvidence:'exact-line-ref+operator+stop-sequence+destination',realtime:true,etaKind:'reported-live',source:'mot-siri-via-curlbus',vehicleRef:'demo'+i,tripId:'trip'+i,sourceObservedAt:at(age),sourceResponseAt:at(4),reportedArrivalAt:at(-20-i*300)});
  const arrivals=Array.from({length:16},(_,i)=>trip(i,[12,90,152][i%3]));
  frame={schemaVersion:1,stopCode:'2360',routes:[identity],sourceResponseAt:at(4),arrivals,vehicles:arrivals.slice(0,3).map((v,i)=>({...v,clockType:'source-report',gpsMeasuredAt:null,lat:v.lat+.001+i*.0015,lon:v.lon+(1-i)*.002}))};
  await p.evaluate(()=>SafeBusNational.refreshStation());
  assert.equal(await p.locator('.station-arrival').count(),12);
  assert.deepEqual(await p.locator('.station-arrival').evaluateAll(nodes=>nodes.slice(0,3).map(n=>n.dataset.updateLevel)),['fresh','aging','old']);
  assert.equal(await p.locator('[data-arrival-minutes]').first().innerText(),'כעת');
  await snap('station');
  await p.click('#moreArrivals');
  assert.equal(await p.locator('.station-arrival').count(),16);
  await p.click('#stationFavorite');
  await p.click('#stationShare');
  const stopUrl=await p.evaluate(()=>window.shared.url);
  for(const param of ['operatorRef','routeId','line'])assert.equal(new URL(stopUrl).searchParams.get(param),identity[param]);
  await p.locator('.station-arrival').first().click();
  await p.locator('.bus-report').waitFor();
  assert.equal(await p.evaluate(()=>SafeBusNational.state.openVehicleId),identity.operatorRef+':demo0');
  await snap('vehicle');
  const metrics=await p.evaluate(()=>{
   const {state:s,renderBuses}=SafeBusNational;
   const original=s.stationData.vehicles,clean={...original[0]},m=s.markers.get(s.openVehicleId),report=m._reportElement,popup=m.getPopup();
   report.querySelector('details').open=true;
   const samples=Array.from({length:499},(_,i)=>({...clean,vehicleRef:'stress-'+i,tripId:String(i+500),lat:clean.lat+((i%25)-12)*.00018,lon:clean.lon+(Math.floor(i/25)-10)*.00020}));
   s.stationData.vehicles=[clean,...samples];
   let start=performance.now();renderBuses();const first=performance.now()-start,refs=[...s.markers.values()].map(m=>m.getElement().firstChild);
   const times=[];
   for(let frame=0;frame<8;frame++){
    const t=performance.now();for(const v of s.stationData.vehicles)v.lat+=.00001;
    renderBuses();times.push(performance.now()-t);
   }
   const result={first,average:times.reduce((x,y)=>x+y,0)/8,count:s.markers.size,
    attached:m.isPopupOpen()&&m.getPopup()===popup&&popup.getLatLng().equals(m.getLatLng())&&report===m._reportElement&&report.querySelector('details').open,
    unchangedLabels:[...s.markers.values()].every((m,i)=>m.getElement().firstChild===refs[i]),
    reportBodies:[...s.markers.values()].filter(m=>m._reportElement.hasChildNodes()).length};
   s.stationData.vehicles=original;report.querySelector('details').open=false;renderBuses();
   return result;
  });
  console.log('SYNTHETIC: 500 markers over eight frames',metrics);
  assert.equal(metrics.count,500);assert.equal(metrics.attached,true);assert.equal(metrics.unchangedLabels,true);assert.equal(metrics.reportBodies,1);

  await p.click('[data-vehicle-history]');
  await p.locator('#archiveResults .archive-summary').waitFor();
  assert.equal(await p.locator('#archiveVehicleRef').inputValue(),'demo0');
  assert.equal(await p.locator('#archiveOperatorRef').inputValue(),identity.operatorRef);
  await p.click('[data-days="1"]');
  await p.locator('#archiveResults .archive-summary').waitFor();
  const day=await p.locator('#archiveFrom').inputValue();
  assert.equal(await p.locator('#archiveTo').inputValue(),day);
  assert.equal(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem',hourCycle:'h23',dateStyle:'short',timeStyle:'short'}).format(new Date(historyCalls.at(-1).from)),day+' 00:00');
  assert.equal(await p.locator('.archive-table').count(),2);
  await p.click('#archiveMore');
  await p.locator('#archiveMore').waitFor({state:'hidden'});
  assert.equal(historyCalls.at(-1).from,historyCalls.at(-2).from);
  assert.equal(historyCalls.at(-1).to,historyCalls.at(-2).to);
  assert.match(await p.locator('.archive-summary').innerText(),/2 דיווחי מיקום/);
  await p.locator('.archive-summary').scrollIntoViewIfNeeded();
  await snap('history');
  await p.fill('#archiveVehicleRef','new');
  assert.equal(await p.locator('.archive-table').count(),0);
  await p.keyboard.press('Escape');
  await p.locator('#panel').waitFor({state:'hidden'});
  await p.click('[data-bus-route]');
  await p.locator('#routePreview').waitFor();
  await p.click('#routeFavorite');
  await p.click('#routeShare');
  const routeUrl=await p.evaluate(()=>window.shared.url);
  assert.equal(new URL(routeUrl).searchParams.has('stop'),false);
  await p.click('#routeStops summary');
  await p.fill('#findStop','2360');
  assert.ok(await p.locator('[data-route-stop="2360"]').count()>0);
  await snap('route');
  const waiting=new Promise(resolve=>started=resolve);
  delay=true;
  await p.locator('[data-route-stop="2360"]').first().click();
  await p.waitForFunction(()=>SafeBusNational.state.busy&&SafeBusApp.state.route?.properties.line==='72');
  assert.equal(await p.locator('#stationLineSelect').inputValue(),'72','slow ETA requests must not delay route filtering');
  await Promise.race([waiting,p.waitForTimeout(2500)]);assert.ok(resolveStop);
  delay=false;resolveStop();
  await p.waitForFunction(()=>!SafeBusNational.state.busy);
  await p.goto(root);await ready();await p.click('#favoritesOpen');
  assert.equal(await p.locator('.shortcut').count(),2);
  await snap('saved');
  await p.locator('.shortcut').first().click();
  await p.locator('#routePreview').waitFor();
  await p.goto(routeUrl);await ready();await p.locator('#routePreview').waitFor();
  assert.equal(await p.evaluate(()=>SafeBusNational.state.previewFilter.operatorRef),identity.operatorRef);
  await p.goto(stopUrl);await ready();await p.waitForFunction(()=>SafeBusApp.state.route?.properties.line==='72');
  await p.click('#nearbyOpen');
  assert.match(await p.locator('.shortcut').first().innerText(),/2360/);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#searchResults').isVisible(),false);
  for(const viewport of [{width:320,height:568},{width:360,height:740},{width:844,height:390},{width:1440,height:900}]){
   await p.setViewportSize(viewport);await p.waitForTimeout(200);
   await snap('size-'+viewport.width);
   assert.deepEqual(await p.evaluate(()=>['stationDock','controlDeck','stationBody'].flatMap(id=>{
    const el=document.getElementById(id),rect=el.getBoundingClientRect();
    const overflow=rect.left<0||rect.right>innerWidth+1||rect.bottom>innerHeight+1||el.scrollWidth>el.clientWidth+1;
    return overflow?[{id,width:innerWidth,left:rect.left,right:rect.right,bottom:rect.bottom,content:el.scrollWidth,available:el.clientWidth}]:[];
   })),[],'The entire station UI must be usable without horizontal scrolling');
  }
  // The first online session installs the actual worker, then reloads a deep link offline.
  await p.evaluate(async()=>{
   await navigator.serviceWorker.register('./sw.js');
   await navigator.serviceWorker.ready;
  });
  await p.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  await p.unrouteAll({behavior:'ignoreErrors'});
  await p.context().setOffline(true);
  await p.reload({waitUntil:'domcontentloaded'});await ready();
  await p.waitForFunction(()=>SafeBusApp.state.route?.properties.line==='72');
  assert.equal(await p.locator('.station-arrival').count(),0,'Never serve live reports from the offline cache');
  assert.deepEqual(errors,[]);
  console.log('PASS: official local GTFS with simulated arrivals, vehicle match, slow station, saved stops/routes, share links, archive pagination, nearby, responsive layouts and offline reload');
 }catch(e){await page?.screenshot({path:'dev-national-journey-error.png'});throw e}
 finally{await browser.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
