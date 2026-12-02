'use strict';

const API = 'https://all.api.radio-browser.info/json';
const PAGE_SIZE = 60;
const QUICK_COUNTRIES = [
  { code: 'US', name: 'الولايات المتحدة', flag: '🇺🇸' },
  { code: 'GB', name: 'المملكة المتحدة', flag: '🇬🇧' },
  { code: 'FR', name: 'فرنسا', flag: '🇫🇷' },
  { code: 'EG', name: 'مصر', flag: '🇪🇬' },
  { code: 'SA', name: 'السعودية', flag: '🇸🇦' },
  { code: 'JP', name: 'اليابان', flag: '🇯🇵' },
  { code: 'BR', name: 'البرازيل', flag: '🇧🇷' }
];
const countryNames = new Intl.DisplayNames(['ar'], { type: 'region' });
const els = Object.fromEntries(['countrySelect','searchInput','quickCountries','stationList','stationTotal','resultCount','listTitle','loadMore','audio','playButton','playIcon','playStatus','playerName','playerCountry','playerArt','playerFavorite','volumeControl','favCount','toast','equalizer'].map(id => [id, document.getElementById(id)]));
let countries = [];
let stations = [];
let offset = 0;
let total = 0;
let selectedStation = null;
let activeView = 'discover';
let requestToken = 0;
let toastTimer;
let favorites = loadFavorites();

function loadFavorites() {
  try { return JSON.parse(localStorage.getItem('mowja-favorites') || '[]'); }
  catch { return []; }
}
function saveFavorites() {
  localStorage.setItem('mowja-favorites', JSON.stringify(favorites));
  els.favCount.textContent = favorites.length;
}
function escapeHTML(value = '') {
  return String(value).replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
}
function normalizeCountryName(country) {
  if (country.iso_3166_1) {
    try { return countryNames.of(country.iso_3166_1); } catch { /* use API name */ }
  }
  return country.name || 'دولة غير معروفة';
}
function countryFlag(code = '') {
  if (!/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(...[...code].map(char => 127397 + char.charCodeAt(0)));
}
async function fetchJSON(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'MowjaRadio/1.0' } });
  if (!response.ok) throw new Error(`تعذّر تحميل البيانات (${response.status})`);
  return response.json();
}
async function loadCountries() {
  try {
    countries = await fetchJSON(`${API}/countries?order=stationcount&reverse=true&hidebroken=true`);
    countries = countries.filter(country => country.iso_3166_1 && country.stationcount > 0);
    els.countrySelect.innerHTML = '<option value="">كل دول العالم</option>' + countries.map(country =>
      `<option value="${escapeHTML(country.iso_3166_1)}">${countryFlag(country.iso_3166_1)} ${escapeHTML(normalizeCountryName(country))} (${Number(country.stationcount).toLocaleString('ar')})</option>`
    ).join('');
    renderQuickCountries();
    els.stationTotal.textContent = `${countries.reduce((sum, item) => sum + Number(item.stationcount || 0), 0).toLocaleString('ar')} محطة`;
    await loadStations(true);
  } catch (error) {
    showError(error.message);
  }
}
function renderQuickCountries() {
  els.quickCountries.innerHTML = QUICK_COUNTRIES.map(country =>
    `<button class="chip" data-country="${country.code}">${country.flag} ${country.name}</button>`
  ).join('');
}
function currentCountry() { return els.countrySelect.value; }
function currentSearch() { return els.searchInput.value.trim(); }
function buildStationURL(start, search) {
  const params = new URLSearchParams({ limit: PAGE_SIZE, offset: start, order: 'clickcount', reverse: 'true', hidebroken: 'true' });
  if (currentCountry()) params.set('countrycode', currentCountry());
  if (search) params.set('name', search);
  return `${API}/stations/search?${params}`;
}
async function loadStations(reset = false) {
  const token = ++requestToken;
  if (reset) {
    offset = 0;
    total = 0;
    stations = [];
    els.stationList.innerHTML = '<div class="loading-state">جارٍ البحث عن ��وجتك التالية…</div>';
    els.loadMore.classList.add('hidden');
  }
  const search = currentSearch();
  try {
    const results = await fetchJSON(buildStationURL(offset, search));
    if (token !== requestToken) return;
    if (reset) stations = results;
    else stations = stations.concat(results);
    offset += results.length;
    total = results.length < PAGE_SIZE ? offset : Math.max(offset + 1, total);
    if (!search && currentCountry()) {
      const country = countries.find(item => item.iso_3166_1 === currentCountry());
      if (country) total = Number(country.stationcount) || total;
    }
    updateListHeading();
    renderStations();
    els.loadMore.classList.toggle('hidden', results.length < PAGE_SIZE || activeView === 'favorites');
  } catch (error) {
    if (token !== requestToken) return;
    if (reset) showError(error.message);
    else toast(error.message);
  }
}
function updateListHeading() {
  if (activeView === 'favorites') {
    els.listTitle.textContent = 'محطاتي المفضلة';
    els.resultCount.textContent = `${favorites.length.toLocaleString('ar')} محطة`;
    return;
  }
  const country = countries.find(item => item.iso_3166_1 === currentCountry());
  els.listTitle.textContent = country ? `محطات ${normalizeCountryName(country)}` : (currentSearch() ? 'نتائج البحث' : 'محطات من حول العالم');
  els.resultCount.textContent = `${stations.length.toLocaleString('ar')}${total > stations.length ? ` من ${total.toLocaleString('ar')}` : ''} محطة`;
}
function stationId(station) { return station.stationuuid || station.url_resolved || station.url; }
function isFavorite(station) { return favorites.some(item => stationId(item) === stationId(station)); }
function stationLogo(station, large = false) {
  const fallback = '<span>♫</span>';
  if (!station.favicon) return fallback;
  const url = escapeHTML(station.favicon);
  return `<img src="${url}" alt="" loading="lazy" onerror="this.outerHTML='${fallback}'">`;
}
function renderStations() {
  const visible = activeView === 'favorites' ? favorites : stations;
  updateListHeading();
  if (!visible.length) {
    els.stationList.innerHTML = `<div class="empty-state"><span class="empty-icon">${activeView === 'favorites' ? '♡' : '♫'}</span>${activeView === 'favorites' ? 'لم تحفظ أي محطة بعد. اضغط ♡ بجانب محطة لإضافتها هنا.' : 'لم نعثر على محطات مطابقة. جرّب البحث باسم مختلف.'}</div>`;
    return;
  }
  els.stationList.innerHTML = visible.map(station => {
    const id = escapeHTML(stationId(station));
    const saved = isFavorite(station);
    const tags = String(station.tags || '').split(',').map(tag => tag.trim()).filter(Boolean).slice(0, 2);
    const detail = [station.country || (station.countrycode ? countryNames.of(station.countrycode) : ''), station.codec && station.bitrate ? `${station.codec} · ${station.bitrate} kbps` : station.codec].filter(Boolean).join(' · ');
    return `<article class="station-card" data-id="${id}">
      <div class="station-logo">${stationLogo(station)}</div>
      <div class="station-info"><strong title="${escapeHTML(station.name)}">${escapeHTML(station.name || 'محطة إذاعية')}</strong><span>${escapeHTML(detail || 'بث إذاعي مباشر')}</span></div>
      <div class="station-tags">${tags.map(tag => `<span class="station-tag">${escapeHTML(tag)}</span>`).join('')}</div>
      <button class="station-favorite ${saved ? 'saved' : ''}" data-action="favorite" data-id="${id}" aria-label="${saved ? 'إزالة من' : 'إضافة إلى'} المفضلة" title="${saved ? 'إزالة من' : 'إضافة إلى'} المفضلة">${saved ? '♥' : '♡'}</button>
      <button class="station-play" data-action="play" data-id="${id}" aria-label="تشغيل ${escapeHTML(station.name)}">▶</button>
    </article>`;
  }).join('');
}
function showError(message) {
  els.stationList.innerHTML = `<div class="error-state">تعذّر الاتصال بدليل المحطات.<br>${escapeHTML(message)}<br>تحقق من اتصالك بالإنترنت ثم أعد المحاولة.</div>`;
}
function findStation(id) { return [...stations, ...favorites].find(station => stationId(station) === id); }
function playStation(station) {
  if (!station) return;
  selectedStation = station;
  const source = station.url_resolved || station.url;
  els.playerName.textContent = station.name || 'محطة إذاعية';
  els.playerCountry.textContent = [station.country, station.tags?.split(',').slice(0, 2).join(' · ')].filter(Boolean).join(' · ') || 'بث مباشر من العالم';
  els.playerArt.innerHTML = stationLogo(station, true);
  els.playButton.disabled = false;
  els.audio.src = source;
  els.audio.volume = Number(els.volumeControl.value);
  els.audio.play().then(() => setPlaying(true)).catch(() => {
    setPlaying(false);
    els.playStatus.textContent = 'تعذّر تشغيل البث';
    toast('تعذّر تشغيل هذه المحطة. قد يكون البث متوقفًا أو غير متاح.');
  });
  els.playerFavorite.classList.toggle('saved', isFavorite(station));
  els.playerFavorite.textContent = isFavorite(station) ? '♥' : '♡';
  els.playerFavorite.setAttribute('aria-label', isFavorite(station) ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة');
}
function setPlaying(playing) {
  els.playIcon.textContent = playing ? 'Ⅱ' : '▶';
  els.playButton.setAttribute('aria-label', playing ? 'إيقاف مؤقت' : 'تشغيل');
  els.playStatus.textContent = playing ? 'على الهواء الآن' : 'متوقف مؤقتًا';
  els.equalizer.classList.toggle('playing', playing);
}
function toggleFavorite(station) {
  if (!station) return;
  if (isFavorite(station)) {
    favorites = favorites.filter(item => stationId(item) !== stationId(station));
    toast('أُزيلت المحطة من المفضلة');
  } else {
    favorites.unshift(station);
    toast('أُضيفت المحطة إلى المفضلة');
  }
  saveFavorites();
  if (selectedStation && stationId(selectedStation) === stationId(station)) {
    const saved = isFavorite(station);
    els.playerFavorite.classList.toggle('saved', saved);
    els.playerFavorite.textContent = saved ? '♥' : '♡';
    els.playerFavorite.setAttribute('aria-label', saved ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة');
  }
  renderStations();
}
function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
}
function setView(view) {
  activeView = view;
  document.querySelectorAll('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  if (view === 'favorites') {
    els.chips = els.quickCountries;
    els.quickCountries.classList.add('hidden');
    els.loadMore.classList.add('hidden');
    renderStations();
  } else {
    els.quickCountries.classList.remove('hidden');
    loadStations(true);
  }
}

els.countrySelect.addEventListener('change', () => {
  if (activeView !== 'discover') setView('discover');
  document.querySelectorAll('.chip').forEach(chip => chip.classList.toggle('active', chip.dataset.country === currentCountry()));
  loadStations(true);
});
let searchTimer;
els.searchInput.addEventListener('input', () => {
  if (activeView !== 'discover') setView('discover');
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadStations(true), 350);
});
els.quickCountries.addEventListener('click', event => {
  const button = event.target.closest('[data-country]');
  if (!button) return;
  els.countrySelect.value = currentCountry() === button.dataset.country ? '' : button.dataset.country;
  document.querySelectorAll('.chip').forEach(chip => chip.classList.toggle('active', chip.dataset.country === currentCountry()));
  loadStations(true);
});
document.querySelector('.main-nav').addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (button) setView(button.dataset.view);
});
els.stationList.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const station = findStation(button.dataset.id);
  if (button.dataset.action === 'play') playStation(station);
  if (button.dataset.action === 'favorite') toggleFavorite(station);
});
els.loadMore.addEventListener('click', () => loadStations(false));
els.playButton.addEventListener('click', () => {
  if (!selectedStation) return;
  if (els.audio.paused) els.audio.play().then(() => setPlaying(true)).catch(() => toast('تعذّر استئناف البث.'));
  else els.audio.pause();
});
els.audio.addEventListener('pause', () => setPlaying(false));
els.audio.addEventListener('playing', () => setPlaying(true));
els.audio.addEventListener('error', () => { if (selectedStation) { setPlaying(false); els.playStatus.textContent = 'البث غير متاح'; } });
els.volumeControl.addEventListener('input', () => { els.audio.volume = Number(els.volumeControl.value); });
els.playerFavorite.addEventListener('click', () => toggleFavorite(selectedStation));
document.addEventListener('keydown', event => {
  if (event.key === '/' && !['INPUT','TEXTAREA'].includes(document.activeElement.tagName)) { event.preventDefault(); els.searchInput.focus(); }
  if (event.code === 'Space' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName) && selectedStation) { event.preventDefault(); els.playButton.click(); }
});
saveFavorites();
loadCountries();
