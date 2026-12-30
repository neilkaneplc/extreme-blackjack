// Extreme Blackjack on Cloudflare Workers.
// Each table is one Durable Object. It holds the shoe and the hidden card; browsers only get what they may see.
import{DurableObject}from'cloudflare:workers';
import{solve,makeShoe,newRound,act,choose,next,targets,options,hv,bonus,step,PAY,PAY_NAMES,STYLES,describe,isTwoD,holeKnown,noNatural,reviewSeats,reviewOf,timeUp,dealersCall,cash,pence}from'./engine.js';
const E={solve,makeShoe,newRound,act,choose,next,targets,options,hv,bonus,step,PAY,PAY_NAMES,STYLES,describe,isTwoD,holeKnown,noNatural,reviewSeats,reviewOf,timeUp,dealersCall,cash,pence};

// ---- house rules a new table starts with; the host can change them at the table ----
const DEFAULTS={decks:6,jokers:2,take:true,quad:true,triple:true,dealerDouble:true,marked:false,maxHands:4,peek:true,das:true,hitAces:true,surrender:false,pay:PAY};
const CHOICES={decks:[1,2,4,6,8],jokers:[0,1,2,4],maxHands:[1,2,3,4]};
const freshRules=()=>({...DEFAULTS,pay:{...PAY}});
// checked copy of the rules with the host's changes applied; anything unrecognised is refused
function changeRules(old,changes){
  const out={...old,pay:{...old.pay}};
  if(!changes||typeof changes!=='object')throw'Bad request.';
  for(const[k,v]of Object.entries(changes)){
    if(k==='pay'){if(!v||typeof v!=='object')throw'Bad request.';
      for(const[hand,odds]of Object.entries(v)){if(!Object.hasOwn(PAY,hand)||typeof odds!=='number'||!(odds>=0&&odds<=1000))throw'Payouts must be between 0 and 1000.';out.pay[hand]=Math.round(odds*100)/100;}}
    else if(!Object.hasOwn(DEFAULTS,k))throw'Unknown rule.';
    else if(k in CHOICES){if(!CHOICES[k].includes(v))throw'That value is not offered.';out[k]=v;}
    else{if(typeof v!=='boolean')throw'Bad request.';out[k]=v;}}
  return out;}
const BOT_MS=900,IDLE_MS=24*3600e3;
const rand=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const hex=n=>[...crypto.getRandomValues(new Uint8Array(n))].map(b=>b.toString(16).padStart(2,'0')).join('');
const rulesFor=(players,rules)=>({...rules,pay:{...rules.pay},seats:players.length,styles:players.map(p=>p.bot),syn:players.map(p=>p.syn)});
// computer players' strategy, built on first use for each combination of rules that changes it
const solvers=new Map();
function getSolver(R){const key=JSON.stringify([R.pay,R.peek,R.das,R.hitAces,R.quad,R.triple]);
  let s=solvers.get(key);
  if(!s){if(solvers.size>=6)solvers.delete(solvers.keys().next().value);solvers.set(key,s=E.solve({...R}));}
  return s;}

const live=r=>r.g&&!r.g.over;
const clean=n=>String(n||'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,16);
// keep the last few rounds of the action log, with names as they were at the time
function archive(r){if(!r.g)return;r.history.unshift({n:r.round,lines:E.describe(r.g,r.players.map(p=>p.name))});r.history.length=Math.min(r.history.length,10);r.g=null;r.review=null;}
function addPlayer(r,name,bot){
  if(live(r))throw'A round is being played. Join when it ends.';
  if(r.players.length>=5)throw'This table is full.';
  const p={pid:hex(4),token:bot?null:hex(16),name:name||(bot?E.STYLES[bot]+' bot':'Player '+(r.players.length+1)),bot,syn:false,hands:1,score:0,streams:new Set()};
  archive(r);r.players.push(p);return p;}
// who has to act now
function actor(r){const g=r.g;if(!live(r))return null;return['dealer','move','next'].includes(g.choice)?g.banker:g.hands[g.at].seat;}
function settleScores(r){const g=r.g;if(!g||!g.over||g.paid)return;g.paid=true;
  for(const h of g.hands){r.players[h.seat].score+=h.net;r.players[g.banker].score-=h.net;}
  r.banker=(g.banker+1)%r.players.length;
  const net={[r.players[g.banker].pid]:-g.hands.reduce((a,h)=>a+h.net,0)};for(const s of E.reviewSeats(g))net[r.players[s].pid]=E.reviewOf(g,s).net;
  r.ledger.push({n:r.round,d:r.players[g.banker].pid,net});r.ledger=r.ledger.slice(-50);r.review={i:0};}
const reviewing=r=>!!r.review&&!!r.g&&r.g.over;
// whose button moves the review on: the player in focus if they are here, otherwise the host
const reviewer=(r,streams)=>{const s=E.reviewSeats(r.g)[r.review.i],p=r.players[s];return!p.bot&&streams.get(p.token)?.size?s:0;};
function nextReview(r){r.review.i+1<E.reviewSeats(r.g).length?r.review.i++:r.review=null;}
// is a person being waited for, and at which decision
const waiting=r=>reviewing(r)||(live(r)&&!r.players[actor(r)].bot);
const clockKey=r=>{const g=r.g;return[r.round,r.review?.i,g&&g.over,g&&g.choice,g&&g.at,g&&g.hist.length,g&&g.dealer.length].join();};
function botTurn(r){const g=r.g;if(g.choice==='next')E.next(g);else E.step(g,getSolver(g.R));}
function deal(r){
  const n=r.players.length;if(n<2)throw'At least two players are needed.';
  const banker=r.banker??n-1;
  const rules=rulesFor(r.players,r.rules);
  archive(r);r.round++;
  r.shoe=r.shoe||E.makeShoe(rules,rand);
  r.shoe.cards.length||r.shoe.shuffle();
  r.g=E.newRound(rules,r.shoe,r.bet,banker,!r.players[banker].bot,true,r.players.map(p=>p.hands));}

// ---- what one player is allowed to see ----
function view(r,me){
  const g=r.g,a=actor(r),names=r.players.map(p=>p.name),face=c=>({1:'A',11:'J',12:'Q',13:'K'}[c.r]||c.r)+'♠♥♦♣'[c.s];
  const v={code:r.code,me,host:me===0,bet:r.bet,secs:r.secs||20,phase:!g?'lobby':g.over?'over':'play',actor:a,buttons:[],targets:[],msg:'',
    banker:g&&!g.over?g.banker:(r.banker??r.players.length-1),
    rules:r.rules,marked:g&&!g.over?!!g.R.marked:r.rules.marked,round:r.round,history:r.history,log:g?E.describe(g,names):[],
    nextMarked:r.rules.marked&&!!r.shoe&&!(!live(r)&&r.shoe.i>r.shoe.cards.length*0.7)&&E.isTwoD(r.shoe.cards[r.shoe.i]),
    holeMarked:!!g&&!g.over&&E.holeKnown(g),
    players:r.players.map(p=>({name:p.name,score:Math.round(p.score*100)/100,bot:p.bot&&E.STYLES[p.bot],syn:p.syn,hands:p.hands,online:!!p.bot||p.streams.size>0}))};
  v.ledger=r.ledger.map(x=>({n:x.n,d:r.players.findIndex(p=>p.pid===x.d),net:r.players.map(p=>x.net[p.pid]??null)}));
  v.left=waiting(r)?Math.max(0,r.deadline-Date.now()):null;
  if(!g)return v;
  const hidden=!g.over&&!g.revealed,dv=E.hv(g.dealer),dk=!hidden&&E.bonus(g.dealer.filter(c=>c.r),false,g.R.pay);
  v.round=g.banker;
  v.dealer=g.dealer.map((c,i)=>hidden&&i===1?null:c);
  v.dtotal=hidden?(g.dealer[0].v||'Joker'):dv.total;v.dbonus=dk?E.PAY_NAMES[dk]:'';
  v.hands=g.hands.map((h,i)=>{const t=E.hv(h.c),k=!g.over&&E.bonus(h.c.filter(c=>c.r),E.noNatural(h),g.R.pay);return{bonus:k?E.PAY_NAMES[k]+' '+g.R.pay[k]+'/1':'',seat:h.seat,c:h.c,stake:g.bet*h.m,total:t.total,soft:t.soft&&(t.total<21||(!g.over&&!h.done)),
    on:!g.over&&g.choice!=='next'&&g.choice!=='move'&&g.choice!=='dealer'&&i===g.at,res:g.over?h.label+(h.net?' '+(h.net>0?'+':'−')+E.cash(h.net):''):''};});
  const log=g.log.map(x=>typeof x==='string'?x:x.by!==undefined?`${names[x.by]}'s joker took ${face(x.card)} from the dealer.`:`The dealer's joker took ${face(x.card)} from ${names[x.seat]}.`);
  if(reviewing(r)){const seats=E.reviewSeats(g),s=seats[r.review.i],who=reviewer(r,r.streams);
    const dt=E.hv(g.dealer.filter(c=>c.r)).total;
    v.review={seat:s,i:r.review.i,of:seats.length,dt:dt>21?'a bust':dt,...E.reviewOf(g,s),total:Math.round(r.players[s].score*100)/100,press:me===0||me===who};
    v.msg=`Hand review. ${names[g.banker]} dealt and finished on ${v.review.dt}.`;return v;}
  if(g.over){const net=-g.hands.reduce((s,h)=>s+h.net,0);v.msg=[`${names[g.banker]} dealt: ${net<0?'−':'+'}${E.cash(net)}.`,...log,`${names[r.banker]} deals next.`].join(' ');return v;}
  v.msg=a===me?'Your move.':`Waiting for ${names[a]}.`;
  if(log.length)v.msg+=' '+log[log.length-1];
  if(a!==me)return v;
  const b=(k,label)=>v.buttons.push({k,label});
  if(g.choice==='next')b('next',g.revealed?'Next card':g.dealer[0].r?"Reveal dealer's card":"Use dealer's joker");
  else if(g.choice==='move'){v.msg=`Your move as dealer on ${dv.total}.`;b('H','Draw a card');if(g.move.stand)b('S','Stand on '+dv.total);if(g.move.dd)b('DD','Dealer-Double');}
  else if(g.choice){v.msg='You have a joker. Tap a gold-edged card to take it, or draw from the deck.';b('deck','Take next card from the deck');
    v.targets=E.targets(g,g.choice==='dealer');}
  else{const o=E.options(g),h=g.hands[g.at];
    if(h.robbed)v.msg=`A card was taken. Play on from ${E.hv(h.c).total}.`;
    b('H','Hit');b('S','Stand');if(o.canDouble)b('D','Double ×2');if(o.canQuad)b('Q','Double-double ×4');if(o.canTriple)b('T','Double-double-double ×8');if(o.canSplit)b('P','Split');if(o.canSurrender)b('U','Surrender');}
  return v;}

// apply one checked action from a browser to the table
function apply(r,body,streams){
  const me=r.players.findIndex(p=>p.token&&p.token===body.token);if(me<0)throw'You are not at this table.';
  const p=r.players[me],host=me===0,between=()=>{if(live(r))throw'Wait for the round to end.';},g=r.g;
  switch(body.type){
    case'bot':if(!host)throw'Only the host can add computer players.';if(!Object.hasOwn(E.STYLES,body.style))throw'Unknown style.';addPlayer(r,'',body.style);break;
    case'drop':{between();if(!host)throw'Only the host can remove players.';const s=+body.seat;if(!(s>0&&s<r.players.length))throw'No such player.';
      archive(r);r.players.splice(s,1);r.banker=null;break;}
    case'rules':{between();if(!host)throw'Only the host sets the rules.';
      const next=body.reset===true?freshRules():changeRules(r.rules,body.rules);
      if(next.decks!==r.rules.decks||next.jokers!==r.rules.jokers)r.shoe=null; // a different deck needs a new shoe
      r.rules=next;break;}
    case'botset':{between();if(!host)throw'Only the host sets up computer players.';const q=r.players[+body.seat];if(!q||!q.bot)throw'No such computer player.';
      if(body.style!==undefined){if(!Object.hasOwn(E.STYLES,body.style))throw'Unknown style.';
        if(Object.values(E.STYLES).some(n=>q.name===n+' bot'))q.name=E.STYLES[body.style]+' bot';q.bot=body.style;}
      if(body.syn!==undefined)q.syn=!!body.syn;
      if(body.hands!==undefined){if(![1,2,3].includes(body.hands))throw'Choose 1 to 3 hands.';q.hands=body.hands;}
      break;}
    case'secs':between();if(!host)throw'Only the host sets the clock.';if(![20,30,40].includes(body.n))throw'Choose 20, 30 or 40 seconds.';r.secs=body.n;break;
    case'syn':between();p.syn=!!body.on;break;
    case'hands':between();if(![1,2,3].includes(body.n))throw'Choose 1 to 3 hands.';p.hands=body.n;break;
    case'bet':{between();if(!host)throw'Only the host sets the stake.';const n=E.pence(+body.bet);if(!(n>=0.01&&n<=1e6))throw'Enter a stake of at least £0.01.';r.bet=n;break;}
    case'deal':between();if(reviewing(r))throw'Finish the hand review first.';if(!host&&me!==(r.banker??r.players.length-1))throw'The next dealer deals.';deal(r);break;
    case'review':{if(!reviewing(r))break;if(+body.i!==r.review.i)break;if(me!==0&&me!==reviewer(r,streams))throw'Wait for the player being reviewed.';nextReview(r);break;}
    case'skip':{if(!host)throw'Only the host can do that.';if(!live(r))break;botTurn(r);break;} // plays one step for an absent player
    case'move':{
      if(actor(r)!==me)throw'It is not your turn.';
      const k=body.k;
      if(g.choice==='next'){if(k!=='next')throw'Press the card button.';E.next(g);}
      else if(g.choice==='move'){if(!(k==='H'||(k==='S'&&g.move.stand)||(k==='DD'&&g.move.dd)))throw'Not allowed now.';E.choose(g,k);}
      else if(g.choice){
        if(k==='deck')E.choose(g,null);
        else{const t=E.targets(g,g.choice==='dealer').find(t=>body.target&&t.h===body.target.h&&t.k===body.target.k);if(!t)throw'That card cannot be taken.';E.choose(g,t);}}
      else{const o=E.options(g),ok={H:true,S:true,D:o.canDouble,Q:o.canQuad,T:o.canTriple,P:o.canSplit,U:o.canSurrender};if(!Object.hasOwn(ok,k)||!ok[k])throw'Not allowed now.';E.act(g,k);}
      break;}
    default:throw'Unknown action.';
  }
}

// ---- the table object ----
export class Table extends DurableObject{
  constructor(ctx,env){super(ctx,env);this.streams=new Map();this.timer=null;this.r=null;
    ctx.blockConcurrencyWhile(async()=>{const s=await ctx.storage.get('room');if(s)this.r=this.revive(s);});}
  revive(s){const r={history:[],round:0,ledger:[],...s,shoe:null,g:null};
    for(const p of r.players)p.pid||=hex(4);
    r.rules=r.rules||{...freshRules(),marked:!!r.marked};delete r.marked; // tables saved before rules were editable
    if(s.shoe){r.shoe=makeShoe(rulesFor(r.players,r.rules),rand);r.shoe.cards=s.shoe.cards;r.shoe.i=s.shoe.i;}
    if(s.g){r.g={...s.g,R:{...r.rules,...s.g.R},shoe:r.shoe};}
    return r;}
  save(){const r=this.r;let g=null;
    if(r.g){const{R,shoe,dist,...rest}=r.g;g={...rest,R};}
    this.ctx.storage.put('room',{...r,g,shoe:r.shoe&&{cards:r.shoe.cards,i:r.shoe.i}});
    this.ctx.storage.setAlarm(Date.now()+IDLE_MS);}
  // how long the current decision gets; TURN_MS overrides the table's setting when testing
  limit(){const r=this.r;if(live(r)&&r.g.auto&&E.dealersCall(r.g))return Math.min(900,+this.env.TURN_MS||900);
    return +this.env.TURN_MS||(r.secs||20)*1000;}
  send(token){const me=this.r.players.findIndex(p=>p.token===token);if(me<0)return;
    for(const p of this.r.players)p.streams=this.streams.get(p.token)||new Set();
    this.r.streams=this.streams;
    const data=new TextEncoder().encode('data: '+JSON.stringify(view(this.r,me))+'\n\n');
    for(const p of this.r.players)delete p.streams;delete this.r.streams;
    for(const c of this.streams.get(token)||[])try{c.enqueue(data);}catch(e){}}
  broadcast(){
    for(const[token,set]of this.streams)if(!this.r.players.some(p=>p.token===token)){ // removed by the host
      this.streams.delete(token);for(const c of set)try{c.close();}catch(e){}}
    for(const p of this.r.players)if(p.token)this.send(p.token);}
  // bank a finished round, save, tell everyone, and let a computer player act
  after(){const r=this.r;clearTimeout(this.timer);settleScores(r);
    const key=clockKey(r);if(key!==r.key){r.key=key;r.deadline=Date.now()+this.limit();}
    this.save();this.schedule();this.broadcast();}
  schedule(){clearTimeout(this.timer);const r=this.r,a=actor(r);if(!this.streams.size)return;
    if(a!==null&&r.players[a].bot)this.timer=setTimeout(()=>{botTurn(r);this.after();},+this.env.BOT_MS||BOT_MS);
    else if(waiting(r))this.timer=setTimeout(()=>{reviewing(r)?nextReview(r):E.timeUp(r.g);this.after();},Math.max(0,r.deadline-Date.now()));}
  async alarm(){if(this.streams.size)return this.ctx.storage.setAlarm(Date.now()+IDLE_MS);
    await this.ctx.storage.deleteAll();this.r=null;}

  async fetch(request){
    const url=new URL(request.url);
    if(url.pathname==='/events')return this.events(url.searchParams.get('token'));
    const body=await request.json();
    try{
      let out={};
      if(body.type==='create'){
        if(this.r)throw'Please try again.';
        this.r={code:body.code,players:[],g:null,banker:null,bet:0.5,secs:20,shoe:null,ledger:[],history:[],round:0,rules:freshRules()};
        out={code:body.code,token:addPlayer(this.r,clean(body.name)).token};
      }else{
        if(!this.r)throw'No table with that code.';
        if(body.type==='join')out={code:this.r.code,token:addPlayer(this.r,clean(body.name)).token};
        else apply(this.r,body,this.streams);
      }
      for(const p of this.r.players)delete p.streams;
      this.after();return Response.json(out);
    }catch(e){
      if(typeof e!=='string')console.error(e);
      return Response.json({error:typeof e==='string'?e:'Something went wrong.'},{status:400});}
  }
  events(token){
    if(!this.r||!token||!this.r.players.some(p=>p.token===token))return new Response(null,{status:404});
    let ctl,beat;
    const drop=()=>{clearInterval(beat);const set=this.streams.get(token);if(!set||!set.delete(ctl))return;
      if(!set.size)this.streams.delete(token);if(this.r){this.broadcast();this.schedule();}};
    const body=new ReadableStream({
      start:c=>{ctl=c;if(!this.streams.size&&this.r)this.r.deadline=Date.now()+this.limit();if(!this.streams.has(token))this.streams.set(token,new Set());this.streams.get(token).add(c);
        beat=setInterval(()=>{try{c.enqueue(new TextEncoder().encode(': ping\n\n'));}catch(e){drop();}},20000);
        this.broadcast();this.schedule();},
      cancel:drop});
    return new Response(body,{headers:{'content-type':'text/event-stream','cache-control':'no-cache'}});
  }
}

// ---- front door: send each request to its table ----
export default{async fetch(request,env){
  const url=new URL(request.url),table=code=>env.TABLES.get(env.TABLES.idFromName(code));
  const CODE=/^[0-9A-F]{6}$/;
  if(url.pathname==='/events'&&request.method==='GET'){
    const code=(url.searchParams.get('code')||'').toUpperCase();
    return CODE.test(code)?table(code).fetch(request):new Response(null,{status:404});}
  if(url.pathname==='/api'&&request.method==='POST'){
    const text=await request.text();let body;
    try{if(text.length>4000)throw 0;body=JSON.parse(text);if(!body||typeof body!=='object')throw 0;}catch(e){return Response.json({error:'Bad request.'},{status:400});}
    const code=body.type==='create'?hex(3).toUpperCase():String(body.code||'').toUpperCase();
    if(!CODE.test(code))return Response.json({error:'No table with that code.'},{status:400});
    return table(code).fetch('https://table/api',{method:'POST',body:JSON.stringify({...body,code})});}
  return new Response('Not found',{status:404});
}};
