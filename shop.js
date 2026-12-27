(function () {
  const KEY = "tzuspark-shop-v1";
  const CART = "tzuspark-cart-v1";
  const tones = ["ginger", "cran", "lime", "cherry", "orange", "grapefruit", "lemon", "grape", "peach", "mango", "pineapple", "passion", "watermelon", "strawberry", "blueberry", "apple", "honeydew", "osmanthus", "coconut", "mint"];
  function canShot(tone) {
    const img = document.createElement("img");
    img.className = "can-shot";
    img.alt = "";
    img.src = "icons/cans/" + (tones.indexOf(tone) >= 0 ? tone : "ginger") + ".png?v=4";
    return img;
  }
  function productShot(item) {
    if (item && item.imageUrl) {
      const img = document.createElement("img");
      img.className = "can-shot";
      img.alt = "";
      img.src = item.imageUrl;
      return img;
    }
    return canShot(item && item.tone);
  }
  function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map((cell) => '"' + String(cell == null ? "" : cell).replace(/"/g, '""') + '"').join(",")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }
  async function logShop(action, zh, en, beforeZh, beforeEn, afterZh, afterEn) {
    const client = window.tzCreateClient ? window.tzCreateClient() : null;
    const person = await who();
    if (!client || !person || (person.role !== "admin" && person.role !== "super_admin")) return;
    const row = {
      user_id: person.id,
      email: person.email || "",
      display_name: person.name || "",
      role: person.role || "",
      action: action,
      item_zh: zh,
      item_en: en,
      before_zh: beforeZh || "",
      before_en: beforeEn || "",
      after_zh: afterZh || "",
      after_en: afterEn || ""
    };
    const { error } = await client.from("change_logs").insert(row);
    if (error && /before_zh|after_zh|schema cache/i.test(error.message || "")) {
      delete row.before_zh;
      delete row.before_en;
      delete row.after_zh;
      delete row.after_en;
      await client.from("change_logs").insert(row);
    }
  }
  async function noticeBuyer(order, status) {
    const client = window.tzCreateClient ? window.tzCreateClient() : null;
    if (!client || !order || !order.buyerId) return;
    const labels = {
      paid: ["已確認付款", "Payment confirmed"],
      ready: ["待出貨", "Ready to ship"],
      shipped: ["已出貨", "Shipped"],
      arrived: ["已到貨", "Arrived"],
      completed: ["已完成", "Completed"]
    };
    const pair = labels[status] || [status, status];
    await client.from("shop_notices").insert({
      user_id: order.buyerId,
      order_id: order.id,
      body_zh: "訂單 " + order.id + " 已更新為「" + pair[0] + "」。",
      body_en: "Order " + order.id + " is now \"" + pair[1] + "\"."
    });
  }

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || { products: [], orders: [] }; }
    catch (err) { return { products: [], orders: [] }; }
  }
  let syncTimer = 0;
  let pulling = false;
  function write(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
    window.dispatchEvent(new Event("tzuspark-shop"));
    if (!pulling) queueSync();
  }
  function productRow(item) {
    return {
      id: item.id,
      sku: item.sku || "",
      name_zh: item.nameZh || "",
      name_en: item.nameEn || "",
      category: item.category === "gift" ? "gift" : "soda",
      price: Math.max(0, Number(item.price) || 0),
      stock: Math.max(0, Number(item.stock) || 0),
      sold: Math.max(0, Number(item.sold) || 0),
      desc_zh: item.descZh || "",
      desc_en: item.descEn || "",
      tone: item.tone || "ginger",
      status: item.status === "hidden" ? "hidden" : "active",
      seller: item.seller || "TzuSpark",
      image_url: item.imageUrl || "",
      updated_at: new Date().toISOString()
    };
  }
  function productFromRow(row) {
    return {
      id: row.id,
      sku: row.sku || "",
      nameZh: row.name_zh || "",
      nameEn: row.name_en || "",
      category: row.category || "soda",
      price: Number(row.price) || 0,
      stock: Number(row.stock) || 0,
      sold: Number(row.sold) || 0,
      descZh: row.desc_zh || "",
      descEn: row.desc_en || "",
      tone: row.tone || "ginger",
      status: row.status === "hidden" ? "hidden" : "active",
      seller: row.seller || "TzuSpark",
      imageUrl: row.image_url || ""
    };
  }
  function orderRow(order) {
    return {
      id: order.id,
      buyer_id: order.buyerId,
      buyer_name: order.buyerName || "",
      buyer_email: order.buyerEmail || "",
      status: order.status || "placed",
      fee: Number(order.fee) || 0,
      shipping: Number(order.shipping) || 0,
      ship_method: order.shipMethod === "delivery" ? "delivery" : "pickup",
      receiver: order.receiver || null,
      items: order.items || [],
      history: order.history || [],
      ship_date: order.shipDate || null,
      arrival_date: order.arrivalDate || null,
      created_at: order.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
  }
  function orderFromRow(row) {
    return {
      id: row.id,
      buyerId: row.buyer_id,
      buyerName: row.buyer_name || "",
      buyerEmail: row.buyer_email || "",
      status: row.status || "placed",
      fee: Number(row.fee) || 0,
      shipping: Number(row.shipping) || 0,
      shipMethod: row.ship_method || "pickup",
      receiver: row.receiver || null,
      items: Array.isArray(row.items) ? row.items : [],
      history: Array.isArray(row.history) ? row.history : [],
      shipDate: row.ship_date || "",
      arrivalDate: row.arrival_date || "",
      createdAt: row.created_at
    };
  }
  function orderStamp(order) {
    const history = Array.isArray(order.history) ? order.history : [];
    const last = history.length ? history[history.length - 1].at : order.createdAt;
    const time = new Date(last || order.createdAt || 0).getTime();
    return Number.isNaN(time) ? 0 : time;
  }
  function queueSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { syncShop(); }, 250);
  }
  async function syncShop() {
    const client = window.tzCreateClient ? window.tzCreateClient() : null;
    if (!client) return;
    const person = await who();
    if (!person) return;
    const data = read();
    const staff = person.role === "admin" || person.role === "super_admin";
    if (staff) {
      if (Array.isArray(data.products) && data.products.length) {
        const saved = await client.from("shop_products").upsert(data.products.map(productRow));
        if (saved.error && /image_url/i.test(saved.error.message || "")) {
          await client.from("shop_products").upsert(data.products.map((item) => {
            const row = productRow(item);
            delete row.image_url;
            return row;
          }));
        }
      }
      const orders = (data.orders || []).filter((order) => order.id && order.buyerId);
      if (orders.length) await client.from("shop_orders").upsert(orders.map(orderRow));
      return;
    }
    const mine = (data.orders || []).filter((order) => order.buyerId === person.id);
    for (const order of mine) {
      await client.rpc("place_shop_order", { payload: order });
    }
  }
  async function pullShop() {
    const client = window.tzCreateClient ? window.tzCreateClient() : null;
    if (!client) return;
    const products = await client.from("shop_products").select("*");
    if (products.error) return;
    const person = await who();
    const staff = person && (person.role === "admin" || person.role === "super_admin");
    const local = read();
    if (!Array.isArray(local.products)) local.products = [];
    if (!Array.isArray(local.orders)) local.orders = [];
    let changed = false;
    if ((products.data || []).length) {
      local.products = products.data.map(productFromRow);
      changed = true;
    } else if (staff && local.products.length) {
      await client.from("shop_products").upsert(local.products.map(productRow));
    }
    if (person) {
      const orders = await client.from("shop_orders").select("*").order("created_at", { ascending: false });
      if (!orders.error) {
        const remote = (orders.data || []).map(orderFromRow);
        if (staff && !remote.length && local.orders.length) {
          await client.from("shop_orders").upsert(local.orders.filter((order) => order.id && order.buyerId).map(orderRow));
        } else if (remote.length) {
          const merged = new Map();
          local.orders.forEach((order) => merged.set(order.id, order));
          remote.forEach((order) => {
            const current = merged.get(order.id);
            if (!current || orderStamp(order) >= orderStamp(current)) merged.set(order.id, order);
          });
          local.orders = Array.from(merged.values()).sort((a, b) => orderStamp(b) - orderStamp(a));
          changed = true;
        }
      }
    }
    if (!changed) return;
    pulling = true;
    localStorage.setItem(KEY, JSON.stringify(local));
    pulling = false;
    window.dispatchEvent(new Event("tzuspark-shop"));
  }
  function id() {
    return "p-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function seed() {
    return [
      { id: "tz-ginger", sku: "TZ-GA", nameZh: "薑汁汽水", nameEn: "Ginger Ale", category: "soda", price: 45, stock: 12, sold: 0, descZh: "溫暖薑味帶一點柑橘，收尾乾淨。", descEn: "Warm ginger and a snap of citrus, finished clean.", tone: "ginger", status: "active", seller: "TzuSpark" },
      { id: "tz-cran", sku: "TZ-CG", nameZh: "蔓越莓薑汁汽水", nameEn: "Cranberry Ginger Ale", category: "soda", price: 48, stock: 8, sold: 0, descZh: "酸甜蔓越莓，托著同樣的薑味氣泡。", descEn: "Tart cranberry lifted by the same ginger sparkle.", tone: "cran", status: "active", seller: "TzuSpark" },
      { id: "tz-lime", sku: "TZ-LM", nameZh: "萊姆", nameEn: "Lime", category: "soda", price: 45, stock: 10, sold: 0, descZh: "萊姆清新，收尾多汁又爽口。", descEn: "Zesty lime with a juicy, crisp finish.", tone: "lime", status: "active", seller: "TzuSpark" },
      { id: "tz-cherry", sku: "TZ-BC", nameZh: "黑櫻桃", nameEn: "Black Cherry", category: "soda", price: 48, stock: 6, sold: 0, descZh: "熟成黑櫻桃，順口又清爽。", descEn: "Ripe dark cherry, smooth and refreshing.", tone: "cherry", status: "active", seller: "TzuSpark" },
      { id: "tz-orange", sku: "TZ-OR", nameZh: "柳橙", nameEn: "Orange", category: "soda", price: 45, stock: 12, sold: 0, descZh: "甜橙，收尾乾淨。", descEn: "Sweet orange with a clean finish.", tone: "orange", status: "active", seller: "TzuSpark" },
      { id: "tz-grapefruit", sku: "TZ-GF", nameZh: "葡萄柚", nameEn: "Grapefruit", category: "soda", price: 45, stock: 12, sold: 0, descZh: "微苦葡萄柚，氣泡清爽。", descEn: "A little bitter grapefruit, crisp and sparkling.", tone: "grapefruit", status: "active", seller: "TzuSpark" },
      { id: "tz-lemon", sku: "TZ-LN", nameZh: "檸檬", nameEn: "Lemon", category: "soda", price: 45, stock: 12, sold: 0, descZh: "明亮檸檬，酸度乾淨。", descEn: "Bright lemon with a clean tartness.", tone: "lemon", status: "active", seller: "TzuSpark" },
      { id: "tz-grape", sku: "TZ-GR", nameZh: "葡萄", nameEn: "Grape", category: "soda", price: 48, stock: 12, sold: 0, descZh: "熟成葡萄，順口。", descEn: "Ripe grape, smooth.", tone: "grape", status: "active", seller: "TzuSpark" },
      { id: "tz-peach", sku: "TZ-PC", nameZh: "水蜜桃", nameEn: "Peach", category: "soda", price: 48, stock: 12, sold: 0, descZh: "成熟水蜜桃，尾韻柔和。", descEn: "Ripe peach with a soft finish.", tone: "peach", status: "active", seller: "TzuSpark" },
      { id: "tz-mango", sku: "TZ-MG", nameZh: "芒果", nameEn: "Mango", category: "soda", price: 48, stock: 12, sold: 0, descZh: "熟芒果，香氣飽滿。", descEn: "Ripe mango, full aroma.", tone: "mango", status: "active", seller: "TzuSpark" },
      { id: "tz-pineapple", sku: "TZ-PN", nameZh: "鳳梨", nameEn: "Pineapple", category: "soda", price: 45, stock: 12, sold: 0, descZh: "鳳梨明亮，收尾乾。", descEn: "Bright pineapple with a dry finish.", tone: "pineapple", status: "active", seller: "TzuSpark" },
      { id: "tz-passion", sku: "TZ-PF", nameZh: "百香果", nameEn: "Passion Fruit", category: "soda", price: 48, stock: 12, sold: 0, descZh: "熱帶酸香，氣泡明顯。", descEn: "Tropical tart aroma and a clear fizz.", tone: "passion", status: "active", seller: "TzuSpark" },
      { id: "tz-watermelon", sku: "TZ-WM", nameZh: "西瓜", nameEn: "Watermelon", category: "soda", price: 45, stock: 12, sold: 0, descZh: "清甜西瓜，很涼。", descEn: "Light sweet watermelon, cool.", tone: "watermelon", status: "active", seller: "TzuSpark" },
      { id: "tz-strawberry", sku: "TZ-SB", nameZh: "草莓", nameEn: "Strawberry", category: "soda", price: 48, stock: 12, sold: 0, descZh: "新鮮草莓，酸甜。", descEn: "Fresh strawberry, sweet and tart.", tone: "strawberry", status: "active", seller: "TzuSpark" },
      { id: "tz-blueberry", sku: "TZ-BB", nameZh: "藍莓", nameEn: "Blueberry", category: "soda", price: 48, stock: 12, sold: 0, descZh: "藍莓果香，收尾乾淨。", descEn: "Blueberry fruit with a clean finish.", tone: "blueberry", status: "active", seller: "TzuSpark" },
      { id: "tz-apple", sku: "TZ-AP", nameZh: "青蘋果", nameEn: "Green Apple", category: "soda", price: 45, stock: 12, sold: 0, descZh: "青蘋果脆口。", descEn: "Crisp green apple.", tone: "apple", status: "active", seller: "TzuSpark" },
      { id: "tz-honeydew", sku: "TZ-HD", nameZh: "蜜瓜", nameEn: "Honeydew", category: "soda", price: 45, stock: 12, sold: 0, descZh: "蜜瓜清甜。", descEn: "Light sweet honeydew.", tone: "honeydew", status: "active", seller: "TzuSpark" },
      { id: "tz-osmanthus", sku: "TZ-OS", nameZh: "桂花", nameEn: "Osmanthus", category: "soda", price: 48, stock: 12, sold: 0, descZh: "桂花香，尾韻溫和。", descEn: "Osmanthus aroma with a gentle finish.", tone: "osmanthus", status: "active", seller: "TzuSpark" },
      { id: "tz-coconut", sku: "TZ-CC", nameZh: "椰子", nameEn: "Coconut", category: "soda", price: 48, stock: 12, sold: 0, descZh: "椰子清香，不厚重。", descEn: "Light coconut, not heavy.", tone: "coconut", status: "active", seller: "TzuSpark" },
      { id: "tz-mint", sku: "TZ-MT", nameZh: "薄荷檸檬", nameEn: "Lemon Mint", category: "soda", price: 45, stock: 12, sold: 0, descZh: "檸檬配一點薄荷。", descEn: "Lemon with a little mint.", tone: "mint", status: "active", seller: "TzuSpark" }
    ];
  }
  function state() {
    const data = read();
    if (!Array.isArray(data.products)) data.products = [];
    if (!Array.isArray(data.orders)) data.orders = [];
    const ids = new Set(data.products.map((item) => item.id));
    let added = false;
    seed().forEach((item) => {
      if (!ids.has(item.id)) {
        data.products.push(item);
        added = true;
      }
    });
    if (added) write(data);
    return data;
  }
  function save(data) { write(data); }
  function zh() { return document.documentElement.getAttribute("data-locale") !== "en"; }
  function t(cn, en) { return zh() ? cn : en; }
  function decodeText(value) {
    const node = document.createElement("textarea");
    node.innerHTML = value;
    return node.value;
  }
  function textChunks(text) {
    const chunks = [];
    let rest = text;
    while (rest.length > 450) {
      let cut = rest.lastIndexOf("。", 450);
      if (cut < 180) cut = rest.lastIndexOf(". ", 450);
      if (cut < 180) cut = rest.lastIndexOf(" ", 450);
      if (cut < 180) cut = 450;
      else cut += 1;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks;
  }
  async function translateText(text, from, to) {
    const source = String(text || "").trim();
    if (!source) return "";
    const pair = from === "en" ? "en|zh-TW" : "zh-TW|en";
    const parts = [];
    for (const chunk of textChunks(source)) {
      const response = await fetch("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(chunk) + "&langpair=" + pair);
      const data = await response.json();
      const translated = data && data.responseData && data.responseData.translatedText;
      if (!response.ok || !translated || data.responseStatus !== 200 || /MYMEMORY WARNING/i.test(translated)) throw new Error("translate");
      parts.push(decodeText(translated));
    }
    return parts.join("");
  }
  const translateJobs = new Map();
  function translateNote(form, message) {
    if (!form) return;
    let note = form.querySelector(".translate-note");
    if (!note) {
      note = document.createElement("p");
      note.className = "hint translate-note";
      const button = form.querySelector("button[type='submit']");
      if (button && button.parentElement) button.parentElement.before(note);
      else form.append(note);
    }
    note.textContent = message;
  }
  async function fillPair(zhEl, enEl) {
    if (!zhEl || !enEl) return true;
    const zhMode = document.documentElement.getAttribute("data-locale") !== "en";
    const fromEl = zhMode ? zhEl : enEl;
    const toEl = zhMode ? enEl : zhEl;
    const text = fromEl.value.trim();
    if (!text) return true;
    const key = (zhMode ? "zh>en:" : "en>zh:") + text;
    if (toEl.dataset.translatedFrom === key && toEl.value.trim()) return true;
    const form = fromEl.closest("form");
    translateNote(form, zhMode ? "正在翻譯成英文…" : "Translating into Chinese…");
    try {
      let job = translateJobs.get(key);
      if (!job) {
        job = translateText(text, zhMode ? "zh" : "en", zhMode ? "en" : "zh");
        translateJobs.set(key, job);
        job.finally(() => translateJobs.delete(key));
      }
      const translated = await job;
      if (fromEl.value.trim() !== text) return true;
      toEl.value = translated;
      toEl.dataset.translatedFrom = key;
      translateNote(form, zhMode ? "已翻譯成英文。" : "Translated into Chinese.");
      return true;
    } catch (err) {
      translateNote(form, zhMode ? "翻譯沒有完成，請再試一次。" : "Translation did not finish. Try again.");
      return false;
    }
  }
  function bindPair(zhEl, enEl) {
    if (!zhEl || !enEl || zhEl.dataset.pairBound) return;
    zhEl.dataset.pairBound = "1";
    let timer = 0;
    const run = () => fillPair(zhEl, enEl);
    [zhEl, enEl].forEach((field) => {
      field.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(run, 700);
      });
      field.addEventListener("blur", run);
    });
  }
  const localeTextCache = new Map();
  function textFitsLocale(text) {
    const value = String(text || "");
    const hasHan = /[\u4e00-\u9fff]/.test(value);
    const hasLatin = /[A-Za-z]/.test(value);
    if (zh()) return !hasLatin || hasHan;
    return !hasHan;
  }
  async function localeText(text) {
    const source = String(text || "");
    if (!source.trim() || textFitsLocale(source)) return source;
    const key = (zh() ? "zh:" : "en:") + source;
    if (localeTextCache.has(key)) return localeTextCache.get(key);
    let job = translateJobs.get("locale:" + key);
    if (!job) {
      job = translateText(source, zh() ? "en" : "zh", zh() ? "zh" : "en");
      translateJobs.set("locale:" + key, job);
      job.finally(() => translateJobs.delete("locale:" + key));
    }
    try {
      const translated = await job;
      localeTextCache.set(key, translated);
      return translated;
    } catch (err) {
      return source;
    }
  }
  window.tzFillPair = fillPair;
  window.tzBindPair = bindPair;
  window.tzLocaleText = localeText;
  const KNOWN_SKUS = {
    "薑汁汽水": "TZ-GA", "ginger ale": "TZ-GA",
    "蔓越莓薑汁汽水": "TZ-CG", "cranberry ginger ale": "TZ-CG",
    "萊姆": "TZ-LM", "lime": "TZ-LM",
    "黑櫻桃": "TZ-BC", "black cherry": "TZ-BC",
    "柳橙": "TZ-OR", "orange": "TZ-OR",
    "葡萄柚": "TZ-GF", "grapefruit": "TZ-GF",
    "檸檬": "TZ-LN", "lemon": "TZ-LN",
    "葡萄": "TZ-GR", "grape": "TZ-GR",
    "水蜜桃": "TZ-PC", "peach": "TZ-PC",
    "芒果": "TZ-MG", "mango": "TZ-MG",
    "鳳梨": "TZ-PN", "pineapple": "TZ-PN",
    "百香果": "TZ-PF", "passion fruit": "TZ-PF",
    "西瓜": "TZ-WM", "watermelon": "TZ-WM",
    "草莓": "TZ-SB", "strawberry": "TZ-SB",
    "藍莓": "TZ-BB", "blueberry": "TZ-BB",
    "青蘋果": "TZ-AP", "green apple": "TZ-AP",
    "蜜瓜": "TZ-HD", "honeydew": "TZ-HD",
    "桂花": "TZ-OS", "osmanthus": "TZ-OS",
    "椰子": "TZ-CC", "coconut": "TZ-CC",
    "薄荷檸檬": "TZ-MT", "lemon mint": "TZ-MT"
  };
  function skuLetters(nameEn) {
    const words = String(nameEn || "").replace(/[^A-Za-z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase().padEnd(2, "X");
    return "";
  }
  function buildSku(nameZh, nameEn, currentId) {
    const known = KNOWN_SKUS[String(nameZh || "").trim()] || KNOWN_SKUS[String(nameEn || "").trim().toLowerCase()];
    const letters = known ? known.slice(3) : skuLetters(nameEn);
    if (!letters) return "";
    const base = known || ("TZ-" + letters);
    const used = state().products.filter((item) => item.id !== currentId).map((item) => String(item.sku || "").toUpperCase());
    if (used.indexOf(base) < 0) return base;
    let n = 2;
    while (used.indexOf(base + n) >= 0) n += 1;
    return base + n;
  }
  function nameOf(item) { return zh() ? item.nameZh : item.nameEn; }
  function categoryLabel(value) {
    if (value === "soda") return t("氣泡汽水", "Sparkling soda");
    if (value === "gift") return t("禮盒", "Gift set");
    return value || t("其他", "Other");
  }
  function statusLabel(value) {
    return ({
      placed: t("待確認付款", "Awaiting payment"),
      paid: t("已確認付款", "Payment confirmed"),
      ready: t("待出貨", "Ready to ship"),
      shipped: t("已出貨", "Shipped"),
      arrived: t("已到貨", "Arrived"),
      completed: t("已完成", "Completed"),
      cancelled: t("已取消", "Cancelled"),
      active: t("上架", "Listed"),
      hidden: t("下架", "Hidden")
    })[value] || value;
  }
  const FEE = 10;
  const SHIP = 80;
  function money(value) {
    const amount = Number(value || 0).toLocaleString();
    return t("台幣 " + amount + " 元", "TWD " + amount);
  }
  function goodsTotal(items) {
    return items.reduce((sum, item) => sum + item.price * item.qty, 0);
  }
  function orderTotal(order) {
    return goodsTotal(order.items) + (order.fee || 0) + (order.shipping || 0);
  }
  function stamp(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    const pad = (value) => String(value).padStart(2, "0");
    return { day: date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()), time: pad(date.getHours()) + ":" + pad(date.getMinutes()) };
  }
  function checkIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "m5 12 4.5 4.5L19 7");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2.6");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }
  function reviewKey(orderId, productId) {
    return orderId + ":" + productId;
  }
  function pendingOrderItems(order, reviewed) {
    if (!order || order.status !== "completed" || !reviewed) return [];
    return (order.items || []).filter((item) => !reviewed.has(reviewKey(order.id, item.id)));
  }
  function orderCard(order, reviewed) {
    const flow = [
      ["placed", "已下單", "Order placed"],
      ["paid", "賣家已確認", "Seller confirmed"],
      ["shipped", "已出貨", "Shipped"],
      ["completed", "已完成", "Completed"]
    ];
    const rank = { placed: 0, paid: 1, ready: 1, shipped: 2, arrived: 2, completed: 3 };
    const history = Array.isArray(order.history) && order.history.length ? order.history : [{ status: "placed", at: order.createdAt }];
    const when = {};
    history.forEach((entry) => { if (entry && entry.status) when[entry.status] = entry.at; });
    const cancelled = order.status === "cancelled";
    const reached = cancelled ? Math.max(0, ...history.filter((entry) => rank[entry.status] != null).map((entry) => rank[entry.status])) : (rank[order.status] == null ? 0 : rank[order.status]);
    const card = el("article", "shop-order track-card");
    const steps = el("div", "track-steps");
    flow.slice(1).forEach(([status, cn, en], index) => {
      const stepRank = index + 1;
      const step = el("div", "track-step" + (reached > stepRank ? " is-done" : reached === stepRank ? " is-current" : ""));
      const dot = el("div", "track-dot");
      if (reached >= stepRank) dot.append(checkIcon());
      step.append(dot, bilingual("span", cn, en, "track-label"));
      steps.append(step);
    });
    card.append(steps);
    const first = order.items[0] || {};
    const product = state().products.find((row) => row.id === first.id);
    const tone = first.tone || (product && product.tone) || "ginger";
    const head = el("div", "track-product");
    const photo = el("div", "shop-line-photo");
    photo.append(canShot(tone));
    const info = el("div");
    const title = first.nameZh ? nameOf(first) : t("商品", "Product");
    info.append(el("strong", "track-name", order.items.length > 1 ? title + t(" 等 " + order.items.length + " 項", " and " + (order.items.length - 1) + " more") : title));
    const sku = first.sku || (product && product.sku) || order.id;
    info.append(el("p", "shop-stock", sku));
    info.append(el("p", "shop-stock", t("賣家 ", "Seller ") + (first.seller || "TzuSpark") + " · " + money(orderTotal(order))));
    const detailButton = el("button", "track-detail");
    detailButton.type = "button";
    detailButton.append(bilingual("span", "訂單詳情", "Order details"));
    head.append(photo, info, detailButton);
    card.append(head);
    const timeline = el("div", "track-timeline");
    const events = flow.slice().reverse();
    if (cancelled) events.unshift(["cancelled", "已取消", "Cancelled"]);
    events.forEach(([status, cn, en]) => {
      const eventRank = rank[status];
      const stateName = status === "cancelled" ? "is-current" : cancelled ? (eventRank <= reached ? "is-done" : "is-wait") : eventRank < reached ? "is-done" : eventRank === reached ? "is-current" : "is-wait";
      const row = el("div", "track-event " + stateName);
      const time = el("div", "track-when");
      const marked = stamp(when[status]);
      if (marked && stateName !== "is-wait") {
        time.append(el("div", "", marked.day));
        time.append(el("div", "", marked.time));
      }
      const rail = el("div", "track-rail");
      rail.append(el("div", "track-node"));
      const label = el("div", "track-event-label");
      label.append(bilingual("strong", cn, en));
      row.append(time, rail, label);
      timeline.append(row);
    });
    card.append(timeline);
    const extra = el("div", "track-extra");
    extra.hidden = true;
    order.items.forEach((item) => extra.append(el("p", "", nameOf(item) + " × " + item.qty + " · " + money(item.price * item.qty))));
    if (order.fee) extra.append(el("p", "", t("平台手續費 ", "Platform fee ") + money(order.fee)));
    if (order.shipMethod) extra.append(el("p", "", t(order.shipMethod === "delivery" ? "宅配 · 運費 " : "面交 · 運費 ", order.shipMethod === "delivery" ? "Delivery · Shipping " : "Pickup · Shipping ") + money(order.shipping || 0)));
    if (order.shipDate) extra.append(el("p", "", t("出貨日期 ", "Ship date ") + order.shipDate + (order.arrivalDate ? t(" · 抵達日期 ", " · Arrival date ") + order.arrivalDate : "")));
    if (order.receiver) {
      extra.append(el("p", "", t("收件人 ", "Recipient ") + order.receiver.name));
      extra.append(el("p", "", t("連絡電話 ", "Phone ") + order.receiver.phone));
      extra.append(el("p", "", t("收件地址 ", "Address ") + order.receiver.address));
    }
    extra.append(el("p", "track-total", t("合計 ", "Total ") + money(orderTotal(order))));
    detailButton.addEventListener("click", () => {
      extra.hidden = !extra.hidden;
      detailButton.replaceChildren(bilingual("span", extra.hidden ? "訂單詳情" : "收合詳情", extra.hidden ? "Order details" : "Hide details"));
    });
    card.append(extra);
    const waiting = pendingOrderItems(order, reviewed);
    if (waiting.length) {
      const reviewButton = el("button", "track-review");
      reviewButton.type = "button";
      reviewButton.append(bilingual("span", "寫下評論", "Write a review"));
      reviewButton.addEventListener("click", () => openOrderReview(order, waiting[0]));
      card.append(reviewButton);
    }
    return card;
  }
  function carts() {
    try { return JSON.parse(localStorage.getItem(CART)) || {}; }
    catch (err) { return {}; }
  }
  function cart(userId) { return carts()[userId] || []; }
  function setCart(userId, items) {
    const all = carts();
    all[userId] = items;
    localStorage.setItem(CART, JSON.stringify(all));
    window.dispatchEvent(new Event("tzuspark-shop"));
  }
  async function who() {
    const client = window.tzCreateClient ? window.tzCreateClient() : null;
    if (!client) return null;
    const session = (await client.auth.getSession()).data.session;
    if (!session) return null;
    const { data } = await client.from("profiles").select("id,email,display_name,role").eq("id", session.user.id).maybeSingle();
    return { id: session.user.id, email: (data && data.email) || session.user.email || "", name: (data && data.display_name) || "", role: (data && data.role) || "visitor" };
  }
  function canOrder(role) {
    return role === "company" || role === "consumer" || role === "admin" || role === "super_admin";
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function bilingual(tag, cn, en, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    const zhSpan = el("span", "zh", cn);
    const enSpan = el("span", "en", en);
    node.append(zhSpan, enSpan);
    return node;
  }

  function mountBuyer(root) {
    if (!root) return;
    const grid = root.querySelector("#shop-grid");
    const count = root.querySelector("#shop-count");
    const cartBox = root.querySelector("#shop-cart");
    const payBox = root.querySelector("#shop-pay");
    const ordersBox = root.querySelector("#shop-orders");
    const note = root.querySelector("#shop-note");
    const cartCount = root.querySelector("#shop-cart-count");
    let person = null;
    let view = "browse";
    const deselected = new Set();
    let editingId = "";
    let draft = null;

    function show(next) {
      view = next;
      root.querySelectorAll("[data-shop]").forEach((button) => {
        button.classList.toggle("is-on", button.getAttribute("data-shop") === next);
      });
      root.querySelector("#shop-browse").hidden = next !== "browse";
      document.body.classList.toggle("order-browse", next === "browse" && root.classList.contains("is-shown"));
      cartBox.hidden = next !== "cart";
      if (payBox) payBox.hidden = next !== "pay";
      ordersBox.hidden = next !== "orders";
      if (next === "cart") renderCart();
      if (next === "pay") {
        renderPay();
        if (payBox) payBox.scrollIntoView({ block: "start" });
      }
      if (next === "orders") renderOrders();
    }
    root.querySelectorAll("[data-shop]").forEach((button) => {
      button.addEventListener("click", () => show(button.getAttribute("data-shop")));
    });
    ["shop-search", "shop-category", "shop-min", "shop-max", "shop-stock"].forEach((id) => {
      const node = root.querySelector("#" + id);
      if (node) node.addEventListener("input", renderGrid);
    });
    root.querySelector("#shop-clear").addEventListener("click", () => {
      root.querySelector("#shop-search").value = "";
      root.querySelector("#shop-category").value = "";
      root.querySelector("#shop-min").value = "";
      root.querySelector("#shop-max").value = "";
      root.querySelector("#shop-stock").checked = false;
      renderGrid();
    });

    let pickedId = "";
    function renderGrid() {
      const data = state();
      const q = root.querySelector("#shop-search").value.trim().toLowerCase();
      const category = root.querySelector("#shop-category").value;
      const min = Number(root.querySelector("#shop-min").value);
      const max = Number(root.querySelector("#shop-max").value);
      const onlyStock = root.querySelector("#shop-stock").checked;
      const rows = data.products.filter((item) => {
        if (item.status !== "active") return false;
        const title = (item.nameZh + " " + item.nameEn + " " + item.sku).toLowerCase();
        if (q && title.indexOf(q) < 0) return false;
        if (category && item.category !== category) return false;
        if (root.querySelector("#shop-min").value !== "" && item.price < min) return false;
        if (root.querySelector("#shop-max").value !== "" && item.price > max) return false;
        if (onlyStock && item.stock < 1) return false;
        return true;
      });
      count.textContent = t("共 " + rows.length + " 項", rows.length + " items");
      grid.replaceChildren();
      if (!rows.length) {
        grid.append(el("p", "shop-empty", t("沒有符合的商品。", "No matching items.")));
        return;
      }
      rows.forEach((item) => {
        const soldOut = item.stock < 1;
        const card = el("article", "shop-card" + (item.id === pickedId ? " is-picked" : "") + (soldOut ? " is-soldout" : ""));
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.setAttribute("aria-pressed", item.id === pickedId ? "true" : "false");
        const tone = tones.indexOf(item.tone) >= 0 ? item.tone : "ginger";
        const photo = el("div", "shop-photo");
        photo.append(productShot(item));
        if (soldOut) photo.append(bilingual("span", "已售完", "Sold out", "shop-soldout"));
        const body = el("div", "shop-body");
        const meta = el("p", "shop-meta", item.sku + "  " + categoryLabel(item.category));
        const title = el("h3", "shop-title", nameOf(item));
        const price = el("p", "shop-price", money(item.price));
        const stock = el("p", "shop-stock", soldOut ? t("已售完 · 賣家：", "Sold out · Seller: ") + item.seller : t("剩下 " + item.stock + " 件 · 賣家：", item.stock + " left · Seller: ") + item.seller);
        const button = el("button", "shop-buy");
        button.type = "button";
        button.append(bilingual("span", soldOut ? "已售完" : (person ? "加入購物車" : "登入後下單"), soldOut ? "Sold out" : (person ? "Add to cart" : "Sign in to order")));
        button.disabled = soldOut;
        function pick(openDetail) {
          pickedId = item.id;
          grid.querySelectorAll(".shop-card").forEach((node) => {
            const on = node === card;
            node.classList.toggle("is-picked", on);
            node.setAttribute("aria-pressed", on ? "true" : "false");
          });
          window.dispatchEvent(new CustomEvent("tzuspark-product", {
            detail: { id: item.id, nameZh: item.nameZh, nameEn: item.nameEn, price: item.price }
          }));
          const fx = document.getElementById("fx");
          if (fx) {
            const box = fx.getBoundingClientRect();
            if (box.bottom < 8 || box.top > window.innerHeight - 8) {
              fx.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
          }
          if (openDetail !== false) openProductDetail(item);
        }
        card.addEventListener("click", () => pick(true));
        card.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            pick(true);
          }
        });
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          pick(false);
          add(item);
        });
        body.append(meta, title, price, stock, button);
        card.append(photo, body);
        grid.append(card);
      });
    }
    async function add(item) {
      person = await who();
      if (!person || !canOrder(person.role)) {
        location.href = "account.html";
        return;
      }
      const items = cart(person.id);
      const found = items.find((line) => line.id === item.id);
      if (found) found.qty += 1;
      else items.push({ id: item.id, qty: 1 });
      const live = state().products.find((row) => row.id === item.id);
      const line = items.find((row) => row.id === item.id);
      if (live && line.qty > live.stock) line.qty = live.stock;
      setCart(person.id, items);
      showAdded();
      renderCartCount();
      show("cart");
    }
    let toastTimer = 0;
    function showAdded() {
      showNotice("已加入購物車", "Added to the cart");
    }
    function showNotice(cn, en, duration) {
      let toast = document.getElementById("shop-toast");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "shop-toast";
        toast.className = "shop-toast";
        toast.setAttribute("role", "status");
        document.body.append(toast);
      }
      toast.textContent = t(cn, en);
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, duration || 2600);
    }
    function renderCartCount() {
      const items = person ? cart(person.id) : [];
      const total = items.reduce((sum, line) => sum + line.qty, 0);
      cartCount.textContent = total ? "(" + total + ")" : "";
    }
    function linePhoto(tone) {
      const photo = el("div", "shop-line-photo");
      photo.append(canShot(tone));
      return photo;
    }
    function cartLines() {
      const data = state();
      return cart(person.id).map((line) => {
        const product = data.products.find((row) => row.id === line.id);
        return product ? { product, qty: line.qty } : null;
      }).filter(Boolean);
    }
    function renderCart() {
      cartBox.replaceChildren();
      cartBox.append(el("p", "shop-fee-banner", t("每筆平台手續費為 " + money(FEE), "The platform fee is " + money(FEE) + " per order.")));
      cartBox.append(bilingual("h2", "購物車", "Shopping cart"));
      if (!person) {
        const p = el("p", "shop-empty");
        p.append(bilingual("span", "登入後才能查看購物車並下單。", "Sign in to see the cart and place an order."));
        const link = document.createElement("a");
        link.href = "account.html";
        link.className = "shop-buy";
        link.append(bilingual("span", "登入", "Sign in"));
        cartBox.append(p, link);
        return;
      }
      const items = cartLines();
      if (!items.length) {
        cartBox.append(el("p", "shop-empty", t("購物車是空的。", "The cart is empty.")));
        return;
      }
      const selectAll = el("label", "shop-select-all");
      const allBox = document.createElement("input");
      allBox.type = "checkbox";
      const picked = items.filter((line) => !deselected.has(line.product.id));
      allBox.checked = picked.length === items.length;
      allBox.addEventListener("change", () => {
        items.forEach((line) => {
          if (allBox.checked) deselected.delete(line.product.id);
          else deselected.add(line.product.id);
        });
        renderCart();
      });
      selectAll.append(allBox, bilingual("span", "全選", "Select all"));
      cartBox.append(selectAll);
      const wrap = el("div", "shop-table-wrap");
      const table = el("div", "shop-table");
      const head = el("div", "shop-table-head");
      [["選取", "Select"], ["商品圖片", "Photo"], ["商品名稱", "Item"], ["數量", "Qty"], ["金額", "Amount"], ["修改", "Edit"], ["刪除", "Delete"]].forEach(([cn, en]) => {
        head.append(bilingual("span", cn, en));
      });
      table.append(head);
      let goods = 0;
      items.forEach((line) => {
        const lineAmount = line.product.price * line.qty;
        if (!deselected.has(line.product.id)) goods += lineAmount;
        const row = el("div", "shop-table-row");
        const pickCell = el("div", "shop-pick");
        const pick = document.createElement("input");
        pick.type = "checkbox";
        pick.checked = !deselected.has(line.product.id);
        pick.setAttribute("aria-label", t("選取", "Select") + " " + nameOf(line.product));
        pick.addEventListener("change", () => {
          if (pick.checked) deselected.delete(line.product.id);
          else deselected.add(line.product.id);
          renderCart();
        });
        pickCell.append(pick);
        const name = el("div", "shop-line-name");
        name.append(el("strong", "", nameOf(line.product)));
        const qtyCell = el("div", "shop-qty");
        if (editingId === line.product.id) {
          const input = document.createElement("input");
          input.type = "number";
          input.min = "1";
          input.max = String(line.product.stock);
          input.value = String(line.qty);
          input.setAttribute("aria-label", t("數量", "Quantity"));
          const commit = () => {
            const nextQty = Math.max(1, Math.min(line.product.stock, Number(input.value) || 1));
            setCart(person.id, cart(person.id).map((item) => item.id === line.product.id ? { id: item.id, qty: nextQty } : item));
            editingId = "";
            renderCart();
            renderCartCount();
          };
          input.addEventListener("change", commit);
          input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          });
          qtyCell.append(input);
          queueMicrotask(() => input.focus());
        } else qtyCell.append(el("span", "", String(line.qty)));
        const edit = el("button", "shop-ghost");
        edit.type = "button";
        edit.append(bilingual("span", editingId === line.product.id ? "儲存" : "修改", editingId === line.product.id ? "Save" : "Edit"));
        edit.addEventListener("click", () => {
          if (editingId === line.product.id) {
            const input = qtyCell.querySelector("input");
            if (input) input.dispatchEvent(new Event("change"));
            return;
          }
          editingId = line.product.id;
          renderCart();
        });
        const remove = el("button", "shop-ghost");
        remove.type = "button";
        remove.append(bilingual("span", "刪除", "Delete"));
        remove.addEventListener("click", () => {
          deselected.delete(line.product.id);
          if (editingId === line.product.id) editingId = "";
          setCart(person.id, cart(person.id).filter((item) => item.id !== line.product.id));
          renderCart();
          renderCartCount();
        });
        row.append(pickCell, linePhoto(line.product.tone), name, qtyCell, el("p", "shop-line-amount", money(lineAmount)), edit, remove);
        table.append(row);
      });
      wrap.append(table);
      const fee = picked.length ? FEE : 0;
      const summary = el("div", "shop-sum-stack");
      summary.append(el("p", "", t("商品金額 " + money(goods), "Items " + money(goods))));
      summary.append(el("p", "", t("平台手續費 " + money(fee), "Platform fee " + money(fee))));
      summary.append(el("p", "shop-due", t("總金額 " + money(goods + fee), "Total " + money(goods + fee))));
      const actions = el("div", "shop-cart-actions");
      const buy = el("button", "shop-buy");
      buy.type = "button";
      buy.append(bilingual("span", "送出訂單", "Place order"));
      buy.addEventListener("click", openPay);
      actions.append(buy);
      cartBox.append(wrap, summary, actions);
    }
    function openPay() {
      const items = cartLines().filter((line) => !deselected.has(line.product.id));
      if (!items.length) {
        note.textContent = t("請先勾選要下單的商品。", "Select an item before placing the order.");
        return;
      }
      const data = state();
      for (const line of items) {
        const product = data.products.find((row) => row.id === line.product.id);
        if (!product || product.stock < line.qty) {
          note.textContent = t("庫存不夠，請調整數量。", "Not enough stock. Adjust the quantity.");
          return;
        }
      }
      note.textContent = t("已登入，可以把商品加入購物車並下單。", "You are signed in. Add items to the cart and place an order.");
      draft = { items: items, method: "pickup", address: { name: "", phone: "", address: "" } };
      show("pay");
    }
    function renderPay() {
      if (!payBox) return;
      payBox.replaceChildren();
      if (!draft || !draft.items.length) {
        show("cart");
        return;
      }
      payBox.append(bilingual("h2", "付款", "Payment"));
      payBox.append(el("p", "shop-lead", t("這是示意的付款畫面，不會真的扣款。送出後，店家會確認訂單。", "This is a sample payment screen and no real charge is made. After you send it, the shop confirms the order.")));
      const wrap = el("div", "shop-table-wrap");
      const table = el("div", "shop-table pay-table");
      const head = el("div", "shop-table-head");
      [["商品圖片", "Photo"], ["商品名稱", "Item"], ["數量", "Qty"], ["商品金額", "Amount"]].forEach(([cn, en]) => head.append(bilingual("span", cn, en)));
      table.append(head);
      let goods = 0;
      draft.items.forEach((line) => {
        const lineAmount = line.product.price * line.qty;
        goods += lineAmount;
        const row = el("div", "shop-table-row");
        const name = el("div", "shop-line-name");
        name.append(el("strong", "", nameOf(line.product)));
        row.append(linePhoto(line.product.tone), name, el("div", "shop-qty", String(line.qty)), el("p", "shop-line-amount", money(lineAmount)));
        table.append(row);
      });
      wrap.append(table);
      const foot = el("div", "pay-foot");
      const ship = el("fieldset", "pay-ship");
      ship.append(bilingual("legend", "運送方式", "Shipping"));
      const hint = el("p", "pay-hint");
      const freight = el("p", "pay-freight");
      const due = el("p", "shop-due");
      const addressBox = el("div", "pay-address");
      addressBox.append(bilingual("p", "宅配資料，三項都必填。", "Delivery details. All three fields are required.", "pay-address-title"));
      function addressField(key, cn, en, kind) {
        const label = document.createElement("label");
        label.append(bilingual("span", cn, en));
        const input = document.createElement(kind === "area" ? "textarea" : "input");
        if (kind !== "area") input.type = kind;
        input.value = draft.address[key] || "";
        input.required = true;
        input.addEventListener("input", () => {
          draft.address[key] = input.value;
          input.classList.toggle("is-missing", !input.value.trim());
          paintTotals();
        });
        label.append(input);
        addressBox.append(label);
      }
      addressField("name", "收件人", "Recipient", "text");
      addressField("phone", "連絡電話", "Phone", "tel");
      addressField("address", "收件地址", "Address", "area");
      const confirm = el("button", "shop-buy");
      confirm.type = "button";
      confirm.append(bilingual("span", "確認付款", "Confirm payment"));
      function deliveryReady() {
        return ["name", "phone", "address"].every((key) => String(draft.address[key] || "").trim());
      }
      function paintTotals() {
        const shipping = draft.method === "delivery" ? SHIP : 0;
        freight.textContent = t("運費 " + money(shipping), "Shipping " + money(shipping));
        freight.classList.toggle("is-on", shipping > 0);
        due.textContent = t("應付金額 " + money(goods + FEE + shipping), "Amount due " + money(goods + FEE + shipping));
        hint.textContent = shipping
          ? t("宅配再加運費 " + money(SHIP) + "。請先填寫收件資料。", "Home delivery adds " + money(SHIP) + ". Enter the delivery details first.")
          : t("面交免運，取貨時間由店家確認。", "Pickup is free. The shop confirms the pickup time.");
        addressBox.hidden = draft.method !== "delivery";
        confirm.disabled = draft.method === "delivery" && !deliveryReady();
      }
      [["pickup", "面交（免運）", "Pickup (free)"], ["delivery", "宅配（運費 " + money(SHIP) + "）", "Delivery (shipping " + money(SHIP) + ")"]].forEach(([value, cn, en]) => {
        const label = el("label");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "shop-ship";
        radio.value = value;
        radio.checked = draft.method === value;
        radio.addEventListener("change", () => {
          draft.method = value;
          paintTotals();
          if (value === "delivery") addressBox.scrollIntoView({ block: "nearest" });
        });
        label.append(radio, bilingual("span", cn, en));
        ship.append(label);
      });
      ship.append(hint, addressBox);
      const summary = el("div", "shop-sum-stack");
      summary.append(el("p", "", t("商品金額 " + money(goods), "Items " + money(goods))));
      summary.append(el("p", "", t("平台費用 " + money(FEE), "Platform fee " + money(FEE))));
      summary.append(freight, due);
      paintTotals();
      foot.append(ship, summary);
      const actions = el("div", "pay-actions");
      const back = el("button", "shop-back");
      back.type = "button";
      back.append(bilingual("span", "返回購物車", "Back to cart"));
      back.addEventListener("click", () => show("cart"));
      confirm.addEventListener("click", () => {
        if (draft.method === "delivery" && !deliveryReady()) {
          note.textContent = t("請填寫收件人、連絡電話與收件地址。", "Enter the recipient, phone, and address.");
          addressBox.querySelectorAll("input, textarea").forEach((input) => input.classList.toggle("is-missing", !input.value.trim()));
          return;
        }
        checkout(draft.items, draft.method);
      });
      actions.append(back, confirm);
      payBox.append(wrap, foot, actions);
    }
    function checkout(items, method) {
      if (!person || !canOrder(person.role)) {
        location.href = "account.html";
        return;
      }
      const data = state();
      for (const line of items) {
        const product = data.products.find((row) => row.id === line.product.id);
        if (!product || product.stock < line.qty) {
          note.textContent = t("庫存不夠，請調整數量。", "Not enough stock. Adjust the quantity.");
          show("cart");
          return;
        }
      }
      const shipping = method === "delivery" ? SHIP : 0;
      let receiver = null;
      if (method === "delivery") {
        const info = draft && draft.address;
        const name = info && String(info.name || "").trim();
        const phone = info && String(info.phone || "").trim();
        const address = info && String(info.address || "").trim();
        if (!name || !phone || !address) {
          note.textContent = t("請填寫收件人、連絡電話與收件地址。", "Enter the recipient, phone, and address.");
          return;
        }
        receiver = { name: name, phone: phone, address: address };
      }
      const order = {
        id: "TS" + Date.now().toString(36).toUpperCase(),
        buyerId: person.id,
        buyerName: person.name || person.email,
        buyerEmail: person.email,
        status: "placed",
        fee: FEE,
        shipping: shipping,
        shipMethod: method,
        receiver: receiver,
        createdAt: new Date().toISOString(),
        history: [{ status: "placed", at: new Date().toISOString() }],
        items: items.map((line) => ({
          id: line.product.id,
          sku: line.product.sku,
          tone: line.product.tone,
          nameZh: line.product.nameZh,
          nameEn: line.product.nameEn,
          price: line.product.price,
          qty: line.qty,
          seller: line.product.seller
        }))
      };
      const bought = new Set(items.map((line) => line.product.id));
      items.forEach((line) => {
        const product = data.products.find((row) => row.id === line.product.id);
        product.stock -= line.qty;
        product.sold += line.qty;
        deselected.delete(line.product.id);
      });
      data.orders.unshift(order);
      save(data);
      setCart(person.id, cart(person.id).filter((item) => !bought.has(item.id)));
      draft = null;
      note.textContent = t("已登入，可以把商品加入購物車並下單。", "You are signed in. Add items to the cart and place an order.");
      showNotice("已送出，等待店家確認訂單。", "Sent. Waiting for the shop to confirm the order.", 4500);
      renderCartCount();
      show("orders");
    }
    async function renderOrders() {
      ordersBox.replaceChildren();
      ordersBox.append(bilingual("h2", "我的訂單", "My orders"));
      if (!person) {
        ordersBox.append(el("p", "shop-empty", t("登入後可以查看自己的訂單。", "Sign in to see your orders.")));
        return;
      }
      const rows = state().orders.filter((order) => order.buyerId === person.id);
      if (!rows.length) {
        ordersBox.append(el("p", "shop-empty", t("還沒有訂單。", "No orders yet.")));
        return;
      }
      const reviewed = new Set((await fetchOwnReviews(person.id)).map((row) => reviewKey(row.order_id, row.product_id)));
      rows.forEach((order) => ordersBox.append(orderCard(order, reviewed)));
    }
    function syncCategoryLabels() {
      const category = root.querySelector("#shop-category");
      if (!category) return;
      const current = category.value;
      [["", "全部分類", "All categories"], ["soda", "氣泡汽水", "Sparkling soda"], ["gift", "禮盒", "Gift set"]].forEach(([value, cn, en]) => {
        const option = category.querySelector('option[value="' + value + '"]');
        if (option) option.textContent = t(cn, en);
      });
      category.value = current;
    }
    async function refresh() {
      person = await who();
      syncCategoryLabels();
      note.textContent = person && canOrder(person.role)
        ? t("已登入，可以把商品加入購物車並下單。", "You are signed in. Add items to the cart and place an order.")
        : t("訪客可以瀏覽。請用公司或一般消費者身分登入後再下單。", "Visitors can browse. Sign in as a company or a customer to order.");
      renderCartCount();
      renderGrid();
      if (view === "cart") renderCart();
      if (view === "pay") renderPay();
      if (view === "orders") renderOrders();
    }
    document.addEventListener("tzuspark-locale", refresh);
    window.addEventListener("tzuspark-shop", () => {
      if (view === "browse") renderGrid();
      if (view === "orders") renderOrders();
    });
    refresh();
  }

  function mountSeller(root) {
    if (!root || root.dataset.ready) return;
    root.dataset.ready = "1";
    const form = root.querySelector("#shop-form");
    const body = root.querySelector("#shop-inventory");
    const orders = root.querySelector("#shop-seller-orders");
    const alerts = root.querySelector("#shop-stock-alerts");
    const alertCount = root.querySelector("#stock-alert-count");
    const LOW_STOCK = 8;
    let sellerId = "";
    let deskNote = "";
    let deskTimer = 0;
    who().then((person) => {
      sellerId = person && person.id ? person.id : "";
      paintStockAlerts();
    });
    function lowStockItems() {
      return state().products.filter((item) => item.status === "active" && Number(item.stock) <= LOW_STOCK)
        .sort((a, b) => Number(a.stock) - Number(b.stock) || nameOf(a).localeCompare(nameOf(b)));
    }
    function stockAlertKey() {
      return "tzuspark-stock-alerts-seen-" + (sellerId || "guest");
    }
    function readStockAlertSeen() {
      try { return JSON.parse(localStorage.getItem(stockAlertKey()) || "{}"); }
      catch (error) { return {}; }
    }
    function unreadStockAlerts() {
      const seen = readStockAlertSeen();
      return lowStockItems().filter((item) => Number(seen[item.id]) !== Number(item.stock));
    }
    function paintStockAlertCount() {
      if (!alertCount) return;
      const unread = unreadStockAlerts().length;
      alertCount.hidden = unread < 1;
      alertCount.textContent = unread > 99 ? "99+" : String(unread);
    }
    function markStockAlertsRead() {
      const seen = {};
      lowStockItems().forEach((item) => { seen[item.id] = Number(item.stock); });
      localStorage.setItem(stockAlertKey(), JSON.stringify(seen));
      paintStockAlertCount();
    }
    function paintStockAlerts() {
      paintStockAlertCount();
      if (!alerts) return;
      const rows = lowStockItems();
      const seen = readStockAlertSeen();
      alerts.replaceChildren();
      if (!rows.length) {
        alerts.append(el("p", "hint", t("目前沒有低庫存商品。", "No products are low on stock.")));
        return;
      }
      rows.forEach((item) => {
        const unread = Number(seen[item.id]) !== Number(item.stock);
        const row = el("article", "shop-alert-item" + (unread ? " is-unread" : ""));
        const copy = el("div");
        copy.append(el("h3", "", nameOf(item)));
        copy.append(el("p", "", item.sku + " · " + (item.stock < 1 ? t("已售完", "Sold out") : t("庫存不足", "Low stock"))));
        const stock = el("p", "shop-alert-stock", item.stock < 1 ? t("剩下 0 件", "0 left") : t("剩下 " + item.stock + " 件", item.stock + " left"));
        row.append(copy, stock);
        alerts.append(row);
      });
    }
    function notify(cn, en) {
      deskNote = t(cn, en);
      clearTimeout(deskTimer);
      deskTimer = setTimeout(() => {
        deskNote = "";
        render();
      }, 4200);
    }
    bindPair(form.elements.nameZh, form.elements.nameEn);
    bindPair(form.elements.descZh, form.elements.descEn);
    function syncSku() {
      const currentId = form.elements.id.value;
      const existing = currentId ? state().products.find((item) => item.id === currentId) : null;
      const nameZh = form.elements.nameZh.value.trim();
      const nameEn = form.elements.nameEn.value.trim();
      if (existing && nameZh === existing.nameZh && (!nameEn || nameEn === existing.nameEn)) {
        form.elements.sku.value = existing.sku || "";
        return;
      }
      form.elements.sku.value = buildSku(nameZh, nameEn, currentId);
    }
    let skuTimer = 0;
    function queueSku() {
      clearTimeout(skuTimer);
      skuTimer = setTimeout(async () => {
        await fillPair(form.elements.nameZh, form.elements.nameEn);
        syncSku();
      }, 750);
      syncSku();
    }
    form.elements.nameZh.addEventListener("input", queueSku);
    form.elements.nameEn.addEventListener("input", queueSku);
    form.elements.nameZh.addEventListener("blur", queueSku);
    form.elements.nameEn.addEventListener("blur", queueSku);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const ready = await fillPair(form.elements.nameZh, form.elements.nameEn) && await fillPair(form.elements.descZh, form.elements.descEn);
      if (!ready || !form.elements.nameZh.value.trim() || !form.elements.nameEn.value.trim()) return;
      syncSku();
      const data = state();
      const current = form.elements.id.value;
      const product = {
        id: current || id(),
        sku: form.elements.sku.value.trim() || buildSku(form.elements.nameZh.value.trim(), form.elements.nameEn.value.trim(), current) || ("TZ-" + Math.random().toString(36).slice(2, 5).toUpperCase()),
        nameZh: form.elements.nameZh.value.trim(),
        nameEn: form.elements.nameEn.value.trim() || form.elements.nameZh.value.trim(),
        category: form.elements.category.value,
        price: Math.max(0, Number(form.elements.price.value) || 0),
        stock: Math.max(0, Number(form.elements.stock.value) || 0),
        sold: 0,
        descZh: form.elements.descZh.value.trim(),
        descEn: form.elements.descEn.value.trim(),
        tone: form.elements.tone.value,
        status: form.elements.status.value,
        seller: "TzuSpark",
        imageUrl: ""
      };
      const existing = data.products.find((row) => row.id === product.id);
      if (existing) {
        product.sold = existing.sold;
        product.imageUrl = existing.imageUrl || "";
      }
      const photo = form.elements.photo && form.elements.photo.files && form.elements.photo.files[0];
      if (photo) {
        const client = window.tzCreateClient ? window.tzCreateClient() : null;
        if (!client) {
          notify("還沒連上資料庫，照片沒有上傳。", "The database is not connected, so the photo was not uploaded.");
        } else {
          const ext = (photo.name.split(".").pop() || "jpg").toLowerCase();
          const path = product.id + "-" + Date.now() + "." + ext;
          const uploaded = await client.storage.from("shop-images").upload(path, photo, { upsert: true, contentType: photo.type });
          if (uploaded.error) notify("照片上傳失敗。請先在 Supabase 執行 schema-checklist.sql。", "Photo upload failed. Run schema-checklist.sql in Supabase first.");
          else product.imageUrl = client.storage.from("shop-images").getPublicUrl(path).data.publicUrl;
        }
      }
      const before = existing ? (existing.nameZh + " / " + existing.price + " / " + existing.stock) : "";
      if (existing) Object.assign(existing, product);
      else data.products.unshift(product);
      save(data);
      logShop(existing ? "update" : "insert",
        (existing ? "修改" : "新增") + "商品「" + product.nameZh + "」。",
        (existing ? "Updated" : "Added") + " product \"" + product.nameEn + "\".",
        before, before, product.nameZh + " / " + product.price + " / " + product.stock, product.nameEn + " / " + product.price + " / " + product.stock);
      form.reset();
      form.elements.id.value = "";
      render();
    });
    root.querySelector("#shop-form-clear").addEventListener("click", () => {
      form.reset();
      form.elements.id.value = "";
    });
    function showShopTab(name) {
      root.querySelectorAll("[data-shop-tab]").forEach((button) => {
        button.classList.toggle("is-on", button.getAttribute("data-shop-tab") === name);
      });
      root.querySelectorAll("[data-shop-pane]").forEach((pane) => {
        pane.hidden = pane.getAttribute("data-shop-pane") !== name;
      });
      if (name === "alerts") markStockAlertsRead();
      paintStockAlerts();
    }
    root.querySelectorAll("[data-shop-tab]").forEach((button) => {
      button.addEventListener("click", () => showShopTab(button.getAttribute("data-shop-tab")));
    });
    function paintSellerFormLabels() {
      const form = root.querySelector("#shop-form");
      if (!form) return;
      const category = form.elements.category;
      if (category) {
        const current = category.value;
        [["soda", "氣泡汽水", "Sparkling soda"], ["gift", "禮盒", "Gift set"]].forEach(([value, cn, en]) => {
          const option = category.querySelector('option[value="' + value + '"]');
          if (option) option.textContent = t(cn, en);
        });
        category.value = current;
      }
      const tone = form.elements.tone;
      if (tone) {
        const current = tone.value;
        [
          ["ginger", "薑汁", "Ginger"], ["cran", "蔓越莓", "Cranberry"], ["lime", "萊姆", "Lime"],
          ["cherry", "黑櫻桃", "Cherry"], ["orange", "柳橙", "Orange"], ["grapefruit", "葡萄柚", "Grapefruit"],
          ["lemon", "檸檬", "Lemon"], ["grape", "葡萄", "Grape"], ["peach", "水蜜桃", "Peach"],
          ["mango", "芒果", "Mango"], ["pineapple", "鳳梨", "Pineapple"], ["passion", "百香果", "Passion Fruit"],
          ["watermelon", "西瓜", "Watermelon"], ["strawberry", "草莓", "Strawberry"], ["blueberry", "藍莓", "Blueberry"],
          ["apple", "青蘋果", "Green Apple"], ["honeydew", "蜜瓜", "Honeydew"], ["osmanthus", "桂花", "Osmanthus"],
          ["coconut", "椰子", "Coconut"], ["mint", "薄荷檸檬", "Lemon Mint"]
        ].forEach(([value, cn, en]) => {
          const option = tone.querySelector('option[value="' + value + '"]');
          if (option) option.textContent = t(cn, en);
        });
        tone.value = current;
      }
      const listing = form.elements.status;
      if (listing) {
        const current = listing.value;
        [["active", "上架", "Listed"], ["hidden", "下架", "Hidden"]].forEach(([value, cn, en]) => {
          const option = listing.querySelector('option[value="' + value + '"]');
          if (option) option.textContent = t(cn, en);
        });
        listing.value = current;
      }
    }
    function paintStockTools() {
      paintSellerFormLabels();
      const sort = root.querySelector("#stock-sort");
      const status = root.querySelector("#stock-status");
      if (sort) {
        const current = sort.value || "name";
        [["name", "名稱", "Name"], ["price", "價格", "Price"], ["stock", "可售", "Available"], ["sold", "已購買", "Purchased"]].forEach(([value, cn, en], index) => {
          if (sort.options[index]) sort.options[index].textContent = t(cn, en);
        });
        sort.value = current;
      }
      if (status) {
        const current = status.value;
        [["", "全部", "All"], ["active", "上架", "Listed"], ["hidden", "下架", "Hidden"]].forEach(([value, cn, en], index) => {
          if (status.options[index]) status.options[index].textContent = t(cn, en);
        });
        status.value = current;
      }
    }
    function visibleProducts() {
      const query = ((root.querySelector("#stock-search") || {}).value || "").trim().toLowerCase();
      const sortKey = ((root.querySelector("#stock-sort") || {}).value || "name");
      const statusKey = ((root.querySelector("#stock-status") || {}).value || "");
      return state().products.filter((item) => {
        const hay = ((item.nameZh || "") + " " + (item.nameEn || "") + " " + (item.sku || "")).toLowerCase();
        return (!query || hay.indexOf(query) >= 0) && (!statusKey || item.status === statusKey);
      }).sort((a, b) => {
        if (sortKey === "price") return Number(a.price) - Number(b.price);
        if (sortKey === "stock") return Number(a.stock) - Number(b.stock);
        if (sortKey === "sold") return Number(b.sold) - Number(a.sold);
        return nameOf(a).localeCompare(nameOf(b), zh() ? "zh-Hant" : "en");
      });
    }
    function openCsvDialog() {
      const fields = [
        ["name", "項目", "Item", (item) => nameOf(item)],
        ["price", "價格", "Price", (item) => item.price],
        ["stock", "庫存", "Inventory", (item) => item.stock + item.sold],
        ["sold", "已購買", "Purchased", (item) => item.sold],
        ["available", "可售", "Available", (item) => item.stock],
        ["status", "狀態", "Status", (item) => statusLabel(item.status)]
      ];
      const overlay = el("div", "ship-dialog");
      const card = el("div", "ship-card");
      card.append(el("h3", "", t("選擇要下載的欄位", "Choose columns to download")));
      card.append(el("p", "", t("勾選後再下載 CSV。", "Check the columns, then download the CSV.")));
      const box = el("div", "csv-fields");
      fields.forEach(([key, cn, en]) => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = true;
        input.dataset.field = key;
        label.append(input, document.createTextNode(t(cn, en)));
        box.append(label);
      });
      const note = el("p", "hint", "");
      const actions = el("div", "ship-actions");
      const confirm = el("button", "btn btn-fill", t("下載", "Download"));
      confirm.type = "button";
      const cancel = el("button", "btn btn-line", t("取消", "Cancel"));
      cancel.type = "button";
      cancel.addEventListener("click", () => overlay.remove());
      confirm.addEventListener("click", () => {
        const picked = fields.filter(([key]) => {
          const input = box.querySelector('[data-field="' + key + '"]');
          return input && input.checked;
        });
        if (!picked.length) {
          note.textContent = t("請至少勾選一個欄位。", "Select at least one column.");
          return;
        }
        const rows = [picked.map((field) => t(field[1], field[2]))].concat(visibleProducts().map((item) => picked.map((field) => field[3](item))));
        downloadCsv("tzuspark-inventory.csv", rows);
        overlay.remove();
      });
      actions.append(confirm, cancel);
      card.append(box, note, actions);
      overlay.append(card);
      overlay.addEventListener("click", (event) => { if (event.target === overlay) overlay.remove(); });
      document.body.append(overlay);
    }
    ["stock-search", "stock-sort", "stock-status"].forEach((id) => {
      const field = root.querySelector("#" + id);
      if (field) field.addEventListener("input", render);
      if (field) field.addEventListener("change", render);
    });
    const stockCsv = root.querySelector("#stock-csv");
    if (stockCsv) stockCsv.addEventListener("click", openCsvDialog);
    const orderCsv = root.querySelector("#order-csv");
    if (orderCsv) orderCsv.addEventListener("click", () => {
      const rows = [[t("訂單編號", "Order"), t("買家", "Buyer"), t("狀態", "Status"), t("金額", "Amount"), t("下單時間", "Placed")]].concat(state().orders.map((order) => [order.id, order.buyerName || order.buyerEmail || "", statusLabel(order.status), orderTotal(order), order.createdAt || ""]));
      downloadCsv("tzuspark-orders.csv", rows);
    });
    function render() {
      paintStockTools();
      const alertsPane = root.querySelector('[data-shop-pane="alerts"]');
      if (alertsPane && !alertsPane.hidden) markStockAlertsRead();
      paintStockAlerts();
      const data = state();
      body.replaceChildren();
      visibleProducts().forEach((item) => {
        const row = document.createElement("tr");
        [nameOf(item), money(item.price), String(item.stock + item.sold), String(item.sold), String(item.stock), statusLabel(item.status)].forEach((value) => {
          row.append(el("td", "", value));
        });
        const actions = el("td", "shop-actions");
        const edit = el("button", "btn btn-line", t("編輯", "Edit"));
        edit.type = "button";
        edit.addEventListener("click", () => {
          form.elements.id.value = item.id;
          form.elements.sku.value = item.sku;
          form.elements.nameZh.value = item.nameZh;
          form.elements.nameEn.value = item.nameEn;
          form.elements.category.value = item.category;
          form.elements.price.value = item.price;
          form.elements.stock.value = item.stock;
          form.elements.descZh.value = item.descZh;
          form.elements.descEn.value = item.descEn;
          form.elements.tone.value = item.tone;
          form.elements.status.value = item.status;
          showShopTab("list");
        });
        const hide = el("button", "btn btn-line", item.status === "active" ? t("下架", "Hide") : t("上架", "List"));
        hide.type = "button";
        hide.addEventListener("click", () => {
          const before = item.status;
          item.status = item.status === "active" ? "hidden" : "active";
          save(data);
          logShop("update", "將商品「" + item.nameZh + "」從「" + (before === "active" ? "上架" : "下架") + "」改為「" + (item.status === "active" ? "上架" : "下架") + "」。", "Changed product \"" + item.nameEn + "\" from \"" + (before === "active" ? "Listed" : "Hidden") + "\" to \"" + (item.status === "active" ? "Listed" : "Hidden") + "\".", before === "active" ? "上架" : "下架", before === "active" ? "Listed" : "Hidden", item.status === "active" ? "上架" : "下架", item.status === "active" ? "Listed" : "Hidden");
          render();
        });
        const remove = el("button", "btn btn-line", t("刪除", "Delete"));
        remove.type = "button";
        remove.addEventListener("click", async () => {
          if (!window.confirm(t("確定刪除「" + item.nameZh + "」？", "Delete \"" + item.nameEn + "\"?"))) return;
          data.products = data.products.filter((row) => row.id !== item.id);
          save(data);
          const client = window.tzCreateClient ? window.tzCreateClient() : null;
          if (client) await client.from("shop_products").delete().eq("id", item.id);
          logShop("delete", "刪除商品「" + item.nameZh + "」。", "Deleted product \"" + item.nameEn + "\".", item.nameZh, item.nameEn, "", "");
          render();
        });
        actions.append(edit, hide, remove);
        row.append(actions);
        body.append(row);
      });
      orders.replaceChildren();
      if (deskNote) orders.append(el("p", "desk-note", deskNote));
      if (!data.orders.length) {
        orders.append(el("p", "hint", t("還沒有買家訂單。", "No buyer orders yet.")));
        return;
      }
      const wrap = el("div", "desk-wrap");
      const table = document.createElement("table");
      table.className = "desk-table";
      const head = document.createElement("thead");
      const headRow = document.createElement("tr");
      [["訂單編號", "Order no."], ["買家", "Buyer"], ["賣家", "Seller"], ["狀態", "Status"], ["金額", "Amount"], ["下單時間", "Placed"], ["明細", "Details"], ["訂單處理狀態", "Order action"]].forEach(([cn, en]) => {
        headRow.append(el("th", "", t(cn, en)));
      });
      head.append(headRow);
      const tableBody = document.createElement("tbody");
      data.orders.forEach((order) => {
        const row = document.createElement("tr");
        const when = stamp(order.createdAt);
        const sellerName = (order.items[0] && order.items[0].seller) || "TzuSpark";
        const detail = el("td", "desk-detail");
        order.items.forEach((item) => detail.append(el("div", "", nameOf(item) + " × " + item.qty)));
        if (order.shipMethod === "delivery" && order.receiver) detail.append(el("div", "", t("宅配 · ", "Delivery · ") + order.receiver.name + " · " + order.receiver.phone + " · " + order.receiver.address));
        else if (order.shipMethod === "pickup") detail.append(el("div", "", t("面交", "Pickup")));
        else if (order.shipMethod === "delivery") detail.append(el("div", "", t("宅配", "Delivery")));
        if (order.shipDate) detail.append(el("div", "", t("出貨日期 ", "Ship date ") + order.shipDate + t(" · 抵達日期 ", " · Arrival date ") + (order.arrivalDate || "")));
        const actionCell = document.createElement("td");
        const action = orderAction(order);
        if (!action) actionCell.append(el("span", "desk-dash", "—"));
        else {
          const button = el("button", "desk-action", t(action.cn, action.en));
          button.type = "button";
          button.addEventListener("click", () => {
            if (action.status === "ready") openShipDialog(order);
            else moveOrder(order, action.status, action.notice);
          });
          actionCell.append(button);
        }
        [order.id, order.buyerName || order.buyerEmail || "—", sellerName, statusLabel(order.status), money(orderTotal(order)), when ? when.day + " " + when.time : ""].forEach((value) => {
          row.append(el("td", "", value));
        });
        row.append(detail, actionCell);
        tableBody.append(row);
      });
      table.append(head, tableBody);
      wrap.append(table);
      orders.append(wrap);
    }
    function orderAction(order) {
      return ({
        placed: { status: "paid", cn: "確認付款", en: "Confirm payment", notice: ["訂單狀態已更新。", "Order status updated."] },
        paid: { status: "ready", cn: "標記可出貨", en: "Mark ready to ship" },
        ready: { status: "shipped", cn: "確認出貨", en: "Confirm shipment", notice: ["訂單狀態已更新。", "Order status updated."] },
        shipped: { status: "arrived", cn: "標記已到貨", en: "Mark arrived", notice: ["訂單狀態已更新。", "Order status updated."] },
        arrived: { status: "completed", cn: "標記訂單完成", en: "Mark complete", notice: ["訂單狀態已更新。", "Order status updated."] }
      })[order.status] || null;
    }
    function moveOrder(order, status, notice, extra) {
      const data = state();
      const live = data.orders.find((row) => row.id === order.id);
      if (!live) return;
      if (!Array.isArray(live.history)) live.history = [{ status: "placed", at: live.createdAt }];
      live.history.push({ status: status, at: new Date().toISOString() });
      live.status = status;
      if (extra) Object.assign(live, extra);
      save(data);
      noticeBuyer(live, status);
      logShop("update", "將訂單「" + live.id + "」更新為「" + status + "」。", "Updated order \"" + live.id + "\" to \"" + status + "\".", order.status, order.status, status, status);
      if (notice) notify(notice[0], notice[1]);
      render();
    }
    function dayKey(date) {
      const pad = (value) => String(value).padStart(2, "0");
      return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
    }
    function openShipDialog(order) {
      const created = new Date(order.createdAt);
      const orderDay = dayKey(created);
      const next = new Date(created.getTime());
      next.setDate(next.getDate() + 1);
      const arrivalFloor = dayKey(next);
      const overlay = el("div", "ship-dialog");
      const card = el("div", "ship-card");
      card.append(el("h3", "", t("標記可出貨", "Mark ready to ship")));
      card.append(el("p", "", order.id + " · " + order.items.map((item) => nameOf(item) + " × " + item.qty).join(t("、", ", "))));
      if (order.shipMethod === "delivery" && order.receiver) card.append(el("p", "", order.receiver.name + " · " + order.receiver.phone + " · " + order.receiver.address));
      else if (order.shipMethod === "pickup") card.append(el("p", "", t("面交", "Pickup")));
      card.append(el("p", "", t("出貨日最早可選下單當天。抵達日最早為下單隔天，更早的日期不能選。", "The ship date can start on the order day. The arrival date starts the next day. Earlier dates cannot be selected.")));
      const shipLabel = document.createElement("label");
      shipLabel.append(bilingual("span", "出貨日期", "Ship date"));
      const shipInput = document.createElement("input");
      shipInput.type = "date";
      shipInput.min = orderDay;
      shipInput.value = orderDay;
      shipLabel.append(shipInput);
      const arriveLabel = document.createElement("label");
      arriveLabel.append(bilingual("span", "抵達日期", "Arrival date"));
      const arriveInput = document.createElement("input");
      arriveInput.type = "date";
      arriveInput.min = arrivalFloor;
      arriveInput.value = arrivalFloor;
      arriveLabel.append(arriveInput);
      shipInput.addEventListener("change", () => {
        const floor = shipInput.value && shipInput.value > arrivalFloor ? shipInput.value : arrivalFloor;
        arriveInput.min = floor;
        if (!arriveInput.value || arriveInput.value < floor) arriveInput.value = floor;
      });
      const actions = el("div", "ship-actions");
      const confirm = el("button", "desk-action", t("確認日期", "Confirm dates"));
      confirm.type = "button";
      const cancel = el("button", "btn btn-line", t("取消", "Cancel"));
      cancel.type = "button";
      cancel.addEventListener("click", () => overlay.remove());
      confirm.addEventListener("click", () => {
        if (!shipInput.value || shipInput.value < orderDay || !arriveInput.value || arriveInput.value < arriveInput.min) {
          notify("請選擇有效的出貨日期與抵達日期。", "Choose a valid ship date and arrival date.");
          render();
          return;
        }
        overlay.remove();
        moveOrder(order, "ready", ["已標記可出貨，並記錄出貨日期與抵達日期。", "Marked ready to ship, with the ship date and arrival date saved."], { shipDate: shipInput.value, arrivalDate: arriveInput.value });
      });
      actions.append(confirm, cancel);
      card.append(shipLabel, arriveLabel, actions);
      overlay.append(card);
      overlay.addEventListener("click", (event) => { if (event.target === overlay) overlay.remove(); });
      document.body.append(overlay);
    }
    document.addEventListener("tzuspark-locale", render);
    document.addEventListener("tz-locale", render);
    window.addEventListener("tzuspark-shop", render);
    render();
  }

  let orderMount = null;
  async function mountOrders(root, userId) {
    if (!root) return;
    orderMount = { root, userId };
    root.replaceChildren();
    const rows = state().orders.filter((order) => order.buyerId === userId);
    if (!rows.length) {
      root.append(el("p", "shop-empty", t("還沒有訂購的商品。到產品訂購下單後，進度會顯示在這裡。", "No orders yet. Place one from the shop, and the progress shows up here.")));
      return;
    }
    const reviewed = new Set((await fetchOwnReviews(userId)).map((row) => reviewKey(row.order_id, row.product_id)));
    if (!orderMount || orderMount.root !== root) return;
    rows.forEach((order) => root.append(orderCard(order, reviewed)));
  }
  async function refreshMountedOrders() {
    if (orderMount && orderMount.root) await mountOrders(orderMount.root, orderMount.userId);
    window.dispatchEvent(new Event("tzuspark-shop"));
  }
  function openOrderReview(order, item) {
    openReviewDialog({ order, item }, async (points) => {
      const total = typeof points === "number" && points > 0 ? points : await fetchPoints(order.buyerId);
      window.dispatchEvent(new CustomEvent("tzuspark-review", { detail: { points: total } }));
      await refreshMountedOrders();
      const reviewed = new Set((await fetchOwnReviews(order.buyerId)).map((row) => reviewKey(row.order_id, row.product_id)));
      const next = pendingOrderItems(order, reviewed)[0];
      if (next) openOrderReview(order, next);
    });
  }

  function reviewClient() {
    return window.tzCreateClient ? window.tzCreateClient() : null;
  }
  function starLabel(value) {
    const score = Number(value) || 0;
    return score ? score.toFixed(1) : t("尚無評分", "No ratings yet");
  }
  function average(rows, key) {
    if (!rows.length) return 0;
    return rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0) / rows.length;
  }
  async function fetchReviews(productId) {
    const client = reviewClient();
    if (!client) return [];
    let query = client.from("shop_reviews").select("id,order_id,product_id,user_id,reviewer_name,product_stars,service_stars,seller_stars,comment,created_at").order("created_at", { ascending: false });
    if (productId) query = query.eq("product_id", productId);
    const { data, error } = await query;
    if (error) return [];
    return data || [];
  }
  async function fetchOwnReviews(userId) {
    const client = reviewClient();
    if (!client || !userId) return [];
    const { data, error } = await client.from("shop_reviews").select("order_id,product_id").eq("user_id", userId);
    if (error) return [];
    return data || [];
  }
  async function fetchPoints(userId) {
    const client = reviewClient();
    if (!client || !userId) return 0;
    const { data, error } = await client.from("review_points").select("points").eq("user_id", userId).maybeSingle();
    if (error || !data) return 0;
    return Number(data.points) || 0;
  }
  function paintStars(host, value) {
    host.replaceChildren();
    const score = Math.round(Number(value) || 0);
    for (let i = 1; i <= 5; i += 1) host.append(el("span", i <= score ? "review-score" : "", i <= score ? "★" : "☆"));
  }
  function starGlyphs(value) {
    const score = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
    return "★".repeat(score) + "☆".repeat(5 - score);
  }
  function starPicker(labelCn, labelEn) {
    const wrap = el("div");
    wrap.append(el("p", "", t(labelCn, labelEn)));
    const row = el("div", "review-stars");
    let value = 0;
    const buttons = [];
    for (let i = 1; i <= 5; i += 1) {
      const button = el("button", "", "★");
      button.type = "button";
      button.setAttribute("aria-label", t(labelCn + " " + i + " 星", labelEn + " " + i + " stars"));
      button.addEventListener("click", () => {
        value = i;
        buttons.forEach((node, index) => node.classList.toggle("is-on", index < value));
      });
      buttons.push(button);
      row.append(button);
    }
    wrap.append(row);
    return { wrap, value: () => value };
  }
  function reviewCard(row, product) {
    const item = el("article", "review-item");
    const name = product ? nameOf(product) : row.product_id;
    item.append(el("strong", "", (row.reviewer_name || t("使用者", "Customer")) + " · " + name));
    const stars = el("p", "review-score");
    paintStars(stars, row.product_stars);
    item.append(stars);
    item.append(el("p", "", t("商品 ", "Product ") + row.product_stars + t(" · 服務 ", " · Service ") + row.service_stars + t(" · 賣家 ", " · Seller ") + row.seller_stars));
    if (row.comment) item.append(el("p", "", row.comment));
    return item;
  }
  async function openProductDetail(item) {
    document.querySelectorAll(".review-dialog[data-product-detail]").forEach((node) => node.remove());
    const overlay = el("div", "review-dialog");
    overlay.dataset.productDetail = "1";
    const card = el("div", "review-card");
    card.append(el("h2", "", nameOf(item)));
    card.append(el("p", "", money(item.price) + " · " + (item.sku || "") + (item.stock < 1 ? t(" · 已售完", " · Sold out") : "")));
    const desc = zh() ? item.descZh : item.descEn;
    if (desc) card.append(el("p", "", desc));
    const ratingTitle = el("h3", "", t("商品評分 Product Ratings", "Product Ratings"));
    ratingTitle.textContent = t("商品評分", "Product Ratings");
    card.append(ratingTitle);
    const ratingLine = el("p", "review-score", t("正在讀取評分…", "Loading ratings…"));
    card.append(ratingLine);
    const reviewTitle = el("h3", "", t("使用者評論", "User Reviews"));
    card.append(reviewTitle);
    const list = el("div");
    list.append(el("p", "shop-empty", t("正在讀取評論…", "Loading reviews…")));
    card.append(list);
    const close = el("button", "btn btn-line", t("關閉", "Close"));
    close.type = "button";
    close.addEventListener("click", () => overlay.remove());
    card.append(close);
    overlay.append(card);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) overlay.remove(); });
    document.body.append(overlay);
    const reviews = await fetchReviews(item.id);
    const avg = average(reviews, "product_stars");
    ratingLine.textContent = reviews.length
      ? starGlyphs(avg) + " " + t("平均 " + avg.toFixed(1) + " 星 · " + reviews.length + " 則評分", "Average " + avg.toFixed(1) + " stars · " + reviews.length + (reviews.length === 1 ? " rating" : " ratings"))
      : t("尚無商品評分。", "No product ratings yet.");
    list.replaceChildren();
    if (!reviews.length) list.append(el("p", "shop-empty", t("還沒有使用者評論。", "No user reviews yet.")));
    reviews.forEach((row) => list.append(reviewCard(row, item)));
  }
  async function pendingReviews(userId) {
    if (!userId) return [];
    const reviewed = new Set((await fetchOwnReviews(userId)).map((row) => row.order_id + ":" + row.product_id));
    const pending = [];
    state().orders.filter((order) => order.buyerId === userId && order.status === "completed").forEach((order) => {
      (order.items || []).forEach((item) => {
        if (!reviewed.has(order.id + ":" + item.id)) pending.push({ order, item });
      });
    });
    return pending;
  }
  function openReviewDialog(entry, onDone) {
    document.querySelectorAll(".review-dialog[data-review-form]").forEach((node) => node.remove());
    const overlay = el("div", "review-dialog");
    overlay.dataset.reviewForm = "1";
    const card = el("div", "review-card");
    const product = state().products.find((row) => row.id === entry.item.id) || entry.item;
    card.append(el("h2", "", t("為這次購買評分", "Rate this purchase")));
    card.append(el("p", "", nameOf(product)));
    const productStars = starPicker("商品品質", "Product quality");
    const serviceStars = starPicker("服務", "Service");
    const sellerStars = starPicker("賣家", "Seller");
    card.append(productStars.wrap, serviceStars.wrap, sellerStars.wrap);
    const comment = document.createElement("textarea");
    comment.maxLength = 500;
    comment.placeholder = t("分享您的購物體驗並幫助大家做出更好的選擇！", "Share your experience and help others choose.");
    card.append(comment);
    const note = el("p", "hint", "");
    const actions = el("div", "review-actions");
    const submit = el("button", "btn btn-fill", t("送出評分", "Submit rating"));
    submit.type = "button";
    const later = el("button", "btn btn-line", t("稍後再說", "Later"));
    later.type = "button";
    later.addEventListener("click", () => overlay.remove());
    submit.addEventListener("click", async () => {
      if (!productStars.value() || !serviceStars.value() || !sellerStars.value()) {
        note.textContent = t("請為商品、服務和賣家都選擇星星。", "Choose stars for the product, service, and seller.");
        return;
      }
      const client = reviewClient();
      if (!client) {
        note.textContent = t("還沒連上資料庫。", "The database is not connected.");
        return;
      }
      submit.disabled = true;
      const { data, error } = await client.rpc("submit_shop_review", {
        p_order_id: entry.order.id,
        p_product_id: entry.item.id,
        p_product_stars: productStars.value(),
        p_service_stars: serviceStars.value(),
        p_seller_stars: sellerStars.value(),
        p_comment: comment.value.trim()
      });
      submit.disabled = false;
      if (error) {
        note.textContent = t("評分沒有送出，請再試一次。", "The rating was not sent. Try again.");
        return;
      }
      overlay.remove();
      if (onDone) onDone(Number(data) || 0);
    });
    actions.append(submit, later);
    card.append(note, actions);
    overlay.append(card);
    document.body.append(overlay);
  }
  async function promptPendingReviews(userId, onDone) {
    if (!userId || document.querySelector(".review-dialog[data-review-form]")) return;
    const pending = await pendingReviews(userId);
    if (!pending.length) return;
    openReviewDialog(pending[0], async (points) => {
      if (onDone) onDone(points);
      promptPendingReviews(userId, onDone);
    });
  }
  async function renderReviewBoard(root, mode) {
    if (!root) return;
    const seq = String((Number(root.dataset.reviewSeq) || 0) + 1);
    root.dataset.reviewSeq = seq;
    const reviews = await fetchReviews();
    if (root.dataset.reviewSeq !== seq) return;
    root.replaceChildren();
    const products = state().products;
    if (mode === "ratings") {
      root.append(el("h2", "", t("商品評分", "Product Ratings")));
      if (!products.length) {
        root.append(el("p", "shop-empty", t("還沒有商品。", "No products yet.")));
        return;
      }
      products.forEach((product) => {
        const rows = reviews.filter((row) => row.product_id === product.id);
        const line = el("article", "review-item");
        line.append(el("strong", "", nameOf(product)));
        const productAvg = average(rows, "product_stars");
        line.append(el("p", "review-score", rows.length
          ? starGlyphs(productAvg) + " " + t("平均 " + productAvg.toFixed(1) + " 星 · " + rows.length + " 則", "Average " + productAvg.toFixed(1) + " stars · " + rows.length)
          : t("尚無評分", "No ratings yet")));
        root.append(line);
      });
      return;
    }
    root.append(el("h2", "", t("使用者評論", "User Reviews")));
    if (!reviews.length) {
      root.append(el("p", "shop-empty", t("還沒有使用者評論。", "No user reviews yet.")));
      return;
    }
    reviews.forEach((row) => {
      const product = products.find((item) => item.id === row.product_id);
      root.append(reviewCard(row, product));
    });
  }
  async function renderAdminRatings(root) {
    if (!root) return;
    const seq = String((Number(root.dataset.reviewSeq) || 0) + 1);
    root.dataset.reviewSeq = seq;
    const reviews = await fetchReviews();
    if (root.dataset.reviewSeq !== seq) return;
    root.replaceChildren();
    const products = state().products;
    root.append(el("h2", "", t("購買評分", "Purchase ratings")));
    const serviceAvg = average(reviews, "service_stars");
    const sellerAvg = average(reviews, "seller_stars");
    root.append(el("p", "review-score", reviews.length
      ? starGlyphs(serviceAvg) + " " + t("全部服務平均 " + serviceAvg.toFixed(1) + " 星", "Overall service " + serviceAvg.toFixed(1) + " stars") + " · " + starGlyphs(sellerAvg) + " " + t("全部賣家平均 " + sellerAvg.toFixed(1) + " 星 · 共 " + reviews.length + " 則", "Overall seller " + sellerAvg.toFixed(1) + " stars · " + reviews.length + " reviews")
      : t("還沒有服務評分。", "No service ratings yet.")));
    root.append(el("h3", "", t("商品評分", "Product Ratings")));
    products.forEach((product) => {
      const rows = reviews.filter((row) => row.product_id === product.id);
      const line = el("article", "review-item");
      line.append(el("strong", "", nameOf(product)));
      const productAvg = average(rows, "product_stars");
      const serviceAvg = average(rows, "service_stars");
      const sellerAvg = average(rows, "seller_stars");
      line.append(el("p", "review-score", rows.length
        ? starGlyphs(productAvg) + " " + t("平均 " + productAvg.toFixed(1) + " 星", "Average " + productAvg.toFixed(1) + " stars") + " · " + starGlyphs(serviceAvg) + " " + t("服務 " + serviceAvg.toFixed(1) + " 星", "Service " + serviceAvg.toFixed(1)) + " · " + starGlyphs(sellerAvg) + " " + t("賣家 " + sellerAvg.toFixed(1) + " 星", "Seller " + sellerAvg.toFixed(1))
        : t("尚無評分", "No ratings yet")));
      root.append(line);
    });
    root.append(el("h3", "", t("使用者評論", "User Reviews")));
    if (!reviews.length) root.append(el("p", "shop-empty", t("還沒有使用者評論。", "No user reviews yet.")));
    reviews.forEach((row) => {
      const product = products.find((item) => item.id === row.product_id);
      root.append(reviewCard(row, product));
    });
  }

  window.TzuShop = { mountBuyer, mountSeller, state, mountOrders, syncShop, pullShop, fetchPoints, promptPendingReviews, renderReviewBoard, renderAdminRatings };
  const buyer = document.getElementById("order");
  if (buyer) mountBuyer(buyer);
  const seller = document.getElementById("panel-shop");
  if (seller) mountSeller(seller);
  pullShop();
})();
