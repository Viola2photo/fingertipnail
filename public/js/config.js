// 網站設定：文字與顯示用的數字都在這裡改，不需要動到程式。
// 注意：實際收費（運費、免運門檻、任 4 件活動、優惠碼）以伺服器 functions/src/lib/pricing.js 為準，
// 修改那邊時請同步修改這裡的說明文字。
export const SITE = {
  name: '指尖造藝',
  tagline: 'Fingertip Atelier',
  // 首頁最上方的品牌主張（主標／副標／小字重點），想換文案改這裡就好
  brand: {
    headline: '沙龍級質感，每一次都一樣好看',
    sub: '質感穩定・快速上手・可重複使用・風格任你換',
    points: ['手工穿戴甲，款式多元現貨供應', '3 分鐘換一雙美甲', 'XS–L 四種尺寸', '7-11／全家取貨付款'],
  },
  contactEmail: 'hello@tiptipart.com',
  // Google Analytics 4 評估 ID（tiptipart.com 專用，不要和其他網站共用）；改成 '' 就停止追蹤
  ga4Id: 'G-LS2SEGC1ZY',
  announcement: '🎉 全館免運 ・ 任選 2 副 $500 ・ 3 副以上每副 $200',
  // 開幕活動（全館免運＋件數優惠）：實際價格在 functions/src/lib/pricing.js 的 OPENING_SALE，兩邊要一起改。
  // 活動期間優惠碼暫停，購物車不顯示優惠碼欄位。活動結束改成 null，並把上面的公告改回來。
  // pairPrice／bulkPrice 只用來顯示款式卡片小標與底部湊單提示（2 副 500、3 副以上每副 200），實際收費以 pricing.js 為準。
  openingSale: { freeShipping: true, allowPromoCodes: false, pairPrice: 500, bulkPrice: 200 },
  freeShippingThreshold: 1000,
  shippingFee: 60,
  // 果凍膠：建檔系統裡商品名稱含這個字的商品，會當成加購用的果凍膠（不顯示在款式清單）
  glueKeyword: '果凍膠',
  // 尺寸對照表在 pages.js 的 GUIDE_PAGE.table
  // LINE 登入按鈕（伺服器需設定 LINE_CHANNEL_ID／LINE_CHANNEL_SECRET）；改成 false 可暫時隱藏
  lineLogin: true,
  // 防詐騙提醒：顯示在頁尾與「我的訂單」
  antiFraud: '防詐騙提醒：指尖造藝不會用電話、LINE 或簡訊要求您操作 ATM、網路銀行、解除分期或取消定期扣款，也不會要求您提供信用卡資料。接到可疑來電請直接掛斷，撥打 165 反詐騙專線查證。',
};

// Firebase 網頁設定（這組是公開的網頁識別碼，不是密碼；請在 Google Cloud 限制只允許你的網域使用）
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDQZGeeubB8bEUL59v9yt0QBAfIWJcvgnw',
  authDomain: 'nailproject-40022.firebaseapp.com',
  projectId: 'nailproject-40022',
  storageBucket: 'nailproject-40022.firebasestorage.app',
  messagingSenderId: '1004628981925',
  appId: '1:1004628981925:web:db01ede0c09f4071d5754c',
};

export const APP_ID = 'nail-inventory-app';
export const SHOP_OWNER_UID = 'MvkJo5e1kEcBS0fGGMr4RKdQjYg1';

export const SIZES = ['XS', 'S', 'M', 'L'];

export const SHAPE_GROUPS = [
  { key: 'short', label: '短甲', note: '日常好打字、俏皮童趣', chip: 'chip-pink', shapes: ['短梯', '短橢圓', '短圓'] },
  { key: 'mid', label: '中長甲', note: '優雅又不怕卡', chip: 'chip-lav', shapes: ['中橢圓', '杏仁甲', '中梯', '新中方'] },
  { key: 'long', label: '長甲', note: '千金修長、氣場全開', chip: 'chip-mint', shapes: ['長橢圓', '細狗尖', '長梯', '長水滴', '超長梯'] },
];

// 依品名、描述、關鍵字自動歸類風格（可自行增減關鍵字）
export const MOODS = [
  { key: 'luxe', label: '千金奢華', hint: '巨鑽珍珠', chip: 'chip-pink', words: ['千金', '巨鑽', '珍珠', '寶石', '鎏金', '奢華', '名媛'] },
  { key: 'sweet', label: '甜妹約會', hint: '蝴蝶結', chip: 'chip-peach', words: ['甜', '蝴蝶結', '約會', '蜜桃', '櫻花', '粉嫩', '芭蕾'] },
  { key: 'cool', label: '清冷仙氣', hint: '冰透貓眼', chip: 'chip-sky', words: ['清冷', '仙氣', '冰透', '貓眼', '極光', '人魚', '冰藍'] },
  { key: 'cute', label: '童趣塗鴉', hint: '小貓小狗', chip: 'chip-mint', words: ['塗鴉', '小貓', '小狗', '喵', '修勾', '童趣', '萌', '手帳', '卡皮', '小熊'] },
  { key: 'vintage', label: '復古藝術', hint: '手繪油畫', chip: 'chip-lav', words: ['復古', '手繪', '油畫', '浮雕', '押花', '莫內', '藝術'] },
  { key: 'edgy', label: '甜酷黑粉', hint: '波點', chip: 'chip-white', words: ['黑', '甜酷', '波點', '歌德', '暗黑', '豹紋', 'Y2K'] },
];

// 首頁輪播廣告：圖片放在 public/img/ads/（ad-N.webp 大圖、ad-N-s.webp 手機用小圖），
// 點廣告會篩選 shapes 裡的甲型。要換圖或換順序改這裡就好。
export const HERO_ADS = [
  { img: 'img/ads/ad-1', shapes: ['長橢圓'] },
  { img: 'img/ads/ad-2', shapes: ['細狗尖'] },
  { img: 'img/ads/ad-3', shapes: ['短梯'] },
  { img: 'img/ads/ad-4', shapes: ['中梯'] },
  { img: 'img/ads/ad-5', shapes: ['長梯', '超長梯'] },
  { img: 'img/ads/ad-6', shapes: ['短橢圓'] },
  { img: 'img/ads/ad-7', shapes: ['杏仁甲'] },
  { img: 'img/ads/ad-8', shapes: ['中橢圓'] },
];

export const ORDER_STATUS = {
  pending: ['待付款', 'chip-peach'],
  awaiting_payment: ['待繳費', 'chip-peach'],
  paid: ['已付款，準備出貨', 'chip-sky'],
  shipping: ['包裹準備中', 'chip-sky'],
  shipped: ['已出貨', 'chip-mint'],
  completed: ['已完成', 'chip-mint'],
  cancelled: ['已取消', 'chip-white'],
  payment_failed: ['付款未成功', 'chip-white'],
  amount_mismatch: ['處理中', 'chip-white'],
};
