// 指尖造藝 前台（Preact + htm，免編譯）
import { html, render, useState, useEffect, useMemo, useRef, useCallback } from '../vendor/preact-htm.module.js';
import { SITE, SIZES, SHAPE_GROUPS, MOODS, ORDER_STATUS, HERO_ADS } from './config.js';
import { PAGES, GLUE_PAGE, GUIDE_PAGE } from './pages.js';
import { trackPageView, trackViewItem, trackAddToCart, trackBeginCheckout, trackAddPaymentInfo, trackPurchase } from './analytics.js';
import { auth, watchUser, login, loginWithLine, loginWithToken, logout, watchProducts, watchMyOrders } from './firebase.js';

// ---------- 工具 ----------
const money = (n) => `NT$${Number(n || 0).toLocaleString('zh-TW')}`;
const totalStock = (p) => SIZES.reduce((s, k) => s + Number(p.stock?.[k] || 0), 0);
const firstImage = (p) => (p?.media || []).find((m) => m.type !== 'video')?.url || '';
const textOf = (p) => `${p.name || ''} ${p.description || ''} ${p.hashtags || ''}`;
const moodsOf = (p) => MOODS.filter((m) => m.words.some((w) => textOf(p).includes(w))).map((m) => m.key);
// 超商取貨核對證件，綠界規定姓名為中文 2～5 字或英文 4～10 個字母（與伺服器 logisticsName 相同）
const validPickupName = (name) => {
  const s = String(name || '').replace(/\s+/g, '');
  const n = Array.from(s).length;
  return (/^\p{Script=Han}+$/u.test(s) && n >= 2 && n <= 5) || (/^[A-Za-z]+$/.test(s) && n >= 4 && n <= 10);
};
// 果凍膠是加購品，用名稱辨認（關鍵字在 config.js 的 SITE.glueKeyword）
const isGlue = (p) => Boolean(SITE.glueKeyword) && String(p?.name || '').includes(SITE.glueKeyword);
// 果凍膠分大碼／小碼，借用 L、S 兩個庫存欄位（伺服器不用改）
const glueStock = (p, key) => Number(p?.stock?.[key] || 0);
const sizeLabel = (l) => (isGlue(l) ? GLUE_PAGE.sizes.find((s) => s.key === l.size)?.label || l.size : l.size);
// 篩選的甲型可以是一個（點甲型按鈕）或多個（廣告「長梯＋超長梯」）
const shapeMatches = (want, shape) => (Array.isArray(want) ? want.includes(shape) : want === shape);
const shapeLabel = (want) => (Array.isArray(want) ? want.join('＋') : want);
const isInAppBrowser = () => /Line\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);

function parseRoute() {
  const hash = location.hash.replace(/^#/, '');
  const m = /^\/p\/([A-Za-z0-9_-]+)/.exec(hash);
  if (m) return { name: 'product', id: m[1] };
  if (hash.startsWith('/checkout')) return { name: 'checkout' };
  if (hash.startsWith('/orders')) return { name: 'orders' };
  if (hash.startsWith('/glue')) return { name: 'glue' };
  if (hash.startsWith('/guide')) return { name: 'guide' };
  if (hash.startsWith('/about')) return { name: 'page', id: 'about' };
  if (hash.startsWith('/returns')) return { name: 'page', id: 'returns' };
  if (hash.startsWith('/privacy')) return { name: 'page', id: 'privacy' };
  if (hash.startsWith('/terms')) return { name: 'page', id: 'terms' };
  return { name: 'home' };
}
const go = (path) => { location.hash = path; window.scrollTo(0, 0); };
function scrollToId(id) {
  if (parseRoute().name !== 'home') { go('/'); setTimeout(() => document.getElementById(id)?.scrollIntoView(), 80); }
  else document.getElementById(id)?.scrollIntoView();
}

function loadCart() {
  try { return JSON.parse(localStorage.getItem('fingertip-cart') || '[]'); } catch (e) { return []; }
}
function saveCart(cart) {
  try { localStorage.setItem('fingertip-cart', JSON.stringify(cart)); } catch (e) { /* 無痕模式等情況忽略 */ }
}

// 建立隱藏表單整頁送往綠界（綠界付款頁不可放在 iframe）
function submitForm(action, fields, target) {
  const doc = target ? target.document : document;
  const form = doc.createElement('form');
  form.method = 'POST';
  form.action = action;
  Object.entries(fields).forEach(([name, value]) => {
    const input = doc.createElement('input');
    input.type = 'hidden'; input.name = name; input.value = String(value);
    form.appendChild(input);
  });
  doc.body.appendChild(form);
  form.submit();
}

async function postJson(path, body, withAuth) {
  const headers = { 'Content-Type': 'application/json' };
  if (withAuth && auth.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  return fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
}

// 登入按鈕：LINE（開啟後）與 Google。LINE 內建瀏覽器擋 Google 登入視窗，所以提醒改用 LINE 或外部瀏覽器
function LoginButtons({ next }) {
  const [error, setError] = useState('');
  const google = () => login().catch((e) => { if (e?.code !== 'auth/popup-closed-by-user') setError('Google 登入沒有成功，請再試一次或改用其他瀏覽器。'); });
  return html`
    <div class="login-buttons">
      ${SITE.lineLogin && html`<button type="button" class="btn btn-line" onClick=${() => loginWithLine(next)}>使用 LINE 登入</button>`}
      <button type="button" class="btn btn-primary" onClick=${google}>使用 Google 登入</button>
      ${isInAppBrowser() && html`<small class="muted">在 LINE／Facebook／Instagram 內建瀏覽器中 Google 登入可能無法使用${SITE.lineLogin ? '，請改用 LINE 登入' : '，請改用手機的瀏覽器開啟'}。</small>`}
      ${error && html`<small style="color:#B42318">${error}</small>`}
    </div>`;
}

function LoginDialog({ onClose }) {
  return html`
    <div class="overlay" onClick=${onClose}></div>
    <div class="login-dialog" role="dialog" aria-modal="true" aria-label="登入">
      <h2>登入會員</h2>
      <p class="muted" style="margin:0;text-align:center;font-size:13px">登入後可查看訂單進度、使用超商取貨付款</p>
      <${LoginButtons} />
      <button type="button" class="link-btn" onClick=${onClose}>先不要</button>
    </div>`;
}

const NailIcon = ({ size = 40 }) => html`<svg width=${size} height=${size * 1.4} viewBox="0 0 56 80" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M10 78V34C10 16 20 4 28 4s18 12 18 30v44z"></path></svg>`;
const CartIcon = () => html`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l-1.2 12.2a2 2 0 0 1-2 1.8H9.2a2 2 0 0 1-2-1.8z"></path><path d="M9 7V6a3 3 0 0 1 6 0v1"></path></svg>`;

function Photo({ product, alt }) {
  const src = firstImage(product);
  return src
    ? html`<img src=${src} alt=${alt || product.name} loading="lazy" />`
    : html`<div class="placeholder"><${NailIcon} /></div>`;
}

// ---------- 頁首／頁尾 ----------
function Header({ cartCount, onCart, onLogin, user, query, setQuery }) {
  return html`
    <div class="announce">${SITE.announcement}</div>
    <header class="header">
      <div class="container header-inner">
        <a class="brand" href="#/">
          <img src="img/logo.webp" alt="" />
          <span><span class="brand-name">${SITE.name}</span><span class="brand-sub">${SITE.tagline}</span></span>
        </a>
        <nav class="nav" aria-label="主選單">
          <a href="#/" onClick=${(e) => { e.preventDefault(); scrollToId('shop'); }}>新品上架</a>
          <a href="#/glue" class="nav-glue">果凍膠</a>
          <a href="#/" onClick=${(e) => { e.preventDefault(); scrollToId('shapes'); }}>甲型／風格</a>
          <a href="#/guide">尺寸與工藝</a>
          <a href="#/orders">我的訂單</a>
        </nav>
        <div class="header-tools">
          <label class="sr-only" for="q">搜尋款式</label>
          <input id="q" class="search" type="search" placeholder="搜尋：蝴蝶結、貓眼…" value=${query}
            onInput=${(e) => { setQuery(e.target.value); if (parseRoute().name !== 'home') go('/'); }} />
          ${user
            ? html`<button class="text-btn" onClick=${logout} title=${user.email || user.displayName || ''}>登出</button>`
            : html`<button class="text-btn" onClick=${onLogin}>登入</button>`}
          <button class="icon-btn" onClick=${onCart} aria-label=${`購物車，${cartCount} 件商品`}>
            <${CartIcon} />${cartCount > 0 && html`<span class="badge">${cartCount}</span>`}
          </button>
        </div>
      </div>
    </header>`;
}

function Footer() {
  return html`
    <footer class="footer">
      <div class="container footer-inner">
        <div style="flex:1 1 240px">
          <strong class="serif" style="font-size:22px;letter-spacing:.12em">${SITE.name}</strong>
          讓每一次打扮都沒有負擔，隨時換上最新流行。
        </div>
        <div style="flex:1 1 200px"><strong>付款方式</strong>信用卡；7-ELEVEN／全家 超商取貨付款</div>
        <div style="flex:1 1 200px"><strong>配送方式</strong>7-ELEVEN／全家 超商取貨<br />${SITE.openingSale?.freeShipping ? '開幕期間全館免運' : `滿 ${money(SITE.freeShippingThreshold)} 免運，未滿運費 ${money(SITE.shippingFee)}`}</div>
        <div style="flex:1 1 200px"><strong>聯絡我們</strong><a href=${`mailto:${SITE.contactEmail}`}>${SITE.contactEmail}</a>
          <div class="footer-links"><a href="#/about">關於我們</a><a href="#/returns">退換貨政策</a><a href="#/privacy">隱私權政策</a><a href="#/terms">服務條款</a></div></div>
      </div>
      <div class="container" style="font-size:12px;opacity:.8;padding-top:12px">${SITE.antiFraud}</div>
    </footer>`;
}

// ---------- 文字頁面（內容在 pages.js） ----------
function InfoPage({ id }) {
  const page = PAGES[id];
  useEffect(() => window.scrollTo(0, 0), [id]);
  const item = (it) => (Array.isArray(it) ? html`<li><strong>${it[0]}：</strong>${it[1]}</li>` : html`<li>${it}</li>`);
  return html`
    <section class="container section info-page">
      <div class="section-head"><div><div class="script">${page.script}</div><h2>${page.title}</h2></div></div>
      ${page.intro.map((t) => html`<p>${t}</p>`)}
      ${page.sections.map((sec) => html`
        <div class="info-block">
          ${sec.title && html`<h3>${sec.title}</h3>`}
          ${sec.subtitle && html`<h4>【${sec.subtitle}】</h4>`}
          ${(sec.paras || []).map((t) => html`<p>${t}</p>`)}
          ${sec.items && html`<ul>${sec.items.map(item)}</ul>`}
        </div>`)}
      ${id === 'privacy' && html`<p class="info-contact">個人資料相關請求請來信 <a href=${`mailto:${SITE.contactEmail}`}>${SITE.contactEmail}</a>。</p>`}
      ${id === 'returns' && html`<p class="info-contact">申請退換貨請來信 <a href=${`mailto:${SITE.contactEmail}`}>${SITE.contactEmail}</a>，並附上訂單編號。</p>`}
    </section>`;
}

// 商品頁尺寸按鈕不顯示確切件數，庫存在這個數字以下（含）顯示「快沒囉」
const LOW_STOCK = 2;

// ---------- 首頁 ----------
// 推薦排序用的抽籤號碼：每款抽一次 random^(1/庫存)，號碼大的排前面。
// 庫存 20 件的款式被排在庫存 2 件款式前面的機率約 91%，所以現貨多的大多在前，但不是固定順序。
// 號碼在同一次瀏覽中保持不變（切換篩選不會亂跳），重新整理網頁才會重抽。
const pickKeys = new Map();
const pickKey = (p) => {
  const id = p.docId;
  if (!pickKeys.has(id)) pickKeys.set(id, Math.random() ** (1 / Math.max(1, totalStock(p))));
  return pickKeys.get(id);
};

function Home({ products, loading, query, filter, setFilter }) {
  // 首頁只列出還有庫存的款式（賣完的款式仍可從網址直接打開）
  const listed = useMemo(() => products.filter((p) => p.status !== 'N' && !isGlue(p) && totalStock(p) > 0), [products]);
  const newest = useMemo(() => [...listed].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), [listed]);
  const newIds = useMemo(() => new Set(newest.slice(0, 12).map((p) => p.docId)), [newest]);
  const [visible, setVisible] = useState(24);
  useEffect(() => setVisible(24), [query, filter]);

  const shapeCount = (s) => listed.filter((p) => p.shape === s).length;
  const filtered = newest.filter((p) => {
    if (query && !textOf(p).toLowerCase().includes(query.toLowerCase())) return false;
    if (filter.shape && !shapeMatches(filter.shape, p.shape)) return false;
    if (filter.mood && !moodsOf(p).includes(filter.mood)) return false;
    return true;
  });
  // 預設「推薦」：依庫存加權隨機，庫存越多越容易排前面，但每次打開網站順序都不同
  const sorted = filter.sort === 'price-asc' ? [...filtered].sort((a, b) => a.price - b.price)
    : filter.sort === 'price-desc' ? [...filtered].sort((a, b) => b.price - a.price)
    : filter.sort === 'new' ? filtered
    : [...filtered].sort((a, b) => pickKey(b) - pickKey(a));
  const pick = (patch) => { setFilter({ ...filter, ...patch }); setTimeout(() => document.getElementById('shop')?.scrollIntoView(), 30); };
  // 甲型分成短／中長／長三組：點組別看整組，再點下面的小標籤看單一甲型
  const isGroup = (g) => Array.isArray(filter.shape) && filter.shape.length === g.shapes.length && g.shapes.every((s) => filter.shape.includes(s));
  const openGroup = SHAPE_GROUPS.find((g) => isGroup(g) || g.shapes.includes(filter.shape));
  const activeGroup = SHAPE_GROUPS.find(isGroup);
  const setShape = (shape) => setFilter({ ...filter, shape });
  const activeLabels = [filter.shape && (activeGroup ? activeGroup.label : shapeLabel(filter.shape)), MOODS.find((m) => m.key === filter.mood)?.label, query && `「${query}」`].filter(Boolean);

  return html`
    <${BrandIntro} />
    <${HeroAds} onPick=${(shapes) => pick({ shape: shapes.length > 1 ? shapes : shapes[0] })} />

    <section class="steps" aria-label="購買流程">
      <div class="container steps-inner">
        <div class="step"><span class="step-num chip-pink">1</span><span><strong>挑一個風格</strong><span>依甲型或風格快速篩選</span></span></div>
        <div class="step"><span class="step-num chip-lav">2</span><span><strong>選你的尺寸</strong><span>XS／S／M／L，不確定看指南</span></span></div>
        <div class="step"><span class="step-num chip-mint">3</span><span><strong>貼上就出門</strong><span>超商取貨付款或信用卡付款</span></span></div>
      </div>
    </section>

    <section id="shapes" class="container section filter-section">
      <div class="filter-panel">
        <div class="filter-row">
          <span class="filter-label">甲型</span>
          <div class="filter-chips">
            <button class="chip chip-white" aria-pressed=${!filter.shape} onClick=${() => setShape('')}>全部</button>
            ${SHAPE_GROUPS.map((g) => html`
              <button class=${`chip ${g.chip}`} aria-pressed=${openGroup === g} onClick=${() => setShape(isGroup(g) ? '' : g.shapes)}>${g.label} ${g.shapes.reduce((n, x) => n + shapeCount(x), 0)}</button>`)}
          </div>
        </div>
        ${openGroup && html`
          <div class="filter-row filter-sub">
            <span class="filter-label muted">${openGroup.note}</span>
            <div class="filter-chips">
              ${openGroup.shapes.filter((s) => shapeCount(s) > 0).map((s) => html`
                <button class=${`chip chip-sm ${openGroup.chip}`} aria-pressed=${filter.shape === s} onClick=${() => setShape(filter.shape === s ? openGroup.shapes : s)}>${s} ${shapeCount(s)}</button>`)}
            </div>
          </div>`}
        <div class="filter-row">
          <span class="filter-label">風格</span>
          <div class="filter-chips">
            <button class="chip chip-white" aria-pressed=${!filter.mood} onClick=${() => setFilter({ ...filter, mood: '' })}>全部</button>
            ${MOODS.map((m) => html`<button class=${`chip ${m.chip}`} title=${m.hint} aria-pressed=${filter.mood === m.key} onClick=${() => setFilter({ ...filter, mood: filter.mood === m.key ? '' : m.key })}>${m.label}</button>`)}
          </div>
        </div>
      </div>
    </section>

    <section id="shop" class="container section">
      <div class="section-head">
        <div><div class="script">${filter.sort === 'new' ? 'New this week' : 'Our picks'}</div><h2>${activeLabels.length ? '挑選結果' : filter.sort === 'new' ? '最新上架' : '精選款式'}</h2></div>
        <span class="muted">${sorted.length} 款</span>
      </div>
      <div class="toolbar">
        <div class="active-filters">
          ${activeLabels.map((l) => html`<span class="chip chip-pink">${l}</span>`)}
          ${activeLabels.length > 0 && html`<button class="link-btn" onClick=${() => setFilter({ sort: filter.sort })}>清除篩選</button>`}
        </div>
        <span style="flex:1"></span>
        <label class="sr-only" for="sort">排序</label>
        <select id="sort" value=${filter.sort || ''} onChange=${(e) => setFilter({ ...filter, sort: e.target.value })}>
          <option value="">推薦</option><option value="new">最新上架</option><option value="price-asc">價格低到高</option><option value="price-desc">價格高到低</option>
        </select>
      </div>
      ${loading
        ? html`<div class="empty">載入中…</div>`
        : sorted.length === 0
          ? html`<div class="empty">沒有符合的款式，換個條件試試看</div>`
          : html`<div class="grid">${sorted.slice(0, visible).map((p) => html`<${Card} product=${p} isNew=${newIds.has(p.docId)} />`)}</div>`}
      ${sorted.length > visible && html`<div class="more"><button class="btn btn-ghost" onClick=${() => setVisible(visible + 24)}>看更多款式</button></div>`}
    </section>

    <section id="size" class="container">
      <div class="size-guide">
        <div>
          <h2>不知道自己的尺寸？</h2>
          <p style="margin:0;color:#4A3050">最多人選 <strong>S</strong>，大約 7～8 成的人都適合。右邊是 S 每根手指的寬度，用軟尺或紙條量指甲最寬處，差不多就選 S；偏大或偏小再看完整尺寸表。</p>
          <a href="#/guide" style="display:inline-block;margin-top:8px">完整尺寸表與測量方式 →</a>
        </div>
        <div class="size-cells size-cells-5" aria-label="S 尺寸（mm）">
          ${GUIDE_PAGE.fingers.map((f, i) => html`<div class="size-cell"><span class="muted" style="font-size:13px">${f}</span><strong>${GUIDE_PAGE.table.S[i]}</strong><span class="muted" style="font-size:12px">mm</span></div>`)}
        </div>
      </div>
    </section>`;
}

// 首頁最上方的品牌主張，文字在 config.js 的 SITE.brand
function BrandIntro() {
  const b = SITE.brand;
  return html`
    <section class="brand-intro container">
      <div class="script">${SITE.tagline}</div>
      <h1>${b.headline.split('，').map((t, i, a) => html`<span>${t}${i < a.length - 1 ? '，' : ''}</span>`)}</h1>
      <p class="brand-intro-sub">${b.sub.split('・').map((t, i, a) => html`<span>${t}${i < a.length - 1 ? '・' : ''}</span>`)}</p>
      <div class="trust brand-intro-points">${b.points.map((t) => html`<span>${t}</span>`)}</div>
    </section>`;
}

// 首頁輪播廣告：中間那張輕輕漂浮，兩側的斜放在後面，每 5 秒自動換下一張
function HeroAds({ onPick }) {
  const n = HERO_ADS.length;
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const touch = useRef(null);
  const step = (d) => setActive((a) => (a + d + n) % n);
  useEffect(() => {
    if (paused || n < 2) return;
    const t = setInterval(() => { if (!document.hidden) step(1); }, 5000);
    return () => clearInterval(t);
  }, [paused, n]);
  const onTouchEnd = (e) => {
    const x = touch.current;
    touch.current = null;
    if (x === null) return;
    const dx = e.changedTouches[0].clientX - x;
    if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
  };
  return html`
    <section class="hero-ads" aria-roledescription="輪播" aria-label="精選甲型"
      onMouseEnter=${() => setPaused(true)} onMouseLeave=${() => setPaused(false)}
      onFocusIn=${() => setPaused(true)} onFocusOut=${() => setPaused(false)}
      onTouchStart=${(e) => { touch.current = e.touches[0].clientX; }} onTouchEnd=${onTouchEnd}>
      <div class="ads-stage">
        ${HERO_ADS.map((ad, i) => {
          // 和目前這張的距離：0 是中間，-1／1 是左右兩側，其他藏在後面
          let d = (i - active + n) % n;
          if (d > n / 2) d -= n;
          const pos = d === 0 ? 'on' : d === -1 ? 'prev' : d === 1 ? 'next' : 'off';
          const label = `看${shapeLabel(ad.shapes)}款式`;
          return html`
            <button type="button" class=${`ad ad-${pos}`} aria-label=${label} aria-hidden=${pos === 'off'} tabindex=${pos === 'on' ? 0 : -1}
              onClick=${() => (pos === 'on' ? onPick(ad.shapes) : setActive(i))}>
              <span class="ad-float">
                <img src=${`${ad.img}.webp`} srcset=${`${ad.img}-s.webp 720w, ${ad.img}.webp 1200w`} sizes="(max-width: 720px) 90vw, 760px"
                  alt=${label} width="1200" height="800" loading=${i === 0 ? 'eager' : 'lazy'} />
              </span>
            </button>`;
        })}
      </div>
      <div class="ads-nav">
        <button type="button" class="ads-arrow" aria-label="上一張" onClick=${() => step(-1)}>‹</button>
        <div class="ads-dots">
          ${HERO_ADS.map((ad, i) => html`<button type="button" aria-label=${`第 ${i + 1} 張：${shapeLabel(ad.shapes)}`} aria-current=${i === active} onClick=${() => setActive(i)}></button>`)}
        </div>
        <button type="button" class="ads-arrow" aria-label="下一張" onClick=${() => step(1)}>›</button>
      </div>
    </section>`;
}

// 開幕件數優惠（2 副 500、3 副以上每副 200）；config.js 沒設 pairPrice 就不顯示卡片小標與湊單提示
const dealSale = () => (SITE.openingSale?.pairPrice && SITE.openingSale?.bulkPrice ? SITE.openingSale : null);

function Card({ product: p, isNew }) {
  const stock = totalStock(p);
  const sale = dealSale();
  return html`
    <a class="card" href=${`#/p/${p.docId}`}>
      <div class="arch">
        <${Photo} product=${p} />
        ${stock === 0 ? html`<span class="tag soldout">售完</span>` : stock === 1 ? html`<span class="tag">最後 1 件</span>` : isNew && html`<span class="tag">NEW</span>`}
        ${sale && stock > 0 && html`<span class="deal-ribbon">任選 2 副 $${sale.pairPrice}</span>`}
      </div>
      <div class="card-body">
        <span class="card-shape">${p.shape}</span>
        <span class="card-name">${p.name}</span>
        <span class="price-line"><span class="price">${money(p.price)}</span>${sale && stock > 0 && html`<span class="deal-chip">3 副起每副 $${sale.bulkPrice}</span>`}</span>
      </div>
    </a>`;
}

// ---------- 底部湊單提示：依購物車裡的穿戴甲副數（不含果凍膠）提醒再買幾副更划算 ----------
// 只是提示，實際金額以結帳時伺服器計算為準
function DealBar({ cart, onOpen }) {
  const sale = dealSale();
  if (!sale) return null;
  const prices = [];
  cart.filter((l) => !isGlue(l)).forEach((l) => { for (let i = 0; i < l.qty; i++) prices.push(Number(l.price) || 0); });
  const n = prices.length;
  const sum = prices.reduce((a, b) => a + b, 0);
  const dealTotal = n < 2 ? sum : Math.min(sum, n === 2 ? sale.pairPrice : n * sale.bulkPrice);
  const saved = sum - dealTotal;
  const free = sale.freeShipping ? '全館免運' : '';
  let main; let sub;
  if (n === 0) {
    main = html`${free}${free && '　'}<b>任選 2 副 $${sale.pairPrice}</b>`;
    sub = `3 副以上每副只要 $${sale.bulkPrice}，3 副 $${sale.bulkPrice * 3}`;
  } else if (n === 1) {
    main = html`已選 1 副，<b>再挑 1 副，2 副只要 $${sale.pairPrice}</b>`;
    sub = [`3 副以上每副 $${sale.bulkPrice}`, free].filter(Boolean).join('・');
  } else {
    main = html`已選 ${n} 副，活動價 <b>${money(dealTotal)}</b>${saved > 0 ? `（省 ${money(saved)}）` : ''}`;
    sub = n === 2 ? `再加 1 副只多 $${sale.bulkPrice * 3 - sale.pairPrice}，3 副只要 $${sale.bulkPrice * 3}` : [`每多 1 副只要 $${sale.bulkPrice}`, free].filter(Boolean).join('・');
  }
  const meter = html`<span class="deal-meter" aria-hidden="true">${[0, 1, 2].map((i) => html`<i class=${i < n ? 'on' : ''}></i>`)}</span>`;
  const body = html`${meter}<span class="deal-text"><span>${main}</span><small>${sub}</small></span>${n > 0 && html`<span class="deal-go">看購物車</span>`}`;
  return html`
    <div class="deal-bar-space" aria-hidden="true"></div>
    <div class="deal-bar-wrap">
      ${n > 0
        ? html`<button type="button" class="deal-bar" onClick=${onOpen} aria-label="開幕優惠提示，打開購物車">${body}</button>`
        : html`<div class="deal-bar" role="note">${body}</div>`}
    </div>`;
}

// ---------- 果凍膠 ----------
// 款式頁與結帳頁的加購提醒；建檔系統還沒有果凍膠商品時不顯示
function GlueOffer({ glue, cart, addToCart }) {
  if (!glue || glue.status === 'N') return null;
  const inCart = (key) => cart.some((l) => l.id === glue.docId && l.size === key);
  const sizes = GLUE_PAGE.sizes.filter((s) => glueStock(glue, s.key) > 0);
  return html`
    <div class="glue-offer">
      <div class="glue-offer-text">
        <strong>💎 ${GLUE_PAGE.offerTitle}</strong>
        <span>${GLUE_PAGE.offerText}</span>
        <a href="#/glue">了解果凍膠（一般甲面選大碼，XS 或甲面偏瘦小選小碼）→</a>
        <small class="muted">${GLUE_PAGE.bundleNote}</small>
      </div>
      <div class="glue-offer-buy">
        <span class="price">${money(glue.price)}</span>
        ${sizes.length ? sizes.map((s) => inCart(s.key)
          ? html`<span class="glue-added">✓ ${s.label}已加入</span>`
          : html`<button type="button" class="btn btn-ghost" onClick=${() => addToCart(glue, s.key, 1)}>加購${s.label}</button>`)
          : html`<span class="muted" style="font-size:13px">補貨中</span>`}
      </div>
    </div>`;
}

function GluePage({ glue, cart, addToCart }) {
  const g = GLUE_PAGE;
  useEffect(() => window.scrollTo(0, 0), []);
  const onSale = glue && glue.status !== 'N';
  const firstInStock = g.sizes.find((s) => glueStock(glue, s.key) > 0) || g.sizes[0];
  const [sizeKey, setSizeKey] = useState(firstInStock.key);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState('');
  const sel = g.sizes.find((s) => s.key === sizeKey) || g.sizes[0];
  const stock = glueStock(glue, sel.key);
  return html`
    <section class="container section glue-page">
      <div class="glue-product">
        <div class="glue-gallery">
          <img src=${sel.img} alt=${`果凍膠${sel.label}`} />
          <div class="glue-thumbs">
            ${g.sizes.map((s) => html`<button type="button" class=${s.key === sel.key ? 'on' : ''} onClick=${() => { setSizeKey(s.key); setQty(1); }} aria-label=${s.label}><img src=${s.img} alt="" /></button>`)}
          </div>
        </div>
        <div class="glue-hero">
          <div class="script">${g.script}</div>
          <h1 class="serif">${g.title}</h1>
          <p class="glue-sub">${g.subtitle}</p>
          <div class="glue-price"><span class="price" style="font-size:28px">${money(onSale ? glue.price : g.price)}</span><span class="muted">／包（${g.packNote}）</span></div>
          <div class="glue-size-pick" role="radiogroup" aria-label="尺寸">
            ${g.sizes.map((s) => {
              const out = onSale && glueStock(glue, s.key) <= 0;
              return html`<button type="button" role="radio" aria-checked=${s.key === sel.key} class=${`glue-size-btn${s.key === sel.key ? ' on' : ''}${out ? ' out' : ''}`} onClick=${() => { setSizeKey(s.key); setQty(1); }}>${s.label}${s.badge && !out ? html`<small class="glue-badge">${s.badge}</small>` : ''}${out ? '（補貨中）' : ''}</button>`;
            })}
          </div>
          <p class="glue-size-note">${sel.note}</p>
          ${onSale ? html`
            <div class="glue-buy">
              ${stock > 0 ? html`
                <div class="qty" aria-label="數量">
                  <button type="button" onClick=${() => setQty(Math.max(1, qty - 1))} aria-label="減少">−</button>
                  <span>${qty}</span>
                  <button type="button" onClick=${() => setQty(Math.min(stock, qty + 1))} aria-label="增加">＋</button>
                </div>
                <button class="btn btn-primary" onClick=${() => { addToCart(glue, sel.key, qty); setAdded(sel.label); }}>加入購物車</button>`
                : html`<span class="muted">${sel.label}目前補貨中</span>`}
            </div>
            ${added && html`<div class="notice notice-mint" role="status">${added}已加入購物車　<a href="#/checkout">前往結帳 →</a></div>`}`
            : html`<div class="notice notice-pink">即將上架，想先購買歡迎來信 <a href=${`mailto:${SITE.contactEmail}`}>${SITE.contactEmail}</a></div>`}
          <p class="muted" style="font-size:13px">${g.bundleNote}</p>
        </div>
      </div>
      <div class="glue-features">
        ${g.features.map((f) => html`<div class="glue-feature"><span class="glue-icon">${f.icon}</span><strong>${f.title}</strong></div>`)}
      </div>

      <h2 class="glue-title">${g.highlightsTitle}</h2>
      ${g.highlights.map(([t, d]) => html`<div class="glue-box"><h3>♥ ${t}</h3><p>${d}</p></div>`)}

      <div class="glue-steps-wrap">
        <h2 class="glue-title">${g.stepsTitle}</h2>
        <ol class="guide-steps">
          ${g.steps.map((t, i) => html`<li><span class="guide-num">${i + 1}</span><div><span>${t}</span></div></li>`)}
        </ol>
      </div>

      <h2 class="glue-title">${g.specsTitle}</h2>
      <table class="glue-specs">
        ${g.specs.map(([k, v]) => html`<tr><th>${k}</th><td>${v}</td></tr>`)}
      </table>

      <p class="glue-footer">${g.footer.map((t) => html`<span>${t}</span>`)}</p>
      <div style="text-align:center;margin-top:20px"><a class="btn btn-ghost" href="#/" onClick=${(e) => { e.preventDefault(); scrollToId('shop'); }}>去挑選穿戴甲</a></div>
    </section>`;
}

function GuidePage() {
  const g = GUIDE_PAGE;
  // #/guide/table（商品頁「尺寸怎麼量？」）直接捲到尺寸參考表
  useEffect(() => {
    const el = location.hash.startsWith('#/guide/table') && document.getElementById('size-table');
    // 扣掉固定在上方的選單高度（手機版選單較高），標題才不會被蓋住
    const top = el ? el.getBoundingClientRect().top + window.scrollY - (document.querySelector('.header')?.offsetHeight || 0) - 12 : 0;
    window.scrollTo(0, top);
  }, []);
  return html`
    <section class="container section guide-page">
      <div class="section-head"><div><div class="script">${g.script}</div><h2>${g.title}</h2></div></div>
      <p>${g.intro}</p>

      <h3 class="guide-title">${g.measureTitle}</h3>
      <div class="guide-methods">
        ${g.methods.map(([t, d]) => html`<div class="guide-method"><strong>${t}</strong><span>${d}</span></div>`)}
      </div>

      <h3 class="guide-title" id="size-table">${g.tableTitle}</h3>
      <div class="guide-table-wrap">
        <table class="guide-table">
          <thead><tr><th>尺寸</th>${g.fingers.map((f) => html`<th>${f}</th>`)}</tr></thead>
          <tbody>
            ${SIZES.map((s) => html`<tr><th>${s}${g.sizeNotes[s] && html`<small>${g.sizeNotes[s]}</small>`}</th>${(g.table[s] || []).map((n) => html`<td>${n}</td>`)}</tr>`)}
          </tbody>
        </table>
      </div>
      <div class="notice notice-pink" style="margin-top:14px">⚠️ <strong>重要提醒：</strong>${g.warning}</div>

      <h3 class="guide-title">${g.kitTitle}</h3>
      <p>${g.kitText}</p>
      <img class="guide-kit" src=${g.kitImg} alt=${g.kitAlt} loading="lazy" width="800" height="800" />

      <h3 class="guide-title">${g.stepsTitle}</h3>
      <ol class="guide-steps">
        ${g.steps.map(([t, d], i) => html`<li><span class="guide-num">${i + 1}</span><div><strong>${t}</strong><span>${d}</span></div></li>`)}
      </ol>
      <div style="text-align:center;margin-top:28px"><a class="btn btn-primary" href="#/" onClick=${(e) => { e.preventDefault(); scrollToId('shop'); }}>量好了，去挑款式</a></div>
    </section>`;
}

// ---------- 商品頁 ----------
function ProductPage({ id, products, loading, addToCart, glue, cart }) {
  const p = products.find((x) => x.docId === id);
  // 展示影片排在第一個，進商品頁就先播（後台照片順序不變，第一張照片仍是列表封面）
  const allMedia = (p?.media || []).filter((m) => m.url);
  const media = [...allMedia.filter((m) => m.type === 'video'), ...allMedia.filter((m) => m.type !== 'video')];
  const firstOpen = SIZES.find((s) => Number(p?.stock?.[s]) > 0) || '';
  const [size, setSize] = useState(firstOpen);
  const [qty, setQty] = useState(1);
  const [photo, setPhoto] = useState(0);
  const [added, setAdded] = useState(false);
  useEffect(() => { setSize(firstOpen); setQty(1); setPhoto(0); setAdded(false); }, [id, firstOpen]);
  // 從清單點進來時畫面會停在原本捲動的位置（看到的是下方推薦款），所以先捲回頂端看商品資訊
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [id]);
  useEffect(() => { if (p) trackViewItem(p); }, [id, Boolean(p)]);

  if (loading) return html`<div class="container section"><div class="empty">載入中…</div></div>`;
  if (!p || p.status === 'N') return html`<div class="container section"><div class="empty">找不到這個款式，可能已經下架。<br /><a href="#/">回到首頁</a></div></div>`;

  const max = Number(p.stock?.[size] || 0);
  const current = media[photo];
  const related = products.filter((x) => x.docId !== p.docId && x.status !== 'N' && x.shape === p.shape && !isGlue(x) && totalStock(x) > 0).slice(0, 4);
  const tags = String(p.hashtags || '').split('#').map((t) => t.trim()).filter(Boolean).slice(0, 5);

  return html`
    <div class="container">
      <nav class="breadcrumb" aria-label="麵包屑"><a href="#/">首頁</a><span>/</span><span>${p.shape}</span><span>/</span><span>${p.name}</span></nav>
      <section class="product">
        <div class="gallery">
          <div class="framed">
            <div class="photo">
              ${current ? (current.type === 'video'
                ? html`<video key=${current.url} src=${current.url} poster=${firstImage(p)} autoplay muted loop playsinline aria-label=${`${p.name} 展示影片`}></video>`
                : html`<img src=${current.url} alt=${p.name} />`) : html`<div class="placeholder"><${NailIcon} size=${64} /></div>`}
            </div>
            <img class="frame" src="img/frame.webp" alt="" />
          </div>
          ${media.length > 1 && html`
            <div class="thumbs">
              ${media.slice(0, 10).map((m, i) => html`
                <button class="thumb" aria-pressed=${photo === i} aria-label=${`第 ${i + 1} 張`} onClick=${() => setPhoto(i)}>
                  ${m.type === 'video' ? html`<span class="thumb-video"><video src=${m.url} muted playsinline preload="metadata"></video><span aria-hidden="true">▶</span></span>` : html`<img src=${m.url} alt="" />`}
                </button>`)}
            </div>`}
        </div>
        <div class="info">
          <div class="chips">
            <span class="chip chip-sky">${p.shape}</span>
            ${moodsOf(p).slice(0, 2).map((k) => { const m = MOODS.find((x) => x.key === k); return html`<span class=${`chip ${m.chip}`}>${m.label}</span>`; })}
          </div>
          <h1>${p.name}</h1>
          <div class="price" style="font-size:30px">${money(p.price)}</div>
          ${p.description && html`<p style="margin:0;font-size:16px;line-height:1.9;color:#4A3050">${p.description}</p>`}
          ${tags.length > 0 && html`<div class="muted" style="font-size:14px">${tags.map((t) => `#${t}`).join('　')}</div>`}

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <strong>選擇尺寸</strong>
              <button class="link-btn" onClick=${() => { location.hash = '/guide/table'; }}>尺寸怎麼量？</button>
            </div>
            <div class="sizes" role="group" aria-label="尺寸">
              ${SIZES.map((s) => {
                const n = Number(p.stock?.[s] || 0);
                return html`<button class="size-btn" disabled=${n === 0} aria-pressed=${size === s} onClick=${() => { setSize(s); setQty(1); setAdded(false); }}>
                  <strong>${s}</strong><span>${n === 0 ? '售完' : n <= LOW_STOCK ? '快沒囉' : '有庫存'}</span></button>`;
              })}
            </div>
          </div>

          ${totalStock(p) === 0
            ? html`<div class="notice notice-peach">這款目前全部售完。想要補貨通知，歡迎來信 <a href=${`mailto:${SITE.contactEmail}?subject=${encodeURIComponent(`補貨通知：${p.name}`)}`}>${SITE.contactEmail}</a></div>`
            : html`
              <div class="chips" style="align-items:center">
                <div class="qty">
                  <button aria-label="減少數量" onClick=${() => setQty(Math.max(1, qty - 1))}>−</button>
                  <span aria-live="polite">${qty}</span>
                  <button aria-label="增加數量" onClick=${() => setQty(Math.min(max, qty + 1))}>+</button>
                </div>
                <button class="btn btn-primary" style="flex:1 1 200px" disabled=${!size}
                  onClick=${() => { addToCart(p, size, qty); setAdded(true); }}>加入購物車</button>
              </div>`}
          ${added && html`<div class="notice notice-mint" role="status">已加入購物車：${p.name} ${size} × ${qty}　<a href="#/checkout">前往結帳 →</a></div>`}

          ${!isGlue(p) && html`<${GlueOffer} glue=${glue} cart=${cart} addToCart=${addToCart} />`}

          <div class="perks"><span>信用卡安全付款</span><span>超商取貨</span><a href="#/guide">購買前需知</a></div>
        </div>
      </section>

      ${related.length > 0 && html`
        <section class="section">
          <div class="section-head"><h2>同樣是${p.shape}的你，也會喜歡</h2></div>
          <div class="grid">${related.map((x) => html`<${Card} product=${x} />`)}</div>
        </section>`}
    </div>`;
}

// ---------- 購物車與試算 ----------
function useQuote(cart, promoCode) {
  const [state, setState] = useState({ loading: false, totals: null, error: '', promoInvalid: false });
  useEffect(() => {
    if (!cart.length) { setState({ loading: false, totals: null, error: '', promoInvalid: false }); return; }
    setState((s) => ({ ...s, loading: true }));
    const t = setTimeout(async () => {
      try {
        const res = await postJson('/api/quote', { items: cart.map((l) => ({ id: l.id, size: l.size, quantity: l.qty })), promoCode });
        const data = await res.json();
        if (!res.ok) setState({ loading: false, totals: null, error: data.error || '無法計算金額', promoInvalid: false });
        else setState({ loading: false, totals: data.totals, error: '', promoInvalid: data.promoInvalid });
      } catch (e) {
        setState({ loading: false, totals: null, error: '網路連線不穩，請稍後再試', promoInvalid: false });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [JSON.stringify(cart.map((l) => [l.id, l.size, l.qty])), promoCode]);
  return state;
}

function Summary({ cart, quote }) {
  const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0);
  const t = quote.totals;
  return html`
    <div style="display:flex;flex-direction:column;gap:6px">
      <div class="sum-row"><span>商品小計</span><span>${money(t?.subtotal ?? subtotal)}</span></div>
      ${t?.eventDiscount > 0 && html`<div class="sum-row"><span>任選 4 件 NT$1,000</span><span>−${money(t.eventDiscount)}</span></div>`}
      ${t?.saleDiscount > 0 && html`<div class="sum-row"><span>${t.sale?.name}</span><span>−${money(t.saleDiscount)}</span></div>`}
      ${t?.promoDiscount > 0 && html`<div class="sum-row"><span>${t.promo?.name}</span><span>−${money(t.promoDiscount)}</span></div>`}
      <div class="sum-row"><span>運費</span><span>${t ? (t.shippingFee ? money(t.shippingFee) : '免運') : '—'}</span></div>
      <div class="sum-total"><span>結帳金額</span><span class="price">${quote.loading ? '計算中…' : t ? money(t.total) : '—'}</span></div>
      ${quote.error && html`<div class="notice notice-peach">${quote.error}</div>`}
    </div>`;
}

function CartDrawer({ cart, setCart, onClose, promo, setPromo, quote }) {
  const [code, setCode] = useState(promo);
  const update = (i, qty) => setCart(cart.map((l, j) => (j === i ? { ...l, qty } : l)).filter((l) => l.qty > 0));
  return html`
    <div class="overlay" onClick=${onClose}></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="購物車">
      <div class="drawer-head"><h2>購物車</h2><button class="icon-btn" aria-label="關閉" onClick=${onClose}>×</button></div>
      <div class="drawer-body">
        ${cart.length === 0 && html`<div class="empty">購物車是空的<br /><button class="link-btn" onClick=${onClose}>去逛逛</button></div>`}
        ${cart.map((l, i) => html`
          <div class="line">
            <div class="thumbnail">${l.image ? html`<img src=${l.image} alt="" />` : html`<div class="placeholder"><${NailIcon} size=${24} /></div>`}</div>
            <div class="line-main">
              <strong>${l.name}</strong>
              <span class="muted" style="font-size:13px">${isGlue(l) ? `加購・${sizeLabel(l)}` : `尺寸 ${l.size}`}</span>
              <div class="line-row">
                <div class="mini-qty">
                  <button aria-label="減少" onClick=${() => update(i, l.qty - 1)}>−</button><span style="width:24px;text-align:center">${l.qty}</span><button aria-label="增加" onClick=${() => update(i, Math.min(20, l.qty + 1))}>+</button>
                </div>
                <strong>${money(l.price * l.qty)}</strong>
              </div>
              <button class="link-btn" style="align-self:flex-start" onClick=${() => update(i, 0)}>移除</button>
            </div>
          </div>`)}
      </div>
      ${cart.length > 0 && html`
        <div class="drawer-foot">
          ${(!SITE.openingSale || SITE.openingSale.allowPromoCodes) && html`<form class="promo" onSubmit=${(e) => { e.preventDefault(); setPromo(code.trim()); }}>
            <label class="sr-only" for="promo">優惠碼</label>
            <input id="promo" class="search" style="width:auto;flex:1;max-width:none" placeholder="優惠碼" value=${code} onInput=${(e) => setCode(e.target.value)} />
            <button class="text-btn" type="submit">套用</button>
          </form>`}
          ${quote.promoInvalid && html`<div class="notice notice-peach">優惠碼無效或已過期</div>`}
          <${Summary} cart=${cart} quote=${quote} />
          <button class="btn btn-primary" disabled=${!!quote.error} onClick=${() => { onClose(); go('/checkout'); }}>前往結帳</button>
        </div>`}
    </aside>`;
}

// ---------- 結帳 ----------
function Checkout({ cart, user, quote, promo, glue, addToCart }) {
  const [form, setForm] = useState({ name: user?.displayName || '', phone: '', email: user?.email || '' });
  const [method, setMethod] = useState('UNIMARTC2C');
  const [payment, setPayment] = useState('online');
  const [store, setStore] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== location.origin || event.data?.type !== 'ECPAY_MAP_RESULT') return;
      setStore({ id: event.data.storeId, name: event.data.storeName, address: event.data.storeAddress, subType: event.data.subType });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // 進結帳頁記一次（等金額算好再記，才是實際要付的金額）
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || !cart.length || quote.loading || !quote.totals) return;
    checkoutTracked.current = true;
    trackBeginCheckout(cart, quote.totals.total);
  }, [cart.length, quote.loading, quote.totals]);

  if (!cart.length) return html`<div class="container section"><div class="empty">購物車是空的。<br /><a href="#/">去挑選款式</a></div></div>`;

  const storeOk = store && store.subType === method;
  // 取貨付款需要登入（伺服器也會檢查），防止假單佔住庫存
  const codNeedsLogin = payment === 'cod' && !user;
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (codNeedsLogin) return setError('超商取貨付款請先登入');
    if (!storeOk) return setError('請先選擇取貨門市');
    if (!validPickupName(form.name)) return setError('姓名請填證件上的姓名：中文 2～5 字，或英文 4～10 個字母');
    setBusy(true);
    trackAddPaymentInfo(cart, quote.totals?.total, payment === 'cod' ? '超商取貨付款' : '信用卡');
    try {
      const res = await postJson('/api/checkout', {
        items: cart.map((l) => ({ id: l.id, size: l.size, quantity: l.qty })),
        promoCode: promo, name: form.name, phone: form.phone,
        store,
        paymentMethod: payment,
        // 目前不在結帳頁選發票；之後開啟電子發票時，預設開立雲端發票
        invoice: { type: 'cloud', email: form.email },
      }, true);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || (!data.action && !data.cod)) throw new Error(data.error || '結帳失敗，請稍後再試');
      // 取貨付款：訂單已成立，不用到綠界付款頁
      if (data.cod) return location.assign(`${location.pathname}?order=cod&no=${encodeURIComponent(data.orderNo)}`);
      submitForm(data.action, data.fields);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const methods = [['UNIMARTC2C', '7-ELEVEN 取貨'], ['FAMIC2C', '全家 取貨']];

  return html`
    <form class="container checkout" onSubmit=${submit}>
      <div class="checkout-main">
        <h1 class="serif" style="margin:0;font-size:32px">結帳</h1>
        ${isInAppBrowser() && html`<div class="notice notice-peach">你正在 LINE／Facebook／Instagram 的內建瀏覽器中，信用卡付款可能會失敗。請點右上角「⋯」選擇「用預設瀏覽器開啟」後再結帳。</div>`}

        <${GlueOffer} glue=${glue} cart=${cart} addToCart=${addToCart} />

        <section class="panel">
          <h2>收件人</h2>
          <div class="fields">
            <label class="field">姓名（取貨核對用）<input required maxlength="20" autocomplete="name" value=${form.name} onInput=${set('name')} /><small>${form.name && !validPickupName(form.name) ? html`<span style="color:#B42318">請填證件上的姓名：中文 2～5 字，或英文 4～10 個字母</span>` : '請填證件上的姓名，取貨時店員會核對'}</small></label>
            <label class="field">手機號碼<input required type="tel" inputmode="numeric" pattern="09[0-9]{8}" placeholder="0912345678" autocomplete="tel" value=${form.phone} onInput=${set('phone')} /><small>09 開頭 10 碼，取貨通知用</small></label>
            <label class="field">Email（選填）<input type="email" autocomplete="email" value=${form.email} onInput=${set('email')} /><small>方便我們聯絡你</small></label>
          </div>
        </section>

        <section class="panel">
          <h2>配送方式</h2>
          <div class="options">
            ${methods.map(([k, l]) => html`<button type="button" class="option" aria-pressed=${method === k} onClick=${() => setMethod(k)}><strong>${l}</strong><span>${quote.totals?.shippingFee === 0 ? '本單免運' : `運費 ${money(SITE.shippingFee)}`}</span></button>`)}
          </div>
          <div class="store-picked">
            <button type="button" class="btn btn-ghost" onClick=${() => window.open(`/api/ecpay/map?type=${method}`, 'ecpayMap', 'width=1000,height=700')}>${store && store.subType === method ? '重新選擇門市' : '開啟地圖選擇門市'}</button>
            ${store && store.subType === method && html`<div class="notice notice-mint" style="margin-top:10px">已選擇：${store.name}（${store.address}）</div>`}
          </div>
        </section>

        <section class="panel">
          <h2>付款方式</h2>
          <div class="options">
            <button type="button" class="option" aria-pressed=${payment === 'online'} onClick=${() => setPayment('online')}><strong>信用卡付款</strong><span>僅限信用卡，一次付清</span></button>
            <button type="button" class="option" aria-pressed=${payment === 'cod'} onClick=${() => setPayment('cod')}><strong>超商取貨付款</strong><span>到門市取貨時再付款（需登入）</span></button>
          </div>
          ${codNeedsLogin && html`<div class="notice notice-peach" style="margin-top:12px">
            <p style="margin:0 0 10px">超商取貨付款需要先登入會員，每支手機最多 2 筆尚未取貨的訂單。不想登入可以選「線上付款」。</p>
            <${LoginButtons} next="#/checkout" />
          </div>`}
        </section>
      </div>

      <aside class="checkout-side panel">
        <h2>訂單摘要</h2>
        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px">
          ${cart.map((l) => html`<div class="sum-row"><span>${l.name} ${sizeLabel(l)} × ${l.qty}</span><span>${money(l.price * l.qty)}</span></div>`)}
        </div>
        <${Summary} cart=${cart} quote=${quote} />
        ${error && html`<div class="notice notice-pink" role="alert" style="margin-top:12px">${error}</div>`}
        <button class="btn btn-primary" type="submit" style="width:100%;margin-top:16px" disabled=${busy || !!quote.error || quote.loading || codNeedsLogin}>${payment === 'cod' ? (busy ? '送出訂單中…' : '送出訂單（取貨付款）') : (busy ? '前往付款頁…' : '前往信用卡付款')}</button>
        <p class="muted" style="font-size:12px;text-align:center;margin:8px 0 0">送出訂單即表示你同意本店的<a href="#/returns" target="_blank">退換貨政策</a></p>
        <p class="muted" style="font-size:12px;margin:10px 0 0">${payment === 'cod' ? '包裹到店後會有簡訊通知，請在期限內到門市付款取貨。' : '將前往安全的信用卡付款頁，本站不會儲存信用卡資料。'}${!user ? ' 登入後下單可在「我的訂單」查看進度。' : ''}</p>
      </aside>
    </form>`;
}

// ---------- 我的訂單 ----------
function Orders({ user, banner }) {
  const [orders, setOrders] = useState(null);
  useEffect(() => {
    if (!user) return;
    return watchMyOrders(user.uid, setOrders, () => setOrders([]));
  }, [user?.uid]);

  return html`
    <div class="container section" style="max-width:860px">
      <h1 class="serif" style="margin:0 0 20px;font-size:32px">我的訂單</h1>
      ${banner && html`<div class="notice notice-mint" style="margin-bottom:16px">${banner}</div>`}
      <div class="notice notice-peach" style="margin-bottom:16px;font-size:13px">${SITE.antiFraud}</div>
      ${!user
        ? html`<div class="empty">登入後可以查看訂單進度。<br /><br /><div style="max-width:280px;margin:0 auto"><${LoginButtons} next="#/orders" /></div><br />沒有登入就下單的話，訂單狀態請來信 ${SITE.contactEmail} 詢問。</div>`
        : orders === null ? html`<div class="empty">載入中…</div>`
        : orders.length === 0 ? html`<div class="empty">還沒有訂單，<a href="#/">去逛逛</a></div>`
        : html`<div style="display:flex;flex-direction:column;gap:16px">${orders.map((o) => {
            const cod = o.payment?.paymentType === 'COD';
            const [label, chip] = cod && o.status === 'paid' ? ['準備出貨（取貨付款）', 'chip-sky'] : ORDER_STATUS[o.status] || [o.status, 'chip-white'];
            return html`
              <article class="order-card">
                <div class="line-row">
                  <span><strong>${o.merchantTradeNo}</strong><span class="muted" style="display:block;font-size:13px">${new Date(o.createdAt).toLocaleString('zh-TW')}</span></span>
                  <span class=${`status ${chip}`}>${label}</span>
                </div>
                ${(o.items || []).map((i) => html`<div class="sum-row"><span>${i.name} ${i.size} × ${i.quantity}</span><span>${money(i.price * i.quantity)}</span></div>`)}
                ${o.status === 'awaiting_payment' && o.paymentInfo && html`<div class="notice notice-peach">
                  ${o.paymentInfo.vAccount && html`<div>ATM 轉帳：銀行代碼 ${o.paymentInfo.bankCode}，帳號 ${o.paymentInfo.vAccount}</div>`}
                  ${o.paymentInfo.paymentNo && html`<div>超商繳費代碼：${o.paymentInfo.paymentNo}</div>`}
                  ${o.paymentInfo.expireDate && html`<div>繳費期限：${o.paymentInfo.expireDate}</div>`}
                </div>`}
                <div class="sum-row"><span>${o.customerInfo?.address}</span><strong>${money(o.totalAmount)}</strong></div>
                ${o.invoiceNo && html`<div class="muted" style="font-size:13px">電子發票：${o.invoiceNo}</div>`}
              </article>`;
          })}</div>`}
    </div>`;
}

// ---------- 主程式 ----------
function App() {
  const [route, setRoute] = useState(parseRoute());
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [user, setUser] = useState(null);
  const [cart, setCartState] = useState(loadCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState({ sort: '' });
  const [banner, setBanner] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);

  const setCart = useCallback((next) => { setCartState(next); saveCart(next); }, []);
  useEffect(() => {
    const onHash = () => setRoute(parseRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => watchUser((u) => { setUser(u); if (u) setLoginOpen(false); }), []);
  // LINE 登入完成：伺服器把登入憑證放在網址 # 後面，讀到就登入（網址已在載入時清掉）
  useEffect(() => {
    if (!pendingLineToken) return;
    loginWithToken(pendingLineToken).catch(() => setBanner('LINE 登入沒有成功，請再試一次。'));
  }, []);
  useEffect(() => watchProducts((list) => { setProducts(list); setLoading(false); }, () => { setLoadError('商品資料讀取失敗，請重新整理'); setLoading(false); }), []);

  // 從綠界付款頁回來（/api/ecpay/result 會帶 ?order=）
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const loginResult = params.get('login');
    if (loginResult) {
      setBanner(loginResult === 'line_cancelled' ? '已取消 LINE 登入。'
        : loginResult === 'line_unavailable' ? 'LINE 登入暫時無法使用，請先用 Google 登入。'
        : 'LINE 登入沒有成功，請再試一次。');
      history.replaceState(null, '', `${location.pathname}${location.hash}`);
    }
    const result = params.get('order');
    if (!result) return;
    setBanner(result === 'success'
      ? `付款成功！訂單編號 ${params.get('no') || ''}，我們會盡快為你出貨。`
      : result === 'cod'
        ? `訂單 ${params.get('no') || ''} 已成立！我們會盡快出貨，包裹到店後請到門市付款取貨。`
        : `訂單 ${params.get('no') || ''} 已建立，尚未完成付款。可到「我的訂單」查看狀態。`);
    if (result === 'success' || result === 'cod') { trackPurchase(params.get('no') || ''); setCart([]); }
    history.replaceState(null, '', `${location.pathname}#/orders`);
    setRoute({ name: 'orders' });
  }, []);

  // GA4：每次換頁記一次頁面瀏覽（放在上面處理網址的程式之後，網址才是乾淨的）
  const routeKey = route.name === 'product' ? `product:${route.id}` : route.name === 'page' ? `page:${route.id}` : route.name;
  useEffect(() => { trackPageView(); }, [routeKey]);

  // 商品價格、名稱、照片以最新資料為準
  const liveCart = cart.map((l) => {
    const p = products.find((x) => x.docId === l.id);
    return p ? { ...l, name: p.name, price: Number(p.price), image: firstImage(p) } : l;
  });
  const quote = useQuote(liveCart, promo);
  const glue = useMemo(() => products.find((p) => p.status !== 'N' && isGlue(p)), [products]);

  const addToCart = (p, size, qty) => {
    trackAddToCart(p, size, qty);
    const existing = cart.find((l) => l.id === p.docId && l.size === size);
    const max = Number(p.stock?.[size] || 0);
    const next = existing
      ? cart.map((l) => (l === existing ? { ...l, qty: Math.min(max, l.qty + qty) } : l))
      : [...cart, { id: p.docId, size, qty: Math.min(max, qty), name: p.name, price: Number(p.price), image: firstImage(p) }];
    setCart(next);
  };

  const count = cart.reduce((s, l) => s + l.qty, 0);
  return html`
    <${Header} cartCount=${count} onCart=${() => setCartOpen(true)} onLogin=${() => setLoginOpen(true)} user=${user} query=${query} setQuery=${setQuery} />
    <main>
      ${loadError && html`<div class="container"><div class="notice notice-peach" style="margin-top:16px">${loadError}</div></div>`}
      ${route.name === 'home' && html`<${Home} products=${products} loading=${loading} query=${query} filter=${filter} setFilter=${setFilter} />`}
      ${route.name === 'product' && html`<${ProductPage} id=${route.id} products=${products} loading=${loading} addToCart=${addToCart} glue=${glue} cart=${liveCart} />`}
      ${route.name === 'checkout' && html`<${Checkout} cart=${liveCart} user=${user} quote=${quote} promo=${promo} glue=${glue} addToCart=${addToCart} />`}
      ${route.name === 'guide' && html`<${GuidePage} />`}
      ${route.name === 'glue' && html`<${GluePage} glue=${glue} cart=${liveCart} addToCart=${addToCart} />`}
      ${route.name === 'orders' && html`<${Orders} user=${user} banner=${banner} />`}
      ${route.name === 'page' && html`<${InfoPage} id=${route.id} />`}
    </main>
    <${Footer} />
    ${route.name !== 'checkout' && !cartOpen && html`<${DealBar} cart=${liveCart} onOpen=${() => setCartOpen(true)} />`}
    ${loginOpen && !user && html`<${LoginDialog} onClose=${() => setLoginOpen(false)} />`}
    ${cartOpen && html`<${CartDrawer} cart=${liveCart} setCart=${setCart} onClose=${() => setCartOpen(false)} promo=${promo} setPromo=${setPromo} quote=${quote} />`}`;
}

// LINE 登入回來的網址是 #line_token=...&next=#/...，在畫面載入前先取出憑證並換回正常網址
const pendingLineToken = (() => {
  if (!location.hash.startsWith('#line_token=')) return '';
  const params = new URLSearchParams(location.hash.slice(1));
  const next = /^#\/[A-Za-z0-9/_-]*$/.test(params.get('next') || '') ? params.get('next') : '#/orders';
  history.replaceState(null, '', `${location.pathname}${next}`);
  return params.get('line_token') || '';
})();

const root = document.getElementById('app');
root.textContent = ''; // 清掉「載入中」文字再掛上程式
render(html`<${App} />`, root);
