'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
(async()=>{const {normalizeArea,validBBox,createNationalProviders}=await import('../backend/national/providers.mjs');const now=Date.parse('2026-10-09T13:10:30Z'),bbox=[34.75,32.03,34.85,32.12],row={id:1,recorded_at_time:'2026-10-09T13:10:15Z',siri_snapshot__snapshot_id:'2026/10/09/13/10',lon:34.79,lat:32.08,siri_route__operator_ref:15,siri_route__line_ref:23397,siri_ride__id:123,siri_ride__vehicle_ref:'100',bearing:45};
assert.equal(normalizeArea([row,row],bbox,now).vehicles.length,1);for(const change of [{recorded_at_time:'2038-01-14T17:22:21Z'},{siri_snapshot__snapshot_id:'2026/03/19/19/26'},{recorded_at_time:'2026-10-09T12:00:00Z'},{lon:35.2},{siri_ride__vehicle_ref:null},{siri_route__operator_ref:null}])assert.equal(normalizeArea([{...row,...change}],bbox,now).vehicles.length,0,JSON.stringify(change));
assert.equal(normalizeArea([row,{...row,siri_route__operator_ref:3}],bbox,now).vehicles.length,2,'Vehicle identities are scoped by operator');assert.equal(validBBox([34,29,36,34]),false);assert.equal(validBBox(bbox),true);
const window={},ctx={window,Date,Number,String,Map,console};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'../national-contract.js'),'utf8'),ctx);const N=window.SafeBusNationalContract,vehicle=normalizeArea([row],bbox,now).vehicles[0];assert.equal(N.area({schemaVersion:1,bbox,vehicles:[vehicle]},bbox,{now}).vehicles.length,1);assert.equal(N.vehicles([{...vehicle,gpsMeasuredAt:new Date(now).toISOString()}],{now}).length,0);assert.throws(()=>N.area({schemaVersion:1,bbox:[34,30,35,31],vehicles:[]},bbox));
for(const speed of [0,32,160]){const v=normalizeArea([{...row,velocity:speed}],bbox,now).vehicles[0];assert.equal(v.reportedSpeedKmh,speed,'MOT velocity is already km/h; zero is valid');assert.equal(N.vehicles([v],{now})[0].reportedSpeedKmh,speed);assert.equal(N.vehicles([v],{now})[0].velocity,null,'Reported speed must not become independent GPS evidence');}
for(const speed of [-1,161,'32',null,undefined,NaN,Infinity])assert.equal(normalizeArea([{...row,velocity:speed}],bbox,now).vehicles[0].reportedSpeedKmh,null);
for(const [bearing,expected]of [[0,0],[90,90],[180,180],[270,270],[360,0],[42.5,42.5]]){const v=normalizeArea([{...row,bearing}],bbox,now).vehicles[0];assert.equal(v.bearing,expected);assert.equal(N.vehicles([v],{now})[0].bearing,expected);}
for(const bearing of [null,undefined,'90',false,-1,361,NaN,Infinity,-Infinity]){const v=normalizeArea([{...row,bearing}],bbox,now).vehicles[0];assert.equal(v.bearing,null);assert.equal(N.vehicles([{...vehicle,bearing}],{now})[0].bearing,null);}
const fast=normalizeArea([{...row,velocity:32}],bbox,now).vehicles[0];for(const change of [{speedUnit:'m/s'},{speedEvidence:null},{speedObservedAt:new Date(now).toISOString()},{reportedSpeedKmh:161}])assert.equal(N.vehicles([{...fast,...change}],{now})[0].reportedSpeedKmh,null);
// Synthetic regression: partial or failed refreshes cannot renew a vehicle's original observation.
const older={...vehicle,vehicleRef:'retained'},newer={...vehicle,lat:32.081,tripId:'nextTrip',sourceObservedAt:new Date(now-5000).toISOString()};
const frame=vehicles=>({schemaVersion:1,bbox,vehicles});
let merged=N.mergeArea(frame([vehicle,older]),frame([newer]),bbox,{now});
assert.equal(merged.vehicles.length,2,'A partial area frame preserves fresh absent vehicles');
assert.equal(merged.vehicles.find(v=>v.vehicleRef===vehicle.vehicleRef).tripId,'nextTrip');
assert.equal(merged.vehicles.find(v=>v.vehicleRef==='retained').sourceObservedAt,older.sourceObservedAt,'Retention must preserve the original clock');
assert.equal(N.mergeArea(frame([vehicle]),frame([{...newer,operatorRef:'3'}]),bbox,{now}).vehicles.length,2,'Operator identity remains separate');
assert.equal(N.mergeArea(frame([vehicle]),frame([{...newer,lon:35.2}]),bbox,{now}).vehicles.length,0,'A newer out-of-view report must remove an old in-view position');
assert.equal(N.mergeArea(frame([vehicle]),frame([]),bbox,{now:now+181000}).vehicles.length,0,'An empty frame cannot extend the observation lifetime');
assert.equal(N.mergeArea(frame([]),frame([{...vehicle,sourceObservedAt:'2038-01-01T00:00:00Z'}]),bbox,{now}).vehicles.length,0,'Future observations stay rejected');
const destinations=[{operatorRef:'15',routeId:'23397',line:'5',headsign:'יעד א'},{operatorRef:'3',routeId:'23397',line:'5',headsign:'יעד אחר'}];assert.equal(N.routeMeta(vehicle,destinations).headsign,'יעד א');assert.equal(N.routeMeta({...vehicle,operatorRef:'97'},destinations),null,'Shared route numbers do not establish a destination across operators');assert.equal(N.routeMeta(vehicle,[],{'15:23397':{headsign:'יעד האינדקס'}}).headsign,'יעד האינדקס');
const stops=[{code:'200',name:'תחנה חיפה',search:N.fold('תחנה חיפה 200'),lat:32.8,lon:35},{code:'300',name:'תחנה אילת',search:N.fold('תחנה אילת 300'),lat:29.6,lon:34.95}];assert.equal(N.stopSearch(stops,'אילת')[0].code,'300');assert.equal(N.stopSearch(stops,'200')[0].code,'200');
const {decodePolyline}=await import('../backend/national/geometry.mjs');function encode(points){let a=0,b=0,out='';for(const [lon,lat]of points){const x=Math.round(lat*1e6),y=Math.round(lon*1e6);for(const delta of [x-a,y-b]){let n=delta<0?~(delta<<1):delta<<1;while(n>=32){out+=String.fromCharCode((32|(n&31))+63);n>>=5}out+=String.fromCharCode(n+63)}a=x;b=y}return out}
const shape=encode([[34.79,32.08],[34.8,32.09],[34.81,32.1]]);assert.equal(decodePolyline(shape).length,3);const station='20000',catalog={schema:2,stops:{[station]:[32.08,34.79,'תל אביב'],30000:[32.1,34.81,'יעד']},served:{[station]:['5','18']}};
const source={timestamp:new Date(now-1000).toISOString(),visits:{[station]:['5','18'].map((line,i)=>({stop_code:station,line_name:line,line_id:String(101+i),operator_id:15,destination_id:'30000',timestamp:new Date(now-5000).toISOString(),eta:new Date(now+300000).toISOString(),vehicle_ref:'v'+i,trip_id:'t'+i,location:{lat:32.09,lon:34.8}}))}};
const calls=[],p=createNationalProviders({now:()=>now,fetchImpl:async url=>{calls.push(url);if(url.endsWith('version.json'))return Response.json({version:'0123456789abcdef'});if(url.includes('catalog.json'))return Response.json(catalog);if(url.includes('curlbus.app'))return Response.json(source);const m=/line\/(5|18)\.json/.exec(url);if(m)return Response.json([{r:m[1]==='5'?'101':'102',a:15,d:0,c:[station,'30000'],x:shape,h:'יעד'}]);throw Error('unexpected '+url)}});
await assert.rejects(p.station('987654'),/UNKNOWN_STOP/);
assert.ok(!calls.some(url=>url.includes('curlbus.app')),'Unknown stops must not take provider capacity');
const data=await p.station(station);assert.equal(data.arrivals.length,2,'Every reported line at a national station is matched');assert.equal(data.vehicles.length,2);assert.equal(N.station(data,station,{now}).arrivals.length,2);assert.equal(N.station({...data,arrivals:[{...data.arrivals[0],operatorRef:3}]},station,{now}).arrivals.length,0);assert.throws(()=>N.station(data,'99999',{now}));
assert.equal(N.station({...data,sourceResponseAt:new Date(now+60000).toISOString()},station,{now}).vehicles.length,0,'Future source frame must clear its vehicles');
const old=global.fetch;let requests=0;global.fetch=async()=>{requests++;throw Error('should not fetch')};try{for(const [file,query]of [['national','kind=area&bbox=34,29,36,34'],['national','kind=station&stopCode=20000&url=https://bad.example'],['search','q=x'],['dataset','file=../secrets'],['dataset','file=version.json&url=https://bad.example']]){const {GET}=await import('../api/'+file+'.mjs');assert.equal((await GET(new Request('https://example.com/api/'+file+'?'+query))).status,400);}const {GET}=await import('../api/traffic.mjs');assert.equal((await GET(new Request('https://example.com/api/traffic?kind=status'))).status,200);assert.equal((await GET(new Request('https://example.com/api/traffic?z=14&x=1&y=1'))).status,503);assert.equal(requests,0)}finally{global.fetch=old}
assert.equal(N.routeMeta({operatorRef:'7',routeId:'9',line:'72'},[],{'7:9':{line:'73',headsign:'wrong'}}),null,'Contradictory line metadata cannot supply a guessed destination');
let history=N.rememberSearch([],{kind:'place',label:'נצרת',lat:32.7,lon:35.3});history=N.rememberSearch(history,{kind:'stop',label:'תחנה',code:'23014'});history=N.rememberSearch(history,{kind:'place',label:'נצרת',lat:32.701,lon:35.301});assert.equal(history.length,2);assert.equal(history[0].lat,32.701);assert.equal(N.searchHistory([{kind:'place',label:'invalid',lat:0,lon:0},{kind:'stop',label:'invalid',code:'../secrets'},{kind:'query',label:'  '},null]).length,0);for(let i=0;i<20;i++)history=N.rememberSearch(history,{kind:'query',label:'search '+i});assert.equal(history.length,8);assert.equal(N.searchHistory('bad').length,0);

const clock=age=>new Date(now-age*1000).toISOString(),update=age=>({sourceObservedAt:clock(age),sourceResponseAt:clock(5)});
for(const [age,level]of [[0,'fresh'],[60,'fresh'],[61,'aging'],[120,'aging'],[121,'old'],[180,'old'],[181,'missing']])assert.equal(N.arrivalUpdate(update(age),{now}).level,level);
assert.equal(N.arrivalUpdate(update(5),{now,sourceResponseAt:clock(130)}).level,'old','A fresh observation cannot hide an older source frame');
assert.equal(N.arrivalUpdate({...update(5),sourceResponseAt:clock(90)},{now}).level,'aging','Use the least fresh source clock');
assert.equal(N.arrivalUpdate(update(-31),{now}).level,'missing');assert.equal(N.arrivalUpdate({}, {now}).level,'missing');
assert.equal(N.mergeArea(frame([vehicle]),frame([{...newer,lon:35.2}]),bbox,{now,followedId:vehicle.operatorRef+':'+vehicle.vehicleRef}).vehicles[0].lon,35.2,'A selected fresh vehicle is retained when its new report leaves the query view');
assert.equal(N.mergeArea(frame([vehicle]),frame([]),bbox,{now:now+181000,followedId:vehicle.operatorRef+':'+vehicle.vehicleRef}).vehicles.length,0,'Following never extends the original source lifetime');

assert.deepEqual(Array.from(N.lineSearch(['72','5','50','10א','10','73'],'5')),['5','50']);
assert.deepEqual(Array.from(N.lineSearch(['10א','10','101'],'קו 10א')),['10א']);
assert.equal(N.lineSearch(['72'],'כתובת').length,0);
assert.equal(N.routeMeta(vehicle,[destinations[0],{...destinations[0],headsign:'יעד סותר'}]).headsign,null,'Conflicting variants cannot guess a destination');
assert.equal(N.routeMeta({...vehicle,line:'72'},[{...destinations[0],line:'73'}]),null);
const savedRoute={kind:'route',label:'קו 72 · יעד',line:'72',operatorRef:'16',routeId:'34120'};
assert.equal(N.rememberSearch([savedRoute],{...savedRoute,label:'קו 72 · מעודכן'}).length,1);
assert.equal(N.searchHistory([{...savedRoute,operatorRef:'../secret'}, {...savedRoute,routeId:'bad'}, {...savedRoute,line:'קו 72'}]).length,0);
assert.equal(N.searchHistory([savedRoute,{...savedRoute,operatorRef:'3'}]).length,2,'History keeps distinct operator routes');
assert.equal(N.arrivalKey({...savedRoute,vehicleRef:'v',tripId:'t',reportedArrivalAt:clock(0)}),N.arrivalKey({...savedRoute,vehicleRef:'v',tripId:'t',reportedArrivalAt:clock(60)}),'ETA refresh preserves vehicle/trip row identity');
assert.notEqual(N.arrivalKey({...savedRoute,vehicleRef:'v',tripId:'t'}),N.arrivalKey({...savedRoute,vehicleRef:'v',tripId:'other'}));

const partial={...data,partial:true,arrivals:[data.arrivals[0]],vehicles:[data.vehicles[0]],routes:[data.routes[0]]};
const {normalizeCurlbus}=await import('../backend/national/transit.mjs');
for(const status of ['cancelled','Canceled','noReport']){
 const withdrawn=normalizeCurlbus({...source,visits:{[station]:source.visits[station].map(v=>({...v,status}))}},
  {stopCode:station,routes:data.routes.map(r=>({...r,stops:[{code:station},{code:'30000'}]})),now});
 assert.equal(withdrawn.vehicles.length,0);assert.equal(withdrawn.arrivals.length,0);
 assert.equal(withdrawn.unverified.length,2);
 assert.equal(N.mergeStation(data,{...withdrawn,partial:true,routes:data.routes,catalogVersion:data.catalogVersion},station,{now}).vehicles.length,0,'Withdrawn trips cannot return through partial retention');
}
const combined=N.mergeStation(data,partial,station,{now});
assert.equal(combined.vehicles.length,2,'Partial station retains missing but fresh original observations');
assert.equal(combined.retainedVehicleCount,1);
assert.equal(combined.vehicles[1].sourceObservedAt,data.vehicles[1].sourceObservedAt);
assert.equal(combined.arrivals.length,1,'An absent supplier ETA is never retained');
assert.equal(N.mergeStation(data,{...partial,partial:false},station,{now}).vehicles.length,1,'Complete source frames may withdraw a report');
assert.equal(N.mergeStation({...data,stopCode:'other'},partial,station,{now}).vehicles.length,1,'Another station cannot donate a vehicle');
assert.equal(N.mergeStation({...data,catalogVersion:'older'},partial,station,{now}).vehicles.length,1,'A superseded catalog cannot donate route metadata');
assert.equal(N.mergeStation(data,{...partial,sourceResponseAt:'2038-01-01T00:00:00Z'},station,{now}).vehicles.length,0);
assert.equal(N.mergeStation(data,{...partial,arrivals:[],vehicles:[],sourceResponseAt:new Date(now+181000).toISOString()},station,{now:now+181000}).vehicles.length,0,'Partial frames cannot renew expired original clocks');
const routeFeature=(operator,id,lat,lon,destination)=>({properties:{agencyId:operator,routeId:id,line:'5',origin:'מוצא',destination,headsign:destination,stopSequence:[{name:'מרכז',code:'72',lat,lon},{name:destination,code:'73',lat:lat+.001,lon:lon+.001}]}});
const ranked=N.routeGroups([routeFeature('1','10',32.08,34.8,'תל אביב'),routeFeature('2','10',29.56,34.95,'אילת'),routeFeature('2','10',29.57,34.95,'יעד אחר')],{lat:29.55,lon:34.95});
assert.equal(ranked.length,2,'Nearby sorting retains every national operator/route group');
assert.equal(ranked[0].key,'2:10');assert.equal(ranked[0].variants.length,2);assert.equal(ranked[0].destination,'כמה יעדים');
assert.equal(N.routeGroups([routeFeature('1','10',32.08,34.8,'תל אביב'),routeFeature('2','10',29.56,34.95,'אילת')])[0].key,'1:10','Country overview preserves its source order');
assert.equal(N.filterRouteGroups(ranked,'יעד אחר').length,1);assert.equal(N.filterRouteGroups(ranked,'72').length,2);assert.equal(N.filterRouteGroups(ranked,'לא קיים').length,0);
console.log('PASS: national identity and clocks, future/archive rejection, all-line station matching, countrywide search, viewport isolation and bounded APIs');
})().catch(e=>{console.error(e);process.exitCode=1});
