import { register } from 'node:module';
import { gzipSync } from 'node:zlib';
import { cpus } from 'node:os';
register('data:text/javascript,'+encodeURIComponent(`export async function load(url, ctx, next){const r=await next(url,ctx);if(url.endsWith('/src/config.js'))r.source=String(r.source).replaceAll('import.meta.env','({ VITE_API_BASE: "/fixture" })');return r;}`));
const [{getMap}, {adaptMap}, {planArea}]=await Promise.all([import('../src/api/intel.js'), import('../src/adapter/model.js'), import('../src/plugins/area-planner.js')]);
const rules={outLinks:8,linkRangeBaseM:160};
const scenarios={
  park:{lat:55.721,lng:37.555,spread:[.007,.013],seed:1101,n:420},
  city:{lat:55.751,lng:37.619,spread:[.022,.038],seed:2102,n:4120}
};
const profiles=process.env.NITC_PROFILES?.split(',')??Object.keys(scenarios);
const modeList=process.env.NITC_MODES?.split(',')??['fields','layers'];
const mkBBox=(lat,lng,y,x)=>({w:lng-x,s:lat-y,e:lng+x,n:lat+y});
const ring=(b)=>[[b.s,b.w],[b.s,b.e],[b.n,b.e],[b.n,b.w]].map(([lat,lng])=>({lat,lng}));
const inside=(p,b)=>p.position.latitude>b.s&&p.position.latitude<b.n&&p.position.longitude>b.w&&p.position.longitude<b.e;
function data(conf,n=conf.n) {
 let {lat,lng,spread:[y,x],seed}=conf;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
 const cl=[[-.62,-.54],[-.32,.52],[.27,-.67],[.6,.38],[.08,.12],[-.08,-.08]];
 const pos=(dy,dx)=>({latitude:Math.round((lat+y*dy)*1e7)/1e7,longitude:Math.round((lng+x*dx)*1e7)/1e7});
 const portals=Array.from({length:n},(_,i)=>{
   const [a,b]=cl[i%cl.length]; const f=i%13===0?'neutral':'blue';
   const position=i%6===0?pos(1.95*(rand()-.5),1.95*(rand()-.5)):pos(a+.46*(rand()+rand()-1),b+.52*(rand()+rand()-1));
   return {id:`synthetic-portal-${String(i).padStart(6,'0')}`,name:`Moscow fixture portal ${i+1}`,position,faction:f,level:f==='neutral'?0:6,resonator_count:f==='neutral'?0:8,current_xm:20000,max_xm:24000};
 });
 const vertex=(name,dy,dx)=>({id:name,position:pos(dy,dx)});
 const pair=(i,a,b)=>({id:`blocker-${i}`,faction:'green',source_portal_id:a.id,vertices:[b,a]});
 const topology=[pair(1,vertex('outside-1',-.98,-.19),vertex('outside-2',.98,-.09)),pair(2,vertex('outside-3',-.38,.04),vertex('outside-4',-.37,.82))];
 const links=[...topology,...Array.from({length:Math.floor(n/3)},(_,i)=>{
   const a=portals[i*3],b=portals[i*3+1]; return {id:`synthetic-link-${i}`,source_portal_id:a.id,faction:'blue',vertices:[b,a].map(({id,position})=>({id,position}))};
 })];
 const fields=[{id:'synthetic-outer',faction:'green',mu:null,vertices:[vertex('outside-5',-.76,.03),vertex('outside-6',-.67,.51),vertex('outside-7',-.45,.22)]}];
 return {portals,links,fields,topology};
}
function bbox(conf,z) {
 const d=z===14?1:z===15?.8:.3;
 return mkBBox(conf.lat,conf.lng,...conf.spread.map(v=>v*d));
}
function replay(raw,b,z) {
 const results={
   portals:z>=15?raw.portals.filter(p=>inside(p,b)):[],
   links:raw.links.filter(l=>l.id.startsWith('blocker-')||l.vertices.some(p=>inside(p,b))),
   fields:raw.fields.filter(f=>f.vertices.some(p=>inside(p,b))),
 };
 const caps={portals:3000,links:2000,fields:2000};
 const truncated=Object.fromEntries(Object.keys(results).filter(k=>results[k].length>caps[k]).map(k=>[k,true]));
 return {schema:1,lod:{zoom:z,has_portals:z>=15,min_link_length_m:0},portals_omitted:z<15,truncated,...Object.fromEntries(Object.entries(results).map(([k,a])=>[k,a.slice(0,caps[k])]))};
}
console.log(process.version,cpus()[0]?.model,'ALL SYNTHETIC; fetch monkeypatched, zero live calls');
if(!process.env.NITC_ONLY_CORE) for(const name of profiles) for(const z of [14,15,17]){
 const conf=scenarios[name], b=bbox(conf,z), result=replay(data(conf),b,z);
 const body=JSON.stringify(result), tag=`"${name}-${z}"`;
 let calls=0, conditional=0;
 globalThis.fetch=async (url,{headers})=>{
   if(!url.startsWith('/fixture/v1/intel/map?')) throw new Error('unexpected network URL');
   calls++;
   if(headers.Authorization) throw new Error('unexpected authentication');
   if(headers['If-None-Match']===tag){conditional++;return new Response(null,{status:304});}
   return new Response(body,{status:200,headers:{'Content-Type':'application/json','ETag':tag}});
 };
 const t0=performance.now(), raw=await getMap(b,z), t1=performance.now(), adapted=adaptMap(raw), t2=performance.now();
 const cached=await getMap(b,z), t3=performance.now();
 const samples=Array.from({length:21},()=>{ const p=performance.now();const v=JSON.parse(body),a=performance.now();adaptMap(v);return [a-p,performance.now()-a]; });
 const median=i=>samples.map(a=>a[i]).sort((a,b)=>a-b)[samples.length>>1].toFixed(3);
 console.log(JSON.stringify({kind:'map',name,z,jsonBytes:Buffer.byteLength(body),gzipBytes:gzipSync(body).length,portals:adapted.portals.length,corners:adapted.corners.length,links:adapted.links.length,fields:adapted.fields.length,omitted:adapted.portalsOmitted,truncated:adapted.truncated,parseMsP50:median(0),adaptMsP50:median(1),coldFetchAndParseMs:+(t1-t0).toFixed(2),adaptOnceMs:+(t2-t1).toFixed(2),cached304Ms:+(t3-t2).toFixed(2),sameObject:cached===raw,calls,conditional}));
}
if(!process.env.NITC_ONLY_API){
 const countList=(process.env.NITC_COUNTS?.split(',')??[50,100,200,420]).map(Number);
 const reps=+(process.env.NITC_REPS??1);
 const score=r=>{const c=r.candidates?.[0];return Array.isArray(c)?{fields:c.length,cover:new Set(c.flatMap(f=>f.points)).size}:c?{depth:c.chain?.length,cover:new Set([...c.base,...c.chain]).size}:null;};
 for(let rep=0;rep<reps;rep++) for(const name of profiles) for(const n of countList)for(const mode of modeList){
   const conf=scenarios[name],raw=data(conf,n), b=mkBBox(conf.lat,conf.lng,...conf.spread);
   const payload=adaptMap({portals:raw.portals,links:raw.topology,fields:raw.fields});
   const start=performance.now(),fast=await planArea(ring(b),payload,{mode,rules});
   const t1=performance.now(); const prog=[];
   const deep=process.env.NITC_FAST_ONLY?fast:await planArea(ring(b),payload,{mode,rules,deep:true,baseline:fast,...(process.env.NITC_DEEP_BUDGET?{deepBudget:+process.env.NITC_DEEP_BUDGET}:{}),progress:(...args)=>prog.push({ms:Math.round(performance.now()-t1),arg:args[0]})});
   const t2=performance.now();
   console.log(JSON.stringify({kind:'core',name,n,mode,rep,fastMs:Math.round(t1-start),deepMs:Math.round(t2-t1),fastUsed:fast.used,deepUsed:deep.used,fastTotal:fast.total,deepTotal:deep.total,fastOptions:fast.candidates?.length,deepOptions:deep.candidates?.length,fastScore:score(fast),deepScore:score(deep),memoryMiB:Object.fromEntries(Object.entries(process.memoryUsage()).filter(([k])=>k==="rss"||k==="heapUsed").map(([k,v])=>[k,Math.round(v/1048576)])),progress:prog.map(({ms,arg})=>[ms,typeof arg==='object'?Object.keys(arg):arg]),deepStatus:{best:deep.best,exhaustive:deep.exhaustive,budgetReached:deep.budgetReached,limited:deep.limited},error:deep.error}));
 }
}
