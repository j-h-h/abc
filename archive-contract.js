/* Read-only operator-scoped archive evidence; planned journeys are not measured movement. */
(function(root){'use strict';
 const V=/^[A-Za-z0-9_-]{1,64}$/,N=/^\d{1,12}$/;
 const stamp=x=>typeof x==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
 const text=x=>x==null?null:String(x).slice(0,120);
 const day=86400000,zone='Asia/Jerusalem';
 const clock=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const parts=ms=>Object.fromEntries(clock.formatToParts(ms).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 function israelDate(ms=Date.now()){
  const p=parts(ms);
  return p.year+'-'+p.month+'-'+p.day;
 }
 function calendarDay(date){
  const ms=Date.parse(date+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==date)
   throw Error('יש לבחור תאריך תקין להתחלה ולסיום.');
  return ms;
 }
 function midnight(date){
  // Resolve each local midnight independently across the two daylight-saving transitions.
  let ts=date;
  for(let i=0;i<3;i++){
   const p=parts(ts);
   const shift=date-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
   if(!shift)return ts;
   ts+=shift;
  }
  throw Error('לא ניתן לחשב את השעה המקומית לתאריך הזה.');
 }
 function recent(days,now=Date.now()){
  const last=israelDate(now);
  return {first:new Date(calendarDay(last)-(days-1)*day).toISOString().slice(0,10),last};
 }
 function dateWindow(first,last,now=Date.now()){
  if(!first&&!last)return {};
  if(!first||!last)throw Error('יש לבחור את שני התאריכים או להשאיר את שניהם ריקים.');
  const a=calendarDay(first),b=calendarDay(last);
  if(a>b)throw Error('תאריך הסיום קודם לתאריך ההתחלה.');
  if(last>israelDate(now))throw Error('אפשר לבחור תאריכים עד היום בלבד.');
  if(b-a>=14*day)throw Error('אפשר להציג עד 14 ימים כולל יום הסיום.');
  const from=midnight(a),to=Math.min(now,midnight(b+day)-1);
  if(from<now-366*day)throw Error('הארכיון זמין לשנה האחרונה בלבד.');
  if(from>=to)throw Error('עדיין אין פרק זמן להצגה ביום שנבחר.');
  if(to-from>14*day)throw Error('המעבר לשעון חורף מוסיף שעה לטווח. יש לקצר אותו ביום אחד.');
  return {from:new Date(from).toISOString(),to:new Date(to).toISOString()};
 }
 function normalize(raw,selection,{now=Date.now(),offset=0}={}){
  const ref=String(selection.vehicleRef||''),op=String(selection.operatorRef||''),key='il-mot-siri:'+op+':'+ref;
  if(!V.test(ref)||!N.test(op)||raw?.schemaVersion!==1||raw.vehicleKey!==key||String(raw.vehicleRef)!==ref||String(raw.operatorRef)!==op||!Array.isArray(raw.rides)||!Array.isArray(raw.observations)||!stamp(raw.from)||!stamp(raw.to))throw Error('תשובת הארכיון אינה תואמת לרכב ולמפעיל שנבחרו');
  const from=Date.parse(raw.from),to=Date.parse(raw.to);
  if(from>=to||to-from>14*86400000||to>now+30000||from<now-366*86400000||selection.from&&Date.parse(selection.from)!==from||selection.to&&Date.parse(selection.to)!==to)throw Error('חלון הארכיון אינו תואם לבקשה');
  const exact=row=>row&&row.vehicleKey===key&&String(row.vehicleRef)===ref&&String(row.operatorRef)===op&&N.test(String(row.routeId));
  const rides=[],observations=[],rideIds=new Set(),observationIds=new Set();let filtered=0;
  for(const row of raw.rides){
   if(!exact(row)||row.evidenceKind!=='archive-vehicle-trip-association'||row.clockType!=='scheduled-trip-start'||row.gpsMeasuredAt!==null||row.sourceObservedAt!==null||!N.test(String(row.rideId))||!stamp(row.scheduledStartAt)||Date.parse(row.scheduledStartAt)<from-86400000||Date.parse(row.scheduledStartAt)>Math.min(to,now+30000)){filtered++;continue}
   if(rideIds.has(String(row.rideId)))continue;rideIds.add(String(row.rideId));
   rides.push({rideId:String(row.rideId),tripId:text(row.tripId),routeId:String(row.routeId),scheduledStartAt:row.scheduledStartAt,evidenceKind:row.evidenceKind});
  }
  for(const row of raw.observations){
   if(!exact(row)||row.clockType!=='source-report'||row.gpsMeasuredAt!==null||!stamp(row.sourceObservedAt)||Date.parse(row.sourceObservedAt)<from||Date.parse(row.sourceObservedAt)>Math.min(to,now+30000)||!root.SafeBusCore?.validCoord(row.lat,row.lon)){filtered++;continue}
   const id=text(row.observationId);if(!id){filtered++;continue}if(observationIds.has(id))continue;observationIds.add(id);
   observations.push({observationId:id,routeId:String(row.routeId),tripId:text(row.tripId),rideId:text(row.rideId),snapshotId:text(row.snapshotId),sourceObservedAt:row.sourceObservedAt,lat:row.lat,lon:row.lon,clockType:'source-report',gpsMeasuredAt:null});
  }
  const next=raw.nextOffset,hasNext=Number.isInteger(next)&&next>offset&&next<=2000;
  return {vehicleRef:ref,operatorRef:op,vehicleKey:key,from:raw.from,to:raw.to,rides,observations,
   partial:raw.partial===true||raw.rideSelectionTruncated===true||filtered>0||raw.truncated===true,
   rideSelectionTruncated:raw.rideSelectionTruncated===true,truncated:raw.truncated===true,nextOffset:hasNext?next:null,
   observationStatus:String(raw.observationStatus||'unknown'),observationError:text(raw.observationError?.code),filtered,
   retrievedAt:stamp(raw.retrievedAt)?raw.retrievedAt:null,mechanicalFaultConclusion:null};
 }
 function merge(previous,next){
  if(!previous)return next;
  if(previous.vehicleKey!==next.vehicleKey||Date.parse(previous.from)!==Date.parse(next.from)||Date.parse(previous.to)!==Date.parse(next.to))throw Error('אין לצרף דפים מרכבים או מחלונות זמן שונים');
  return {...next,partial:previous.partial||next.partial,rideSelectionTruncated:previous.rideSelectionTruncated||next.rideSelectionTruncated,
   ...(previous.observationStatus==='unavailable'?{observationStatus:'unavailable',observationError:previous.observationError}:{}),rides:[...new Map([...previous.rides,...next.rides].map(r=>[r.rideId,r])).values()],
   observations:[...new Map([...previous.observations,...next.observations].map(r=>[r.observationId,r])).values()],filtered:previous.filtered+next.filtered};
 }
 root.SafeBusArchive={normalize,merge,dateWindow,israelDate,recent,zone,version:'DEV-10.0.0'};
})(typeof window!=='undefined'?window:globalThis);
