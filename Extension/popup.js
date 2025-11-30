const dataDisplay = document.getElementById('dataDisplay');
const getDataBtn = document.getElementById('getDataBtn');
let showAll = false;

function formatTime(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (s < 60) return `${s} S`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m} M ${r} S`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h} H ${m} M ${r} S`;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function getUsage() {
  const { usageData } = await chrome.storage.local.get('usageData');
  return usageData || null;
}

async function getActive() {
  const { activeTab } = await chrome.storage.local.get('activeTab');
  return activeTab || null;
}

function buildHtml(usageData, activeTab) {
  if (!usageData) return '<div class="text-slate-500 text-sm">No usage data found.</div>';
  const totalSeconds = Math.max(0, usageData.totalTime || 0);
  const total = formatTime(totalSeconds);
  const date = esc(usageData.date || '');
  const active = esc(activeTab || 'None');
  const entries = Object.entries(usageData.domains || {});
  entries.sort((a, b) => (b[1]?.totalTime || 0) - (a[1]?.totalTime || 0));
  const limited = showAll ? entries : entries.slice(0, 5);
  const list = limited.map(([domain, info]) => {
    const t = Math.max(0, info?.totalTime || 0);
    const pct = totalSeconds > 0 ? Math.round((t / totalSeconds) * 100) : 0;
    const dnParts = String(domain).split('.');
    const dnBase = dnParts.length >= 2 ? dnParts[dnParts.length - 2] : dnParts[0];
    const pretty = (info && info.name) ? info.name : (dnBase ? (dnBase.charAt(0).toUpperCase() + dnBase.slice(1).toLowerCase()) : domain);
    const name = esc(pretty);
    const timeText = esc(formatTime(t));
    const logoUrl = info && info.logo ? esc(info.logo) : '';
    return `
      <div class="flex items-center gap-2 p-2 rounded-md border border-slate-200 bg-white shadow-sm">
        ${logoUrl ? `<img class="w-7 h-7 rounded-md border border-slate-200" src="${logoUrl}" alt="${name}">` : `<div class="w-7 h-7 rounded-md border border-slate-200 bg-slate-200"></div>`}
        <div class="flex-1 px-2">
          <div class="flex justify-between">
            <div class="font-semibold text-xs text-slate-900 truncate">${name}</div>
            <div class="text-xs text-slate-600">${timeText}</div>
          </div>
          <div class="h-2 bg-slate-200 rounded-full overflow-hidden mt-2"><div class="h-full bg-gradient-to-r from-green-500 to-green-600" style="width:${pct}%"></div></div>
        </div>
      </div>
    `;
  }).join('');
  const moreBtn = (!showAll && entries.length > 5) ? '<div class="mt-2"><button id="showMoreBtn" class="bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-md font-semibold cursor-pointer transition duration-200">Show more</button></div>' : '';
  return `
    <div class="grid grid-cols-2 gap-2">
      <div class="bg-white border border-slate-200 rounded-md p-2 shadow-sm"><div class="text-xs text-slate-600">Date</div><div class="text-sm font-semibold text-slate-900">${date}</div></div>
      <div class="bg-white border border-slate-200 rounded-md p-2 shadow-sm"><div class="text-xs text-slate-600">Total Time</div><div class="text-sm font-semibold text-slate-900">${esc(total)}</div></div>
    </div>
    <div class="text-xs text-slate-600 my-2 font-semibold">Active Domain: ${active}</div>
    <div class="grid gap-2">${list || '<div class="text-slate-500 text-sm">No domains tracked yet.</div>'}</div>
    ${moreBtn}
  `;
}

async function render() {
  if (!dataDisplay) return;
  dataDisplay.innerHTML = '<div class="text-slate-500 text-sm">Loading...</div>';
  const [usage, active] = await Promise.all([getUsage(), getActive()]);
  dataDisplay.innerHTML = buildHtml(usage, active);
  const showBtn = document.getElementById('showMoreBtn');
  if (showBtn) {
    showBtn.addEventListener('click', () => {
      showAll = true;
      render();
    });
  }
}

function init() {
  if (getDataBtn) getDataBtn.addEventListener('click', () => { showAll = false; render(); });
  render();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
