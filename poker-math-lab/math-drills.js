/* Poker Math Lab — 数学训练适配层（V2.2）
 * 题库来源：drill-engine.js（原 13 模块出题引擎，全局名 PokerEngine），
 * 本文件只做格式适配，把原生成器输出包装为应用层统一题型：
 * {module, kind:'num'|'choice', question, answer, tolerance, unit, choices?, scen?, explain}
 * 契约保持：window.PokerDrills = {MODULE_META, makeSet, grade, modules}
 */
(function(root){'use strict';
const E=()=>root.PokerEngine;

/* 包装：原生成器 → 统一题型。decision 模块转为 CALL/FOLD 单选。 */
function wrap(id,gen){
 return function(){
  const q=gen();
  if(id==='decision'){
   return {module:id,kind:'choice',scen:q.scen||null,
    question:q.question,choices:['CALL · 跟注','FOLD · 弃牌'],
    answer:q.answer==='CALL'?0:1,explain:q.explain};
  }
  return {module:id,kind:'num',scen:q.scen||null,
   question:q.question,answer:q.answer,tolerance:q.tolerance||0,
   unit:q.unit||'',explain:q.explain};
 };
}

/* 13 个模块：tier 0 基础层 / tier 1 修正层 / tier 2 博弈层；par = 目标均时（秒） */
const MODULE_META=[
 {id:'outs',     num:'01',name:'Outs 速算',   tier:0,par:5, gen:wrap('outs',    ()=>E().genOutsQuestion('all'))},
 {id:'equity',   num:'02',name:'二四法则',     tier:0,par:3, gen:wrap('equity',  ()=>E().genEquityQuestion())},
 {id:'potodds',  num:'03',name:'底池赔率',     tier:0,par:6, gen:wrap('potodds', ()=>E().genPotOddsQuestion())},
 {id:'numbers',  num:'04',name:'数字敏感',     tier:0,par:4, gen:wrap('numbers', ()=>E().genNumberSenseQuestion())},
 {id:'decision', num:'05',name:'综合决策',     tier:0,par:9, gen:wrap('decision',()=>E().genDecisionQuestion())},
 {id:'dirty',    num:'06',name:'有效 Outs',    tier:1,par:8, gen:wrap('dirty',   ()=>E().genDirtyOutsQuestion())},
 {id:'matchups', num:'07',name:'对决锚点',     tier:1,par:4, gen:wrap('matchups',()=>E().genMatchupQuestion())},
 {id:'combos',   num:'08',name:'组合计数',     tier:1,par:8, gen:wrap('combos',  ()=>E().genCombosQuestion())},
 {id:'ev',       num:'09',name:'EV 与隐含',    tier:1,par:12,gen:wrap('ev',      ()=>E().genEvQuestion())},
 {id:'defense',  num:'10',name:'防线数学',     tier:2,par:6, gen:wrap('defense', ()=>E().genDefenseQuestion())},
 {id:'rangeeq',  num:'11',name:'范围胜率',     tier:2,par:10,gen:wrap('rangeeq', ()=>E().genRangeEquityQuestion())},
 {id:'semibluff',num:'12',name:'半诈唬 EV',    tier:2,par:12,gen:wrap('semibluff',()=>E().genSemiBluffQuestion())},
 {id:'spr',      num:'13',name:'SPR 承诺',     tier:2,par:5, gen:wrap('spr',     ()=>E().genSprQuestion())},
];
const TIER_LABELS=['基础层','修正层','博弈层'];

function makeSet(moduleId,n=10){
 const meta=MODULE_META.find(m=>m.id===moduleId);
 if(!meta)throw Error('未知训练模块: '+moduleId);
 const qs=[];for(let i=0;i<n;i++)qs.push(meta.gen());
 return qs;
}
function grade(q,input){
 if(q.kind==='choice')return {correct:Number(input)===q.answer};
 const v=Number(input);
 if(!Number.isFinite(v))return {correct:false,invalid:true};
 return {correct:Math.abs(v-q.answer)<=(q.tolerance||0)+1e-9,value:v};
}
const Drills={MODULE_META,TIER_LABELS,makeSet,grade,
 modules(){return MODULE_META.map(m=>({id:m.id,name:m.name,num:m.num,tier:m.tier}));}};
root.PokerDrills=Drills;
if(typeof module!=='undefined'&&module.exports)module.exports={PokerDrills:Drills};
})(typeof globalThis!=='undefined'?globalThis:this);
