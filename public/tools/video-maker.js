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
    square: { key: 'square', label: '方形 1:1', use: '網站／蝦皮', w: 1080, h: 1080, dur: 10, bitrate: 900000, safeX: 0.14, safeTop: 0.1, safeBottom: 0.1 },
    vertical: { key: 'vertical', label: '直式 9:16', use: 'IG Reels／Shorts', w: 1080, h: 1920, dur: 12, bitrate: 3000000, safeX: 0.08, safeTop: 0.14, safeBottom: 0.24 },
    landscape: { key: 'landscape', label: '橫式 16:9', use: 'YouTube', w: 1920, h: 1080, dur: 12, bitrate: 3500000, safeX: 0.07, safeTop: 0.1, safeBottom: 0.1 },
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
    general: ['質感穩定可重複戴，一副陪你好多場合', '不必排美甲師，三分鐘換一個風格', '今天想換什麼心情，就換一副手上的風景', '特別的日子不手忙腳亂，快速上手又高級', '半手工細節看得見，上班下班都好看'],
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

  // ---------- 模板 ----------
  // 每個模板回傳一串鏡頭 shots：{ img: 第幾張, dur: 相對長度, from/to: {z 放大, fx, fy 焦點}, kind, fx: 'sheen' }
  // trans：鏡頭之間的轉場秒數；caption：字卡可放的位置。
  const TEMPLATES = [
    {
      key: 'push-pull', bar: 'cream', label: '細節推近→拉遠', caption: ['bottom', 'top'],
      build: (r) => {
        const a = focal(r), b = focal(r);
        return { trans: 0.9, shots: [
          { img: 0, dur: 1, from: { z: 1.0, ...a }, to: { z: jitter(r, 1.42, 0.08), ...a } },
          { img: 1, dur: 1, from: { z: jitter(r, 1.38, 0.08), ...b }, to: { z: 1.02, ...b } },
        ] };
      },
    },
    {
      key: 'flat-to-hand', bar: 'wine', label: '平拍到上手', caption: ['bottom'],
      build: (r) => {
        const y = 0.4 + r() * 0.2, dir = r() < 0.5 ? 1 : -1;
        return { trans: 1.0, wipe: true, shots: [
          { img: 0, dur: 1, from: { z: 1.22, fx: 0.5 - 0.16 * dir, fy: y }, to: { z: 1.22, fx: 0.5 + 0.16 * dir, fy: y } },
          { img: 1, dur: 1.2, from: { z: 1.0, fx: 0.5, fy: 0.5 }, to: { z: jitter(r, 1.25, 0.1), ...focal(r) } },
        ] };
      },
    },
    {
      key: 'hand-open', bar: 'cocoa', label: '上手開場', caption: ['top', 'bottom'],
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
      key: 'sheen', bar: 'cream', label: '光澤柔光掃過', caption: ['bottom', 'top'],
      build: (r) => {
        const a = focal(r), b = focal(r);
        return { trans: 1.0, shots: [
          { img: 0, dur: 1, from: { z: 1.06, ...a }, to: { z: jitter(r, 1.22, 0.06), ...a }, fx: 'sheen', angle: 0.5 + r() * 0.5 },
          { img: 1, dur: 1, from: { z: jitter(r, 1.18, 0.06), ...b }, to: { z: 1.04, ...b }, fx: 'sheen', angle: 0.5 + r() * 0.5 },
        ] };
      },
    },
    {
      key: 'split', bar: 'wine', label: '左右對照', caption: ['bottom'],
      build: (r) => ({ trans: 0.9, shots: [
        { kind: 'split', img: 0, img2: 1, dur: 1.2, from: { z: 1.05, ...focal(r) }, to: { z: jitter(r, 1.2, 0.08), ...focal(r) } },
        { img: 1, dur: 1, from: { z: 1.15, ...focal(r) }, to: { z: 1.0, fx: 0.5, fy: 0.5 } },
      ] }),
    },
    {
      key: 'rhythm', bar: 'cocoa', label: '節奏剪接', caption: ['bottom', 'top'],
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
      key: 'editorial', bar: 'cream', label: '雜誌內框', caption: ['margin'],
      build: (r) => ({ trans: 1.0, kind: 'editorial', shots: [
        { kind: 'editorial', img: 0, dur: 1, from: { z: 1.0, ...focal(r) }, to: { z: jitter(r, 1.25, 0.08), ...focal(r) } },
        { kind: 'editorial', img: 1, dur: 1, from: { z: 1.2, ...focal(r) }, to: { z: 1.02, ...focal(r) } },
      ] }),
    },
    {
      key: 'drift', bar: 'cocoa', label: '平移漫遊', caption: ['top', 'bottom'],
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
  function makePlan({ template = 'auto', avoid = [], seed, captionStyle } = {}) {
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
    };
  }

  // 依影片秒數排出每個鏡頭的開始與結束
  function timeline(plan, dur) {
    const total = dur - LOOP_TAIL;
    const sum = plan.shots.reduce((n, s) => n + s.dur, 0);
    const trans = plan.trans;
    const usable = total + trans * (plan.shots.length - 1);
    let t = 0;
    return plan.shots.map((s, i) => {
      const len = (s.dur / sum) * usable;
      const item = { ...s, start: t, end: t + len, trans: i === 0 ? 0 : trans };
      t += len - trans;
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

  function drawScene(ctx, W, H, imgs, plan, shots, t) {
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
    for (const s of shots) {
      if (t < s.start || t > s.end) continue;
      const local = (t - s.start) / (s.end - s.start);
      let alpha = 1, clipW = null;
      if (s.trans > 0 && t < s.start + s.trans) {
        const k = ease((t - s.start) / s.trans);
        if (plan.wipe) clipW = k; else alpha = k;
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      if (clipW !== null) { // 柔和的由左往右揭開
        const x = clipW * W * 1.25;
        ctx.beginPath(); ctx.rect(0, 0, x, H); ctx.clip();
      }
      drawShot(ctx, W, H, imgs, s, local, plan);
      ctx.restore();
    }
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

  function drawCaption(ctx, fmt, plan, cap, alpha) {
    if (!cap || alpha <= 0 || !(cap.title || cap.sub || cap.kicker)) return;
    const { w: W, h: H } = fmt;
    const base = Math.min(W, H);
    const editorial = plan.captionPos === 'margin';
    const style = plan.captionStyle || 'bar';
    const bar = BARS[plan.bar] || BARS.cream;
    // 字級：手機上也好讀
    const kSize = base * 0.027, tSize = base * 0.058, sSize = base * 0.038;
    const pad = editorial ? 0 : base * 0.035;
    let x, maxW, align = plan.captionAlign;
    let color = editorial ? INK : style === 'bar' ? bar.text : INK;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textBaseline = 'alphabetic';
    let editorialTop = 0;
    if (editorial) {
      const r = editorialRect(W, H);
      align = 'left';
      if (W > H) { x = r.x + r.w + base * 0.07; maxW = W - x - base * 0.07; editorialTop = H * 0.38; }
      else { x = r.x; maxW = r.w; editorialTop = r.y + r.h + base * 0.06; }
    } else {
      maxW = W * (1 - fmt.safeX * 2) - pad * 2;
    }
    ctx.font = `400 ${sSize}px ${FONT_SUB}`;
    const subLines = cap.sub ? balance(ctx, cap.sub, maxW) : [];
    const subW = Math.max(0, ...subLines.map((l) => ctx.measureText(l).width));
    ctx.font = `600 ${tSize}px ${FONT_TITLE}`;
    const titleLines = cap.title ? wrap(ctx, cap.title, maxW, 1) : [];
    const titleW = Math.max(0, ...titleLines.map((l) => ctx.measureText(l).width));
    ctx.font = `500 ${kSize}px ${FONT_SUB}`;
    const kickerW = cap.kicker ? ctx.measureText(cap.kicker).width + cap.kicker.length * kSize * 0.25 : 0;
    const textW = Math.min(maxW, Math.max(subW, titleW, kickerW, base * 0.05));
    // 從區塊頂端往下排：小標、款名、一句話
    const blockH = (cap.kicker ? kSize * 2.2 : 0) + titleLines.length * tSize * 1.3 + subLines.length * sSize * 1.5 + (subLines.length ? sSize * 0.3 : 0);

    let top;
    if (editorial) top = editorialTop;
    else {
      const boxH = blockH + pad * 2;
      top = (plan.captionPos === 'top' ? H * fmt.safeTop : H * (1 - fmt.safeBottom) - boxH) + pad;
      const boxW = textW + pad * 2;
      const boxX = align === 'center' ? (W - boxW) / 2 : W * fmt.safeX;
      x = align === 'center' ? W / 2 : boxX + pad;
      if (style === 'bar') { // 半透明圓角底條
        ctx.fillStyle = bar.fill;
        roundRect(ctx, boxX, top - pad, boxW, boxH, base * 0.028);
        ctx.fill();
      } else { // 深色字：加一圈淡白光暈
        ctx.shadowColor = 'rgba(255,255,255,0.95)'; ctx.shadowBlur = base * 0.022;
      }
    }

    const ink = !editorial && style === 'ink';
    const text = (str, tx, ty) => {
      if (ink) { // 先描一圈柔白邊＋光暈，再填深色字
        const fs = parseFloat(ctx.font.split(' ')[1]) || base * 0.04;
        ctx.save(); ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.22; ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.strokeText(str, tx, ty); ctx.restore();
        ctx.save(); ctx.shadowColor = 'transparent'; ctx.fillText(str, tx, ty); ctx.restore();
      } else ctx.fillText(str, tx, ty);
    };
    ctx.fillStyle = color; ctx.textAlign = align;
    let y = top;
    if (cap.kicker) {
      y += kSize;
      ctx.font = `500 ${kSize}px ${FONT_SUB}`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${kSize * 0.25}px`;
      text(cap.kicker, x, y);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      const lw = base * 0.05, lx = align === 'center' ? x - lw / 2 : x;
      ctx.globalAlpha = alpha * 0.7; ctx.fillRect(lx, y + kSize * 0.6, lw, Math.max(1.5, base * 0.002)); ctx.globalAlpha = alpha;
      y += kSize * 1.2;
    }
    ctx.font = `600 ${tSize}px ${FONT_TITLE}`;
    for (const l of titleLines) { y += tSize * 1.05; text(l, x, y); y += tSize * 0.25; }
    ctx.font = `400 ${sSize}px ${FONT_SUB}`;
    for (const l of subLines) { y += sSize * 1.45; text(l, x, y); }
    ctx.restore();
  }

  // ---------- 一格畫面 ----------
  const tailCache = new WeakMap();
  function drawFrame(ctx, formatKey, imgs, plan, caption, t, opts = {}) {
    const fmt = FORMATS[formatKey];
    const { w: W, h: H, dur } = fmt;
    const shots = timeline(plan, dur);
    drawScene(ctx, W, H, imgs, plan, shots, t);
    // 最後淡回第一格：影片可以無縫循環
    if (t > dur - LOOP_TAIL) {
      let first = tailCache.get(plan);
      if (!first || first.width !== W || first.height !== H) {
        first = document.createElement('canvas'); first.width = W; first.height = H;
        drawScene(first.getContext('2d'), W, H, imgs, plan, shots, 0);
        tailCache.set(plan, first);
      }
      ctx.save(); ctx.globalAlpha = ease((t - (dur - LOOP_TAIL)) / LOOP_TAIL); ctx.drawImage(first, 0, 0); ctx.restore();
    }
    if (opts.caption !== false) {
      const inT = 0.8, outT = dur - LOOP_TAIL - 0.9;
      const a = t < inT ? 0 : t < inT + 0.7 ? ease((t - inT) / 0.7) : t < outT ? 1 : t < outT + 0.7 ? 1 - ease((t - outT) / 0.7) : 0;
      drawCaption(ctx, fmt, plan, caption, a);
    }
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
    const fmt = FORMATS[formatKey];
    await ensureFonts(caption);
    const cfg = await pickCodec(fmt);
    if (cfg) return encodeWebCodecs(cfg, fmt, imgs, plan, caption, onProgress, opts);
    return encodeRecorder(fmt, imgs, plan, caption, onProgress, opts);
  }

  // 影片第一格當封面（jpg）
  function poster(formatKey, imgs, plan, caption) {
    const fmt = FORMATS[formatKey];
    const c = document.createElement('canvas'); c.width = fmt.w; c.height = fmt.h;
    drawFrame(c.getContext('2d'), formatKey, imgs, plan, caption, 2.5);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  }

  window.NailVideo = {
    FORMATS, TEMPLATES: TEMPLATES.map(({ key, label, bar }) => ({ key, label, bar })), FPS, BARS, CAPTION_STYLES,
    loadImages, makePlan, drawFrame, encode, poster, ensureFonts,
    suggestCaption, shortDescription, moodOf,
  };
})();
