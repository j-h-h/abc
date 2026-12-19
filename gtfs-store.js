/* Official routes. A catalog and its lines always belong to a single GTFS revision. */
(function(root){'use strict';
const state={index:null,version:null,initPromise:null,cache:new Map(),pending:new Map(),routeIndex:{},hintPromise:null,metaLines:new Set(),metaPending:new Map(),metaFailures:new Map(),nextVersionCheck:0,versionCheck:null};
const versionKey='eifo-national-data-version';
const validVersion=v=>typeof v==='string'&&/^[a-f0-9]{16}$/.test(v);
const goodCatalog=c=>c?.schema===2&&Array.isArray(c.lines)&&c.stops&&c.served;
const goodLine=a=>Array.isArray(a)&&a.length>0&&a.every(r=>r&&Array.isArray(r.c)&&r.c.length>=2&&r.a!=null&&r.r!=null);
const api=(file,v)=>'./api/dataset?file='+encodeURIComponent(file)+(v?'&v='+v:'');
const packaged=file=>'./data/'+file.split('/').map(encodeURIComponent).join('/');
async function getJson(url,timeout=12000){
 const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Object.assign(Error('טעינת נתוני המסלול נכשלה'),{status:r.status});
 if(!(r.headers.get('content-type')||'').includes('json'))throw Error('תשובת נתונים לא תקינה');
 return r.json();
}
async function loadFile(file,version,validate,onlyCache=false){
 const key=api(file,version);
 let cache;
 try{
  cache=await root.caches?.open('eifo-batuach-routes-v1');
  const hit=await cache?.match(key);
  if(hit){const saved=await hit.json();if(validate(saved))return saved;await cache.delete(key);}
 }catch{ /* Denied storage or corrupt entry. Network and packaged files remain usable. */ }
 if(onlyCache)throw Error('המאגר לא נשמר במכשיר');
 let data;
 try{
  data=await getJson(key);
  if(!validate(data))throw Error('מבנה נתונים שגוי');
 }catch(e){
  if(e.status===409)throw e;
  const snapshot=()=>getJson(packaged('version.json'),4000);
  if((await snapshot()).version!==version)throw e;
  data=await getJson(packaged(file));
  if(!validate(data)||(await snapshot()).version!==version)throw e;
 }
 try{await cache?.put(key,Response.json(data));}catch{}
 return data;
}
async function activate(info,onlyCache=false){
 if(!validVersion(info?.version))throw Error('אין מאגר מסלולים זמין');
 if(info.version===state.version&&state.index)return state.index;
 const catalog=await loadFile('catalog.json',info.version,goodCatalog,onlyCache);
 state.cache.clear();state.routeIndex={};state.metaLines.clear();state.metaFailures.clear();
 state.version=info.version;state.index=catalog;state.nextVersionCheck=Date.now()+60000;
 try{localStorage.setItem(versionKey,info.version)}catch{}
 return catalog;
}
async function boot(){
 try{return await activate(await getJson(api('version.json'),5500))}catch{}
 try{
  const version=localStorage.getItem(versionKey);
  if(validVersion(version))return await activate({version},true);
 }catch{}
 return activate(await getJson(packaged('version.json'),4500));
}
async function init(){
 if(state.index)return state.index;
 if(!state.initPromise)state.initPromise=boot().finally(()=>state.initPromise=null);
 return state.initPromise;
}
async function refreshVersion(force=false){
 if(state.versionCheck)return state.versionCheck;
 if(!force&&Date.now()<state.nextVersionCheck)return;
 state.nextVersionCheck=Date.now()+60000;
 state.versionCheck=getJson(api('version.json'),5500).then(info=>activate(info)).finally(()=>state.versionCheck=null);
 return state.versionCheck;
}
async function rawLine(line,retry=true){
 await init();
 if(!state.index.lines.includes(line)||!/^\d{1,5}[A-Za-zא-ת]?$/.test(line))return [];
 if(state.cache.has(line))return state.cache.get(line);
 const version=state.version,key=version+':'+line;
 try{
  if(!state.pending.has(key))state.pending.set(key,loadFile('line/'+line+'.json',version,goodLine).finally(()=>state.pending.delete(key)));
  const raw=await state.pending.get(key);
  if(version!==state.version)throw Object.assign(Error('גרסת הנתונים השתנתה'),{status:409});
  state.cache.set(line,raw);
  if(state.cache.size>64)state.cache.delete(state.cache.keys().next().value);
  return raw;
 }catch(e){
  if(e.status!==409||!retry)throw e;
  if(version===state.version)await refreshVersion(true);
  return rawLine(line,false);
 }
}
function decodePolyline(s){let lat=0,lon=0,i=0,out=[];if(typeof s!=='string')throw Error('תוואי פגום');while(i<s.length){const d=[];for(let k=0;k<2;k++){let shift=0,v=0,b;do{if(i>=s.length)throw Error('תוואי פגום');b=s.charCodeAt(i++)-63;if(b<0||b>63)throw Error('קידוד תוואי פגום');v|=(b&31)<<shift;shift+=5;if(shift>30)throw Error('ערך תוואי חריג');}while(b>=32);d.push(v&1?-(v>>1)-1:(v>>1));}lat+=d[0];lon+=d[1];out.push([lon/1e6,lat/1e6]);}return out;}
async function routeIndexFor(vehicles){
 await init();await refreshVersion().catch(()=>{});
 const version=state.version;
 if(!state.hintPromise)state.hintPromise=fetch('./data/routes-index.json',{signal:AbortSignal.timeout(16000)}).then(r=>r.ok?r.json():null).catch(()=>null);
 const hint=await state.hintPromise;
 if(version!==state.version)return routeIndexFor(vehicles);
 if(!hint)state.hintPromise=null;
 if(hint?.catalogVersion===version&&hint.routes){state.routeIndex=hint.routes;return {catalogVersion:version,routes:state.routeIndex};}
 const missing=(vehicles||[]).filter(v=>!state.routeIndex[String(v.operatorRef)+':'+String(v.routeId)]);
 if(!missing.length)return {catalogVersion:version,routes:state.routeIndex};
 const candidates=new Set(),addCandidate=line=>{if(state.index.lines.includes(line)&&!state.metaLines.has(line)&&(state.metaFailures.get(line)||0)<Date.now())candidates.add(line);};for(const v of missing){const h=hint?.routes?.[String(v.operatorRef)+':'+String(v.routeId)];if(h)addCandidate(h.line);}
 // Old metadata is a download hint only. The current official file must confirm operator + route.
 // Nearby served lines also cover routes newly added since the deployment.
 for(const [code,s]of Object.entries(state.index.stops)){if(!missing.some(v=>validNearby(v,s)))continue;for(const line of state.index.served[code]||[])addCandidate(line);if(candidates.size>=64)break;}
 const lines=[...candidates].slice(0,64).filter(line=>!state.metaLines.has(line)&&(state.metaFailures.get(line)||0)<Date.now());let cursor=0;
 await Promise.all(Array.from({length:Math.min(4,lines.length)},async()=>{while(cursor<lines.length){const line=lines[cursor++];
  let task=state.metaPending.get(version+':'+line);if(!task){task=(async()=>{try{const rows=await rawLine(line);if(version!==state.version)return;
    const byKey={};for(const r of rows){if(!/^\d{1,12}$/.test(String(r.a))||!/^\d{1,12}$/.test(String(r.r))||!Array.isArray(r.c))continue;const key=String(r.a)+':'+String(r.r),headsign=r.h||state.index.stops[r.c.at(-1)]?.[2]||'',old=byKey[key];
     if(!old)byKey[key]={line,headsign,variants:1,ambiguousDestination:false};else{old.variants++;if(old.headsign!==headsign||old.ambiguousDestination){old.headsign=null;old.ambiguousDestination=true;}}
    }for(const [key,meta]of Object.entries(byKey)){const prior=state.routeIndex[key];state.routeIndex[key]=prior&&prior.line!==meta.line?{line:null,headsign:null,ambiguousDestination:true}:meta;}state.metaLines.add(line);state.metaFailures.delete(line);
   }catch(e){if(e.status===409)state.nextVersionCheck=0;state.metaFailures.set(line,Date.now()+15000);}
  })().finally(()=>state.metaPending.delete(version+':'+line));state.metaPending.set(version+':'+line,task);}await task;
 }}));
 return {catalogVersion:state.version,routes:state.routeIndex};
}
function validNearby(v,s){return typeof v.lat==='number'&&typeof v.lon==='number'&&Math.hypot((v.lon-s[1])*Math.cos(v.lat*Math.PI/180),v.lat-s[0])<.013;}
async function routesFor(line,stop){await init();await refreshVersion().catch(()=>{});line=String(line).trim();stop=stop==null?null:String(stop).trim();const raw=await rawLine(line);
return raw.filter(r=>Array.isArray(r.c)&&(!stop||r.c.includes(stop))).flatMap(r=>{try{const seq=r.c.map(c=>{const s=state.index.stops[c];return s?{code:c,name:s[2],lat:s[0],lon:s[1]}:null});if(seq.some(s=>!s))return [];const coords=decodePolyline(r.x);if(coords.length<3||coords.length>15000||coords.some(([lon,lat])=>!Number.isFinite(lat)||!Number.isFinite(lon)||lat<29||lat>34||lon<34||lon>36))return [];const a=seq[0],b=seq[seq.length-1],C=root.SafeBusCore;if(!C)return[];const delta=Math.max(C.hav([coords[0][1],coords[0][0]],[a.lat,a.lon]),C.hav([coords.at(-1)[1],coords.at(-1)[0]],[b.lat,b.lon]));return [{type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{source:'GTFS משרד התחבורה',suspect:delta>350,endpointError:Math.round(delta),line,routeId:r.r,shapeId:r.s,directionId:r.d,headsign:r.h,origin:a.name,destination:b.name,stopSequence:seq,count:r.n,routeDesc:r.desc,agencyId:r.a}}]}catch{return[]}}).sort((a,b)=>b.properties.count-a.properties.count);
}
root.SafeBusDataset={init,routesFor,routeIndexFor,allLines:()=>state.index?.lines?.slice()||[],linesAt:code=>(state.index?.served?.[String(code)]||[]).slice(),catalog:()=>state.index,decodePolyline,version:()=>state.version};
})(window);
