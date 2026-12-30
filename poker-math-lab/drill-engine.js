/* ============================================================
   Poker Math Lab — 出题引擎（UMD：浏览器 / Node 通用）
   所有听牌场景的 outs 由构造参数决定，并可用 recount() 独立重算验证。
   （V2.2 迁移：原 engine.js 完整保留，全局名 PokerEngine）
   ============================================================ */
(function (global) {
  'use strict';

  const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  const SUITS = ['♠', '♥', '♦', '♣'];
  const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

  const rankLabel = r => (r <= 10 ? String(r) : RANK_LABEL[r]);
  const cardLabel = c => rankLabel(c.r) + SUITS[c.s];
  const isRedSuit = s => s === 1 || s === 2;

  /* ---- 可注入随机源（测试用） ---- */
  let rng = Math.random;
  function setRng(f) { rng = f; }
  const randInt = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const pick = arr => arr[randInt(0, arr.length - 1)];
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---- 取牌上下文：保证不重复 ---- */
  function makeCtx() { return { usedCards: new Set(), rankCount: new Map() }; }
  function take(ctx, r, s) {
    const key = r * 4 + s;
    if (ctx.usedCards.has(key)) throw new Error('duplicate card ' + key);
    ctx.usedCards.add(key);
    ctx.rankCount.set(r, (ctx.rankCount.get(r) || 0) + 1);
    return { r, s };
  }
  /* 随机取一张：避开禁止 rank 集合与禁止花色集合，且不撞已用的牌 */
  function takeAvoid(ctx, forbidRanks, forbidSuits) {
    const free = [];
    for (const r of RANKS) {
      if (forbidRanks.has(r)) continue;
      for (let s = 0; s < 4; s++) {
        if (forbidSuits.has(s) || ctx.usedCards.has(r * 4 + s)) continue;
        free.push({ r, s });
      }
    }
    if (!free.length) throw new Error('no free card');
    const c = pick(free);
    return take(ctx, c.r, c.s);
  }

  const KIND_INFO = {
    flush:     { name: '同花听牌',   tier: 'basic'  },
    oesd:      { name: '两头顺听',   tier: 'basic'  },
    gut:       { name: '卡顺听牌',   tier: 'basic'  },
    over:      { name: '双高张',     tier: 'basic'  },
    set:       { name: '口袋对买三条', tier: 'basic' },
    flushgut:  { name: '同花 + 卡顺', tier: 'combo' },
    flushoesd: { name: '同花 + 两头顺', tier: 'combo' },
  };

  /* =============== 场景生成器（flop / turn） ===============
     返回 { kind, hero:[2], board:[3|4], street, outs, suit?, needRanks?, explain }
  ============================================================ */

  function maybeTurn(ctx, street, forbidRanks, forbidSuits, scen) {
    if (street === 'turn') scen.board.push(takeAvoid(ctx, forbidRanks, forbidSuits));
    scen.street = street;
    return scen;
  }

  /* 同花听牌：hero 两张同花色，board 恰好 2 张同花色 → 9 */
  function genFlush(ctx, street) {
    const s = randInt(0, 3);
    const rs = shuffle(RANKS);
    const hero = [take(ctx, rs[0], s), take(ctx, rs[1], s)];
    const board = [take(ctx, rs[2], s), take(ctx, rs[3], s), take(ctx, rs[4], (s + randInt(1, 3)) % 4)];
    const scen = {
      kind: 'flush', hero, board, street: 'flop', outs: 9, suit: s,
      explain: (() => { const nSuit = hero.concat(board).filter(c => c.s === s).length; return `【思路】同花需要 5 张同花色。你手牌已有 2 张同花色，数一下当前公共牌里有几张同花色，就知道牌桌上一共见过了几张。<br>【计算】一个花色在 52 张牌里共有 13 张。当前已见同花色 = ${nSuit} 张（手牌 2 + 公共牌 ${nSuit - 2}），所以牌堆里还没露面的同花色 = 13 − ${nSuit} = <b>${13 - nSuit} outs</b>，每一张都能让你凑成同花。<br>【速记与避坑】最常用锚点：手牌 2 + 翻牌 2 = 已见 4 → 9 outs。别把公共牌里其它花色的牌也减掉。本模块只算「成同花改善」的 outs；对手若也在听同花，你的小同花可能脏，那是「有效 Outs」模块要修的。`; })(),
    };
    /* turn 加牌：不能是同花色（否则同花已成） */
    return maybeTurn(ctx, street, new Set(), new Set([s]), scen);
  }

  /* 两头顺听：区间 [x..x+3]，hero 拿 x,x+1（异色），board 拿 x+2,x+3 + 无关牌 → 8 */
  function genOesd(ctx, street) {
    const x = randInt(3, 10); /* x-1 与 x+4 都在 2..14 */
    let sA = randInt(0, 3), sB = randInt(0, 3);
    if (sA === sB) sB = (sB + 1) % 4; /* hero 异色 → 无同花听 */
    const hero = [take(ctx, x, sA), take(ctx, x + 1, sB)];
    const board = [take(ctx, x + 2, randInt(0, 3)), take(ctx, x + 3, randInt(0, 3))];
    const freeR = RANKS.filter(r => r < x - 1 || r > x + 4);
    board.push(take(ctx, pick(freeR), randInt(0, 3)));
    const scen = {
      kind: 'oesd', hero, board, street: 'flop', outs: 8, needRanks: [x - 1, x + 4],
      explain: `【思路】两头顺（OESD）是手牌与公共牌凑成了连续 4 张，补最前端或最后端任意一张都能连成 5 张顺子。<br>【计算】你的四连区间是 ${rankLabel(x)}–${rankLabel(x + 3)}，两头缺的点数分别是 <b>${rankLabel(x - 1)}</b> 和 <b>${rankLabel(x + 4)}</b>。每个点数在整副牌里有 4 张（四个花色各一），你的手牌和公共牌里一张都没占这两个点数 → 各剩 4 张，合计 4 + 4 = <b>8 outs</b>。<br>【速记与避坑】两头顺默认 8 outs，但不要死背：若某个所需点数的牌已经躺在公共牌上（被占 1 张剩 3），或对手锁定了 Blocker，就要按实际剩余张数重算。`,
    };
    return maybeTurn(ctx, street, new Set([x - 1, x, x + 1, x + 2, x + 3, x + 4]), new Set(), scen);
  }

  /* 卡顺：{x, x+1, x+3, x+4} 缺 x+2 → 4 */
  function genGut(ctx, street) {
    const x = randInt(2, 10); /* x+4 ≤ 14 */
    const ranks4 = shuffle([x, x + 1, x + 3, x + 4]);
    let sA = randInt(0, 3), sB = randInt(0, 3);
    if (sA === sB) sB = (sB + 1) % 4;
    const hero = [take(ctx, ranks4[0], sA), take(ctx, ranks4[1], sB)];
    const board = [take(ctx, ranks4[2], randInt(0, 3)), take(ctx, ranks4[3], randInt(0, 3))];
    const freeR = RANKS.filter(r => r < x || r > x + 4);
    board.push(take(ctx, pick(freeR), randInt(0, 3)));
    const scen = {
      kind: 'gut', hero, board, street: 'flop', outs: 4, needRanks: [x + 2],
      explain: `【思路】卡顺（Gutshot）是中间凹一个缺口的顺子听牌，只有唯一那一个点数能填坑。<br>【计算】你已有的点数把顺子窗口锁定在 ${rankLabel(x)}–${rankLabel(x + 4)} 这五连号内（例如窗口外再往左/右挪一格都凑不齐 5 张连牌），唯一缺的中间牌是 <b>${rankLabel(x + 2)}</b>。这个点数牌堆共 4 张，你的手牌和公共牌都没占 → 4 张 = <b>4 outs</b>。<br>【速记与避坑】卡顺 = 4 outs，约是两头顺（8）的一半。实战里纯卡顺没有位置或隐含赔率支持时，追大注往往负 EV。`,
    };
    return maybeTurn(ctx, street, new Set([x, x + 1, x + 2, x + 3, x + 4]), new Set(), scen);
  }

  /* 双高张：hero 两张 J+ 高牌（异色），board 全小且远离 hero rank → 6 */
  function genOver(ctx, street) {
    const highs = shuffle([11, 12, 13, 14]);
    let sA = randInt(0, 3), sB = randInt(0, 3);
    if (sA === sB) sB = (sB + 1) % 4;
    const hero = [take(ctx, highs[0], sA), take(ctx, highs[1], sB)];
    const lo = Math.min(highs[0], highs[1]);
    const lows = shuffle(RANKS.filter(r => r <= lo - 3));
    const board = [take(ctx, lows[0], randInt(0, 3)), take(ctx, lows[1], randInt(0, 3)), take(ctx, lows[2], randInt(0, 3))];
    const scen = {
      kind: 'over', hero, board, street: 'flop', outs: 6,
      explain: `【思路】双高张（Overcards）指你两张手牌点数都比公共牌最大牌大，买点是「击中其中一张，凑成场上顶对」——买的是对子改善，不是顺/花听牌。<br>【计算】${rankLabel(highs[0])} 整副牌 4 张，你手里占了 1 张剩 3 张；${rankLabel(highs[1])} 同理也剩 3 张。两个点数互不重叠 → 3 + 3 = <b>6 outs</b>。<br>【速记与避坑】两张未重复的高牌各剩 3 张 = 6。但记住：「击中顶对」不等于「一定赢」，若对手拿着更大的超对或已成的两对/暗三，你的高对撞上会更惨。`,
    };
    return maybeTurn(ctx, street, new Set([highs[0], highs[1]]), new Set(), scen);
  }

  /* 口袋对买三条 → 2 */
  function genSet(ctx, street) {
    const p = pick(RANKS);
    let sA = randInt(0, 3), sB = randInt(0, 3);
    if (sA === sB) sB = (sB + 1) % 4;
    const hero = [take(ctx, p, sA), take(ctx, p, sB)];
    const freeR = RANKS.filter(r => r !== p);
    const rs = shuffle(freeR);
    const board = [take(ctx, rs[0], randInt(0, 3)), take(ctx, rs[1], randInt(0, 3)), take(ctx, rs[2], randInt(0, 3))];
    const scen = {
      kind: 'set', hero, board, street: 'flop', outs: 2,
      explain: `【思路】口袋对想买暗三（Set），就是凑第三个同点数。整副牌里 ${rankLabel(p)} 本来有 4 张。<br>【计算】你自己手里拿走了 2 张（${cardLabel(hero[0])}、${cardLabel(hero[1])}），公共牌里又没有 ${rankLabel(p)}，所以剩余牌堆里只有 4 − 2 = <b>2 张</b>。这 2 张就是全部 outs。<br>【速记与避坑】买暗三的直接 outs 就是 2，不要顺手写成 3。若对手还占了一张同点数牌（见「有效 Outs」模块），只剩 1 张即「绝张」。`,
    };
    return maybeTurn(ctx, street, new Set([p]), new Set(), scen);
  }

  /* 同花+卡顺：hero 同花色 {x, x+1}，board {x+3(同花), x+4(异色), 无关}，缺 x+2 → 9+4−1 = 12 */
  function genFlushGut(ctx, street) {
    const x = randInt(2, 10);
    const s = randInt(0, 3);
    const ns = (s + randInt(1, 3)) % 4;
    const hero = [take(ctx, x, s), take(ctx, x + 1, s)];
    const board = [take(ctx, x + 3, s), take(ctx, x + 4, ns)];
    /* 第三张 board 也用同花色（rank 避开顺子区间）→ 已见 4 张同花，同花 outs = 9 */
    const freeR = RANKS.filter(r => r < x - 1 || r > x + 4);
    board.push(take(ctx, pick(freeR), s));
    const scen = {
      kind: 'flushgut', hero, board, street: 'flop', outs: 12, suit: s, needRanks: [x + 2],
      explain: `【思路】组合听求的是「两个听牌的并集」：既补同花又补顺子的那张牌，两边名单里都有它，直接相加会数两遍。<br>【计算】① 同花：已见 4 张${SUITS[s]}，剩 13 − 4 = 9 张同花；② 卡顺：只有 ${rankLabel(x + 2)} 能成顺，4 张；③ 重叠：${rankLabel(x + 2)}${SUITS[s]} 这一张既算同花又算卡顺、且没在桌面上 → 重复数了 1 次。<br>总 outs = 9 + 4 − 1 = <b>12 outs</b>。<br>【万能公式】<b>总 outs = A outs + B outs − 重叠张数</b>。找重叠就问自己：「这个顺子缺口点数有没有同花色的那张、它现在在桌面上吗？」这里答案就是 ${rankLabel(x + 2)}${SUITS[s]} 这 1 张。`,
    };
    return maybeTurn(ctx, street, new Set([x - 1, x, x + 1, x + 2, x + 3, x + 4]), new Set([s]), scen);
  }

  /* 同花+两头顺：hero 同花色 {x, x+1}，board {x+2(同花), x+3(异色), 无关} → 9+8−2 = 15 */
  function genFlushOesd(ctx, street) {
    const x = randInt(3, 10);
    const s = randInt(0, 3);
    const ns = (s + randInt(1, 3)) % 4;
    const hero = [take(ctx, x, s), take(ctx, x + 1, s)];
    const board = [take(ctx, x + 2, s), take(ctx, x + 3, ns)];
    /* 第三张 board 也用同花色（rank 避开顺子区间）→ 已见 4 张同花，同花 outs = 9 */
    const freeR = RANKS.filter(r => r < x - 1 || r > x + 4);
    board.push(take(ctx, pick(freeR), s));
    const scen = {
      kind: 'flushoesd', hero, board, street: 'flop', outs: 15, suit: s, needRanks: [x - 1, x + 4],
      explain: `【思路】同花 + 两头顺是最强听牌，核心仍是并集去重：总 outs = 同花 outs + 顺子 outs − 重叠。<br>【计算】① 同花：13 − 4 = 9 张${SUITS[s]}；② 两头顺：${rankLabel(x - 1)} 4 张 + ${rankLabel(x + 4)} 4 张 = 8 张；③ 重叠：${rankLabel(x - 1)}${SUITS[s]} 与 ${rankLabel(x + 4)}${SUITS[s]} 这 <b>2 张</b>既是同花补牌又是顺子补牌，且都没在桌面上 → 被数了两次，扣掉 2。<br>所以 9 + 8 − 2 = <b>15 outs</b>。<br>【速记与避坑】记住「满血组合听 = 15」：9 + 8 − 2 = 15。若某张重叠的同花牌已经在公共牌上，重叠张数就要相应减少（例如已见 5 张同花则同花只剩 8，不能照搬）。`,
    };
    return maybeTurn(ctx, street, new Set([x - 1, x, x + 1, x + 2, x + 3, x + 4]), new Set([s]), scen);
  }

  const RAW_GENS = {
    flush: genFlush, oesd: genOesd, gut: genGut, over: genOver, set: genSet,
    flushgut: genFlushGut, flushoesd: genFlushOesd,
  };

  /* =============== 场景纯洁性校验（反向穷举） ===============
     问题背景：生成器只控制目标牌型的构造参数，随机点数/花色可能
     "顺带"形成另一种听牌（例：同花听牌面 9♠A♠Q♦ + 转牌 8♣，
     手持 J♠3♠ 时 8-9-J-Q 缺 T 又成卡顺，真实 outs = 9+3 = 12）。
     校验器把剩余每张牌逐一代入，检查是否成同花/成顺，数出真实
     听牌 outs；与声明值不符的场景一律重掷。 */

  function makesFlush(cards) {
    const cnt = [0, 0, 0, 0];
    for (const c of cards) cnt[c.s]++;
    return cnt.some(n => n >= 5);
  }
  function makesStraight(cards) {
    const set = new Set(cards.map(c => c.r));
    if (set.has(14)) set.add(1); /* A 可作 1（A-2-3-4-5 轮顺） */
    for (let lo = 1; lo <= 10; lo++) {
      let ok = true;
      for (let k = 0; k < 5; k++) if (!set.has(lo + k)) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }
  /* 返回 -1 表示 hero+board 已成牌（场景无效），否则为真实听牌 outs */
  function enumerateDrawOuts(hero, board) {
    const seen = hero.concat(board);
    if (makesFlush(seen) || makesStraight(seen)) return -1;
    const used = new Set(seen.map(c => c.r * 4 + c.s));
    let n = 0;
    for (let r = 2; r <= 14; r++) {
      for (let s = 0; s < 4; s++) {
        if (used.has(r * 4 + s)) continue;
        const cards = seen.concat([{ r, s }]);
        if (makesFlush(cards) || makesStraight(cards)) n++;
      }
    }
    return n;
  }
  /* over / set 的 outs 来自击中点数而非成牌听型，要求听型 outs 为 0 */
  function scenarioClean(scen) {
    const d = enumerateDrawOuts(scen.hero, scen.board);
    if (d < 0) return false;
    if (scen.kind === 'over' || scen.kind === 'set') return d === 0;
    return d === scen.outs;
  }
  /* 包装：生成 → 反向校验 → 不纯重掷 */
  function wrapClean(gen, kind) {
    return function (_ctx, street) {
      for (let i = 0; i < 300; i++) {
        let scen;
        try { scen = gen(makeCtx(), street); } catch (e) { continue; }
        if (scenarioClean(scen)) return scen;
      }
      throw new Error('clean scenario exhausted: ' + kind);
    };
  }
  const SCENARIO_GENS = {};
  for (const k of Object.keys(RAW_GENS)) SCENARIO_GENS[k] = wrapClean(RAW_GENS[k], k);

  /* =============== 独立重算 outs（验证用） =============== */
  function recount(scen) {
    const all = scen.hero.concat(scen.board);
    const cntRank = r => all.filter(c => c.r === r).length;
    const cntSuit = s => all.filter(c => c.s === s).length;
    switch (scen.kind) {
      case 'flush': return 13 - cntSuit(scen.suit);
      case 'set':   return 4 - cntRank(scen.hero[0].r);
      case 'over':  return scen.hero.reduce((a, c) => a + (4 - cntRank(c.r)), 0);
      case 'oesd':
      case 'gut':
        return scen.needRanks.reduce((a, r) => a + (4 - cntRank(r)), 0);
      case 'flushgut':
      case 'flushoesd': {
        const flushOuts = 13 - cntSuit(scen.suit);
        const straightOuts = scen.needRanks.reduce((a, r) => a + (4 - cntRank(r)), 0);
        const overlap = scen.needRanks.filter(r => !all.some(c => c.r === r && c.s === scen.suit)).length;
        return flushOuts + straightOuts - overlap;
      }
      default: throw new Error('unknown kind ' + scen.kind);
    }
  }

  /* =============== 模块 1：Outs 速算 =============== */
  function genOutsQuestion(tier) {
    const kinds = Object.keys(SCENARIO_GENS).filter(k =>
      tier === 'all' ? true : KIND_INFO[k].tier === tier);
    const kind = pick(kinds);
    const street = pick(['flop', 'turn']);
    const scen = SCENARIO_GENS[kind](makeCtx(), street);
    return {
      module: 'outs', scen,
      question: `${KIND_INFO[kind].name} · ${street === 'flop' ? '翻牌' : '转牌'}圈 — 多少 outs？`,
      answer: scen.outs, tolerance: 0, unit: 'outs',
      explain: scen.explain,
    };
  }

  /* =============== 模块 2：二四法则（outs → 胜率） =============== */
  function exactEquity(outs, street) {
    if (street === 'flop') {
      const o = outs;
      return (1 - ((47 - o) / 47) * ((46 - o) / 46)) * 100;
    }
    return (outs / 46) * 100;
  }

  function genEquityQuestion() {
    const weighted = [2, 3, 4, 4, 5, 6, 6, 7, 8, 8, 9, 9, 10, 11, 12, 13, 14, 15];
    const outs = pick(weighted);
    const street = pick(['flop', 'turn']);
    const est = outs * (street === 'flop' ? 4 : 2);
    const exact = exactEquity(outs, street);
    return {
      module: 'equity', outs, street,
      question: `${outs} outs · ${street === 'flop' ? '翻牌圈（还有 2 张牌）' : '转牌圈（还有 1 张牌）'} — 胜率约多少 %？`,
      answer: est, tolerance: 0, unit: '%',
      explain: `【思路】「二四法则」是牌桌心算近似：翻牌圈后面还有转牌+河牌 2 张没发，用 ×4；转牌圈只剩河牌 1 张，用 ×2。<br>【计算】本题 outs = ${outs}，${street === 'flop' ? '翻牌圈（2 张牌未发）' : '转牌圈（1 张牌未发）'} → 法则估算 ${outs} × ${street === 'flop' ? 4 : 2} = <b>${est}%</b>（本题标准答案即此心算值）。<br>【精确公式对照】翻牌圈用<b>补集</b>思想：两张牌都不中的概率 = (47−${outs})/47 × (46−${outs})/46，胜率 = 1 − 上式 = <b>${exact.toFixed(1)}%</b>（注：翻牌后已知 5 张牌，未知牌是 47 张，不是 50 张——50 只是粗略近似）。转牌圈 = ${outs} ÷ 46 = <b>${exact.toFixed(1)}%</b>（已知 6 张牌，剩 46 张）。<br>【误差与边界】outs ≤ 8 时 ×4 很准（误差 1–2 个百分点）；outs 越大 ×4 越高估，因为它把「转牌来一张、河牌又来一张」的重复命中算了两次——例如 15 outs 法则给 60%，精确只有 54.1%，实战大听牌记得从 ×4 结果里减约 4–5 个百分点。`,
    };
  }

  /* =============== 模块 3：底池赔率 =============== */
  const POT_ANCHORS = [
    { r: 0.25, label: '1/4 底池' }, { r: 1 / 3, label: '1/3 底池' },
    { r: 0.5, label: '1/2 底池' }, { r: 2 / 3, label: '2/3 底池' },
    { r: 0.75, label: '3/4 底池' }, { r: 1, label: '1 倍底池' },
    { r: 1.5, label: '1.5 倍底池' }, { r: 2, label: '2 倍底池' },
  ];
  function requiredEquity(P, B) { return (B / (P + 2 * B)) * 100; }

  function genPotOddsQuestion() {
    const a = pick(POT_ANCHORS);
    const P = randInt(4, 40) * 25;
    const B = Math.max(5, Math.round((P * a.r) / 5) * 5);
    const req = requiredEquity(P, B);
    return {
      module: 'potodds', P, B,
      question: `底池 ${P}，对手下注 ${B}（约${a.label}）— 跟注所需胜率？`,
      answer: req, tolerance: 0.6, unit: '%',
      explain: `【思路】跟注就是花一笔钱买最终底池的一份所有权。长期不亏的条件：赢的时候净赚够多，才能覆盖输的时候的亏损。<br>【计算】本题底池 P = ${P}，对手下注 B = ${B}，你的跟注 C = ${B}：<br>· 赢时净赚：对手的注也归你（自己的本金退回不算净赚）→ 净赢 P + B = ${P} + ${B} = <b>${P + B}</b>；<br>· 输时净亏：亏掉你的跟注 <b>${B}</b>。<br>令 胜率×${P + B} − (1−胜率)×${B} = 0，化简得 保本胜率 = C ÷ (P + 2B) = ${B} ÷ (${P} + 2×${B}) = ${B} ÷ ${P + 2 * B} = <b>${req.toFixed(1)}%</b>。<br>【速记锚点】${a.label} 的标准保本线是 <b>${(100 * a.r / (100 + 200 * a.r) * 100).toFixed(1)}%</b>。全表背熟 3 秒出答案：1/3 池→20%，1/2 池→25%，2/3 池→28.6%，3/4 池→30%，满池→33.3%，1.5 倍池→37.5%，2 倍池→40%。<br>【最大坑】分母漏加自己的跟注（只写 P+${B}=${P + B}）。正确分母永远是「你跟注完成后的最终底池」P + 2B = ${P + 2 * B}。`,
    };
  }

  /* =============== 模块 4：综合决策（CALL / FOLD） =============== */
  function genDecisionQuestion() {
    for (let attempt = 0; attempt < 60; attempt++) {
      const kinds = Object.keys(SCENARIO_GENS);
      const kind = pick(kinds);
      const street = pick(['flop', 'turn']);
      const scen = SCENARIO_GENS[kind](makeCtx(), street);
      const est = scen.outs * (street === 'flop' ? 4 : 2);
      const exact = exactEquity(scen.outs, street);
      const a = pick(POT_ANCHORS);
      const P = randInt(4, 40) * 25;
      const B = Math.max(5, Math.round((P * a.r) / 5) * 5);
      const req = requiredEquity(P, B);
      /* 法则估算与精确胜率都须与所需胜率相差 ≥4 个百分点，且方向一致，杜绝边界翻转题 */
      if (Math.abs(est - req) < 4 || Math.abs(exact - req) < 4) continue;
      if ((est > req) !== (exact > req)) continue;
      const call = est > req;
      return {
        module: 'decision', scen, P, B, street, est, req,
        question: `底池 ${P}，对手下注 ${B} · ${street === 'flop' ? '翻牌' : '转牌'}圈 — 纯赔率角度，跟注还是弃牌？`,
        answer: call ? 'CALL' : 'FOLD', tolerance: 0, unit: '',
        explain: `【第一步：算所需胜率】你跟注 ${B}，跟注后的最终底池 = 原底池 ${P} + 对手下注 ${B} + 你的跟注 ${B} = ${P + 2 * B} → 所需胜率 = ${B} ÷ ${P + 2 * B} = <b>${req.toFixed(1)}%</b>。<br>【第二步：估你的胜率】你是${KIND_INFO[kind].name}，有 ${scen.outs} outs。二四法则估算：${scen.outs} × ${street === 'flop' ? 4 : 2} = <b>${est}%</b>（用精确补集公式算为 ${exact.toFixed(1)}%，两者都比所需胜率高/低 4 个百分点以上，结论不会翻转）。<br>【第三步：比较下结论】你的胜率 ${est}% ${call ? '&gt;' : '&lt;'} 所需胜率 ${req.toFixed(1)}% → 纯赔率角度选 <b>${call ? 'CALL（跟注正 EV）' : 'FOLD（跟注负 EV）'}</b>。<br>【实战边界】本题严格限定「纯赔率」：没算未来多赢的隐含赔率（能适当放宽跟注），也没算脏 Outs 与多人底池风险（该收紧）。决策时先过纯赔率这一关，再看修正项。`,
      };

    }
    return genDecisionQuestion();
  }

  /* =============== 模块 5：数字敏感度 =============== */
  const ODDS_TABLE = [
    { odds: '5 : 1', pct: 16.7 }, { odds: '4 : 1', pct: 20 }, { odds: '3 : 1', pct: 25 },
    { odds: '2 : 1', pct: 33.3 }, { odds: '3 : 2', pct: 40 }, { odds: '1 : 1', pct: 50 },
  ];
  const FRAC_TABLE = [
    { f: '1/2', pct: 50 }, { f: '1/3', pct: 33.3 }, { f: '2/3', pct: 66.7 },
    { f: '1/4', pct: 25 }, { f: '3/4', pct: 75 }, { f: '1/5', pct: 20 },
    { f: '2/5', pct: 40 }, { f: '3/5', pct: 60 }, { f: '4/5', pct: 80 },
    { f: '1/6', pct: 16.7 }, { f: '5/6', pct: 83.3 }, { f: '3/8', pct: 37.5 },
    { f: '5/8', pct: 62.5 }, { f: '7/8', pct: 87.5 }, { f: '1/8', pct: 12.5 },
  ];
  function genNumberSenseQuestion() {
    const t = pick(['odds', 'frac', 'mult']);
    if (t === 'odds') {
      const o = pick(ODDS_TABLE);
      return {
        module: 'numbers',
        question: `底池赔率 ${o.odds}（赢 ${o.odds.split(':')[0].trim()} 份，投入 ${o.odds.split(':')[1].trim()} 份）— 保本所需胜率？`,
        answer: o.pct, tolerance: 0.6, unit: '%',
        explain: `【思路】赔率写成 a:b 意思是「押 b 赢 a」：押 b 份本金，赢了净拿 a 份利润。把它还原成「一共几份钱分输赢」最直观。<br>【计算】把 1 次对决看成总赌注 ${Number(o.odds.split(':')[0].trim()) + Number(o.odds.split(':')[1].trim())} 份（赢家赢走的 + 输家输掉的）。保本时你的投入占比 = ${o.odds.split(':')[1].trim()} ÷ (${o.odds.split(':')[0].trim()}+${o.odds.split(':')[1].trim()}) = ${o.odds.split(':')[1].trim()}÷${Number(o.odds.split(':')[0].trim()) + Number(o.odds.split(':')[1].trim())} = <b>${o.pct}%</b>。公式：a:b → 所需胜率 = b ÷ (a + b)。<br>【速记锚点】5:1→16.7%、4:1→20%、3:1→25%、2:1→33.3%、3:2→40%、1:1→50%。赔率比值越大（对手给你的回报越丰厚），你需要的胜率越低。`,
      };
    }
    if (t === 'frac') {
      const f = pick(FRAC_TABLE);
      return {
        module: 'numbers',
        question: `分数速转：${f.f} = 多少 %？`,
        answer: f.pct, tolerance: 0.6, unit: '%',
        explain: (() => { const fStr = f.f, pctVal = f.pct; const tips = { '3/8': '拆解技巧：3/8 = 3 × (1/8)，先背 1/8 = 12.5%，再算 3 × 12.5% = 37.5%。', '5/8': '拆解技巧：5/8 = 1 − 3/8 = 100% − 37.5% = 62.5%。', '7/8': '拆解技巧：7/8 = 1 − 1/8 = 100% − 12.5% = 87.5%。', '5/6': '拆解技巧：5/6 = 1 − 1/6 = 100% − 16.7% = 83.3%。' }; return `【思路】分数转百分数 = 分子 × 100 ÷ 分母，心算不靠硬除，靠「背 5 个基础锚点 + 加减组合」。<br>【计算】${f.f} = ${f.f.split('/')[0]} ÷ ${f.f.split('/')[1]} = ${(pctVal / 100)}，乘 100 得 <b>${pctVal}%</b>。${tips[fStr] || '本题属于基础锚点本身。'}<br>【五个必背锚点】1/3≈33.3%、1/4=25%、1/5=20%、1/6≈16.7%、1/8=12.5%——2/3、3/4、3/8、5/8、7/8 全都能从这五个推出来。`; })(),
      };
    }
    const n = randInt(2, 21);
    const m = pick([2, 4]);
    return {
      module: 'numbers',
      question: `快算：${n} × ${m} = ？`,
      answer: n * m, tolerance: 0, unit: '',
      explain: `【思路】二四法则在牌桌上最后都要落到 ×2 或 ×4，这两步乘法要练成肌肉记忆。<br>【计算】${n} × ${m} = <b>${n * m}</b>。${m === 4 ? `心算拆解：×4 = 翻倍再翻倍——${n} 翻倍是 ${n * 2}，再翻一倍就是 ${n * 4}。` : `心算拆解：×2 就是直接翻倍，${n} 翻倍即 ${n * 2}。`}<br>【实战对应】若这题来自听牌心算：你有 ${n} outs，在${m === 4 ? '翻牌圈到河牌' : '转牌圈到河牌'}的胜率大约就是 ${n * m}%。`,
    };
  }

  /* =============== 模块 6：有效 Outs（脏牌修正） =============== */
  function genDirtyOutsQuestion() {
    /* 同样过反向校验：生成的底场景必须纯洁（outs 与穷举一致） */
    for (let attempt = 0; attempt < 300; attempt++) {
      const q = genDirtyOutsRaw();
      if (scenarioClean(q.scen)) return q;
    }
    throw new Error('dirty scenario exhausted');
  }
  function genDirtyOutsRaw() {
    const t = pick(['oesdFlush', 'gutFlush', 'overHold', 'setHold']);
    const ctx = makeCtx();
    if (t === 'oesdFlush' || t === 'gutFlush') {
      const s = randInt(0, 3);
      const nonS = [0, 1, 2, 3].filter(x => x !== s);
      let sA = pick(nonS), sB = pick(nonS);
      if (sA === sB) sB = nonS[(nonS.indexOf(sA) + 1) % nonS.length];
      let hero, board, needRanks, total, baseName;
      if (t === 'oesdFlush') {
        const x = randInt(3, 10);
        hero = [take(ctx, x, sA), take(ctx, x + 1, sB)];
        board = [take(ctx, x + 2, s), take(ctx, x + 3, s)];
        const freeR = RANKS.filter(r => r < x - 1 || r > x + 4);
        board.push(take(ctx, pick(freeR), pick(nonS)));
        needRanks = [x - 1, x + 4]; total = 8; baseName = '两头顺听';
      } else {
        const x = randInt(2, 10);
        const ranks4 = shuffle([x, x + 1, x + 3, x + 4]);
        hero = [take(ctx, ranks4[0], sA), take(ctx, ranks4[1], sB)];
        board = [take(ctx, ranks4[2], s), take(ctx, ranks4[3], s)];
        const freeR = RANKS.filter(r => r < x || r > x + 4);
        board.push(take(ctx, pick(freeR), pick(nonS)));
        needRanks = [x + 2]; total = 4; baseName = '卡顺听牌';
      }
      const dirty = needRanks.length; /* 每个需要 rank 的同花色那张都被污染 */
      const clean = total - dirty;
      const scen = { kind: t === 'oesdFlush' ? 'oesd' : 'gut', hero, board, street: 'flop', outs: total, needRanks, threat: { type: 'flush', suit: s } };
      return {
        module: 'dirty', scen,
        question: `${baseName} · 但牌面有两张 ${SUITS[s]}，对手很可能在追同花——你的干净 outs 还剩多少？`,
        answer: clean, tolerance: 0, unit: 'outs',
        explain: `【思路】「名义 outs」是让你成顺的牌，「干净 outs」是你成顺后依然领先的牌。对手在追同花时，那些让你成顺、却同时送对手成同花的牌就是<b>脏 Outs</b>——牌来了你高兴，一看牌面傻眼。<br>【计算】① 名义顺子 outs 共 ${total} 张；② 其中属于对手听牌花色 ${SUITS[s]} 的有 ${dirty} 张：${needRanks.map(r => rankLabel(r) + SUITS[s]).join('、')}——对手手牌 2 张${SUITS[s]}，再加公共牌已有的 ${SUITS[s]}，这类牌一发出来对手即成同花（同花＞顺子）；③ 干净 outs = ${total} − ${dirty} = <b>${clean} outs</b>。<br>【实战折中】本题按「对手锁定在追同花」的最保守口径全额扣除。实战中若你只认为对手有 50% 概率在听同花，可以按「全额干净 outs + 脏 outs × 50%」折算（即约 ${clean + dirty * 0.5} 张）。`,
      };
    }
    if (t === 'overHold') {
      const scen = genOver(ctx, 'flop');
      const blocked = pick([true, false]);
      if (blocked) {
        const hr = pick(scen.hero).r;
        scen.threat = { type: 'hold' };
        return {
          module: 'dirty', scen,
          question: `双高张 · 对手范围锁定含一张 ${rankLabel(hr)}——你的有效 outs？`,
          answer: 5, tolerance: 0, unit: 'outs',
          explain: `【思路】Blocker（阻断牌）效应：一张牌如果已经在对手手里，它就不在牌堆里，也就不是你的补牌。<br>【计算】你的两张高牌原本各剩 3 张补牌，合计 6。题干明确「对手范围锁定含一张 ${rankLabel(hr)}」→ ${rankLabel(hr)} 从剩 3 张变成剩 2 张，另一张高牌没被撞，仍剩 3 张 → 2 + 3 = <b>5 outs</b>。<br>【边界】Blocker 修正要求对手<b>确实占着</b>这张牌（范围锁定）；如果只是你怀疑他有，直接砍理论 outs 会低估自己的胜率。`,
        };
      }
      scen.threat = { type: 'none' };
      return {
        module: 'dirty', scen,
        question: `双高张 · 对手是中小对子风格，不占你的高牌——outs 用打折吗？是多少？`,
        answer: 6, tolerance: 0, unit: 'outs',
        explain: `【思路】这一题专练「什么时候不该打折」：outs 修正必须有对手占牌的具体理由，不能凭感觉乱扣。<br>【计算】两张高牌在剩余牌堆里各剩 4 − 1 = 3 张；题干说明对手是中小对子风格、不占你的高牌 → 没有 Blocker 占用，3 + 3 = <b>6 outs</b>。<br>【补充提醒】「不占你的高牌」只说明你不掉 Blocker，不代表对手打不过你：他手里的小对子当前就领先你的两张高牌，你的 6 outs 是「击中顶对反超」的补牌。`,
      };
    }
    /* setHold */
    const scen = genSet(ctx, 'flop');
    const blocked = pick([true, false]);
    const p = scen.hero[0].r;
    if (blocked) {
      scen.threat = { type: 'hold' };
      return {
        module: 'dirty', scen,
        question: `口袋对买三条 · 对手范围锁定含一张 ${rankLabel(p)}——你的有效 outs？`,
        answer: 1, tolerance: 0, unit: 'outs',
        explain: `【思路】口袋对买暗三基础只有 2 张补牌；对手若锁定握着 1 张同点数牌，补牌名额再次被压缩。<br>【计算】整副 4 张 − 你手里 2 张 − 对手手里 1 张 = <b>1 张</b>剩余的 ${rankLabel(p)}（俗称「绝张」）。<br>【实战含义】只剩 1 个 outs 时，单张牌命中率仅 1/46 ≈ 2.2%，翻牌到河牌两张牌合计也只有约 4.3%，绝大多数下注尺度下都不值得直接追。`,
      };
    }
    scen.threat = { type: 'none' };
    return {
      module: 'dirty', scen,
      question: `口袋对买三条 · 对手不占你的对子牌——outs 是多少？`,
      answer: 2, tolerance: 0, unit: 'outs',
        explain: `【思路】题目说明对手不占你的对子点数，因此无需做 Blocker 扣减。<br>【计算】整副 4 张 − 你手里 2 张 ${rankLabel(p)} = <b>2 outs</b>。<br>【口径提醒】这 2 outs 专指「翻成暗三」的直接补牌。口袋对没中三条时还可能击中两对或葫芦（多街慢慢实现），所以「买暗三的 2 outs」不等于这手牌对抗随机牌的全部胜率。`,
    };
  }

  /* =============== 模块 7：对决胜率锚点 =============== */
  /* 锚点经 Monte Carlo（80,000 次抽样）反向校验修正；题面给 ±2% 容差覆盖花色差异 */
  const MATCHUPS = [
    { a: 'AA', b: 'KK', lead: 82, spot: 'preflop', note: '高对 vs 低对：KK 主要靠击中 K 翻成三条反超，而 AA 还多出暗 A 等出路' },
    { a: 'QQ', b: 'AKo', lead: 57, spot: 'preflop', note: '对子 vs 两高张（经典抛硬币）：AKo 击中 A 或 K 一对即可反超，另有后门顺/花' },
    { a: 'QQ', b: 'AKs', lead: 54, spot: 'preflop', note: '对子 vs 同花两高：同花给 AK 多约 3% 的同花出路，硬币更偏向 AKs' },
    { a: 'QQ', b: 'K7o', lead: 72, spot: 'preflop', note: '对子 vs 一高一废：K7o 的 K 一旦成对就直接压过 QQ，但它的 Q 是废牌帮不上忙，胜率主要靠中 K、两对和后门同花/顺子' },
    { a: 'AKo', b: '72o', lead: 68, spot: 'preflop', note: '两高 vs 两低：AKo 两张牌点数全压 72o，72o 只有中两对/三条/连张牌面才能翻身（实测约 67.6%）' },
    { a: 'AKo', b: 'AQo', lead: 74, spot: 'preflop', note: '主导 vs 被主导：双方共享 A，AQo 基本不能指望靠中 A 获胜，只能靠中 Q 或后门牌型' },
    { a: 'AA', b: '7♠6♠', lead: 78, spot: 'preflop', note: '高对 vs 同花连张：AA 压死小牌点数，但 76s 有同花和两头顺的持续反超通道（约 22%）' },
    { a: '同花听', b: '顶对', lead: 36, spot: 'flop', note: '纯同花听（9 outs、无对子）对顶对：法则 9×4=36%，模拟在 35–39% 之间浮动' },
    { a: '两头顺听', b: '顶对', lead: 32, spot: 'flop', note: '纯两头顺听（8 outs、无对子）对顶对：法则 8×4=32%，模拟约 33%' },
    { a: '15 outs 组合听', b: '顶对', lead: 55, spot: 'flop', note: '同花+两头顺 15 outs 组合听对顶对：实测约 55–58%，翻牌圈听牌反而领先顶对' },
  ];
  function genMatchupQuestion() {
    const m = pick(MATCHUPS);
    const askLead = pick([true, false]);
    const pct = askLead ? m.lead : 100 - m.lead;
    const who = askLead ? m.a : m.b;
    return {
      module: 'matchups',
      question: `${m.spot === 'preflop' ? '翻前全下' : '翻牌圈'}：${m.a} vs ${m.b} —— ${who} 的胜率约多少 %？`,
      answer: pct, tolerance: 2, unit: '%',
      explain: `【题型说明】特定对阵胜率（如 AA vs KK）没有手算公式，靠记住高频锚点再按花色/踢脚微调（±2% 容差就是为此留的误差带）。<br>【本题计算】已知 ${m.a} ≈ ${m.lead}%，两人合计（不计平局或已分摊平局）≈ 100% → ${m.b} ≈ 100% − ${m.lead}% = ${100 - m.lead}%。本题问的是 <b>${who}</b>，所以答案填 <b>${pct}%</b>。<br>【牌理原因】${m.note}。<br>【锚点记忆表（建议只背这几组）】① 高对打低对：AA vs KK ≈ 82/18（口诀「八二开」）；② 抛硬币家族：QQ vs AKo ≈ 57/43、QQ vs AKs ≈ 54/46（同花多给 3%，记「同花减 3」）；③ 压制与被压：共享 A 的 AK vs AQ ≈ 74/26；④ 翻牌后纯听牌 vs 顶对：9 outs→36%、8 outs→32%、15 outs 组合听→55%。`,
    };
  }

  /* =============== 模块 8：组合计数与 Blocker =============== */
  function comb2(n) { return n < 2 ? 0 : (n * (n - 1)) / 2; }
  const RANGE_SETS = [
    { label: '{AA, AK}', total: 22, pairPart: 6 },
    { label: '{AA, KK}', total: 12, pairPart: 12 },
    { label: '{AA, KK, AK}', total: 28, pairPart: 12 },
    { label: '{AA, KK, QQ}', total: 18, pairPart: 18 },
    { label: '{AA, AK, AQ}', total: 38, pairPart: 6 },
    { label: '{QQ+, AK}', total: 34, pairPart: 18 },
    { label: '{AA, AKs}', total: 10, pairPart: 6 },
  ];
  function genCombosQuestion() {
    const t = pick(['pairFree', 'nonpairFree', 'suitedFree', 'pairBlock', 'nonpairBlock', 'rangeCount', 'rangePct']);
    const highs = shuffle([14, 13, 12, 11]);
    if (t === 'pairFree') {
      const r = highs[0];
      return { module: 'combos', question: `不限花色：${rankLabel(r)}${rankLabel(r)} 一共有几种组合？`, answer: 6, tolerance: 0, unit: '种', explain: `【思路】对子要求两张同点数不同花色，从 4 张 ${rankLabel(r)} 里挑 2 张，且先后顺序不算新组合（A♠A♥ 和 A♥A♠ 是同一手牌）——这是「组合 C」与「排列 A」的本质区别。<br>【计算】组合公式 C(n,k) = n! / (k!(n−k)!)，代入 C(4,2) = (4 × 3) ÷ (2 × 1) = <b>6 种</b>。排列不去重会是 4×3=12，所以组合要除以 2! = 2 消掉重复顺序。全部列出来：♠♥、♠♦、♠♣、♥♦、♥♣、♦♣。<br>【速记】任何口袋对都是 <b>6</b> 种；被你自己拿掉 1 张后剩 3 张 → C(3,2)=3 种；剩 2 张 → C(2,2)=1 种。` };
    }
    if (t === 'nonpairFree') {
      return { module: 'combos', question: `不限花色：${rankLabel(highs[0])}${rankLabel(highs[1])} 一共有几种组合？`, answer: 16, tolerance: 0, unit: '种', explain: `【思路】两张牌点数不同，各选各的花色互不冲突，用乘法原理。<br>【计算】${rankLabel(highs[0])} 有 4 种花色可选，${rankLabel(highs[1])} 也有 4 种花色可选 → 4 × 4 = <b>16 种</b>。为什么不像对子那样除以 2？因为我们可以固定「第一张必须是 ${rankLabel(highs[0])}、第二张是 ${rankLabel(highs[1])}」这个身份顺序，本来就没有排列重复。<br>【组成拆解】16 种 = 同花 4 种（AKs）+ 非同花 12 种（AKo）。记「16 = 4 + 12」可同时推出非对子、同花、非同花三个答案。` };
    }
    if (t === 'suitedFree') {
      return { module: 'combos', question: `${rankLabel(highs[0])}${rankLabel(highs[1])}s（同花）有几种组合？`, answer: 4, tolerance: 0, unit: '种', explain: `【思路】标记 s（suited）限定两张牌必须<b>同一花色</b>。整副牌一共只有 4 个花色，每个花色恰好能配出 1 种组合。<br>【计算】${rankLabel(highs[0])}${rankLabel(highs[1])}s = ${rankLabel(highs[0])}♠${rankLabel(highs[1])}♠、${rankLabel(highs[0])}♥${rankLabel(highs[1])}♥、${rankLabel(highs[0])}♦${rankLabel(highs[1])}♦、${rankLabel(highs[0])}♣${rankLabel(highs[1])}♣ → 共 <b>4 种</b>。<br>【范围读法坑】对手范围写「AKs」是 4 种组合，写「AK」没标字母默认包含同花+非同花共 16 种。算范围时看错这个字母，组合数会差 4 倍。` };
    }
    const ctx = makeCtx();
    if (t === 'pairBlock') {
      const r = highs[0];
      const nSeen = pick([1, 2]);
      let hero;
      if (nSeen === 1) {
        const s1 = randInt(0, 3), r2 = highs[1];
        hero = [take(ctx, r, s1), take(ctx, r2, randInt(0, 3))];
      } else {
        let s1 = randInt(0, 3), s2 = randInt(0, 3);
        if (s1 === s2) s2 = (s2 + 1) % 4;
        hero = [take(ctx, r, s1), take(ctx, r, s2)];
      }
      const ans = comb2(4 - nSeen);
      return {
        module: 'combos', scen: { hero, board: [] }, check: { type: 'pairBlock', seen: nSeen },
        question: `你手持 ${cardLabel(hero[0])} ${cardLabel(hero[1])} —— 对手的 ${rankLabel(r)}${rankLabel(r)} 还剩几种组合？`,
        answer: ans, tolerance: 0, unit: '种',
        explain: `【思路】Blocker（阻断牌）的核心逻辑：在你手里的牌，对手绝对拿不到，所以你每拿一张对手的关键牌，对手的组合数都会非线性地缩水。<br>【计算】你手里有 ${nSeen} 张 ${rankLabel(r)}，牌堆里剩下 ${4 - nSeen} 张给对手配对子 → C(${4 - nSeen},2) = ${4 - nSeen}×${4 - nSeen - 1}÷2 = <b>${ans} 种</b>。<br>【非线性直觉】${nSeen === 1 ? '你只拿 1 张，对手对子组合从 6 掉到 3（直接减半）——因为 6 种组合里凡带这张牌的全被划掉了，而 6 种里只有 3 种不含它' : '你自己拿了口袋对（2 张），对手同点数对子只剩 C(2,2)=1 种组合（比如你拿 AA，对手想拿 AA 只剩唯一一组未被你占的花色组合）'}。<br>【实战应用】手持一张 A 做 3-Bet 诈唬：对手 AA 组合减半、AK 组合从 16 降到 12，总价值牌变少，你的诈唬通过率提高。`,
      };
    }
    if (t === 'nonpairBlock') {
      const A = highs[0], B = highs[1];
      const seenA = pick([0, 1]), seenB = seenA ? pick([0, 1]) : 1;
      const hero = [];
      if (seenA) hero.push(take(ctx, A, randInt(0, 3)));
      if (seenB) hero.push(take(ctx, B, randInt(0, 3)));
      if (hero.length === 1) hero.push(take(ctx, highs[2], randInt(0, 3)));
      const ans = (4 - seenA) * (4 - seenB);
      return {
        module: 'combos', scen: { hero, board: [] }, check: { type: 'nonpairBlock', seenA, seenB },
        question: `你手持 ${cardLabel(hero[0])} ${cardLabel(hero[1])} —— 对手的 ${rankLabel(A)}${rankLabel(B)}（不限花色）还剩几种组合？`,
        answer: ans, tolerance: 0, unit: '种',
        explain: `【思路】非对子两张牌点数不同，各自的可选张数直接相乘（乘法原理）。题目注明「不限花色」，所以不用剔除同花色组合。<br>【计算】你的两张手牌是 ${cardLabel(hero[0])}、${cardLabel(hero[1])}，其中占了 ${seenA} 张 ${rankLabel(A)}、${seenB} 张 ${rankLabel(B)}。<br>· 对手可用的 ${rankLabel(A)}：4 − ${seenA} = ${4 - seenA} 张；<br>· 对手可用的 ${rankLabel(B)}：4 − ${seenB} = ${4 - seenB} 张；<br>· 组合数 = ${4 - seenA} × ${4 - seenB} = <b>${ans} 种</b>。<br>【速记】非对子 (4−a)×(4−b)，对子 C(4−a,2)。比如你只拿一张 A（seenA=1, seenB=0），对手 AK 组合 = 3×4 = 12 种。`,
      };
    }
    const rs = pick(RANGE_SETS);
    if (t === 'rangeCount') {
      return {
        module: 'combos', check: { type: 'range', rs },
        question: `对手范围 ${rs.label}（无任何 blocker）—— 一共多少种组合？`,
        answer: rs.total, tolerance: 0, unit: '种',
        explain: (() => { const clean = rs.label.replace(/[{}]/g, ''); const cnt = t => t.endsWith('s') ? 4 : ((t.length === 2 && t[0] === t[1]) ? 6 : (t === 'QQ+' ? 18 : 16)); const detail = clean === 'QQ+, AK' ? 'QQ+（QQ/KK/AA 三档对子）= 3×6 = 18 种，AK（未标 s，含同花+非同花）= 16 种' : clean.split(', ').map(t => t + ' ' + cnt(t) + ' 种').join(' + '); return `【思路】范围计数 = 把范围拆成基本单元逐项数，再用加法相加。三条基础规则：<b>对子 6 种、非对子 16 种、带 s 的纯同花 4 种</b>；区间写法（如 QQ+）先展开成具体牌。<br>【本题逐项拆解】${detail} → 合计 <b>${rs.total} 种</b>。<br>【公式复核】对子 C(4,2)=6，非对子 4×4=16，同花 4 个花色各一=4。做题先扫两点：有没有字母 s、是不是区间写法（如 QQ+）。`; })(),
      };
    }
    const pct = (rs.pairPart / rs.total) * 100;
    return {
      module: 'combos', check: { type: 'rangePct', rs },
      question: `对手范围 ${rs.label} —— 其中对子组合占整个范围的多少 %？`,
      answer: pct, tolerance: 0.6, unit: '%',
      explain: `【思路】范围占比必须用「组合数」加权，不能用「手牌名称数」——因为 AA 只占 6 种组合，AK 却占 16 种，同样写一个名字，真实出现频率差近 3 倍。<br>【计算】① 分子：范围里对子组合数 = ${rs.pairPart} 种；② 分母：整个范围总组合数 = ${rs.total} 种；③ 占比 = ${rs.pairPart} ÷ ${rs.total} = ${(rs.pairPart / rs.total).toFixed(4)} → ×100 得 <b>${pct.toFixed(1)}%</b>（容差 ±0.6% 允许用四舍五入值）。<br>【实战读牌意义】对子占比高（如全是对子+少量诈唬）→ 对手范围在干燥低牌面更硬、更容易有暗三；对子占比低（大量非同花空气+听牌）→ 对手范围更依赖买牌，连续开火或施压容易打走。`,
    };
  }

  /* =============== 模块 9：EV 与隐含赔率 =============== */
  const IMPLIED_PRESETS = [[10, 20], [10, 50], [15, 30], [15, 60], [20, 50], [20, 100], [25, 50], [25, 100]];
  function genEvQuestion() {
    const t = pick(['ev', 'implied']);
    if (t === 'ev') {
      const eqPct = pick([20, 25, 30, 33, 36, 40, 50]);
      const P = pick([100, 200, 300, 400, 500]);
      const B = pick([50, 100, 150, 200]);
      const ev = (eqPct / 100) * (P + B) - (1 - eqPct / 100) * B;
      return {
        module: 'ev', P, B, eqPct, kind: 'ev',
        question: `底池 ${P}，对手全下 ${B}，你的胜率 ${eqPct}% —— 跟注的 EV 是多少？`,
        answer: Math.round(ev), tolerance: 1, unit: '',
        explain: `【思路】跟注 EV = 「相比直接弃牌，这一次跟注长期平均多赚（或多亏）多少钱」。以前已投入底池的筹码是沉没成本，与现在的选择无关。<br>【计算】你投入跟注 C = ${B}（对手全下 ${B} 进底池 ${P}）：<br>· 赢（概率 ${eqPct}%）：净赚底池加对手下注 = ${P}+${B} = ${P + B}（你自己的跟注退回，不算赚）；<br>· 输（概率 ${100 - eqPct}%）：净亏你的跟注 ${B}。<br>代入公式 EV = p×赢净收益 − (1−p)×输净损失 = ${eqPct / 100}×${P + B} − ${(100 - eqPct) / 100}×${B} = ${(eqPct / 100 * (P + B)).toFixed(1)} − ${((100 - eqPct) / 100 * B).toFixed(1)} = <b>${ev >= 0 ? '+' : ''}${ev.toFixed(0)}</b>。<br>【交叉验算（用所需胜率复核方向）】保本胜率 = 跟注÷最终底池 = ${B}÷${P + 2 * B} = ${(B / (P + 2 * B) * 100).toFixed(1)}%。你的胜率 ${eqPct}% 明显${eqPct / 100 > B / (P + 2 * B) ? '高于' : '低于'}保本线，与 EV 的正负号完全对应。<br>【最大坑】把赢的收益写成 ${P + 2 * B}（把自己的跟注也算进盈利），会系统性高估 EV。`,
      };
    }
    for (let i = 0; i < 60; i++) {
      const [eqPct, B] = pick(IMPLIED_PRESETS);
      const eq = eqPct / 100;
      const needFinalPot = B / eq; // 保本所需的最终底池（含你自己的跟注）：C ÷ eq
      const X = pick([50, 100, 150, 200]);
      const P = needFinalPot - 2 * B - X; // F = P + B(对手) + B(你跟注) + X(未来) = needFinalPot
      if (P < 50) continue;
      const reqPct = requiredEquity(P, B);
      const evAtX = eq * (P + B + X) - (1 - eq) * B;
      if (!(reqPct > eqPct) || Math.abs(evAtX) > 1e-6) continue;
      return {
        module: 'ev', P, B, eqPct, kind: 'implied',
        question: `底池 ${P}，对手下注 ${B}，你听牌胜率约 ${eqPct}% —— 直接赔率不够。保本需要在后面几条街从对手那里再赢多少？`,
        answer: X, tolerance: 0, unit: '',
        explain: `【思路】直接赔率不够时，算「后面几条街还得从对手身上多赢多少钱 X 才够本」。用<b>最终底池法</b>最稳，不容易漏掉自己的跟注。<br>【计算】① 保本要求最终底池达到 F = 你的跟注 ÷ 胜率 = ${B} ÷ ${eqPct / 100} = <b>${needFinalPot}</b>（逻辑：你投入 ${B} 去赢一个概率为 ${eqPct / 100} 的池子，要回本池子就得是投入的 1/${eqPct / 100} 倍）；<br>② 不算未来 X，你完成这次跟注后的最终底池只有：原底池 ${P} + 对手下注 ${B} + 你的跟注 ${B} = <b>${P + 2 * B}</b>；<br>③ 隐含缺口 X = 所需最终底池 − 当前最终底池 = ${needFinalPot} − ${P + 2 * B} = <b>${X}</b>。<br>【代入验算 EV】未来真再赢 ${X} 时：你赢的概率 ${eqPct / 100}，赢时净赚原底池+对手注+未来 = ${P}+${B}+${X} = ${P + B + X}；输的概率 ${1 - eq}，亏 ${B}。EV = ${eq}×${P + B + X} − ${1 - eq}×${B} = ${(eq * (P + B + X)).toFixed(2)} − ${((1 - eq) * B).toFixed(2)} = <b>0</b> ✓ 完美保本。<br>【两个高频错误】① 分母用 P+B 而漏了自己的跟注，把缺口多算了一个 ${B}；② 把 X 当成稳赚——隐含收益的前提是「你补成牌后对手还愿意继续付钱」，对手一旦也弃牌，隐含赔率就落空（所以隐含赔率要打折看，不要按理论满额算）。`,
      };
    }
    return genEvQuestion();
  }

  /* =============== 模块 10：防线数学（MDF 与诈唬） =============== */
  const DEF_ANCHORS = [1 / 3, 0.5, 0.75, 1, 1.5, 2];
  function genDefenseQuestion() {
    const t = pick(['mdf', 'bluff', 'polar']);
    const r = pick(DEF_ANCHORS);
    const P = randInt(2, 20) * 50;
    const B = Math.max(25, Math.round(P * r / 25) * 25);
    if (t === 'mdf') {
      const ans = (P / (P + B)) * 100;
      return {
        module: 'defense', P, B, kind: 'mdf',
        question: `底池 ${P}，对手下注 ${B} —— 你的最低防守频率（MDF）是多少 %？`,
        answer: ans, tolerance: 0.6, unit: '%',
        explain: `【思路】MDF（Minimum Defense Frequency，最低防守频率）回答：面对下注，你最少要继续多少比例的范围，才能让对手「拿纯空气诈唬」赚不到钱？<br>【计算】对手空气下注 ${B} 偷 ${P} 底池：你弃牌他就白赚 ${P}；你防守（跟注/加注）他这枪就失败。设你的防守频率为 d，对手空气诈唬的期望收益 = (1−d)×${P} − d×${B}（保守模型：被跟注则空气全输 B）。令对手无利可图：(1−d)×${P} − d×${B} ≤ 0 → ${P} − (${P}+${B})·d ≤ 0 → d ≥ ${P}÷(${P}+${B}) = ${P}÷${P + B} = <b>${ans.toFixed(1)}%</b>。<br>【互补关系】同一组数字下，对手纯诈唬保本所需的弃牌率是 ${B}÷(${P}+${B}) = ${(B / (P + B) * 100).toFixed(1)}%，正好 = 100% − MDF，两者天生互补。<br>【实战修正】MDF 假设对手空气被跟注后 0 胜率（不考虑后门、位置、后续街能力），是简化基准。对手是疯狂诈唬机时，偏离 MDF 多弃牌就是剥削（Exploitative Play）。`,
      };
    }
    if (t === 'bluff') {
      const ans = (B / (P + B)) * 100;
      return {
        module: 'defense', P, B, kind: 'bluff',
        question: `你下注 ${B} 入 ${P} 底池（纯诈唬）—— 需要对手弃牌率至少多少 % 才保本？`,
        answer: ans, tolerance: 0.6, unit: '%',
        explain: `【思路】纯诈唬是二元赌局：对手弃牌你赢底池 P，对手跟注你输掉这次下注 B。设需要的弃牌率为 f，列保本方程即可。<br>【计算】EV(诈唬) = f×${P} + (1−f)×(−${B}) = 0 → ${P}f − ${B} + ${B}f = 0 → (${P}+${B})f = ${B} → f = ${B}÷(${P}+${B}) = <b>${ans.toFixed(1)}%</b>。<br>【与底池赔率区分】对手下注 ${B} 入 ${P} 时，「你跟注需要的胜率」是 ${B}÷(${P}+2${B})（分母多了你的跟注），而「你下注 ${B} 诈唬需要的对手弃牌率」是 ${B}÷(${P}+${B})（没人再加注）。这两个公式差一个 B，最容易记串！<br>【互补速记】同一尺寸下，对手防守到 MDF = ${(P / (P + B) * 100).toFixed(1)}%（不弃牌），对手需要弃牌率 = ${ans.toFixed(1)}%，相加正好 100%。`,
      };
    }
    const ans = (B / (P + 2 * B)) * 100;
    return {
      module: 'defense', P, B, kind: 'polar',
      question: `河牌你下注 ${B} 入 ${P} 底池（极化范围：不是坚果就是空气）—— 诈唬应占你下注范围的多少 %？`,
      answer: ans, tolerance: 0.6, unit: '%',
        explain: `【思路】极化下注（不是价值就是空气）要在河牌让对手的「抓诈牌」抓与不抓收益一样：抓到你的诈唬就赚大池，撞上你的价值牌就亏跟注。<br>【计算】对手跟注 ${B}：抓到诈唬时净赚底池加你的下注 = ${P}+${B} = ${P + B}，撞上价值时亏 ${B}。设你下注范围中诈唬占比为 α：<br>对手抓诈 EV = α×${P + B} − (1−α)×${B} = 0 → α(${P}+2${B}) = ${B} → α = ${B}÷(${P}+2×${B}) = ${B}÷${P + 2 * B} = <b>${ans.toFixed(1)}%</b>。<br>【比例口径别混】本题问「占下注范围的比例」：α = 诈唬 ÷ (价值+诈唬)；如果你把 α 换算成「价值:诈唬」的比值，价值:诈唬 = (1−α):α = <b>${P + B} : ${B}</b>（即每 ${P + B} 份价值配 ${B} 份诈唬）。满池下注 P=B 时 α=33.3%，对应经典「价值:诈唬 = 2:1」。<br>【为什么满池是 33.3% 而半池是 25%】你下得越大，对手抓诈需要的赔率越差（所需胜率越高），你需要的诈唬掩护反而可以按比例调整——记住公式 α = B÷(P+2B) 就不会混。`,
    };
  }

  /* =============== 模块 11：范围胜率（equity vs range） =============== */
  /* 锚点经程序筛选分类牌池 Monte Carlo 实测校准（代表干燥/两花色翻牌面），
     作为「加权平均」训练的给定输入：考的是 Σ(占比×胜率)，非背诵单局数值。 */
  const RANGE_EQ = {
    toppair:  { label: '顶对好踢脚', vs: [['暗三(对手三条)', 2], ['更弱成牌(弱顶对/中对)', 82], ['同花听牌', 61], ['空气(无对无听)', 95]] },
    overpair: { label: '超对',       vs: [['暗三(对手三条)', 9], ['顶对', 80], ['同花听牌', 61], ['空气(无对无听)', 94]] },
  };
  function genRangeEquityQuestion() {
    const H = RANGE_EQ[pick(Object.keys(RANGE_EQ))];
    const nParts = pick([2, 3]);
    const parts = shuffle(H.vs).slice(0, nParts);
    /* 比例：5 的倍数，和为 100 */
    let rem = 100;
    const pcts = [];
    for (let i = 0; i < nParts - 1; i++) {
      const v = randInt(1, rem / 5 - (nParts - 1 - i)) * 5;
      pcts.push(v); rem -= v;
    }
    pcts.push(rem);
    const sp = shuffle(pcts);
    let total = 0;
    const desc = parts.map((p, i) => { total += sp[i] * p[1]; return `${sp[i]}% ${p[0]}`; });
    const ans = total / 100;
    return {
      module: 'rangeeq', parts, pcts: sp,
      question: `翻牌圈你拿${H.label}。对手范围估计：${desc.join('、')} —— 你的范围胜率约多少 %？`,
      answer: ans, tolerance: 1, unit: '%',
      explain: `【思路】范围胜率要用「加权平均」：不能简单把几项胜率相加除以项数，必须按每一类牌在对手范围里的<b>占比（权重）</b>乘上去——权重大的部分对总胜率影响更大。<br>【第一步：核对权重配平】本题各项占比 = ${sp.join('% + ')}% = <b>100%</b> ✓（说明已经涵盖对手全部范围，可直接加权，不用归一化）。<br>【第二步：逐项相乘再相加】公式 E = Σ (wᵢ × eᵢ)，代入：<br>${parts.map((p, i) => `· ${sp[i]}% ${p[0]}（对这类胜率 ${p[1]}%）：${sp[i] / 100} × ${p[1] / 100} = ${(sp[i] * p[1] / 10000).toFixed(4)}，即贡献 ${(sp[i] * p[1] / 100).toFixed(2)} 个百分点`).join('<br>')}<br>合计 = ${parts.map((p, i) => (sp[i] * p[1] / 100).toFixed(2)).join(' + ')} = <b>${ans.toFixed(1)}%</b>。<br>【心算提速】先算「占比数字 × 胜率数字」（如 50%×61% 直接算 50×61=3050），最后统一加完再除以 100 就是百分数（3050÷100=30.5%）。<br>【数值直觉】注意「暗三」那一项：顶对打对手暗三胜率极低（干燥面常只有几个百分点），哪怕只占对手范围 20%，也会把你的总胜率狠狠往下拽——这就是「读范围比只看自己牌型重要」的原因。<br>【口径说明】本题括号内胜率是按代表牌面 Monte Carlo 实测校准的给定假设，实战真实胜率随牌面结构浮动。`,
    };
  }

  /* =============== 模块 12：半诈唬 EV（双引擎） =============== */
  function genSemiBluffQuestion() {
    const P = pick([100, 150, 200]);
    const B = pick([50, 100, 150, 200]);
    const fold = pick([30, 40, 50, 60, 70]);
    const eq = pick([20, 25, 32, 36]);
    const ev = (fold / 100) * P + (1 - fold / 100) * ((eq / 100) * (P + B) - (1 - eq / 100) * B);
    return {
      module: 'semibluff', P, B, fold, eq,
      question: `底池 ${P}，你持听牌半诈唬全下 ${B}（被跟注时胜率 ${eq}%）。对手约 ${fold}% 弃牌 —— 这次全下的 EV？`,
      answer: Math.round(ev), tolerance: 2, unit: '',
      explain: `【思路】半诈唬（Semi-bluff）有「双引擎」：<b>Fold Equity（弃牌收益）</b>是对手弃牌白送的底池，<b>Pot Equity（牌力收益）</b>是对手跟注后你依然能靠补牌反超的期望。计算用「按分支概率加权求和」。<br>【分支 1：对手弃牌（概率 ${fold / 100}）】你直接收下底池 ${P}，净赚 <b>+${P}</b>（自己推入的 ${B} 退回不算收益）。分支贡献 = ${fold / 100} × ${P} = <b>${(fold / 100 * P).toFixed(1)}</b>。<br>【分支 2：对手跟注（概率 ${1 - fold / 100}）】最终底池 = 原底池 ${P} + 你的全下 ${B} + 对手跟注 ${B} = ${P + 2 * B}。你赢（${eq / 100}）时净赚 = 最终底池 − 你自己投入的 ${B} = <b>${P + B}</b>；输（${1 - eq}）时净亏 <b>${B}</b>。<br>被跟注时的条件 EV = ${eq}×${P + B} − ${1 - eq}×${B} = ${(eq * (P + B)).toFixed(1)} − ${((1 - eq) * B).toFixed(1)} = <b>${(eq * (P + B) - (1 - eq) * B).toFixed(1)}</b>。乘上跟注分支概率 → 分支贡献 = ${1 - fold / 100} × (${(eq * (P + B) - (1 - eq) * B).toFixed(1)}) = <b>${((1 - fold / 100) * (eq * (P + B) - (1 - eq) * B)).toFixed(1)}</b>。<br>【总 EV】两个分支相加：${(fold / 100 * P).toFixed(1)} + (${((1 - fold / 100) * (eq * (P + B) - (1 - eq) * B)).toFixed(1)}) = <b>${ev.toFixed(1)}</b>（四舍五入整数 ${Math.round(ev)}，判分容差 ±2 已覆盖小数舍入）。<br>【关键洞察】本题「被跟注时的 EV」单独看是负的（${(eq * (P + B) - (1 - eq) * B).toFixed(1)}），但配上 ${fold}% 的弃牌率后整手牌${ev > 0 ? '依然变正' : '仍为负（说明这枪诈唬 fold equity 不够，别硬偷）'}——这就是半诈唬不能只看自己多少 outs 的原因。`,
    };
  }

  /* =============== 模块 13：SPR 与承诺线 =============== */
  function genSprQuestion() {
    const t = pick(['calc', 'calc', 'anchorLow', 'anchorHigh']);
    if (t === 'calc') {
      const P = pick([50, 100, 150, 200, 300]);
      const spr = pick([1.5, 2, 2.5, 3, 4, 5, 6, 8, 9, 11, 13, 15, 20]);
      const stack = Math.round(P * spr);
      return {
        module: 'spr', P, stack, spr,
        question: `有效筹码 ${stack}，底池 ${P} —— SPR 是多少？（一位小数）`,
        answer: spr, tolerance: 0.15, unit: '',
        explain: `【思路】SPR（Stack-to-Pot Ratio，筹码底池比）= <b>有效筹码 ÷ 当前底池</b>。有效筹码取你和未弃牌对手中较小的那份——对手只剩 50 你有 200，你们之间能互相赢走的最多只有 50。<br>【计算】本题有效筹码 ${stack}、底池 ${P}：SPR = ${stack} ÷ ${P} = <b>${spr}</b>。直观理解：SPR 表示「你的筹码还能往底池里灌几层」——SPR=3 就是筹码约等于 3 个底池。<br>【经典经验锚点（非铁律）】SPR ≤ 3（低 SPR）：顶对好踢脚一般愿意打光；SPR 4–6（中 SPR）：顶对开始别扭，两对以上才舒服；SPR ≥ 13（深 SPR）：顶对打光极易撞两对/暗三（反向隐含赔率大），通常只有坚果级牌力配推光。<br>【记忆法】「3 以内顶对敢推，13 以上坚果才配，中间地带看读牌」。`,
      };
    }
    if (t === 'anchorLow') {
      return {
        module: 'spr',
        question: `锚点题：SPR 低于多少时，顶对及以上牌力可以直接打光？`,
        answer: 3, tolerance: 0.5, unit: '',
        explain: `【思路】「承诺线」的意思是：当剩余筹码相对底池很小时，你已经在底池里套得不浅，牌力稍微领先就值得把剩下的筹码投入（Commitment），不必追求一步到位的大牌。<br>【答案】经验锚点为 <b>SPR ≤ 3</b>。具体例子：翻牌后底池 40、双方有效筹码各 100，SPR = 100÷40 = 2.5（低于 3），顶对通常可以打光；若有效筹码是 400，SPR=10，同样顶对就必须谨慎。<br>【边界条件】这是经验法则不是数学定理，前提是对手范围正常。面对只拿两对/暗三跟你推光的紧手（Nit），哪怕 SPR=2 你的弱顶对也可能被碾压。`,
      };
    }
    return {
      module: 'spr',
      question: `锚点题：SPR 高于多少时，只有坚果级牌力才值得打光？`,
      answer: 13, tolerance: 1, unit: '',
        explain: `【思路】SPR 越大，底池外的潜在输赢越悬殊。深筹码时你赢的时候常常只赢底池那点死钱，输的时候却被对手两对/暗三清光所有筹码——这就是<b>反向隐含赔率（Reverse Implied Odds）</b>。<br>【答案】经验锚点为 <b>SPR ≥ 13</b>。数字直觉：底池 100、后面还有 1300 筹码，为了赢 100 去冒输掉 1300 的风险，你的牌必须硬到接近无敌（坚果级）。<br>【与低 SPR 对照记】低 SPR（≤3）比的是「当前牌力够不够」，高 SPR（≥13）比的是「我落后时能不能不亏大钱」——后者更看重坚果能力和躲避反向隐含赔率。`,
    };
  }

  const api = {
    RANKS, SUITS, KIND_INFO, POT_ANCHORS,
    rankLabel, cardLabel, isRedSuit,
    makeCtx, setRng,
    SCENARIO_GENS, recount,
    enumerateDrawOuts, scenarioClean,
    genOutsQuestion, genEquityQuestion, genPotOddsQuestion,
    genDecisionQuestion, genNumberSenseQuestion,
    genDirtyOutsQuestion, genMatchupQuestion, genCombosQuestion,
    genEvQuestion, genDefenseQuestion,
    genRangeEquityQuestion, genSemiBluffQuestion, genSprQuestion,
    exactEquity, requiredEquity,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.PokerEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
