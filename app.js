// ═══════════════════════════════════════════════════════
//  CTI INTEL HARVESTER — app.js
//  Built for single-analyst use with localStorage persistence.
//
//  ⚠ TEAM MIGRATION POINT ⚠
//  Search for "TEAM_SWAP" comments to find every place where
//  localStorage needs to be replaced with a backend API call
//  (e.g. Supabase, Firebase, your own REST endpoint).
// ═══════════════════════════════════════════════════════

// ── CONFIG ──────────────────────────────────────────────
const OPENAI_MODEL   = 'gpt-4o';
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/responses';
const API_DELAY_MS   = 600; // buffer between calls to avoid rate limiting

// ── STATE ────────────────────────────────────────────────
let sources       = [];
let keywordsData  = {};
let selectedCats  = new Set();
let selectedSrcs  = new Set();
let timeRange     = 'month';
let quickAdds     = [];
let results       = [];
let sessionSeen   = new Set(); // dedup within session
let currentFilter = 'all';
let isRunning     = false;
let apiKey        = '';

// ── PERSISTENCE (TEAM_SWAP: replace with backend reads/writes) ──
const LS_APPROVED = 'cti_approved_urls';
const LS_REJECTED = 'cti_rejected_urls';

function getApprovedUrls() {
  // TEAM_SWAP: return await api.get('/analyst/approved-urls')
  try { return new Set(JSON.parse(localStorage.getItem(LS_APPROVED) || '[]')); }
  catch { return new Set(); }
}

function getRejectedUrls() {
  // TEAM_SWAP: return await api.get('/analyst/rejected-urls')
  try { return new Set(JSON.parse(localStorage.getItem(LS_REJECTED) || '[]')); }
  catch { return new Set(); }
}

function persistApprove(url) {
  // TEAM_SWAP: await api.post('/analyst/approve', { url })
  const set = getApprovedUrls();
  set.add(url);
  localStorage.setItem(LS_APPROVED, JSON.stringify([...set]));
  // also remove from rejected if it was there
  const rej = getRejectedUrls();
  rej.delete(url);
  localStorage.setItem(LS_REJECTED, JSON.stringify([...rej]));
}

function persistReject(url) {
  // TEAM_SWAP: await api.post('/analyst/reject', { url })
  const set = getRejectedUrls();
  set.add(url);
  localStorage.setItem(LS_REJECTED, JSON.stringify([...set]));
  // also remove from approved if it was there
  const app = getApprovedUrls();
  app.delete(url);
  localStorage.setItem(LS_APPROVED, JSON.stringify([...app]));
}

function persistUndo(url) {
  // TEAM_SWAP: await api.post('/analyst/undo', { url })
  const app = getApprovedUrls(); app.delete(url);
  const rej = getRejectedUrls(); rej.delete(url);
  localStorage.setItem(LS_APPROVED, JSON.stringify([...app]));
  localStorage.setItem(LS_REJECTED, JSON.stringify([...rej]));
}

// ── INIT ─────────────────────────────────────────────────
async function init() {
  try {
    const [srcRes, kwRes] = await Promise.all([
      fetch('sources.json'),
      fetch('keywords.json')
    ]);
    sources      = await srcRes.json();
    keywordsData = await kwRes.json();
  } catch(e) {
    toast('Could not load sources.json or keywords.json. Make sure both files are in the same folder.', 'error');
    return;
  }

  selectedSrcs = new Set(sources.map(s => s.url));
  renderSources();
  renderCategories();
  renderStats();
}

// ── RENDER SIDEBAR ────────────────────────────────────────
function renderSources() {
  const el = document.getElementById('source-list');
  el.innerHTML = '';
  sources.forEach(src => {
    const label = document.createElement('label');
    label.className = 'source-item';
    label.innerHTML = `
      <input type="checkbox" checked onchange="toggleSrc('${src.url}', this.checked)" />
      <span>${src.name} <span style="color:var(--muted);font-size:0.6rem">(${src.display})</span></span>`;
    el.appendChild(label);
  });
}

function renderCategories() {
  const el = document.getElementById('cat-list');
  el.innerHTML = '';
  for (const [cat, kws] of Object.entries(keywordsData.categories)) {
    selectedCats.add(cat);
    const div = document.createElement('div');
    div.className = 'cat-item active';
    div.dataset.cat = cat;
    div.onclick = () => toggleCat(div, cat);
    div.innerHTML = `
      <span class="cat-dot"></span>
      <span class="cat-name">${cat}</span>
      <span class="cat-count">${kws.length}</span>`;
    el.appendChild(div);
  }
}

// ── SIDEBAR CONTROLS ──────────────────────────────────────
function toggleKey() {
  const inp = document.getElementById('api-key');
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

function toggleCat(el, cat) {
  if (selectedCats.has(cat)) { selectedCats.delete(cat); el.classList.remove('active'); }
  else                        { selectedCats.add(cat);    el.classList.add('active'); }
}

function selectAllCats() {
  selectedCats = new Set(Object.keys(keywordsData.categories));
  document.querySelectorAll('.cat-item').forEach(el => el.classList.add('active'));
}

function clearAllCats() {
  selectedCats.clear();
  document.querySelectorAll('.cat-item').forEach(el => el.classList.remove('active'));
}

function setTimeRange(el) {
  document.querySelectorAll('.tpill').forEach(p => p.classList.remove('active'));
  el.classList.add('active');
  timeRange = el.dataset.range;
}

function toggleSrc(url, checked) {
  if (checked) selectedSrcs.add(url);
  else         selectedSrcs.delete(url);
}

// ── QUICK ADD ─────────────────────────────────────────────
function addQuickKeyword() {
  const inp = document.getElementById('qadd-input');
  const val = inp.value.trim();
  if (!val || quickAdds.includes(val)) { inp.value = ''; return; }
  quickAdds.push(val);
  inp.value = '';
  renderQuickTags();
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('qadd-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') addQuickKeyword();
  });
});

function removeQuickTag(kw) {
  quickAdds = quickAdds.filter(k => k !== kw);
  renderQuickTags();
}

function renderQuickTags() {
  const el = document.getElementById('qadd-tags');
  el.innerHTML = quickAdds.map(kw => `
    <span class="qadd-tag">
      ${kw}
      <button onclick="removeQuickTag('${kw.replace(/'/g, "\\'")}')" title="Remove">✕</button>
    </span>`).join('');
}

// ── SEARCH ───────────────────────────────────────────────
async function runSearch() {
  apiKey = document.getElementById('api-key').value.trim();
  if (!apiKey) { toast('Enter your OpenAI API key first.', 'error'); return; }
  if (!selectedCats.size && !quickAdds.length) { toast('Select at least one category or add quick keywords.', 'error'); return; }
  if (!selectedSrcs.size) { toast('Select at least one source.', 'error'); return; }
  if (isRunning) return;

  isRunning = true;
  setRunBtn(true);
  document.getElementById('idle-state')?.remove();
  showProgress(true);

  const approvedUrls = getApprovedUrls();
  const rejectedUrls = getRejectedUrls();

  // Build batches: each batch = { label, keywords[], source }
  const batches = [];
  const srcs = sources.filter(s => selectedSrcs.has(s.url));

  for (const cat of selectedCats) {
    const kws = keywordsData.categories[cat] || [];
    if (!kws.length) continue;
    for (const src of srcs) {
      batches.push({ label: cat, keywords: kws, source: src });
    }
  }

  // Quick-adds as their own batch per source
  if (quickAdds.length) {
    for (const src of srcs) {
      batches.push({ label: 'Quick Add', keywords: quickAdds, source: src });
    }
  }

  const total = batches.length;
  let done = 0;

  for (const batch of batches) {
    if (!isRunning) break;
    setProgress(done, total, `${batch.label} → ${batch.source.display}`);

    const maxR = parseInt(document.getElementById('max-results').value) || 3;
    const timeStr = timeRange === 'week'    ? 'from the past 7 days'
                  : timeRange === 'month'   ? 'from the past 30 days'
                  : timeRange === '3months' ? 'from the past 3 months'
                  : timeRange === 'year'    ? 'from the past year'
                  : '';

    const kwList = batch.keywords.join(', ');
    const prompt = `You are a CTI analyst assistant. Search ${batch.source.url} for recent security news articles ${timeStr} mentioning ANY of these software tools: ${kwList}.

Return ONLY a valid JSON array (no markdown, no preamble) of up to ${maxR} results:
[{"title":"...","url":"...","snippet":"one sentence summary","date":"YYYY-MM-DD or empty","matched_keyword":"which tool from the list this article is about"}]

Rules:
- Only include articles actually hosted on ${batch.source.url}
- URL must be a real, full URL
- snippet must mention at least one of the listed tools
- If no results found, return []`;

    try {
      const resp = await fetch(OPENAI_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: OPENAI_MODEL,
          tools: [{ type: 'web_search_preview' }],
          input: prompt
        })
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        toast(`API error: ${err.error?.message || resp.status}`, 'error');
        if (resp.status === 401) { stopSearch(); break; }
      } else {
        const data = await resp.json();
        let text = '';
        if (data.output) {
          for (const block of data.output) {
            if (block.type === 'message' && block.content) {
              for (const c of block.content) {
                if (c.type === 'output_text') text += c.text;
              }
            }
          }
        }

        const match = text.match(/\[[\s\S]*?\]/);
        if (match) {
          let parsed = [];
          try { parsed = JSON.parse(match[0]); } catch {}

          for (const item of parsed) {
            if (!item.url) continue;

            // Dedup: skip if seen this session, approved, or rejected
            if (sessionSeen.has(item.url))   continue;
            if (approvedUrls.has(item.url))  continue;
            if (rejectedUrls.has(item.url))  continue;

            // Relevance filter: snippet or title must mention at least one keyword
            const combined = ((item.title || '') + ' ' + (item.snippet || '')).toLowerCase();
            const relevant = batch.keywords.some(kw => combined.includes(kw.toLowerCase()));
            if (!relevant) continue;

            sessionSeen.add(item.url);

            const result = {
              id:       `${Date.now()}-${Math.random().toString(36).slice(2)}`,
              title:    item.title || item.url,
              url:      item.url,
              snippet:  item.snippet || '',
              date:     item.date || '',
              source:   batch.source.name,
              keyword:  item.matched_keyword || batch.label,
              category: batch.label,
              status:   'pending'
            };

            results.push(result);
            appendCard(result);
            renderStats();
          }
        }
      }
    } catch(e) {
      console.error('Batch error:', e);
    }

    done++;
    setProgress(done, total, `${batch.label} → ${batch.source.display}`);
    await sleep(API_DELAY_MS);
  }

  finishSearch();
}

function stopSearch() {
  isRunning = false;
}

function finishSearch() {
  isRunning = false;
  setRunBtn(false);
  showProgress(false);
  renderStats();

  if (!results.length) {
    const area = document.getElementById('results');
    if (!area.querySelector('.card')) {
      area.innerHTML = `<div class="idle-state">
        <div class="idle-icon">[ ]</div>
        <div class="idle-title">NO RESULTS FOUND</div>
        <div class="idle-sub">Try a wider time range, different categories, or check your API key.</div>
      </div>`;
    }
  }
}

function setRunBtn(running) {
  const btn = document.getElementById('run-btn');
  if (running) {
    btn.disabled = false;
    btn.classList.add('running');
    btn.textContent = '◼ STOP SEARCH';
    btn.onclick = stopSearch;
  } else {
    btn.disabled = false;
    btn.classList.remove('running');
    btn.textContent = '▶ EXECUTE SEARCH';
    btn.onclick = runSearch;
  }
}

function showProgress(show) {
  document.getElementById('prog-wrap').style.display = show ? 'flex' : 'none';
}

function setProgress(done, total, label) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  document.getElementById('prog-bar').style.width = pct + '%';
  document.getElementById('prog-txt').textContent  = `[${done}/${total}] ${label}`;
}

// ── CARD RENDERING ────────────────────────────────────────
function appendCard(r) {
  const area = document.getElementById('results');
  const idle = document.getElementById('idle-state');
  if (idle) idle.remove();

  const div = document.createElement('div');
  div.id        = `card-${r.id}`;
  div.className = `card ${r.status}`;
  div.innerHTML = cardHTML(r);

  if (currentFilter !== 'all' && r.status !== currentFilter) {
    div.style.display = 'none';
  }

  area.appendChild(div);
}

function refreshCard(r) {
  const div = document.getElementById(`card-${r.id}`);
  if (!div) return;
  div.className = `card ${r.status}`;
  div.innerHTML = cardHTML(r);
  if (currentFilter !== 'all' && r.status !== currentFilter) {
    div.style.display = 'none';
  }
}

function cardHTML(r) {
  const statusBadge = r.status !== 'pending'
    ? `<span class="status-badge ${r.status}">${r.status.toUpperCase()}</span>` : '';

  const undoBtn = r.status !== 'pending'
    ? `<button class="act-btn undo" onclick="setStatus('${r.id}','pending')">↩ UNDO</button>` : '';

  return `
    <div class="card-top">
      <a href="${r.url}" target="_blank" rel="noopener noreferrer" class="card-title">${r.title}</a>
      <div class="card-tags">
        <span class="tag kw">${r.keyword}</span>
        <span class="tag src">${r.source}</span>
      </div>
    </div>
    ${r.snippet ? `<p class="card-snippet">${r.snippet}</p>` : ''}
    <div class="card-footer">
      <span class="card-url">${r.url}</span>
      <div class="card-meta">
        ${r.date ? `<span class="card-date">${r.date}</span>` : ''}
        ${statusBadge}
      </div>
    </div>
    <div class="card-actions">
      <button class="act-btn approve ${r.status==='approved'?'on':''}" onclick="setStatus('${r.id}','approved')">✓ APPROVE</button>
      <button class="act-btn reject  ${r.status==='rejected'?'on':''}" onclick="setStatus('${r.id}','rejected')">✕ REJECT</button>
      <button class="act-btn skip   ${r.status==='skipped' ?'on':''}" onclick="setStatus('${r.id}','skipped')">– SKIP</button>
      ${undoBtn}
    </div>`;
}

// ── STATUS ACTIONS ────────────────────────────────────────
function setStatus(id, status) {
  const r = results.find(x => x.id === id);
  if (!r) return;

  const prev = r.status;
  r.status = status;

  // Persist approved/rejected to localStorage
  if (status === 'approved') persistApprove(r.url);
  else if (status === 'rejected') persistReject(r.url);
  else if (status === 'pending' && (prev === 'approved' || prev === 'rejected')) persistUndo(r.url);

  refreshCard(r);
  renderStats();
}

// ── FILTER TABS ───────────────────────────────────────────
function setFilter(el) {
  document.querySelectorAll('.ftab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  currentFilter = el.dataset.filter;

  document.querySelectorAll('.card').forEach(card => {
    const id = card.id.replace('card-', '');
    const r  = results.find(x => x.id === id);
    if (!r) return;
    card.style.display = (currentFilter === 'all' || r.status === currentFilter) ? '' : 'none';
  });
}

// ── STATS ─────────────────────────────────────────────────
function renderStats() {
  const total    = results.length;
  const approved = results.filter(r => r.status === 'approved').length;
  const rejected = results.filter(r => r.status === 'rejected').length;
  const skipped  = results.filter(r => r.status === 'skipped').length;
  const pending  = total - approved - rejected - skipped;

  document.getElementById('stat-total').textContent    = total;
  document.getElementById('stat-approved').textContent = approved;
  document.getElementById('stat-rejected').textContent = rejected;
  document.getElementById('stat-skipped').textContent  = skipped;

  document.getElementById('cnt-all').textContent      = total;
  document.getElementById('cnt-pending').textContent  = pending;
  document.getElementById('cnt-approved').textContent = approved;
  document.getElementById('cnt-rejected').textContent = rejected;
  document.getElementById('cnt-skipped').textContent  = skipped;
}

// ── EXPORT ────────────────────────────────────────────────
function exportCSV() {
  const approved = results.filter(r => r.status === 'approved');
  if (!approved.length) { toast('No approved results to export yet.', 'error'); return; }

  const headers = ['Title', 'URL', 'Keyword', 'Category', 'Source', 'Date', 'Snippet'];
  const escape  = v => `"${(v || '').replace(/"/g, '""')}"`;
  const rows    = approved.map(r => [r.title, r.url, r.keyword, r.category, r.source, r.date, r.snippet].map(escape));
  const csv     = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = `cti_approved_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  toast(`Exported ${approved.length} approved results.`, 'success');
}

function clearSession() {
  if (!confirm('Clear all results from this session? Approved/rejected history in storage is preserved.')) return;
  results       = [];
  sessionSeen   = new Set();
  currentFilter = 'all';
  document.querySelectorAll('.ftab').forEach(t => t.classList.remove('active'));
  document.querySelector('[data-filter="all"]').classList.add('active');
  document.getElementById('results').innerHTML = `
    <div class="idle-state" id="idle-state">
      <div class="idle-icon">◈◈◈</div>
      <div class="idle-title">AWAITING QUERY EXECUTION</div>
      <div class="idle-sub">Configure parameters and hit Execute Search</div>
    </div>`;
  renderStats();
}

// ── TOAST ─────────────────────────────────────────────────
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className   = `show ${type}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = type; }, 4000);
}

// ── UTIL ──────────────────────────────────────────────────
const sleep = ms => new Promise(res => setTimeout(res, ms));

// ── BOOT ──────────────────────────────────────────────────
init();
