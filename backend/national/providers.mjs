/* DEV-owned national browsing. Source clocks are preserved, never replaced by fetch time. */
import {createFeed} from './feed.mjs';
import {decodePolyline,coordOK} from './geometry.mjs';
import {normalizeCurlbus,fresh} from './transit.mjs';
const ROOT={curlbus:'https://curlbus.app/',stride:'https://open-bus-stride-api.hasadna.org.il/'};
export class SourceError extends Error{constructor(code,status=502){super(code);this.status=status}}
export const validBBox=b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=34&&b[2]<=36&&b[1]>=29&&b[3]<=34&&b[0]<b[2]&&b[1]<b[3]&&b[2]-b[0]<=.4&&b[3]-b[1]<=.4;
export function normalizeArea(rows,bbox,now=Date.now()){
 if(!Array.isArray(rows))throw new SourceError('INVALID_AREA_SOURCE');
 const unique=new Map();let rejected=0;
 for(const r of rows){
  const at=Date.parse(r.recorded_at_time),ref=String(r.siri_ride__vehicle_ref||''),op=String(r.siri_route__operator_ref||''),route=String(r.siri_route__line_ref||''),snap=r.siri_snapshot__snapshot_id;
  // The archive sometimes contains future report clocks attached to old snapshots.
  const match=typeof snap==='string'&&/^(\d{4})\/(\d{2})\/(\d{2})\/(\d{2})\/(\d{2})$/.exec(snap),snapshot=match?Date.parse(match[1]+'-'+match[2]+'-'+match[3]+'T'+match[4]+':'+match[5]+':00Z'):NaN;
  if(!coordOK([r.lon,r.lat])||r.lon<bbox[0]||r.lon>bbox[2]||r.lat<bbox[1]||r.lat>bbox[3]||!Number.isFinite(at)||now-at< -30000||now-at>180000||!Number.isFinite(snapshot)||now-snapshot< -30000||now-snapshot>240000||Math.abs(snapshot-at)>180000||!ref||!/^\d{1,12}$/.test(op)||!/^\d{1,12}$/.test(route)||!r.siri_ride__id){rejected++;continue;}
  // MOT ICD_VM_3.4.56 sections 25.13/26.3 define Velocity as km/h. The SIRI ETL stores it directly.
  const speed=typeof r.velocity==='number'&&Number.isFinite(r.velocity)&&r.velocity>=0&&r.velocity<=160?r.velocity:null;
  const v={id:'area:'+op+':'+ref,vehicleRef:ref,operatorRef:op,vehicleKey:'il-mot-siri:'+op+':'+ref,tripId:String(r.siri_ride__id),routeId:route,line:null,lat:r.lat,lon:r.lon,bearing:typeof r.bearing==='number'&&Number.isFinite(r.bearing)&&r.bearing>=0&&r.bearing<=360?r.bearing%360:null,sourceObservedAt:new Date(at).toISOString(),snapshotAt:new Date(snapshot).toISOString(),sourceResponseAt:null,source:'open-bus-stride-siri',clockType:'source-report',gpsMeasuredAt:null,directionVerified:false,reportedArrivalAt:null,reportedSpeedKmh:speed,speedUnit:speed===null?null:'km/h',speedEvidence:speed===null?null:'mot-siri-profile-3.4.56',speedObservedAt:speed===null?null:new Date(at).toISOString()};
  const old=unique.get(v.vehicleKey);if(!old||Date.parse(old.sourceObservedAt)<at)unique.set(v.vehicleKey,v);
 }
 return {vehicles:[...unique.values()],rejected};
}
export function createNationalProviders({fetchImpl=fetch,now=Date.now,bundled=fetchImpl===fetch}={}){
 const cache=new Map(),pending=new Map(),backoff=new Map();
 let nextStop=0,nextSample=0;let active=0;const recent=[];
 async function json(url,{ttl=0,timeout=11000,maxBytes=6000000}={}){
  const hit=cache.get(url);if(hit&&hit.until>now())return hit.value;
  if(pending.has(url))return pending.get(url);
  const host=new URL(url).origin;
  if((backoff.get(host)||0)>now())throw new SourceError('SOURCE_COOLDOWN',429);
  const task=(async()=>{while(recent.length&&recent[0]<now()-60000)recent.shift();if(active>=8||recent.length>=100)throw new SourceError('SOURCE_BUSY',429);active++;recent.push(now());
   try{
    if(url.startsWith(ROOT.curlbus)){
     const wait=Math.max(0,nextStop-now());
     if(wait>3500)throw new SourceError('SOURCE_BUSY',429);
     nextStop=now()+wait+1300;
     if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
     if((backoff.get(host)||0)>now())throw new SourceError('SOURCE_COOLDOWN',429);
    }
    const r=await fetchImpl(url,{redirect:'error',headers:{Accept:'application/json','User-Agent':'EifoBatuach-DEV/10.0 (+https://github.com/j-h-h/abc)'},signal:AbortSignal.timeout(timeout)});if(r.status===429)backoff.set(host,now()+Math.min(600,Math.max(60,Number(r.headers.get('retry-after'))||60))*1000);
    if(!r.ok)throw new SourceError('SOURCE_HTTP_'+r.status,r.status===429?429:502);if(!(r.headers.get('content-type')||'').includes('json'))throw new SourceError('SOURCE_NOT_JSON');
    const reader=r.body.getReader(),decoder=new TextDecoder();let size=0,text='';while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw new SourceError('SOURCE_TOO_LARGE')}text+=decoder.decode(value,{stream:true})}text+=decoder.decode();let value;try{value=JSON.parse(text)}catch{throw new SourceError('SOURCE_INVALID_JSON')}
    if(ttl){if(cache.size>=96)cache.delete(cache.keys().next().value);cache.set(url,{value,until:now()+ttl})}return value;
   }catch(e){if(e instanceof SourceError)throw e;throw new SourceError(e.name==='TimeoutError'||e.name==='AbortError'?'SOURCE_TIMEOUT':'SOURCE_UNAVAILABLE')}finally{active--}
  })();pending.set(url,task);try{return await task}finally{pending.delete(url)}
 }
 const feed=createFeed(json,{bundled,now});
 async function catalog(){const version=await feed.latest();const data=await feed.read('catalog.json',version.version);if(data.schema!==2||!data.stops||!data.served)throw new SourceError('INVALID_CATALOG');return {data,version:version.version}}
 async function station(stopCode){
  const {data,version}=await catalog();
  if(!Object.hasOwn(data.stops,stopCode))throw new SourceError('UNKNOWN_STOP',404);
  const raw=await json(ROOT.curlbus+stopCode,{ttl:20000});
  if(!Array.isArray(raw?.visits?.[stopCode]))throw new SourceError('INVALID_STATION_SOURCE');
  const allowed=new Set(data.served[stopCode]||[]),current=raw.visits[stopCode].filter(v=>v&&fresh(raw.timestamp,now())&&fresh(v.timestamp,now())&&String(v.stop_code)===stopCode),lines=[...new Set(current.map(v=>String(v.line_name)).filter(l=>allowed.has(l)))];let cursor=0;const routes=[],errors=[];
  await Promise.all(Array.from({length:Math.min(2,lines.length)},async()=>{while(cursor<Math.min(lines.length,40)){const line=lines[cursor++];try{const rs=await feed.read('line/'+line+'.json',version);if(!Array.isArray(rs))throw new SourceError('INVALID_ROUTES');for(const r of rs){if(!r.c?.includes(stopCode))continue;try{const stops=r.c.map(code=>{const s=data.stops[code];if(!s)throw Error();return {code:String(code),lat:s[0],lon:s[1],name:s[2]}});const coordinates=decodePolyline(r.x);routes.push({routeId:String(r.r),line,operatorRef:String(r.a),gtfsDirectionId:String(r.d),headsign:r.h||stops.at(-1).name,coordinates,stops});}catch{}}}catch(e){errors.push({line,error:e.message})}}}));
  const normalized=normalizeCurlbus(raw,{stopCode,routes,now:now(),retrievedAt:new Date(now()).toISOString()});
  const unmatched=current.some(v=>!routes.some(r=>r.routeId===String(v.line_id||v.route_id)&&r.operatorRef===String(v.operator_id)&&r.line===String(v.line_name)&&r.stops.at(-1).code===String(v.destination_id)));
  return {...normalized,catalogVersion:version,lines:data.served[stopCode]||[],routes:routes.map(r=>({routeId:r.routeId,line:r.line,operatorRef:r.operatorRef,headsign:r.headsign})),partial:unmatched||errors.length>0||lines.length>40,errors};
 }
 async function area(bbox){
  const end=Math.floor(now()/10000)*10000;
   const q=new URLSearchParams({limit:'500',order_by:'recorded_at_time desc,id desc',recorded_at_time_from:new Date(end-180000).toISOString(),recorded_at_time_to:new Date(end).toISOString(),lon__greater_or_equal:bbox[0],lat__greater_or_equal:bbox[1],lon__lower_or_equal:bbox[2],lat__lower_or_equal:bbox[3]});
  let primary=null,sourceError=null;try{const rows=await json(ROOT.stride+'siri_vehicle_locations/list?'+q,{ttl:15000,timeout:4500,maxBytes:1800000});primary={...normalizeArea(rows,bbox,now()),truncated:rows.length===500};}catch(e){sourceError=e.message}
  if(primary?.vehicles.length)return {schemaVersion:1,bbox,retrievedAt:new Date(now()).toISOString(),...primary,partial:primary.truncated,coverage:'source-reports-in-viewport',sampledStopCodes:[]};
  // A bounded fallback checks actual all-line reports at one nearby stop.
  const {data}=await catalog(),center=[(bbox[0]+bbox[2])/2,(bbox[1]+bbox[3])/2],candidates=Object.entries(data.stops).filter(([code,s])=>data.served[code]?.length&&s[1]>=bbox[0]&&s[1]<=bbox[2]&&s[0]>=bbox[1]&&s[0]<=bbox[3]).sort((a,b)=>Math.hypot(a[1][1]-center[0],a[1][0]-center[1])-Math.hypot(b[1][1]-center[0],b[1][0]-center[1]));
  // A pan should never trigger three competing station requests. Reserve capacity for explicit selections.
  const chosen=[];
  if(candidates.length&&now()>=nextSample&&now()>=nextStop){
   nextSample=now()+20000;
   chosen.push(candidates.slice(0,8).sort((a,b)=>data.served[b[0]].length-data.served[a[0]].length)[0]);
  }
  const results=await Promise.allSettled(chosen.map(([code])=>station(code))),vehicles=new Map(),errors=[];let succeeded=0;
  for(let i=0;i<results.length;i++){const r=results[i];if(r.status==='rejected'){errors.push({stopCode:chosen[i][0],error:r.reason.message});continue;}succeeded++;for(const v of r.value.vehicles){if(v.lon<bbox[0]||v.lon>bbox[2]||v.lat<bbox[1]||v.lat>bbox[3])continue;const old=vehicles.get(v.vehicleKey);if(!old||Date.parse(old.sourceObservedAt)<Date.parse(v.sourceObservedAt))vehicles.set(v.vehicleKey,v)}}
  if(!succeeded&&sourceError)throw new SourceError('AREA_SOURCES_UNAVAILABLE');
  return {schemaVersion:1,bbox,retrievedAt:new Date(now()).toISOString(),vehicles:[...vehicles.values()],rejected:primary?.rejected||0,truncated:false,partial:true,coverage:'nearby-stop-reports',sampledStopCodes:chosen.map(x=>x[0]),errors,primaryError:sourceError};
 }
 return {json,catalog,station,area,feed};
}
