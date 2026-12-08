/* Poker Math Lab — IndexedDB data layer (schemaVersion 1)
 * Stores: sessions / hands / drills. All reads & writes are promise-based.
 * No data is fabricated: stats are always derived from these raw records.
 */
(function(root){'use strict';
const DB_NAME='poker-math-lab-db',DB_VERSION=1;
let dbPromise=null;
function open(){if(dbPromise)return dbPromise;dbPromise=new Promise((res,rej)=>{
 const req=indexedDB.open(DB_NAME,DB_VERSION);
 req.onupgradeneeded=e=>{const db=e.target.result;
  if(!db.objectStoreNames.contains('sessions')){db.createObjectStore('sessions',{keyPath:'id',autoIncrement:true});}
  if(!db.objectStoreNames.contains('hands')){const h=db.createObjectStore('hands',{keyPath:'id',autoIncrement:true});h.createIndex('sessionId','sessionId',{unique:false});h.createIndex('ts','ts',{unique:false});}
  if(!db.objectStoreNames.contains('drills')){const d=db.createObjectStore('drills',{keyPath:'id',autoIncrement:true});d.createIndex('ts','ts',{unique:false});d.createIndex('module','module',{unique:false});}};
 req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error);});return dbPromise;}
function tx(store,mode,fn){return open().then(db=>new Promise((res,rej)=>{const t=db.transaction(store,mode);const s=t.objectStore(store);const out=fn(s);t.oncomplete=()=>res(out&&out.result!==undefined?out.result:out);t.onerror=()=>rej(t.error);}));}
function reqToPromise(r){return new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
const DB={
 schemaVersion:1,
 open,
 addSession(cfg){return open().then(db=>reqToPromise(db.transaction('sessions','readwrite').objectStore('sessions').add({startedAt:Date.now(),endedAt:null,config:cfg,completedHands:0,netBB:0})));},
 updateSession(id,patch){return open().then(async db=>{const s=reqToPromise(db.transaction('sessions','readwrite').objectStore('sessions'));const store=db.transaction('sessions','readwrite').objectStore('sessions');const cur=await reqToPromise(store.get(id));if(!cur)throw Error('session 不存在: '+id);Object.assign(cur,patch);return reqToPromise(store.put(cur));});},
 listSessions(){return open().then(db=>reqToPromise(db.transaction('sessions').objectStore('sessions').getAll()));},
 addHand(rec){if(!rec.ts)rec.ts=Date.now();return open().then(db=>reqToPromise(db.transaction('hands','readwrite').objectStore('hands').add(rec)));},
 listHands(sessionId){return open().then(db=>{const store=db.transaction('hands').objectStore('hands');if(sessionId==null)return reqToPromise(store.getAll());return reqToPromise(store.index('sessionId').getAll(IDBKeyRange.only(sessionId)));});},
 countHands(){return open().then(db=>reqToPromise(db.transaction('hands').objectStore('hands').count()));},
 addDrill(rec){if(!rec.ts)rec.ts=Date.now();return open().then(db=>reqToPromise(db.transaction('drills','readwrite').objectStore('drills').add(rec)));},
 listDrills(){return open().then(db=>reqToPromise(db.transaction('drills').objectStore('drills').getAll()));},
 async exportAll(){const [sessions,hands,drills]=await Promise.all([DB.listSessions(),DB.listHands(),DB.listDrills()]);return {schemaVersion:DB.schemaVersion,exportedAt:new Date().toISOString(),sessions,hands,drills};},
 async importAll(json){if(!json||typeof json!=='object')throw Error('导入格式错误');if(json.schemaVersion!==DB.schemaVersion)throw Error(`schemaVersion 不匹配（文件 ${json.schemaVersion} / 当前 ${DB.schemaVersion}）`);
  await DB.clearAll();
  return open().then(db=>new Promise((res,rej)=>{const t=db.transaction(['sessions','hands','drills'],'readwrite');
   for(const s of json.sessions||[]){const o=Object.assign({},s);delete o.id;t.objectStore('sessions').add(o);}
   for(const h of json.hands||[]){const o=Object.assign({},h);delete o.id;t.objectStore('hands').add(o);}
   for(const d of json.drills||[]){const o=Object.assign({},d);delete o.id;t.objectStore('drills').add(o);}
   t.oncomplete=res;t.onerror=()=>rej(t.error);}));},
 clearAll(){return open().then(db=>new Promise((res,rej)=>{const t=db.transaction(['sessions','hands','drills'],'readwrite');t.objectStore('sessions').clear();t.objectStore('hands').clear();t.objectStore('drills').clear();t.oncomplete=res;t.onerror=()=>rej(t.error);}));}
};
root.PokerDB=DB;
if(typeof module!=='undefined'&&module.exports)module.exports={PokerDB:DB};
})(typeof globalThis!=='undefined'?globalThis:this);
