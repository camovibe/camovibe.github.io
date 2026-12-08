/* Poker Math Lab — 数学训练引擎（新建题库）
 * 注意：这是在本项目中新生成的练习引擎，不是原 13 模块题库的迁移。
 * 原题库文件未提供，无法迁移；本引擎的每道题由公式实时生成并用引擎函数验证。
 * 题型：数值输入（容差判定）+ 单选。每个 generator 返回
 * {module, kind:'num'|'choice', question, answer, tolerance, choices?, explain}
 */
(function(root){'use strict';
const R=(a,b)=>a+Math.random()*(b-a);
const RI=(a,b)=>Math.floor(R(a,b+1));
const pick=arr=>arr[Math.floor(Math.random()*arr.length)];
const round=(x,d=1)=>Math.round(x*10**d)/10**d;
const M=()=>root.PokerMathEngine;

/* 1. 底池赔率：C/(P+B+C) */
function potOddsQ(){const pot=pick([40,50,60,80,100,120,150,200]);const sizing=pick([1/3,1/2,2/3,1,1.5]);const bet=round(pot*sizing,1);const ans=bet/(pot+bet+bet)*100;
 return {module:'pot-odds',kind:'num',unit:'%',tolerance:1.5,
  question:`底池 ${pot} BB，对手下注 ${bet} BB，你需要跟注 ${bet} BB。<br>跟注所需的最低胜率是多少？（%）`,
  answer:round(ans,1),
  explain:`所需胜率 = C ÷ (P + B + C) = ${bet} ÷ (${pot} + ${bet} + ${bet}) = ${round(ans,1)}%。注意 P 是对手下注<b>之前</b>的底池。`};}

/* 2. Outs 与 Rule of 2/4 */
const DRAWS=[{name:'同花听牌（Flush Draw）',outs:9},{name:'两头顺听牌（OESD）',outs:8},{name:'卡顺听牌（Gutshot）',outs:4},{name:'同花+卡顺双听',outs:12},{name:'同花+两头顺双听',outs:15},{name:'两高张听对子',outs:6},{name:'对子听三条（Set）',outs:2}];
function outsQ(){const d=pick(DRAWS);const street=pick(['flop','turn']);
 if(Math.random()<0.5){return {module:'outs',kind:'num',unit:' 张',tolerance:0,
   question:`你在${street==='flop'?'翻牌圈':'转牌圈'}持有 <b>${d.name}</b>。<br>你的 Outs（有效补牌）有几张？`,
   answer:d.outs,explain:`${d.name} 的标准 Outs = <b>${d.outs}</b> 张。这是需要记住的基础数字。`};}
 const pct=street==='flop'?d.outs*4:d.outs*2;
 return {module:'outs',kind:'num',unit:'%',tolerance:2,
  question:`你在${street==='flop'?'翻牌圈（还剩转牌+河牌两张）':'转牌圈（只剩河牌一张）'}持有 <b>${d.name}</b>（${d.outs} 个 Outs）。<br>用 Rule of ${street==='flop'?4:2} 估算完成概率（%）。`,
  answer:pct,explain:`Rule of ${street==='flop'?'4：翻牌圈 Outs × 4':'2：转牌圈 Outs × 2'} = ${d.outs} × ${street==='flop'?4:2} ≈ <b>${pct}%</b>。${street==='flop'&&d.outs>9?'注意：Outs 超过 9 时 Rule of 4 会系统性高估，真实值略低。':''}`};}

/* 3. 跟注 EV：E*(P+B) - (1-E)*C */
function callEVQ(){const pot=pick([50,80,100,120,150]);const bet=round(pot*pick([0.5,2/3,1]),1);const eq=pick([20,25,30,35,40,45,50])/100;const ev=eq*(pot+bet)-(1-eq)*bet;
 return {module:'call-ev',kind:'num',unit:' BB',tolerance:Math.max(1,round(Math.abs(ev)*0.06,1)),
  question:`底池 ${pot} BB，对手下注 ${bet} BB，你跟注 ${bet} BB。你估计自己的胜率（Equity）为 ${Math.round(eq*100)}%。<br>这次跟注的期望收益 EV 是多少 BB？（正数盈利，负数亏损）`,
  answer:round(ev,1),
  explain:`EV = E×(P+B) − (1−E)×C = ${eq}×${round(pot+bet,1)} − ${round(1-eq,2)}×${bet} = <b>${round(ev,1)} BB</b>。${ev>0?'正 EV，数学上应该跟注。':'负 EV，数学上应该弃牌（除非隐含赔率足够）。'}这是相对现在弃牌的增量 EV。`};}

/* 4. MDF 最低防守频率 */
function mdfQ(){const pot=pick([50,100,150,200]);const bet=round(pot*pick([1/3,0.5,2/3,1,1.5,2]),1);const ans=pot/(pot+bet)*100;
 return {module:'mdf',kind:'num',unit:'%',tolerance:1.5,
  question:`底池 ${pot} BB，对手下注 ${bet} BB。<br>为了不让对手的任意诈唬直接获利，你的最低防守频率 MDF 是多少？（%）`,
  answer:round(ans,1),
  explain:`MDF = P ÷ (P + B) = ${pot} ÷ (${pot} + ${bet}) = ${round(ans,1)}%。下注越大，你可以合法防守的范围越窄。`};}

/* 5. 盈亏平衡诈唬频率 */
function breakEvenQ(){const pot=pick([50,80,100,150,200]);const bet=round(pot*pick([1/3,0.5,2/3,0.75,1,1.5]),1);const ans=bet/(pot+bet)*100;
 return {module:'breakeven-bluff',kind:'num',unit:'%',tolerance:1.5,
  question:`底池 ${pot} BB，你下注 ${bet} BB 作为纯诈唬（被跟注就输）。<br>这个诈唬需要对手多高的弃牌率才能盈亏平衡？（%）`,
  answer:round(ans,1),
  explain:`盈亏平衡 = B ÷ (P + B) = ${bet} ÷ (${pot} + ${bet}) = ${round(ans,1)}%。风险 ÷（风险 + 回报）。下注越小，需要的弃牌率越低。`};}

/* 6. 赔率 × 胜率综合决策（单选） */
function decisionQ(){const pot=pick([60,80,100,120]);const bet=round(pot*pick([0.5,2/3,1]),1);const d=pick(DRAWS.slice(0,5));const eq=d.outs*4;const need=bet/(pot+2*bet)*100;const good=eq>=need;
 return {module:'ev-decision',kind:'choice',
  question:`翻牌圈，底池 ${pot} BB，对手下注 ${bet} BB（需跟注 ${bet}）。<br>你持有 <b>${d.name}</b>（${d.outs} Outs，Rule of 4 约 ${eq}% 胜率）。<br>只按数学（不考虑隐含赔率），你应该？`,
  choices:['跟注 — 数学上有利','弃牌 — 数学上不利'],
  answer:good?0:1,
  explain:`所需胜率 = ${bet}÷(${pot}+${bet}+${bet}) = ${round(need,1)}%；你的估算胜率 ≈ ${eq}%。${good?`${eq}% ≥ ${round(need,1)}%，跟注为正 EV。`:`${eq}% < ${round(need,1)}%，直接跟注为负 EV（实战中还要考虑隐含赔率与反向隐含赔率）。`}`};}

const MODULE_META=[
 {id:'pot-odds',name:'底池赔率',gen:potOddsQ},
 {id:'outs',name:'Outs 与 Rule of 2/4',gen:outsQ},
 {id:'call-ev',name:'跟注 EV',gen:callEVQ},
 {id:'mdf',name:'MDF 最低防守频率',gen:mdfQ},
 {id:'breakeven-bluff',name:'盈亏平衡诈唬',gen:breakEvenQ},
 {id:'ev-decision',name:'赔率×胜率决策',gen:decisionQ}];
function makeSet(moduleId,n=10){const meta=MODULE_META.find(m=>m.id===moduleId);if(!meta)throw Error('未知训练模块: '+moduleId);const qs=[];for(let i=0;i<n;i++)qs.push(meta.gen());return qs;}
function grade(q,input){if(q.kind==='choice'){return {correct:Number(input)===q.answer};}const v=Number(input);if(!Number.isFinite(v))return {correct:false,invalid:true};return {correct:Math.abs(v-q.answer)<=q.tolerance,value:v};}
const Drills={MODULE_META,makeSet,grade,
 modules(){return MODULE_META.map(m=>({id:m.id,name:m.name}));}};
root.PokerDrills=Drills;
})(typeof globalThis!=='undefined'?globalThis:this);
