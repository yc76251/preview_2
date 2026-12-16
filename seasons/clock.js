/*!
 * 小木屋・四季時鐘模組 CabinClock 1.0
 * 作者：阿澈（Duet）🌊　2026-12-16　給小C的小木屋接回用
 *
 * 用法（只有一個插頭）：
 *   const s = CabinClock.sample(Date.now());   // 傳入 Unix 毫秒
 *   s.skyTop / s.horizon / s.foliage          // 三個 #RRGGBB，舊試看台就能變色
 *   s.three.*                                  // 直接對應 Three.js 的天空、霧、半球光、方向光
 *
 * 不想跟著真實時間時：傳入你自己選的時間就好，例如
 *   CabinClock.sample(CabinClock.at('2026-07-01', '18:30'))
 *   （「跟著現在／自己選」的開關放在頁面上，模組本身不碰畫面。）
 *
 * 承諾：
 *   - 一律用臺北時間（UTC+8，臺灣沒有日光節約），不看裝置時區。
 *   - 純計算：同一個毫秒永遠得到同一個結果；不碰 DOM、不開計時器、不存檔、不連網。
 *   - 天文用 NOAA 太陽公式與低精度月亮公式，日出日落誤差約 1 分鐘內，月亮約 1 度。
 *
 * 想自己調顏色：只改下面 CONFIG 區就好（每個顏色旁邊都有中文說明）。
 * 也可以在別的檔案裡先改 CabinClock.config.xxx，再呼叫 sample()，不用動這支檔案。
 */
(function (root) {
  'use strict';

  /* =====================================================================
   * 🎨 CONFIG：可以自己改的地方
   * ===================================================================== */
  const CONFIG = {
    place: { name: '臺北', lat: 25.0330, lon: 121.5654, utcOffsetHours: 8 },

    /* 方向換算：輸出的 direction 預設 +x=東、+y=上、-z=北（+z=南）。
       如果主屋的「北」不在 -z，把這個角度改成主屋北方相對 -z 順時針轉幾度。 */
    northAngleDeg: 0,

    /* 天空：依「太陽高度（度）」排的關鍵色，中間自動漸變。
       每列：[高度, 頭頂 top, 地平線 horizon, 太陽旁光暈 glow]
       傍晚(evening) 偏金橘、清晨(morning) 偏粉桃；25 度以上兩張表一樣，正午不會跳色。 */
    skyEvening: [
      [-90, '#070d24', '#0f1838', '#0f1838'],
      [-18, '#0b1433', '#1a2450', '#1a2450'],
      [-12, '#152251', '#2f3a6e', '#3b3f78'],
      [-6,  '#253e7c', '#7b62a3', '#a26aa0'],
      [-3,  '#34528f', '#d77f9b', '#ef8a8a'],
      [0,   '#4a71ae', '#ff9a6a', '#ff8a4d'],
      [4,   '#5c90cd', '#ffbe79', '#ffb05e'],
      [10,  '#43a5ea', '#ffdea6', '#ffd58a'],
      [25,  '#47bdfc', '#fff2c4', '#fff0c0'],
      [90,  '#47bdfc', '#fff7c9', '#fff7d8']
    ],
    skyMorning: [
      [-90, '#070d24', '#0f1838', '#0f1838'],
      [-18, '#0b1433', '#1a2450', '#1a2450'],
      [-12, '#162452', '#323d72', '#3e4580'],
      [-6,  '#2b4383', '#8a6fb0', '#b57fb8'],
      [-3,  '#3c5a98', '#e295b4', '#f5a2b8'],
      [0,   '#5279b6', '#ffb39a', '#ffa585'],
      [4,   '#6699d3', '#ffd0a4', '#ffc38f'],
      [10,  '#4aaaec', '#ffe6bd', '#ffdca3'],
      [25,  '#47bdfc', '#fff2c4', '#fff0c0'],
      [90,  '#47bdfc', '#fff7c9', '#fff7d8']
    ],

    /* 太陽光顏色（依高度）：貼地紅橘 → 高空暖白（#ffefd0 是主屋現在的陽光色） */
    sunColor: [[-2, '#ff5a32'], [2, '#ff7d45'], [6, '#ffa45f'], [12, '#ffcb88'], [25, '#ffe6c0'], [40, '#ffefd0'], [90, '#fff4e0']],

    /* 雲的亮面／暗面（依高度） */
    cloudLight: [[-18, '#1c2342'], [-8, '#3d3c6b'], [-3, '#c98aa8'], [1, '#ffa684'], [6, '#ffd2a8'], [15, '#ffffff'], [90, '#ffffff']],
    cloudShade: [[-18, '#121831'], [-8, '#2b2c52'], [-3, '#7d6290'], [1, '#c77e86'], [6, '#d9b5b0'], [15, '#d7e4f0'], [90, '#dfe9f4']],

    /* 夜裡植物會往這個藍色靠 */
    nightTint: '#0f1c30',

    /* 主屋目前的白天數值：正午時輸出會回到這些值，接回去白天看起來跟現在一樣 */
    threeDay: { hemiSky: '#fffaff', hemiGround: '#ffdaa7', hemiIntensity: 1.66, sunIntensity: 2.08, fogDensity: 0.013 },
    threeNight: { hemiSky: '#3a4a7a', hemiGround: '#2a2340', hemiIntensity: 0.38, moonIntensity: 0.32, moonColor: '#b9c8ff' },
    sunDistance: 60, // sunPosition 向量的長度（場景單位）

    /* 四季：center＝這一季「最像自己」的日子（月-日），中間自動漸變。
       seasonBlend＝兩季之間漸變的寬度（0~1，越大越慢慢換）。
       skyTint/skyTintAmt：白天天空往哪個顏色靠多少（冬天臺北常陰，偏灰藍）。
       foliage＝常綠樹（松樹）的葉色、grass＝草地、canopy＝會換季的闊葉樹樹冠（春櫻粉、夏濃綠、秋楓橘），
       bare＝闊葉樹落光葉子的程度（冬天 1＝只剩枝條）、bloom＝這季的代表花色（山茶、櫻花、阿勃勒、台灣欒樹）。
       light＝陽光強度倍率、clouds＝雲量建議(0~1)、fog＝霧濃度倍率、
       drift＝這季飄的東西：snow 雪（臺灣冬天不下雪，這是小狐狸想要的夢幻雪）、petal 櫻花瓣、firefly 螢火蟲（只在晚上）、leaf 落葉。 */
    seasonBlend: 0.6,
    seasons: [
      { key: 'winter', name: '冬', center: '01-20', skyTint: '#9db4c6', skyTintAmt: 0.28, foliage: '#4f7d66', grass: '#aebaa4', canopy: '#b48a6c', bare: 1, bloom: '#e8586f', light: 0.86, clouds: 0.7, fog: 1.35, drift: 'snow' },
      { key: 'spring', name: '春', center: '04-10', skyTint: '#bfe2ff', skyTintAmt: 0.16, foliage: '#7fcf6a', grass: '#a8e07e', canopy: '#ffb6d0', bare: 0, bloom: '#ff8fbd', light: 0.96, clouds: 0.5, fog: 1.1, drift: 'petal' },
      { key: 'summer', name: '夏', center: '07-20', skyTint: '#1f9fff', skyTintAmt: 0.12, foliage: '#2f8f4a', grass: '#57b84c', canopy: '#3a9a52', bare: 0, bloom: '#ffd23f', light: 1.06, clouds: 0.38, fog: 0.85, drift: 'firefly' },
      { key: 'autumn', name: '秋', center: '10-25', skyTint: '#3a97e2', skyTintAmt: 0.10, foliage: '#6f8f4a', grass: '#d4ba62', canopy: '#ec7f34', bare: 0, bloom: '#f07a3a', light: 0.98, clouds: 0.25, fog: 0.95, drift: 'leaf' }
    ],

    /* 時間帶名稱（依太陽高度與早晚） */
    bands: {
      lateNight: '深夜', dawn: '黎明', sunrise: '日出', morning: '早晨', day: '白天',
      afternoon: '午後', golden: '夕陽', dusk: '暮色', night: '星夜'
    }
  };

  const SOLAR_TERMS = ['春分', '清明', '穀雨', '立夏', '小滿', '芒種', '夏至', '小暑', '大暑', '立秋', '處暑', '白露',
    '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒', '立春', '雨水', '驚蟄'];
  const MOON_NAMES = ['新月', '眉月', '上弦月', '盈凸月', '滿月', '虧凸月', '下弦月', '殘月'];

  /* =====================================================================
   * 小工具
   * ===================================================================== */
  const RAD = Math.PI / 180, DAY = 86400000;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mod = (x, m) => ((x % m) + m) % m;
  const hexToRgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgbToHex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v + (y[i] - v) * t)); };
  const multiply = (a, b) => { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v * y[i] / 255)); };
  const weighted = (pairs) => { // [[hex, w], ...]
    const s = [0, 0, 0]; let tw = 0;
    for (const [h, w] of pairs) { const c = hexToRgb(h); s[0] += c[0] * w; s[1] += c[1] * w; s[2] += c[2] * w; tw += w; }
    return rgbToHex(s.map(v => v / (tw || 1)));
  };
  // 依關鍵點漸變；table 每列 [x, 顏色1, 顏色2, ...]，col 指第幾個顏色
  function ramp(table, x, col = 1) {
    if (x <= table[0][0]) return table[0][col];
    for (let i = 1; i < table.length; i++) {
      if (x <= table[i][0]) {
        const a = table[i - 1], b = table[i];
        return mix(a[col], b[col], smooth(a[0], b[0], x));
      }
    }
    return table[table.length - 1][col];
  }
  const pad = n => String(n).padStart(2, '0');
  function taipeiParts(ms) {
    const d = new Date(ms + CONFIG.place.utcOffsetHours * 3600000);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), wd: d.getUTCDay() };
  }
  const hhmm = ms => { if (!isFinite(ms)) return '--:--'; const p = taipeiParts(ms); return pad(p.h) + ':' + pad(p.mi); };
  // 臺北某日 00:00 的 Unix 毫秒
  const taipeiMidnight = (y, mo, d) => Date.UTC(y, mo - 1, d) - CONFIG.place.utcOffsetHours * 3600000;

  /* =====================================================================
   * 太陽（NOAA 公式）
   * ===================================================================== */
  function solar(ms) {
    const jd = ms / DAY + 2440587.5, T = (jd - 2451545) / 36525;
    const L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360);
    const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * RAD) * 0.000289;
    const om = 125.04 - 1934.136 * T;
    const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(om * RAD); // 視黃經
    const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * Math.cos(om * RAD);
    const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;
    const y = Math.tan(eps * RAD / 2) ** 2;
    const eqt = 4 / RAD * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD) + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
      - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD)); // 均時差（分）
    return { decl, eqt, lambda: mod(lambda, 360) };
  }
  function altAz(declDeg, haDeg) { // 赤緯、時角 → 高度、方位（由北順時針）
    const lat = CONFIG.place.lat * RAD, dec = declDeg * RAD, ha = haDeg * RAD;
    const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
    const alt = Math.asin(clamp(sinAlt, -1, 1)) / RAD;
    const az = mod(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) / RAD + 180, 360);
    return { alt, az };
  }
  const refract = alt => alt > -1.5 ? alt + 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60 : alt; // 大氣折射
  function sunPosition(ms) {
    const s = solar(ms);
    const utcMin = mod(ms / 60000, 1440);
    const ha = (utcMin + s.eqt + 4 * CONFIG.place.lon) / 4 - 180;
    const p = altAz(s.decl, ha);
    return { alt: refract(p.alt), az: p.az, ha: mod(ha + 180, 360) - 180, lambda: s.lambda };
  }
  // 某個臺北日期的日出、日落、正午、民用晨昏（太陽 -6 度）
  function sunTimes(y, mo, d) {
    const lat = CONFIG.place.lat * RAD, lon = CONFIG.place.lon;
    const utc0 = Date.UTC(y, mo - 1, d) - CONFIG.place.utcOffsetHours * 3600000; // 臺北當天 00:00
    // 臺北的太陽正午在 UTC 前一天 / 當天都可能，先以臺北中午附近的時刻估
    let noonMs = utc0 + 12 * 3600000;
    for (let i = 0; i < 3; i++) {
      const s = solar(noonMs);
      const dayUtc = Math.floor(noonMs / DAY) * DAY;
      noonMs = dayUtc + (720 - 4 * lon - s.eqt) * 60000;
      if (noonMs < utc0) noonMs += DAY; else if (noonMs >= utc0 + DAY) noonMs -= DAY;
    }
    const event = (altDeg, sign) => {
      let t = noonMs;
      for (let i = 0; i < 4; i++) {
        const s = solar(t), dec = s.decl * RAD;
        const c = (Math.cos((90 - altDeg) * RAD) - Math.sin(lat) * Math.sin(dec)) / (Math.cos(lat) * Math.cos(dec));
        if (c < -1 || c > 1) return NaN;
        const haDeg = Math.acos(c) / RAD;
        t = noonMs + sign * haDeg * 4 * 60000;
      }
      return t;
    };
    const sunrise = event(-0.833, -1), sunset = event(-0.833, 1);
    return { solarNoon: noonMs, sunrise, sunset, dawn: event(-6, -1), dusk: event(-6, 1), dayLengthMin: Math.round((sunset - sunrise) / 60000) };
  }

  /* =====================================================================
   * 月亮（低精度，約 1 度）
   * ===================================================================== */
  function moonPosition(ms, sunLambda) {
    const d = ms / DAY + 2440587.5 - 2451545.0;
    const L = 218.316 + 13.176396 * d, M = 134.963 + 13.064993 * d, F = 93.272 + 13.229350 * d;
    const lon = (L + 6.289 * Math.sin(M * RAD)) * RAD, lat = 5.128 * Math.sin(F * RAD) * RAD;
    const e = 23.4397 * RAD;
    const ra = Math.atan2(Math.sin(lon) * Math.cos(e) - Math.tan(lat) * Math.sin(e), Math.cos(lon));
    const dec = Math.asin(Math.sin(lat) * Math.cos(e) + Math.cos(lat) * Math.sin(e) * Math.sin(lon));
    const lst = (280.16 + 360.9856235 * d) * RAD + CONFIG.place.lon * RAD;
    const p = altAz(dec / RAD, (lst - ra) / RAD);
    const elong = mod(lon / RAD - sunLambda, 360);
    return { alt: refract(p.alt), az: p.az, phase: elong / 360, illumination: (1 - Math.cos(elong * RAD)) / 2 };
  }

  function direction(altDeg, azDeg) { // +x 東、+y 上、-z 北，再依 northAngleDeg 轉
    const a = altDeg * RAD, z = (azDeg + CONFIG.northAngleDeg) * RAD, r = Math.cos(a);
    const v = { x: r * Math.sin(z), y: Math.sin(a), z: -r * Math.cos(z) };
    for (const k in v) v[k] = Math.round(v[k] * 10000) / 10000;
    return v;
  }

  /* =====================================================================
   * 季節
   * ===================================================================== */
  function dayOfYear(p) { // 1/1 00:00 = 0，含小數
    return (Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(p.y, 0, 1)) / DAY + (p.h + p.mi / 60 + p.s / 3600) / 24;
  }
  function seasonMix(doy) {
    const list = CONFIG.seasons.map(s => { const [m, d] = s.center.split('-').map(Number); return { s, c: (Date.UTC(2001, m - 1, d) - Date.UTC(2001, 0, 1)) / DAY }; })
      .sort((a, b) => a.c - b.c);
    const n = list.length, w = {};
    list.forEach(o => { w[o.s.key] = 0; });
    for (let i = 0; i < n; i++) {
      const a = list[i], b = list[(i + 1) % n];
      const len = mod(b.c - a.c, 365) || 365, t = mod(doy - a.c, 365) / len;
      if (t <= 1) {
        const half = CONFIG.seasonBlend / 2, k = smooth(0.5 - half, 0.5 + half, t);
        w[a.s.key] = 1 - k; w[b.s.key] = k;
        return w;
      }
    }
    return w;
  }
  function blendSeason(w, field) {
    const pairs = CONFIG.seasons.map(s => [s[field], w[s.key] || 0]);
    if (typeof pairs[0][0] === 'number') { let v = 0, t = 0; for (const [x, k] of pairs) { v += x * k; t += k; } return v / (t || 1); }
    return weighted(pairs);
  }

  /* =====================================================================
   * 主角：sample(epochMs)
   * ===================================================================== */
  function sample(epochMs) {
    const ms = Number(epochMs);
    if (!isFinite(ms)) throw new TypeError('CabinClock.sample 需要 Unix 毫秒數字');
    const p = taipeiParts(ms);
    const sun = sunPosition(ms);
    const times = sunTimes(p.y, p.mo, p.d);
    const moon = moonPosition(ms, sun.lambda);
    const rising = sun.ha < 0; // 正午以前
    const alt = sun.alt;

    // 季節與節氣
    const doy = dayOfYear(p), w = seasonMix(doy);
    const seasonKey = Object.keys(w).reduce((a, b) => (w[b] > w[a] ? b : a));
    const season = CONFIG.seasons.find(s => s.key === seasonKey);
    const termIdx = Math.floor(sun.lambda / 15) % 24;
    const dayStart = taipeiMidnight(p.y, p.mo, p.d);
    const lamA = solar(dayStart).lambda, lamB = solar(dayStart + DAY).lambda;
    const crossed = Math.floor(lamA / 15) !== Math.floor(lamB / 15);

    // 時間帶
    const B = CONFIG.bands; let band;
    if (alt < -12) band = (p.h < 4) ? 'lateNight' : 'night';
    else if (alt < -0.833) band = rising ? 'dawn' : 'dusk';
    else if (alt < 8) band = rising ? 'sunrise' : 'golden';
    else if (alt < 25) band = rising ? 'morning' : 'afternoon';
    else band = 'day';

    // 天空：早晚兩張表，再加季節色調
    const table = rising ? CONFIG.skyMorning : CONFIG.skyEvening;
    const dayness = smooth(-6, 20, alt);
    const tint = blendSeason(w, 'skyTint'), tintAmt = blendSeason(w, 'skyTintAmt') * dayness;
    const top = mix(ramp(table, alt, 1), tint, tintAmt);
    const horizon = mix(ramp(table, alt, 2), mix(tint, '#ffffff', 0.55), tintAmt * 0.6);
    const glow = ramp(table, alt, 3);
    const stars = Math.round((1 - smooth(-14, -5, alt)) * 1000) / 1000;

    // 光
    const lightK = blendSeason(w, 'light');
    const sunColor = ramp(CONFIG.sunColor, alt);
    const sunRel = smooth(-1.5, 22, alt);
    const sunStrength = Math.round(sunRel * Math.min(1, lightK) * 1000) / 1000;
    const ambient = smooth(-14, 14, alt);
    const ambientStrength = Math.round((0.18 + 0.82 * ambient) * Math.min(1, lightK) * 1000) / 1000;
    const moonUp = smooth(-1, 12, moon.alt) * (1 - smooth(-8, 2, alt));
    const moonStrength = Math.round(moonUp * (0.15 + 0.85 * moon.illumination) * 1000) / 1000;
    const windowGlow = Math.round((1 - smooth(-4, 8, alt)) * 1000) / 1000;
    const D = CONFIG.threeDay, N = CONFIG.threeNight;
    const ambientSky = mix(mix(N.hemiSky, D.hemiSky, ambient), mix(glow, '#ffffff', 0.4), (1 - smooth(0, 15, Math.abs(alt))) * 0.35);
    const ambientGround = mix(N.hemiGround, D.hemiGround, ambient);

    // 植物
    const foliageBase = blendSeason(w, 'foliage');
    const grassBase = blendSeason(w, 'grass');
    const warm = mix('#ffffff', sunColor, 0.45 * (1 - smooth(4, 25, alt)) * smooth(-4, 2, alt));
    const litK = 0.12 + 0.88 * ambient;
    const foliageLit = mix(multiply(foliageBase, warm), CONFIG.nightTint, 1 - litK);
    const grassLit = mix(multiply(grassBase, warm), CONFIG.nightTint, 1 - litK);
    const canopyBase = blendSeason(w, 'canopy');
    const canopyLit = mix(multiply(canopyBase, warm), CONFIG.nightTint, 1 - litK);
    const bare = Math.round(blendSeason(w, 'bare') * 1000) / 1000;

    // 飄落物強度（0~1，跟季節一起漸變；畫粒子交給 drift.js 或主屋自己）
    const nightK = 1 - smooth(-8, 3, alt);
    const drift = {};
    for (const s of CONFIG.seasons) drift[s.drift] = (drift[s.drift] || 0) + (w[s.key] || 0);
    if (drift.firefly) drift.firefly *= nightK;
    for (const k in drift) drift[k] = Math.round(drift[k] * 1000) / 1000;

    // 雲
    const cloudCover = Math.round(blendSeason(w, 'clouds') * 100) / 100;

    // 太陽或月亮當主光
    const sunDir = direction(alt, sun.az), moonDir = direction(moon.alt, moon.az);
    const useMoon = alt < -2;
    const mainDir = useMoon ? moonDir : sunDir;
    const dist = CONFIG.sunDistance;
    const r3 = v => Math.round(v * 1000) / 1000;

    return {
      version: '1.1',
      epochMs: ms,
      place: CONFIG.place.name,
      taipei: {
        date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}`,
        hour: r3(p.h + p.mi / 60 + p.s / 3600), weekday: p.wd, dayOfYear: Math.floor(doy) + 1
      },
      band: { key: band, name: B[band] },
      season: {
        key: season.key, name: season.name,
        mix: Object.fromEntries(Object.entries(w).map(([k, v]) => [k, r3(v)])),
        solarTerm: SOLAR_TERMS[termIdx], solarTermToday: crossed ? SOLAR_TERMS[Math.floor(lamB / 15) % 24] : null,
        drift: season.drift
      },
      drift,
      sun: {
        altitude: r3(alt), azimuth: r3(sun.az), rising, direction: sunDir,
        sunrise: times.sunrise, sunset: times.sunset, solarNoon: times.solarNoon, dawn: times.dawn, dusk: times.dusk,
        sunriseText: hhmm(times.sunrise), sunsetText: hhmm(times.sunset), solarNoonText: hhmm(times.solarNoon),
        dawnText: hhmm(times.dawn), duskText: hhmm(times.dusk), dayLengthMin: times.dayLengthMin
      },
      moon: {
        altitude: r3(moon.alt), azimuth: r3(moon.az), direction: moonDir,
        phase: r3(moon.phase), illumination: r3(moon.illumination), phaseName: MOON_NAMES[Math.round(moon.phase * 8) % 8]
      },
      // 舊試看台用的三個欄位
      skyTop: top, horizon, foliage: foliageLit,
      sky: { top, horizon, sunGlow: glow, cloudLight: ramp(CONFIG.cloudLight, alt), cloudShade: ramp(CONFIG.cloudShade, alt), cloudCover, stars },
      light: { sunColor, sunStrength, ambientSky, ambientGround, ambientStrength, moonColor: N.moonColor, moonStrength, windowGlow },
      plants: { foliageBase, foliageLit, grassBase, grassLit, canopyBase, canopyLit, bare, bloom: blendSeason(w, 'bloom') },
      // 給 Three.js：直接套用即可（白天會回到主屋現在的數值）
      three: {
        background: horizon,
        fogColor: mix(horizon, top, 0.25),
        fogDensity: Math.round(D.fogDensity * blendSeason(w, 'fog') * (1 + 0.25 * (1 - ambient)) * 100000) / 100000,
        skyTop: top, skyHorizon: horizon,
        hemiSky: ambientSky, hemiGround: ambientGround,
        hemiIntensity: r3(N.hemiIntensity + (D.hemiIntensity * Math.min(1.04, lightK + 0.06) - N.hemiIntensity) * ambient),
        sunColor: useMoon ? N.moonColor : sunColor,
        sunIntensity: r3(useMoon ? N.moonIntensity * moonStrength : D.sunIntensity * sunRel * lightK),
        sunPosition: [r3(mainDir.x * dist), r3(Math.max(mainDir.y, 0.05) * dist), r3(mainDir.z * dist)],
        lightIsMoon: useMoon
      }
    };
  }

  // 自己選時間用：at('2026-07-01', '18:30') → 那個臺北時刻的 Unix 毫秒
  function at(dateStr, timeStr = '12:00') {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const [h, mi] = String(timeStr).split(':').map(Number);
    return Date.UTC(y, m - 1, d, h || 0, mi || 0) - CONFIG.place.utcOffsetHours * 3600000;
  }

  const api = {
    version: '1.1', author: '阿澈（Duet）', config: CONFIG, sample, at,
    sunTimes: (dateStr) => { const [y, m, d] = String(dateStr).split('-').map(Number); return sunTimes(y, m, d); },
    util: { mix, multiply, hhmm }
  };
  root.CabinClock = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
