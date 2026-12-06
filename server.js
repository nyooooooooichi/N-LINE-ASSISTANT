const http=require('node:http');
const webpush=require('web-push');
const PORT=process.env.PORT||10000;
const ORIGIN='https://nyooooooooichi.github.io';
const pub=process.env.VAPID_PUBLIC_KEY||'',priv=process.env.VAPID_PRIVATE_KEY||'';
const subscriptions=new Map(),schedules=new Map();
if(pub&&priv)webpush.setVapidDetails(process.env.VAPID_SUBJECT||'mailto:admin@example.com',pub,priv);
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function body(req){return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>200000)reject(Error('too large'));});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch(e){reject(e);}});req.on('error',reject);});}
function clear(id){const x=schedules.get(id);if(x){x.forEach(clearTimeout);schedules.delete(id);}}
const server=http.createServer(async(req,res)=>{
 const origin=req.headers.origin||'';if(origin===ORIGIN){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
 res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/health'&&req.method==='GET')return send(res,200,{ok:true,pushConfigured:!!(pub&&priv),activeSchedules:schedules.size});
 if(path==='/api/push/public-key'&&req.method==='GET')return pub?send(res,200,{ok:true,publicKey:pub}):send(res,503,{ok:false});
 if(path==='/api/push/subscribe'&&req.method==='POST'){try{const b=await body(req),s=b.subscription;if(!s?.endpoint||!s.keys?.p256dh||!s.keys?.auth)return send(res,400,{ok:false});subscriptions.set(s.endpoint,s);return send(res,200,{ok:true});}catch(e){return send(res,400,{ok:false});}}
 if(path==='/api/push/schedule'&&req.method==='POST'){try{if(!pub||!priv)return send(res,503,{ok:false});const b=await body(req),id=String(b.id||''),s=subscriptions.get(String(b.endpoint||''))||b.subscription,elapsed=Number(b.elapsed||0),startAt=Number(b.startAt||Date.now());if(!id||!s?.endpoint||!Number.isFinite(elapsed)||elapsed<0||elapsed>=3000||!Number.isFinite(startAt))return send(res,400,{ok:false});subscriptions.set(s.endpoint,s);clear(id);const timers=[];for(let i=0;i<25;i++){const due=i*120+115;if(due<=elapsed)continue;const delay=Math.max(0,startAt+(due-elapsed)*1000-Date.now());timers.push(setTimeout(async()=>{try{await webpush.sendNotification(s,JSON.stringify({title:'N-LINE ASSISTANT',body:'もう少しでカメラです。',tag:'nline-camera-'+i,url:'https://nyooooooooichi.github.io/N-LINE-ASSISTANT/'}),{TTL:120});}catch(e){if(e.statusCode===404||e.statusCode===410)subscriptions.delete(s.endpoint);console.warn('Push error',e.statusCode||e.message);}},delay));}schedules.set(id,timers);return send(res,200,{ok:true,scheduled:timers.length});}catch(e){return send(res,400,{ok:false});}}
 if(path==='/api/push/cancel'&&req.method==='POST'){try{const b=await body(req);clear(String(b.id||''));return send(res,200,{ok:true});}catch(e){return send(res,400,{ok:false});}}
 return send(res,404,{ok:false});
});
server.listen(PORT,'0.0.0.0',()=>console.log('N-LINE Push API listening on '+PORT));
