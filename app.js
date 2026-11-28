/* Crave — encuentra dónde comer cerca de ti.
   Fuentes de datos:
   - Google Places (con clave de API): calificaciones, reseñas, "abierto ahora".
   - OpenStreetMap / Overpass (sin clave): gratis, sin calificaciones. */
'use strict';

const FOODS = [
  { id: 'tacos',        label: 'Tacos',        emoji: '🌮', q: 'tacos',               osm: 'taco|taquer' },
  { id: 'tortas',       label: 'Tortas',       emoji: '🥖', q: 'tortas',              osm: 'torta' },
  { id: 'mariscos',     label: 'Mariscos',     emoji: '🦐', q: 'mariscos',            osm: 'seafood|fish|marisc|ostion|pescad|coctel|cevich' },
  { id: 'pizza',        label: 'Pizza',        emoji: '🍕', q: 'pizza',               osm: 'pizz' },
  { id: 'hamburguesas', label: 'Hamburguesas', emoji: '🍔', q: 'hamburguesas',        osm: 'burger|hamburgues' },
  { id: 'pollo',        label: 'Pollo',        emoji: '🍗', q: 'pollo asado',         osm: 'chicken|pollo|wings|alitas' },
  { id: 'antojitos',    label: 'Antojitos',    emoji: '🌯', q: 'antojitos mexicanos', osm: 'mexican|antojit|quesadill|gordit|sope|tamal|pozol|birria|barbacoa' },
  { id: 'sushi',        label: 'Sushi',        emoji: '🍣', q: 'sushi',               osm: 'sushi|japanese|japon' },
  { id: 'china',        label: 'China',        emoji: '🥡', q: 'comida china',        osm: 'chinese|china|chino' },
  { id: 'cafe',         label: 'Café',         emoji: '☕', q: 'cafetería',           osm: 'coffee|cafe|café|cafeter', amenity: 'cafe' },
  { id: 'postres',      label: 'Postres',      emoji: '🍰', q: 'postres',             osm: 'dessert|cake|pastel|helad|nieve|postre|crepa|ice_cream', amenity: 'ice_cream' },
  { id: 'vegetariana',  label: 'Vegetariana',  emoji: '🥗', q: 'comida vegetariana',  osm: 'vegetarian|vegan|vegetarian|ensalad' },
];
const RATINGS = [
  { v: 0, label: 'Todas' },
  { v: 3.5, label: '★ 3.5+' },
  { v: 4, label: '★ 4+' },
  { v: 4.5, label: '★ 4.5+' },
];
const DEFAULT_CENTER = { lat: 19.4326, lng: -99.1332 }; // CDMX, si no hay ubicación
// Servidores públicos de OpenStreetMap; se consultan a la vez y gana el primero que responda.
const OVERPASS_URLS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const LS = { key: 'cc.apiKey', prefs: 'cc.prefs' };

const $ = (s) => document.querySelector(s);
const state = {
  center: { ...DEFAULT_CENTER },
  haveLocation: false,
  selected: new Set(['tacos']),
  custom: '',
  minRating: 0,
  radiusKm: 2,
  openNow: false,
  sort: 'distance',
  results: [],
  apiKey: localStorage.getItem(LS.key) || '',
  searching: false,
};
Object.assign(state, loadPrefs());

/* ---------- Mapa ---------- */
const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([state.center.lat, state.center.lng], 14);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const youMarker = L.marker([state.center.lat, state.center.lng], {
  icon: L.divIcon({ className: '', html: '<div class="you-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
  zIndexOffset: 1000,
  keyboard: false,
}).addTo(map).bindTooltip('Punto de búsqueda');
const radiusCircle = L.circle([state.center.lat, state.center.lng], {
  radius: state.radiusKm * 1000, color: '#2b6fe2', weight: 1, fillOpacity: 0.05, interactive: false,
}).addTo(map);
const resultsLayer = L.layerGroup().addTo(map);
const markersById = new Map();

map.on('click', (e) => {
  setCenter({ lat: e.latlng.lat, lng: e.latlng.lng }, false);
  $('#searchHereBtn').hidden = false;
});

function setCenter(c, isGps) {
  state.center = c;
  if (isGps) state.haveLocation = true;
  youMarker.setLatLng([c.lat, c.lng]);
  youMarker.setTooltipContent(isGps ? 'Tú estás aquí' : 'Punto de búsqueda');
  radiusCircle.setLatLng([c.lat, c.lng]);
}

function locate({ thenSearch = false, quiet = false } = {}) {
  if (!('geolocation' in navigator)) {
    if (!quiet) toast('Este dispositivo no permite obtener la ubicación. Toca el mapa para elegir un punto.');
    return;
  }
  setStatus('Buscando tu ubicación…');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      setStatus('');
      const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setCenter(c, true);
      map.setView([c.lat, c.lng], 15);
      $('#searchHereBtn').hidden = true;
      if (thenSearch) search();
    },
    (err) => {
      setStatus('');
      const msg = err.code === 1
        ? 'Sin permiso de ubicación. Actívalo en el navegador o toca el mapa para elegir un punto.'
        : 'No pude obtener tu ubicación. Toca el mapa para elegir un punto.';
      if (!quiet) toast(msg);
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
}

/* ---------- Filtros ---------- */
function renderFilters() {
  const chips = $('#foodChips');
  chips.innerHTML = '';
  for (const f of FOODS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.setAttribute('aria-pressed', state.selected.has(f.id));
    b.innerHTML = `<span aria-hidden="true">${f.emoji}</span>${f.label}`;
    b.onclick = () => {
      if (state.selected.has(f.id)) state.selected.delete(f.id); else state.selected.add(f.id);
      b.setAttribute('aria-pressed', state.selected.has(f.id));
      savePrefs();
    };
    chips.appendChild(b);
  }
  $('#customFood').value = state.custom;

  const seg = $('#ratingSeg');
  seg.innerHTML = '';
  for (const r of RATINGS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = r.label;
    b.setAttribute('role', 'radio');
    b.classList.toggle('on', state.minRating === r.v);
    b.setAttribute('aria-checked', state.minRating === r.v);
    b.onclick = () => { state.minRating = r.v; savePrefs(); renderFilters(); };
    seg.appendChild(b);
  }
  $('#radius').value = state.radiusKm;
  $('#radiusOut').textContent = fmtKm(state.radiusKm);
  $('#openNow').checked = state.openNow;
  renderMode();
}

function renderMode() {
  const google = !!state.apiKey;
  $('#modeBadge').textContent = google ? 'Google' : 'OpenStreetMap';
  $('#ratingSeg').classList.toggle('disabled', !google);
  $('#ratingLock').hidden = google;
  $('#openNowWrap').classList.toggle('disabled', !google);
  $('#openNowWrap').title = google ? '' : 'Requiere clave de Google';
}

$('#customFood').addEventListener('input', (e) => { state.custom = e.target.value; savePrefs(); });
$('#customFood').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
$('#radius').addEventListener('input', (e) => {
  state.radiusKm = Number(e.target.value);
  $('#radiusOut').textContent = fmtKm(state.radiusKm);
  radiusCircle.setRadius(state.radiusKm * 1000);
  savePrefs();
});
$('#openNow').addEventListener('change', (e) => { state.openNow = e.target.checked; savePrefs(); });
$('#searchBtn').addEventListener('click', () => search());
$('#searchHereBtn').addEventListener('click', () => { $('#searchHereBtn').hidden = true; search(); });
$('#locateBtn').addEventListener('click', () => locate({ thenSearch: state.results.length > 0 }));
$('#editBtn').addEventListener('click', () => showFilters(true));
document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
  state.sort = b.dataset.sort;
  document.querySelectorAll('[data-sort]').forEach((x) => x.classList.toggle('on', x === b));
  savePrefs();
  renderResults();
}));

function showFilters(show) {
  $('#filters').hidden = !show;
  $('#summary').hidden = show;
  if (show) $('#panel').scrollTop = 0;
}

function queries() {
  const list = FOODS.filter((f) => state.selected.has(f.id));
  const custom = state.custom.trim();
  if (custom) list.push({ id: 'custom', label: custom, emoji: '🍽️', q: custom, osm: accentInsensitive(custom), custom: true });
  return list;
}

/* ---------- Búsqueda ---------- */
async function search() {
  if (state.searching) return;
  const foods = queries();
  if (!foods.length) { toast('Elige al menos un tipo de comida o escribe lo que buscas.'); return; }

  state.searching = true;
  $('#searchBtn').disabled = true;
  const useGoogle = !!state.apiKey;
  setStatus(`Buscando ${foods.map((f) => f.label.toLowerCase()).join(', ')} cerca…`
    + (useGoogle ? '' : ' (en modo gratis puede tardar unos segundos)'));
  resultsLayer.clearLayers();
  markersById.clear();
  $('#results').innerHTML = '';
  $('#resultsHead').hidden = true;

  // Copia de los filtros: si tocas el mapa mientras busca, no se mezclan.
  const ctx = {
    center: { ...state.center },
    radiusKm: state.radiusKm,
    minRating: useGoogle ? state.minRating : 0,
    openNow: useGoogle && state.openNow,
  };
  try {
    const lists = useGoogle
      ? await Promise.all(foods.map((f) => searchGoogle(f, ctx)))
      : [await searchOSM(foods, ctx)];
    const seen = new Map();
    lists.flat().forEach((p) => {
      p.distKm = haversineKm(ctx.center, p);
      if (!seen.has(p.id)) seen.set(p.id, p);
    });
    let all = [...seen.values()].filter((p) => p.distKm <= ctx.radiusKm + 0.05);
    if (ctx.minRating) all = all.filter((p) => (p.rating ?? 0) >= ctx.minRating);
    state.results = all;
    state.searchCenter = ctx.center;
    showFilters(false);
    $('#summaryText').textContent = summaryText(foods);
    renderResults(true);
  } catch (err) {
    console.error(err);
    setStatus(err.userMessage || 'Algo falló al buscar. Revisa tu conexión e inténtalo de nuevo.', true);
  } finally {
    state.searching = false;
    $('#searchBtn').disabled = false;
  }
}

function summaryText(foods) {
  const parts = [foods.map((f) => `${f.emoji} ${f.label}`).join(', ')];
  if (state.apiKey && state.minRating) parts.push(`${state.minRating}★ o más`);
  parts.push(`hasta ${fmtKm(state.radiusKm)}`);
  if (state.apiKey && state.openNow) parts.push('abierto ahora');
  return parts.join(' · ');
}

/* Google Places (Maps JavaScript API → Place.searchByText) */
let googleLoading = null;
function loadGoogle() {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (googleLoading) return googleLoading;
  googleLoading = new Promise((resolve, reject) => {
    window.__ccGoogleReady = () => resolve();
    window.gm_authFailure = () => {
      toast('Google rechazó la clave. Revisa que sea correcta y que tenga activadas las APIs.');
    };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(state.apiKey)}`
      + '&v=weekly&loading=async&language=es&region=MX&callback=__ccGoogleReady';
    s.async = true;
    s.onerror = () => { googleLoading = null; s.remove(); reject(userErr('No se pudo cargar Google Maps. ¿Tienes internet?')); };
    document.head.appendChild(s);
  });
  return googleLoading;
}

async function searchGoogle(food, ctx) {
  await loadGoogle();
  const { Place, SearchByTextRankPreference } = await google.maps.importLibrary('places');
  const req = {
    textQuery: food.q,
    fields: ['id', 'displayName', 'location', 'rating', 'userRatingCount', 'formattedAddress',
      'googleMapsURI', 'priceLevel', 'businessStatus'],
    locationBias: { center: ctx.center, radius: Math.min(ctx.radiusKm * 1000, 50000) },
    rankPreference: SearchByTextRankPreference?.DISTANCE ?? 'DISTANCE',
    maxResultCount: 20,
    language: 'es',
    region: 'mx',
  };
  if (ctx.minRating) req.minRating = ctx.minRating;
  if (ctx.openNow) req.isOpenNow = true;
  let places;
  try {
    ({ places } = await Place.searchByText(req));
  } catch (e) {
    console.error(e);
    throw userErr('Google no respondió. Revisa tu clave (Places API (New) activada) o quítala en Ajustes para usar el modo gratis.');
  }
  return (places || [])
    .filter((p) => p.businessStatus !== 'CLOSED_PERMANENTLY' && p.location)
    .map((p) => ({
      id: 'g:' + p.id,
      placeId: p.id,
      name: p.displayName || 'Sin nombre',
      lat: p.location.lat(),
      lng: p.location.lng(),
      rating: p.rating ?? null,
      count: p.userRatingCount ?? 0,
      address: p.formattedAddress || '',
      price: priceText(p.priceLevel),
      url: p.googleMapsURI,
      food,
    }));
}

/* OpenStreetMap (Overpass): una sola consulta para todas las comidas elegidas. */
async function searchOSM(foods, ctx) {
  const r = Math.round(ctx.radiusKm * 1000);
  const { lat, lng } = ctx.center;
  const around = `(around:${r},${lat.toFixed(6)},${lng.toFixed(6)})`;
  const re = foods.map((f) => f.osm.replace(/["\\]/g, '')).join('|');
  const amenities = [...new Set(foods.map((f) => f.amenity).filter(Boolean))];
  const am = '["amenity"~"^(restaurant|fast_food|cafe|food_court|ice_cream|bar|pub)$"]';
  const q = `[out:json][timeout:25];(
    nwr${am}["cuisine"~"${re}",i]${around};
    nwr${am}["name"~"${re}",i]${around};
    ${amenities.length ? `nwr["amenity"~"^(${amenities.join('|')})$"]${around};` : ''}
  );out center tags 200;`;
  const matchers = foods.map((f) => ({ f, rx: new RegExp(f.osm, 'i') }));
  const foodFor = (t) => (matchers.find(({ f, rx }) =>
    rx.test(t.cuisine || '') || rx.test(t.name || '') || (f.amenity && t.amenity === f.amenity)) || matchers[0]).f;

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30000);
  let data;
  try {
    data = await Promise.any(OVERPASS_URLS.map(async (url) => {
      const res = await fetch(`${url}?data=${encodeURIComponent(q)}`, { signal: ctl.signal });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.elements)) throw new Error(`${url}: respuesta inválida`);
      return json;
    }));
  } catch (e) {
    console.error(e);
    throw userErr('Los servidores gratuitos de mapas no respondieron. Espera unos segundos e inténtalo de nuevo.');
  } finally {
    clearTimeout(timer);
    ctl.abort(); // cancela las consultas que siguen pendientes
  }
  return data.elements
    .map((el) => {
      const t = el.tags || {};
      const la = el.lat ?? el.center?.lat;
      const lo = el.lon ?? el.center?.lon;
      if (la == null || lo == null) return null;
      const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
      return {
        id: `o:${el.type}/${el.id}`,
        name: t.name || t.brand || 'Puesto sin nombre',
        lat: la,
        lng: lo,
        rating: null,
        count: 0,
        address: [street, t['addr:suburb'] || t['addr:city']].filter(Boolean).join(', '),
        hours: t.opening_hours || '',
        url: null,
        food: foodFor(t),
      };
    })
    .filter(Boolean);
}

/* ---------- Resultados ---------- */
function sortedResults() {
  const list = [...state.results];
  if (state.sort === 'rating') {
    list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.count - a.count || a.distKm - b.distKm);
  } else {
    list.sort((a, b) => a.distKm - b.distKm);
  }
  return list;
}

function renderResults(fit = false) {
  const ol = $('#results');
  ol.innerHTML = '';
  resultsLayer.clearLayers();
  markersById.clear();
  const list = sortedResults();
  const nearestId = state.results.reduce((best, p) => (!best || p.distKm < best.distKm ? p : best), null)?.id;

  if (!list.length) {
    $('#resultsHead').hidden = true;
    setStatus(state.apiKey
      ? 'No encontré lugares con esos filtros. Prueba a ampliar la distancia o bajar las estrellas.'
      : 'No encontré lugares en OpenStreetMap con esos filtros. Amplía la distancia, prueba otra comida o agrega una clave de Google en Ajustes para resultados más completos.');
    return;
  }
  setStatus(state.apiKey ? '' : 'Modo gratis: sin calificaciones. Agrega una clave de Google en Ajustes para ver estrellas.');
  $('#resultsHead').hidden = false;
  $('#resultsCount').textContent = `${list.length} lugar${list.length === 1 ? '' : 'es'}`;

  list.forEach((p) => {
    const isNearest = p.id === nearestId;
    const marker = L.marker([p.lat, p.lng], {
      icon: L.divIcon({
        className: '',
        html: `<div class="pin${isNearest ? ' nearest' : ''}"><span>${p.food.emoji}</span></div>`,
        iconSize: isNearest ? [42, 42] : [34, 34],
        iconAnchor: isNearest ? [21, 42] : [17, 34],
        popupAnchor: [0, isNearest ? -40 : -32],
      }),
      zIndexOffset: isNearest ? 500 : 0,
      title: p.name,
    }).bindPopup(popupHtml(p, isNearest));
    marker.on('click', () => highlightCard(p.id));
    resultsLayer.addLayer(marker);
    markersById.set(p.id, marker);

    const li = document.createElement('li');
    li.className = 'card' + (isNearest ? ' nearest' : '');
    li.id = 'card-' + cssId(p.id);
    li.innerHTML = `
      ${isNearest ? '<div class="tagline">El más cercano</div>' : ''}
      <h3>${esc(p.name)}</h3>
      <div class="dist">${fmtDist(p.distKm)}</div>
      <div class="meta">
        ${p.rating != null ? `<span>${starsHtml(p.rating)} <span class="stars-num">${p.rating.toFixed(1)}</span> (${p.count.toLocaleString('es-MX')})</span>` : (state.apiKey ? '<span>Sin calificaciones</span>' : '')}
        <span>${p.food.emoji} ${esc(p.food.label)}</span>
        ${p.price ? `<span>${p.price}</span>` : ''}
        <span>~${walkMin(p.distKm)} min a pie</span>
      </div>
      ${p.address ? `<div class="addr">${esc(p.address)}</div>` : ''}
      ${p.hours ? `<div class="addr">Horario: ${esc(p.hours)}</div>` : ''}
      <div class="actions">
        <button type="button" data-act="map">Ver en mapa</button>
        <a class="go" href="${directionsUrl(p)}" target="_blank" rel="noopener">Cómo llegar</a>
      </div>`;
    li.querySelector('[data-act="map"]').onclick = () => focusPlace(p.id);
    ol.appendChild(li);
  });

  if (fit) {
    const pts = list.map((p) => [p.lat, p.lng]);
    const c = state.searchCenter || state.center;
    pts.push([c.lat, c.lng]);
    map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
    const nearest = markersById.get(nearestId);
    if (nearest) setTimeout(() => nearest.openPopup(), 350);
  }
}

function focusPlace(id) {
  const m = markersById.get(id);
  if (!m) return;
  map.setView(m.getLatLng(), Math.max(map.getZoom(), 16), { animate: true });
  m.openPopup();
  highlightCard(id);
  $('#map').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function highlightCard(id) {
  const el = document.getElementById('card-' + cssId(id));
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  el.animate([{ background: 'var(--accent-soft)' }, { background: 'var(--surface)' }], { duration: 900 });
}

function popupHtml(p, isNearest) {
  return `${isNearest ? '<div style="color:#e2552b;font-weight:700;font-size:12px">EL MÁS CERCANO</div>' : ''}
    <b>${esc(p.name)}</b><br>
    ${p.rating != null ? `${starsHtml(p.rating)} ${p.rating.toFixed(1)} · ` : ''}${fmtDist(p.distKm)}<br>
    <a class="go" href="${directionsUrl(p)}" target="_blank" rel="noopener">Cómo llegar →</a>`;
}

function directionsUrl(p) {
  let u = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
  if (p.placeId) u += `&destination_place_id=${encodeURIComponent(p.placeId)}`;
  return u;
}

/* ---------- Ajustes ---------- */
const dlg = $('#settings');
$('#settingsBtn').addEventListener('click', () => { $('#apiKey').value = state.apiKey; dlg.showModal(); });
dlg.addEventListener('close', () => {
  const before = state.apiKey;
  if (dlg.returnValue === 'save') state.apiKey = $('#apiKey').value.trim();
  if (dlg.returnValue === 'clear') state.apiKey = '';
  if (state.apiKey === before) return;
  if (state.apiKey) localStorage.setItem(LS.key, state.apiKey); else localStorage.removeItem(LS.key);
  if (before && state.apiKey !== before) {
    // Google Maps no permite cambiar la clave sin recargar.
    location.reload();
    return;
  }
  renderMode();
  toast(state.apiKey ? 'Clave guardada. Ahora verás calificaciones.' : 'Usando OpenStreetMap (modo gratis).');
});

/* ---------- Utilidades ---------- */
function haversineKm(a, b) {
  const R = 6371, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtKm(km) { return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toLocaleString('es-MX')} km`; }
function fmtDist(km) { return km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toFixed(1)} km`; }
function walkMin(km) { return Math.max(1, Math.round((km * 1.3 / 4.8) * 60)); }
function starsHtml(r) {
  const full = Math.round(r);
  return `<span class="stars" aria-label="${r.toFixed(1)} estrellas">${'★'.repeat(full)}${'☆'.repeat(5 - full)}</span>`;
}
function priceText(level) {
  const map = { INEXPENSIVE: '$', MODERATE: '$$', EXPENSIVE: '$$$', VERY_EXPENSIVE: '$$$$' };
  return map[level] || '';
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function cssId(id) { return id.replace(/[^a-zA-Z0-9_-]/g, '_'); }
function accentInsensitive(text) {
  const groups = { a: '[aá]', e: '[eé]', i: '[ií]', o: '[oó]', u: '[uúü]', n: '[nñ]' };
  return text.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/).filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\"]/g, '').replace(/[aeioun]/g, (c) => groups[c]))
    .filter(Boolean)
    .join('|') || 'xxxxxx';
}
function userErr(msg) { const e = new Error(msg); e.userMessage = msg; return e; }
function setStatus(msg, isError = false) {
  const s = $('#status');
  s.textContent = msg;
  s.classList.toggle('error', isError);
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
}
function savePrefs() {
  localStorage.setItem(LS.prefs, JSON.stringify({
    selected: [...state.selected], custom: state.custom, minRating: state.minRating,
    radiusKm: state.radiusKm, openNow: state.openNow, sort: state.sort,
  }));
}
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(LS.prefs) || 'null');
    if (!p) return {};
    return {
      selected: new Set((p.selected || []).filter((id) => FOODS.some((f) => f.id === id))),
      custom: p.custom || '',
      minRating: RATINGS.some((r) => r.v === p.minRating) ? p.minRating : 0,
      radiusKm: Math.min(15, Math.max(0.5, Number(p.radiusKm) || 2)),
      openNow: !!p.openNow,
      sort: p.sort === 'rating' ? 'rating' : 'distance',
    };
  } catch { return {}; }
}

/* ---------- Inicio ---------- */
renderFilters();
radiusCircle.setRadius(state.radiusKm * 1000);
document.querySelectorAll('[data-sort]').forEach((x) => x.classList.toggle('on', x.dataset.sort === state.sort));
locate({ quiet: true });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
