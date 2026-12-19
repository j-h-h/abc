/* Only the versioned UI belongs here. Never persist a report or a deep link. */
const VERSION='DEV-10.0.0',SHELL='eifo-shell-'+VERSION+'-r4';
const pages=['index.html','traffic.html'];
const assets=['traffic-view.js','traffic-view.css','experience.js','national.js','journey.js','traffic-tiles.js','national-contract.js','national.css','styles.css','app.js','core.js','live-contract.js','archive-contract.js','vehicle-history.js','traffic-analysis.js','gtfs-store.js'];
const staticFiles=['icon.svg','manifest.webmanifest','vendor/leaflet.css','vendor/leaflet.js'];
const root=self.registration.scope;
const resources=new Set([...pages,...staticFiles,...assets.map(name=>name+'?v='+VERSION)].map(name=>new URL(name,root).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(SHELL);
 await cache.addAll([...resources].map(url=>new Request(url,{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('eifo-shell-')&&k!==SHELL).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET'||!req.url.startsWith(root))return;
 const url=new URL(req.url);
 const file=url.pathname.slice(new URL(root).pathname.length)||'index.html';
 if(pages.includes(file)){
  event.respondWith(fetch(req).catch(async()=>{
   const cache=await caches.open(SHELL);
   return (await cache.match(new URL(file,root).href))||Response.error();
  }));
 }else if(resources.has(url.href)){
  event.respondWith(caches.open(SHELL).then(async cache=>(await cache.match(req))||fetch(req)));
 }
});
