/*
 * Four in a Row AI — game + application logic
 *
 * ES module. Imports { t, applyStaticI18n } from ./i18n.js and translates the
 * static markup on boot. All user-facing strings go through t(); AI prompt
 * and system strings intentionally remain English.
 *
 * Game: full four-in-a-row rules on a 7×6 board — gravity column drops,
 * four-in-a-line wins, draws on a full board — plus a negamax search with a
 * window evaluation as the built-in offline opponent. Playable offline
 * against the built-in engine; no AI configuration needed.
 *
 * Optional AI opponent via any OpenAI-compatible chat-completions endpoint
 * (BYOK — bring your own key); every AI column is validated against the open
 * columns before being applied, with up to three re-asks on illegal replies,
 * then the built-in search takes the drop.
 * Storage: localStorage key 'fourinarow-ai'.
 */

import { t, applyStaticI18n } from './i18n.js';
const AI_LANG_NAME={en:'English',zh:'Chinese',hi:'Hindi',es:'Spanish',fr:'French',id:'Indonesian',pt:'Portuguese',ru:'Russian',ar:'Arabic',ja:'Japanese',ko:'Korean',vn:'Vietnamese'}[(document.documentElement.lang||'en').slice(0,2).toLowerCase()]||'English';
const AI_LANG_NOTE='\nWrite the "thought" field in '+AI_LANG_NAME+'.';


applyStaticI18n();

(function(){
'use strict';

/* ===== RULES START ===== */
const COLS=7;
const ROWS=6;
const P=1;            /* the human */
const A=2;            /* the AI */
const EMPTY=0;

function newCells(){ return new Array(COLS*ROWS).fill(EMPTY); }
function idx(r,c){ return r*COLS+c; }
function rowOf(i){ return (i/COLS)|0; }
function colOf(i){ return i%COLS; }

/* Column is playable iff its top cell is empty — gravity drops land on the lowest empty square. */
function canDrop(cells,c){
  if(c<0||c>=COLS) return false;
  return cells[idx(0,c)]===EMPTY;
}

function drop(cells,c,who){
  if(c<0||c>=COLS) return -1;
  for(let r=ROWS-1;r>=0;r--){
    const i=idx(r,c);
    if(cells[i]===EMPTY){ cells[i]=who; return i; }
  }
  return -1;
}

function legalCols(cells){
  const out=[];
  for(let c=0;c<COLS;c++) if(cells[idx(0,c)]===EMPTY) out.push(c);
  return out;
}

function isFull(cells){
  for(let c=0;c<COLS;c++) if(cells[idx(0,c)]===EMPTY) return false;
  return true;
}

function cellCount(cells){
  let n=0;
  for(let i=0;i<cells.length;i++) if(cells[i]!==EMPTY) n++;
  return n;
}

/* Does the disc at (r,c) complete a line? Returns the four squares, or null. */
function lineThrough(cells,r,c){
  const who=cells[idx(r,c)];
  if(!who) return null;
  const dirs=[[0,1],[1,0],[1,1],[1,-1]];
  for(let d=0;d<dirs.length;d++){
    const dr=dirs[d][0], dc=dirs[d][1];
    const run=[[r,c]];
    for(let s=1;s>=-1;s-=2){
      let rr=r+dr*s, cc=c+dc*s;
      while(rr>=0&&rr<ROWS&&cc>=0&&cc<COLS&&cells[idx(rr,cc)]===who){
        if(s===1) run.push([rr,cc]); else run.unshift([rr,cc]);
        rr+=dr*s; cc+=dc*s;
      }
    }
    if(run.length>=4){
      return run.slice(0,4).map(function(p){ return idx(p[0],p[1]); });
    }
  }
  return null;
}

/* Scan the whole board (used after loads / for tests). */
function findWin(cells){
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      if(!cells[idx(r,c)]) continue;
      const line=lineThrough(cells,r,c);
      if(line) return {who:cells[idx(r,c)],line:line};
    }
  }
  return null;
}

/* Columns that immediately make four for `who`. */
function winningCols(cells,who){
  const out=[];
  const open=legalCols(cells);
  for(let k=0;k<open.length;k++){
    const c=open[k];
    let r=-1;
    for(let q=ROWS-1;q>=0;q--){ if(cells[idx(q,c)]===EMPTY){ r=q; break; } }
    if(r<0) continue;
    cells[idx(r,c)]=who;
    if(lineThrough(cells,r,c)) out.push(c);
    cells[idx(r,c)]=EMPTY;
  }
  return out;
}

/* ---------- evaluation for the local search ---------- */
const WINDOWS=(function(){
  const out=[];
  const push=function(cellsList){
    if(cellsList.length===4) out.push(cellsList.map(function(p){ return idx(p[0],p[1]); }));
  };
  for(let r=0;r<ROWS;r++) for(let c=0;c<=COLS-4;c++) push([[r,c],[r,c+1],[r,c+2],[r,c+3]]);
  for(let c=0;c<COLS;c++) for(let r=0;r<=ROWS-4;r++) push([[r,c],[r+1,c],[r+2,c],[r+3,c]]);
  for(let r=0;r<=ROWS-4;r++) for(let c=0;c<=COLS-4;c++) push([[r,c],[r+1,c+1],[r+2,c+2],[r+3,c+3]]);
  for(let r=0;r<=ROWS-4;r++) for(let c=3;c<COLS;c++) push([[r,c],[r+1,c-1],[r+2,c-2],[r+3,c-3]]);
  return out;
})();
/* Exponential-ish weights: an open 3-in-a-window is far more valuable than two
   separate 2s, so the AI is pushed toward completing lines. */
const WEIGHT=[0,1,9,60,0];

function evaluate(cells,me){
  const opp=3-me;
  let score=0;
  for(let w=0;w<WINDOWS.length;w++){
    const win=WINDOWS[w];
    let mine=0, theirs=0;
    for(let k=0;k<4;k++){
      const v=cells[win[k]];
      if(v===me) mine++;
      else if(v===opp) theirs++;
    }
    if(mine && theirs) continue;
    if(mine) score+=WEIGHT[mine];
    else if(theirs) score-=WEIGHT[theirs];
  }
  /* Centre-column bonus: centre discs participate in more windows, so they are
     strategically stronger even without completing lines. */
  for(let r=0;r<ROWS;r++){
    const v=cells[idx(r,3)];
    if(v===me) score+=7; else if(v===opp) score-=7;
  }
  return score;
}

/* Search near the centre first (centre columns win more often), which also lets
   alpha-beta prune earlier. */
function centreOrder(cols){
  const order=[3,2,4,1,5,0,6];
  return cols.slice().sort(function(a,b){ return order.indexOf(a)-order.indexOf(b); });
}

function search(cells,depth,alpha,beta,who,me){
  /* Scores far outside the eval range are win/loss sentinels; +depth prefers
     faster wins and slower losses under negamax. */
  if(winningCols(cells,who).length) return 90000+depth;
  if(depth<=0 || isFull(cells)) return evaluate(cells,me);
  const opp=3-who;
  const moves=centreOrder(legalCols(cells));
  if(!moves.length) return evaluate(cells,me);
  let best=-Infinity;
  for(let k=0;k<moves.length;k++){
    const c=moves[k];
    let r=-1;
    for(let q=ROWS-1;q>=0;q--){ if(cells[idx(q,c)]===EMPTY){ r=q; break; } }
    if(r<0) continue;
    cells[idx(r,c)]=who;
    const line=lineThrough(cells,r,c);
    let v;
    /* Found four directly — still a win sentinel, slightly below search's own. */
    if(line) v=80000+depth;
    else v=-search(cells,depth-1,-beta,-alpha,opp,me);
    cells[idx(r,c)]=EMPTY;
    if(v>best){ best=v; if(v>alpha) alpha=v; }
    if(alpha>=beta) break;
  }
  return best;
}

function localMove(cells,who,depth){
  const d=depth||5;
  const me=who, opp=3-who;
  const open=legalCols(cells);
  if(!open.length) return -1;
  const win=winningCols(cells,me);
  if(win.length) return win[0];
  const block=winningCols(cells,opp);
  if(block.length) return block[0];
  /* Opening-book style shortcut: with only one open column the drop is forced. */
  if(open.length===1) return open[0];

  const moves=centreOrder(open);
  let best=-Infinity, bestCols=[];
  for(let k=0;k<moves.length;k++){
    const c=moves[k];
    let r=-1;
    for(let q=ROWS-1;q>=0;q--){ if(cells[idx(q,c)]===EMPTY){ r=q; break; } }
    if(r<0) continue;
    cells[idx(r,c)]=me;
    let v;
    if(lineThrough(cells,r,c)) v=100000;
    else v=-search(cells,d-1,-Infinity,Infinity,opp,me);
    cells[idx(r,c)]=EMPTY;
    if(v>best){ best=v; bestCols=[c]; }
    else if(v===best) bestCols.push(c);
  }
  /* Equal-best moves are kept in a list and picked at random to vary play. */
  if(!bestCols.length) return open[0];
  return bestCols[(Math.random()*bestCols.length)|0];
}

/* ---------- model helpers (pure) ---------- */
function boardText(cells){
  const rows=[];
  for(let r=0;r<ROWS;r++){
    let line='';
    for(let c=0;c<COLS;c++){
      const v=cells[idx(r,c)];
      line+=v===P?'X':(v===A?'O':'.');
    }
    rows.push((r+1)+' '+line.split('').join(' '));
  }
  rows.push('  1 2 3 4 5 6 7');
  return rows.join('\n');
}

/* Accepts "3", "COLUMN 3" or letter "C" — models often answer with letters. */
function matchLegalCol(value,cells){
  const s=String(value==null?'':value).trim().toUpperCase();
  let c=-1;
  const digit=s.match(/^([1-7])$/);
  if(digit) c=Number(digit[1])-1;
  else{
    const named=s.match(/(?:COLUMN|COL|C)?\s*([1-7])\b/);
    if(named) c=Number(named[1])-1;
    else{
      const letter=s.match(/^([A-G])$/);
      if(letter) c=letter[1].charCodeAt(0)-65;
    }
  }
  if(c<0||c>=COLS) return -1;
  if(!canDrop(cells,c)) return -1;
  return c;
}
/* ===== RULES END ===== */

/* ------------------------------------------------------------------ *
 * Config (same conventions as the other aikit tools)
 * ------------------------------------------------------------------ */
const $=(s,r)=>(r||document).querySelector(s);
const $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const LS_KEY='fourinarow-ai';
const DEFAULT_CFG={baseUrl:'',apiKey:'',model:'',temperature:0.2};
const S={cfg:Object.assign({},DEFAULT_CFG)};

function saveCfg(){ try{ localStorage.setItem(LS_KEY,JSON.stringify({cfg:S.cfg})); }catch(e){} }
function loadCfg(){
  let d=null;
  try{ d=JSON.parse(localStorage.getItem(LS_KEY)||'null'); }catch(e){ d=null; }
  if(d && d.cfg) S.cfg=Object.assign({},DEFAULT_CFG,d.cfg);
}
/* apiKey is only mandatory for api.openai.com; self-hosted gateways may be open. */
function modelReady(){
  const c=S.cfg;
  if(!String(c.baseUrl||'').trim() || !String(c.model||'').trim()) return false;
  if(c.apiKey && c.apiKey.trim()) return true;
  return !/api\.openai\.com/i.test(c.baseUrl);
}
/* Tolerant endpoint normalisation: accepts bare hosts, /v1 roots and full paths. */
function resolveEndpoint(raw){
  let u=String(raw||'').trim().replace(/\s+/g,'');
  if(!u) return '';
  u=u.replace(/\/+$/,'');
  if(/\/chat\/completions$/i.test(u)) return u;
  if(/\/v\d+[a-z0-9]*$/i.test(u)) return u+'/chat/completions';
  return u+'/v1/chat/completions';
}
function modelsEndpoint(){ return resolveEndpoint(S.cfg.baseUrl).replace(/\/chat\/completions$/i,'')+'/models'; }
function authHeaders(cfg){
  const h={'Content-Type':'application/json'};
  if(cfg.apiKey && cfg.apiKey.trim()) h.Authorization='Bearer '+cfg.apiKey.trim();
  return h;
}
/* fetch rejects with TypeError on network failure and AbortError on timeout —
   map both to friendly messages before the generic fallback. */
function describeFetchError(err){
  if(err && err.name==='AbortError') return t('err.timeout');
  if(err && err.status) return err.message;
  if(err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}

async function chat(messages,opts){
  opts=opts||{};
  const url=resolveEndpoint(S.cfg.baseUrl);
  if(!url) throw new Error(t('err.noEndpoint'));
  const body={
    model:S.cfg.model,
    messages:messages,
    temperature: opts.temperature!=null ? opts.temperature : Number(S.cfg.temperature),
    max_tokens: opts.maxTokens || 200,
    stream:false
  };
  const ctrl=typeof AbortController!=='undefined' ? new AbortController() : null;
  const timer=ctrl ? setTimeout(function(){ ctrl.abort(); },25000) : null;
  let res;
  try{
    res=await fetch(url,{method:'POST',headers:authHeaders(S.cfg),body:JSON.stringify(body),signal:ctrl?ctrl.signal:undefined});
  }catch(err){
    if(timer) clearTimeout(timer);
    throw new Error(describeFetchError(err));
  }
  if(timer) clearTimeout(timer);
  if(!res.ok){
    let detail='';
    try{
      const txt=await res.text();
      try{
        const j=JSON.parse(txt);
        detail=(j && j.error && (j.error.message||j.error)) || j.message || '';
      }catch(e2){ detail=txt; }
    }catch(e3){}
    const err=new Error(t('err.requestFailed',{status:res.status})+(detail?': '+String(detail).slice(0,240):''));
    err.status=res.status;
    throw err;
  }
  let data;
  try{ data=await res.json(); }
  catch(e4){ throw new Error(t('err.notJson')); }
  const msg=data && data.choices && data.choices[0] && data.choices[0].message;
  let content=msg ? msg.content : '';
  if(Array.isArray(content)) content=content.map(c=>(c && (c.text||c.content)) || '').join('');
  content=String(content||'').trim();
  if(!content) throw new Error(t('err.emptyReply'));
  return content;
}

/* ------------------------------------------------------------------ *
 * Game state
 * ------------------------------------------------------------------ */
const G={
  phase:'start',       /* start | play | busy | over */
  started:false,
  you:'ember',         /* the human's colour: ember | tide */
  first:'you',         /* who drops first: you | ai */
  cells:newCells(),
  history:[],          /* {c,i,who} */
  win:null,
  wonBy:null,
  note:'',
  thought:'',
  hover:-1,
  last:-1,
  busy:false
};
let aiTimer=null;

/* ------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------ */
function renderArrows(){
  const locked=G.phase!=='play';
  const out=[];
  for(let c=0;c<COLS;c++){
    const full=!canDrop(G.cells,c);
    out.push('<button type="button" class="arrow'+(G.hover===c?' live':'')+'" data-col="'+c+'"'
      +' aria-label="'+esc(t('arrow.aria',{n:c+1}))+'" title="'+esc(t('arrow.title',{n:c+1}))+'"'
      +((locked||full)?' disabled':'')+'>▾</button>');
  }
  $('#arrows').innerHTML=out.join('');
}

function renderGrid(){
  const winSet={};
  if(G.win) G.win.forEach(function(i){ winSet[i]=1; });
  const out=[];
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      const i=idx(r,c);
      const v=G.cells[i];
      const cls=['cell'];
      if(v===P) cls.push('p1');
      if(v===A) cls.push('p2');
      if(winSet[i]) cls.push('win');
      if(i===G.last) cls.push('fall');
      const state=v===P?t('cell.you'):(v===A?t('cell.ai'):t('cell.empty'));
      out.push('<button type="button" class="'+cls.join(' ')+'" data-col="'+c+'" data-row="'+r+'"'
        +' aria-label="'+esc(t('cell.aria',{c:c+1,r:r+1,state:state}))+'"'
        +' style="--rise:'+(r+1)+'">'
        +'<span class="disc'+(v?'':' ghostDisc')+'"></span>'
        +'</button>');
    }
  }
  $('#grid7').innerHTML=out.join('');
  $('#frame').classList.toggle('done',G.phase==='over');
  G.last=-1;   /* the drop animation is one-shot: later renders (hover, status) must not replay it */
}

function renderStatus(){
  const dot=$('#turnDot'), chip=$('#turnChip'), sub=$('#turnSub');
  const plies=G.history.length;
  if(G.phase==='start'){
    chip.textContent=t('status.ready');
    sub.textContent=t('status.choose');
    dot.className='turnDot';
  }else if(G.phase==='busy'){
    chip.textContent=t('status.aiThinking');
    sub.textContent=t('status.disc',{n:plies+1});
    dot.className='turnDot ai thinking';
  }else if(G.phase==='over'){
    const won=G.wonBy===P;
    chip.textContent=G.wonBy===0?t('status.draw'):(won?t('status.youWin'):t('status.aiWin'));
    sub.textContent=t('boardMeta.closed');
    dot.className='turnDot '+(G.wonBy===0?'':(won?'done':'bad'));
  }else{
    chip.textContent=t('status.yourMove');
    sub.textContent=t('status.disc',{n:plies+1});
    dot.className='turnDot you';
  }
  const thought=$('#thought');
  if(G.note){ thought.hidden=false; thought.innerHTML='<b>AI</b>'+esc(G.note); }
  else if(G.thought){ thought.hidden=false; thought.innerHTML='<b>AI</b>'+esc(G.thought); }
  else{ thought.hidden=true; thought.textContent=''; }

  $('#boardMeta').textContent=G.phase==='over'?t('boardMeta.closed'):t('boardMeta.open');
  $('#undoBtn').disabled=!G.history.length;
}

function render(){
  renderArrows();
  renderGrid();
  renderStatus();
  paintHover();
}

/* ------------------------------------------------------------------ *
 * Play
 * ------------------------------------------------------------------ */
function paintHover(){
  const col=G.hover;
  const active=col>=0 && G.phase==='play' && !G.win && canDrop(G.cells,col);
  let landing=-1;
  if(active){
    for(let rr=ROWS-1;rr>=0;rr--){ if(G.cells[idx(rr,col)]===EMPTY){ landing=rr; break; } }
  }
  $$('#grid7 .cell').forEach(function(el){
    const c=Number(el.dataset.col), r=Number(el.dataset.row);
    const empty=!el.classList.contains('p1') && !el.classList.contains('p2');
    const onCol=active && c===col && empty;
    el.classList.toggle('live',onCol);
    el.classList.toggle('ghost',onCol && r===landing);
  });
}

function setHover(c){
  if(G.hover===c) return;
  G.hover=c;
  renderArrows();
  paintHover();
}

function humanDrop(c){
  if(G.phase!=='play') return;
  if(c<0||c>=COLS) return;
  if(!canDrop(G.cells,c)){ toast(t('toast.colFull',{n:c+1})); return; }
  const i=drop(G.cells,c,P);
  if(i<0){ toast(t('toast.colFull',{n:c+1})); return; }
  G.history.push({c:c,i:i,who:P});
  G.last=i;
  G.hover=-1;
  G.note='';
  G.thought='';
  /* Only the new disc can complete a line, so checking it suffices. */
  const line=lineThrough(G.cells,rowOf(i),colOf(i));
  if(line){ endGame(P,line); return; }
  if(isFull(G.cells)){ endGame(0,null); return; }
  render();
  beginAI();
}

function beginAI(){
  G.phase='busy';
  G.busy=true;
  G.note='';
  renderArrows();
  renderStatus();
  clearTimeout(aiTimer);
  aiTimer=setTimeout(function(){ aiTurn(); },480);
}

async function aiTurn(){
  if(G.phase!=='busy') return;
  let c=-1, note='';

  if(modelReady()){
    try{
      const res=await requestModelMove();
      if(res){ c=res.c; note=res.thought||''; }
      else{
        G.note=t('note.modelNoLegal');
        toast(t('note.modelClosed'));
      }
    }catch(err){
      G.note=t('note.endpointError',{err:describeFetchError(err)});
      toast(t('toast.endpointFail',{err:describeFetchError(err)}));
    }
  }

  if(c<0){
    if(!G.note) G.note=t('note.engineLooking');
    renderStatus();
    await sleep(20);
    c=localMove(G.cells,A,8);
  }
  if(c<0){ c=legalCols(G.cells)[0]; }
  await sleep(260);
  if(c<0||!canDrop(G.cells,c)){ c=legalCols(G.cells)[0]; }
  if(c<0||!canDrop(G.cells,c)){ endGame(0,null); return; }

  const i=drop(G.cells,c,A);
  G.history.push({c:c,i:i,who:A});
  G.last=i;
  G.busy=false;
  G.phase='play';
  G.thought=note||G.thought;
  G.note='';
  const line=lineThrough(G.cells,rowOf(i),colOf(i));
  if(line){ endGame(A,line); return; }
  if(isFull(G.cells)){ endGame(0,null); return; }
  render();
  /* Warn the human if the AI's drop left them an immediate winning column. */
  const humanWin=winningCols(G.cells,P);
  if(humanWin.length) toast(t('toast.humanWin',{n:humanWin[0]+1}));
}

function endGame(wonBy,line){
  clearTimeout(aiTimer);
  G.phase='over';
  G.wonBy=wonBy;
  G.win=line||null;
  G.hover=-1;
  render();
  const plies=G.history.length;
  const moves=Math.ceil(plies/2);
  $('#endKicker').textContent=wonBy===0?t('end.kickerDraw'):(wonBy===P?t('end.kickerYou'):t('end.kickerAI'));
  $('#endHeadline').textContent=wonBy===0?t('end.headlineDraw'):(wonBy===P?t('end.headlineYou'):t('end.headlineAI'));
  $('#endBody').textContent=wonBy===0
    ? t('end.bodyDraw')
    : (wonBy===P
      ? t('end.bodyYou',{moves:moves})
      : t('end.bodyAI',{moves:moves}));
  $('#endHint').textContent=t(wonBy===P?'end.hintGood':'end.hintBad');
  $('#endDialog').hidden=false;
  $('#endClose').focus();
}

function undo(){
  clearTimeout(aiTimer);
  if(!G.history.length){ toast(t('toast.nothingUndo')); return; }
  $('#endDialog').hidden=true;
  G.win=null;
  G.wonBy=null;
  G.last=-1;
  /* Pop plies until the human's last move; guard caps it at 2 full rounds so a
     corrupted history can never loop forever. */
  let guard=0;
  while(G.history.length && guard++<4){
    const m=G.history.pop();
    G.cells[m.i]=EMPTY;
    if(m.who===P) break;
  }
  G.phase='play';
  G.busy=false;
  G.note='';
  G.thought='';
  G.hover=-1;
  render();
  toast(t('toast.undone'));
}

function setPick(rowSel,btn){
  $$(rowSel+' .pickBtn').forEach(function(b){ b.setAttribute('aria-pressed', b===btn?'true':'false'); });
}

function showStart(){
  clearTimeout(aiTimer);
  G.started=false;
  G.phase='start';
  G.cells=newCells();
  G.history=[];
  G.win=null;
  G.wonBy=null;
  G.note='';
  G.thought='';
  G.hover=-1;
  G.last=-1;
  G.busy=false;
  $('#endDialog').hidden=true;
  $('#startOverlay').hidden=false;
  setPick('#colourRow', $('#colourRow [data-colour="'+G.you+'"]'));
  setPick('#firstRow', $('#firstRow [data-first="'+G.first+'"]'));
  document.body.classList.toggle('tide', G.you==='tide');
  $('#firstLine').textContent=t('how.firstPick')+' '+t('how.firstSuffix');
  render();
  $('#startBtn').focus();
}

function startGame(){
  const colour=$('#colourRow [aria-pressed="true"]');
  const first=$('#firstRow [aria-pressed="true"]');
  G.you=(colour && colour.dataset.colour)||'ember';
  G.first=(first && first.dataset.first)||'you';
  document.body.classList.toggle('tide', G.you==='tide');
  G.started=true;
  G.phase='play';
  $('#startOverlay').hidden=true;
  $('#firstLine').textContent=(G.first==='you'?t('first.youDrop'):t('first.aiDrop'))+' '+t('how.firstSuffix');
  render();
  if(G.first==='ai') beginAI();
}

/* ------------------------------------------------------------------ *
 * Asking the model
 * ------------------------------------------------------------------ */
const AI_SYSTEM=[
  'You are the second player in a game of Four in a Row on a 7 column by 6 row grid.',
  'Columns are numbered 1 to 7 from the left; discs fall to the lowest empty square in the column.',
  'X is the human, O is you, . is empty. You win by lining up four of your discs across, down or diagonally.',
  'Reply with one JSON object and nothing else: {"move":<column 1-7>,"thought":"<12 words at most>"}'
].join('\n');

function aiPrompt(){
  const open=legalCols(G.cells).map(function(c){ return c+1; });
  const humanThreats=winningCols(G.cells,P).map(function(c){ return c+1; });
  return [
    'The board, row 1 at the top (X is the human, O is you):',
    boardText(G.cells),
    '',
    'OPEN COLUMNS: '+(open.join(', ')||'none'),
    'COLUMNS WHERE THE HUMAN WOULD MAKE FOUR NEXT: '+(humanThreats.join(', ')||'none'),
    '',
    'Choose one open column. Reply with JSON only: {"move":<1-7>,"thought":"<12 words>"}'
  ].join('\n');
}

function parseMoveReply(raw){
  const s=String(raw||'').replace(/```(?:json)?/gi,'');
  let obj=null;
  /* Brace-match from the first '{' so prose/markdown around the JSON is ignored
     and nested braces inside "thought" can't end the scan early. */
  const start=s.indexOf('{');
  if(start>=0){
    let depth=0, end=-1;
    for(let i=start;i<s.length;i++){
      if(s[i]==='{') depth++;
      else if(s[i]==='}'){ depth--; if(!depth){ end=i; break; } }
    }
    if(end>start){ try{ obj=JSON.parse(s.slice(start,end+1)); }catch(e){ obj=null; } }
  }
  let move=obj && (obj.move!=null?obj.move:(obj.column!=null?obj.column:obj.col));
  const thought=(obj && (obj.thought||obj.reason||obj.why))||'';
  /* Last resort: grab the first bare digit as a column number. */
  if(move==null||move===''){
    const m=s.match(/\b([1-7])\b/);
    if(m) move=m[1];
  }
  return {move:String(move==null?'':move),thought:String(thought).slice(0,160)};
}

async function requestModelMove(){
  const msgs=[
    {role:'system',content:AI_SYSTEM+AI_LANG_NOTE},
    {role:'user',content:aiPrompt()}
  ];
  const open=legalCols(G.cells);
  const example=open.length?String(open[0]+1):'1';
  /* Up to 3 attempts: illegal replies are fed back so the model can self-correct
     before the local engine takes over. */
  for(let attempt=1;attempt<=3;attempt++){
    const raw=await chat(msgs,{temperature:Number(S.cfg.temperature),maxTokens:140});
    const parsed=parseMoveReply(raw);
    const c=matchLegalCol(parsed.move,G.cells);
    if(c>=0) return {c:c,thought:parsed.thought};

    G.note=t('note.attempt',{n:attempt,move:String(parsed.move||'none').slice(0,10)});
    renderStatus();
    msgs.push({role:'assistant',content:String(raw).slice(0,300)});
    msgs.push({role:'user',content:'That column is closed or does not exist and has been refused. Reply with one open column such as '+example+', JSON only.'});
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Toast & settings
 * ------------------------------------------------------------------ */
let toastTimer=null;
function toast(msg,ms){
  const el=$('#toast');
  el.textContent=msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){ el.classList.remove('show'); },ms||2600);
}

function syncAiLabels(){
  const ready=modelReady();
  const name=ready ? String(S.cfg.model||'AI') : t('ai.statusLocal');
  $('#statusText').textContent=name;
  $('#statusPill').classList.toggle('on',ready);
  $('#statusPill').hidden=!ready;
  $('#settingsBtn').hidden=!ready;
  $('#connectBtn').hidden=ready;
  $('#aiBadge').textContent=ready?t('ai.badgeModel'):t('ai.badgeLocal');
  $('#aiLine').textContent=ready
    ? t('ai.lineModel',{name:name})
    : t('ai.lineLocal');
}

function openSettings(){
  $('#cfgUrl').value=S.cfg.baseUrl||'';
  $('#cfgKey').value=S.cfg.apiKey||'';
  $('#cfgModel').value=S.cfg.model||'';
  $('#cfgTemp').value=String(S.cfg.temperature);
  $('#cfgTempVal').textContent=Number(S.cfg.temperature).toFixed(2);
  $('#cfgResolved').textContent=resolveEndpoint(S.cfg.baseUrl)||'—';
  $('#testResult').textContent='';
  $('#testResult').className='testResult';
  $('#modelChips').hidden=true;
  $('#modelChips').innerHTML='';
  $('#cfgKey').type='password';
  $('#toggleKey').textContent=t('settings.show');
  $('#settingsSheet').hidden=false;
}
function closeSettings(){ $('#settingsSheet').hidden=true; }

function saveSettings(){
  S.cfg={
    baseUrl:$('#cfgUrl').value.trim()||DEFAULT_CFG.baseUrl,
    apiKey:$('#cfgKey').value,
    model:$('#cfgModel').value.trim()||DEFAULT_CFG.model,
    temperature:Number($('#cfgTemp').value)
  };
  saveCfg();
  syncAiLabels();
  closeSettings();
  toast(modelReady() ? t('toast.savedAI',{model:S.cfg.model}) : t('toast.savedLocal'));
}

async function testConnection(){
  const btn=$('#testConn'), out=$('#testResult');
  const cfg={baseUrl:$('#cfgUrl').value.trim(),apiKey:$('#cfgKey').value,model:$('#cfgModel').value.trim(),temperature:0.2};
  if(!cfg.baseUrl || !cfg.model){
    out.textContent=t('settings.testNeedBoth');
    out.className='testResult bad';
    return;
  }
  const prev=Object.assign({},S.cfg);
  S.cfg=cfg;
  btn.disabled=true;
  out.textContent=t('settings.testing');
  out.className='testResult';
  try{
    await chat([{role:'user',content:'Reply with the single word: ready'}],{maxTokens:12,temperature:0});
    out.textContent=t('settings.connected');
    out.className='testResult ok';
  }catch(err){
    out.textContent=describeFetchError(err);
    out.className='testResult bad';
  }finally{
    S.cfg=prev;
    btn.disabled=false;
  }
}

async function fetchModels(){
  const btn=$('#fetchModels'), box=$('#modelChips');
  btn.disabled=true;
  try{
    const res=await fetch(modelsEndpoint(),{headers:authHeaders(S.cfg)});
    if(!res.ok) throw new Error(t('err.requestFailed',{status:res.status}));
    const data=await res.json();
    const ids=(data && data.data ? data.data : []).map(function(m){ return m && m.id; }).filter(Boolean).slice(0,60);
    if(!ids.length){ toast(t('toast.noModels')); return; }
    box.innerHTML=ids.map(function(id){ return '<button type="button" data-model="'+esc(id)+'">'+esc(id)+'</button>'; }).join('');
    box.hidden=false;
    $$('#modelChips button').forEach(function(b){ b.onclick=function(){ $('#cfgModel').value=b.dataset.model; }; });
  }catch(err){
    toast(describeFetchError(err));
  }finally{
    btn.disabled=false;
  }
}

/* ------------------------------------------------------------------ *
 * Wiring & boot
 * ------------------------------------------------------------------ */
function wire(){
  $('#settingsBtn').onclick=openSettings;
  $('#connectBtn').onclick=openSettings;
  $('#statusPill').onclick=openSettings;
  $('#aiSettingsBtn').onclick=openSettings;
  $('#newBtn').onclick=showStart;
  $('#undoBtn').onclick=undo;
  $('#startBtn').onclick=startGame;
  $$('#colourRow .pickBtn').forEach(function(b){
    b.onclick=function(){ setPick('#colourRow',b); };
  });
  $$('#firstRow .pickBtn').forEach(function(b){
    b.onclick=function(){ setPick('#firstRow',b); };
  });

  $('#arrows').addEventListener('click',function(ev){
    const b=ev.target.closest('.arrow');
    if(!b) return;
    humanDrop(Number(b.dataset.col));
  });

  $('#grid7').addEventListener('click',function(ev){
    const cell=ev.target.closest('.cell');
    if(!cell) return;
    humanDrop(Number(cell.dataset.col));
  });

  $('#grid7').addEventListener('pointerover',function(ev){
    const cell=ev.target.closest('.cell');
    if(!cell) return;
    setHover(Number(cell.dataset.col));
  });
  $('#grid7').addEventListener('pointerleave',function(){ setHover(-1); });
  $('#arrows').addEventListener('pointerover',function(ev){
    const b=ev.target.closest('.arrow');
    if(!b) return;
    setHover(Number(b.dataset.col));
  });
  $('#arrows').addEventListener('pointerleave',function(){ setHover(-1); });

  document.addEventListener('keydown',function(ev){
    if(ev.key==='Escape'){
      if(!$('#settingsSheet').hidden){ closeSettings(); return; }
      if(!$('#endDialog').hidden){ $('#endDialog').hidden=true; }
      return;
    }
    const tag=(ev.target && ev.target.tagName)||'';
    if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT') return;
    if(!$('#settingsSheet').hidden || !$('#endDialog').hidden) return;
    if(/^[1-7]$/.test(ev.key)){ humanDrop(Number(ev.key)-1); ev.preventDefault(); return; }
    if(ev.key==='u'||ev.key==='U'){ undo(); ev.preventDefault(); }
  });

  $$('[data-close-settings]').forEach(function(b){ b.onclick=closeSettings; });
  $('#settingsForm').addEventListener('submit',function(ev){ ev.preventDefault(); saveSettings(); });
  $('#toggleKey').onclick=function(){
    const k=$('#cfgKey');
    k.type = k.type==='password' ? 'text' : 'password';
    $('#toggleKey').textContent = k.type==='password' ? t('settings.show') : t('settings.hide');
  };
  $('#cfgTemp').oninput=function(){ $('#cfgTempVal').textContent=Number($('#cfgTemp').value).toFixed(2); };
  $('#cfgUrl').oninput=function(){ $('#cfgResolved').textContent=resolveEndpoint($('#cfgUrl').value)||'—'; };
  $('#testConn').onclick=testConnection;
  $('#fetchModels').onclick=fetchModels;
  $('#endClose').onclick=function(){ $('#endDialog').hidden=true; };
  $('#endNew').onclick=function(){ $('#endDialog').hidden=true; showStart(); };
  $$('[data-close-end]').forEach(function(b){ b.onclick=function(){ $('#endDialog').hidden=true; }; });
}

loadCfg();
syncAiLabels();
wire();
showStart();


  /* ---------- Language selector ---------- */
  // Each language is a separate HTML file; picking one navigates to it.
  const langSelect = document.getElementById('langSelect');
  if (langSelect) {
    const langBtn = langSelect.querySelector('.lang-btn');
    const langMenu = langSelect.querySelector('.lang-menu');
    const langItems = [...langMenu.querySelectorAll('li')];
    const langFull = langBtn.querySelector('.lang-full');
    const langCode = langBtn.querySelector('.lang-code');
    const curFile = location.pathname.split('/').pop() || 'index.html';
    const markLang = () => {
      langItems.forEach(li => {
        const on = li.dataset.value === curFile;
        li.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) { langFull.textContent = li.dataset.full; langCode.textContent = li.dataset.code; }
      });
    };
    const closeLang = () => { langMenu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); };
    markLang();
    langBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = langMenu.hidden;
      langMenu.hidden = !open;
      langBtn.setAttribute('aria-expanded', String(open));
    });
    langItems.forEach(li => li.addEventListener('click', () => { location.href = li.dataset.value; }));
    document.addEventListener('click', e => { if (!langSelect.contains(e.target)) closeLang(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLang(); });
  }

  /* ---------- Share ---------- */
  const sharePage = async () => {
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) { await navigator.share(data); }
      else {
        await navigator.clipboard.writeText(location.href);
        toast(t('nav.copied'));
      }
    } catch (e) {}
  };
  const shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', sharePage);
  const footShare = document.getElementById('footShare');
  if (footShare) footShare.addEventListener('click', sharePage);

  /* ---------- Contact dialog ---------- */
  const contactSheet = document.getElementById('contactSheet');
  const contactForm = document.getElementById('contactForm');
  const contactStatus = document.getElementById('contactStatus');
  const cfSend = document.getElementById('cfSend');
  const closeContact = () => { if (contactSheet) contactSheet.hidden = true; };
  document.querySelectorAll('[data-contact-open]').forEach(btn => btn.addEventListener('click', () => {
    if (!contactSheet) return;
    contactStatus.hidden = true; contactStatus.textContent = '';
    contactStatus.className = 'cStatus';
    contactSheet.hidden = false;
    const n = document.getElementById('cfName'); if (n) n.focus();
  }));
  document.querySelectorAll('[data-close-contact]').forEach(el => el.addEventListener('click', closeContact));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && contactSheet && !contactSheet.hidden) closeContact(); });

  if (contactForm) contactForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (cfSend.disabled) return;
    const status = (msg, ok) => {
      contactStatus.hidden = false;
      contactStatus.textContent = msg;
      contactStatus.className = 'cStatus ' + (ok ? 'ok' : 'err');
    };
    const name = document.getElementById('cfName').value.trim();
    const email = document.getElementById('cfEmail').value.trim();
    const message = document.getElementById('cfMessage').value.trim();
    if (!name) { status(t('contact.errName'), false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('contact.errEmail'), false); return; }
    if (message.length < 10) { status(t('contact.errMessage'), false); return; }
    cfSend.disabled = true;
    const sendLabel = cfSend.querySelector('span');
    const oldLabel = sendLabel ? sendLabel.textContent : '';
    if (sendLabel) sendLabel.textContent = t('contact.sending');
    try {
      const body = new URLSearchParams({
        name, email, message,
        website: document.querySelector('#contactForm [name="website"]').value || ''
      });
      const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        contactForm.reset();
        status(t('contact.success'), true);
        setTimeout(closeContact, 2200);
      } else {
        status(t('contact.error'), false);
      }
    } catch (e) {
      status(t('contact.error'), false);
    } finally {
      cfSend.disabled = false;
      if (sendLabel) sendLabel.textContent = oldLabel;
    }
  });

})();
