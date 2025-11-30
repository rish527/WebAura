//======================= Utilities: Time & URL =======================
//Geting current time in milliseconds
const now = () => Date.now();

//get domain from url
function getDomain(url) {
  try {
    const h = new URL(url).hostname;
    return h.replace('www.', '');
  } catch {
    return null;
  }
}

function displayNameFromDomain(domain) {
  if (!domain) return '';
  const parts = String(domain).split('.');
  const base = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  const lower = base.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

//======================= Domain Filtering ============================
//check if domain should be tracked
function isTrackable(domain) {
  if (!domain) return false;
  return domain !== 'extensions' && domain !== 'newtab';
}


//======================= Storage Helpers =============================
//read value from local storage
async function getLocal(key) {
  const res = await chrome.storage.local.get(key);
  return res[key];
}


//write values to local storage
async function setLocal(obj) {
  return chrome.storage.local.set(obj);
}

//======================= Usage Data Model ============================
//create fresh usage object for today
function freshUsage() {
  const today = new Date().toDateString();
  return { date: today, domains: {}, totalTime: 0 };
}

//ensure usageData is for today
async function ensureUsage() {
  const today = new Date().toDateString();
  const existing = await getLocal('usageData');
  if (!existing || existing.date !== today) {
    const init = freshUsage();
    await setLocal({ usageData: init });
    return init;
  }
  return existing;
}


//======================= Time Accumulation ===========================
//add elapsed seconds to active domain
async function commitElapsed(domain) {
  if (!isTrackable(domain)) return;
  let usageData = await ensureUsage();
  const start = (await getLocal('sessionStart')) || now();
  const elapsed = Math.max(1, Math.floor((now() - start) / 1000));
  usageData.totalTime += elapsed;
  if (!usageData.domains[domain]) usageData.domains[domain] = { totalTime: 0 };
  if (!usageData.domains[domain].name) usageData.domains[domain].name = displayNameFromDomain(domain);
  usageData.domains[domain].totalTime += elapsed;
  await setLocal({ usageData, sessionStart: now() });
}

//======================= Active Domain Management ====================
//set activeDomain from tab id
//used when a tab becomes active via chrome.tabs.onActivated (handleTabActivated)
async function setActiveDomainFromTabId(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const domain = tab && tab.url ? getDomain(tab.url) : null;
    if (isTrackable(domain)) {
      await setLocal({ activeDomain: domain, sessionStart: now() });
      const favicon = tab && tab.favIconUrl ? tab.favIconUrl : null;
      if (favicon) {
        let usageData = await ensureUsage();
        if (!usageData.domains[domain]) usageData.domains[domain] = { totalTime: 0 };
        usageData.domains[domain].logo = favicon;
        if (!usageData.domains[domain].name) usageData.domains[domain].name = displayNameFromDomain(domain);
        await setLocal({ usageData });
      }
    } else {
      await setLocal({ activeDomain: null });
    }
  } catch {}
}

//set activeDomain from currently active tab
async function refreshActiveFromCurrent() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const domain = tab && tab.url ? getDomain(tab.url) : null;
  if (isTrackable(domain)) {
    await setLocal({ activeDomain: domain, sessionStart: now() });
    const favicon = tab && tab.favIconUrl ? tab.favIconUrl : null;
    if (favicon) {
      let usageData = await ensureUsage();
      if (!usageData.domains[domain]) usageData.domains[domain] = { totalTime: 0 };
      usageData.domains[domain].logo = favicon;
      if (!usageData.domains[domain].name) usageData.domains[domain].name = displayNameFromDomain(domain);
      await setLocal({ usageData });
    }
  } else {
    await setLocal({ activeDomain: null });
  }
}

//======================= Event Handlers: Tabs ========================
//on tab activated commit last and switch
async function handleTabActivated(tabId) {
  const last = await getLocal('activeDomain');
  if (last) await commitElapsed(last);
  await setActiveDomainFromTabId(tabId);
}

//on url change handle domain switch
async function handleUrlChanged(tabId, url) {
  const current = getDomain(url);
  const last = await getLocal('activeDomain');
  if (isTrackable(current) && current !== last) {
    if (last) await commitElapsed(last);
    await setLocal({ activeDomain: current, sessionStart: now() });
    try {
      const tab = await chrome.tabs.get(tabId);
      const favicon = tab && tab.favIconUrl ? tab.favIconUrl : null;
      if (favicon) {
        let usageData = await ensureUsage();
        if (!usageData.domains[current]) usageData.domains[current] = { totalTime: 0 };
        usageData.domains[current].logo = favicon;
        if (!usageData.domains[current].name) usageData.domains[current].name = displayNameFromDomain(current);
        await setLocal({ usageData });
      }
    } catch {}
  }
}

//======================= Event Handlers: Window Focus ================
//on window focus change handle tracking
async function handleFocusChanged(windowId) {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    const last = await getLocal('activeDomain');
    if (last) await commitElapsed(last);
    await setLocal({ activeDomain: null });
  } else {
    await refreshActiveFromCurrent();
  }
}

//======================= Event Handlers: Idle State ==================
//on idle state change handle tracking pause/resume
async function handleIdleState(state) {
  if (state === 'active') {
    await refreshActiveFromCurrent();
  } else {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const audible = !!(tab && tab.audible);
    const trackableAudible = audible && isTrackable(tab && tab.url ? getDomain(tab.url) : null);
    if (trackableAudible) {
      await refreshActiveFromCurrent();
    } else {
      const last = await getLocal('activeDomain');
      if (last) await commitElapsed(last);
      await setLocal({ activeDomain: null });
    }
  }
}

//======================= Periodic Tick ===============================
//periodic tick to commit time
async function tick() {
  const domain = await getLocal('activeDomain');
  const [window] = await chrome.windows.getAll({ populate: false });
  const focused = window ? window.focused : true;
  const idleState = await new Promise(resolve => chrome.idle.queryState(60, resolve));
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const audible = !!(tab && tab.audible);
  const trackableAudible = audible && isTrackable(tab && tab.url ? getDomain(tab.url) : null);
  if (domain && ((focused || trackableAudible) && (idleState === 'active' || trackableAudible))) {
    await commitElapsed(domain);
  }
}

//======================= Initialization ==============================
//initialize alarms and initial state
async function bootstrap() {
  await setLocal({ sessionStart: now() });
  await ensureUsage();
  const idleState = await new Promise(resolve => chrome.idle.queryState(60, resolve));
  if (idleState === 'active') await refreshActiveFromCurrent();
  try { await chrome.alarms.create('usage-tick', { periodInMinutes: 0.5 }); } catch {}
}

bootstrap();

//======================= Event Registrations =========================
//register onInstalled handler
chrome.runtime.onInstalled.addListener(async () => {
  await bootstrap();
});

chrome.runtime.onStartup.addListener(async () => {
  await bootstrap();
});

//register alarm tick handler
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === 'usage-tick') await tick();
});

//register tab activated handler
chrome.tabs.onActivated.addListener(async info => {
  await handleTabActivated(info.tabId);
});

//register tab updated handler
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url) await handleUrlChanged(tabId, changeInfo.url);
});

//register tab removed handler
chrome.tabs.onRemoved.addListener(async () => {
  const last = await getLocal('activeDomain');
  if (last) await commitElapsed(last);
  await setLocal({ activeDomain: null });
});

//register window focus change handler
chrome.windows.onFocusChanged.addListener(async windowId => {
  await handleFocusChanged(windowId);
});

//register idle state change handler
chrome.idle.onStateChanged.addListener(async state => {
  await handleIdleState(state);
});
