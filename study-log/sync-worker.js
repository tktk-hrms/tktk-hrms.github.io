// Cloudflare Worker: GitHub private storage bridge. No credentials in this file.
const ORIGIN = 'https://tktk-hrms.github.io';
const PATH = 'study-log.json';
const MAX = 750000;
const headers = {'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'GET,PUT,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type','Cache-Control':'no-store','Vary':'Origin','Content-Type':'application/json; charset=utf-8'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
const encode=s=>{const bytes=new TextEncoder().encode(s);let b='';for(let i=0;i<bytes.length;i+=8192)b+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(b)};
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));
async function same(a,b){if(!a||!b)return false;const d=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));const [x,y]=await Promise.all([d(a),d(b)]);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0}
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.pathname!=='/state')return reply({error:'not found'},404);
 if(req.headers.get('Origin')&&req.headers.get('Origin')!==ORIGIN)return reply({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(!env.SYNC_SECRET||env.SYNC_SECRET.length<24||!env.GITHUB_TOKEN||!env.GITHUB_REPO)return reply({error:'server not configured'},503);
 if(!await same(req.headers.get('Authorization'),'Bearer '+env.SYNC_SECRET))return reply({error:'unauthorized'},401);
 if(!['GET','PUT'].includes(req.method))return reply({error:'method'},405);
 if(!/^[-\w.]+\/[-\w.]+$/.test(env.GITHUB_REPO))return reply({error:'invalid repository'},503);
 const api='https://api.github.com/repos/'+env.GITHUB_REPO;
 const ghHeaders={'Authorization':'Bearer '+env.GITHUB_TOKEN,'Accept':'application/vnd.github+json','User-Agent':'StudyLogSync','X-GitHub-Api-Version':'2022-11-28'};
 try{
  const repo=await fetch(api,{headers:ghHeaders});
  if(!repo.ok||!(await repo.json()).private)return reply({error:'private repository required'},503);
  const branch=env.GITHUB_BRANCH||'main', file=api+'/contents/'+PATH;
  const current=await fetch(file+'?ref='+encodeURIComponent(branch),{headers:ghHeaders});
  let old=null;if(current.ok)old=await current.json();else if(current.status!==404)return reply({error:'storage read failed'},502);
  if(req.method==='GET')return reply({revision:old?.sha||null,state:old?JSON.parse(decode(old.content)):null});
  const raw=await req.text();if(new TextEncoder().encode(raw).length>MAX)return reply({error:'too large'},413);
  const {revision,state}=JSON.parse(raw);
  if(revision!==(old?.sha||null))return reply({error:'conflict: reload and merge'},409);
  if(!state||state.version!==1||!state.records||typeof state.records!=='object'||Array.isArray(state.records)||state.active!==null)return reply({error:'invalid state; stop timer first'},400);
  const r=await fetch(file,{method:'PUT',headers:{...ghHeaders,'Content-Type':'application/json'},body:JSON.stringify({message:'Update study log',content:encode(JSON.stringify(state)),branch,...(old?{sha:old.sha}:{})})});
  if(r.status===409||r.status===422)return reply({error:'conflict: reload and merge'},409);
  if(!r.ok)return reply({error:'storage write failed'},502);
  return reply({revision:(await r.json()).content.sha});
 }catch{return reply({error:'storage service unavailable'},502)}
}};
