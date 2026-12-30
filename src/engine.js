// ---- engine (pure) ----
const CARDS=[2,3,4,5,6,7,8,9,10,11],PR=c=>c===10?4/13:1/13;
const PAY_NAMES={win:'Straight win',bj:'Blackjack',sbj:'Suited blackjack',c5:'5 cards',c6:'6 cards',sf3:'3-card straight flush',c7:'7+ cards',st5:'5-card straight',fl5:'5-card flush',s777:'7-7-7',sf4:'4-card straight flush',sf5:'5-card straight flush'};
const PAY={win:1,bj:1.5,sbj:2,c5:2,c6:4,sf3:6,c7:8,st5:8,fl5:10,s777:15.54,sf4:16,sf5:50};
const RANKS=Object.keys(PAY),rk=k=>k?RANKS.indexOf(k):0;
const countKey=n=>n>=7?'c7':n===6?'c6':n===5?'c5':null;
// +1 player hand beats the dealer, -1 loses, 0 push
const beats=(t,r,dt,dr)=>t>21?-1:dt>21||r>dr?1:r<dr?-1:Math.sign(t-dt);
function add(t,s,c){let a=(s?1:0)+(c===11?1:0);t+=c;while(t>21&&a>0){t-=10;a--;}return[t,a>0];}
function hv(cs){let t=0,s=false;for(const c of cs)[t,s]=add(t,s,c.v);return{total:t,soft:s};}
const mk=(r,s)=>({r,s,v:r===0?0:r===1?11:Math.min(r,10)});
// best single bonus a finished hand qualifies for, or null
function bonus(cs,split,P){
  const n=cs.length,t=hv(cs).total;if(t>21||n<2)return null;
  let k=null;const take=x=>{if(rk(x)>rk(k))k=x;};
  const suited=cs.every(c=>c.s===cs[0].s);
  if(n===2&&t===21&&!split)take(suited?'sbj':'bj');
  if(n>=3){
    let r=cs.map(c=>c.r).sort((a,b)=>a-b);
    const seq=a=>a.every((x,i)=>!i||x===a[i-1]+1);
    const run=seq(r)||(r[0]===1&&seq([...r.slice(1),14]));
    if(n===3&&r[0]===7&&r[2]===7)take('s777');
    if(n===3&&run&&suited)take('sf3');
    if(n===4&&run&&suited)take('sf4');
    if(n>=5){take(n===5?'c5':n===6?'c6':'c7');if(run)take('st5');if(suited)take('fl5');if(run&&suited)take('sf5');}
  }
  return k;
}
const TYPES=[];for(let r=1;r<=13;r++)TYPES.push([r,true,1/52],[r,false,3/52]);
function solve(R){
  const byUp={},P=R.pay;
  function forUp(u){
    if(byUp[u])return byUp[u];
    const dealer=dealerDist(R);
    const pbj=u===11?4/13:u===10?1/13:0,dm={};
    for(const c of CARDS){const[t,s]=add(...add(0,false,u),c);if(t===21)continue;
      for(const[dt,dr,p]of dealer(t,s,2))(dm[dt+','+dr]||=[dt,dr,0])[2]+=PR(c)/(1-pbj)*p;}
    const d=Object.values(dm);
    // EV per unit staked of standing on total t, rank r, paid at odds pay
    function result(t,pay,r){if(t>21)return -1;const val=(dt,dr)=>{const w=beats(t,r,dt,dr);return w>0?pay:w;};
      let v=0;for(const[dt,dr,p]of d)v+=p*val(dt,dr);
      return R.peek?v:(1-pbj)*v+pbj*(0.75*val(21,rk('bj'))+0.25*val(21,rk('sbj')));}
    const byCount=(t,n)=>{const k=countKey(n);return result(t,k?P[k]:P.win,rk(k));};
    // ---- totals-only table: knows card counts, not suits or straights ----
    const memo={};
    const dw={}; // EV of committing to k blind cards, stopping only on a bust
    function draws(t,s,n,k){if(t>21)return -1;if(!k)return byCount(t,n);
      const key=t+','+s+','+Math.min(n,7)+','+k;if(key in dw)return dw[key];
      let v=0;for(const c of CARDS){const[nt,ns]=add(t,s,c);v+=PR(c)*draws(nt,ns,n+1,k-1);}return dw[key]=v;}
    function acts(t,s,n,first){
      const a={S:byCount(t,n),H:0};
      for(const c of CARDS){const[nt,ns]=add(t,s,c);a.H+=PR(c)*(nt>21?-1:nt===21&&!ns?byCount(21,n+1):V(nt,ns,n+1,false));}
      if(first){a.D=2*draws(t,s,n,1);if(R.quad)a.Q=4*draws(t,s,n,2);if(R.triple)a.T=8*draws(t,s,n,3);}
      return a;}
    function V(t,s,n,first){n=Math.min(n,7);const k=t*64+(s?32:0)+n*2+(first?1:0);
      return k in memo?memo[k]:memo[k]=Math.max(...Object.values(acts(t,s,n,first)));}
    // ---- pattern-aware: looks at the real cards one decision ahead ----
    const fm={};
    function final(cs,split){
      const key=cs.map(c=>c.r).sort().join()+(cs.every(c=>c.s===cs[0].s)?'f':'')+(split?'p':'');
      if(key in fm)return fm[key];
      const k=bonus(cs,split,P),v=result(hv(cs).total,k?P[k]:P.win,rk(k));
      return fm[key]=v;}
    const suitOf=(cs,same)=>cs.length?(same?cs[0].s:(cs[0].s+1)%4):(same?0:1);
    const next=(cs,f)=>{let v=0;for(const[r,same,p]of TYPES)v+=p*f([...cs,mk(r,suitOf(cs,same))]);return v;};
    function live(cs,split,canD){const{total:t,soft:s}=hv(cs);if(t>21)return -1;const f=final(cs,split);
      return t===21&&!s&&cs.length>1?f:Math.max(f,V(t,s,cs.length,canD));}
    const surr=R.peek?-0.5:-(1-pbj)*0.5-pbj;
    return byUp[u]={final,next,live,acts,V,draws,surr};
  }
  const cache=new Map();
  // o: {split, canHit, canDouble, canSplit, canSurrender}
  function decide(cs,u,o,top){
    const key=(top?'2d|':'')+cs.map(c=>c.r).sort().join()+(cs.every(c=>c.s===cs[0].s)?'f':'')+[u,o.split,o.canHit,o.canDouble,o.canQuad,o.canTriple,o.canSplit,o.canSurrender].join();
    let res=cache.get(key);if(res)return res;
    const U=forUp(u),sp=o.split,a={S:U.final(cs,sp)};
    if(o.canHit)a.H=U.next(cs,n=>U.live(n,sp,false));
    if(o.canDouble){a.D=2*U.next(cs,n=>U.final(n,sp));
      if(o.canQuad)a.Q=4*U.next(cs,n=>hv(n).total>21?-1:U.next(n,m=>U.final(m,sp)));
      if(o.canTriple)a.T=8*U.next(cs,n=>{const{total,soft}=hv(n);return total>21?-1:U.draws(total,soft,n.length,2);});}
    if(o.canSplit){const one=[cs[0]],aces=cs[0].v===11&&!R.hitAces;
      a.P=2*U.next(one,n=>aces?U.final(n,true):U.live(n,true,R.das));}
    if(o.canSurrender)a.U=U.surr;
    if(top){const n=[...cs,top],t2=x=>hv(x).total;
      if(o.canHit)a.H=U.live(n,sp,false);
      if(o.canDouble){a.D=2*U.final(n,sp);
        if(o.canQuad)a.Q=4*(t2(n)>21?-1:U.next(n,m=>U.final(m,sp)));
        if(o.canTriple)a.T=8*(t2(n)>21?-1:U.draws(t2(n),hv(n).soft,n.length,2));}
      if(o.canSplit)a.P=a.P/2+U.live([cs[0],top],true,R.das);}
    let best='S';for(const x in a)if(a[x]>a[best])best=x;
    cache.set(key,res={best,ev:a});return res;
  }
  // joker: null = take the next card from the deck, else {h,k} = a card on the table
  function pick(g){
    const R=g.R,h=g.hands[g.at],U=forUp(upcard(g)),cs=h.c.filter(c=>c.r);
    const worth=n=>{if(hv(n).total>21)return -1;if(h.owed>0)return U.next(n,m=>U.final(m,noNatural(h)));
      return h.done||(h.m>1&&!h.robbed)?U.final(n,noNatural(h)):U.live(n,noNatural(h),!h.moved&&(h.robbed||!h.split||R.das));};
    const top=known(g);let best=null,bv=top?worth([...cs,top]):U.next(cs,worth);
    for(const t of fairTargets(g)){
      const card=t.h<0?g.dealer[t.k]:g.hands[t.h].c[t.k],n=[...cs,card];let v;
      if(t.h>=0||!R.take)v=worth(n);
      else if(hv(n).total>21)v=-1;
      else if(!g.revealed){v=0; // the upcard gets replaced by an unknown card
        for(const u of CARDS){const V=forUp(u);v+=PR(u)*(h.done||h.m>1?V.final(n,noNatural(h)):V.live(n,noNatural(h),!h.moved&&(h.robbed||!h.split||R.das)));}}
      else{const rest=g.dealer.filter((c,i)=>i!==t.k);
        const at=d=>{const e=playOn(g,{...h,c:n,m:1},d,{canDouble:false,canQuad:false,canTriple:false,canSplit:false}).ev;return h.done||h.m>1?e.S:Math.max(e.S,e.H);};
        if(rest.length>1)v=at(rest);else{v=0;for(const[r,same,p]of TYPES)v+=p*at([...rest,mk(r,same?0:1)]);}}
      if(v>bv+1e-9){bv=v;best=t;}}
    return best;
  }
  return{decide,pick,forUp};
}
// ---- the action log and the marked 2 of diamonds ----
const face=c=>c.r?({1:'A',11:'J',12:'Q',13:'K'}[c.r]||c.r)+'♠♥♦♣'[c.s]:'a joker';
const ref=h=>({seat:h.seat,n:h.n});
const note=(g,...parts)=>g.hist.push(parts);
const DEALER={dealer:true};
const pence=n=>Math.round(n*100)/100;
const amount=n=>{const a=Math.abs(pence(n));return Number.isInteger(a)?String(a):a.toFixed(2);};
const cash=n=>'£'+amount(n);
const tot=cs=>{const t=hv(cs).total;return t>21?t+', bust':(hv(cs).soft&&t<21?'soft ':'')+t;};
// lines of the log as text; names are indexed by seat
function describe(g,names){const count={};for(const h of g.hands)count[h.seat]=(count[h.seat]||0)+1;
  return g.hist.map(e=>e.map(p=>typeof p==='string'?p:p.dealer?'Dealer '+names[g.banker]:names[p.seat]+(count[p.seat]>1?' (hand '+p.n+')':'')).join(''));}
const isTwoD=c=>!!c&&c.r===2&&c.s===2;
// the top card of the deck, when its back gives it away
const known=g=>g.R.marked&&isTwoD(g.shoe.cards[g.shoe.i])?g.shoe.cards[g.shoe.i]:null;
const holeKnown=g=>!!g.R.marked&&!g.revealed&&isTwoD(g.dealer[1]);
function deal1(g,h,why){const c=g.shoe.draw();h.c.push(c);note(g,ref(h),' '+why+' '+face(c)+' ('+tot(h.c.filter(x=>x.r))+').');}
function makeShoe(R,rand){
  const sh={cards:[],i:0,
    shuffle(){const a=[];for(let d=0;d<R.decks;d++){for(let s=0;s<4;s++)for(let r=1;r<=13;r++)a.push(mk(r,s));for(let j=0;j<R.jokers;j++)a.push(mk(0,0));}
      for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];}this.cards=a;this.i=0;},
    draw(){if(this.i>=this.cards.length)this.shuffle();return this.cards[this.i++];},
    fresh(){if(this.i>this.cards.length*0.7)this.shuffle();}};
  sh.shuffle();return sh;
}
const STYLES={pro:'Pro',solid:'Solid',drunk:'Drunk',aggressive:'Aggressive'};
// two different players who are both ticked as syndicate members
const mates=(g,a,b)=>a!==b&&!!(g.R.syn&&g.R.syn[a]&&g.R.syn[b]);
const styleOf=(g,seat)=>g.R.styles&&g.R.styles[seat];
const anyOf=a=>a[Math.floor(Math.random()*a.length)];
// joker targets a player is willing to use: never take a partner's card
const fairTargets=g=>{const me=g.hands[g.at].seat;return targets(g).filter(t=>!(g.R.take&&mates(g,me,t.h<0?g.banker:g.hands[t.h].seat)));};
function botJoker(g,S){return styleOf(g,g.hands[g.at].seat)==='drunk'?anyOf([null,...fairTargets(g)]):S.pick(g);}
const advise=(g,S,h,o)=>g.revealed||holeKnown(g)?playOn(g,h,g.dealer,o,known(g)):S.decide(h.c,upcard(g),o,known(g));
function botAction(g,S){
  const h=g.hands[g.at],o=options(g),r=advise(g,S,h,o),style=styleOf(g,h.seat);
  if(!style)return r.best;
  const keys=Object.keys(r.ev).filter(k=>k!=='U'),ranked=[...keys].sort((a,b)=>r.ev[b]-r.ev[a]),{total,soft}=hv(h.c);
  if(style==='pro')return Math.random()<0.92||ranked.length<2?r.best:ranked[1];
  if(style==='drunk')return anyOf(keys);
  if(style==='solid')return (soft?total<=17:total<=11)||(known(g)&&total+2<=21&&r.ev.H>r.ev.S)?'H':'S'; // never risks a bust or extra money
  const up=upcard(g),weak=up>=2&&up<=6;
  if('P' in r.ev&&h.c[0].v!==10&&h.c[0].v!==5&&(weak||r.ev.P>r.ev[r.best]-0.3))return'P';
  if(weak||(total>=9&&total<=11))for(const[k,m]of[['T',8],['Q',4],['D',2]])if(k in r.ev&&r.ev[k]/m>-0.05)return k;
  return r.best;
}
const upcard=g=>g.dealer[0].v||10; // a face-up joker is treated as a strong upcard
// chances of the dealer finishing on 17,18,19,20,21 or bust, from a given total
function dealerDist(R){const dm={};return function dist(t,s,n){n=Math.min(n,7);const key=t*16+(s?8:0)+n;
  if(dm[key])return dm[key];
  if(t>21)return dm[key]=[[22,-1,1]];
  if(t>=17||n>=5)return dm[key]=[[t,rk(countKey(n)),1]]; // five cards or more are kept
  const o={};for(const c of CARDS)for(const[dt,dr,p]of dist(...add(t,s,c),n+1)){(o[dt+','+dr]||=[dt,dr,0])[2]+=PR(c)*p;}
  return dm[key]=Object.values(o);};}
const hasJoker=h=>h.c.some(c=>!c.r);
const noNatural=h=>h.split||h.robbed; // a rebuilt or split hand can't be a blackjack
function takeCard(g,t){
  if(t.h<0){const card=g.dealer[t.k];
    if(g.R.take){g.dealer.splice(t.k,1);g.dStand=false;g.stood=false;g.plan=null;if(g.dealer.length<2){const c=g.shoe.draw();g.dealer.splice(t.k,0,c);note(g,DEALER,' is dealt '+face(c)+' as a replacement.');}}
    return card;}
  const src=g.hands[t.h],card=src.c[t.k];
  if(g.R.take){src.c.splice(t.k,1);src.robbed=true;src.done=false;src.moved=false;src.owed=0;
    note(g,ref(src),' loses '+face(card)+'.');
    while(src.c.length<2)deal1(g,src,'is dealt');}
  return card;}
function newRound(R,shoe,bet,banker=R.seats-1,manual=false,paced=false,counts=[]){
  shoe.fresh();
  const hands=[];for(let i=1;i<R.seats;i++){const seat=(banker+i)%R.seats;
    for(let n=0;n<(counts[seat]||1);n++)hands.push({seat,n:n+1,box:hands.length,c:[],m:1,owed:0,done:false,split:false});}
  const g={R,shoe,bet,banker,manual,paced,hands,dealer:[],at:0,phase:'jokers',choice:false,over:false};
  g.log=[];g.hist=[];
  for(let i=0;i<2;i++){for(const h of hands)h.c.push(shoe.draw());g.dealer.push(shoe.draw());}
  for(const h of hands)note(g,ref(h),' is dealt '+h.c.map(face).join(' ')+(hasJoker(h)?'.':' ('+tot(h.c)+').'));
  note(g,DEALER,' shows '+face(g.dealer[0])+'.');
  run(g);return g;
}
// advance until someone has a decision to make, or the round is settled
function run(g){
  const R=g.R;g.choice=false;
  while(!g.over){
    const j=g.hands[g.at]&&hasJoker(g.hands[g.at])?g.at:g.hands.findIndex(hasJoker);
    if(j>=0){g.at=j;g.choice=true;return;}
    if(g.phase==='jokers'){ // opening jokers are used before the dealer checks
      g.phase='play';g.at=0;if(R.peek&&hv(g.dealer).total===21){settle(g);if(g.over||g.choice)return;}continue;}
    const h=g.hands[g.at];
    if(!h||h.done){ // next unfinished hand, going round again for any reopened one
      const n=g.hands.length;let next=-1;
      for(let i=1;i<=n;i++){const j=(g.at+i)%n;if(!g.hands[j].done){next=j;break;}}
      if(next<0){settle(g);if(g.over||g.choice)return;}else g.at=next;
      continue;}
    const t=hv(h.c).total;
    if(h.owed>0){if(t>21){h.owed=0;h.done=true;}else{deal1(g,h,'draws');if(!--h.owed)h.done=true;}continue;}
    if(h.c.length<2){deal1(g,h,'is dealt');continue;}
    if(t>21||(t===21&&!hv(h.c).soft)||(h.split&&h.ace&&!R.hitAces&&!h.robbed)){h.done=true;continue;}
    return;
  }
}
function options(g){
  const R=g.R,h=g.hands[g.at],two=h.c.length===2;
  // doubles of any size only as the first action on a hand (a robbed hand starts afresh)
  const first=!h.moved&&(!h.split||R.das||!!h.robbed);
  return{split:noNatural(h),canHit:true,canDouble:first,canQuad:R.quad&&first,canTriple:R.triple&&first,
    canSplit:two&&h.c[0].v===h.c[1].v&&g.hands.filter(x=>x.box===h.box).length<R.maxHands,
    canSurrender:R.surrender&&two&&!noNatural(h)};
}
function act(g,a){
  const h=g.hands[g.at];
  if(a!=='S')h.moved=true;
  if(a==='H')deal1(g,h,'hits:');
  else if(a==='S'){h.done=true;note(g,ref(h),' stands on '+hv(h.c).total+'.');}
  else if(a==='U'){h.surrendered=true;h.done=true;note(g,ref(h),' surrenders.');}
  else if(a==='D'){h.m*=2;h.owed=1;note(g,ref(h),' doubles (×2).');}
  else if(a==='Q'){h.m*=4;h.owed=2;h.quad=true;note(g,ref(h),' double-doubles (×4).');}
  else if(a==='T'){h.m*=8;h.owed=3;h.triple=true;note(g,ref(h),' double-double-doubles (×8).');}
  else if(a==='P'){note(g,ref(h),' splits.');const x=h.c.pop();h.split=true;h.robbed=false;h.moved=false;h.ace=x.v===11;
    g.hands.splice(g.at+1,0,{seat:h.seat,n:1+Math.max(...g.hands.filter(y=>y.seat===h.seat).map(y=>y.n)),box:h.box,c:[x],m:1,owed:0,done:false,split:true,moved:false,ace:h.ace});}
  run(g);
}
function targets(g,dealer){
  const out=[];
  g.hands.forEach((h,i)=>{if(h.surrendered||hv(h.c).total>21||(!dealer&&g.R.take&&i===g.at))return;
    h.c.forEach((c,k)=>{if(c.r)out.push({h:i,k});});});
  // a player may rob any dealer card they can see
  if(!dealer)g.dealer.forEach((c,k)=>{if(c.r&&(k===0||g.revealed))out.push({h:-1,k});});
  return out;
}
function choose(g,t){
  if(g.choice==='move'){ // t: 'H' draw, 'S' stand, 'DD' Dealer-Double
    if(t==='DD')dealerDouble(g);else if(t==='S')dealerStand(g);else dealerHit(g);
    g.choice=false;settle(g);if(!g.over&&!g.choice)run(g);return;}
  if(g.choice==='dealer'){ // a person dealing picks for themselves
    const j=g.dealer.findIndex(c=>!c.r);
    if(!t){g.dealer[j]=g.shoe.draw();g.log.push('Dealer used a joker to draw from the deck.');note(g,DEALER,' uses a joker: draws '+face(g.dealer[j])+'.');}
    else{note(g,DEALER,' uses a joker: '+(g.R.take?'takes':'copies')+' '+face(g.hands[t.h].c[t.k])+' from ',ref(g.hands[t.h]),'.');const card=takeCard(g,t);g.dealer[j]=card;g.log.push({seat:g.hands[t.h].seat,card,took:g.R.take});}
    g.choice=false;settle(g);if(!g.over&&!g.choice)run(g);return;}
  const h=g.hands[g.at],j=h.c.findIndex(c=>!c.r);
  let card;
  if(!t){card=g.shoe.draw();note(g,ref(h),' uses a joker: draws '+face(card)+'.');}
  else{const from=t.h<0?DEALER:ref(g.hands[t.h]),c=t.h<0?g.dealer[t.k]:g.hands[t.h].c[t.k];
    note(g,ref(h),' uses a joker: '+(g.R.take?'takes':'copies')+' '+face(c)+' from ',from,'.');card=takeCard(g,t);}
  if(t&&t.h<0)g.log.push({by:h.seat,card,took:g.R.take});
  h.c[j]=card;run(g);
}
// what one hand wins or loses against a finished dealer total and rank
function outcome(g,h,dt,dr){
  const P=g.R.pay,cs=h.c.filter(c=>c.r),t=hv(cs).total,k=bonus(cs,noNatural(h),P),stake=g.bet*h.m;
  if(t>21)return{n:-stake,l:'Bust'};
  const w=beats(t,rk(k),dt,dr),dbj=dr===rk('bj')||dr===rk('sbj');
  if(h.surrendered)return dbj?{n:-stake,l:'Dealer blackjack'}:{n:-stake/2,l:'Surrendered'};
  if(w>0)return{n:stake*P[k||'win'],l:k?PAY_NAMES[k]+' '+P[k]+'/1':'Win',key:k||'win'};
  if(w<0)return{n:-stake,l:dr>0?'Lose to dealer '+PAY_NAMES[RANKS[dr]].toLowerCase():'Lose'};
  return{n:0,l:'Push'};
}
const dealerRank=(g,cards)=>rk(bonus(cards.filter(c=>c.r),false,g.R.pay));
// best move for a reopened hand, measured against the dealer cards now showing
function playOn(g,h,dealer,o,top){
  const R=g.R,P=R.pay,d=hv(dealer);
  const odds=d.total>=17||g.dStand?[[d.total,dealerRank(g,dealer),1]]:(g.dist||=dealerDist(R))(d.total,d.soft,dealer.length);
  const value=(t,k)=>{if(t>21)return -1;const pay=P[k||'win'],r=rk(k);
    let v=0;for(const[dt,dr,p]of odds){const w=beats(t,r,dt,dr);v+=p*(w>0?pay:w);}return v;};
  const stand=(t,n)=>value(t,countKey(n));
  const memo={};
  const drawn=(t,s,n,k)=>{if(t>21)return -1;if(!k)return stand(t,n);
    let v=0;for(const c of CARDS){const[nt,ns]=add(t,s,c);v+=PR(c)*drawn(nt,ns,n+1,k-1);}return v;};
  function acts(t,s,n,first){const a={S:stand(t,n),H:0};
    for(const c of CARDS){const[nt,ns]=add(t,s,c);a.H+=PR(c)*(nt>21?-1:best(nt,ns,n+1));}
    if(first){a.D=2*drawn(t,s,n,1);if(o.canQuad)a.Q=4*drawn(t,s,n,2);if(o.canTriple)a.T=8*drawn(t,s,n,3);}
    return a;}
  function best(t,s,n){n=Math.min(n,7);const k=t*16+(s?8:0)+n;return k in memo?memo[k]:memo[k]=t===21&&!s?stand(21,n):Math.max(...Object.values(acts(t,s,n,false)));}
  const cs=h.c.filter(c=>c.r),{total,soft}=hv(cs),a=acts(total,soft,cs.length,o.canDouble);
  // the real cards can also make a suited or straight bonus right now
  a.S=value(total,bonus(cs,true,P));
  if(o.canSplit){const[t,s]=add(0,false,cs[0].v);a.P=2*best(t,s,1);}
  if(top){const[t,s]=add(total,soft,top.v),n=cs.length+1;
    a.H=t>21?-1:best(t,s,n);
    if(o.canDouble){a.D=2*stand(t,n);if(o.canQuad)a.Q=4*drawn(t,s,n,1);if(o.canTriple)a.T=8*drawn(t,s,n,2);}
    if(o.canSplit){const[x,y]=add(...add(0,false,cs[0].v),top.v);a.P=a.P/2+best(x,y,2);}}
  if(o.canSurrender)a.U=-0.5;
  if(cs.length<2){delete a.S;delete a.D;delete a.Q;delete a.T;}
  for(const x in a)a[x]*=h.m;
  let m=Object.keys(a)[0];for(const x in a)if(a[x]>a[m])m=x;return{best:m,ev:a};
}
// total the table can expect to win if the dealer's hand were these cards
function tableValue(g,cards,victim,standing){
  // a robbed hand gets to play on, so value it that way
  let extra=0;const skip=victim!==undefined&&!(cards.length===2&&hv(cards).total===21)?g.hands[victim]:null;
  if(skip){const ev=playOn(g,skip,cards,{canSplit:false}).ev;extra=g.bet*Math.max(...Object.values(ev));}
  const sum=(dt,dr)=>g.hands.reduce((a,h)=>a+(h===skip?0:outcome(g,h,dt,dr).n*(mates(g,g.banker,h.seat)?-1:1)),extra),{total,soft}=hv(cards);
  if(total>=17||g.dStand||standing)return sum(total,total>21?-1:dealerRank(g,cards));
  let v=0;for(const[dt,dr,p]of(g.dist||=dealerDist(g.R))(total,soft,cards.length))v+=p*sum(dt,dr);
  const rank=dealerRank(g,cards);
  return rank>0?Math.min(v,sum(total,rank)):v;
}
const isLive=h=>!h.surrendered&&hv(h.c).total<=21;
function dealerStand(g){g.stood=true;note(g,DEALER,' stands on '+hv(g.dealer).total+'.');}
function dealerHit(g){g.dmoved=true;const c=g.shoe.draw();g.dealer.push(c);note(g,DEALER,' draws '+face(c)+' ('+tot(g.dealer.filter(x=>x.r))+').');}
// every live stake doubles and the dealer is held to one card
function dealerDouble(g){for(const h of g.hands)if(isLive(h))h.m*=2;g.dStand=true;
  g.log.push('Dealer-Double: every live stake is doubled.');note(g,DEALER,' calls Dealer-Double: every live stake is doubled.');dealerHit(g);}
// a computer dealer picks whichever should cost it least
function dealerChoice(g,stand,dd){
  const style=styleOf(g,g.banker);
  // a syndicate dealer never doubles a partner's stake
  if(g.hands.some(h=>isLive(h)&&mates(g,g.banker,h.seat)))dd=false;
  const legal=['H',...(stand?['S']:[]),...(dd?['DD']:[])];
  if(style==='drunk')return anyOf(legal);
  if(style==='solid')return stand?'S':'H';
  const d=g.dealer,s=d.every(c=>c.s===d[0].s)?d[0].s:null;let hit=0,dbl=0;
  const top=known(g);
  for(const[r,same,p]of top?[[2,true,1]]:TYPES){const cs=[...d,top||mk(r,s===null?(same?0:1):same?s:(s+1)%4)];
    hit+=p*tableValue(g,cs);
    if(dd){const dt=hv(cs).total,dr=dt>21?-1:dealerRank(g,cs);
      dbl+=p*g.hands.reduce((a,h)=>a+outcome(g,h,dt,dr).n*(isLive(h)?2:1)*(mates(g,g.banker,h.seat)?-1:1),0);}}
  let a='H',v=hit;
  if(stand){const kept=tableValue(g,d,undefined,true);if(kept<=v+1e-9){a='S';v=kept;}}
  if(dd&&dbl<v-1e-9)a='DD';
  if(style==='aggressive'&&dd){const t=hv(d).total;if((t>=9&&t<=11)||dbl<v+g.bet*0.5)a='DD';}
  if(style==='pro'&&legal.length>1&&Math.random()>0.92)a=anyOf(legal.filter(x=>x!==a));
  return a;
}
// the dealer takes whichever card is worst for the table
function dealerJoker(g,j){
  // before the reveal the dealer must not use the face-down card, so average over what it could be
  const blind=!g.revealed&&!holeKnown(g),rest=blind?[]:g.dealer.filter((c,i)=>i!==j&&c.r);
  const value=(card,victim)=>{if(!blind)return tableValue(g,[...rest,card],victim);
    let v=0;for(const[r,same,p]of TYPES)v+=p*tableValue(g,[card,mk(r,same?card.s:(card.s+1)%4)],victim);return v;};
  let best=null,bv=0;const top=known(g);
  if(top)bv=value(top);else for(const[r,same,p]of TYPES)bv+=p*value(mk(r,same?0:1));
  const open=targets(g,true).filter(t=>!(g.R.take&&mates(g,g.banker,g.hands[t.h].seat)));
  if(styleOf(g,g.banker)==='drunk'){const t=anyOf([null,...open]);best=t;bv=-Infinity;}
  for(const t of open){const src=g.hands[t.h],card=src.c[t.k],before=src.c.slice();
    if(g.R.take)src.c.splice(t.k,1);
    const v=value(card,g.R.take?t.h:undefined);src.c=before;if(v<bv-1e-9){bv=v;best=t;}}
  if(!best){g.dealer[j]=g.shoe.draw();g.log.push('Dealer used a joker to draw from the deck.');note(g,DEALER,' uses a joker: draws '+face(g.dealer[j])+'.');return;}
  note(g,DEALER,' uses a joker: '+(g.R.take?'takes':'copies')+' '+face(g.hands[best.h].c[best.k])+' from ',ref(g.hands[best.h]),'.');
  const card=takeCard(g,best);g.dealer[j]=card;
  g.log.push({seat:g.hands[best.h].seat,card,took:g.R.take});
}
// one click of the "next card" button on a paced table
function next(g){g.go=true;settle(g);if(!g.over&&!g.choice)run(g);}
// false means stop here until the button is pressed
function ready(g){if(!g.paced)return true;if(g.go){g.go=false;return true;}g.choice='next';return false;}
function settle(g){
  const R=g.R,P=R.pay;g.choice=false;
  const alive=g.hands.some(isLive);
  if(!g.revealed){
    // a face-up dealer joker is used before the face-down card is turned
    while(alive&&!g.dealer[0].r){
      if(g.manual){g.choice='dealer';return;}
      if(!ready(g))return;dealerJoker(g,0);}
    // robbed hands play on first, still without seeing that card
    if(alive&&g.hands.some(h=>!h.done)&&!(R.peek&&g.dealer.length===2&&hv(g.dealer).total===21))return;
    if(!ready(g))return;}
  if(!g.revealed)note(g,DEALER,' reveals '+g.dealer.slice(1).map(face).join(' ')+(g.dealer.every(c=>c.r)?' ('+tot(g.dealer)+').':'.'));
  g.revealed=true;
  while(alive){
    const j=g.dealer.findIndex(c=>!c.r);
    if(j>=0){if(g.manual){g.choice='dealer';return;}if(!ready(g))return;dealerJoker(g,j);
      if(g.hands.some(h=>!h.done)&&!(g.dealer.length===2&&hv(g.dealer).total===21))return;continue;}
    if(g.hands.some(h=>!h.done)&&!(g.dealer.length===2&&hv(g.dealer).total===21))return;
    const v=hv(g.dealer);if(g.dealer.length===2&&v.total===21&&R.peek)break;
    if(g.dStand||!g.hands.some(isLive))break;
    if(g.stood)break;
    const soft=v.total===21&&v.soft; // drawing on soft 21 is optional
    const held=v.total<17&&dealerRank(g,g.dealer)>0; // a bonus hand may be kept below 17, as a player's may
    if(v.total>=17&&!soft)break;
    const stand=soft||held;
    const dd=R.dealerDouble&&g.dealer.length===2&&!g.dmoved;
    if(g.manual){
      if(stand||dd){g.choice='move';g.move={stand,dd};return;}
      if(!ready(g))return;dealerHit(g);continue;}
    const a=g.plan||(g.plan=dealerChoice(g,stand,dd)); // kept while waiting for the button
    if(a==='S'){dealerStand(g);break;}
    if(!ready(g))return;g.plan=null;a==='DD'?dealerDouble(g):dealerHit(g);
  }
  const dt=hv(g.dealer).total,dr=dt>21?-1:dealerRank(g,g.dealer);
  for(const h of g.hands){const o=outcome(g,h,dt,dr);h.net=pence(o.n);h.label=o.l;h.key=o.key;h.done=true;}
  note(g,DEALER,' finishes on '+(dt>21?dt+', bust':dt+(dr>0?' ('+PAY_NAMES[RANKS[dr]].toLowerCase()+')':''))+'.');
  for(const h of g.hands)note(g,ref(h),': '+hv(h.c.filter(c=>c.r)).total+', '+h.label+(h.net?', '+(h.net>0?'+':'−')+cash(h.net):'')+'.');
  g.over=true;g.choice=false;
}
// end-of-round review goes clockwise from the dealer's left
const reviewSeats=g=>[...new Set(g.hands.map(h=>h.seat))];
const reviewOf=(g,seat)=>{const hands=g.hands.filter(h=>h.seat===seat).map(h=>({total:hv(h.c.filter(c=>c.r)).total,label:h.label,net:h.net}));
  return{hands,net:Math.round(hands.reduce((a,h)=>a+h.net,0)*100)/100};};
// the move made for someone whose time is up: the least committal one
const dealersCall=g=>!g.over&&['next','move','dealer'].includes(g.choice);
function timeUp(g){if(dealersCall(g))g.auto=true;
  if(g.choice==='next')next(g);else if(g.choice==='move')choose(g,g.move.stand?'S':'H');else if(g.choice)choose(g,null);else act(g,'S');}
function step(g,S){if(g.choice==='move')choose(g,g.move.stand?'S':'H');else if(g.choice)choose(g,botJoker(g,S));else act(g,botAction(g,S));}
function autoPlay(g,S){while(!g.over)step(g,S);return g;}
export{solve,makeShoe,newRound,act,choose,next,targets,options,hv,bonus,step,PAY,PAY_NAMES,STYLES,describe,isTwoD,holeKnown,noNatural,reviewSeats,reviewOf,timeUp,dealersCall,cash,pence};
