/* Poker Math Lab — IndexedDB data layer (schemaVersion 1)
 * Stores: sessions / hands / drills. All reads & writes are promise-based.
 * No data is fabricated: stats are always derived from these raw records.
 *
 * 数据安全强化（schema v1 不变，旧调用契约全部保留）：
 *  - importAll(json, opts) 默认 mode:'merge'（合并导入，绝不删除现有数据），
 *    按内容指纹自动去重，并重映射 sessionId（避免手牌挂到错误的 session）。
 *  - mode:'replace'（全量替换）也在【单个原子事务】内完成清空+写入：
 *    任何一步出错整个事务回滚，旧数据原样保留（旧版先 clearAll 提交再写入会丢数据）。
 *  - clearAll / importAll 在应用层调用前会先强制触发一次 JSON 备份下载。
 */
(function (root) { 'use strict';
  const DB_NAME = 'poker-math-lab-db', DB_VERSION = 1;
  let dbPromise = null;
  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((res, rej) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('sessions')) { db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true }); }
        if (!db.objectStoreNames.contains('hands')) { const h = db.createObjectStore('hands', { keyPath: 'id', autoIncrement: true }); h.createIndex('sessionId', 'sessionId', { unique: false }); h.createIndex('ts', 'ts', { unique: false }); }
        if (!db.objectStoreNames.contains('drills')) { const d = db.createObjectStore('drills', { keyPath: 'id', autoIncrement: true }); d.createIndex('ts', 'ts', { unique: false }); d.createIndex('module', 'module', { unique: false }); }
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    return dbPromise;
  }
  function reqToPromise(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

  /* 内容指纹（仅用于导入去重，不修改原始记录字段） */
  function handFp(h) { return [h.ts || 0, h.handNo || 0, h.heroNet ?? 0, (h.heroHole || []).join(','), (h.board || []).join(',')].join('|'); }
  function drillFp(d) { return [d.ts || 0, d.module || '', d.input ?? '', d.correct ? 1 : 0, d.question || ''].join('|'); }
  function sessionFp(s) { return [s.startedAt || 0, JSON.stringify(s.config || {})].join('|'); }

  /* 在一个原子事务内执行工作。所有请求必须在同一同步调用或前一请求的 onsuccess 回调中发出，
     绝不跨 await，保证 Safari/Chrome 下事务不会提前关闭；任一步异常立即 abort 回滚。 */
  function atomicWrite(storeNames, buildWork) {
    return open().then(db => new Promise((res, rej) => {
      const t = db.transaction(storeNames, 'readwrite');
      const stores = {};
      storeNames.forEach(n => stores[n] = t.objectStore(n));
      let settled = false;
      const fail = err => { if (settled) return; settled = true; try { t.abort(); } catch (e) {} rej(err instanceof Error ? err : new Error('数据库写入失败')); };
      t.oncomplete = () => { if (settled) return; settled = true; res(buildWork.result); };
      t.onerror = () => fail(t.error || new Error('事务错误（已回滚，原数据未变）'));
      t.onabort = () => { if (settled) return; settled = true; rej(new Error('导入事务已中止并回滚：原数据完整保留')); };
      buildWork.run(stores, fail);
    }));
  }

  /* 顺序插入 sessions 收集新 id 后回调（非 async，全部走 onsuccess 回调链） */
  function insertSessionsWithMap(store, sessions, onDone, onFail) {
    const idMap = {};
    let i = 0;
    if (!sessions.length) { onDone(idMap); return; }
    const step = () => {
      if (i >= sessions.length) { onDone(idMap); return; }
      const src = sessions[i];
      const oldId = src && src.id;
      const rec = Object.assign({}, src || {});
      delete rec.id;
      if (!rec.startedAt) rec.startedAt = Date.now();
      const r = store.add(rec);
      r.onsuccess = () => { if (oldId != null) idMap[oldId] = r.result; i++; step(); };
      r.onerror = e => { e.preventDefault && e.preventDefault(); onFail(r.error); };
    };
    step();
  }

  const DB = {
    schemaVersion: 1,
    open,
    addSession(cfg) { return open().then(db => reqToPromise(db.transaction('sessions', 'readwrite').objectStore('sessions').add({ startedAt: Date.now(), endedAt: null, config: cfg, completedHands: 0, netBB: 0 }))); },
    updateSession(id, patch) {
      return open().then(db => new Promise((res, rej) => {
        const t = db.transaction('sessions', 'readwrite');
        const store = t.objectStore('sessions');
        let doneVal = null;
        t.oncomplete = () => res(doneVal);
        t.onerror = () => rej(t.error || new Error('updateSession 失败'));
        t.onabort = () => rej(new Error('updateSession 已回滚'));
        const g = store.get(id);
        g.onsuccess = () => {
          const cur = g.result;
          if (!cur) { rej(Error('session 不存在: ' + id)); try { t.abort(); } catch (e) {} return; }
          Object.assign(cur, patch);
          const p = store.put(cur);
          p.onsuccess = () => { doneVal = p.result; };
          p.onerror = e => { e.preventDefault && e.preventDefault(); rej(p.error); try { t.abort(); } catch (e2) {} };
        };
      }));
    },
    listSessions() { return open().then(db => reqToPromise(db.transaction('sessions').objectStore('sessions').getAll())); },
    addHand(rec) { if (!rec.ts) rec.ts = Date.now(); return open().then(db => reqToPromise(db.transaction('hands', 'readwrite').objectStore('hands').add(rec))); },
    /* 非破坏批量更新：按已有主键 id put 回原记录（用于补写 evq 分析字段，绝不改 id/ts/盈亏）。
       单事务内同步循环发出所有 put，任何一条失败整批回滚，不留下半批状态。 */
    putHands(list) {
      if (!Array.isArray(list) || !list.length) return Promise.resolve(0);
      for (const r of list) if (r == null || r.id == null) return Promise.reject(new Error('putHands 要求每条记录必须带有已有 id'));
      return atomicWrite(['hands'], {
        result: list.length,
        run(stores, fail) {
          try {
            for (const rec of list) {
              const req = stores.hands.put(rec);
              req.onerror = e => { e.preventDefault && e.preventDefault(); fail(req.error); };
            }
          } catch (e) { fail(e); }
        }
      });
    },
    putHand(rec) {
      if (rec == null || rec.id == null) return Promise.reject(new Error('putHand 要求记录带有已有 id'));
      return DB.putHands([rec]);
    },
    listHands(sessionId) { return open().then(db => { const store = db.transaction('hands').objectStore('hands'); if (sessionId == null) return reqToPromise(store.getAll()); return reqToPromise(store.index('sessionId').getAll(IDBKeyRange.only(sessionId))); }); },
    countHands() { return open().then(db => reqToPromise(db.transaction('hands').objectStore('hands').count())); },
    addDrill(rec) { if (!rec.ts) rec.ts = Date.now(); return open().then(db => reqToPromise(db.transaction('drills', 'readwrite').objectStore('drills').add(rec))); },
    listDrills() { return open().then(db => reqToPromise(db.transaction('drills').objectStore('drills').getAll())); },

    async exportAll() {
      const [sessions, hands, drills] = await Promise.all([DB.listSessions(), DB.listHands(), DB.listDrills()]);
      return { schemaVersion: DB.schemaVersion, exportedAt: new Date().toISOString(), sessions, hands, drills };
    },

    /* opts.mode: 'merge'（默认，合并去重，不删任何现有数据） | 'replace'（全量替换，单事务原子执行） */
    async importAll(json, opts) {
      if (!json || typeof json !== 'object') throw Error('导入格式错误：不是有效的 JSON 对象');
      if (json.schemaVersion !== DB.schemaVersion) throw Error(`schemaVersion 不匹配（文件 ${json.schemaVersion} / 当前 ${DB.schemaVersion}）`);
      const mode = (opts && opts.mode) || 'merge';
      if (mode !== 'merge' && mode !== 'replace') throw Error('未知导入模式: ' + mode);
      const inSessions = Array.isArray(json.sessions) ? json.sessions : [];
      const inHands = Array.isArray(json.hands) ? json.hands : [];
      const inDrills = Array.isArray(json.drills) ? json.drills : [];
      if (inHands.length > 500000 || inDrills.length > 1000000) throw Error('备份文件过大，已拒绝导入以保护现有数据');

      const summary = { mode, addedSessions: 0, addedHands: 0, addedDrills: 0, skippedHands: 0, skippedDrills: 0 };

      let exHandSet = new Set(), exDrillSet = new Set(), exSessSet = new Set();
      const existingSessIdByFp = {};
      if (mode === 'merge') {
        const [exH, exD, exS] = await Promise.all([DB.listHands(), DB.listDrills(), DB.listSessions()]);
        exH.forEach(h => exHandSet.add(handFp(h)));
        exD.forEach(d => exDrillSet.add(drillFp(d)));
        exS.forEach(s => { exSessSet.add(sessionFp(s)); existingSessIdByFp[sessionFp(s)] = s.id; });
      }

      // 预过滤：merge 模式下先在内存中去重（同时与本文件内部重复去重）
      const handsToAdd = [], drillsToAdd = [];
      for (const h of inHands) {
        if (!h || typeof h !== 'object') { summary.skippedHands++; continue; }
        const fp = handFp(h);
        if (exHandSet.has(fp)) { summary.skippedHands++; continue; }
        exHandSet.add(fp); handsToAdd.push(h);
      }
      for (const d of inDrills) {
        if (!d || typeof d !== 'object') { summary.skippedDrills++; continue; }
        const fp = drillFp(d);
        if (exDrillSet.has(fp)) { summary.skippedDrills++; continue; }
        exDrillSet.add(fp); drillsToAdd.push(d);
      }
      const sessToAdd = inSessions.filter(s => s && typeof s === 'object' && !(mode === 'merge' && exSessSet.has(sessionFp(s))));
      summary.addedHands = handsToAdd.length;
      summary.addedDrills = drillsToAdd.length;
      summary.addedSessions = sessToAdd.length;

      const work = {
        result: summary,
        run(stores, fail) {
          // 若 replace 模式，本事务内先清空（尚未提交，失败可整体回滚）
          if (mode === 'replace') {
            stores.sessions.clear(); stores.hands.clear(); stores.drills.clear();
          }
          insertSessionsWithMap(stores.sessions, sessToAdd, idMap => {
            if (mode === 'merge') {
              // 未新插入的重复 session：把旧 id 映射到库内已有同指纹 session 的真实 id
              inSessions.forEach(s => {
                if (s && s.id != null && idMap[s.id] == null) {
                  const fp = sessionFp(s);
                  if (existingSessIdByFp[fp] != null) idMap[s.id] = existingSessIdByFp[fp];
                }
              });
            }
            // 映射手牌 sessionId：在导入文件内的映射到新 id；不在则置 null（不指向不确定的现有 session）
            const handList = handsToAdd.map(h => {
              const o = Object.assign({}, h); delete o.id;
              if (!o.ts) o.ts = Date.now();
              o.sessionId = (o.sessionId != null && idMap[o.sessionId] != null) ? idMap[o.sessionId] : null;
              return o;
            });
            let hi = 0;
            const nextHand = () => {
              if (hi >= handList.length) { insertDrills(); return; }
              const r = stores.hands.add(handList[hi]);
              r.onsuccess = () => { hi++; nextHand(); };
              r.onerror = e => { e.preventDefault && e.preventDefault(); fail(r.error); };
            };
            const insertDrills = () => {
              let di = 0;
              const nextD = () => {
                if (di >= drillsToAdd.length) return; // 交由 t.oncomplete 收尾
                const o = Object.assign({}, drillsToAdd[di]); delete o.id;
                if (!o.ts) o.ts = Date.now();
                const r = stores.drills.add(o);
                r.onsuccess = () => { di++; nextD(); };
                r.onerror = e => { e.preventDefault && e.preventDefault(); fail(r.error); };
              };
              nextD();
            };
            nextHand();
          }, fail);
        }
      };
      return atomicWrite(['sessions', 'hands', 'drills'], work);
    },

    /* 全量清空（应用层必须先自动导出备份再调用） */
    clearAll() {
      return open().then(db => new Promise((res, rej) => {
        const t = db.transaction(['sessions', 'hands', 'drills'], 'readwrite');
        t.objectStore('sessions').clear(); t.objectStore('hands').clear(); t.objectStore('drills').clear();
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(new Error('清空已中止回滚'));
      }));
    },

    /* 申请浏览器持久化存储，防止手机空间不足时系统自动清理 IndexedDB */
    async requestPersistence() {
      try {
        if (typeof navigator === 'undefined' || !navigator.storage) return false;
        const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
        if (persisted) return true;
        if (navigator.storage.persist) return !!(await navigator.storage.persist());
        return false;
      } catch (e) { return false; }
    },
    async isPersisted() {
      try { return !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); }
      catch (e) { return false; }
    }
  };
  DB._fp = { handFp, drillFp, sessionFp };
  root.PokerDB = DB;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PokerDB: DB };
})(typeof globalThis !== 'undefined' ? globalThis : this);
