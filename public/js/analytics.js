// Google Analytics 4（GA4）流量追蹤
// 評估 ID 在 config.js 的 SITE.ga4Id，改成空字串就會整個關掉。
// 網站用 # 網址換頁，所以每次換頁都由這裡手動送「頁面瀏覽」，GA4 報表會看到 /p/商品id、/checkout 這種路徑。
// 只在正式網址記錄，本機測試（localhost）不會送資料，避免把自己的測試算進去。
import { SITE } from './config.js';

const ID = SITE.ga4Id || '';
const ENABLED = Boolean(ID) && typeof window !== 'undefined' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
// 這些網址參數用來分辨客人從哪個平台來，要留著；其他參數（例如訂單編號）不送給 GA
const KEEP_PARAMS = /^(utm_[a-z_]+|gclid|fbclid|ttclid)$/;
let firstHit = true;
let lastPath = '';

if (ENABLED) {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  // send_page_view: false：第一頁也由 trackPageView 送，路徑才會一致
  window.gtag('config', ID, { send_page_view: false });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ID)}`;
  document.head.appendChild(s);
}

function send(name, params) {
  if (!ENABLED) return;
  try { window.gtag('event', name, params); } catch (e) { /* 追蹤失敗不能影響購物 */ }
}

// 把 #/p/abc 轉成 /p/abc，只保留來源參數
function virtualUrl() {
  const path = (location.hash.replace(/^#/, '').split('?')[0] || '/').replace(/^(?!\/)/, '/');
  const params = new URLSearchParams(location.search);
  const kept = new URLSearchParams();
  params.forEach((v, k) => { if (KEEP_PARAMS.test(k)) kept.set(k, v); });
  const qs = kept.toString();
  return { path, location: `${location.origin}${path}${qs ? `?${qs}` : ''}` };
}

export function trackPageView(title) {
  const { path, location: pageLocation } = virtualUrl();
  if (path === lastPath) return; // 同一頁不重複記
  lastPath = path;
  const params = { page_location: pageLocation, page_path: path, page_title: title || document.title };
  if (firstHit) {
    // 從綠界付款頁回來不算新的來源，不然付款成功的客人都會被記成「從綠界來」
    const ref = document.referrer;
    if (/ecpay\.com\.tw/i.test(ref)) params.page_referrer = location.origin + '/';
  }
  firstHit = false;
  send('page_view', params);
}

const toItem = (p, size, qty) => ({
  item_id: p.docId || p.id,
  item_name: p.name,
  item_variant: size || undefined,
  price: Number(p.price) || 0,
  quantity: qty || 1,
});

export function trackViewItem(p) {
  if (!p) return;
  send('view_item', { currency: 'TWD', value: Number(p.price) || 0, items: [toItem(p)] });
}

export function trackAddToCart(p, size, qty) {
  send('add_to_cart', { currency: 'TWD', value: (Number(p.price) || 0) * qty, items: [toItem(p, size, qty)] });
}

const cartItems = (cart) => cart.map((l) => toItem({ docId: l.id, name: l.name, price: l.price }, l.size, l.qty));
const cartValue = (cart, total) => (typeof total === 'number' ? total : cart.reduce((s, l) => s + l.price * l.qty, 0));

export function trackBeginCheckout(cart, total) {
  send('begin_checkout', { currency: 'TWD', value: cartValue(cart, total), items: cartItems(cart) });
}

// 按下「前往付款／送出訂單」：先記下這筆內容，付款完回到網站時再送「購買」
const PENDING_KEY = 'ga4PendingPurchase';
export function trackAddPaymentInfo(cart, total, paymentType) {
  const value = cartValue(cart, total);
  send('add_payment_info', { currency: 'TWD', value, payment_type: paymentType, items: cartItems(cart) });
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ value, items: cartItems(cart), paymentType })); } catch (e) { /* 無痕模式可能不能存 */ }
}

export function trackPurchase(orderNo) {
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); sessionStorage.removeItem(PENDING_KEY); } catch (e) { /* ignore */ }
  if (!pending) return;
  send('purchase', {
    transaction_id: orderNo || undefined,
    currency: 'TWD',
    value: pending.value,
    payment_type: pending.paymentType,
    items: pending.items,
  });
}
