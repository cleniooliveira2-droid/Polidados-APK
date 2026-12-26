// Polidados — motor de regras (Manual Definitivo). Roda no servidor (Node) e no navegador (pré-visualização).
(function(root){'use strict';
const CARDS=(typeof module!=='undefined'&&module.exports)?require('./cards.js'):root.CARDS;
const COL=['#3b78e0','#de4141','#3cae5a','#f2c428','#9159cd'];
const TAG={ext:'DRAFT',fur:'DRAFT',fil:'DRAFT',cam:'ALOCAÇÃO',cor:'ALOCAÇÃO',res:'ALOCAÇÃO',esp:'ALOCAÇÃO',ban:'FIM',lim:'FIM',sob:'FIM'};
const AN={cam:'Camaleão',cor:'Coringa Numérico',res:'Pegue as Sobras',esp:'Espelho de Valor',ban:'Bancada Ampliada',lim:'Recarga',sob:'Sobras',ext:'Dado Extra',fur:'Fura-Fila',fil:'Reciclar'};
const AT={cam:'ignore a cor exigida em 1 bloco ao alocar 1 dado.',cor:'ignore o número exigido em 1 bloco ao alocar 1 dado.',res:'pegue 1 dado do descarte e aloque em uma carta sua.',esp:'inverta 1 dado seu para a face oposta (7 − valor).',ban:'compre +1 carta para a bancada (até 4).',lim:'devolva à bag os dados do descarte.',sob:'escolha um dado que sobrou do draft e pegue-o para usar/alocar.',ext:'saque e role +1 dado da bag para o draft.',fur:'escolha seu 1º dado antes do início do draft.',fil:'escolha 1 dado do descarte; todos os dados dessa cor voltam para a bag.'};
const PHL={setup:'Preparação',dh:'Draft · habilidades',draft:'Snake draft',al:'Alocação',co:'Encerramento'};
const SIM={setup:1,dh:1,al:1,co:1};
function rnd(G){G.sd=(Math.imul(G.sd,1664525)+1013904223)>>>0;return G.sd/4294967296}
function shuf(G,a){for(let i=a.length;--i>0;){const j=rnd(G)*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a}
const roll=G=>1+rnd(G)*6|0;
const inst=c=>({id:c.id,s:c.s,m:c.m,ab:c.ab,cut:0,cells:c.cells.map(x=>({r:x.r,c:x.c,col:x.col,val:x.val,die:null,cut:0}))});
const full=c=>c.cells.every(x=>x.die||x.cut);
const ok=(d,x,w)=>!x.die&&!x.cut&&(w=='c'||x.col==null||x.col==d.col)&&(w=='v'||x.val==null||x.val==d.v);
function drawDie(G){if(!G.bag.length){G.bag=shuf(G,G.dis.map(x=>x.col));G.dis=[]}return G.bag.length?{id:++G.did,col:G.bag.pop(),v:roll(G)}:null}
function drawCards(G,k){if(G.deck.length<k&&G.cdis.length){G.deck=[...shuf(G,G.cdis.map(i=>inst(CARDS[i-1]))),...G.deck];G.cdis=[]}return G.deck.splice(-k)}
// ---- peças e grade
function norm(a){const mr=Math.min(...a.map(x=>x[0])),mc=Math.min(...a.map(x=>x[1]));return a.map(([r,c,i])=>[r-mr,c-mc,i]).sort((a,b)=>a[0]-b[0]||a[1]-b[1])}
const rotSh=sh=>norm(sh.map(([r,c,i])=>[c,-r,i])),flipSh=sh=>norm(sh.map(([r,c,i])=>[r,-c,i]));
const shapeOf=c=>c.cells.map((x,i)=>[x.r,x.c,i]).filter(a=>!c.cells[a[2]].cut).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
function orient(c,rot,flip){let sh=shapeOf(c);if(!sh.length)return sh;if(flip)sh=flipSh(sh);for(let i=0;i<(rot|0)%4;i++)sh=rotSh(sh);return sh}
const pos=(sh,a)=>sh.map(([r,c])=>[a[0]+r-sh[0][0],a[1]+c-sh[0][1]]);
const valid=(g,ps)=>ps.every(([y,x])=>y>=0&&y<6&&x>=0&&x<6&&!g[y][x]);
function canFit(p,c){if(!shapeOf(c).length)return true;for(let f=0;f<2;f++)for(let k=0;k<4;k++){const sh=orient(c,k,f);for(let y=0;y<6;y++)for(let x=0;x<6;x++)if(valid(p.g,pos(sh,[y,x])))return true}return false}
function sc(G,p){let b=0,e=0;p.g.forEach(r=>r.forEach(x=>x?b+=x.v:e++));const mx=Math.max(...G.ps.map(q=>q.st));return[['Blocks',b],['Stars',3*p.st],['More Stars',p.st==mx&&mx>0?5:0],['Lines',p.dr.filter(Boolean).length],['Columns',p.dc.filter(Boolean).length],['Blank Spaces',-e]]}
const tot=(G,p)=>sc(G,p).reduce((a,x)=>a+x[1],0);
// ---- criação / rodadas
function makeGame(players){const n=players.length;
 const G={sd:(Math.random()*4294967296)>>>0,ps:players.map(q=>({name:q.name,uid:q.id||null,g:[...Array(6)].map(_=>Array(6).fill(null)),st:1,mn:4,tray:[],pool:[],ab:[],dr:[],dc:[],sub:null,wl:null,pc:0,cc:0,dn:false})),deck:[],cdis:[],bag:[],dis:[],table:[],left:[],dord:[],ds:0,first:0,cur:-1,phase:'setup',rd:1,did:0,over:false,note:''};
 G.deck=shuf(G,CARDS.map(inst));COL.forEach((_,c)=>{for(let i=0;i<6;i++)G.bag.push(c)});G.bag=shuf(G,G.bag);G.first=rnd(G)*n|0;
 G.ps.forEach(p=>{p.sub={rp:{cards:drawCards(G,5),keep:3}}});return G}
function newRound(G){const n=G.ps.length;G.table=[];for(let i=0;i<2*n+1;i++){const d=drawDie(G);if(d)G.table.push(d)}
 const o=[...Array(n)].map((_,i)=>(G.first+i)%n);G.dord=[...o,...o.slice().reverse()];G.ds=0;G.phase='dh';G.cur=-1;G.left=[];G.ps.forEach(p=>{p.dn=false;p.pc=0;p.cc=0;p.wl=null;p.sub=null})}
function endDraft(G){G.left=G.table.map(d=>d.id);G.dis.push(...G.table);G.table=[];G.phase='al';G.cur=-1;G.ps.forEach(p=>{p.dn=false})}
function maybeAdvance(G){if(G.over||!SIM[G.phase]||!G.ps.every(p=>p.dn))return;const ph=G.phase;G.ps.forEach(p=>{p.dn=false});
 if(ph=='setup')newRound(G);else if(ph=='co'){G.first=(G.first+1)%G.ps.length;G.rd++;newRound(G)}
 else if(ph=='dh'){G.phase='draft';G.ds=0;G.cur=G.dord[0];if(!G.table.length)endDraft(G)}
 else if(ph=='al')G.phase='co'}
function finishCard(G,seat,ci,keep){const p=G.ps[seat],card=p.tray[ci];card.cells.forEach(x=>{if(x.die)G.bag.push(x.die.col)});G.bag=shuf(G,G.bag);
 if(keep){if(!card.cut){p.st+=card.s;p.mn+=card.m}p.ab.push({k:card.ab,id:card.id})}else G.cdis.push(card.id);
 p.tray.splice(ci,1);p.cc++;
 for(let i=0;i<6;i++){if(!p.dr[i]&&p.g[i].every(Boolean)){p.dr[i]=1;i%2?p.mn++:p.st++}if(!p.dc[i]&&p.g.every(r=>r[i])){p.dc[i]=1;i%2?p.st++:p.mn++}}
 if(p.g.every(r=>r.every(Boolean))){G.over=true;G.note=p.name+' preencheu toda a grade!'}}
function coStep2(G,seat){const p=G.ps[seat],n=p.cc;if(n>=3)p.st++;
 if(n>0&&p.tray.length<3){const[d,k]=n==1?[2,1]:n==2?[3,2]:[5,3];p.sub={rp:{cards:drawCards(G,d),keep:k}};return}p.dn=true}
const dieIdx=(arr,id)=>arr.findIndex(d=>d.id===id);
// ---- ações (cada uma validada no servidor); devolve '' se ok, ou a mensagem de erro
function act(G,seat,o){const p=G.ps[seat],ph=G.phase;if(!p||!o||typeof o.a!=='string')return'Jogada inválida.';if(G.over)return'O jogo terminou.';
 if(ph!=='draft'&&p.dn)return'Você já concluiu esta fase; aguarde os outros jogadores.';
 const sub=p.sub,hasSub=!!sub,A=o.a;
 if(hasSub&&!(A=='rpgo'||A=='kpgo'||(sub.ab&&['ar','as','ah','af','at','sbx'].includes(A))))return'Resolva a escolha pendente primeiro.';
 if(A=='rpgo'){if(!sub||!sub.rp)return'Nada para escolher.';const R=sub.rp,k=Array.isArray(o.keep)?o.keep.map(Number):[];if(k.length!=R.keep||new Set(k).size!=k.length||k.some(i=>!(i>=0&&i<R.cards.length)))return'Escolha '+R.keep+' carta(s).';
  R.cards.forEach((c,i)=>{if(k.includes(i))p.tray.push(inst(CARDS[c.id-1]));else G.deck.unshift(c)});p.sub=null;p.dn=true}
 else if(A=='kpgo'){if(!sub||!sub.kp)return'Nada para escolher.';const k=Array.isArray(o.keep)?o.keep.map(Number):[];if(k.length!=2||new Set(k).size!=2||k.some(i=>!(i>=0&&i<p.ab.length)))return'Escolha 2 habilidades.';
  p.ab.forEach((it,i)=>{if(!k.includes(i))G.cdis.push(it.id)});p.ab=p.ab.filter((_,i)=>k.includes(i));p.sub=null;coStep2(G,seat)}
 else if(A=='tp'){if(ph!=='draft'||G.cur!==seat)return'Não é a sua vez de escolher.';const i=dieIdx(G.table,+o.id);if(i<0)return'Esse dado não está mais na mesa.';
  p.pool.push(G.table.splice(i,1)[0]);G.ds++;if(G.ds>=G.dord.length||!G.table.length)endDraft(G);else G.cur=G.dord[G.ds]}
 else if(A=='at'){if(ph!=='dh'||!sub||!sub.ab||sub.ab.k!=='fur')return'Fura-Fila não está ativo.';const i=dieIdx(G.table,+o.id);if(i<0)return'Esse dado não está mais na mesa.';
  p.pool.push(G.table.splice(i,1)[0]);const j=G.dord.indexOf(seat);if(j>=0)G.dord.splice(j,1);G.cdis.push(sub.ab.id);p.sub=null}
 else if(A=='ar'||A=='as'){const k=A=='ar'?'res':'sob';if(!sub||!sub.ab||sub.ab.k!==k)return'Habilidade não ativa.';const i=dieIdx(G.dis,+o.id);if(i<0)return'Esse dado não está mais no descarte.';
  if(k=='sob'&&!G.left.includes(G.dis[i].id))return'Esse não é um dado que sobrou do draft.';p.pool.push(G.dis.splice(i,1)[0]);G.cdis.push(sub.ab.id);p.sub=null}
 else if(A=='ah'){if(!sub||!sub.ab||sub.ab.k!=='esp')return'Habilidade não ativa.';const i=dieIdx(p.pool,+o.id);if(i<0)return'Dado inválido.';p.pool[i].v=7-p.pool[i].v;G.cdis.push(sub.ab.id);p.sub=null}
 else if(A=='af'){if(!sub||!sub.ab||sub.ab.k!=='fil')return'Habilidade não ativa.';const c=+o.c;if(!(c>=0&&c<5))return'Cor inválida.';
  G.bag=shuf(G,G.bag.concat(G.dis.filter(x=>x.col==c).map(x=>c)));G.dis=G.dis.filter(x=>x.col!=c);G.cdis.push(sub.ab.id);p.sub=null}
 else if(A=='ua'){const i=+o.i,it=p.ab[i];if(!it)return'Habilidade inválida.';const t=TAG[it.k];
  if(!((ph=='dh'&&t=='DRAFT')||(ph=='al'&&t=='ALOCAÇÃO')||(ph=='co'&&t=='FIM')))return'Essa habilidade só vale na fase '+t+'.';
  const k=it.k;if((k=='res'||k=='fil')&&!G.dis.length)return'O descarte está vazio.';if(k=='sob'&&!G.dis.some(d=>G.left.includes(d.id)))return'Não há dado de sobra no descarte.';
  if(k=='esp'&&!p.pool.length)return'Você não tem dados na mão.';if(k=='fur'&&!G.table.length)return'A mesa está vazia.';if(k=='ban'&&p.tray.length>=4)return'A bancada já tem 4 cartas.';
  p.ab.splice(i,1);
  if(k=='res'||k=='sob'||k=='esp'||k=='fil'||k=='fur'){p.sub={ab:{k,id:it.id}};maybeAdvance(G);return''}
  G.cdis.push(it.id);
  if(k=='ext'){const d=drawDie(G);if(d)G.table.push(d)}else if(k=='lim'){G.bag=shuf(G,G.bag.concat(G.dis.map(x=>x.col)));G.dis=[]}
  else if(k=='ban'){const c=drawCards(G,1);if(c.length)p.tray.push(c[0])}else if(k=='cam')p.wl='c';else if(k=='cor')p.wl='v'}
 else if(A=='sbx'){if(!sub||!sub.ab)return'Nada para cancelar.';p.ab.push({k:sub.ab.k,id:sub.ab.id});p.sub=null}
 else if(A=='wx'){p.wl=null}
 else if(A=='rrl'){if(ph!=='dh')return'Só na fase de habilidades de Draft.';const ids=Array.isArray(o.ids)?o.ids.map(Number):[];if(!ids.length||ids.length>2||new Set(ids).size!=ids.length)return'Escolha 1 ou 2 dados.';if(p.st<1)return'Você precisa de 1 ★.';
  const ds=ids.map(id=>G.table.find(d=>d.id===id));if(ds.some(d=>!d))return'Dado inválido.';p.st--;ds.forEach(d=>{d.v=roll(G)})}
 else if(A=='mp'||A=='mm'){if(ph!=='al')return'Luas só na fase de alocação.';const i=dieIdx(p.pool,+o.id);if(i<0)return'Dado inválido.';if(p.mn<1)return'Você não tem ☾.';
  const d=p.pool[i];d.v=(d.v+(A=='mp'?0:4))%6+1;p.mn--}
 else if(A=='tr'){if(ph!=='al')return'Só na fase de alocação.';if(p.st<1)return'Você precisa de 1 ★.';p.st--;p.mn+=4}
 else if(A=='cut'){if(ph!=='al'&&ph!=='co')return'Só na alocação ou no encerramento.';if(p.st<1)return'Você precisa de 1 ★.';const c=p.tray[+o.c],x=c&&c.cells[+o.b];if(!x||x.die||x.cut)return'Escolha um bloco vazio.';x.cut=1;c.cut=1;p.st--}
 else if(A=='sw'){if(ph!=='al')return'Só na fase de alocação.';if(p.st<2)return'Você precisa de 2 ★.';const ci=+o.c,old=p.tray[ci];if(!old)return'Carta inválida.';const nw=drawCards(G,1)[0];if(!nw)return'O baralho está vazio.';
  p.st-=2;const card=inst(CARDS[nw.id-1]);old.cells.forEach(x=>{if(!x.die)return;const y=card.cells.find(z=>!z.die&&ok(x.die,z,0));if(y)y.die=x.die;else G.dis.push(x.die)});G.cdis.push(old.id);p.tray[ci]=card}
 else if(A=='bk'){if(ph!=='al'&&ph!=='co')return'Só na alocação ou no encerramento.';const i=dieIdx(p.pool,+o.id),c=p.tray[+o.c],x=c&&c.cells[+o.b];if(i<0||!x)return'Jogada inválida.';
  if(!ok(p.pool[i],x,p.wl))return'Cor ou valor não combinam.';x.die=p.pool.splice(i,1)[0];p.wl=null;p.pc++}
 else if(A=='ok'){if(ph!=='co')return'Só no encerramento.';const ci=+o.ci,card=p.tray[ci];if(!card||!full(card))return'Carta incompleta.';
  const sh=orient(card,o.rot,o.flip);let ps=[];if(sh.length){if(!Array.isArray(o.at)||o.at.length!=2)return'Posicione a peça.';ps=pos(sh,o.at.map(Number));if(!valid(p.g,ps))return'A peça não cabe aí.'}
  const cells=sh.map(a=>card.cells[a[2]]),total=cells.reduce((a,x)=>a+(x.die?x.die.v:0),0),seen=new Set(),comp=[];
  cells.forEach((x,k)=>{if(seen.has(k))return;const st=[k],g=[];seen.add(k);while(st.length){const q=st.pop();g.push(q);cells.forEach((y,j)=>{if(!seen.has(j)&&Math.abs(y.r-cells[q].r)+Math.abs(y.c-cells[q].c)==1){seen.add(j);st.push(j)}})}comp.push(g)});
  const each=comp.length>1?Math.floor(total/comp.length):total;comp.forEach(g=>g.forEach((k,n)=>{const[y,x]=ps[k];p.g[y][x]={col:cells[k].die?cells[k].die.col:cells[k].col,v:n==0?each:0}}));finishCard(G,seat,ci,true)}
 else if(A=='dd'){if(ph!=='co')return'Só no encerramento.';const ci=+o.ci,card=p.tray[ci];if(!card||!full(card))return'Carta incompleta.';if(canFit(p,card))return'A peça ainda cabe na grade.';finishCard(G,seat,ci,false)}
 else if(A=='dhdone'){if(ph!=='dh')return'Fase errada.';p.dn=true}
 else if(A=='aldone'){if(ph!=='al')return'Fase errada.';if(p.pool.some(d=>p.tray.some(c=>c.cells.some(x=>ok(d,x,p.wl)))))return'Encaixe obrigatório: ainda há dado que pode ser alocado.';
  if(!(p.pc>0)&&p.pool.length){p.mn++;G.note=p.name+' não alocou nenhum dado e ganhou 1 ☾'}G.dis.push(...p.pool);p.pool=[];p.wl=null;p.dn=true}
 else if(A=='codone'){if(ph!=='co')return'Fase errada.';if(p.tray.some(full))return'Desenhe todas as cartas completas antes de concluir.';G.dis.push(...p.pool);p.pool=[];p.wl=null;if(p.ab.length>2)p.sub={kp:true};else coStep2(G,seat)}
 else return'Jogada desconhecida.';
 maybeAdvance(G);return''}
const E={act,makeGame,COL,TAG,AN,AT,PHL,SIM,full,ok,sc,tot,valid,pos,rotSh,flipSh,orient,shapeOf,canFit,inst};
if(typeof module!=='undefined'&&module.exports)module.exports=E;else root.PE=E;
})(typeof self!=='undefined'?self:this);
