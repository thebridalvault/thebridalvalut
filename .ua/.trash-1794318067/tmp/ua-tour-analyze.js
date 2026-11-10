const fs=require('fs');const path=require('path');
try{
const inp=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const nodes=inp.nodes||[],edges=inp.edges||[],layers=inp.layers||[];
const byId=new Map(nodes.map(n=>[n.id,n]));
const fin=new Map(),fout=new Map(),inS=new Map(),outS=new Map();
nodes.forEach(n=>{inS.set(n.id,new Set());outS.set(n.id,new Set());});
for(const e of edges){if(!byId.has(e.source)||!byId.has(e.target)||e.source===e.target)continue;outS.get(e.source).add(e.target);inS.get(e.target).add(e.source);}
nodes.forEach(n=>{fin.set(n.id,inS.get(n.id).size);fout.set(n.id,outS.get(n.id).size);});
const fanInRanking=[...nodes].sort((a,b)=>fin.get(b.id)-fin.get(a.id)).slice(0,20).map(n=>({id:n.id,fanIn:fin.get(n.id),name:n.name}));
const fanOutRanking=[...nodes].sort((a,b)=>fout.get(b.id)-fout.get(a.id)).slice(0,20).map(n=>({id:n.id,fanOut:fout.get(n.id),name:n.name}));
const outs=[...fout.values()].sort((a,b)=>a-b),ins=[...fin.values()].sort((a,b)=>a-b);
const p90=outs[Math.floor(outs.length*0.9)]||0,p25=ins[Math.floor(ins.length*0.25)]||0;
const EP=new Set(['index.ts','index.js','main.ts','main.js','app.ts','app.js','server.ts','server.js','mod.rs','main.go','main.py','main.rs','manage.py','app.py','wsgi.py','asgi.py','run.py','__main__.py','Application.java','Main.java','Program.cs','config.ru','index.php','App.swift','Application.kt','main.cpp','main.c']);
const scored=nodes.map(n=>{const fp=n.filePath||'';const base=path.basename(fp||n.name||'');const depth=fp.split('/').length-1;let s=0;
if(n.type==='document'){if(/^readme\.md$/i.test(fp))s+=5;else if(depth===0&&/\.md$/i.test(fp))s+=2;}
else if(n.type==='file'){if(EP.has(base))s+=3;if(depth<=1)s+=1;if(fout.get(n.id)>=p90&&p90>0)s+=1;if(fin.get(n.id)<=p25)s+=1;}
return {id:n.id,score:s,name:n.name,summary:n.summary,type:n.type};}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
const entryPointCandidates=scored.slice(0,5);
const start=(scored.find(x=>x.type==='file')||{}).id;
const adj=new Map();for(const e of edges){if(e.type!=='imports'&&e.type!=='calls')continue;if(!byId.has(e.source)||!byId.has(e.target))continue;if(!adj.has(e.source))adj.set(e.source,[]);adj.get(e.source).push(e.target);}
const order=[],depthMap={},byDepth={};
if(start){const q=[start];depthMap[start]=0;while(q.length){const c=q.shift();order.push(c);const d=depthMap[c];(byDepth[d]=byDepth[d]||[]).push(c);for(const t of adj.get(c)||[])if(!(t in depthMap)){depthMap[t]=d+1;q.push(t);}}}
const pick=n=>({id:n.id,name:n.name,type:n.type,summary:n.summary});
const nonCodeFiles={documentation:nodes.filter(n=>n.type==='document').map(pick),infrastructure:nodes.filter(n=>['service','pipeline','resource'].includes(n.type)).map(pick),data:nodes.filter(n=>['table','schema','endpoint'].includes(n.type)).map(pick),config:nodes.filter(n=>n.type==='config').map(pick)};
// clusters
const rel=new Map();for(const e of edges){if(e.type!=='imports'&&e.type!=='calls')continue;rel.set(e.source+'|'+e.target+'|'+e.type,1);}
const und=new Map();const add=(a,b)=>{if(!und.has(a))und.set(a,new Set());und.get(a).add(b);};
for(const e of edges){if(!byId.has(e.source)||!byId.has(e.target)||e.source===e.target)continue;add(e.source,e.target);add(e.target,e.source);}
const seeds=[];const seen=new Set();
for(const e of edges){if(e.type!=='imports'&&e.type!=='calls')continue;if(rel.has(e.target+'|'+e.source+'|'+e.type)){const k=[e.source,e.target].sort().join('|');if(!seen.has(k)){seen.add(k);seeds.push([e.source,e.target]);}}}
let clusters=seeds.map(s=>{const c=new Set(s);let grew=true;while(grew&&c.size<5){grew=false;let best=null,bc=1;for(const m of c)for(const nb of und.get(m)||[]){if(c.has(nb))continue;let k=0;for(const x of c)if((und.get(nb)||new Set()).has(x))k++;if(k>=2&&k>bc){bc=k;best=nb;}}if(best){c.add(best);grew=true;}}
const arr=[...c];let ec=0;for(const e of edges)if(c.has(e.source)&&c.has(e.target)&&e.source!==e.target)ec++;return {nodes:arr,edgeCount:ec};});
clusters.sort((a,b)=>b.edgeCount-a.edgeCount);
// fallback: dense triads if no bidirectional
if(clusters.length<5){const cand=[...nodes].sort((a,b)=>(fin.get(b.id)+fout.get(b.id))-(fin.get(a.id)+fout.get(a.id))).slice(0,60).map(n=>n.id);
for(const a of cand){const c=new Set([a]);while(c.size<4){let best=null,bc=0;for(const nb of und.get(a)||[]){if(c.has(nb))continue;let k=0;for(const x of c)if((und.get(nb)||new Set()).has(x))k++;if(k>bc){bc=k;best=nb;}}if(!best||(c.size>1&&bc<2))break;c.add(best);}
if(c.size>=3){const arr=[...c].sort();const key=arr.join('|');if(!clusters.some(x=>x.nodes.slice().sort().join('|')===key)){let ec=0;for(const e of edges)if(c.has(e.source)&&c.has(e.target)&&e.source!==e.target)ec++;clusters.push({nodes:arr,edgeCount:ec});}}if(clusters.length>=10)break;}}
clusters=clusters.slice(0,10);
const nodeSummaryIndex={};nodes.forEach(n=>nodeSummaryIndex[n.id]={name:n.name,type:n.type,summary:n.summary});
fs.writeFileSync(process.argv[3],JSON.stringify({scriptCompleted:true,entryPointCandidates,fanInRanking,fanOutRanking,bfsTraversal:{startNode:start,order,depthMap,byDepth},nonCodeFiles,clusters,layers:{count:layers.length,list:layers.map(l=>({id:l.id,name:l.name,description:l.description}))},nodeSummaryIndex,totalNodes:nodes.length,totalEdges:edges.length},null,1));
process.exit(0);}catch(err){console.error(err.stack);process.exit(1);}
