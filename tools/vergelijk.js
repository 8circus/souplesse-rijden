// Rekenregels vergelijken over 150 dagen: node vergelijk.js oude-core.js nieuwe-core.js state.json [andere-state.json]
const P=require('path'),A=require(P.resolve(process.argv[2])).CORE,B=require(P.resolve(process.argv[3])).CORE,fs=require('fs');
for(const f of process.argv.slice(4)){const raw=fs.readFileSync(f);const a=JSON.parse(raw),b=JSON.parse(raw);let D={};
for(let i=-60;i<90;i++){const t=A.addDays(new Date().toISOString().slice(0,10),i);for(const k of ['recommend','actions','homeActions','highlights','homeWeek','adaptWeek','dashLamps','ftpPush','mirror','rideLibSig']){if(!A[k])continue;let x,y;try{x=JSON.stringify(A[k](a,t))}catch(e){x='E'+e.message}try{y=JSON.stringify(B[k](b,t))}catch(e){y='E'+e.message}
if(x!==y){(D[k]=D[k]||[]).push(k==='recommend'?t+' '+A[k](a,t).w.code+'>'+B[k](b,t).w.code:t)}}}
console.log(f,Object.fromEntries(Object.entries(D).map(([k,v])=>[k,[v.length,v.slice(0,12)]])))}
