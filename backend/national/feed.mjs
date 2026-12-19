import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const base='https://j-h-h.github.io/abc/data/';
const pathOK=/^(?:version\.json|catalog\.json|line\/\d{1,5}[A-Za-zא-ת]?\.json)$/;
export const validDatasetPath=file=>typeof file==='string'&&pathOK.test(file);
const valid=info=>/^[a-f0-9]{16}$/.test(info?.version);
const stamp=info=>Date.parse(info?.generated_at)||0;

// A release contains an immutable snapshot. The existing daily publication can supersede it.
export function createFeed(json,{bundled=true,now=Date.now}={}){
 const files=new Map();
 async function local(file){
  if(!validDatasetPath(file))throw Error('INVALID_DATASET_REQUEST');
  if(!files.has(file)){
   if(files.size>=96)files.delete(files.keys().next().value);
   files.set(file,readFile(join(process.cwd(),'dist','data',file),'utf8').then(JSON.parse));
  }
  return files.get(file);
 }
 let check=null,expires=0;
 async function latest(){
  if(check&&now()<expires)return check;
  expires=now()+60000;
  check=(async()=>{
   const saved=bundled?await local('version.json').catch(()=>null):null;
   const newer=await json(base+'version.json',{ttl:60000,timeout:valid(saved)?2000:8500}).catch(e=>{
    if(!valid(saved))throw e;
   });
   if(valid(saved)&&(!valid(newer)||stamp(saved)>=stamp(newer)))return saved;
   if(!valid(newer))throw Error('INVALID_CATALOG_VERSION');
   return newer;
  })().catch(e=>{check=null;throw e});
  return check;
 }
 async function read(file,version){
  if(!validDatasetPath(file))throw Error('INVALID_DATASET_REQUEST');
  const info=await latest();
  if(version&&version!==info.version)throw Object.assign(Error('DATASET_CHANGED'),{status:409});
  if(file==='version.json')return info;
  const packaged=bundled?await local('version.json').catch(()=>null):null;
  if(packaged?.version===info.version)return local(file);
  const url=base+file.split('/').map(encodeURIComponent).join('/')+'?v='+info.version;
  return json(url,{ttl:300000});
 }
 return {read,latest};
}
