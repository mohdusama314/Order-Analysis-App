/********************* WEB APP (API + CACHE) *********************/

function doGet() {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("XS Dashboard (Product / Customer / Production)");
}

/************* LARGE CACHE (fix: Argument too large) *************/
const _WEB_CACHE_CHUNK = 90000; // keep under CacheService ~100KB limit

function cachePutLargeWeb_(key, obj, ttlSec) {
  const cache = CacheService.getScriptCache();
  const ttl = Number(ttlSec || 21600);

  const s = JSON.stringify(obj || {});
  const parts = Math.ceil(s.length / _WEB_CACHE_CHUNK) || 1;

  cache.put(key + "::parts", String(parts), ttl);

  for (let i = 0; i < parts; i++) {
    const chunk = s.substring(i * _WEB_CACHE_CHUNK, (i + 1) * _WEB_CACHE_CHUNK);
    cache.put(key + "::" + i, chunk, ttl);
  }
}

function cacheGetLargeWeb_(key) {
  const cache = CacheService.getScriptCache();
  const parts = Number(cache.get(key + "::parts") || 0);
  if (!parts) return null;

  let s = "";
  for (let i = 0; i < parts; i++) {
    const chunk = cache.get(key + "::" + i);
    if (chunk == null) return null;
    s += chunk;
  }
  return JSON.parse(s);
}

/************* Allocation cache *************/
function cacheAlloc_(allocRes) {
  cachePutLargeWeb_("LAST_ALLOC", allocRes, 21600);
}

/**
 * ✅ Returns MERGED overlay:
 * auto (cached) + manual (sheet)
 *
 * NEW RULE:
 * - Manual OVERRIDES auto for the same (customerId + articleNo)
 * - i.e. if manual exists for cid+article, auto for that pair is ignored (treated as 0)
 *
 * Also returns manualByCustArticle for drilldown input display.
 */
function getLastAllocOverlay_() {
  const cachedObj = cacheGetLargeWeb_("LAST_ALLOC");

  let autoOverlay = {
    allocatedByArticle: {},
    remainingByArticle: {},
    allocatedTotalByCustomer: {},
    allocatedByCustArticle: {}
  };

  try {
    if (cachedObj) autoOverlay = cachedObj.overlay || autoOverlay;
  } catch (e) {}

  // manual allocations (LIVE)
  const manual = readManualAllocations_();
  const manualByCustArticle = manual.byCustArticle || {};

  const autoCA = autoOverlay.allocatedByCustArticle || {};

  // ✅ 1) Build merged allocatedByCustArticle with OVERRIDE logic
  const mergedAllocatedByCustArticle = {};
  const customerUnion = new Set([
    ...Object.keys(autoCA),
    ...Object.keys(manualByCustArticle)
  ]);

  customerUnion.forEach(cid => {
    mergedAllocatedByCustArticle[cid] = {};
    const a1 = autoCA[cid] || {};
    const a2 = manualByCustArticle[cid] || {};

    const articleUnion = new Set([
      ...Object.keys(a1),
      ...Object.keys(a2)
    ]);

    articleUnion.forEach(an => {
      const hasManual = Object.prototype.hasOwnProperty.call(a2, an);
      mergedAllocatedByCustArticle[cid][an] = hasManual
        ? toNum(a2[an] || 0)
        : toNum(a1[an] || 0);
    });
  });

  // ✅ 2) Recompute allocatedByArticle + allocatedTotalByCustomer from merged cust-article map
  const mergedAllocatedByArticle = {};
  const mergedAllocatedTotalByCustomer = {};

  Object.keys(mergedAllocatedByCustArticle).forEach(cid => {
    let custTotal = 0;
    const amap = mergedAllocatedByCustArticle[cid] || {};
    Object.keys(amap).forEach(an => {
      const v = toNum(amap[an] || 0);
      custTotal += v;
      mergedAllocatedByArticle[an] = toNum(mergedAllocatedByArticle[an] || 0) + v;
    });
    mergedAllocatedTotalByCustomer[cid] = custTotal;
  });

  const bundle = getDataBundle_();
  const remainingByArticle = {};
  bundle.catMap.forEach((v, articleNo) => {
    const avail = toNum(v.availableSets || 0);
    const alloc = toNum(mergedAllocatedByArticle[articleNo] || 0);
    remainingByArticle[articleNo] = Math.max(0, avail - alloc);
  });

  return {
    allocatedByArticle: mergedAllocatedByArticle,
    remainingByArticle,
    allocatedTotalByCustomer: mergedAllocatedTotalByCustomer,
    allocatedByCustArticle: mergedAllocatedByCustArticle,

    manualByCustArticle: manualByCustArticle
  };
}

/************* PRODUCT VIEW *************/
function apiGetProductView(options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();
  const res = getProductView_(options);

  cachePutLargeWeb_("LAST_PRODUCT_VIEW", res, 21600);
  return res;
}

function apiSaveLastProductViewToSheet() {
  const res = cacheGetLargeWeb_("LAST_PRODUCT_VIEW");
  if (!res) throw new Error("No Product View data found. Generate view first.");
  saveProductViewToSheet_(res);
  return { ok: true };
}

function apiRunAllocation(options) {
  options = options || {};
  const useFilters = !!options.useFiltersForAllocation;
  const allocOptions = useFilters ? options : {};
  const res = runGlobalAllocation_(allocOptions);

  cacheAlloc_(res);

  cachePutLargeWeb_("LAST_ALLOC_RES", res, 21600);
  return res;
}

function apiSaveLastAllocationsToSheet() {
  const res =
    cacheGetLargeWeb_("LAST_ALLOC_RES") ||
    cacheGetLargeWeb_("LAST_ALLOC");

  if (!res) throw new Error("No Allocation data found. Run allocation first.");

  res.allocations = (res.allocations || []).map(a => ({ ...a, timestamp: new Date(a.timestamp) }));
  saveAllocationsToSheet_(res);
  return { ok: true };
}

function apiGetArticleDrilldown(articleNo, options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();
  return getArticleCustomerDrilldown_(articleNo, options);
}

/************* SHORTAGE PRIORITY *************/
function apiGetShortagePriority(options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();
  const res = getShortagePriority_(options);

  cachePutLargeWeb_("LAST_SHORTAGE", res, 21600);
  return res;
}

function apiSaveLastShortageToSheet() {
  const res = cacheGetLargeWeb_("LAST_SHORTAGE");
  if (!res) throw new Error("No shortage data found. Generate shortage first.");
  saveShortagePriorityToSheet_(res);
  return { ok: true };
}

/************* CUSTOMER VIEW *************/
function apiGetCustomerView(options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();

  const res = getCustomerView_(options);

  const safeOptions = Object.assign({}, options);
  delete safeOptions.allocOverlay;

  CacheService.getScriptCache().put("LAST_CUSTOMER_VIEW_OPTS", JSON.stringify(safeOptions), 21600);

  return res;
}

function apiSaveLastCustomerViewToSheet() {
  const cache = CacheService.getScriptCache().get("LAST_CUSTOMER_VIEW_OPTS");
  if (!cache) throw new Error("No Customer View options found. Generate view first.");

  const options = JSON.parse(cache) || {};
  options.allocOverlay = getLastAllocOverlay_();

  const res = getCustomerView_(options);
  saveCustomerViewToSheet_(res);
  return { ok: true };
}

function apiGetCustomerDetail(customerId, options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();
  const res = getCustomerDetail_(customerId, options);

  cachePutLargeWeb_("LAST_CUSTOMER_DETAIL", res, 21600);
  return res;
}

function apiSaveLastCustomerDetailToSheet() {
  const res = cacheGetLargeWeb_("LAST_CUSTOMER_DETAIL");
  if (!res) throw new Error("No Customer Detail found. Open a customer first.");
  saveCustomerDetailToSheet_(res);
  return { ok: true };
}

/************* PRODUCTION VIEW *************/
function apiGetProductionView(options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();
  const res = getProductionView_(options);

  cachePutLargeWeb_("LAST_PRODUCTION_VIEW", res, 21600);
  return res;
}

function apiSaveLastProductionViewToSheet() {
  const res = cacheGetLargeWeb_("LAST_PRODUCTION_VIEW");
  if (!res) throw new Error("No Production View data found. Generate view first.");
  saveProductionViewToSheet_(res);
  return { ok: true };
}

function apiGetProductionDetail(articleNo, options) {
  options = options || {};
  options.allocOverlay = getLastAllocOverlay_();
  const res = getProductionArticleDetail_(articleNo, options);

  cachePutLargeWeb_("LAST_PRODUCTION_DETAIL", res, 21600);
  return res;
}

function apiSaveLastProductionDetailToSheet() {
  const res = cacheGetLargeWeb_("LAST_PRODUCTION_DETAIL");
  if (!res) throw new Error("No Production Detail found. Open an article first.");
  saveProductionDetailToSheet_(res);
  return { ok: true };
}


/********************* ✅ WARMUP (ONE-TIME) *********************/
function apiWarmupAll() {
  const t0 = Date.now();
  try { getDataBundle_(); } catch(e) {}
  try { getLastAllocOverlay_(); } catch(e) {}
  return { ok: true, ms: Date.now() - t0 };
}


/********************* ✅ BOOTSTRAP ALL VIEWS (ONE CALL) *********************/
/**
 * First load / refresh only:
 * - Loads Product + Customer + Production base datasets once
 * - Also builds article->customerName search index (for instant search)
 *
 * NOTE: Shortage + Allocation are NOT included (button-only).
 */
function apiBootstrapAllViews() {
  const t0 = Date.now();

  try { getDataBundle_(); } catch(e) {}
  try { getLastAllocOverlay_(); } catch(e) {}

  const common = { q: "", series: "ALL" };

  // 1) Product base (ALL rows)
  const productAll = apiGetProductView({
    ...common,
    filterType: "ALL",
    topN: 999999
  });

  // 2) Customer base (ALL rows)
  const customerAll = apiGetCustomerView({
    ...common,
    ratingFilter: 0,
    caseFilter: "ALL"
  });

  // 3) Production base (ALL rows)
  const productionAll = apiGetProductionView(common);

  // 4) Article-wise customer-name text index (for instant search by customer)
  const bundle = getDataBundle_();
  const artText = {}; // { [articleNo]: "cust1 cust2 ..." }

  (bundle.orders || []).forEach(o => {
    const an = norm(o.articleNo);
    if (!an) return;

    const cn = norm(o.customerName);
    const cid = norm(o.customerId);

    const t = (cn || cid || "").toLowerCase();
    if (!t) return;

    if (!artText[an]) artText[an] = "";
    if (artText[an].indexOf(t) === -1) {
      artText[an] += (artText[an] ? " | " : "") + t;
    }
  });

  return {
    ok: true,
    ms: Date.now() - t0,
    productAll,
    customerAll,
    productionAll,
    articleCustomerText: artText
  };
}
