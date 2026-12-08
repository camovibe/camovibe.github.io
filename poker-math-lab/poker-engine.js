/* Poker Math Lab Engine v1.1 - Texas Hold'em cash-game core
 * Browser/Node compatible. Exposes window.PokerGameEngine and window.PokerMathEngine.
 * No network calls, API keys, or external runtime dependencies.
 * Amounts are expressed in big blinds (BB); config.sb/config.bb define blind sizes.
 *
 * v1.1 changes (audit fixes):
 *  - FIX-A: betting round now closes correctly when every actionable player has acted
 *    and matched the current bet (was: street never advanced, players acted repeatedly).
 *  - FIX-C: a short all-in raise (< min raise) no longer reopens raising for players
 *    who already acted (they may only call or fold for the rest of the street).
 *  - Side pots: a pot level with zero eligible players is rolled into the previous
 *    level instead of vanishing (chip conservation guaranteed).
 *  - config.rng injectable for deterministic tests; difficulty alias "pro".
 *  - Showdown runout simplified (no phantom burn logic).
 *  - Math engine extended: MDF, SPR, break-even bluff frequency, Rule of 2/4,
 *    countOuts (cards that improve the hero's made hand).
 *  - _debug export for synthetic-state unit tests.
 */
(function(root){'use strict';
const SUITS=['s','h','d','c'];
const RANKS=[2,3,4,5,6,7,8,9,10,11,12,13,14];
const rankLabel=r=>({11:'J',12:'Q',13:'K',14:'A'}[r]||String(r));
const suitLabel=s=>({s:'♠',h:'♥',d:'♦',c:'♣'}[s]);
function card(r,s){return {r,s,id:`${r}${s}`,label:rankLabel(r)+suitLabel(s)};}
function deck(){return SUITS.flatMap(s=>RANKS.map(r=>card(r,s)));}
function shuffle(a,rng=Math.random){for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function combinations(a,k){const out=[];function rec(start,cur){if(cur.length===k){out.push(cur.slice());return;}for(let i=start;i<=a.length-(k-cur.length);i++){cur.push(a[i]);rec(i+1,cur);cur.pop();}}rec(0,[]);return out;}
function straightHigh(rs){const u=[...new Set(rs)].sort((a,b)=>b-a);if(u.includes(14))u.push(1);for(let i=0;i<=u.length-5;i++)if(u[i]-u[i+4]===4)return u[i];return 0;}
// Category 8..0: straight flush, quads, full house, flush, straight, trips, two pair, pair, high card.
function evalFive(cs){const rs=cs.map(c=>c.r),counts={};rs.forEach(r=>counts[r]=(counts[r]||0)+1);const groups=Object.entries(counts).map(([r,n])=>({r:+r,n})).sort((a,b)=>b.n-a.n||b.r-a.r);const flush=cs.every(c=>c.s===cs[0].s),sh=straightHigh(rs),desc=rs.slice().sort((a,b)=>b-a);
 if(flush&&sh)return [8,sh];
 if(groups[0].n===4)return [7,groups[0].r,groups[1].r];
 if(groups[0].n===3&&groups[1].n===2)return [6,groups[0].r,groups[1].r];
 if(flush)return [5,...desc]; if(sh)return [4,sh];
 if(groups[0].n===3)return [3,groups[0].r,...groups.slice(1).map(x=>x.r).sort((a,b)=>b-a)];
 if(groups[0].n===2&&groups[1].n===2)return [2,Math.max(groups[0].r,groups[1].r),Math.min(groups[0].r,groups[1].r),groups[2].r];
 if(groups[0].n===2)return [1,groups[0].r,...groups.slice(1).map(x=>x.r).sort((a,b)=>b-a)];
 return [0,...desc];}
function cmpScore(a,b){for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]||0)-(b[i]||0);if(d)return Math.sign(d);}return 0;}
const CATEGORY_NAMES=['高牌','一对','两对','三条','顺子','同花','葫芦','四条','同花顺'];
function evaluate(cards){if(!Array.isArray(cards)||cards.length<5||cards.length>7)throw Error('牌型评估需要 5–7 张牌');let best=null;for(const c of combinations(cards,5)){const s=evalFive(c);if(!best||cmpScore(s,best)>0)best=s;}return {score:best,category:CATEGORY_NAMES[best[0]],categoryId:best[0],description:CATEGORY_NAMES[best[0]]};}
function compareHands(a,b){return cmpScore(evaluate(a).score,evaluate(b).score);}
function sample(arr,n,rng=Math.random){const x=arr.slice();shuffle(x,rng);return x.slice(0,n);}

/* Monte Carlo equity: hero hole cards vs N random opponents on a given board.
 * Sampling estimate, NOT an exact solution; accuracy scales with iterations. */
function equity(hero,opponents,board=[],iterations=12000,rng=Math.random){if(hero.length!==2||board.length>5||opponents<1)throw Error('权益计算参数无效');const known=[...hero,...board];if(new Set(known.map(c=>c.id)).size!==known.length)throw Error('发现重复牌');let wins=0,ties=0,losses=0;const need=5-board.length;
 for(let i=0;i<iterations;i++){const rem=deck().filter(c=>!known.some(k=>k.id===c.id));const draw=sample(rem,opponents*2+need,rng);const runout=board.concat(draw.slice(opponents*2));const hs=[hero];for(let p=0;p<opponents;p++)hs.push(draw.slice(p*2,p*2+2));const scores=hs.map(h=>evaluate(h.concat(runout)).score);let best=scores[0],winners=[0];for(let j=1;j<scores.length;j++){const c=cmpScore(scores[j],best);if(c>0){best=scores[j];winners=[j]}else if(c===0)winners.push(j);}if(winners.includes(0)){if(winners.length===1)wins++;else ties++;}else losses++;}
 return {equity:(wins+ties/2)/iterations,winRate:wins/iterations,tieRate:ties/iterations,lossRate:losses/iterations,iterations,method:'Monte Carlo'};}

/* ---- Math helpers (all amounts in BB, consistent with the game engine) ---- */
// Minimum equity required to call: C / (P + B + C); P = pot BEFORE opponent's bet.
function potOdds(pot,bet,call){return call<=0?0:call/(pot+bet+call);}
// Incremental EV of calling vs folding now: E*(P+B) - (1-E)*C.
function callEV(equityValue,pot,bet,call){return equityValue*(pot+bet)-(1-equityValue)*call;}
// Incremental EV of an all-in commitment of `invest` BB into `pot` (pot excludes invest).
function allInEV(equityValue,pot,invest){return equityValue*(pot+invest)-(1-equityValue)*invest;}
// Minimum Defense Frequency vs a bet B into pot P (zero-equity bluff model).
function mdf(pot,bet){return (pot+bet)<=0?0:pot/(pot+bet);}
// Break-even bluff frequency for a bluff bet B into pot P: B / (P + B).
function breakEvenBluff(pot,bet){return (pot+bet)<=0?0:bet/(pot+bet);}
function spr(effectiveStack,pot){return pot<=0?Infinity:effectiveStack/pot;}
function ruleOf2(outs){return outs*2;}   // one card to come, percent
function ruleOf4(outs){return outs*4;}   // two cards to come, percent (overestimates >9 outs)
/* Outs = unknown cards that improve the hero's hand in a way that MATTERS:
 *  - pairs/trips one of the hero's hole-card ranks;
 *  - completes a flush in which at least one hole card participates;
 *  - completes a straight whose 5-card window includes the new card AND a hole card;
 *  - if the hero already holds a made hand (category >= 1), any further
 *    category upgrade also counts (e.g. set -> full house via board pairing).
 * Pairing the board while holding ace-high is NOT an out (it helps everyone).
 * Requires flop or turn (5-6 known cards). Returns {count, cards}. */
function countOuts(hole,board){const known=hole.concat(board);if(known.length<5||known.length>6)throw Error('Outs 计算需要翻牌圈或转牌圈');const baseCat=evaluate(known).score[0];const holeRanks=new Set(hole.map(c=>c.r));const ids=new Set(known.map(c=>c.id));const outs=[];
 for(const c of deck()){if(ids.has(c.id))continue;const cat=evaluate(known.concat([c])).score[0];if(cat<=baseCat)continue;let isOut=false;
  if(holeRanks.has(c.r))isOut=true;
  else if((cat===5||cat===8)&&hole.some(h=>h.s===c.s))isOut=true;
  if(!isOut&&(cat===4||cat===8)){const sh=straightHigh(known.concat([c]).map(x=>x.r));if(sh){const norm=r=>(sh===5&&r===14)?1:r;const win=new Set();for(let r=sh;r>sh-5;r--)win.add(r);if(win.has(norm(c.r))&&(win.has(norm(hole[0].r))||win.has(norm(hole[1].r))))isOut=true;}}
  if(!isOut&&baseCat>=1)isOut=true;
  if(isOut)outs.push(c);}
 return {count:outs.length,cards:outs};}

function clone(x){return JSON.parse(JSON.stringify(x));}
function assert(ok,msg){if(!ok)throw Error(msg);}
function makePlayer(id,stack,isHero,style){return {id,name:isHero?'你':`对手 ${id}`,isHero,style:style||'mixed',stack,streetBet:0,total投入:0,folded:false,allIn:false,hole:[],acted:false,noReraise:false};}
const styles={station:{loose:.78,aggression:.12,bluff:.04},nit:{loose:.18,aggression:.25,bluff:.06},tag:{loose:.38,aggression:.48,bluff:.12},lag:{loose:.66,aggression:.72,bluff:.25},passive:{loose:.55,aggression:.12,bluff:.03},mixed:{loose:.46,aggression:.42,bluff:.14}};
const DIFFICULTY={recreational:.78,beginner:.9,intermediate:1,advanced:1.08,professional:1.12,pro:1.12};

function startHand(session){const s=session;const live=s.players.filter(p=>p.stack>0);if(live.length<2){s.status='session-complete';return s;}s.handNo++;s.deck=shuffle(deck(),s.rng);s.board=[];s.pot=0;s.sidePots=[];s.street='preflop';s.currentBet=0;s.minRaise=s.bb;s.lastAggressor=null;s.actions=[];s.players.forEach(p=>{p.hole=[];p.streetBet=0;p.total投入=0;p.folded=p.stack<=0;p.allIn=false;p.acted=false;p.noReraise=false;});
 const n=s.players.length;s.button=(s.button+1)%n;const active=s.players.filter(p=>p.stack>0);if(active.length===2){s.sbSeat=s.button;s.bbSeat=(s.button+1)%n;}else{s.sbSeat=nextSeat(s,s.button);s.bbSeat=nextSeat(s,s.sbSeat);}for(let p of s.players)if(!p.folded)p.hole=[s.deck.pop(),s.deck.pop()];
 s.handStartStacks=s.players.map(p=>p.stack);/* 必须在投盲注之前记录，否则净盈亏会漏掉盲注成本 */
 postBlind(s,s.sbSeat,s.sb);postBlind(s,s.bbSeat,s.bb);s.currentBet=Math.max(...s.players.map(p=>p.streetBet));s.toAct=nextSeat(s,s.bbSeat);s.status='playing';advanceToActor(s);return s;}
function nextSeat(s,from){for(let k=1;k<=s.players.length;k++){const i=(from+k)%s.players.length;if(!s.players[i].folded&&!s.players[i].allIn&&s.players[i].stack>0)return i;}return -1;}
function postBlind(s,i,amount){const p=s.players[i];const x=Math.min(p.stack,amount);p.stack-=x;p.streetBet+=x;p.total投入+=x;s.pot+=x;if(p.stack<=1e-9)p.allIn=true;}
function activePlayers(s){return s.players.filter(p=>!p.folded);}
function canAct(p){return !p.folded&&!p.allIn&&p.stack>1e-9;}
function amountToCall(s,p){return Math.max(0,s.currentBet-p.streetBet);}
function legalActions(s,i){const p=s.players[i],call=amountToCall(s,p);const mayRaise=!p.noReraise;return {fold:true,check:call<=1e-9,call:call>1e-9&&p.stack>0,bet:s.currentBet===0&&p.stack>0,raise:s.currentBet>0&&p.stack>call+1e-9&&mayRaise,allIn:p.stack>0,callAmount:Math.min(call,p.stack),minRaiseTo:s.currentBet===0?s.bb:s.currentBet+s.minRaise,maxRaiseTo:p.streetBet+p.stack};}
function record(s,p,action,amount){s.actions.push({street:s.street,playerId:p.id,action,amount,potAfter:s.pot,board:s.board.map(c=>c.id)});p.acted=true;}
function putChips(s,p,amount){const x=Math.max(0,Math.min(p.stack,amount));p.stack-=x;p.streetBet+=x;p.total投入+=x;s.pot+=x;if(p.stack<=1e-9)p.allIn=true;return x;}
function resetStreet(s){s.players.forEach(p=>{p.streetBet=0;p.acted=false;p.noReraise=false;});s.currentBet=0;s.minRaise=s.bb;s.toAct=nextSeat(s,s.button);}
function awardUncontested(s){const w=activePlayers(s)[0];if(w){w.stack+=s.pot;s.lastResult={winnerIds:[w.id],pot:s.pot,uncontested:true};}finishHand(s);}
function buildSidePots(s){const levels=[...new Set(s.players.filter(p=>p.total投入>0).map(p=>p.total投入))].sort((a,b)=>a-b);let prev=0;const pots=[];for(const level of levels){const contributors=s.players.filter(p=>p.total投入>=level);const amount=(level-prev)*contributors.length;const eligible=contributors.filter(p=>!p.folded);if(amount>0){if(eligible.length===0&&pots.length){pots[pots.length-1].amount+=amount;/* 无人可赢的层级并入上一层，保证筹码守恒 */}else if(eligible.length===0){/* 理论上不可达：全部贡献者都已弃牌 */pots.push({amount,eligibleIds:[]});}else pots.push({amount,eligibleIds:eligible.map(p=>p.id)});}prev=level;}return pots;}
function showdown(s){while(s.board.length<5){s.board.push(s.deck.pop());}const pots=buildSidePots(s);let results=[];for(const pot of pots){if(!pot.eligibleIds.length)continue;const ranked=pot.eligibleIds.map(id=>{const p=s.players.find(x=>x.id===id);return {id,score:evaluate(p.hole.concat(s.board)).score};}).sort((a,b)=>-cmpScore(a.score,b.score));const winners=ranked.filter(x=>cmpScore(x.score,ranked[0].score)===0).map(x=>x.id);const share=pot.amount/winners.length;winners.forEach(id=>{s.players.find(p=>p.id===id).stack+=share;});results.push({amount:pot.amount,winnerIds:winners});}
 s.lastResult={winnerIds:[...new Set(results.flatMap(x=>x.winnerIds))],pot:s.pot,sidePots:results,uncontested:false,board:s.board.map(c=>c.id)};finishHand(s);}
function finishHand(s){s.status='hand-complete';s.toAct=-1;s.handHistory.push({handNo:s.handNo,board:s.board.map(c=>c.id),players:s.players.map(p=>({id:p.id,hole:p.hole.map(c=>c.id),folded:p.folded,net:p.stack-(s.handStartStacks[s.players.indexOf(p)]||0)})),actions:clone(s.actions),pot:s.pot,result:clone(s.lastResult),street:s.street});if(s.handHistory.length>500)s.handHistory.shift();s.completedHands++;s.pot=0;/* 结算后底池清零，保证 stacks+pot 守恒；最终底池见 lastResult.pot */if(s.targetHands&&s.completedHands>=s.targetHands)s.status='session-complete';}
function nextStreet(s){if(s.street==='preflop'){s.street='flop';s.board.push(s.deck.pop(),s.deck.pop(),s.deck.pop());}else if(s.street==='flop'){s.street='turn';s.board.push(s.deck.pop());}else if(s.street==='turn'){s.street='river';s.board.push(s.deck.pop());}else{showdown(s);return;}resetStreet(s);advanceToActor(s);}

/* FIX-A: a street closes when no actionable player still owes action.
 * We scan at most one full orbit for a player who can act AND
 * (has not acted yet OR still has chips to call). If none exists -> next street. */
function advanceToActor(s){if(s.status!=='playing')return;const live=activePlayers(s);if(live.length<=1){awardUncontested(s);return;}
 let i=s.toAct,hops=0,found=-1;
 while(hops++<s.players.length&&i>=0){const p=s.players[i];if(canAct(p)&&(!p.acted||amountToCall(s,p)>1e-9)){found=i;break;}i=nextSeat(s,i);}
 if(found<0){nextStreet(s);return;}
 s.toAct=found;
 if(!s.players[found].isHero){const p=s.players[found];const a=aiDecision(s,p);applyAction(s,found,a.action,{amount:a.amount,internal:true});}}

function strengthEstimate(s,p){const h=p.hole;if(s.board.length===0){const a=h[0].r,b=h[1].r,hi=Math.max(a,b),lo=Math.min(a,b),pair=a===b,suited=h[0].s===h[1].s,gap=hi-lo;return Math.min(.95,(pair?.52+hi/100:hi/35+lo/110)+(suited?.035:0)+(gap===1?.025:0));}const known=h.concat(s.board);const ev=evaluate(known).score[0];return Math.min(.99,[.2,.42,.59,.7,.79,.86,.92,.97,.995][ev]+Math.max(0,known.length-5)*.008);}
function aiDecision(s,p){const st=styles[p.style]||styles.mixed,diff=DIFFICULTY[s.difficulty]||1;const call=amountToCall(s,p),strength=strengthEstimate(s,p),pot=Math.max(s.pot,s.bb),price=call/(pot+call||1);const rnd=s.rng();let action='CHECK',amount=0;
 if(call>1e-9){const continueThreshold=Math.max(.12,price*1.12);if(strength*diff<continueThreshold&&rnd>st.bluff)action='FOLD';else if(strength>.7&&rnd<st.aggression&&amountToRaiseAllowed(s,p)){action='RAISE';amount=Math.min(p.stack,Math.max(s.currentBet+s.minRaise,pot*.65));}else action='CALL';}
 else if(strength>st.loose*.78&&rnd<st.aggression){action=s.currentBet===0?'BET':'RAISE';amount=Math.min(p.stack,Math.max(s.bb,pot*.5));}
 else if(rnd<st.bluff*.5){action=s.currentBet===0?'BET':'RAISE';amount=Math.min(p.stack,Math.max(s.currentBet+s.minRaise,pot*.35));}
 if((action==='BET'||action==='RAISE')&&p.streetBet+Math.min(p.stack,amount-p.streetBet)<(s.currentBet===0?s.bb:s.currentBet+s.minRaise)-1e-9)action='ALL-IN';
 if(action==='RAISE'&&p.noReraise)action='CALL';
 return {action,amount};}
function amountToRaiseAllowed(s,p){return !p.noReraise;}

function applyAction(s,i,action,opts={}){assert(s&&s.status==='playing','当前没有进行中的牌局');assert(i===s.toAct,'尚未轮到该玩家行动');const p=s.players[i],A=String(action).toUpperCase(),legal=legalActions(s,i),call=amountToCall(s,p);let paid=0;
 if(A==='FOLD'){assert(legal.fold,'不能弃牌');p.folded=true;record(s,p,'FOLD',0);}
 else if(A==='CHECK'){assert(legal.check,'有未跟注额，不能过牌');record(s,p,'CHECK',0);}
 else if(A==='CALL'){assert(legal.call,'当前不能跟注');paid=putChips(s,p,Math.min(call,p.stack));record(s,p,'CALL',paid);}
 else if(A==='BET'||A==='RAISE'||A==='ALL-IN'){const isAll=A==='ALL-IN';const target=isAll?p.streetBet+p.stack:Number(opts.amount);assert(Number.isFinite(target)&&target>0,'下注金额无效');let desired=isAll?p.stack:Math.max(0,target-p.streetBet);if(A==='BET')assert(s.currentBet===0,'当前已有下注，请选择加注');if(A==='RAISE'){assert(s.currentBet>0,'当前无人下注，应选择下注');assert(!p.noReraise,'短码全下加注未重新开启行动，你只能跟注或弃牌');}const minTo=s.currentBet===0?s.bb:s.currentBet+s.minRaise;const totalTarget=p.streetBet+Math.min(p.stack,desired);assert(isAll||totalTarget>=minTo-1e-9||totalTarget>=p.streetBet+p.stack-1e-9,'下注低于最小合法尺度');paid=putChips(s,p,desired);const old=s.currentBet;s.currentBet=Math.max(s.currentBet,p.streetBet);const raiseBy=s.currentBet-old;if(raiseBy>1e-9){if(raiseBy>=s.minRaise-1e-9){s.minRaise=raiseBy;s.players.forEach(q=>{if(q!==p&&canAct(q))q.acted=false;});}else{/* FIX-C: 短码全下加注不重新开启加注权；已行动者本街只能跟注或弃牌 */s.players.forEach(q=>{if(q!==p&&q.acted&&canAct(q))q.noReraise=true;});}}record(s,p,A,paid);s.lastAggressor=p.id;}
 else throw Error('未知行动：'+A);
 if(p.stack<=1e-9)p.allIn=true;s.toAct=nextSeat(s,i);advanceToActor(s);return {state:s,message:`${p.name} ${A}${paid?` ${paid.toFixed(2)} BB`:''}`,paid,legalActions:s.status==='playing'&&s.toAct>=0&&s.players[s.toAct].isHero?legalActions(s,s.toAct):null};}

function createSession(config={}){const sb=Number(config.sb??.5),bb=Number(config.bb??1),stack=Number(config.stack??100),opponents=Math.max(1,Math.min(8,Number(config.players??5)));assert(sb>0&&bb>sb,'盲注必须满足 0 < SB < BB');assert(stack>=10&&stack<=1000,'初始筹码应为 10–1000 BB');const players=[makePlayer(0,stack,true,'hero')];const style=config.style||'mixed';for(let i=1;i<=opponents;i++){let st=style==='mixed'?['station','tag','lag','nit','passive'][i%5]:style;players.push(makePlayer(i,stack,false,st));}const s={version:'1.1.0',config:clone(config),sb,bb,players,button:-1,handNo:0,completedHands:0,targetHands:Number(config.hands)||0,difficulty:config.difficulty||'intermediate',rng:typeof config.rng==='function'?config.rng:Math.random,handHistory:[],status:'ready'};return startHand(s);}
function act(session,action,opts={}){return applyAction(session,0,action,opts);}
function nextHand(session){assert(session.status==='hand-complete','当前手牌尚未结束');return startHand(session);}
function getState(session){return clone(session);}
const Game={version:'1.1.0',createSession,act,nextHand,getState,legalActions:(s)=>legalActions(s,s.toAct),amountToCall:(s)=>amountToCall(s,s.players[s.toAct]),evaluate,compareHands,deck,shuffle,equity,potOdds,callEV,allInEV,mdf,breakEvenBluff,spr,ruleOf2,ruleOf4,countOuts,card,rankLabel,suitLabel,
 _debug:{buildSidePots,showdown,startHand,nextStreet,advanceToActor,aiDecision,applyAction,legalActionsRaw:legalActions,evalFive}};
const MathEngine={evaluate,compareHands,equity,potOdds,callEV,allInEV,mdf,breakEvenBluff,spr,ruleOf2,ruleOf4,countOuts,combinations,card,deck,CATEGORY_NAMES};
root.PokerGameEngine=Game;root.PokerMathEngine=MathEngine;
if(typeof module!=='undefined'&&module.exports)module.exports={PokerGameEngine:Game,PokerMathEngine:MathEngine};
})(typeof globalThis!=='undefined'?globalThis:this);
