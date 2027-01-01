"use strict";
{
/* ───────── Helfer ───────── */
const $=i=>document.getElementById(i);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const p2=n=>String(n).padStart(2,'0');
const iso=d=>`${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
const dt=s=>{const[a,b,c]=String(s).split('-').map(Number);return new Date(a,b-1,c,12)};
const today=()=>iso(new Date());
const addD=(s,n)=>{const d=dt(s);d.setDate(d.getDate()+n);return iso(d)};
const diff=(a,b)=>Math.round((dt(b)-dt(a))/864e5);
const last=(y,m)=>new Date(y,m,0).getDate();           // m = 1..12
const addM=(s,n)=>{let[y,m,d]=s.split('-').map(Number);m+=n;y+=Math.floor((m-1)/12);m=((m-1)%12+12)%12+1;return `${y}-${p2(m)}-${p2(Math.min(d,last(y,m)))}`};
const WD=['So','Mo','Di','Mi','Do','Fr','Sa'],WDL=['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'];
const MO=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const day=s=>{const d=dt(s);return `${WD[d.getDay()]}, ${d.getDate()}. ${MO[d.getMonth()]}${d.getFullYear()!==new Date().getFullYear()?' '+d.getFullYear():''}`};
const rel=s=>{const n=diff(today(),s);return n===0?'heute':n===1?'morgen':n===-1?'seit gestern':n<0?`seit ${-n} Tagen`:`in ${n} Tagen`};
const num=v=>{const s=String(v??'').replace(/[’'\s]/g,'').replace(/,(?=\d{1,2}$)/,'.').replace(/,/g,'');return s===''?NaN:Number(s)};
const nf=(v,d)=>Number(v||0).toLocaleString('de-CH',{minimumFractionDigits:d,maximumFractionDigits:d});
const cur=()=>one('meta','settings')?.cur||'CHF';
const fr=v=>{const r=Math.round((v||0)*100)/100;return `${cur()} ${nf(r,Number.isInteger(r)?0:2)}`};
const fr0=v=>`${cur()} ${nf(Math.round(v||0),0)}`;
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const by=k=>(a,b)=>String(a[k]??'').localeCompare(String(b[k]??''),'de',{numeric:true});
const sum=(a,f)=>a.reduce((s,x)=>s+(Number(f(x))||0),0);
const IC={heute:'<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>',geld:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',einkauf:'<path d="M3 9h18l-2 11H5zM8 9l3-6M16 9l-3-6"/>',kalender:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 2v5M16 2v5"/>',zuhause:'<path d="M9 6h12M9 12h12M9 18h12M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',l:'<path d="M15 5l-7 7 7 7"/>',r:'<path d="M9 5l7 7-7 7"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>'};
const svg=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;

/* ───────── Speicher: gemeinsame Datenbank, ein Dokument pro Eintrag ─────────
   Neue Bereiche: Sammlung hier eintragen, Formular in SH, Ansicht in V. */
const KALENDER=false;   // true blendet den Kalender wieder ein; eingetragene Termine bleiben gespeichert
const COLS=['people','income','costs','spends','accounts','orders','shop','recipes','events','todos','lists','items','birthdays','catmap','meta'];
const D={},ready=new Set();COLS.forEach(c=>D[c]=[]);
const all=c=>D[c];
const one=(c,id)=>D[c].find(x=>x.id===id);
let store=null;
function put(c,id,o){const{id:_,...data}=o;return write(c,id,()=>store.put(c,id,JSON.parse(JSON.stringify(data))))}
function del(c,id){return write(c,id,()=>store.del(c,id))}
function write(c,id,fn){if(!store){toast('Noch nicht verbunden. Bitte gleich nochmals versuchen.');return Promise.resolve(false)}return fn()}
const changed=(c,rows)=>{D[c]=rows;if(c==='catmap')CM=new Map(rows.map(r=>[r.key,r.cat]));later()};
let CM=new Map(),raf=0;
const later=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;render()})};
function banner(t){$('msg').hidden=!t;$('msg').textContent=t||''}
/* ───────── Supabase: Anmeldung ohne E-Mail, Abgleich, Offline-Warteschlange ───────── */
const CFG=window.HAUSHALT||{},URLB=String(CFG.url||'').trim().replace(/\/(rest\/v1\/?)?$/,''),KEY=String(CFG.key||'').trim();
const LS={get(k){try{return JSON.parse(localStorage.getItem('haushalt.'+k))}catch{return null}},set(k,v){try{v==null?localStorage.removeItem('haushalt.'+k):localStorage.setItem('haushalt.'+k,JSON.stringify(v));return true}catch{return false}}};
let ses=LS.get('session'),hh=LS.get('household'),door=null,members=[],cursor=null,timer=0,offline=false,refreshing=null,flushing=null,pulling=null;
const M=new Map(),P=new Map();                    // M: Stand vom Server, P: noch nicht gesendet
class Err extends Error{constructor(code,status,pg){super(code);this.code=code;this.status=status;this.pg=pg||''}}
async function http(path,{method='POST',body,auth=true,prefer}={}){
  let r;try{r=await fetch(URLB+path,{method,headers:{apikey:KEY,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+await token()}:{}),...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)})}
  catch(e){if(e instanceof Err)throw e;throw new Err('OFFLINE',0)}
  const t=await r.text();let j=null;try{j=t?JSON.parse(t):null}catch{}
  if(!r.ok)throw new Err(j?.message||j?.msg||j?.error_description||j?.error_code||'HTTP_'+r.status,r.status,j?.code);
  return j}
const keep=s=>{ses={at:s.access_token,rt:s.refresh_token,exp:Date.now()+(s.expires_in||3600)*1000,uid:s.user.id};LS.set('session',ses)};
async function token(force){
  const cur=LS.get('session');if(cur&&cur.exp>(ses?.exp||0))ses=cur;
  if(!ses)throw new Err('NO_SESSION',401);
  if(!force&&ses.exp-Date.now()>60000)return ses.at;
  refreshing??=(async()=>{const go=async()=>{const c=LS.get('session');if(c&&c.rt!==ses.rt){ses=c;if(ses.exp-Date.now()>60000)return}
    try{keep(await http('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:ses.rt},auth:false}))}
    catch(e){if(e.status===400||e.status===401||e.status===403){ses=null;LS.set('session',null);throw new Err('NO_SESSION',401)}throw e}};
    await(navigator.locks?navigator.locks.request('haushalt-token',go):go())})().finally(()=>refreshing=null);
  await refreshing;return ses.at}
async function signIn(){if(ses){try{await token();return}catch(e){if(e.code!=='NO_SESSION')throw e}}keep(await http('/auth/v1/signup',{body:{data:{}},auth:false}))}
const rpc=(f,b={})=>http('/rest/v1/rpc/'+f,{body:b});
const say=e=>({OFFLINE:'Keine Verbindung. Prüfe das Internet und versuche es nochmals.',CODE_INVALID:'Dieser Code stimmt nicht, ist abgelaufen oder wurde schon benutzt.',HOUSEHOLD_LIMIT:'Hier gibt es schon einen Haushalt. Tritt mit einem Einladungs- oder Wiederherstellungscode bei.',ALREADY_MEMBER:'Dieses Gerät ist schon in einem Haushalt.',NOT_MEMBER:'Dieses Gerät gehört nicht mehr zum Haushalt.',TOO_MANY_INVITES:'Es sind schon 20 Einladungen offen. Warte, bis welche ablaufen.'}[e.code]||(/anonymous/i.test(e.code)?'In Supabase sind die anonymen Anmeldungen noch ausgeschaltet.':/could not find the function|schema cache/i.test(e.code)?'Die Datenbank ist noch nicht eingerichtet. Führe zuerst datenbank.sql in Supabase aus.':/api key/i.test(e.code)?'Der Key in config.js stimmt nicht.':e.status===429?'Zu viele Versuche. Warte ein paar Minuten.':'Das hat nicht geklappt ('+e.code+').'));

const kk=(c,id)=>c+'/'+id;
function rebuild(cols){const by={};(cols||COLS).forEach(c=>by[c]=[]);const seen=(k,v)=>{const c=v.c;if(by[c]&&v.d)by[c].push({...v.d,id:v.id})};
  M.forEach((v,k)=>{if(!P.has(k))seen(k,v)});P.forEach((v,k)=>seen(k,v));for(const c in by)changed(c,by[c])}
let ct=0;const cache=()=>{clearTimeout(ct);ct=setTimeout(()=>LS.set('cache',{hh,cursor,rows:[...M.values()]}),500)};
const savePending=()=>{if(!LS.set('pending',{hh,rows:[...P.values()]}))banner('Der Speicher auf diesem Gerät ist voll. Änderungen gehen beim Schliessen vielleicht verloren.')};
function status(){const n=P.size;banner(offline?`Offline.${n?` ${n===1?'Eine Änderung wird':n+' Änderungen werden'} nachgereicht.`:' Du siehst den letzten Stand.'}`:'')}
async function queue(c,id,d){P.set(kk(c,id),{c,id,d});savePending();rebuild([c]);flush();return true}
function flush(){return flushing??=(async()=>{
  while(P.size&&hh){const batch=[...P.entries()].slice(0,200),row=([,v])=>({household_id:hh,col:v.c,id:v.id,data:v.d||{},deleted:!v.d});
    const send=b=>http('/rest/v1/entries?on_conflict=household_id,col,id',{body:b.map(row),prefer:'resolution=merge-duplicates,return=minimal'});
    const ok=b=>{b.forEach(([k,v])=>{if(P.get(k)===v){P.delete(k);M.set(k,{...M.get(k),...v})}});savePending();cache()};
    try{await send(batch);ok(batch)}
    catch(e){if(await lost(e))return;if(e.pg==='42501'&&await gone())return;if(!bad(e)){net(e);return}
      for(const x of batch){try{await send([x]);ok([x])}catch(f){if(!bad(f)){net(f);return}
        P.delete(x[0]);savePending();rebuild([x[1].c]);toast('Ein Eintrag konnte nicht gespeichert werden.')}}}
    offline=false;status()}
  })().finally(()=>flushing=null)}
/* Nur Einträge, die die Datenbank inhaltlich ablehnt, werden verworfen; bei jeder anderen Störung bleibt alles in der Warteschlange */
const bad=e=>/^2[23]/.test(e.pg);
const net=e=>{offline=true;status()};
async function lost(e){if(e.code!=='NO_SESSION')return false;leaveLocal('Dieses Gerät ist abgemeldet. Tritt mit einem Einladungs- oder dem Wiederherstellungscode wieder bei.');return true}
async function gone(){try{const m=await http('/rest/v1/members?select=user_id&user_id=eq.'+ses.uid,{method:'GET'});if(m.length)return false}catch{return false}
  leaveLocal('Dieses Gerät gehört nicht mehr zum Haushalt.');return true}
/* Holt alles, was sich seit dem letzten Mal geändert hat; 10 Sekunden Überlappung für gleichzeitige Schreibvorgänge */
function pull(){return pulling??=(async()=>{const hit=new Set();
  try{let since=cursor?new Date(Date.parse(cursor)-10000).toISOString():null,last=cursor;
    for(;;){const r=await http(`/rest/v1/entries?select=col,id,data,deleted,updated_at&household_id=eq.${hh}&order=updated_at.asc&limit=1000${since?'&updated_at=gte.'+encodeURIComponent(since):''}`,{method:'GET'});
      for(const x of r){const k=kk(x.col,x.id),o=M.get(k);last=x.updated_at;if(o?.u===x.updated_at)continue;M.set(k,{c:x.col,id:x.id,d:x.deleted?null:x.data,u:x.updated_at});if(!o||JSON.stringify(o.d)!==JSON.stringify(x.deleted?null:x.data))hit.add(x.col)}
      if(r.length<1000||since===last)break;since=last}
    if(cursor!==last||hit.size){cursor=last;cache()}offline=false;status();if(hit.size)rebuild([...hit].filter(c=>COLS.includes(c)));return true}
  catch(e){if(!await lost(e))net(e);return false}
  })().finally(()=>pulling=null)}
let beat=0;
async function tick(){clearTimeout(timer);if(!hh)return;if(!document.hidden){if(P.size)await flush();if(hh)await pull();if(hh&&++beat%12===0)await gone()}
  if(hh){clearTimeout(timer);timer=setTimeout(tick,offline?12000:5000)}}
async function loadMembers(){try{members=await http('/rest/v1/members?select=user_id,name,joined_at&order=joined_at.asc',{method:'GET'});later()}catch{}}
function leaveLocal(t){hh=null;M.clear();P.clear();cursor=null;members=[];clearTimeout(ct);['household','cache','pending'].forEach(k=>LS.set(k,null));U.me='';U.page=null;U.tab='heute';U.code=null;remember();rebuild();door={t};store=null;ready.clear();banner('');close();render()}
async function enter(id,name){hh=id;LS.set('household',id);door=null;members=[];
  store={put:(c,i,d)=>queue(c,i,d),del:(c,i)=>queue(c,i,null)};
  const ok=await pull();if(!ok&&hh)banner('Der Haushalt konnte noch nicht geladen werden. Neuer Versuch läuft.');
  if(!hh)return;COLS.forEach(c=>ready.add(c));
  if(ok&&name){const p=all('people').find(x=>x.name.trim().toLowerCase()===name.trim().toLowerCase()),i=p?.id||uid();if(!p)await put('people',i,{at:Date.now(),name:name.trim(),color:PC[all('people').length%PC.length]});U.me=i;remember()}
  loadMembers();booted();tick()}
async function connect(){
  if(!/^https?:\/\//.test(URLB)||!KEY){door={cfg:1};return render()}
  if(/^sb_secret_/.test(KEY)||(()=>{try{return JSON.parse(atob(KEY.split('.')[1])).role==='service_role'}catch{return false}})()){door={secret:1};return render()}
  navigator.storage?.persist?.().catch(()=>{});
  if(!hh||!ses){if(hh)leaveLocal('');door??={};return render()}
  const c=LS.get('cache'),p=LS.get('pending');
  if(c?.hh===hh){cursor=c.cursor;c.rows.forEach(v=>M.set(kk(v.c,v.id),v))}
  if(p?.hh===hh)p.rows.forEach(v=>P.set(kk(v.c,v.id),v));
  store={put:(a,i,d)=>queue(a,i,d),del:(a,i)=>queue(a,i,null)};
  if(c?.hh===hh){rebuild();COLS.forEach(x=>ready.add(x));booted()}
  else{await pull();if(!hh)return;rebuild();COLS.forEach(x=>ready.add(x));booted()}
  loadMembers();tick()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
addEventListener('online',()=>tick());

/* ───────── Geld ───────── */
const FQ={monat:['jeden Monat',1],quartal:['pro Quartal',3],halb:['halbjährlich',6],jahr:['jährlich',12]};
const mth=x=>(Number(x.amount)||0)/(FQ[x.freq]?.[1]||1);
const COST_T={fix:'Fixkosten',jahr:'Jährliche Kosten',variabel:'Variable Kosten'};
const grp=c=>c.kind==='variabel'?'variabel':(c.freq&&c.freq!=='monat')?'jahr':'fix';
/* Buchungstage eines Dauerauftrags in (nach, bis] */
function bookings(o,after,to){let n=0;const s=o.from>after?o.from:after;let[y,m]=s.split('-').map(Number);
  for(let i=0;i<1200;i++){const d=`${y}-${p2(m)}-${p2(Math.min(o.day,last(y,m)))}`;if(d>to)break;if(d>after&&d>=o.from)n++;if(++m>12){m=1;y++}}return n}
const balance=(a,at=today())=>Math.round((Number(a.base||0)+sum(all('orders').filter(o=>o.account===a.id),o=>o.amount*bookings(o,a.baseDate,at)))*100)/100;
function nextBook(o){const t=today(),s=o.from>t?o.from:t;let[y,m]=s.split('-').map(Number);for(let i=0;i<3;i++){const d=`${y}-${p2(m)}-${p2(Math.min(o.day,last(y,m)))}`;if(d>t&&d>=o.from)return d;if(++m>12){m=1;y++}}}
/* Vor jeder Änderung am Dauerauftrag den heutigen Stand festschreiben, damit Vergangenes nicht rückwirkend ändert */
const rebase=id=>{const a=one('accounts',id);return a?put('accounts',id,{...a,base:balance(a),baseDate:today()}):Promise.resolve(true)};
const AT={spar:'Sparkonto',invest:'Investiert',konto:'Konto oder Bargeld',vorsorge:'Vorsorge (3a)'};

/* ───────── Personen ───────── */
const PC=['#ff9466','#62c6f5','#8edb7d','#c8a4ff','#ff9fc6','#d9c27a','#a9b8c9'];
const JOINT={id:'all',name:'Gemeinsam',color:'#2fa597'};
const who=id=>id==='all'||!id?JOINT:one('people',id)||{id,name:'Unbekannt',color:'#c9c0cc'};
const ppl=()=>[...all('people')].sort(by('at'));
const col=p=>/^#[0-9a-f]{6}$/i.test(p.color)?p.color:'#c9c0cc';
const av=(id,sm)=>{const p=who(id);return `<span class="av${sm?' sm':''}" style="background:${col(p)}" title="${esc(p.name)}">${p.id==='all'?'∞':esc([...p.name.trim()][0]||'?').toUpperCase()}</span>`};
const avs=ids=>`<span class="avs">${(ids?.length?ids:['all']).map(i=>av(i,1)).join('')}</span>`;

/* ───────── Einkauf: Warengruppen, Mengen ───────── */
const CATS=[['gemuese','Gemüse & Früchte','#a6e08a'],['brot','Brot & Gebäck','#f2c48a'],['fleisch','Fleisch & Fisch','#ff9c8c'],['milch','Milchprodukte & Eier','#bfe3fb'],['vorrat','Pasta, Reis & Konserven','#ffdb70'],['gewuerz','Gewürze, Öl & Saucen','#ffb877'],['backen','Backen & Süsses','#f7b6d6'],['tk','Tiefkühl','#a9d3f0'],['getraenk','Getränke','#9fe0d6'],['haushalt','Haushalt & Drogerie','#d3bdf2'],['sonst','Sonstiges','#dcd3df']];
const KW={gemuese:'gemüse salat tomate gurke karotte rüebli möhre zwiebel knoblauch lauch kartoffel zucchetti zucchini aubergine peperoni paprika broccoli brokkoli blumenkohl kohl kohlrabi spinat sellerie fenchel kürbis pilz champignon avocado ingwer radieschen randen spargel erbsen bohnen mais peperoncino chili schalotte petersilie basilikum schnittlauch koriander minze dill rosmarin thymian salbei kräuter apfel äpfel birne banane orange zitrone limette mandarine traube beere erdbeere himbeere heidelbeere kirsche pfirsich nektarine aprikose zwetschge mango ananas melone kiwi granatapfel feige frucht früchte rucola nüsslisalat eisbergsalat süsskartoffel sprossen',
brot:'brot brötchen gipfel croissant toast baguette zopf wrap tortilla fladenbrot pita bagel burgerbrötchen brioche knäckebrot paniermehl',
fleisch:'fleisch hackfleisch gehacktes poulet huhn hähnchen rind schwein kalb lamm speck schinken wurst cervelat salami steak filet geschnetzeltes plätzli cordon entrecôte trute lachs thunfisch fisch crevetten garnelen forelle dorsch pouletbrust rindshack bratwurst wienerli aufschnitt mostbröckli chorizo tofu quorn',
milch:'milch butter rahm sahne joghurt quark käse mozzarella parmesan feta gruyère greyerzer emmentaler frischkäse mascarpone ricotta schmand crème halbrahm vollrahm sauerrahm hüttenkäse ei eier reibkäse kefir buttermilch halloumi margarine raclette blätterteig pizzateig kuchenteig hafermilch cream',
vorrat:'pasta teigwaren spaghetti penne nudeln lasagne hörnli reis risotto couscous bulgur quinoa polenta linsen kichererbsen kidneybohnen dosentomaten pelati passata tomatenmark tomatenpüree tomatensauce kokosmilch konserve müsli haferflocken cornflakes gnocchi knöpfli spätzli ravioli tortellini maiskörner schwarze_bohnen gehackte_tomaten passierte_tomaten fertigsuppe thunfisch_dose honig konfitüre erdnussbutter',
gewuerz:'salz pfeffer paprikapulver curry kurkuma zimt muskat oregano gewürz bouillon brühe öl olivenöl rapsöl sesamöl sonnenblumenöl essig weinessig balsamico senf ketchup mayonnaise mayo sojasauce sauce tabasco pesto kreuzkümmel lorbeer nelken chiliflocken currypaste currypulver zwiebelpulver knoblauchpulver sambal worcester',
backen:'mehl zucker backpulver hefe vanille vanillezucker puderzucker schokolade schoggi kakao mandeln nüsse haselnüsse walnüsse cashew rosinen kekse guetzli biskuit chips snack gummibärchen glace maizena speisestärke gelatine natron kuchen sesam kokosraspel pinienkerne riegel popcorn',
tk:'tiefkühl tk gefroren pommes fischstäbchen tiefkühlpizza eis glacé rahmglace',
getraenk:'mineral mineralwasser cola saft orangensaft apfelsaft bier wein rotwein weisswein prosecco sirup eistee kaffee kaffeebohnen kaffeekapseln tee rivella limonade energy schorle gin rum aperol tonic',
haushalt:'wc_papier toilettenpapier haushaltspapier küchenrolle waschmittel weichspüler abwaschmittel spülmittel geschirrspül putzmittel reiniger schwamm abfallsack kehrichtsack müllsack alufolie frischhaltefolie backpapier serviette taschentuch taschentücher shampoo duschgel seife zahnpasta zahnbürste deo rasier windel tampon binden creme sonnencreme pflaster batterie glühbirne kerze katzenfutter katzensand hundefutter handschuhe'};
const KL=Object.entries(KW).flatMap(([c,w])=>w.split(' ').map(k=>[k.replace(/_/g,' '),c])).sort((a,b)=>b[0].length-a[0].length);
const nkey=s=>{let k=String(s).toLowerCase().replace(/\(.*?\)/g,'').split(',')[0].trim().replace(/^(frische[rsn]?|grosse[rsn]?|kleine[rsn]?|rote[rsn]?)\s+(?=\S)/,(m,a)=>a.startsWith('rote')?m:'').replace(/\s+/g,' ');if(k==='eier')k='ei';return k.length>4?k.replace(/(en|n|e)$/,''):k};
function catOf(name){const s=CM.get(nkey(name));if(s)return s;const l=String(name).toLowerCase().replace(/-/g,' '),w=l.split(/[^a-zäöüéèàçß]+/);
  for(const[k,c]of KL)if(k.length<=3?w.some(x=>x===k||(k==='öl'&&x.endsWith(k))):l.includes(k))return c;return 'sonst'}
const UN={g:'g',gr:'g',gramm:'g',kg:'kg',mg:'mg',ml:'ml',cl:'cl',dl:'dl',l:'l',liter:'l',el:'EL',esslöffel:'EL',tl:'TL',teelöffel:'TL',kl:'TL',stk:'',stück:'',pkg:'Pack',pck:'Pack',packung:'Pack',packungen:'Pack',pack:'Pack',päckchen:'Pack',dose:'Dose',dosen:'Dose',bund:'Bund',zehe:'Zehe',zehen:'Zehe',prise:'Prise',prisen:'Prise',glas:'Glas',gläser:'Glas',becher:'Becher',scheibe:'Scheibe',scheiben:'Scheibe',tasse:'Tasse',tassen:'Tasse',flasche:'Flasche',flaschen:'Flasche',beutel:'Beutel',würfel:'Würfel',msp:'Msp',tube:'Tube',tuben:'Tube',rolle:'Rolle',rollen:'Rolle',handvoll:'Handvoll'};
const FRC={'½':.5,'¼':.25,'¾':.75,'⅓':1/3,'⅔':2/3,'⅛':.125};
/* «500 g Hackfleisch», «1/2 Bund Petersilie», «2 Zwiebeln», «Salz» */
function parseIng(line){let s=line.replace(/^[\s\-–•*]+/,'').trim();if(!s)return null;
  let a=null;const m=s.match(/^(?:ca\.?\s*)?(?:(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+)?\s*([½¼¾⅓⅔⅛])|(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?)/);
  if(m){const f=x=>Number(String(x).replace(',','.'));
    a=m[1]?+m[1]+m[2]/m[3]:m[4]?m[4]/m[5]:m[7]?+(m[6]||0)+FRC[m[7]]:f(m[9]||m[8]);
    const rest=s.slice(m[0].length);if(/^[%.\d]/.test(rest)||!isFinite(a)){a=null}else s=rest.trim()}
  let u='';if(a!=null){const q=s.match(/^([a-zäöü]+)\.?(?=\s|$)/i);if(q&&q[1].toLowerCase() in UN&&s.length>q[0].length){u=UN[q[1].toLowerCase()];s=s.slice(q[0].length).trim()}}
  return s?{amount:a,unit:u,name:s}:null}
const BASE={kg:['g',1000],mg:['g',.001],l:['ml',1000],dl:['ml',100],cl:['ml',10]};
const norm=i=>{if(i.unit==='Prise')return{...i,amount:null,unit:''};const b=BASE[i.unit];return b&&i.amount!=null?{...i,amount:i.amount*b[1],unit:b[0]}:{...i}};
const q=v=>Number((Math.round(v*100)/100).toFixed(v>=100?0:v>=10?1:2)).toLocaleString('de-CH');
function qty(i){if(i.amount==null)return'';let a=i.amount,u=i.unit||'';if(u==='g'&&a>=1000){a/=1000;u='kg'}else if(u==='ml'&&a>=1000){a/=1000;u='l'}else if(u==='ml'&&a>=100){a/=100;u='dl'}return q(a)+(u?' '+u:'')}
const line=i=>[qty(i),i.name].filter(Boolean).join(' ');
/* Zutaten zusammenzählen und auf die Liste setzen; gibt eine Rückgängig-Funktion zurück */
function toShop(list){const m=new Map(),undo=[];
  for(const x of list){const i=norm(x),k=nkey(i.name)+'|'+(i.unit||'');
    if(!m.has(k)){const ex=all('shop').find(s=>!s.done&&nkey(s.name)+'|'+(s.unit||'')===k);
      m.set(k,ex?{id:ex.id,o:{...ex,src:[...(ex.src||[])]},old:ex}:{id:uid()+m.size,o:{name:i.name,amount:null,unit:i.unit||'',cat:catOf(i.name),done:false,src:[],at:Date.now()},old:null})}
    const e=m.get(k).o;if(i.amount!=null)e.amount=(e.amount||0)+i.amount;if(i.src&&!e.src.includes(i.src))e.src.push(i.src)}
  for(const e of m.values()){put('shop',e.id,e.o);undo.push(()=>e.old?put('shop',e.id,e.old):del('shop',e.id))}
  return()=>undo.forEach(f=>f())}
const recIngs=(r,n)=>(r.ings||[]).filter(i=>!/^(leitungs)?wasser$/i.test(i.name.trim())).map(i=>({...i,amount:i.amount==null?null:i.amount*n/(r.serv||4),src:r.name}));

/* ───────── Kalender ───────── */
const EK={termin:'Termin',training:'Training',ausgang:'Ausgang',arbeit:'Arbeit',ferien:'Ferien',familie:'Familie & Freunde'};
const RP={none:'Einmalig',w1:'Jede Woche',w2:'Alle 2 Wochen',m1:'Jeden Monat',y1:'Jedes Jahr'};
function starts(e,s){if(s<e.date||(e.until&&s>e.until)||e.skip?.includes(s))return false;const n=diff(e.date,s);
  switch(e.repeat){case'w1':return n%7===0;case'w2':return n%14===0;
    case'm1':case'y1':{const[y,m]=e.date.split('-').map(Number),[Y,M]=s.split('-').map(Number),k=(Y-y)*12+M-m;return(e.repeat==='m1'||k%12===0)&&addM(e.date,k)===s}
    default:return n===0}}
function occ(e,d){const len=Math.min(60,e.end&&e.end>e.date?diff(e.date,e.end):0);for(let i=0;i<=len;i++){const s=addD(d,-i);if(starts(e,s))return s}return null}
const bdOn=(b,y)=>`${y}-${p2(b.month)}-${p2(Math.min(b.day,last(y,b.month)))}`;
const bdNext=b=>{const t=today(),y=+t.slice(0,4),d=bdOn(b,y);return d>=t?d:bdOn(b,y+1)};
function onDay(d){const f=U.who,ok=ids=>!f||!ids?.length||ids.includes(f);
  return[...all('birthdays').filter(b=>bdOn(b,+d.slice(0,4))===d).map(b=>({k:'b',id:b.id,t:'Geburtstag '+b.name,s:b.year?`wird ${+d.slice(0,4)-b.year}`:'',c:'#ff9fc6',o:'0'})),
    ...(KALENDER?all('events'):[]).flatMap(e=>{const s=ok(e.people)&&occ(e,d);return s?[{k:'e',id:e.id,s0:s,t:e.title,s:[e.time&&s===d?e.time+(e.to?'–'+e.to:''):'ganztags',EK[e.kind],e.place].filter(Boolean).join(' · '),p:e.people,c:col(who(e.people?.length===1?e.people[0]:'all')),o:'1'+(s===d&&e.time||'')}]:[]}),
    ...all('todos').filter(t=>!t.done&&t.due===d&&ok(t.person&&t.person!=='all'?[t.person]:[])).map(t=>({k:'t',id:t.id,t:t.title,s:'Fällig',p:[t.person||'all'],c:'#d2321d',o:'2'}))].sort((a,b)=>a.o<b.o?-1:a.o>b.o?1:0)}
const dayRow=x=>`<button class="row" data-a="${x.k==='b'?'bday':x.k==='t'?'todo':'event'}" data-id="${esc(x.id)}" data-d="${x.s0||''}"><span class="dot" style="background:${x.c}"></span><span class="g"><span class="t">${esc(x.t)}</span>${x.s?`<span class="s">${esc(x.s)}</span>`:''}</span>${x.p?avs(x.p):''}</button>`;
const pips=(l,n)=>`<span class="pips">${l.slice(0,n).map(x=>`<i style="background:${x.c}"></i>`).join('')}</span>`;

/* ───────── Ansichten ───────── */
const U={tab:'heute',sub:{geld:'budget',einkauf:'liste',zuhause:'anstehend'},page:null,day:today(),month:today().slice(0,7),who:'',per:1,pick:{},off:{},serv:{},smonth:today().slice(0,7),find:'',me:''};
try{const s=JSON.parse(localStorage.getItem('haushalt-ui')||'{}');U.me=s.me||'';if(s.sub)Object.assign(U.sub,s.sub)}catch{}
const remember=()=>{try{localStorage.setItem('haushalt-ui',JSON.stringify({me:U.me,sub:U.sub}))}catch{}};
const TABS=[['heute','Heute'],['geld','Geld'],['einkauf','Einkauf'],...(KALENDER?[['kalender','Kalender']]:[]),['zuhause','Zuhause']];
const SUBS={geld:[['budget','Budget'],['teilen','Aufteilung'],['sparen','Erspartes']],einkauf:[['liste','Liste'],['rezepte','Rezepte']],zuhause:[['anstehend','Anstehend'],['listen','Listen'],['geb','Geburtstage'],['wir','Wir']]};
const seg=t=>`<div class="seg">${SUBS[t].map(([k,l])=>`<button data-a="sub" data-id="${k}" aria-pressed="${U.sub[t]===k}">${l}</button>`).join('')}</div>`;
const empty=(b,t,a,l,x='')=>`<div class="empty"><b>${b}</b>${t}${a?`<br><button class="btn" data-a="${a}" ${x}>${l}</button>`:''}</div>`;
const head=(t,a,l='+ Neu',x='')=>`<div class="hd"><h2>${t}</h2>${a?`<button class="add" data-a="${a}" ${x}>${l}</button>`:''}</div>`;

function budget(){const inc=all('income'),c=all('costs'),o=all('orders'),g={fix:[],jahr:[],variabel:[]};c.forEach(x=>g[grp(x)].push(x));Object.values(g).forEach(l=>l.sort(by('name')));
  const t={inc:sum(inc,mth),fix:sum(g.fix,mth),jahr:sum(g.jahr,mth),variabel:sum(g.variabel,mth),spar:sum(o,x=>x.amount)};t.rest=t.inc-t.fix-t.jahr-t.variabel-t.spar;return{g,t}}
/* Aufteilung: Gewicht pro Person nach gewählter Art; f = Anteil 0..1 */
function shares(){const st=one('meta','settings')||{},mode=st.split||'equal',l=ppl().map(p=>({p,pens:Number(p.pens)||0,inc:sum(all('income').filter(i=>i.person===p.id),mth)})),inc=sum(l,x=>x.inc);
  const earn=l.some(x=>x.inc>0),eq=x=>earn?+(x.inc>0):1,w={income:x=>x.inc,pensum:x=>x.pens,own:x=>Number(st.shares?.[x.p.id])||0,equal:eq}[mode]||eq;
  let t=sum(l,w),ok=t>0;const g=ok?w:eq;t=ok?t:sum(l,eq);return{mode,ok,inc,l:l.map(x=>({...x,f:t?g(x)/t:0}))}}
/* auf Rappen genau teilen: Rundungsrest geht an die letzte beteiligte Person */
function split(v,l){const c=Math.round(v*100),a=l.map(x=>Math.round(c*x.f)),k=l.map(x=>x.f>0).lastIndexOf(true);if(k>=0)a[k]+=c-a.reduce((x,y)=>x+y,0);return a.map(x=>x/100)}
const jointItems=()=>[...all('costs').filter(c=>who(c.person)===JOINT).map(c=>({name:c.name,m:mth(c)})),...all('orders').filter(o=>who(o.payer)===JOINT).map(o=>({name:'Sparen: '+(one('accounts',o.account)?.name||'Dauerauftrag'),m:Number(o.amount)||0}))].sort((a,b)=>b.m-a.m);
const spent=(id,m)=>sum(all('spends').filter(s=>s.cost===id&&s.date.startsWith(m)),s=>s.amount);
const wealth=()=>{const a=all('accounts').map(x=>({...x,bal:balance(x)}));return{a,tot:sum(a,x=>x.bal)}};

const V={
heute(){const t=today(),ps=ppl();if(!ps.length)return V.start();
  const wk=[...Array(7)].map((_,i)=>addD(t,i));if(!wk.includes(U.day))U.day=t;const l=onDay(U.day);
  const bs=all('birthdays').map(b=>({b,d:bdNext(b)})).filter(x=>diff(t,x.d)<=(x.b.lead??7)).sort(by('d'));
  const ts=all('todos').filter(x=>!x.done&&x.due&&diff(t,x.due)<=(x.lead??7)).sort(by('due'));
  const dues=all('costs').filter(c=>grp(c)==='jahr'&&+c.due===+t.slice(5,7));
  const w=wealth(),sh=all('shop').filter(x=>!x.done).length,bu=budget(),v=bu.t.variabel-sum(bu.g.variabel,c=>spent(c.id,t.slice(0,7)));
  return `<div class="top"><p class="s" style="margin:0 0 10px">${WDL[dt(t).getDay()]}, ${dt(t).getDate()}. ${MO[dt(t).getMonth()]}</p><div class="week">${wk.map(d=>`<button data-a="day" data-id="${d}" aria-pressed="${d===U.day}" aria-label="${day(d)}"><span class="d">${WD[dt(d).getDay()]}</span><span class="num">${dt(d).getDate()}</span>${pips(onDay(d),4)}</button>`).join('')}</div></div>
  <section class="sec">${head(U.day===t?'Heute':day(U.day),KALENDER?'event':'todo',KALENDER?'+ Termin':'+ Aufgabe',`data-d="${U.day}"`)}${l.map(dayRow).join('')||'<p class="note">Nichts fällig.</p>'}</section>
  ${bs.length||ts.length||dues.length?`<section class="sec">${head('Denk dran')}${bs.map(({b,d})=>`<div class="row"><span class="g"><button data-a="bday" data-id="${esc(b.id)}"><span class="t">Geburtstag ${esc(b.name)}</span><span class="s">${day(d)} · <span class="${diff(t,d)<3?'hot':''}">${rel(d)}</span>${b.year?` · wird ${+d.slice(0,4)-b.year}`:''}</span></button></span><button class="ic" data-a="gift" data-id="${esc(b.id)}" aria-label="Geschenkideen">🎁</button></div>`).join('')}${ts.map(todoRow).join('')}${dues.map(c=>`<button class="row" data-a="cost" data-id="${esc(c.id)}"><span class="g"><span class="t">${esc(c.name)}</span><span class="s">Diesen Monat fällig</span></span><span class="n">${fr(c.amount)}</span></button>`).join('')}</section>`:''}
  <section class="sec">${head('Auf einen Blick')}
  <button class="row" data-a="go" data-id="einkauf/liste"><span class="g t">Einkaufsliste</span><span class="n">${sh?sh+' Artikel':'leer'}</span></button>
  <button class="row" data-a="go" data-id="geld/budget"><span class="g t">Variables Budget übrig</span><span class="n${v<0?' hot':''}">${bu.g.variabel.length?fr0(v):'–'}</span></button>
  <button class="row" data-a="go" data-id="geld/sparen"><span class="g t">Zusammen gespart</span><span class="n">${w.a.length?fr0(w.tot):'–'}</span></button></section>`},
start(){return `<div class="top" style="padding-block:28px"><p class="big" style="white-space:normal">Wer wohnt hier?</p><p style="margin:12px 0 0;font-size:17px">Trag zuerst alle Personen ein. Danach kannst du Budget, Erspartes und Aufgaben jemandem zuordnen.</p><div class="acts"><button class="btn" data-a="person">Erste Person eintragen</button></div></div>
  <section class="sec">${head('Das ist drin')}${[['Geld','Einkommen, monatliche, jährliche und variable Kosten, Erspartes und Anlagen'],['Einkauf','Rezepte sammeln und mehrere auf einmal auf die Einkaufsliste setzen, sortiert nach Warengruppe'],['Zuhause','Anstehendes, eigene Listen, Geburtstage mit Geschenkideen']].map(([a,b])=>`<div class="row"><span class="g"><span class="t">${a}</span><span class="s">${b}</span></span></div>`).join('')}</section>`},

geld(){return V[U.sub.geld]?.()||V.budget()},
budget(){const{g,t}=budget(),k=U.per,seen=all('income').length||all('costs').length;
  const parts=[['Fixkosten',t.fix,'#ff9466'],['Jährliche, anteilig',t.jahr,'#c8a4ff'],['Variabel',t.variabel,'#62c6f5'],['Sparen',t.spar,'#8edb7d']],tot=Math.max(t.inc,t.fix+t.jahr+t.variabel+t.spar)||1;
  const row=c=>`<button class="row" data-a="cost" data-id="${esc(c.id)}">${av(c.person,1)}<span class="g"><span class="t">${esc(c.name)}</span>${c.freq&&c.freq!=='monat'?`<span class="s">${fr(c.amount)} ${FQ[c.freq][0]}${c.due?' · '+MO[c.due-1]:''}</span>`:''}</span><span class="n">${fr(mth(c)*k)}</span></button>`;
  const sec=(id,sug)=>{const have=new Set(all('costs').map(c=>c.name.toLowerCase())),s=sug.filter(x=>!have.has(x.toLowerCase()));return `<section class="sec">${head(COST_T[id],'cost','+ Neu',`data-g="${id}"`)}${g[id].map(id==='variabel'?vrow:row).join('')}${g[id].length<3?`<div class="chips">${s.map(x=>`<button class="chip" data-a="cost" data-g="${id}" data-n="${x}">${x}</button>`).join('')}</div>`:''}${g[id].length?`<p class="note">Total ${fr(t[id]*k)} pro ${k===1?'Monat':'Jahr'}${id==='jahr'&&k===1?'. So viel solltest du jeden Monat beiseitelegen.':''}</p>`:''}</section>`};
  const sm=U.smonth,vrow=c=>{const s=spent(c.id,sm),b=mth(c);return `<div class="row"><span class="g"><button data-a="page" data-k="cost" data-id="${esc(c.id)}"><span class="t">${esc(c.name)}</span><span class="s">${fr(s)} von ${fr(b)} im ${MO[+sm.slice(5)-1]}</span><div class="meter"><i class="${s>b?'over':''}" style="width:${Math.min(100,b?s/b*100:s?100:0)}%"></i></div></button></span><button class="add" data-a="spend" data-c="${esc(c.id)}">+ Ausgabe</button></div>`};
  return `<div class="top">${seg('geld')}<p class="s">Bleibt pro ${k===1?'Monat':'Jahr'} übrig</p><p class="big">${fr0(t.rest*k)}</p>${seen?`<div class="bar">${parts.map(p=>`<i style="width:${p[1]/tot*100}%;background:${p[2]}"></i>`).join('')}</div>`:''}</div>
  <section class="sec"><div class="chips" style="margin:0 0 8px">${[[1,'Pro Monat'],[12,'Pro Jahr']].map(([v,l])=>`<button class="chip" data-a="per" data-id="${v}" aria-pressed="${k===v}">${l}</button>`).join('')}</div>
  ${seen?`<div class="row"><span class="dot" style="background:var(--btn)"></span><span class="g t">Einkommen</span><span class="n">${fr(t.inc*k)}</span></div>${parts.map(p=>`<div class="row"><span class="dot" style="background:${p[2]}"></span><span class="g t">${p[0]}</span><span class="n">– ${fr(p[1]*k)}</span></div>`).join('')}`:''}</section>
  <section class="sec">${head('Einkommen','income')}${[...all('income')].sort(by('name')).map(c=>`<button class="row" data-a="income" data-id="${esc(c.id)}">${av(c.person,1)}<span class="g"><span class="t">${esc(c.name)}</span><span class="s">${esc(who(c.person).name)}${c.freq!=='monat'?` · ${fr(c.amount)} ${FQ[c.freq]?.[0]||''}`:''}</span></span><span class="n">${fr(mth(c)*k)}</span></button>`).join('')||'<p class="note">Trag ein, wer wie viel verdient (netto). 13. Monatslohn als eigenen Eintrag «jährlich».</p>'}</section>
  ${sec('fix',['Miete','Krankenkasse','Strom','Internet','Handy-Abo','Streaming'])}${sec('jahr',['Steuern','Autoversicherung','Hausratversicherung','Serafe','Ferien'])}
  <div class="sec" style="padding-bottom:0"><div class="mnav"><button data-a="sm" data-id="-1" aria-label="Voriger Monat">${svg('l')}</button><h2>Ausgaben ${MO[+sm.slice(5)-1]} ${sm.slice(0,4)}</h2><button data-a="sm" data-id="1" aria-label="Nächster Monat">${svg('r')}</button></div></div>
  ${sec('variabel',['Lebensmittel','Auswärts essen','Kleider','Benzin','Freizeit','Geschenke'])}
  ${ppl().length>1&&seen?`<section class="sec"><button class="row" data-a="go" data-id="geld/teilen"><span class="g"><span class="t">Wer zahlt wie viel?</span><span class="s">Gemeinsame Kosten nach Einkommen, Pensum oder eigenen Prozenten aufteilen</span></span>${svg('r')}</button></section>`:''}`},
teilen(){const ps=ppl(),k=U.per,S=shares(),j=jointItems(),tot=sum(j,x=>x.m),pc=f=>nf(Math.round(f*1000)/10,Number.isInteger(Math.round(f*1000)/10)?0:1)+' %';
  const modes=[['income','Nach Einkommen'],['pensum','Nach Pensum'],['equal','Gleich'],['own','Eigene Prozente']],sumBy=ps.map(()=>0),per=j.map(x=>{const a=split(x.m*k,S.l);a.forEach((v,i)=>sumBy[i]+=v);return a});
  if(ps.length<2)return `<div class="top">${seg('geld')}<p class="s">Hier siehst du, wer welchen Anteil der gemeinsamen Kosten zahlt.</p></div><section class="sec">${empty('Es braucht zwei Personen','Trag zuerst alle ein, die sich die Kosten teilen.','person','Person eintragen')}</section>`;
  return `<div class="top">${seg('geld')}<p class="s">Gemeinsame Kosten pro ${k===1?'Monat':'Jahr'}</p><p class="big">${fr0(tot*k)}</p>${S.ok?`<div class="bar">${S.l.map(x=>`<i style="width:${x.f*100}%;background:${col(x.p)}"></i>`).join('')}</div>`:''}</div>
  <section class="sec">${head('Wie wird geteilt?')}<div class="chips" style="margin:0 0 6px">${modes.map(([v,l])=>`<button class="chip" data-a="split" data-id="${v}" aria-pressed="${S.mode===v}">${l}</button>`).join('')}</div>
  ${S.ok?'':`<p class="note hot">${{income:'Trag zuerst unter «Budget» ein, wer wie viel verdient. Bis dahin wird gleich geteilt.',pensum:'Trag zuerst die Pensen ein. Bis dahin wird gleich geteilt.',own:'Leg zuerst eure Prozente fest. Bis dahin wird gleich geteilt.'}[S.mode]||''}</p>`}
  ${S.l.filter(x=>x.f||x.inc||x.pens).map(x=>`<div class="row">${av(x.p.id)}<span class="g"><span class="t">${esc(x.p.name)}</span><span class="s">${[x.pens?'Pensum '+nf(x.pens,0)+' %':'',x.inc?pc(x.inc/S.inc)+' des Einkommens':''].filter(Boolean).join(' · ')||'noch keine Angaben'}</span></span><span class="n">zahlt ${pc(x.f)}</span></div>`).join('')}
  <div class="acts"><button class="btn l" data-a="pensum">Pensum eintragen</button>${S.mode==='own'?'<button class="btn" data-a="anteile">Prozente festlegen</button>':''}</div>
  ${S.mode==='pensum'?'<p class="note">Das Pensum sagt nichts über den Lohn. Verdient ihr pro Stunde verschieden viel, ist «Nach Einkommen» meist fairer.</p>':''}</section>
  <section class="sec"><div class="chips" style="margin:0 0 18px">${[[1,'Pro Monat'],[12,'Pro Jahr']].map(([v,l])=>`<button class="chip" data-a="per" data-id="${v}" aria-pressed="${k===v}">${l}</button>`).join('')}</div>${head('Wer zahlt was')}
  ${j.map((x,n)=>`<div class="per"><b>${esc(x.name)}</b><b style="text-align:end">${fr(x.m*k)}</b>${S.l.map((y,i)=>y.f?`<span class="s" style="display:flex;align-items:center;gap:8px"><i class="dot" style="background:${col(y.p)}"></i>${esc(y.p.name)}</span><span style="text-align:end">${fr(per[n][i])}</span>`:'').join('')}</div>`).join('')||'<p class="note">Noch keine gemeinsamen Kosten. Stell beim Erfassen «Wer zahlt» auf «Gemeinsam».</p>'}</section>
  <section class="sec">${head('Was jedem bleibt')}${S.l.map((x,i)=>{const own=(sum(all('costs').filter(c=>c.person===x.p.id),mth)+sum(all('orders').filter(o=>o.payer===x.p.id),o=>o.amount))*k,inc=x.inc*k,rest=inc-own-sumBy[i];return !x.inc&&!own&&!x.f?'':`<div class="per"><span class="h">${av(x.p.id,1)}${esc(x.p.name)}</span><span>Einkommen</span><span style="text-align:end">${fr(inc)}</span><span>Anteil an Gemeinsamem</span><span style="text-align:end">– ${fr(sumBy[i])}</span><span>Eigene Kosten und Sparen</span><span style="text-align:end">– ${fr(own)}</span><b>Bleibt</b><b style="text-align:end" class="${rest<0?'hot':''}">${fr(rest)}</b></div>`}).join('')}<p class="note">Tipp: Überweist euren Anteil jeden Monat auf ein gemeinsames Konto, dann geht es von selbst auf.</p></section>`},
sparen(){const{a,tot}=wealth(),inv=sum(a.filter(x=>x.type==='invest'),x=>x.bal),mo=sum(all('orders'),o=>o.amount),y=addM(today(),12),fut=sum(all('accounts'),x=>balance(x,y));
  const gs=[...ppl(),JOINT].map(p=>({p,l:a.filter(x=>who(x.person).id===p.id).sort(by('name'))})).filter(x=>x.l.length||x.p!==JOINT);
  const lost=a.filter(x=>!gs.some(g=>g.l.includes(x)));if(lost.length)gs.push({p:{id:'?',name:'Ohne Person',color:'#c9c0cc'},l:lost});
  return `<div class="top">${seg('geld')}<p class="s">Zusammen gespart</p><p class="big">${fr0(tot)}</p>${tot>0?`<div class="bar">${gs.map(g=>`<i style="width:${Math.max(0,sum(g.l,x=>x.bal))/tot*100}%;background:${col(g.p)}"></i>`).join('')}</div>`:''}${inv?`<p class="s" style="margin:8px 0 0">davon investiert ${fr0(inv)}</p>`:''}</div>
  ${mo?`<section class="sec"><div class="row"><span class="g"><span class="t">In 12 Monaten</span><span class="s">Mit ${fr(mo)} pro Monat aus Daueraufträgen, ohne Kursgewinne</span></span><span class="n">${fr0(fut)}</span></div></section>`:''}
  ${a.length?'':`<section class="sec">${empty('Noch nichts eingetragen','Leg für jedes Sparkonto oder Depot einen Eintrag mit dem heutigen Stand an. Mit einem Dauerauftrag wächst der Betrag danach von selbst.','account','Konto oder Anlage eintragen')}</section>`}
  ${gs.filter(g=>g.l.length).map(g=>`<section class="sec"><div class="hd">${av(g.p.id)}<h2>${esc(g.p.name)}</h2><b>${fr(sum(g.l,x=>x.bal))}</b></div>${g.l.map(x=>{const os=all('orders').filter(o=>o.account===x.id);return `<button class="row" data-a="account" data-id="${esc(x.id)}"><span class="g"><span class="t">${esc(x.name)}</span><span class="s">${AT[x.type]||''} · zuletzt angepasst ${day(x.baseDate)}</span></span><span class="n">${fr(x.bal)}</span></button>${os.map(o=>`<button class="row" style="padding-inline-start:20px" data-a="order" data-id="${esc(o.id)}"><span class="g"><span class="s">Dauerauftrag am ${o.day}. · nächste Buchung ${nextBook(o)?day(nextBook(o)):'offen'}</span></span><span class="n">+ ${fr(o.amount)}</span></button>`).join('')}`}).join('')}</section>`).join('')}
  ${a.length?`<section class="sec"><div class="acts"><button class="btn" data-a="account">+ Konto oder Anlage</button><button class="btn l" data-a="order">+ Dauerauftrag</button></div><p class="note">Antippen, um den Stand anzupassen, zum Beispiel wenn sich der Wert deiner Anlagen geändert hat.</p></section>`:''}`},

einkauf(){return U.sub.einkauf==='liste'?V.liste():V.rezepte()},
liste(){const s=all('shop'),op=s.filter(x=>!x.done),dn=s.filter(x=>x.done).sort(by('name'));
  const r=i=>`<div class="row${i.done?' done':''}"><button class="ck" role="checkbox" aria-checked="${!!i.done}" data-a="shopck" data-id="${esc(i.id)}" aria-label="${esc(i.name)}"></button><span class="g"><button data-a="shopit" data-id="${esc(i.id)}"><span class="t">${esc(i.name)}</span>${i.src?.length?`<span class="s">${esc(i.src.join(', '))}</span>`:''}</button></span><span class="n">${esc(qty(i))}</span></div>`;
  return `<div class="top">${seg('einkauf')}<p class="big">${op.length?op.length+' offen':s.length?'Alles im Wagen':'Liste ist leer'}</p></div><section class="sec" style="padding-top:4px">
  ${s.length?'':`<div style="padding-top:18px">${empty('Was fehlt?','Tipp unten etwas ein, auch mehreres mit Komma: «2 l Milch, Brot, 500 g Hackfleisch». Oder setz ganze Rezepte auf die Liste.','go','Zu den Rezepten','data-id="einkauf/rezepte"')}</div>`}
  ${CATS.map(([k,l,c])=>{const x=op.filter(i=>(CATS.some(z=>z[0]===i.cat)?i.cat:'sonst')===k).sort(by('name'));return x.length?`<h3 class="cat" style="background:${c}">${l}</h3>${x.map(r).join('')}`:''}).join('')}
  ${dn.length?`<div class="hd" style="margin-top:24px"><h2>Im Wagen</h2><button class="add" data-a="shopclr">Aufräumen</button></div>${dn.map(r).join('')}`:''}</section>`},
rezepte(){const f=U.find.toLowerCase(),rs=[...all('recipes')].sort(by('name')).filter(r=>!f||r.name.toLowerCase().includes(f)||(r.ings||[]).some(i=>i.name.toLowerCase().includes(f)));
  return `<div class="top">${seg('einkauf')}<div style="display:flex;gap:12px;align-items:center"><p class="s" style="flex:1;margin:0">Wähle mit + die Rezepte aus, die ihr kochen wollt. Danach kommen alle Zutaten auf einmal auf die Liste.</p></div></div>
  <section class="sec">${head(all('recipes').length===1?'1 Rezept':all('recipes').length+' Rezepte','recipe','+ Rezept')}
  ${all('recipes').length?rs.map(r=>{const n=U.pick[r.id];return `<div class="row"><span class="g"><button data-a="page" data-k="recipe" data-id="${esc(r.id)}"><span class="t">${esc(r.name)}</span><span class="s">Für ${r.serv} · ${(r.ings||[]).length} Zutaten${r.time?' · '+esc(r.time)+' Min.':''}</span></button></span>${n?`<span class="step"><button data-a="pickn" data-id="${esc(r.id)}" data-n="-1" aria-label="Weniger Personen">–</button><b>${n}</b><button data-a="pickn" data-id="${esc(r.id)}" data-n="1" aria-label="Mehr Personen">+</button></span>`:`<button class="add" data-a="pickn" data-id="${esc(r.id)}" data-n="0" aria-label="${esc(r.name)} auswählen">+</button>`}</div>`}).join('')||'<p class="note">Kein Rezept gefunden.</p>':empty('Euer Kochbuch','Zutaten kannst du einfach untereinander hineinschreiben oder einfügen. Die Mengen rechnet die App später auf eure Personenzahl um.','recipe','Erstes Rezept speichern')}</section>`},

kalender(){const m=U.month,f=m+'-01',o=(dt(f).getDay()+6)%7,n=Math.ceil((o+last(+m.slice(0,4),+m.slice(5)))/7)*7,l=onDay(U.day),t=today();
  return `<div class="top"><div class="mnav"><button data-a="mon" data-id="-1" aria-label="Voriger Monat">${svg('l')}</button><h2>${MO[+m.slice(5)-1]} ${m.slice(0,4)}</h2><button data-a="mon" data-id="1" aria-label="Nächster Monat">${svg('r')}</button></div>
  <div class="mon">${['Mo','Di','Mi','Do','Fr','Sa','So'].map(x=>`<span>${x}</span>`).join('')}${[...Array(n)].map((_,i)=>{const d=addD(f,i-o);return `<button data-a="day" data-id="${d}" aria-pressed="${d===U.day}" aria-label="${day(d)}" class="${d.slice(0,7)!==m?'o':''}${d===t?' now':''}">${dt(d).getDate()}${pips(onDay(d),3)}</button>`}).join('')}</div>
  ${ppl().length>1?`<div class="chips"><button class="chip" data-a="who" data-id="" aria-pressed="${!U.who}">Alle</button>${ppl().map(p=>`<button class="chip" data-a="who" data-id="${esc(p.id)}" aria-pressed="${U.who===p.id}"><span style="display:flex;align-items:center;gap:8px"><i class="dot" style="background:${col(p)}"></i>${esc(p.name)}</span></button>`).join('')}</div>`:''}</div>
  <section class="sec">${head(U.day===t?'Heute':day(U.day),'event','+ Termin',`data-d="${U.day}"`)}${l.map(dayRow).join('')||'<p class="note">Nichts eingetragen.</p>'}</section>`},

zuhause(){return V[U.sub.zuhause]()},
anstehend(){const a=all('todos'),op=a.filter(t=>!t.done).sort((x,y)=>(x.due||'9')<(y.due||'9')?-1:1),dn=a.filter(t=>t.done).sort((x,y)=>(y.doneAt||0)-(x.doneAt||0)),od=op.filter(t=>t.due&&t.due<today()).length;
  return `<div class="top">${seg('zuhause')}<p class="big">${op.length?op.length+' offen':'Alles erledigt'}</p>${od?`<p class="s">${od} überfällig</p>`:''}</div><section class="sec">${head('Anstehend','todo')}${op.map(todoRow).join('')}${op.length<3?`<div class="chips">${['Auto in den Service','Reifen wechseln','Zahnarzt','Steuererklärung','Heizung entlüften'].filter(x=>!a.some(t=>t.title===x)).map(x=>`<button class="chip" data-a="todo" data-n="${x}">${x}</button>`).join('')}</div>`:''}</section>
  ${dn.length?`<section class="sec"><div class="hd"><h2>Erledigt</h2><button class="add" data-a="todoclr">Aufräumen</button></div>${dn.slice(0,20).map(todoRow).join('')}</section>`:''}`},
listen(){const ls=[...all('lists')].sort(by('name'));return `<div class="top">${seg('zuhause')}<p class="s">Was braucht ihr noch? Für Wohnung, Garten, Ferien oder Wünsche.</p></div><section class="sec">${head('Listen','list')}${ls.map(l=>{const i=all('items').filter(x=>x.list===l.id),o=i.filter(x=>!x.done);return `<button class="row" data-a="page" data-k="list" data-id="${esc(l.id)}"><span class="g"><span class="t">${esc(l.name)}</span><span class="s">${o.length} offen${sum(o,x=>x.price)?' · ca. '+fr(sum(o,x=>x.price)):''}</span></span>${svg('r')}</button>`}).join('')||empty('Noch keine Liste','Zum Beispiel für Sachen, die ihr für den Haushalt anschaffen wollt.')}<div class="chips">${['Für den Haushalt','Packliste Ferien','Wunschliste'].filter(x=>!ls.some(l=>l.name===x)).map(x=>`<button class="chip" data-a="list" data-n="${x}">${x}</button>`).join('')}</div></section>`},
geb(){const l=all('birthdays').map(b=>({...b,d:bdNext(b)})).sort(by('d')),x=l[0];
  return `<div class="top">${seg('zuhause')}${x?`<p class="s">Als Nächstes, ${rel(x.d)}</p><p class="big" style="white-space:normal;overflow-wrap:anywhere">${esc(x.name)}</p>`:'<p class="s">Erinnerung eine Woche vorher, oder wann du willst.</p>'}</div><section class="sec">${head('Geburtstage','bday')}${l.map(b=>`<div class="row"><span class="g"><button data-a="bday" data-id="${esc(b.id)}"><span class="t">${esc(b.name)}</span><span class="s">${day(b.d)}${b.year?` · wird ${+b.d.slice(0,4)-b.year}`:''} · ${rel(b.d)}${b.gifts?.length?`<br>${b.gifts.map(g=>esc(g.text)+(g.done?' (besorgt)':'')).join(', ')}`:''}</span></button></span><button class="ic" data-a="gift" data-id="${esc(b.id)}" aria-label="Geschenkideen für ${esc(b.name)}">🎁</button></div>`).join('')||empty('Noch keine Geburtstage','Trag Familie und Freunde ein. Mit dem 🎁 daneben hältst du Geschenkideen sofort fest.','bday','Geburtstag eintragen')}</section>`},
wir(){return `<div class="top">${seg('zuhause')}<p class="s">Personen, Einladung und Erinnerungen</p></div><section class="sec">${head('Personen','person')}${ppl().map(p=>`<div class="row">${av(p.id)}<span class="g"><button data-a="person" data-id="${esc(p.id)}"><span class="t">${esc(p.name)}</span>${U.me===p.id?'<span class="s">Das bist du auf diesem Gerät</span>':''}</button></span>${U.me===p.id?'':`<button class="add" data-a="me" data-id="${esc(p.id)}">Das bin ich</button>`}</div>`).join('')||'<p class="note">Noch niemand eingetragen.</p>'}<p class="note">Hier kannst du alle eintragen, auch Kinder ohne eigenes Handy.</p></section>
  <section class="sec">${head('Geräte mit Zugang','invite','+ Einladen')}${members.map(m=>`<button class="row" data-a="gerät" data-id="${esc(m.user_id)}"><span class="g"><span class="t">${esc(m.name)}</span><span class="s">${m.user_id===ses?.uid?'Dieses Gerät · ':''}seit ${day(iso(new Date(m.joined_at)))}</span></span>${svg('r')}</button>`).join('')||'<p class="note">Wird geladen, sobald du online bist.</p>'}<p class="note">Zum Einladen schickst du einen Link. Er gilt 24 Stunden und nur einmal. Alle im Haushalt sehen alles, auch das Geld.</p><div class="acts"><button class="btn l" data-a="renew">Neuer Wiederherstellungscode</button></div></section>
  <section class="sec">${head('Erinnerungen aufs Handy')}<p style="margin:0">Die App erinnert unter «Heute», sobald du sie öffnest. Für eine richtige Mitteilung speicherst du die Kalenderdatei und öffnest sie: Geburtstage und Anstehendes kommen mit Erinnerung in deinen Handy-Kalender. Spätere Änderungen kommen nicht automatisch nach.</p><div class="acts"><button class="btn" data-a="ics">Kalenderdatei speichern</button></div></section>
  <section class="sec">${head('Einstellungen')}<div class="chips" style="margin:0">${['CHF','EUR'].map(c=>`<button class="chip" data-a="cur" data-id="${c}" aria-pressed="${cur()===c}">${c}</button>`).join('')}</div><div class="acts"><button class="btn l" data-a="backup">Sicherung speichern</button><button class="btn l" data-a="restore">Sicherung laden</button></div></section>`},

/* Unterseiten */
p_recipe(id){const r=one('recipes',id);if(!r)return null;const n=U.serv[id]||r.serv||4,off=U.off[id]||[];
  return[r.name,`<div class="top"><p class="s" style="margin:0 0 10px">${r.time?esc(r.time)+' Minuten · ':''}gespeichert für ${r.serv}</p><div style="display:flex;align-items:center;gap:14px"><span class="step" style="color:var(--ink)"><button data-a="serv" data-id="${esc(id)}" data-n="-1" aria-label="Weniger">–</button><b>${n}</b><button data-a="serv" data-id="${esc(id)}" data-n="1" aria-label="Mehr">+</button></span><b>${n===1?'Person':'Personen'}</b></div></div>
  <section class="sec">${head('Zutaten')}${(r.ings||[]).map((i,x)=>`<div class="row${off.includes(x)?' done':''}"><button class="ck" role="checkbox" aria-checked="${!off.includes(x)}" data-a="ing" data-id="${esc(id)}" data-n="${x}" aria-label="${esc(i.name)}"></button><span class="g t">${esc(i.name)}</span><span class="n">${esc(qty({...i,amount:i.amount==null?null:i.amount*n/r.serv}))}</span></div>`).join('')}<p class="note">Häkchen weg bei allem, was ihr schon zuhause habt.</p><div class="acts"><button class="btn w" data-a="rec2shop" data-id="${esc(id)}">Auf die Einkaufsliste</button></div></section>
  ${r.steps?`<section class="sec">${head('Zubereitung')}<p class="steps">${esc(r.steps)}</p></section>`:''}<section class="sec"><button class="btn l" data-a="recipe" data-id="${esc(id)}">Rezept bearbeiten</button></section>`]},
p_cost(id){const c=one('costs',id);if(!c)return null;const m=U.smonth,l=all('spends').filter(s=>s.cost===id&&s.date.startsWith(m)).sort((a,b)=>a.date<b.date?1:-1),s=spent(id,m),b=mth(c);
  return[c.name,`<div class="top"><div class="mnav"><button data-a="sm" data-id="-1" aria-label="Voriger Monat">${svg('l')}</button><h2>${MO[+m.slice(5)-1]} ${m.slice(0,4)}</h2><button data-a="sm" data-id="1" aria-label="Nächster Monat">${svg('r')}</button></div><p class="s">${s>b?'Überzogen um':'Noch übrig'}</p><p class="big">${fr0(Math.abs(b-s))}</p><p class="s" style="margin:6px 0 0">${fr(s)} von ${fr(b)} ausgegeben</p></div><section class="sec">${head('Ausgaben','spend','+ Ausgabe',`data-c="${esc(id)}"`)}${l.map(x=>`<button class="row" data-a="spend" data-id="${esc(x.id)}" data-c="${esc(id)}">${av(x.person,1)}<span class="g"><span class="t">${esc(x.note||c.name)}</span><span class="s">${day(x.date)}</span></span><span class="n">${fr(x.amount)}</span></button>`).join('')||'<p class="note">In diesem Monat noch nichts.</p>'}</section><section class="sec"><button class="btn l" data-a="cost" data-id="${esc(id)}">Budgetposten bearbeiten</button></section>`]},
p_list(id){const l=one('lists',id);if(!l)return null;const i=all('items').filter(x=>x.list===id).sort((a,b)=>(!!a.done-!!b.done)||(a.at||0)-(b.at||0)),pr=sum(i.filter(x=>!x.done),x=>x.price);
  return[l.name,`<div class="top"><p class="big">${i.filter(x=>!x.done).length} offen</p>${pr?`<p class="s">ungefähr ${fr(pr)}</p>`:''}</div><section class="sec">${i.map(x=>`<div class="row${x.done?' done':''}"><button class="ck" role="checkbox" aria-checked="${!!x.done}" data-a="itck" data-id="${esc(x.id)}" aria-label="${esc(x.text)}"></button><span class="g"><button data-a="item" data-id="${esc(x.id)}"><span class="t">${esc(x.text)}</span>${x.note?`<span class="s">${esc(x.note)}</span>`:''}</button></span>${x.price?`<span class="n">${fr(x.price)}</span>`:''}</div>`).join('')||'<p class="note">Noch leer. Tipp unten den ersten Eintrag ein.</p>'}<div class="acts" style="margin-top:20px"><button class="btn l" data-a="list" data-id="${esc(id)}">Liste umbenennen oder löschen</button></div></section>`]}
};
function todoRow(t){const n=t.due?diff(today(),t.due):null;return `<div class="row${t.done?' done':''}"><button class="ck" role="checkbox" aria-checked="${!!t.done}" data-a="todock" data-id="${esc(t.id)}" aria-label="${esc(t.title)}"></button><span class="g"><button data-a="todo" data-id="${esc(t.id)}"><span class="t">${esc(t.title)}</span><span class="s">${t.due?`${day(t.due)}${t.done?'':` · <span class="${n<=0?'hot':''}">${rel(t.due)}</span>`}`:'ohne Datum'}${+t.every?` · alle ${t.every} Monate`:''}${t.note?' · '+esc(t.note):''}</span></button></span>${av(t.person,1)}</div>`}

function render(){
  let h,title=TABS.find(t=>t[0]===U.tab)[1];
  if(U.tab==='heute')title='Unser Haushalt';
  if(U.page){const r=V['p_'+U.page.k]?.(U.page.id);if(r){title=r[0];h=r[1]}else U.page=null}
  const wait=store===null||ready.size<COLS.length&&!all('people').length;
  if(door){U.page=null;title='Unser Haushalt';h=doorHtml()}else if(!U.page)h=wait?'<div class="top"><p class="s">Wird geladen …</p></div>':V[U.tab]();
  const m=$('main'),f=document.activeElement,k=f&&m.contains(f)?[f.dataset.a,f.dataset.id,f.dataset.n,f.dataset.k,f.dataset.g]:null,y=m.scrollTop;
  m.innerHTML=h;m.scrollTop=y;
  if(k)[...m.querySelectorAll('[data-a]')].find(e=>[e.dataset.a,e.dataset.id,e.dataset.n,e.dataset.k,e.dataset.g].every((v,i)=>v===k[i]))?.focus({preventScroll:true});
  $('title').textContent=title;$('back').hidden=!U.page;
  $('nav').innerHTML=TABS.map(([k,l])=>`<button data-a="tab" data-id="${k}"${U.tab===k?' aria-current="page"':''}>${svg(k)}${l}</button>`).join('');
  const mode=quickMode();$('nav').hidden=!!door;$('quick').hidden=!!door||wait||!mode;$('quick-b').hidden=mode==='find';
  $('quick-in').placeholder=mode==='shop'?'z. B. 2 l Milch, Brot':mode==='find'?'Rezept oder Zutat suchen':'Neuer Eintrag';$('quick-in').setAttribute('aria-label',mode==='find'?'Rezepte suchen':'Hinzufügen');
  const pk=Object.keys(U.pick).filter(i=>one('recipes',i));$('pick').hidden=!(mode==='find'&&pk.length);
  $('pickb').textContent=`${pk.length} ${pk.length===1?'Rezept':'Rezepte'} auf die Einkaufsliste`;
}
const quickMode=()=>U.page?U.page.k==='list'?'list':'':U.tab==='einkauf'?(U.sub.einkauf==='liste'?'shop':all('recipes').length>5||U.find?'find':Object.keys(U.pick).length?'find':''):'';
const nav=()=>{$('quick-in').value='';U.find='';render();$('main').scrollTop=0};

/* ───────── Meldung mit Rückgängig ───────── */
let undo=null,tt=0;
function toast(t,u){$('toast-t').textContent=t;undo=u||null;$('toast-b').hidden=!u;$('toast').style.bottom=`calc(${$('quick').hidden?78:142}px + env(safe-area-inset-bottom,0px))`;$('toast').hidden=false;clearTimeout(tt);tt=setTimeout(()=>$('toast').hidden=true,u?7000:4500)}
const remove=(c,id,t)=>{const o=one(c,id);if(!o)return;del(c,id);toast(t||'Gelöscht',()=>put(c,id,o))};

/* ───────── Formulare: jedes ist nur eine Feldliste ───────── */
const pOpts=j=>[...(j?[['all','Gemeinsam']]:[]),...ppl().map(p=>[p.id,p.name])];
const me=()=>one('people',U.me)?U.me:ppl()[0]?.id||'all';
const F={
  t:(k,l,o={})=>({k,l,t:'text',...o}),a:(k,l,o={})=>({k,l,t:'amount',...o}),d:(k,l,o={})=>({k,l,t:'date',...o}),
  s:(k,l,opts,o={})=>({k,l,t:'select',opts,...o}),c:(k,l,opts,o={})=>({k,l,t:'choice',opts,...o}),m:(k,l,opts,o={})=>({k,l,t:'multi',opts,...o}),x:(k,l,o={})=>({k,l,t:'area',...o})};
const LEAD=[[0,'Am selben Tag'],[1,'1 Tag vorher'],[3,'3 Tage vorher'],[7,'1 Woche vorher'],[14,'2 Wochen vorher'],[30,'1 Monat vorher']];
const saver=(c,a,make)=>v=>{const old=a.id&&one(c,a.id);return put(c,a.id||uid(),{...(old||{at:Date.now()}),...(make?make(v,old):v)})};
const SH={
person:a=>{const o=one('people',a.id),used=ppl().length;return{title:o?'Person bearbeiten':'Neue Person',fields:[F.t('name','Name',{req:1}),{k:'color',l:'Farbe',t:'color'}],v:o||{color:PC[used%PC.length]},
  save:async v=>{const id=a.id||uid();if(!a.id&&!used){U.me=id;remember()}return put('people',id,{...(o||{at:Date.now()}),...v})},del:o&&(()=>remove('people',a.id,'Person gelöscht. Ihre Einträge bleiben erhalten.'))}},
pensum:()=>({title:'Pensum',note:'Wie viel arbeitet ihr? Zum Beispiel 100 und 60. Leer lassen, wer nicht erwerbstätig ist.',fields:ppl().map(p=>F.a('p_'+p.id,p.name+' in %',{ph:'100'})),v:Object.fromEntries(ppl().map(p=>['p_'+p.id,p.pens||''])),
  save:async v=>{if(ppl().some(p=>+v['p_'+p.id]>100))return 'Ein Pensum kann höchstens 100 % sein.';for(const p of ppl()){const n=+v['p_'+p.id]||0;if(n!==(p.pens||0))await put('people',p.id,{...p,pens:n})}return true}}),
anteile:()=>{const st=one('meta','settings')?.shares,S=shares().l;return{title:'Wer zahlt wie viel Prozent?',note:'Zusammen müssen es 100 sein.',fields:ppl().map(p=>F.a('p_'+p.id,p.name+' in %',{ph:'0'})),v:Object.fromEntries(S.map(x=>['p_'+x.p.id,st?st[x.p.id]??'':x.f?Math.round(x.f*100):''])),
  save:v=>{const o=Object.fromEntries(ppl().map(p=>[p.id,+v['p_'+p.id]||0])),t=Object.values(o).reduce((a,b)=>a+b,0);if(Math.abs(t-100)>.05)return `Zusammen sind es ${nf(t,t%1?1:0)} %, es müssen 100 % sein.`;return setMeta({shares:o})}}},
income:a=>{const o=one('income',a.id);return{title:o?'Einkommen bearbeiten':'Neues Einkommen',fields:[F.t('name','Bezeichnung',{req:1}),F.a('amount','Betrag netto',{req:1}),F.c('freq','Wie oft',Object.entries(FQ).map(([k,v])=>[k,v[0]])),F.c('person','Von wem',pOpts())],v:o||{name:'Lohn',freq:'monat',person:me()},save:saver('income',a),del:o&&(()=>remove('income',a.id))}},
cost:a=>{const o=one('costs',a.id),g=o?grp(o):a.g||'fix';return{title:o?'Kosten bearbeiten':({fix:'Neue Fixkosten',jahr:'Neue jährliche Kosten',variabel:'Neues variables Budget'})[g],fields:[F.t('name','Bezeichnung',{req:1}),F.a('amount',g==='variabel'?'Budget pro Monat':'Betrag',{req:1,hint:g==='variabel'?'Was du wirklich ausgibst, trägst du danach mit «+ Ausgabe» ein.':''}),...(g==='variabel'?[]:[F.c('freq','Wie oft',Object.entries(FQ).map(([k,v])=>[k,v[0]]))]),...(g==='jahr'?[F.s('due','Fällig im',[['','egal'],...MO.map((m,i)=>[String(i+1),m])])]:[]),F.c('person','Wer zahlt',pOpts(1))],
  v:o||{name:a.n||'',freq:g==='jahr'?'jahr':'monat',person:'all',due:''},save:saver('costs',a,v=>({...v,kind:g==='variabel'?'variabel':'fix',freq:v.freq||'monat'})),
  del:o&&(()=>{const sp=all('spends').filter(s=>s.cost===a.id);del('costs',a.id);sp.forEach(s=>del('spends',s.id));toast('Gelöscht',()=>{put('costs',a.id,o);sp.forEach(s=>put('spends',s.id,s))})})}},
spend:a=>{const o=one('spends',a.id);return{title:o?'Ausgabe bearbeiten':'Neue Ausgabe',fields:[F.a('amount','Betrag',{req:1}),F.t('note','Wofür',{ph:'z. B. Wocheneinkauf'}),F.d('date','Datum',{req:1}),F.s('cost','Budget',all('costs').filter(c=>grp(c)==='variabel').sort(by('name')).map(c=>[c.id,c.name])),F.c('person','Bezahlt von',pOpts(1))],v:o||{date:today(),cost:a.c,person:me()},save:saver('spends',a),del:o&&(()=>remove('spends',a.id))}},
account:a=>{const o=one('accounts',a.id);return{title:o?o.name:'Konto oder Anlage',fields:[F.a('bal','Stand heute',{req:1,neg:1,hint:'Eine Buchung von heute ist in diesem Betrag schon dabei.'}),F.t('name','Bezeichnung',{req:1,ph:'z. B. Sparkonto'}),F.c('type','Art',Object.entries(AT)),F.c('person','Gehört',pOpts(1))],v:o?{...o,bal:balance(o)}:{type:'spar',person:me()},
  save:v=>{const{bal,...r}=v;return put('accounts',a.id||uid(),{...(o||{at:Date.now()}),...r,base:bal,baseDate:today()})},
  extra:o&&[['Dauerauftrag dazu',()=>open('order',{ac:a.id})]],
  del:o&&(()=>{const os=all('orders').filter(x=>x.account===a.id);del('accounts',a.id);os.forEach(x=>del('orders',x.id));toast('Konto gelöscht',()=>{put('accounts',a.id,o);os.forEach(x=>put('orders',x.id,x))})})}},
order:a=>{const o=one('orders',a.id),ac=[...all('accounts')].sort(by('name'));return{title:o?'Dauerauftrag bearbeiten':'Neuer Dauerauftrag',fields:[F.a('amount','Betrag pro Monat',{req:1}),F.s('day','Am wievielten',[...Array(31)].map((_,i)=>[String(i+1),`${i+1}.`]),{hint:'Gibt es den Tag in einem Monat nicht, zählt der letzte Tag.'}),F.s('account','Auf welches Konto',ac.map(c=>[c.id,`${c.name} (${who(c.person).name})`])),F.c('payer','Wer zahlt ein',pOpts(1)),F.d('from','Läuft ab',{req:1})],v:o?{...o,day:String(o.day)}:{day:'25',account:a.ac||ac[0]?.id,payer:one('accounts',a.ac)?.person||me(),from:today()},
  save:async v=>{if(!v.account)return false;if(o&&!await rebase(o.account))return false;if(v.account!==o?.account&&!await rebase(v.account))return false;return put('orders',a.id||uid(),{...(o||{at:Date.now()}),...v,day:+v.day})},
  del:o&&(async()=>{const acc=one('accounts',o.account);if(await rebase(o.account)){del('orders',a.id);toast('Dauerauftrag gelöscht. Bisher Gespartes bleibt.',()=>{put('orders',a.id,o);if(acc)put('accounts',acc.id,acc)})}})}},
shopit:a=>{const o=one('shop',a.id);if(!o)return null;return{title:'Artikel bearbeiten',fields:[F.t('line','Menge und Artikel',{req:1}),F.c('cat','Warengruppe',CATS.map(c=>[c[0],c[1]]),{hint:'Die App merkt sich die Gruppe fürs nächste Mal.'})],v:{line:line(o),cat:o.cat},
  save:v=>{const i=parseIng(v.line);if(!i)return false;if(v.cat!==catOf(i.name)){const k=nkey(i.name),ex=all('catmap').find(c=>c.key===k);put('catmap',ex?.id||uid(),{key:k,cat:v.cat})}return put('shop',a.id,{...o,...norm(i),cat:v.cat})},del:()=>remove('shop',a.id)}},
recipe:a=>{const o=one('recipes',a.id);return{title:o?'Rezept bearbeiten':'Neues Rezept',fields:[F.t('name','Name',{req:1}),F.t('serv','Für wie viele Personen',{req:1,mode:'numeric'}),F.x('ings','Zutaten, eine pro Zeile',{req:1,ph:'500 g Hackfleisch\n2 Zwiebeln\n1 Dose gehackte Tomaten\nSalz'}),F.x('steps','Zubereitung'),F.t('time','Dauer in Minuten',{mode:'numeric'})],v:o?{...o,serv:String(o.serv),ings:(o.ings||[]).map(i=>line(i)).join('\n')}:{serv:'4'},
  save:async v=>{const s=Math.round(num(v.serv)),ings=v.ings.split('\n').map(parseIng).filter(Boolean);if(!(s>0&&s<100))return 'Bitte eine Personenzahl zwischen 1 und 99 eintragen.';const id=a.id||uid();delete U.off[id];delete U.serv[id];const ok=await put('recipes',id,{...(o||{at:Date.now()}),name:v.name,serv:s,ings,steps:v.steps,time:v.time});if(ok&&!o)U.page={k:'recipe',id};return ok},del:o&&(()=>remove('recipes',a.id,'Rezept gelöscht'))}},
event:a=>{const o=one('events',a.id);return{title:o?'Termin bearbeiten':'Neuer Termin',fields:[F.t('title','Was',{req:1,ph:'z. B. Training'}),F.c('kind','Art',Object.entries(EK)),F.m('people','Wer',ppl().map(p=>[p.id,p.name]),{hint:'Niemand gewählt heisst: alle.'}),F.d('date','Datum',{req:1}),{k:'time',l:'Von (leer = ganztags)',t:'time'},{k:'to',l:'Bis',t:'time'},F.c('repeat','Wiederholung',Object.entries(RP)),F.d('until','Wiederholen bis (optional)'),F.d('end','Letzter Tag (bei mehreren Tagen, z. B. Ferien)'),F.t('place','Ort oder Notiz')],v:o||{kind:'termin',people:one('people',U.who)?[U.who]:one('people',U.me)?[U.me]:[],date:a.d||U.day,repeat:'none'},
  save:async v=>{if(v.end&&v.end<v.date)return 'Der letzte Tag liegt vor dem Beginn.';const ok=await saver('events',a)(v);if(ok&&!a.id&&(U.tab==='kalender'||diff(today(),v.date)<7&&v.date>=today())){U.day=v.date;U.month=v.date.slice(0,7)}return ok},
  extra:o&&o.repeat!=='none'&&a.d&&[[`Nur am ${dt(a.d).getDate()}. ${MO[dt(a.d).getMonth()]} ausfallen lassen`,()=>{put('events',a.id,{...o,skip:[...(o.skip||[]),a.d]});toast('Fällt an diesem Tag aus',()=>put('events',a.id,o))}]],del:o&&(()=>remove('events',a.id,o.repeat!=='none'?'Ganze Serie gelöscht':'Termin gelöscht'))}},
todo:a=>{const o=one('todos',a.id);return{title:o?'Aufgabe bearbeiten':'Was steht an?',fields:[F.t('title','Was',{req:1,ph:'z. B. Auto in den Service'}),F.d('due','Bis wann'),F.s('every','Wiederholen',[['0','Einmalig'],['1','Jeden Monat'],['3','Alle 3 Monate'],['6','Alle 6 Monate'],['12','Jedes Jahr'],['24','Alle 2 Jahre']]),F.s('lead','Erinnern',LEAD.map(([k,l])=>[String(k),l])),F.c('person','Wer kümmert sich',pOpts(1)),F.t('note','Notiz')],v:o?{...o,every:String(o.every||0),lead:String(o.lead??7)}:{title:a.n||'',due:a.d||'',every:'0',lead:'7',person:'all'},save:v=>{if(+v.every&&!v.due)return 'Für eine Wiederholung braucht es ein Datum.';return saver('todos',a,x=>({...x,every:+x.every,lead:+x.lead}))(v)},del:o&&(()=>remove('todos',a.id))}},
list:a=>{const o=one('lists',a.id);return{title:o?'Liste bearbeiten':'Neue Liste',fields:[F.t('name','Name',{req:1})],v:o||{name:a.n||''},save:async v=>{const id=a.id||uid(),ok=await put('lists',id,{...(o||{at:Date.now()}),...v});if(ok&&!o)U.page={k:'list',id};return ok},del:o&&(()=>{const it=all('items').filter(i=>i.list===a.id);del('lists',a.id);it.forEach(i=>del('items',i.id));toast('Liste gelöscht',()=>{put('lists',a.id,o);it.forEach(i=>put('items',i.id,i))})})}},
item:a=>{const o=one('items',a.id);if(!o)return null;return{title:'Eintrag bearbeiten',fields:[F.t('text','Was',{req:1}),F.a('price','Ungefährer Preis'),F.t('note','Notiz')],v:o,save:saver('items',a),extra:[['Auf die Einkaufsliste',()=>{const u=toShop([parseIng(o.text)||{amount:null,unit:'',name:o.text}]);toast('Auf der Einkaufsliste',u)}]],del:()=>remove('items',a.id)}},
bday:a=>{const o=one('birthdays',a.id);return{title:o?'Geburtstag bearbeiten':'Neuer Geburtstag',fields:[F.t('name','Name',{req:1}),F.s('day','Tag',[...Array(31)].map((_,i)=>[String(i+1),`${i+1}.`])),F.s('month','Monat',MO.map((m,i)=>[String(i+1),m])),F.t('year','Jahrgang (optional)',{mode:'numeric'}),F.s('lead','Erinnern',LEAD.map(([k,l])=>[String(k),l]))],v:o?{...o,day:String(o.day),month:String(o.month),year:o.year?String(o.year):'',lead:String(o.lead??7)}:{day:'1',month:'1',lead:'7'},
  save:v=>{const y=v.year?num(v.year):null;if(y!=null&&!(y>1900&&y<=new Date().getFullYear()))return 'Der Jahrgang stimmt nicht, z. B. 1985.';if(+v.day>last(2024,+v.month))return 'Diesen Tag gibt es in dem Monat nicht.';return put('birthdays',a.id||uid(),{gifts:[],...(o||{at:Date.now()}),name:v.name,day:+v.day,month:+v.month,year:y,lead:+v.lead})},del:o&&(()=>remove('birthdays',a.id))}},
gift:a=>{const o=one('birthdays',a.id);if(!o)return null;return{title:`🎁 Für ${o.name}`,fields:[...(o.gifts?.length?[F.m('done','Schon besorgt?',o.gifts.map((g,i)=>[String(i),g.text]))]:[]),F.t('neu','Neue Idee',{ph:'z. B. Kochbuch'}),...(o.gifts?.length?[F.m('weg','Idee entfernen',o.gifts.map((g,i)=>[String(i),g.text]))]:[])],v:{done:(o.gifts||[]).flatMap((g,i)=>g.done?[String(i)]:[])},
  save:v=>put('birthdays',a.id,{...one('birthdays',a.id),gifts:[...(o.gifts||[]).map((g,i)=>({text:g.text,done:!!v.done?.includes(String(i))})).filter((_,i)=>!v.weg?.includes(String(i))),...(v.neu?[{text:v.neu,done:false}]:[])]})}}
};
let cs=null;                                             // offenes Formular
const fid=(k,o)=>'f-'+k+(o==null?'':'-'+o);
function fhtml(f,v){const x=v[f.k],h=f.hint?`<small>${esc(f.hint)}</small>`:'',id=fid(f.k);
  if(f.t==='choice'||f.t==='multi')return `<div class="f" role="group" aria-label="${esc(f.l)}"><span class="l">${esc(f.l)}</span><div class="pc">${f.opts.map(([k,l],i)=>`<label><input type="${f.t==='multi'?'checkbox':'radio'}" name="${id}" id="${id}-${i}" value="${esc(k)}"${(f.t==='multi'?x?.includes(k):x===k)?' checked':''}><span>${esc(l)}</span></label>`).join('')}</div>${h}</div>`;
  if(f.t==='color')return `<div class="f" role="group" aria-label="Farbe"><span class="l">Farbe</span><div class="pc">${PC.map((c,i)=>`<label><input type="radio" name="${id}" id="${id}-${i}" value="${c}" aria-label="Farbe ${i+1}"${x===c?' checked':''}><span style="padding:6px"><i class="av" style="background:${c}"></i></span></label>`).join('')}</div></div>`;
  let c;if(f.t==='select')c=`<select id="${id}">${f.opts.map(([k,l])=>`<option value="${esc(k)}"${String(x??'')===String(k)?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  else if(f.t==='area')c=`<textarea id="${id}" placeholder="${esc(f.ph||'')}">${esc(x)}</textarea>`;
  else c=`<input id="${id}" type="${f.t==='amount'?'text':f.t}" autocomplete="off"${f.t==='amount'&&!f.neg?' inputmode="decimal"':f.mode?` inputmode="${f.mode}"`:''} placeholder="${esc(f.ph||(f.t==='amount'?'0.00':''))}" value="${esc(x)}">`;
  return `<label class="f" for="${id}">${esc(f.l)}${c}${h}</label>`}
const raw=()=>Object.fromEntries(cs.c.fields.map(f=>{const n=document.getElementsByName(fid(f.k));return[f.k,f.t==='multi'?[...n].filter(e=>e.checked).map(e=>e.value):f.t==='choice'||f.t==='color'?[...n].find(e=>e.checked)?.value??null:$(fid(f.k)).value.trim()]}));
function open(name,a={},vals){const c=SH[name](a);if(!c)return;if(name==='order'&&!all('accounts').length){toast('Leg zuerst ein Konto oder eine Anlage an.');return}
  cs={name,a,c};const v={...c.v,...vals};
  $('frm').innerHTML=`<div class="fh"><h2 id="dlg-h">${esc(c.title)}</h2><button type="button" class="ic" data-x="close" aria-label="Schliessen">${svg('x')}</button></div>${c.note?`<p style="margin:0">${esc(c.note)}</p>`:''}${c.fields.map(f=>fhtml(f,v)).join('')}<p class="err" id="f-err" role="alert" hidden></p>${(c.extra||[]).map(([l],i)=>`<button type="button" class="btn l" data-x="e${i}">${esc(l)}</button>`).join('')}<div class="fa"><button class="btn" type="submit">${c.ok||'Speichern'}</button>${c.del?'<button type="button" class="del" data-x="del">Löschen</button>':''}</div>`;
  if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0;
  const e=c.fields[0];if(e&&!a.id&&(e.t==='text'||e.t==='amount')&&!v[e.k])$(fid(e.k)).focus();else $('dlg').querySelector('[data-x=close]').focus({preventScroll:true})}
const close=()=>{cs=null;if($('dlg').open)$('dlg').close()};
$('dlg').addEventListener('close',()=>{cs=null});
$('dlg').addEventListener('click',e=>{if(e.target===$('dlg')&&!Object.values(raw()).some((x,i)=>typeof x==='string'&&x&&x!==String(cs.c.v[cs.c.fields[i].k]??'')))close();
  const x=e.target.closest('[data-x]')?.dataset.x;if(!x||!cs)return;const c=cs.c;if(x==='close')close();else if(x==='del'){close();c.del()}else{close();c.extra[+x.slice(1)][1]()}});
let busy=false;
$('frm').addEventListener('submit',async e=>{e.preventDefault();if(!cs||busy)return;const mine=cs,v=raw(),err=t=>{$('f-err').textContent=t;$('f-err').hidden=false;$('f-err').scrollIntoView({block:'nearest'})};
  for(const f of cs.c.fields){if(f.t==='amount'&&v[f.k]!==''){const n=num(v[f.k]);if(!isFinite(n)||(!f.neg&&n<0))return err(`«${f.l}»: Bitte einen Betrag eintragen, z. B. 1250.50.`);v[f.k]=Math.round(n*100)/100}
    if(f.req&&(v[f.k]===''||v[f.k]==null))return err(`Es fehlt noch: ${f.l}.`)}
  busy=true;let r;try{r=await mine.c.save(v)}finally{busy=false}
  if(typeof r==='string')return err(r);if(r===false)return err('Nicht gespeichert. Bitte nochmals versuchen.');
  if(cs===mine)close();render()});

/* ───────── Aktionen ───────── */
const chM=(m,n)=>addM(m+'-01',+n).slice(0,7);
const setMeta=o=>put('meta','settings',{...(one('meta','settings')||{}),...o});
async function save(filename,text){
  const type=filename.endsWith('.ics')?'text/calendar':'application/json',f=new File([text],filename,{type});
  if(IOS&&navigator.canShare?.({files:[f]})){try{await navigator.share({files:[f]});return}catch(e){if(e.name==='AbortError')return}}
  const u=URL.createObjectURL(f),l=document.createElement('a');l.href=u;l.download=filename;l.click();setTimeout(()=>URL.revokeObjectURL(u),60000)}
const A={
tab:d=>{U.tab=d.id;U.page=null;U.code=null;if(d.id==='heute')U.day=today();nav()},
sub:d=>{U.sub[U.tab]=d.id;remember();nav()},
go:d=>{const[t,s]=d.id.split('/');U.tab=t;U.sub[t]=s;U.page=null;nav()},
page:d=>{U.page={k:d.k,id:d.id};nav()},back:()=>{U.page=null;U.code=null;nav()},
day:d=>{U.day=d.id;if(U.tab==='kalender')U.month=d.id.slice(0,7);render()},
mon:d=>{U.month=chM(U.month,d.id);U.day=today().startsWith(U.month)?today():U.month+'-01';render()},
sm:d=>{U.smonth=chM(U.smonth,d.id);render()},who:d=>{U.who=d.id;render()},per:d=>{U.per=+d.id;render()},
split:d=>setMeta({split:d.id}),cur:d=>setMeta({cur:d.id}),me:d=>{U.me=d.id;remember();render()},
undo:()=>{$('toast').hidden=true;const f=undo;undo=null;f?.()},
shopck:d=>{const o=one('shop',d.id);if(o)put('shop',d.id,{...o,done:!o.done})},
shopclr:()=>{const l=all('shop').filter(x=>x.done);l.forEach(x=>del('shop',x.id));toast('Aufgeräumt',()=>l.forEach(x=>put('shop',x.id,x)))},
pickn:d=>{const r=one('recipes',d.id);if(!r)return;if(d.n==='0')U.pick[d.id]=r.serv;else{U.pick[d.id]+=+d.n;if(U.pick[d.id]<1)delete U.pick[d.id]}render()},
pickadd:()=>{const l=Object.entries(U.pick).filter(([i])=>one('recipes',i)),u=toShop(l.flatMap(([i,n])=>recIngs(one('recipes',i),n)));U.pick={};U.sub.einkauf='liste';nav();toast(l.length===1?'1 Rezept ist auf der Liste':`${l.length} Rezepte sind auf der Liste`,u)},
serv:d=>{const r=one('recipes',d.id);U.serv[d.id]=Math.max(1,Math.min(99,(U.serv[d.id]||r.serv)+ +d.n));render()},
ing:d=>{const l=U.off[d.id]||[],n=+d.n;U.off[d.id]=l.includes(n)?l.filter(x=>x!==n):[...l,n];render()},
rec2shop:d=>{const r=one('recipes',d.id),off=U.off[d.id]||[],l=recIngs({...r,ings:r.ings.filter((_,i)=>!off.includes(i))},U.serv[d.id]||r.serv);if(!l.length)return toast('Keine Zutat ausgewählt.');toast(l.length===1?'1 Zutat ist auf der Liste':`${l.length} Zutaten sind auf der Liste`,toShop(l))},
todock:d=>{const o=one('todos',d.id);if(!o)return;if(!o.done&&+o.every&&o.due){let n=o.due;do n=addM(n,+o.every);while(n<=today());put('todos',d.id,{...o,due:n});toast(`Erledigt. Nächstes Mal: ${day(n)}`,()=>put('todos',d.id,o))}else put('todos',d.id,{...o,done:!o.done,doneAt:Date.now()})},
todoclr:()=>{const l=all('todos').filter(x=>x.done);l.forEach(x=>del('todos',x.id));toast('Aufgeräumt',()=>l.forEach(x=>put('todos',x.id,x)))},
itck:d=>{const o=one('items',d.id);if(o)put('items',d.id,{...o,done:!o.done})},
backup:()=>save(`haushalt-sicherung-${today()}.json`,JSON.stringify({app:'haushalt',v:1,data:D},null,1)),
restore:()=>$('rest-file').click(),
ics:()=>save('haushalt-kalender.ics',ics())
};
for(const k in SH)A[k]=d=>open(k,{...d});
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b&&A[b.dataset.a]){const{a,...d}=b.dataset;A[a](d)}});
/* liegt ausserhalb der Ansicht, damit eine Aktualisierung die Dateiauswahl nicht abbricht */
const RF=Object.assign(document.createElement('input'),{type:'file',id:'rest-file',accept:'.json,application/json',hidden:true});document.body.append(RF);
RF.addEventListener('change',async()=>{const file=RF.files[0];if(!file)return;
  try{const j=JSON.parse(await file.text());if(j.app!=='haushalt')throw 0;let n=0;for(const c of COLS)for(const o of j.data[c]||[])if(/^[\w-]{1,80}$/.test(o.id)&&!one(c,o.id)){await put(c,o.id,o);n++}toast(`${n} Einträge geladen. Vorhandenes blieb unverändert.`)}catch{toast('Das ist keine Sicherung aus dieser App.')}finally{RF.value=''}});
$('quick').addEventListener('submit',e=>{e.preventDefault();const i=$('quick-in'),t=i.value.trim(),m=quickMode();if(!t||m==='find')return;
  if(m==='shop'){toShop(t.split(/,(?!\d)|\n/).map(parseIng).filter(Boolean))}else put('items',uid(),{list:U.page.id,text:t,done:false,at:Date.now()});i.value='';i.focus()});
$('quick-in').addEventListener('input',e=>{if(quickMode()==='find'){U.find=e.target.value;render()}});

/* Kalenderdatei mit Erinnerungen (9 Uhr am Erinnerungstag) */
function ics(){const E=s=>String(s??'').replace(/[\\;,]/g,'\\$&').replace(/\r?\n/g,'\\n'),D8=s=>s.replace(/-/g,''),st=new Date().toISOString().replace(/[-:]|\.\d+/g,'');
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Unser Haushalt//DE','CALSCALE:GREGORIAN'],al=(n,t)=>['BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+E(t),'TRIGGER:'+(n>0?`-PT${n*24-9}H`:'PT9H'),'END:VALARM'],ev=(id,t,l)=>L.push('BEGIN:VEVENT',`UID:${id}@unser-haushalt`,'DTSTAMP:'+st,'SUMMARY:'+E(t),...l,'END:VEVENT');
  all('birthdays').forEach(b=>{const d=bdNext(b);ev(b.id,'Geburtstag '+b.name,['DTSTART;VALUE=DATE:'+D8(d),'DTEND;VALUE=DATE:'+D8(addD(d,1)),'RRULE:FREQ=YEARLY',...al(b.lead??7,'Geburtstag '+b.name)])});
  all('todos').filter(t=>!t.done&&t.due).forEach(t=>ev(t.id,t.title,['DTSTART;VALUE=DATE:'+D8(t.due),'DTEND;VALUE=DATE:'+D8(addD(t.due,1)),...(+t.every?[`RRULE:FREQ=MONTHLY;INTERVAL=${+t.every}`]:[]),...al(t.lead??7,t.title)]));
  (KALENDER?all('events'):[]).filter(e=>e.repeat!=='none'?!e.until||e.until>=today():(e.end||e.date)>=today()).forEach(e=>{const T=(d,h)=>D8(d)+'T'+h.replace(':','')+'00',end=e.end&&e.end>e.date?e.end:e.date,R={w1:'WEEKLY',w2:'WEEKLY;INTERVAL=2',m1:'MONTHLY',y1:'YEARLY'}[e.repeat];let z;
    if(e.time){let to=e.to,d=end;if(!to){const h=+e.time.slice(0,2)+1;if(h>23){d=addD(d,1);to='00'+e.time.slice(2)}else to=p2(h)+e.time.slice(2)}else if(d===e.date&&to<=e.time)d=addD(d,1);z=['DTSTART:'+T(e.date,e.time),'DTEND:'+T(d,to)]}
    else z=['DTSTART;VALUE=DATE:'+D8(e.date),'DTEND;VALUE=DATE:'+D8(addD(end,1))];
    if(R)z.push(`RRULE:FREQ=${R}${e.until?';UNTIL='+D8(e.until)+(e.time?'T235959':''):''}`);(e.skip||[]).forEach(s=>z.push(e.time?'EXDATE:'+T(s,e.time):'EXDATE;VALUE=DATE:'+D8(s)));
    if(e.place)z.push('LOCATION:'+E(e.place));if(e.time)z.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+E(e.title),'TRIGGER:-PT1H','END:VALARM');
    ev(e.id,(e.people?.length?e.people.map(i=>who(i).name).join(' & ')+': ':'')+e.title,z)});
  L.push('END:VCALENDAR');const fold=s=>{const o=[];let l='',n=0;for(const c of s){const b=c.codePointAt(0)<128?1:c.codePointAt(0)<2048?2:c.codePointAt(0)<65536?3:4;if(n+b>73){o.push(l);l=' ';n=1}l+=c;n+=b}return[...o,l].join('\r\n')};
  return L.map(fold).join('\r\n')+'\r\n'}

/* ───────── Eingang: Haushalt eröffnen, beitreten, wiederherstellen ───────── */
const IOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),APP=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
const inv=(location.hash.match(/^#beitreten-([A-Za-z0-9-]{8,40})$/)||[])[1]?.toUpperCase()||'';
const doorHtml=()=>{const top=(b,t,a='')=>`<div class="top" style="padding-block:28px"><p class="big" style="white-space:normal">${b}</p>${t?`<p style="margin:12px 0 0;font-size:17px">${t}</p>`:''}${a?`<div class="acts">${a}</div>`:''}</div>`;
  if(door.cfg)return top('Fast fertig','Trag in der Datei config.js noch die Project URL und den Publishable Key aus Supabase ein und lade sie neu hoch.');
  if(door.secret)return top('Falscher Key','In config.js steht der geheime Key. Ersetze ihn durch den Publishable Key und erneuere den geheimen Key sofort in Supabase, denn er war öffentlich sichtbar.');
  const code=inv?`<section class="sec">${head('Dein Einladungscode')}<p class="big" style="font-size:clamp(24px,8vw,34px)">${esc(inv)}</p><div class="acts"><button class="btn l" data-a="copy" data-id="${esc(inv)}">Code kopieren</button></div></section>`:'';
  if(IOS&&!APP&&!door.go)return top('Zuerst auf den Home-Bildschirm','So funktioniert der Haushalt wie eine richtige App, und du musst dich nur einmal anmelden.')+code+`<section class="sec">${head('So geht es')}${[...(inv?['Kopier den Code oben']:[]),'Tipp in Safari auf das Teilen-Symbol','Wähl «Zum Home-Bildschirm»','Öffne «Haushalt» auf dem Home-Bildschirm',inv?'Tipp dort auf «Mit Code beitreten» und füg den Code ein':'Eröffne dort deinen Haushalt oder tritt mit einem Code bei'].map((x,i)=>`<div class="row"><b style="width:24px">${i+1}.</b><span class="g">${x}</span></div>`).join('')}<div class="acts"><button class="btn l" data-a="here">Trotzdem im Browser weiter</button></div></section>`;
  return top(inv?'Du bist eingeladen':'Willkommen zuhause',esc(door.t||'Budget, Einkauf, Rezepte und Geburtstage für alle, die zusammen wohnen. Ohne E-Mail und ohne Passwort.'),`<button class="btn" data-a="join">Mit Code beitreten</button>${inv?'':'<button class="btn l" data-a="found">Haushalt eröffnen</button>'}`)+`<section class="sec"><button class="row" data-a="recover"><span class="g"><span class="t">Zugang verloren?</span><span class="s">Mit dem Wiederherstellungscode kommst du zurück in deinen Haushalt.</span></span>${svg('r')}</button></section>`};
const joinSheet=(title,l,f,v)=>({title,fields:[...(l?[F.t('code',l,{req:1,ph:l==='Einladungscode'?'XXXX-XXXX-XXXX':'XXXX-XXXX-XXXX-XXXX-XXXX'})]:[]),F.t('name','Dein Name',{req:1})],v,ok:l?'Beitreten':'Eröffnen',
  save:async v=>{if(v.name.length>60)return 'Bitte einen kürzeren Namen.';try{await signIn();const r=await rpc(f,l?{p_code:v.code,p_name:v.name}:{p_name:v.name});if(location.hash)history.replaceState(null,'',location.pathname);const id=r.household||r;if(r.recovery)U.code={k:'recovery',c:r.recovery};close();await enter(id,v.name);return true}catch(e){console.warn(e);return say(e)}}});
Object.assign(SH,{found:()=>joinSheet('Haushalt eröffnen','','create_household',{}),join:()=>joinSheet('Haushalt beitreten','Einladungscode','join_household',{code:inv}),recover:()=>joinSheet('Zugang wiederherstellen','Wiederherstellungscode','recover_household',{}),
  gerät:a=>{const m=members.find(x=>x.user_id===a.id);if(!m)return null;const self=a.id===ses?.uid;return{title:self?'Dieses Gerät abmelden':`Gerät von ${m.name} entfernen`,fields:[],v:{},ok:self?'Abmelden':'Entfernen',note:self?(members.length<2?'Das ist das letzte Gerät. Ohne Wiederherstellungscode kommt danach niemand mehr an die Daten.':'Die Daten bleiben beim Haushalt. Zum Zurückkommen brauchst du einen Code.'):'Das Gerät sieht danach nichts mehr. Kennt die Person den Wiederherstellungscode, erneuere ihn ebenfalls.',
    save:async()=>{try{if(self){await flush();if(P.size)return 'Es gibt noch Änderungen, die nicht gesendet sind. Verbinde dich zuerst mit dem Internet.'}await rpc('remove_member',{p_user:a.id});if(self)leaveLocal('Du bist abgemeldet.');else loadMembers();return true}catch(e){return say(e)}}}}});
for(const k in SH)A[k]=d=>open(k,{...d});
V.p_code=()=>{const x=U.code;if(!x)return null;const link=location.origin+location.pathname+'#beitreten-'+x.c;return x.k==='recovery'?['Wiederherstellungscode',`<div class="top"><p class="big" style="font-size:clamp(24px,7.4vw,38px);white-space:normal">${esc(x.c)}</p></div><section class="sec"><p style="margin:0">Schreib ihn auf oder speichere ihn im Passwortmanager. Ohne E-Mail ist er der einzige Weg zurück, wenn alle Handys weg sind. Er wird nur jetzt angezeigt.</p><div class="acts"><button class="btn" data-a="copy" data-id="${esc(x.c)}">Kopieren</button><button class="btn l" data-a="back">Ich habe ihn gesichert</button></div></section>`]
  :['Einladung',`<div class="top"><p class="s">Einladungscode</p><p class="big" style="font-size:clamp(28px,9vw,42px)">${esc(x.c)}</p></div><section class="sec"><p style="margin:0">Schick den Link nur der Person, die du einladen willst. Er gilt 24 Stunden und nur einmal. Wer beitritt, sieht alles, auch das Geld.</p><div class="acts"><button class="btn" data-a="sharelink" data-id="${esc(link)}">Link schicken</button><button class="btn l" data-a="copy" data-id="${esc(link)}">Link kopieren</button></div></section>`]};
Object.assign(A,{here:()=>{door.go=1;render()},
  copy:async d=>{try{await navigator.clipboard.writeText(d.id);toast('Kopiert')}catch{toast('Kopieren geht hier nicht. Markiere den Text von Hand.')}},
  sharelink:async d=>{if(!navigator.share)return A.copy(d);try{await navigator.share({title:'Unser Haushalt',text:'Komm in unseren Haushalt. Der Link gilt 24 Stunden.',url:d.id})}catch(e){if(e.name!=='AbortError')A.copy(d)}},
  invite:async()=>{try{const c=await rpc('create_invite');U.code={k:'invite',c};U.page={k:'code'};nav()}catch(e){toast(say(e))}},
  renew:async()=>{try{const c=await rpc('new_recovery');U.code={k:'recovery',c};U.page={k:'code'};nav()}catch(e){toast(say(e))}}});

/* ───────── Start ───────── */
let resume=null;
function booted(){if(U.code&&!U.page)U.page={k:'code'};render();if(resume){const r=resume;resume=null;if(SH[r.name]&&(!r.a.id||SH[r.name](r.a)))open(r.name,r.a,r.v)}}
let dayNow=today();
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&dayNow!==today()){dayNow=U.day=today();U.month=U.smonth=dayNow.slice(0,7);render()}});
const start=()=>{render();connect()};
start();
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
}
