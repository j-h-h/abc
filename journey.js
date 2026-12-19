/* Local shortcuts and links. Neither geolocation nor report data is saved here. */
(function(root){
 'use strict';
 const $=id=>document.getElementById(id);
 const N=root.SafeBusNationalContract,D=root.SafeBusDataset,C=root.SafeBusCore;
 const key='eifo-favorites-v1';
 const identity=item=>[item.code,item.line,item.operatorRef,item.routeId,item.shapeId].join(':');
 const digits=value=>/^\d{1,12}$/.test(value||'');
 function valid(item){
  return item&&(item.code||item.line)&&(!item.code||/^\d{1,7}$/.test(item.code))&&
   (!item.line||(/^\d{1,5}[א-תa-zA-Z]?$/.test(item.line)&&digits(item.routeId)&&digits(item.operatorRef)))&&
   (!item.shapeId||/^[\w-]{1,48}$/.test(item.shapeId))&&typeof item.label==='string'&&item.label.length<=240;
 }
 function connect({state,selectStop,previewRoute,hideSearch,toast,cancelSearch,layout}){
  let saved=[];
  try{
   const data=JSON.parse(localStorage.getItem(key)||'[]');
   if(Array.isArray(data))saved=data.filter(valid).slice(0,50);
  }catch{}
  function choice(){
   const f=state.previewFilter,p=state.previewRoutes[state.previewVariant??0]?.properties;
   if(f&&p){
    const shapeId=state.previewVariant==null?null:String(p.shapeId);
    return {...f,shapeId,label:'קו '+f.line+' · '+(p.headsign||p.destination)};
   }
   if(!state.station)return null;
   return {code:state.station.code,label:state.station.name};
  }
  function update(){
   const item=choice(),on=!!item&&saved.some(s=>identity(item)===identity(s));
   const label=on?'הסרה מהמועדפים':'שמירה במועדפים';
   for(const id of ['stationFavorite','routeFavorite']){
    const button=$(id);
    button.setAttribute('aria-pressed',String(on));
    button.setAttribute('aria-label',label);
    button.title=label;
   }
   $('favoritesOpen').classList.toggle('has-saved',saved.length>0);
   $('showRoute').hidden=!state.line||!state.routeId;
  }
  function save(items){
   try{localStorage.setItem(key,JSON.stringify(items));}
   catch{toast('השמירה במכשיר חסומה בדפדפן הזה');return false;}
   saved=items;update();return true;
  }
  function toggle(){
   const item=choice();if(!valid(item))return;
   const others=saved.filter(s=>identity(s)!==identity(item)),removing=others.length!==saved.length;
   if(!removing&&saved.length>=50){toast('אפשר לשמור עד 50 מועדפים');return;}
   if(save(removing?others:[item,...saved]))toast(removing?'הוסר מהמועדפים':'נשמר במועדפים במכשיר הזה');
  }
  function open(item){
   if(!valid(item))return;
   cancelSearch();hideSearch();
   if(item.code){
    if(!D.linesAt(item.code).length){toast('התחנה אינה מופיעה במאגר הנוכחי');return;}
    selectStop(item.code,item.line&&D.linesAt(item.code).includes(item.line)?item:null);
   }else previewRoute(item.line,item.routeId,item.operatorRef,item.shapeId,true);
  }
  async function share(){
   const item=choice();if(!item)return;
   if(item.code&&state.line&&state.operatorRef&&state.routeId){
    Object.assign(item,{line:state.line,routeId:state.routeId,operatorRef:state.operatorRef,shapeId:root.SafeBusApp.state.route?.properties.shapeId});
   }
   const url=new URL(location.pathname,location.origin);
   for(const field of ['code','line','operatorRef','routeId','shapeId'])if(item[field]!=null)url.searchParams.set(field==='code'?'stop':field,item[field]);
   try{
    if(navigator.share)await navigator.share({title:item.label,url:url.href});
    else{await navigator.clipboard.writeText(url.href);toast('הקישור הועתק');}
   }catch(e){if(e.name!=='AbortError')root.prompt('קישור לשיתוף',url.href);}
  }
  function show(kind){
   const list=$('searchResults'),near=kind==='near',control=$(near?'nearbyOpen':'favoritesOpen');
   if(!list.hidden&&list.dataset.menu===kind){hideSearch();return;}
   cancelSearch();hideSearch();state.map.closePopup();list.replaceChildren();
   list.dataset.menu=kind;
   state.searchResults=[];
   const center=state.map.getCenter();
   const items=near?state.stops.map(s=>({code:s.code,label:s.name,distance:C.hav([center.lat,center.lng],[s.lat,s.lon])})).sort((a,b)=>a.distance-b.distance).slice(0,12):saved;
   const header=document.createElement('li');
   header.className='search-history-head';
   header.textContent=near?'תחנות לפי מרחק אווירי ממרכז המפה':'המועדפים שלי';
   const close=document.createElement('button');close.type='button';close.textContent='סגירה';
   close.onclick=()=>{hideSearch();control.focus()};header.append(close);list.append(header);
   if(!items.length){
    const empty=document.createElement('li');empty.className='search-note';
    empty.textContent='לחיצה על הכוכב בתחנה או במסלול תשמור אותם כאן.';list.append(empty);
   }
   for(const item of items){
    const li=document.createElement('li'),b=document.createElement('button');
    b.type='button';b.className='shortcut';li.className='shortcut-row';
    const name=document.createElement('span'),detail=document.createElement('small');
    name.textContent=item.label;
    if(item.code){
     const lines=D.linesAt(item.code),distance=near?(item.distance<1000?Math.round(item.distance)+' מ׳':(item.distance/1000).toFixed(1)+' ק״מ')+' · ':'';
     detail.textContent=distance+'תחנה '+item.code+(lines.length?' · '+lines.slice(0,6).join(', ')+(lines.length>6?' ועוד':''):' · אינה זמינה');
    }else detail.textContent='מסלול שמור';
    b.append(name,detail);b.onclick=()=>open(item);li.append(b);
    if(!near){
     const remove=document.createElement('button');remove.className='remove-favorite';remove.type='button';
     remove.setAttribute('aria-label','הסרת '+item.label+' מהמועדפים');remove.textContent='×';
     remove.onclick=()=>{if(save(saved.filter(s=>s!==item))){hideSearch();show(kind);}};li.append(remove);
    }
    list.append(li);state.searchResults.push(b);
   }
   list.hidden=false;list.scrollTop=0;control.setAttribute('aria-expanded','true');layout();
  }
  $('nearbyOpen').onclick=()=>show('near');
  $('favoritesOpen').onclick=()=>show('saved');
  for(const ctrl of [$('nearbyOpen'),$('favoritesOpen')]){
   ctrl.onkeydown=e=>{
    if(ctrl.getAttribute('aria-expanded')!=='true')return;
    if(e.key==='Escape'){e.preventDefault();hideSearch();}
    if(e.key==='ArrowDown'){e.preventDefault();state.searchResults[0]?.focus();}
   };
  }
  for(const prefix of ['station','route']){
   $(prefix+'Favorite').onclick=toggle;
   $(prefix+'Share').onclick=share;
  }
  $('freshInfo').onclick=()=>{
   const l=$('freshLegend');l.hidden=!l.hidden;
   $('freshInfo').setAttribute('aria-expanded',String(!l.hidden));layout();
  };
  $('showRoute').onclick=()=>{
   const p=root.SafeBusApp.state.route?.properties;
   if(p&&state.line)previewRoute(state.line,state.routeId,state.operatorRef,p.shapeId);
  };
  const params=new URL(location.href).searchParams;
  const deep={code:params.get('stop'),line:params.get('line'),routeId:params.get('routeId'),operatorRef:params.get('operatorRef'),shapeId:params.get('shapeId'),label:''};
  if(deep.code||deep.line){
   if(valid(deep))open(deep);else toast('הקישור לתחנה או למסלול אינו תקין');
  }
  update();return {update};
 }
 root.SafeBusJourney={connect,valid};
})(window);
