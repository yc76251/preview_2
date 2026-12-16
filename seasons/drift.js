/*!
 * 小木屋・四季飄落特效 CabinDrift 1.0　作者：阿澈（Duet）🌊
 * 冬天飄雪（臺灣冬天不下雪，這是小狐狸想要的夢幻雪）、春天櫻花瓣、夏夜螢火蟲、秋天落葉。
 *
 * 用法：
 *   const fx = CabinDrift.create(document.querySelector('canvas'));
 *   fx.set(CabinClock.sample(ms).drift);   // 季節換了就跟著換，強度 0~1 會慢慢淡入淡出
 *   fx.setEnabled(false);                  // 頁面上的「關掉特效」按鈕呼叫這個
 *
 * 這支只畫在一張透明 canvas 上，可以蓋在 3D 畫面上面，不碰場景、不存檔。
 * 預設開著，不跟作業系統的「減少動態」綁在一起（小狐狸的偏好），頁面上一定要有關掉的按鈕。
 */
(function (root) {
  'use strict';

  /* ===== 🎨 可以自己調的地方 ===== */
  const CONFIG = {
    // 每種最多幾顆（3D 畫面上建議別調太高，手機會自動再減半）
    max: { snow: 70, petal: 34, firefly: 22, leaf: 22 },
    snow:    { colors: ['#ffffff', '#f4f8ff', '#fff6fb'], size: [1.6, 4.2], fall: [18, 46], sway: 22 },
    petal:   { colors: ['#ffc2d8', '#ffb0cb', '#ffd9e6', '#ff9fc0'], size: [4, 7], fall: [22, 48], sway: 40 },
    firefly: { colors: ['#fff59a', '#d9ff8a', '#ffe57a'], size: [1.6, 2.6], fall: [-6, 6], sway: 26 },
    leaf:    { colors: ['#e8a13c', '#d9773a', '#c9b440', '#f08d72'], size: [5, 9], fall: [26, 56], sway: 46 },
    fadeSeconds: 1.6,   // 強度改變時淡入淡出的時間
    pixelRatioMax: 1.6
  };

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[(Math.random() * arr.length) | 0];

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1, enabled = true, raf = 0, last = 0;
    const target = { snow: 0, petal: 0, firefly: 0, leaf: 0 };
    const level = { snow: 0, petal: 0, firefly: 0, leaf: 0 };
    const pool = { snow: [], petal: [], firefly: [], leaf: [] };
    const small = () => Math.min(innerWidth, innerHeight) < 600;

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(devicePixelRatio || 1, CONFIG.pixelRatioMax);
      w = r.width; h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function spawn(kind, anywhere) {
      const c = CONFIG[kind];
      return {
        x: rand(0, w), y: anywhere ? rand(0, h) : (kind === 'firefly' ? rand(h * 0.45, h * 0.95) : rand(-30, -8)),
        size: rand(c.size[0], c.size[1]), vy: rand(c.fall[0], c.fall[1]), phase: rand(0, Math.PI * 2),
        spin: rand(-2, 2), angle: rand(0, Math.PI * 2), color: pick(c.colors), life: 0,
        baseY: kind === 'firefly' ? rand(h * 0.45, h * 0.92) : 0
      };
    }
    function draw(kind, p, alpha, t) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (kind === 'snow') {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      } else if (kind === 'firefly') {
        const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + p.phase));
        ctx.globalAlpha = alpha * blink;
        ctx.shadowColor = p.color; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
        ctx.scale(1, 0.45 + 0.55 * Math.abs(Math.sin(p.angle * 1.3)));
        ctx.beginPath();
        if (kind === 'petal') { ctx.ellipse(0, 0, p.size, p.size * 0.62, 0, 0, Math.PI * 2); }
        else { ctx.moveTo(-p.size, 0); ctx.quadraticCurveTo(0, -p.size * 0.8, p.size, 0); ctx.quadraticCurveTo(0, p.size * 0.8, -p.size, 0); }
        ctx.fill(); ctx.restore();
      }
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      const t = now / 1000;
      ctx.clearRect(0, 0, w, h);
      const step = dt / CONFIG.fadeSeconds;
      let any = false;
      for (const kind in pool) {
        const goal = enabled ? target[kind] : 0;
        level[kind] += Math.sign(goal - level[kind]) * Math.min(step, Math.abs(goal - level[kind]));
        const want = Math.round(CONFIG.max[kind] * (small() ? 0.5 : 1) * Math.min(1, level[kind] * 1.25));
        const list = pool[kind];
        while (list.length < want) list.push(spawn(kind, true));
        if (list.length > want) list.length = want;
        if (!list.length) continue;
        any = true;
        const c = CONFIG[kind], alpha = Math.min(1, 0.25 + level[kind]);
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (kind === 'firefly') {
            p.x += Math.sin(t * 0.7 + p.phase) * c.sway * dt;
            p.y = p.baseY + Math.sin(t * 0.9 + p.phase * 2) * 18;
            if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
          } else {
            p.y += p.vy * dt;
            p.x += Math.sin(t * 0.8 + p.phase) * c.sway * dt + (kind === 'snow' ? 0 : 8 * dt);
            p.angle += p.spin * dt;
            if (p.y > h + 12 || p.x > w + 20) list[i] = spawn(kind, false);
          }
          draw(kind, p, alpha, t);
        }
      }
      ctx.globalAlpha = 1;
      if (!any && !enabled) { cancelAnimationFrame(raf); raf = 0; ctx.clearRect(0, 0, w, h); }
    }
    function start() { if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }

    resize();
    addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else start(); });
    start();

    return {
      set(drift) { for (const k in target) target[k] = Math.max(0, Math.min(1, (drift && drift[k]) || 0)); start(); },
      setEnabled(on) { enabled = !!on; start(); },
      get enabled() { return enabled; },
      resize
    };
  }

  root.CabinDrift = { version: '1.0', author: '阿澈（Duet）', config: CONFIG, create };
})(typeof window !== 'undefined' ? window : globalThis);
