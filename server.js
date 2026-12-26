'use strict';
// Polidados online — servidor sem dependências (Node 16+).  node server.js
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=+process.env.PORT||3000,HOST=process.env.HOST||'0.0.0.0';
const TRUST=process.env.TRUST_PROXY==='1',FORCE_HTTPS=process.env.FORCE_HTTPS==='1';
const ORIGINS=(process.env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);
const MAX_ROOMS=+process.env.MAX_ROOMS||500,MAX_BODY=256*1024,MAX_STATE=200*1024;
const ID=/^[0-9a-f]{16}$/,KEY=/^[0-9a-f]{32,96}$/,CODE=/^[A-HJ-NP-Z]{4}$/;
const PE=require('./public/engine.js');
const rooms=new Map(),CL=new Map(),sseIp=new Map(),hits=new Map();
// ---- página + CSP (hash do script inline: nada de 'unsafe-inline' em scripts)
const page=fs.readFileSync(path.join(__dirname,'public','index.html'));
const m=/<script>([\s\S]*?)<\/script>/.exec(page.toString('utf8'));
const hash=crypto.createHash('sha256').update(m[1]).digest('base64');
const CSP=`default-src 'none'; script-src 'self' 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests`;
const SEC={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-DNS-Prefetch-Control':'off','Origin-Agent-Cluster':'?1',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin'};
const isHttps=req=>!!req.socket.encrypted||(TRUST&&req.headers['x-forwarded-proto']==='https');
const ipOf=req=>TRUST&&req.headers['x-forwarded-for']?String(req.headers['x-forwarded-for']).split(',').pop().trim():req.socket.remoteAddress;
const H=(req,extra)=>{const h={...SEC,...extra};if(isHttps(req))h['Strict-Transport-Security']='max-age=63072000; includeSubDomains';return h};
const send=(req,res,c,o)=>{res.writeHead(c,H(req,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}));res.end(JSON.stringify(o))};
// ---- limites de uso por IP
function limit(ip,key,max,win){const k=key+'|'+ip,n=Date.now();let h=hits.get(k);if(!h||n>h.r){h={r:n+win,c:0};hits.set(k,h)}return ++h.c<=max}
setInterval(()=>{const n=Date.now();for(const[k,h]of hits)if(n>h.r)hits.delete(k);for(const[c,r]of rooms)if(n-r.t>12*3600e3){rooms.delete(c);CL.delete(c)}},60e3).unref();
// ---- utilitários
const sha=s=>crypto.createHash('sha256').update(s).digest();
const pub=r=>({host:r.host,pl:r.pl.map(x=>({id:x.id,name:x.name})),st:r.st,rev:r.rev,state:r.state});
const bcast=code=>{const r=rooms.get(code),s=CL.get(code);if(!r||!s)return;const msg='data: '+JSON.stringify(pub(r))+'\n\n';s.forEach(x=>x.write(msg))};
const code4=()=>{let c;do c=[...Array(4)].map(()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('');while(rooms.has(c));return c};
const nm=n=>String(n||'').replace(/[\u0000-\u001f\u007f<>&"'`\\]/g,'').trim().slice(0,14)||'Jogador';
const auth=(r,b)=>{if(!ID.test(b.id)||!KEY.test(b.key))return null;const p=r.pl.find(x=>x.id===b.id);return p&&crypto.timingSafeEqual(p.kh,sha(b.key))?p:null};
function body(req){return new Promise((ok,no)=>{let n=0,over=false;const a=[];req.on('data',c=>{n+=c.length;if(n>MAX_BODY){if(!over){over=true;no(413)}}else a.push(c)});req.on('end',()=>{try{ok(JSON.parse(Buffer.concat(a).toString('utf8')||'{}'))}catch(e){no(400)}});req.on('error',()=>no(400))})}
const strip=o=>JSON.stringify(o,(k,v)=>k==='d0'?undefined:v);
function parseState(r,s,actor){ // valida formato, identidades e que ninguém altera o jogador dos outros
  if(typeof s!=='string'||s.length>MAX_STATE)return null;let g;try{g=JSON.parse(s)}catch(e){return null}
  if(!g||!Array.isArray(g.ps)||g.ps.length!==r.pl.length||!Number.isInteger(g.cur)||g.cur<0||g.cur>=g.ps.length)return null;
  for(let i=0;i<g.ps.length;i++){if(!g.ps[i]||g.ps[i].uid!==r.pl[i].id)return null;if(r.g&&i!==actor&&strip(g.ps[i])!==strip(r.g.ps[i]))return null}
  return g}
const turnOf=g=>g.over?null:g.ps[g.cur].uid;
const originOk=req=>{const o=req.headers.origin;if(!o)return false;try{const u=new URL(o);return u.host===req.headers.host||ORIGINS.includes(o)}catch(e){return false}};
// ---- servidor
const server=http.createServer(async(req,res)=>{try{
 if(FORCE_HTTPS&&!isHttps(req)){res.writeHead(308,{Location:'https://'+req.headers.host+req.url});return res.end()}
 const ip=ipOf(req),p=(req.url||'/').split('?')[0];
 if(!limit(ip,'all',300,10e3))return send(req,res,429,{err:'Muitas requisições. Aguarde um pouco.'});
 if(req.method==='GET'&&(p==='/'||p==='/index.html')){res.writeHead(200,H(req,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':CSP,'Cache-Control':'no-cache'}));return res.end(page)}
 if(req.method==='GET'&&p==='/favicon.ico'){res.writeHead(204,H(req,{}));return res.end()}
 if(req.method==='GET'&&(p==='/api/ping'||p==='/healthz'))return send(req,res,200,{ok:1});
 if(req.method==='GET'&&p.startsWith('/api/state/')){const c=p.slice(11);const r=CODE.test(c)&&rooms.get(c);return r?send(req,res,200,pub(r)):send(req,res,404,{gone:1})}
 if(req.method==='GET'&&p.startsWith('/api/events/')){
  const code=p.slice(12),r=CODE.test(code)&&rooms.get(code);
  if(!limit(ip,'sse',60,60e3))return send(req,res,429,{err:'Muitas conexões'});
  const n=sseIp.get(ip)||0;if(n>=20||(r&&(CL.get(code)||[]).size>=14))return send(req,res,429,{err:'Muitas conexões'});
  res.writeHead(200,H(req,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform',Connection:'keep-alive','X-Accel-Buffering':'no'}));
  if(!r){res.end('data: {"gone":1}\n\n');return}
  sseIp.set(ip,n+1);res.write('data: '+JSON.stringify(pub(r))+'\n\n');
  if(!CL.has(code))CL.set(code,new Set());CL.get(code).add(res);
  const ka=setInterval(()=>res.write(': k\n\n'),25e3);
  req.on('close',()=>{clearInterval(ka);const s=CL.get(code);s&&s.delete(res);sseIp.set(ip,Math.max(0,(sseIp.get(ip)||1)-1))});return}
 if(req.method==='GET'&&(p==='/manifest.webmanifest'||p==='/sw.js'||p==='/engine.js'||p==='/cards.js')){ // PWA: instalável como app
  const f=path.join(__dirname,'public',p.slice(1));
  return fs.readFile(f,(e,d)=>{if(e)return send(req,res,404,{err:'Não encontrado'});
   res.writeHead(200,H(req,{'Content-Type':p.endsWith('.js')?'application/javascript; charset=utf-8':'application/manifest+json; charset=utf-8','Cache-Control':'no-cache','Service-Worker-Allowed':'/'}));res.end(d)})}
 if(req.method==='GET'&&p.startsWith('/img/')){ // arte do jogo: só arquivos de public/img
  const dir=path.join(__dirname,'public','img'),f=path.normalize(path.join(__dirname,'public',decodeURIComponent(p))),ext=path.extname(f).toLowerCase();
  const MIME={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff':'font/woff'};
  if(!f.startsWith(dir+path.sep)||!MIME[ext])return send(req,res,404,{err:'Não encontrado'});
  return fs.readFile(f,(e,d)=>{if(e)return send(req,res,404,{err:'Não encontrado'});res.writeHead(200,H(req,{'Content-Type':MIME[ext],'Cache-Control':'public, max-age=3600'}));res.end(d)})}
 if(!p.startsWith('/api/'))return send(req,res,404,{err:'Não encontrado'});
 if(req.method!=='POST')return send(req,res,405,{err:'Método não permitido'});
 // proteção CSRF: só aceita POST vindo da própria origem
 if(!originOk(req))return send(req,res,403,{err:'Origem não permitida'});
 if(!/^application\/json\b/i.test(req.headers['content-type']||''))return send(req,res,415,{err:'Use JSON'});
 let b;try{b=await body(req)}catch(c){res.setHeader('Connection','close');return send(req,res,c===413?413:400,{err:c===413?'Pedido grande demais':'Pedido inválido'})}
 if(!b||typeof b!=='object'||Array.isArray(b))return send(req,res,400,{err:'Pedido inválido'});
 const a=p.slice(5);
 if(a==='create'){
  if(!limit(ip,'create',10,10*60e3))return send(req,res,429,{err:'Limite de salas criadas atingido. Tente mais tarde.'});
  if(!ID.test(b.id)||!KEY.test(b.key))return send(req,res,400,{err:'Identidade inválida'});
  if(rooms.size>=MAX_ROOMS)return send(req,res,503,{err:'Servidor lotado. Tente mais tarde.'});
  const c=code4();rooms.set(c,{host:b.id,pl:[{id:b.id,kh:sha(b.key),name:nm(b.name)}],st:'lobby',rev:0,state:'',g:null,turn:null,t:Date.now()});return send(req,res,200,{code:c})}
 const code=String(b.code||'').toUpperCase();
 const r=CODE.test(code)&&rooms.get(code);
 if(!r||a==='join'){if(!limit(ip,'try',40,60e3))return send(req,res,429,{err:'Muitas tentativas. Aguarde um minuto.'})}
 if(!r)return send(req,res,200,{err:'Sala não encontrada'});
 r.t=Date.now();
 if(a==='join'){
  if(!ID.test(b.id)||!KEY.test(b.key))return send(req,res,400,{err:'Identidade inválida'});
  const me=r.pl.find(x=>x.id===b.id);if(me)return send(req,res,200,crypto.timingSafeEqual(me.kh,sha(b.key))?{ok:1}:{err:'Identidade inválida'});
  if(r.st!=='lobby')return send(req,res,200,{err:'O jogo dessa sala já começou'});
  if(r.pl.length>=6)return send(req,res,200,{err:'Sala cheia (6/6)'});
  r.pl.push({id:b.id,kh:sha(b.key),name:nm(b.name)});bcast(code);return send(req,res,200,{ok:1})}
 const me=auth(r,b);if(!me)return send(req,res,200,{err:'Você não está nesta sala'});
 if(a==='leave'){if(r.st==='lobby'){r.pl=r.pl.filter(x=>x.id!==b.id);if(!r.pl.length){rooms.delete(code);(CL.get(code)||[]).forEach(x=>x.end('data: {"gone":1}\n\n'));CL.delete(code)}else{if(r.host===b.id)r.host=r.pl[0].id;bcast(code)}}return send(req,res,200,{ok:1})}
 if(a==='start'){if(r.host!==b.id)return send(req,res,200,{err:'Só o anfitrião pode começar'});if(r.st!=='lobby')return send(req,res,200,{err:'Já começou'});
  const G=PE.makeGame(r.pl.map(x=>({id:x.id,name:x.name})));r.st='play';r.rev=1;r.state=JSON.stringify(G);r.last=null;bcast(code);return send(req,res,200,{ok:1})}
 if(a==='act'){if(r.st!=='play')return send(req,res,200,{err:'Jogo não iniciado'});const ops=b.ops;
  if(!Array.isArray(ops)||!ops.length||ops.length>6)return send(req,res,200,{err:'Jogada inválida'});
  const seat=r.pl.indexOf(me);let T;try{T=JSON.parse(r.state)}catch(e){return send(req,res,500,{err:'Erro interno'})}
  for(const o of ops){if(!o||typeof o!=='object'||Array.isArray(o))return send(req,res,200,{err:'Jogada inválida'});const e=PE.act(T,seat,o);if(e)return send(req,res,200,{err:e})}
  r.last={seat,rev:r.rev+1,state:r.state};r.state=JSON.stringify(T);r.rev++;bcast(code);return send(req,res,200,{ok:1,rev:r.rev})}
 if(a==='undo'){const l=r.last,seat=r.pl.indexOf(me);if(r.st!=='play'||!l||l.seat!==seat||l.rev!==r.rev)return send(req,res,200,{err:'Não dá para desfazer: outro jogador já jogou depois.'});
  r.state=l.state;r.rev++;r.last=null;bcast(code);return send(req,res,200,{ok:1,rev:r.rev})}
 send(req,res,404,{err:'Não encontrado'});
}catch(e){console.error('erro:',e&&e.message);try{if(!res.headersSent)send(req,res,500,{err:'Erro interno'});else res.end()}catch(_){}}});
server.headersTimeout=10e3;server.requestTimeout=15e3;server.keepAliveTimeout=5e3;server.maxHeadersCount=50;
server.listen(PORT,HOST,()=>console.log('Polidados online em http://localhost:'+PORT));
process.on('uncaughtException',e=>console.error('uncaught:',e&&e.message));
process.on('unhandledRejection',e=>console.error('rejection:',e&&e.message));
for(const s of['SIGTERM','SIGINT'])process.on(s,()=>{server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),3e3).unref()});
