import {createNationalProviders} from '../backend/national/providers.mjs';
import {validDatasetPath} from '../backend/national/feed.mjs';
const {feed}=createNationalProviders();
export async function GET(request){
 const q=new URL(request.url).searchParams,file=q.get('file'),version=q.get('v');
 if(!validDatasetPath(file)||(q.has('v')&&!/^[a-f0-9]{16}$/.test(version))||
    [...q.keys()].some(k=>!['file','v'].includes(k)||q.getAll(k).length!==1)){
  return Response.json({error:'INVALID_DATASET_REQUEST'},{status:400});
 }
 try{
  const data=await feed.read(file,version);
  return Response.json(data,{headers:{'Cache-Control':file==='version.json'?'no-store':'public, max-age=60','X-Content-Type-Options':'nosniff'}});
 }catch(e){
  const status=e.status||502;
  return Response.json({error:status===409?'DATASET_CHANGED':'DATASET_UNAVAILABLE'},{status,headers:{'Cache-Control':'no-store'}});
 }
}
