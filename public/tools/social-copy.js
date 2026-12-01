/*
 * 社群文案：FB／IG／YT
 * 1. buildPrompt(item)：組一段完整的繁中指令，貼到自己的 ChatGPT 用（不呼叫任何 AI API，不增加費用）
 * 2. buildDrafts(item)：不經 AI、直接用模板組出的三篇備用版
 * 需要先載入 video-maker.js（用它的 moodOf 判斷風格）。
 */
(function () {
  'use strict';

  const SITE = 'https://tiptipart.com';
  const BRAND = '指尖造藝';
  const OFFER = ['全館免運', '任選 2 副 $500', '第 3 副起每副 $200'];
  const PICKUP = '7-11／全家取貨付款';
  const SIZES = 'XS／S／M／L 四種尺寸';
  const SELLING = [
    '品質穩定、所見即所得，不像換美甲師會有落差',
    '可重複使用，一副就能陪妳好多場合',
    '3 分鐘就能上手，特殊場合也能快速完成高質感造型',
    '款式多元，可以放心嘗試不同風格',
    '半手工製作，細節看得見（手工只是其中一個重點）',
  ];

  // 依風格給的「場合」與 hashtag（判斷關鍵字沿用 video-maker.js 的 moodOf）
  const MOOD_COPY = {
    holiday: { emoji: '🧧', open: '節日的儀式感，從指尖開始！', occasions: '過年聚餐、尾牙、跨年派對、團圓合照', tags: ['新年美甲', '過年美甲', '節日美甲', '尾牙穿搭'] },
    luxe: { emoji: '💎', open: '想要一抬手就是焦點的千金感嗎？', occasions: '婚宴、尾牙、生日宴、重要約會', tags: ['千金美甲', '名媛風', '老錢風', '質感美甲'] },
    maillard: { emoji: '☕️', open: '秋冬最有氛圍的美拉德色調來了！', occasions: '上班通勤、咖啡廳約會、秋冬穿搭', tags: ['美拉德', '奶茶色美甲', '秋冬美甲', '焦糖色'] },
    french: { emoji: '🤍', open: '永遠不退流行的法式，這次多了一點小心機。', occasions: '通勤上班、面試、婚宴、日常', tags: ['法式美甲', '法式指甲', '氣質美甲', '通勤美甲'] },
    sweet: { emoji: '🎀', open: '甜妹們請注意，這副真的太可愛了！', occasions: '約會、下午茶、看展、生日聚會', tags: ['甜妹美甲', '蝴蝶結美甲', '約會美甲', '少女心'] },
    cool: { emoji: '🧊', open: '清冷感的高級，就藏在這片光澤裡。', occasions: '上班、開會、日常穿搭、冬季約會', tags: ['清冷感', '貓眼美甲', '冰透美甲', '高級感美甲'] },
    cute: { emoji: '🍬', open: '戴上就會被朋友問在哪做的那一種可愛！', occasions: '週末出遊、演唱會、主題樂園、拍照打卡', tags: ['童趣美甲', '可愛美甲', '多巴胺', '塗鴉美甲'] },
    vintage: { emoji: '🎨', open: '像把一幅小畫戴在指尖上。', occasions: '看展、文青約會、咖啡廳、旅行', tags: ['手繪美甲', '復古美甲', '藝術美甲', '文青'] },
    edgy: { emoji: '🖤', open: '甜酷女孩的反差感，一秒上身！', occasions: '演唱會、夜店派對、夜衝、街頭穿搭', tags: ['甜酷', '辣妹美甲', '黑色美甲', 'Y2K穿搭'] },
    general: { emoji: '💅', open: '今天想換什麼心情？就換一副手上的風景。', occasions: '上班、約會、聚會、旅行', tags: ['日常美甲', '質感美甲', '百搭美甲'] },
  };
  const BASE_TAGS = ['穿戴甲', '美甲', '美甲片', '指尖造藝', '假指甲', '美甲設計'];
  const IG_EXTRA = ['穿戴甲推薦', '手作穿戴甲', '美甲分享', '美甲靈感', 'nails', 'pressonnails', 'nailart', 'naildesign', 'taiwannails'];

  const moodKey = (item) => (window.NailVideo && NailVideo.moodOf(item) || {}).key || 'general';
  const productUrl = (item) => `${SITE}/#/p/${encodeURIComponent(item.docId || item.id || '')}`;
  const tagLine = (list) => [...new Set(list)].map((t) => '#' + t.replace(/\s+/g, '')).join(' ');
  const userTags = (item) => String(item.hashtags || '').split(/[#,，\s]+/).map((t) => t.trim()).filter(Boolean);

  function facts(item) {
    const m = MOOD_COPY[moodKey(item)] || MOOD_COPY.general;
    const mood = window.NailVideo && NailVideo.moodOf(item);
    return {
      m, url: productUrl(item),
      name: String(item.name || '').trim() || '新款穿戴甲',
      shape: item.shape || '',
      style: mood ? mood.label : '',
      desc: String(item.description || '').trim(),
      price: Number(item.price) || 0,
      tags: userTags(item),
    };
  }

  // ---------- 給 ChatGPT 的指令 ----------
  function buildPrompt(item) {
    const f = facts(item);
    return `你是資深時尚雜誌美妝編輯，也是很會經營社群的行銷。請幫台灣手作穿戴甲品牌「${BRAND}」的這一款寫三篇貼文，全部用繁體中文、台灣用語。

【款式資料】
・款名：${f.name}
・甲型：${f.shape || '（未填）'}
・風格：${f.style || '（請依款名與描述判斷）'}
・描述：${f.desc || '（未填，請依款名發揮，但不要虛構不存在的裝飾）'}
・原價：${f.price ? `NT$${f.price}` : '（未填）'}
・尺寸：${SIZES}
・官網連結：${f.url}
・店家自訂標籤：${f.tags.length ? f.tags.map((t) => '#' + t).join(' ') : '（無）'}
・建議適合場合（可再發揮）：${f.m.occasions}

【目前優惠】${OFFER.join('｜')}；${PICKUP}

【品牌賣點，自然帶到 2～3 點就好，不要條列硬塞】
${SELLING.map((s) => '・' + s).join('\n')}

【文風】
・日常、自然、詳細，像朋友分享也像時尚雜誌的筆法，善用當季流行關鍵字（如千金感、清冷感、多巴胺、美拉德、老錢風、氛圍感等，選適合這款的）。
・生動描寫顏色、光澤、質地與細節，讓人看文字就想像得到。
・一定要點出「適合的場合」和「帶給客人的幫助」（例如重要日子不用排美甲、三分鐘就有高質感造型）。
・不要誇大或保證療效，不要寫「無毒」「孕婦可用」，不要編造不存在的設計細節。
・範例語氣（FB）：「🍬 清透彩虹軟糖冰塊甲｜炎炎夏日必備的清爽款式來了！喜歡俏皮可愛風格的姐妹絕對不能錯過這副。它有著如果凍般晶瑩剔透的透粉色與透明漸層打底……搭配簡單的素色T恤或是色彩繽紛的Y2K穿搭都超級適合，一秒點亮妳的夏日好心情！」

【請一次輸出三篇，分段標題照下面寫】
1.【FB 貼文】
・第一行：一個 emoji＋款名。
・內文 150～250 字，一到兩段，描述色彩與細節、適合的場合與穿搭、帶給客人的幫助。
・接著一行優惠（${OFFER.join('、')}，${PICKUP}）。
・再一行放官網連結：${f.url}
・最後 6～10 個 hashtag。

2.【IG 貼文】
・比 FB 精簡（80～150 字），第一行要有吸睛的一句話。
・IG 貼文不能放可點的連結，請寫「🔗 款式在主頁連結」，不要貼網址。
・優惠一行。
・最後 15～25 個 hashtag（中英混合，含 #穿戴甲 #pressonnails 等）。

3.【YouTube】（Shorts 和一般影片都適用）
・標題：40 字內，包含款名與「穿戴甲」，可加 #Shorts。
・說明：3～5 行介紹＋優惠＋官網連結 ${f.url}＋${PICKUP}。
・標籤：10～15 個關鍵字，用逗號分隔。`;
  }

  // ---------- 不經 AI 的備用版 ----------
  function buildDrafts(item) {
    const f = facts(item);
    const shapeLine = f.shape ? `${f.shape}・${SIZES}` : SIZES;
    const descLine = f.desc ? f.desc.replace(/[。！!]?$/, '。') : '';
    const sub = window.NailVideo ? NailVideo.suggestCaption(item).sub : '';
    const fbTags = tagLine([...BASE_TAGS.slice(0, 3), ...f.m.tags, ...f.tags]).split(' ').slice(0, 10).join(' ');

    const fb = `${f.m.emoji} ${f.name}
${f.m.open}${descLine || (sub ? sub + '。' : '')}適合${f.m.occasions}，重要的日子不用再排美甲，3 分鐘就能完成高質感造型。品質穩定、所見即所得，還可以重複使用，一副陪妳好多場合 ✨

💅 ${shapeLine}
🎁 ${OFFER.join('｜')}
🛍 ${PICKUP}
👉 ${f.url}

${fbTags}`;

    const ig = `${f.m.emoji} ${f.name}｜${f.m.open}
${descLine || sub + '。'}
適合${f.m.occasions} 💫 3 分鐘上手、可重複使用。

🎁 ${OFFER.join('｜')}
🔗 款式在主頁連結

${tagLine([...BASE_TAGS, ...f.m.tags, ...f.tags, ...IG_EXTRA])}`;

    const ytTitle = `${f.name}｜${f.shape ? f.shape + ' ' : ''}穿戴甲${f.style ? '・' + f.style : ''} 3 分鐘換好美甲 #Shorts`;
    const yt = `【標題】
${ytTitle}

【說明】
${f.m.open}${descLine}
適合${f.m.occasions}，3 分鐘上手、可重複使用，品質穩定所見即所得。
🎁 ${OFFER.join('｜')}，${PICKUP}
👉 款式連結：${f.url}

${tagLine(['穿戴甲', 'Shorts', ...f.m.tags.slice(0, 2)])}

【標籤】
${[...new Set(['穿戴甲', '美甲', '美甲片', '假指甲', '指尖造藝', f.shape && f.shape + '穿戴甲', ...f.m.tags, ...f.tags, 'press on nails', 'nail art'])].filter(Boolean).join(', ')}`;

    return { fb, ig, yt };
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove(); return ok;
    }
  }

  window.NailCopy = { buildPrompt, buildDrafts, productUrl, copyText };
})();
