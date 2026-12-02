/*
 * 款式展示影片產生器（全部在瀏覽器裡算，不用雲端函式，不增加運算費用）
 *
 * 用法（建檔系統 inventory.html 會呼叫）：
 *   const imgs = await NailVideo.loadImages([url 或 File, ...]);
 *   const plan = NailVideo.makePlan({ template: 'auto', lastTemplate, seed });
 *   NailVideo.drawFrame(ctx, 'square', imgs, plan, caption, t);      // 預覽
 *   const { blob, ext } = await NailVideo.encode('square', imgs, plan, caption, onProgress);
 *
 * 模板都是「款式＋實際穿戴」的展示：慢速推拉、平移、柔光掃過、左右對照、節奏剪接、雜誌內框。
 * 每次會在運鏡速度、起點、字卡位置做小幅隨機；最後 0.7 秒淡回第一格，方形版可無縫循環。
 */
(function () {
  'use strict';

  const FORMATS = {
    square: { key: 'square', label: '方形 1:1', use: '網站／蝦皮', w: 1080, h: 1080, dur: 10, bitrate: 900000, safeX: 0.13, safeTop: 0.045, safeBottom: 0.045 },
    vertical: { key: 'vertical', label: '直式 9:16', use: 'IG Reels／Shorts', w: 1080, h: 1920, dur: 12, bitrate: 3000000, safeX: 0.08, safeTop: 0.14, safeBottom: 0.24 },
    landscape: { key: 'landscape', label: '橫式 16:9', use: 'YouTube', w: 1920, h: 1080, dur: 12, bitrate: 3500000, safeX: 0.06, safeTop: 0.08, safeBottom: 0.08 },
  };
  const FPS = 30;
  const LOOP_TAIL = 0.7; // 最後淡回開頭的秒數
  const CREAM = '#F6EFE9';
  const INK = '#3B2A33';

  // ---------- 小工具 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = (p) => 0.5 - Math.cos(Math.PI * clamp(p, 0, 1)) / 2;
  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
  const jitter = (r, v, amt) => v * (1 + (r() * 2 - 1) * amt);
  const focal = (r) => ({ fx: 0.38 + r() * 0.24, fy: 0.38 + r() * 0.24 });

  // ---------- 讀照片 ----------
  // 網站上的照片要能讀進畫布，雲端儲存空間需要先設定一次 CORS（見 docs/影片功能設定.md）。
  // 讀不到時會丟出 code = 'CORS' 的錯誤，畫面上可改用「從電腦選照片」。
  async function loadOne(src) {
    let blob;
    if (src instanceof Blob) blob = src;
    else {
      let res;
      try { res = await fetch(src, { mode: 'cors', cache: 'no-store' }); }
      catch (e) { const err = new Error('照片讀取被瀏覽器擋下（雲端照片尚未開放讀取）'); err.code = 'CORS'; throw err; }
      if (!res.ok) throw new Error('照片下載失敗 ' + res.status);
      blob = await res.blob();
    }
    const bmp = await createImageBitmap(blob);
    // 大照片先縮到長邊 2160，省記憶體
    const max = 2160, s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (s >= 1) return bmp;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    return c;
  }
  const loadImages = (list) => Promise.all(list.map(loadOne));

  // ---------- 字卡文案 ----------
  const MOODS = [
    { key: 'holiday', label: '節慶', words: ['新年', '過年', '春節', '紅金', '聖誕', '耶誕', '雪花', '麋鹿', '福'] },
    { key: 'luxe', label: '千金奢華', words: ['千金', '巨鑽', '珍珠', '寶石', '鎏金', '奢華', '名媛', '鑽', '香檳'] },
    { key: 'maillard', label: '美拉德', words: ['焦糖', '奶茶', '可可', '巧克力', '摩卡', '咖啡', '美拉德', '楓'] },
    { key: 'french', label: '法式', words: ['法式'] },
    { key: 'sweet', label: '甜妹約會', words: ['甜', '蝴蝶結', '約會', '蜜桃', '櫻花', '粉嫩', '芭蕾', '愛心'] },
    { key: 'cool', label: '清冷仙氣', words: ['清冷', '仙氣', '冰透', '貓眼', '極光', '人魚', '冰藍', '銀鏡', '星空'] },
    { key: 'cute', label: '童趣塗鴉', words: ['塗鴉', '小貓', '小狗', '貓咪', '喵', '修勾', '童趣', '萌', '玩偶', '小熊', '汽水'] },
    { key: 'vintage', label: '復古藝術', words: ['復古', '手繪', '油畫', '浮雕', '押花', '莫內', '藝術', '水墨', '青花'] },
    { key: 'edgy', label: '甜酷黑粉', words: ['黑', '甜酷', '波點', '歌德', '暗黑', '豹紋', 'Y2K', '鏡面'] },
  ];
  const PHRASES = {
    holiday: ['過年聚餐、尾牙抽獎，喜氣又有質感', '節日派對前換上，不排美甲也能美到最後一刻', '團圓合照的手部特寫，一抬手就很有年味'],
    luxe: ['婚宴尾牙一抬手就是焦點，十分鐘完成千金感', '珍珠微光低調發亮，合照的手部特寫也很能打', '老錢風的細節感，不用預約也能隨時上手'],
    maillard: ['秋冬美拉德色調，毛衣大衣一搭就很有氛圍', '奶茶色系溫柔顯白，上班約會都不出錯', '暖棕色的高級感，咖啡廳隨手一拍都好看'],
    french: ['經典法式不退流行，通勤到婚宴都得體', '乾淨的法式線條，讓手看起來更修長', '低調法式的小心機，重要場合穩穩加分'],
    sweet: ['約會前十分鐘換上，甜而不膩的氛圍感', '拍照比讚都可愛，甜妹日常一戴就到位', '下午茶、看展、生日聚會，都是剛好的甜度'],
    cool: ['清冷感光澤隨角度流動，通勤也有高級感', '冰透質地很顯白，簡單穿搭也被注意到', '低調卻有記憶點，上班開會都不違和'],
    cute: ['會被朋友問在哪做的那種可愛', '多巴胺小心機，週末出遊心情直接加分', '童趣細節滿滿，拍照打卡很有梗'],
    vintage: ['像把一幅小畫戴在指尖，看展約會都好搭', '手繪筆觸有溫度，文青穿搭的完美配件', '復古藝術感不撞款，耐看又有故事'],
    edgy: ['甜酷平衡剛剛好，演唱會、夜衝都對味', '反差色有態度，簡單 T 恤也穿出個性', '辣妹感一秒上身，派對合照最搶鏡'],
    general: ['質感穩定可重複戴，一副陪你好多場合', '不必排美甲師，三分鐘換一個風格', '今天想換什麼心情，就換一副手上的風景', '特別的日子不手忙腳亂，快速上手又高級', '手工細節看得見，上班下班都好看'],
  };
  function moodOf(item) {
    const text = `${item.name || ''} ${item.description || ''} ${item.hashtags || ''}`;
    return MOODS.find((m) => m.words.some((w) => text.includes(w))) || null;
  }
  // 回傳 { kicker: '中梯・千金奢華', title: 款名, sub: 一句話 }
  function suggestCaption(item, seed) {
    const r = rng(seed || Date.now());
    const mood = moodOf(item);
    const list = PHRASES[mood ? mood.key : 'general'].concat(mood ? PHRASES.general.slice(0, 2) : []);
    return {
      kicker: [item.shape, mood && mood.label].filter(Boolean).join('・'),
      title: String(item.name || '').trim(),
      sub: pick(r, list),
    };
  }
  function shortDescription(item) {
    const d = String(item.description || '').replace(/\s+/g, ' ').trim();
    return d.length > 40 ? d.slice(0, 39) + '…' : d;
  }

  // ---------- 轉場（參考 CapCut 官網 2026 熱門轉場：Cinematic Fade & Zoom、Smooth Swipe & Motion、
  // Before & After、Slow Motion + Blur 等，挑適合美甲款式展示、不會太花俏的做法） ----------
  const TRANSITIONS = [
    { key: 'fade', label: '柔和溶接' },
    { key: 'zoom', label: '推近轉場' },
    { key: 'swipe', label: '滑動推移' },
    { key: 'spin', label: '旋轉轉場' },
    { key: 'blur', label: '柔焦模糊' },
    { key: 'flash', label: '閃白' },
    { key: 'iris', label: '圓形揭開' },
    { key: 'glare', label: '光暈掃過' },
    { key: 'wipe', label: '揭幕擦除' },
  ];
  const TX_LABEL = Object.fromEntries(TRANSITIONS.map((x) => [x.key, x.label]));
  const TX_DUR = { fade: 0.9, zoom: 0.7, swipe: 0.55, spin: 0.6, blur: 0.9, flash: 0.5, iris: 0.9, glare: 0.9, wipe: 0.9 };

  // ---------- 模板 ----------
  // 每個模板回傳一串鏡頭 shots：{ img: 第幾張, dur: 相對長度, from/to: {z 放大, fx, fy 焦點}, kind, fx: 'sheen' }
  // trans：鏡頭之間的轉場秒數；caption：字卡可放的位置。
  const TEMPLATES = [
    {
      key: 'push-pull', tx: ['zoom', 'blur', 'fade'], bar: 'cream', label: '細節推近→拉遠', caption: ['bottom', 'top'],
      build: (r) => {
        const a = focal(r), b = focal(r);
        return { trans: 0.9, shots: [
          { img: 0, dur: 1, from: { z: 1.0, ...a }, to: { z: jitter(r, 1.42, 0.08), ...a } },
          { img: 1, dur: 1, from: { z: jitter(r, 1.38, 0.08), ...b }, to: { z: 1.02, ...b } },
        ] };
      },
    },
    {
      key: 'flat-to-hand', tx: ['wipe', 'iris', 'swipe'], bar: 'wine', label: '平拍到上手', caption: ['bottom'],
      build: (r) => {
        const y = 0.4 + r() * 0.2, dir = r() < 0.5 ? 1 : -1;
        return { trans: 1.0, shots: [
          { img: 0, dur: 1, from: { z: 1.22, fx: 0.5 - 0.16 * dir, fy: y }, to: { z: 1.22, fx: 0.5 + 0.16 * dir, fy: y } },
          { img: 1, dur: 1.2, from: { z: 1.0, fx: 0.5, fy: 0.5 }, to: { z: jitter(r, 1.25, 0.1), ...focal(r) } },
        ] };
      },
    },
    {
      key: 'hand-open', tx: ['zoom', 'swipe', 'glare'], bar: 'cocoa', label: '上手開場', caption: ['top', 'bottom'],
      build: (r) => {
        const b = focal(r), a = focal(r);
        return { trans: 0.8, shots: [
          { img: 1, dur: 1, from: { z: jitter(r, 1.3, 0.08), ...b }, to: { z: 1.0, ...b } },
          { img: 0, dur: 0.9, from: { z: 1.05, ...a }, to: { z: jitter(r, 1.4, 0.08), ...a } },
          { img: 2, dur: 0.8, from: { z: 1.12, fx: 0.4, fy: 0.5 }, to: { z: 1.18, fx: 0.6, fy: 0.5 } },
        ] };
      },
    },
    {
      key: 'sheen', tx: ['glare', 'fade', 'blur'], bar: 'cream', label: '光澤柔光掃過', caption: ['bottom', 'top'],
      build: (r) => {
        const a = focal(r), b = focal(r);
        return { trans: 1.0, shots: [
          { img: 0, dur: 1, from: { z: 1.06, ...a }, to: { z: jitter(r, 1.22, 0.06), ...a }, fx: 'sheen', angle: 0.5 + r() * 0.5 },
          { img: 1, dur: 1, from: { z: jitter(r, 1.18, 0.06), ...b }, to: { z: 1.04, ...b }, fx: 'sheen', angle: 0.5 + r() * 0.5 },
        ] };
      },
    },
    {
      key: 'split', tx: ['swipe', 'iris'], bar: 'wine', label: '左右對照', caption: ['bottom'],
      build: (r) => ({ trans: 0.9, shots: [
        { kind: 'split', img: 0, img2: 1, dur: 1.2, from: { z: 1.05, ...focal(r) }, to: { z: jitter(r, 1.2, 0.08), ...focal(r) } },
        { img: 1, dur: 1, from: { z: 1.15, ...focal(r) }, to: { z: 1.0, fx: 0.5, fy: 0.5 } },
      ] }),
    },
    {
      key: 'rhythm', tx: ['flash', 'swipe', 'zoom', 'spin'], bar: 'cocoa', label: '節奏剪接', caption: ['bottom', 'top'],
      build: (r) => {
        const shots = [];
        for (let i = 0; i < 5; i++) {
          const f = focal(r), z = 1.45 + r() * 0.3;
          shots.push({ img: i % 3, dur: 0.32, from: { z, ...f }, to: { z: z * 1.07, ...f }, cut: true });
        }
        shots.push({ img: 1, dur: 1.4, from: { z: 1.2, ...focal(r) }, to: { z: 1.0, fx: 0.5, fy: 0.5 } });
        return { trans: 0.14, shots };
      },
    },
    {
      key: 'editorial', tx: ['fade', 'blur', 'wipe'], bar: 'cream', label: '雜誌內框', caption: ['margin'],
      build: (r) => ({ trans: 1.0, kind: 'editorial', shots: [
        { kind: 'editorial', img: 0, dur: 1, from: { z: 1.0, ...focal(r) }, to: { z: jitter(r, 1.25, 0.08), ...focal(r) } },
        { kind: 'editorial', img: 1, dur: 1, from: { z: 1.2, ...focal(r) }, to: { z: 1.02, ...focal(r) } },
      ] }),
    },
    {
      key: 'drift', tx: ['swipe', 'blur', 'glare'], bar: 'cocoa', label: '平移漫遊', caption: ['top', 'bottom'],
      build: (r) => {
        const d1 = r() < 0.5 ? 1 : -1, d2 = r() < 0.5 ? 1 : -1;
        return { trans: 1.0, shots: [
          { img: 0, dur: 1, from: { z: 1.35, fx: 0.5 - 0.2 * d1, fy: 0.5 }, to: { z: 1.35, fx: 0.5 + 0.2 * d1, fy: 0.5 } },
          { img: 1, dur: 1, from: { z: 1.3, fx: 0.5, fy: 0.5 - 0.18 * d2 }, to: { z: 1.3, fx: 0.5, fy: 0.5 + 0.18 * d2 } },
        ] };
      },
    },
  ];
  const TEMPLATE_BY_KEY = Object.fromEntries(TEMPLATES.map((t) => [t.key, t]));

  // 選模板：'auto' 時從沒用過的裡隨機挑，避開這款上次用的（avoid 可以是陣列）
  function makePlan({ template = 'auto', avoid = [], seed, captionStyle, transition = 'auto', duration = 'std' } = {}) {
    seed = seed || Math.floor(Math.random() * 2 ** 31);
    const r = rng(seed);
    const avoidList = [].concat(avoid).filter(Boolean);
    let tpl = TEMPLATE_BY_KEY[template];
    if (!tpl) {
      const pool = TEMPLATES.filter((t) => !avoidList.includes(t.key));
      tpl = pick(r, pool.length ? pool : TEMPLATES);
    }
    const built = tpl.build(r);
    return {
      template: tpl.key, label: tpl.label, seed, ...built,
      speed: jitter(r, 1, 0.12), // 運鏡速度小幅隨機
      captionPos: pick(r, tpl.caption),
      captionStyle: captionStyle || 'bar', // 'bar' 底條（預設）或 'ink' 深色字
      bar: tpl.bar || 'cream',
      captionAlign: tpl.key === 'editorial' ? 'left' : (r() < 0.6 ? 'center' : 'left'),
      // 每個鏡頭之間的轉場：從模板適合的轉場裡隨機排，也可以指定一種
      transitions: TX_LABEL[transition] ? [transition] : Array.from({ length: 6 }, () => pick(r, tpl.tx || ['fade'])),
      duration, // 'std' 標準長度、30 → 30 秒版
    };
  }

  // 長度：標準（方形 10 秒、直式／橫式 12 秒）或 30 秒
  function formatFor(key, plan) {
    const f = FORMATS[key];
    return plan && Number(plan.duration) === 30 ? { ...f, dur: 30 } : f;
  }

  // 補鏡頭：照片比模板用到的多（最多 4 張）就補上沒出現的照片；影片較長時把整串鏡頭換個方向再跑一輪
  function expandShots(plan, dur, n) {
    const r = rng(plan.seed + 7);
    let shots = plan.shots.slice();
    const used = new Set(shots.map((x) => x.img % n));
    for (let i = 0; i < n; i++) {
      if (used.has(i)) continue;
      const f = focal(r), push = r() < 0.5;
      shots.push({ img: i, dur: 1, kind: plan.kind === 'editorial' ? 'editorial' : undefined,
        from: { z: push ? 1.04 : 1.32, ...f }, to: { z: push ? 1.32 : 1.04, ...f } });
    }
    const body = dur - LOOP_TAIL;
    const reps = Math.max(1, Math.round(body / (shots.length * 3.4)));
    if (reps > 1) {
      const base = shots;
      shots = [];
      for (let k = 0; k < reps; k++) base.forEach((x) => {
        if (k % 2 === 0) shots.push(x);
        else { const f = focal(r); shots.push({ ...x, from: { ...x.to, ...(x.from.fx === x.to.fx ? f : {}) }, to: { ...x.from, ...(x.from.fx === x.to.fx ? f : {}) } }); }
      });
    }
    return shots;
  }

  // 依影片秒數排出每個鏡頭的開始、結束與轉場
  function timeline(plan, dur, n = 3) {
    const shots = expandShots(plan, dur, Math.max(1, n));
    const total = dur - LOOP_TAIL;
    const sum = shots.reduce((m, x) => m + x.dur, 0);
    const fast = plan.trans < 0.3; // 節奏剪接：轉場短
    const tx = shots.map((x, i) => (i === 0 ? null : plan.transitions ? plan.transitions[(i - 1) % plan.transitions.length] : 'fade'));
    const trans = tx.map((k) => (k ? (fast ? 0.25 : TX_DUR[k] || plan.trans) : 0));
    const usable = total + trans.reduce((m, x) => m + x, 0);
    let t = 0;
    return shots.map((x, i) => {
      const len = Math.max((x.dur / sum) * usable, (trans[i] || 0) + (trans[i + 1] || 0) + 0.2);
      const item = { ...x, start: t, end: t + len, trans: trans[i], tx: tx[i] };
      t += len - (trans[i + 1] || 0);
      return item;
    });
  }

  // ---------- 繪圖 ----------
  function drawCover(ctx, img, x, y, w, h, cam) {
    const iw = img.width, ih = img.height;
    const s = Math.max(w / iw, h / ih) * Math.max(1, cam.z);
    const dw = iw * s, dh = ih * s;
    let dx = x + w / 2 - cam.fx * dw, dy = y + h / 2 - cam.fy * dh;
    dx = clamp(dx, x + w - dw, x); dy = clamp(dy, y + h - dh, y);
    ctx.drawImage(img, dx, dy, dw, dh);
  }
  function camAt(shot, p, speed) {
    const q = ease(clamp(p * speed, 0, 1));
    return { z: lerp(shot.from.z, shot.to.z, q), fx: lerp(shot.from.fx, shot.to.fx, q), fy: lerp(shot.from.fy, shot.to.fy, q) };
  }
  function editorialRect(W, H) {
    const m = Math.min(W, H) * 0.075;
    if (W > H) return { x: m, y: m, w: W * 0.6 - m, h: H - m * 2 };        // 橫式：左邊照片、右邊留白放字
    if (H > W) return { x: m, y: m * 1.6, w: W - m * 2, h: H * 0.68 };     // 直式：上面照片、下面放字
    return { x: m, y: m, w: W - m * 2, h: H * 0.74 };                      // 方形：上面照片、下面放字
  }

  function drawShot(ctx, W, H, imgs, shot, local, plan) {
    const img = imgs[shot.img % imgs.length];
    const cam = camAt(shot, local, plan.speed);
    if (shot.kind === 'editorial') {
      ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
      const r = editorialRect(W, H);
      ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      drawCover(ctx, img, r.x, r.y, r.w, r.h, cam); ctx.restore();
      ctx.strokeStyle = 'rgba(59,42,51,.25)'; ctx.lineWidth = 2; ctx.strokeRect(r.x - 10, r.y - 10, r.w + 20, r.h + 20);
      return;
    }
    if (shot.kind === 'split') {
      ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
      const gap = Math.min(W, H) * 0.012;
      const slide = 1 - ease(clamp(local * 4, 0, 1)); // 開頭 1/4 兩邊滑進來
      const img2 = imgs[shot.img2 % imgs.length];
      const cam2 = camAt({ from: shot.to, to: shot.from }, local, plan.speed);
      if (H > W) { // 直式：上下對照
        const h = (H - gap) / 2;
        ctx.save(); ctx.translate(-W * slide, 0); ctx.beginPath(); ctx.rect(0, 0, W, h); ctx.clip(); drawCover(ctx, img, 0, 0, W, h, cam); ctx.restore();
        ctx.save(); ctx.translate(W * slide, 0); ctx.beginPath(); ctx.rect(0, h + gap, W, h); ctx.clip(); drawCover(ctx, img2, 0, h + gap, W, h, cam2); ctx.restore();
      } else {
        const w = (W - gap) / 2;
        ctx.save(); ctx.translate(0, -H * slide); ctx.beginPath(); ctx.rect(0, 0, w, H); ctx.clip(); drawCover(ctx, img, 0, 0, w, H, cam); ctx.restore();
        ctx.save(); ctx.translate(0, H * slide); ctx.beginPath(); ctx.rect(w + gap, 0, w, H); ctx.clip(); drawCover(ctx, img2, w + gap, 0, w, H, cam2); ctx.restore();
      }
      return;
    }
    drawCover(ctx, img, 0, 0, W, H, cam);
    if (shot.fx === 'sheen') { // 一道柔光斜斜掃過，帶出光澤
      const p = clamp((local - 0.15) / 0.6, 0, 1);
      if (p > 0 && p < 1) {
        const diag = Math.hypot(W, H), a = shot.angle || 0.7;
        const cx = lerp(-0.3, 1.3, ease(p)) * W, cy = H / 2;
        const dx = Math.cos(a) * diag * 0.18, dy = Math.sin(a) * diag * 0.18;
        const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,248,240,0.34)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
      }
    }
  }

  // 直式、橫式：照片放在置中的方形「舞台」裡，旁邊是同一張照片的柔焦底色，
  // 字卡就能放在舞台外的空白處，不會蓋到手和甲片。方形（網站）維持滿版。
  function stageOf(W, H, plan, withCaption = true) {
    if (plan.kind === 'editorial' || plan.template === 'editorial') return null;
    if (W === H) { // 方形：有字卡時照片稍微內縮，下方留一條放字；不放字卡就滿版
      if (!withCaption) return null;
      return { x: W * 0.06, y: H * 0.04, w: W * 0.88, h: H * 0.79 };
    }
    if (H > W) { const w = W * 0.92; return { x: (W - w) / 2, y: H * 0.25, w, h: w }; }
    const h = H * 0.9, side = (plan.seed % 2) ? 'left' : 'right';
    return { x: side === 'right' ? W * 0.07 : W - W * 0.07 - h, y: (H - h) / 2, w: h, h };
  }
  const softCache = new WeakMap();
  function softOf(img) { // 縮到很小再放大＝便宜的模糊
    let c = softCache.get(img);
    if (!c) {
      c = document.createElement('canvas'); c.width = 24; c.height = Math.max(8, Math.round(24 * img.height / img.width));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      softCache.set(img, c);
    }
    return c;
  }

  // 畫一個鏡頭（含柔焦底色與舞台）
  function renderShot(ctx, W, H, imgs, plan, s, t, stage) {
    const local = (t - s.start) / (s.end - s.start);
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
    if (!stage) { drawShot(ctx, W, H, imgs, s, local, plan); return; }
    ctx.imageSmoothingQuality = 'high';
    drawCover(ctx, softOf(imgs[s.img % imgs.length]), 0, 0, W, H, { z: 1.1, fx: 0.5, fy: 0.5 });
    ctx.fillStyle = 'rgba(246,239,233,0.55)'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    roundRect(ctx, stage.x, stage.y, stage.w, stage.h, Math.min(W, H) * 0.025); ctx.clip();
    ctx.translate(stage.x, stage.y);
    drawShot(ctx, stage.w, stage.h, imgs, s, local, plan);
    ctx.restore();
  }

  const buffers = [];
  function bufferOf(i, W, H) {
    let b = buffers[i];
    if (!b || b.width !== W || b.height !== H) { b = buffers[i] = document.createElement('canvas'); b.width = W; b.height = H; }
    const x = b.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none';
    return [b, x];
  }
  const easeCubic = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const canFilter = (c) => 'filter' in c;
  function place(c, img, W, H, { s = 1, rot = 0, dx = 0, dy = 0, alpha = 1, blur = 0 } = {}) {
    c.save();
    c.globalAlpha = alpha;
    if (blur > 0.4 && canFilter(c)) c.filter = `blur(${blur.toFixed(1)}px)`;
    c.translate(W / 2 + dx, H / 2 + dy); c.rotate(rot); c.scale(s, s);
    c.drawImage(img, -W / 2, -H / 2, W, H);
    c.restore();
  }
  // A：上一個鏡頭、B：下一個鏡頭、k：0～1 轉場進度
  const TX_FN = {
    fade: (c, A, B, k, W, H) => { place(c, A, W, H); place(c, B, W, H, { alpha: ease(k) }); },
    wipe: (c, A, B, k, W, H) => { // 由左往右揭開，邊緣柔和
      place(c, A, W, H);
      const x = ease(k) * W * 1.15, f = W * 0.15;
      c.save(); c.beginPath(); c.rect(0, 0, Math.max(0, x - f), H); c.clip(); place(c, B, W, H); c.restore();
      c.save(); c.beginPath(); c.rect(Math.max(0, x - f), 0, f, H); c.clip(); place(c, B, W, H, { alpha: 0.5 }); c.restore();
    },
    zoom: (c, A, B, k, W, H) => { // 推近轉場：舊畫面衝近淡出、新畫面從近拉回
      const q = ease(k), blur = Math.sin(Math.PI * k) * Math.min(W, H) * 0.008;
      place(c, A, W, H, { s: 1 + 0.45 * q, blur });
      place(c, B, W, H, { s: 1.3 - 0.3 * q, alpha: clamp((k - 0.25) / 0.5, 0, 1), blur });
    },
    swipe: (c, A, B, k, W, H) => { // 滑動推移：加速→減速，帶一點動態模糊
      const q = easeCubic(k), blur = Math.sin(Math.PI * k) * W * 0.006;
      const dir = H > W ? 'y' : 'x', D = dir === 'x' ? W : H;
      place(c, A, W, H, { [dir === 'x' ? 'dx' : 'dy']: -q * D, blur });
      place(c, B, W, H, { [dir === 'x' ? 'dx' : 'dy']: (1 - q) * D, blur });
    },
    spin: (c, A, B, k, W, H) => { // 旋轉轉場：輕轉＋放大
      const q = easeCubic(k), blur = Math.sin(Math.PI * k) * Math.min(W, H) * 0.01;
      place(c, A, W, H, { s: 1 + 0.5 * q, rot: q * 0.45, alpha: 1 - clamp((k - 0.35) / 0.3, 0, 1), blur });
      place(c, B, W, H, { s: 1.5 - 0.5 * q, rot: -(1 - q) * 0.45, alpha: clamp((k - 0.35) / 0.3, 0, 1), blur });
    },
    blur: (c, A, B, k, W, H) => { // 柔焦模糊溶接
      const blur = Math.sin(Math.PI * k) * Math.min(W, H) * 0.014;
      place(c, A, W, H, { blur }); place(c, B, W, H, { alpha: ease(k), blur });
    },
    flash: (c, A, B, k, W, H) => { // 閃白
      place(c, k < 0.5 ? A : B, W, H);
      c.save(); c.globalAlpha = Math.pow(1 - Math.abs(2 * k - 1), 1.5) * 0.9; c.fillStyle = '#FFFDF9'; c.fillRect(0, 0, W, H); c.restore();
    },
    iris: (c, A, B, k, W, H) => { // 圓形揭開（前後對照）
      place(c, A, W, H);
      const rr = ease(k) * Math.hypot(W, H) / 2;
      c.save(); c.beginPath(); c.arc(W / 2, H / 2, Math.max(1, rr), 0, Math.PI * 2); c.clip(); place(c, B, W, H); c.restore();
      if (k > 0.02 && k < 0.98) { c.save(); c.globalAlpha = 0.7 * Math.sin(Math.PI * k); c.strokeStyle = '#FFF6EE'; c.lineWidth = Math.min(W, H) * 0.006; c.beginPath(); c.arc(W / 2, H / 2, rr, 0, Math.PI * 2); c.stroke(); c.restore(); }
    },
    glare: (c, A, B, k, W, H) => { // 光暈掃過＋溶接
      place(c, A, W, H); place(c, B, W, H, { alpha: ease(k) });
      const cx = lerp(-0.4, 1.4, ease(k)) * W, w = Math.max(W, H) * 0.35;
      const g = c.createLinearGradient(cx - w, 0, cx + w, H * 0.3);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,246,236,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.save(); c.globalCompositeOperation = 'screen'; c.globalAlpha = Math.sin(Math.PI * k); c.fillStyle = g; c.fillRect(0, 0, W, H); c.restore();
    },
  };

  function drawScene(ctx, W, H, imgs, plan, shots, t, withCaption = true) {
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
    const stage = stageOf(W, H, plan, withCaption);
    const active = shots.filter((s) => t >= s.start && t <= s.end);
    if (!active.length) return;
    const next = active[active.length - 1], prev = active.length > 1 ? active[active.length - 2] : null;
    if (!prev || !next.trans || t >= next.start + next.trans) { renderShot(ctx, W, H, imgs, plan, next, t, stage); return; }
    const k = clamp((t - next.start) / next.trans, 0, 1);
    const [A, ax] = bufferOf(0, W, H), [B, bx] = bufferOf(1, W, H);
    renderShot(ax, W, H, imgs, plan, prev, t, stage);
    renderShot(bx, W, H, imgs, plan, next, t, stage);
    (TX_FN[next.tx] || TX_FN.fade)(ctx, A, B, k, W, H);
  }



  // ---------- 字卡 ----------
  const FONT_TITLE = '"Noto Serif TC", "Songti TC", "PMingLiU", serif';
  const FONT_SUB = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  function wrap(ctx, text, maxW, maxLines) {
    const lines = []; let line = '';
    for (const ch of String(text || '')) {
      if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; if (lines.length === maxLines) break; }
      else line += ch;
    }
    if (lines.length < maxLines && line) lines.push(line);
    else if (line && lines.length === maxLines) lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
    return lines;
  }
  // 字卡底條：品牌的奶油色、酒紅、可可色（約 70% 透明），深底配淺字、淺底配深字
  const BARS = {
    cream: { label: '奶油', fill: 'rgba(246,239,233,0.72)', text: INK },
    wine: { label: '酒紅', fill: 'rgba(122,34,58,0.72)', text: '#FFF6EE' },
    cocoa: { label: '可可', fill: 'rgba(94,66,52,0.72)', text: '#FFF6EE' },
  };
  const CAPTION_STYLES = [{ key: 'bar', label: '底條' }, { key: 'ink', label: '深色字' }];

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // 兩行時盡量平均斷行（優先在逗號後），避免第二行只剩兩三個字
  function balance(ctx, str, maxW) {
    const lines = wrap(ctx, str, maxW, 2);
    if (lines.length !== 2 || lines[1].endsWith('…')) return lines;
    const chars = [...String(str)];
    const half = ctx.measureText(str).width / 2;
    let best = -1, bestScore = Infinity;
    for (let i = 2; i < chars.length - 1; i++) {
      const a = chars.slice(0, i).join(''), b = chars.slice(i).join('');
      if (ctx.measureText(a).width > maxW || ctx.measureText(b).width > maxW) continue;
      const score = Math.abs(ctx.measureText(a).width - half) - (/[，、,]/.test(chars[i - 1]) ? half * 0.35 : 0);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best > 0 ? [chars.slice(0, best).join('').replace(/[，,]$/, ''), chars.slice(best).join('')] : lines;
  }

  // ---------- 字卡：三段（小標／款名／一句話）輪流出現，放在畫面邊緣較空的位置 ----------
  const SEG_FONTS = {
    kicker: (base) => ({ size: base * 0.028, font: (z) => `500 ${z}px ${FONT_SUB}`, spacing: 0.22, lines: 1 }),
    title: (base) => ({ size: base * 0.044, font: (z) => `600 ${z}px ${FONT_TITLE}`, spacing: 0, lines: 1 }),
    sub: (base) => ({ size: base * 0.03, font: (z) => `400 ${z}px ${FONT_SUB}`, spacing: 0, lines: 3 }),
  };
  const SEG_MAXW = { square: 0.74, vertical: 0.8, landscape: 0.3 };

  function segmentsOf(cap) {
    if (!cap) return [];
    return ['kicker', 'title', 'sub'].filter((k) => String(cap[k] || '').trim()).map((k) => ({ kind: k, text: String(cap[k]).trim() }));
  }

  // 量出一段文字的行數與框的大小
  function measureSeg(ctx, fmt, plan, seg) {
    const base = Math.min(fmt.w, fmt.h);
    const f = SEG_FONTS[seg.kind](base);
    const editorial = plan.captionPos === 'margin';
    let maxW = fmt.w * SEG_MAXW[fmt.key];
    if (editorial) { const r = editorialRect(fmt.w, fmt.h); maxW = fmt.w > fmt.h ? fmt.w - (r.x + r.w) - base * 0.14 : r.w; }
    ctx.save();
    ctx.font = f.font(f.size);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${f.size * f.spacing}px`;
    let lines = seg.kind === 'sub' ? wrap(ctx, seg.text, maxW, fmt.key === 'square' ? 2 : f.lines) : wrap(ctx, seg.text, maxW, 1);
    if (lines.length === 2) lines = balance(ctx, seg.text, maxW);
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.restore();
    const lineH = f.size * 1.45;
    const padX = editorial ? 0 : base * 0.026, padY = editorial ? 0 : base * 0.018;
    return { f, lines, lineH, textW, padX, padY, w: textW + padX * 2, h: lines.length * lineH + padY * 2 - f.size * 0.3 };
  }

  // 依畫面內容挑位置：在邊緣的幾個候選位置中，選「紋理最少、離中央主體最遠」的地方，避免遮到手和甲片
  const idOf = (() => { const m = new WeakMap(); let n = 0; return (o) => { if (!m.has(o)) m.set(o, ++n); return m.get(o); }; })();
  const layoutCache = new WeakMap();
  function energyMap(fmt, imgs, plan, shots, t) {
    const S = 200 / Math.max(fmt.w, fmt.h);
    const w = Math.max(8, Math.round(fmt.w * S)), h = Math.max(8, Math.round(fmt.h * S));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.scale(w / fmt.w, h / fmt.h);
    drawScene(x, fmt.w, fmt.h, imgs, plan, shots, t);
    const d = x.getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) lum[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    const e = new Float32Array(w * h); let total = 0;
    for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) {
      const i = yy * w + xx;
      const v = Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + w] - lum[i - w]);
      e[i] = v; total += v;
    }
    return { e, w, h, sx: w / fmt.w, sy: h / fmt.h, mean: total / (w * h) || 1 };
  }
  function candidates(fmt, box, stage) {
    const { w: W, h: H } = fmt;
    const sx = W * fmt.safeX, top = H * fmt.safeTop, bottom = H - H * fmt.safeBottom - box.h;
    const xs = { left: sx, center: (W - box.w) / 2, right: W - sx - box.w };
    const list = [];
    if (stage && H >= W) { // 直式、方形：舞台上下的空白帶
      const bands = [[top, stage.y], [stage.y + stage.h, H - H * fmt.safeBottom]].filter(([a, b]) => b - a >= box.h);
      for (const [a, b] of bands) for (const [ax, x] of Object.entries(xs)) list.push({ x, y: (a + b - box.h) / 2, align: ax });
    }
    if (stage && W > H) { // 橫式：舞台旁邊的空白帶
      const bands = [[sx, stage.x], [stage.x + stage.w, W - sx]].filter(([a, b]) => b - a >= box.w);
      for (const [a, b] of bands) for (const y of [top, (H - box.h) / 2, bottom]) list.push({ x: (a + b - box.w) / 2, y, align: 'center' });
    }
    if (list.length) return list; // 有空白帶就只放在空白帶，保證不蓋到照片
    for (const [ax, x] of Object.entries(xs)) { list.push({ x, y: top, align: ax }); list.push({ x, y: bottom, align: ax }); }
    if (W > H) { list.push({ x: xs.left, y: (H - box.h) / 2, align: 'left' }); list.push({ x: xs.right, y: (H - box.h) / 2, align: 'right' }); }
    return list;
  }
  function layoutFor(ctx, fmt, imgs, plan, cap) {
    const segs = segmentsOf(cap);
    let byPlan = layoutCache.get(plan);
    if (!byPlan) { byPlan = new Map(); layoutCache.set(plan, byPlan); }
    const key = `${fmt.key}|${fmt.dur}|${idOf(imgs)}|${document.fonts ? document.fonts.status : ''}|${segs.map((s) => s.text).join('\u0001')}`;
    if (byPlan.has(key)) return byPlan.get(key);

    const start = 0.8, end = fmt.dur - LOOP_TAIL - 0.5;
    // 三段輪流；影片較長時整組重複，每段約 4～5 秒
    const rounds = segs.length ? Math.max(1, Math.round((end - start) / (segs.length * 4.5))) : 1;
    segs.splice(0, segs.length, ...Array.from({ length: rounds }, () => segs).flat());
    const slot = segs.length ? (end - start) / segs.length : 0;
    const shots = timeline(plan, fmt.dur, imgs.length);
    const editorial = plan.captionPos === 'margin';
    let prev = null;
    const items = segs.map((seg, i) => {
      const box = measureSeg(ctx, fmt, plan, seg);
      const t0 = start + i * slot, t1 = t0 + slot;
      let pos;
      if (editorial) {
        const r = editorialRect(fmt.w, fmt.h), base = Math.min(fmt.w, fmt.h);
        pos = fmt.w > fmt.h ? { x: r.x + r.w + base * 0.07, y: (fmt.h - box.h) / 2, align: 'left' } : { x: r.x, y: r.y + r.h + base * 0.07, align: 'left' };
      } else {
        // 這段字出現期間取三個時間點，加總紋理，避免鏡頭移動後才蓋到款式
        const maps = [0.2, 0.5, 0.8].map((k) => energyMap(fmt, imgs, plan, shots, t0 + slot * k));
        let best = null;
        for (const c of candidates(fmt, box, stageOf(fmt.w, fmt.h, plan))) {
          let score = 0;
          for (const m of maps) {
            const x0 = Math.max(0, Math.floor(c.x * m.sx)), x1 = Math.min(m.w, Math.ceil((c.x + box.w) * m.sx));
            const y0 = Math.max(0, Math.floor(c.y * m.sy)), y1 = Math.min(m.h, Math.ceil((c.y + box.h) * m.sy));
            let sum = 0, n = 0;
            for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += m.e[yy * m.w + xx]; n++; }
            score += (n ? sum / n : 0) / m.mean;
          }
          score /= maps.length;
          // 越靠近畫面中央（通常是手和甲片）越扣分
          const cx = (c.x + box.w / 2) / fmt.w - 0.5, cy = (c.y + box.h / 2) / fmt.h - 0.5;
          score += 0.9 * (1 - Math.min(1, Math.hypot(cx, cy) / 0.7));
          if (prev && prev.align === c.align && Math.abs(prev.y - c.y) < 2) score -= 0.08; // 位置穩定一點
          if (!best || score < best.score) best = { ...c, score };
        }
        pos = best;
      }
      prev = pos;
      return { seg, box, pos, t0, t1 };
    });
    byPlan.set(key, items);
    return items;
  }

  function drawSegment(ctx, fmt, plan, item, alpha) {
    const { box, pos } = item;
    const base = Math.min(fmt.w, fmt.h);
    const editorial = plan.captionPos === 'margin';
    const style = plan.captionStyle || 'bar';
    const bar = BARS[plan.bar] || BARS.cream;
    const ink = !editorial && style === 'ink';
    ctx.save();
    ctx.globalAlpha = alpha;
    if (!editorial && style === 'bar') {
      ctx.fillStyle = bar.fill;
      roundRect(ctx, pos.x, pos.y, box.w, box.h, Math.min(box.h / 2, base * 0.02));
      ctx.fill();
    }
    ctx.fillStyle = editorial || ink ? INK : bar.text;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = pos.align;
    ctx.font = box.f.font(box.f.size);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${box.f.size * box.f.spacing}px`;
    const tx = pos.align === 'left' ? pos.x + box.padX : pos.align === 'right' ? pos.x + box.w - box.padX : pos.x + box.w / 2;
    let y = pos.y + box.padY;
    for (const l of box.lines) {
      y += box.f.size * 1.08;
      if (ink) { // 深色字：柔白描邊
        ctx.save(); ctx.lineJoin = 'round'; ctx.lineWidth = box.f.size * 0.22; ctx.strokeStyle = 'rgba(255,255,255,0.82)';
        ctx.shadowColor = 'rgba(255,255,255,0.9)'; ctx.shadowBlur = base * 0.014; ctx.strokeText(l, tx, y); ctx.restore();
      }
      ctx.fillText(l, tx, y);
      y += box.lineH - box.f.size * 1.08;
    }
    ctx.restore();
  }

  function drawCaption(ctx, fmt, plan, cap, t, imgs) {
    const items = layoutFor(ctx, fmt, imgs, plan, cap);
    const fade = 0.45;
    for (const it of items) {
      if (t <= it.t0 || t >= it.t1) continue;
      const a = Math.min(ease((t - it.t0) / fade), ease((it.t1 - t) / fade));
      drawSegment(ctx, fmt, plan, it, clamp(a, 0, 1));
    }
  }

  // ---------- 一格畫面 ----------
  const tailCache = new WeakMap();
  function drawFrame(ctx, formatKey, imgs, plan, caption, t, opts = {}) {
    const fmt = formatFor(formatKey, plan);
    const { w: W, h: H, dur } = fmt;
    const shots = timeline(plan, dur, imgs.length);
    const withCaption = opts.caption !== false && segmentsOf(caption).length > 0;
    drawScene(ctx, W, H, imgs, plan, shots, t, withCaption);
    // 最後淡回第一格：影片可以無縫循環
    if (t > dur - LOOP_TAIL) {
      let first = tailCache.get(plan);
      if (!first || first.width !== W || first.height !== H || first.withCaption !== withCaption) {
        first = document.createElement('canvas'); first.width = W; first.height = H; first.withCaption = withCaption;
        drawScene(first.getContext('2d'), W, H, imgs, plan, shots, 0, withCaption);
        tailCache.set(plan, first);
      }
      ctx.save(); ctx.globalAlpha = ease((t - (dur - LOOP_TAIL)) / LOOP_TAIL); ctx.drawImage(first, 0, 0); ctx.restore();
    }
    if (withCaption) drawCaption(ctx, fmt, plan, caption, t, imgs);
  }

  async function ensureFonts(caption) {
    if (!document.fonts || !caption) return;
    const text = `${caption.kicker || ''}${caption.title || ''}${caption.sub || ''}…・`;
    try {
      await Promise.race([
        Promise.all([document.fonts.load(`600 40px "Noto Serif TC"`, text), document.fonts.load(`400 30px "Noto Sans TC"`, text), document.fonts.load(`500 20px "Noto Sans TC"`, text)]),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
    } catch (e) { /* 字型載不到就用系統字 */ }
  }

  // ---------- 輸出影片 ----------
  const AVC_CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42002a', 'avc1.640033'];
  async function pickCodec(fmt) {
    if (typeof VideoEncoder === 'undefined' || typeof Mp4Muxer === 'undefined') return null;
    for (const codec of AVC_CODECS) {
      try {
        const cfg = { codec, width: fmt.w, height: fmt.h, bitrate: fmt.bitrate, framerate: FPS, avc: { format: 'avc' } };
        const s = await VideoEncoder.isConfigSupported(cfg);
        if (s.supported) return cfg;
      } catch (e) { /* 試下一個 */ }
    }
    return null;
  }

  async function encodeWebCodecs(cfg, fmt, imgs, plan, caption, onProgress, opts) {
    const canvas = document.createElement('canvas'); canvas.width = fmt.w; canvas.height = fmt.h;
    const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: fmt.w, height: fmt.h, frameRate: FPS }, fastStart: 'in-memory' });
    let failure = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e; } });
    enc.configure(cfg);
    const frames = Math.round(fmt.dur * FPS);
    for (let i = 0; i < frames; i++) {
      if (failure) throw failure;
      drawFrame(ctx, fmt.key, imgs, plan, caption, i / FPS, opts);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(vf, { keyFrame: i % (FPS * 2) === 0 });
      vf.close();
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 5));
      if (i % 10 === 0) { onProgress && onProgress(i / frames); await new Promise((r) => setTimeout(r, 0)); }
    }
    await enc.flush();
    if (failure) throw failure;
    enc.close();
    muxer.finalize();
    onProgress && onProgress(1);
    return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4', type: 'video/mp4' };
  }

  // 舊瀏覽器備案：用 MediaRecorder 即時錄（要花跟影片一樣長的時間）
  async function encodeRecorder(fmt, imgs, plan, caption, onProgress, opts) {
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error('這個瀏覽器不支援產生影片，請用最新版 Chrome 或 Edge');
    const canvas = document.createElement('canvas'); canvas.width = fmt.w; canvas.height = fmt.h;
    const ctx = canvas.getContext('2d');
    drawFrame(ctx, fmt.key, imgs, plan, caption, 0, opts);
    const stream = canvas.captureStream(FPS);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: fmt.bitrate });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(250);
    const t0 = performance.now();
    await new Promise((resolve) => {
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= fmt.dur) return resolve();
        drawFrame(ctx, fmt.key, imgs, plan, caption, t, opts);
        onProgress && onProgress(t / fmt.dur);
        requestAnimationFrame(step);
      };
      step();
    });
    rec.stop(); await done;
    stream.getTracks().forEach((tr) => tr.stop());
    const mime = type.split(';')[0];
    return { blob: new Blob(chunks, { type: mime }), ext: mime === 'video/mp4' ? 'mp4' : 'webm', type: mime };
  }

  async function encode(formatKey, imgs, plan, caption, onProgress, opts = {}) {
    const fmt = formatFor(formatKey, plan);
    await ensureFonts(caption);
    const cfg = await pickCodec(fmt);
    if (cfg) return encodeWebCodecs(cfg, fmt, imgs, plan, caption, onProgress, opts);
    return encodeRecorder(fmt, imgs, plan, caption, onProgress, opts);
  }

  // 影片第一格當封面（jpg）
  function poster(formatKey, imgs, plan, caption) {
    const fmt = formatFor(formatKey, plan);
    const c = document.createElement('canvas'); c.width = fmt.w; c.height = fmt.h;
    drawFrame(c.getContext('2d'), formatKey, imgs, plan, caption, 2.5);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  }

  window.NailVideo = {
    FORMATS, TEMPLATES: TEMPLATES.map(({ key, label, bar }) => ({ key, label, bar })), FPS, BARS, CAPTION_STYLES,
    TRANSITIONS, transitionLabel: (k) => TX_LABEL[k] || k, formatFor, MAX_PHOTOS: 4,
    loadImages, makePlan, drawFrame, encode, poster, ensureFonts,
    suggestCaption, shortDescription, moodOf,
  };
})();
