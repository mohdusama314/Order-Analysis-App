/********************* PRODUCTION VIEW SERVICE *********************/
/**
 * Production View requirements:
 * 1) Out-of-stock booked products
 * 2) Customer-wise booking details for out-of-stock
 * 3) Auto stock update trigger (handled in Setup/Triggers)
 * 4) High-demand out-of-stock
 * 5) Low-demand out-of-stock
 *
 * ✅ SIZE NORMALIZATION + PRODUCTION ALLOCATION LOGIC
 * - NOW uses Catalogue size-range columns:
 *   S TO L, S TO XL, M TO L, L TO XL, M TO XL, M TO XXL, L TO XXL,
 *   3XL TO 4XL, 3XL TO 5XL, 5XL TO 7XL, 6XL TO 7XL
 *
 * ✅ "Remaining Stock" field is NOT returned for dashboard/sheet (Production View only)
 */

const STD_SIZES_ = [
  "S TO L","S TO XL","M TO L","L TO XL","M TO XL","M TO XXL","L TO XXL",
  "3XL TO 4XL","3XL TO 5XL","5XL TO 7XL","6XL TO 7XL",
  "26 To 32","32 To 36","26 To 36","26 To 30"
];

function normalizeSizeInput_(s) {
  let x = norm(s).toUpperCase();
  if (!x) return "";
  x = x.replace(/\s+/g, " ").trim();
  // Fix "7 XL" -> "7XL"
  x = x.replace(/(\d)\s*XL/g, "$1XL");
  // Convert dash variants to TO
  x = x.replace(/[–—-]/g, " TO ");
  x = x.replace(/\s+TO\s+/g, " TO ");
  // ✅ NEW: Convert pure numeric ranges to "To" case (Kids sizes)
  // e.g. "26 TO 32" -> "26 To 32"
  x = x.replace(/(\b\d+\b)\s+TO\s+(\b\d+\b)/g, "$1 To $2");
  x = x.replace(/\s*,\s*/g, ",");
  return x.trim();
}

/**
 * ✅ NEW (mandatory):
 * Map booking size text to one of the Catalogue size-range columns.
 * We keep it strict: only keys that match STD_SIZES_ are counted.
 */
function mapToCatalogueSizeKey_(sizeRaw) {
  const s = normalizeSizeInput_(sizeRaw);
  if (!s) return "";
  return STD_SIZES_.includes(s) ? s : "";
}

function sizeDistToText_(distMap) {
  const parts = [];
  STD_SIZES_.forEach(sz => {
    const v = Math.round(toNum(distMap[sz] || 0)); // ✅ ensure clean integer output
    if (v > 0) parts.push(`${sz}:${v}`);
  });
  return parts.length ? parts.join(", ") : "—";
}

/**
 * Distribute integer "total" across groups proportionally to weights.
 * Returns array of ints (same length) summing exactly to total.
 */
function distributeProportionalInts_(total, weights) {
  total = Math.round(toNum(total));
  if (total <= 0) return weights.map(() => 0);

  const w = weights.map(x => Math.max(0, toNum(x)));
  const sumW = w.reduce((a,b)=>a+b,0);
  if (sumW <= 0) return weights.map(() => 0);

  const raw = w.map(x => (x * total) / sumW);
  const base = raw.map(x => Math.floor(x));
  let used = base.reduce((a,b)=>a+b,0);
  let rem = total - used;

  const frac = raw.map((x,i)=>({ i, f: x - base[i], w: w[i] }));
  frac.sort((a,b)=> (b.f - a.f) || (b.w - a.w));

  while (rem > 0) {
    for (const it of frac) {
      if (rem <= 0) break;
      base[it.i] += 1;
      rem -= 1;
    }
  }
  return base;
}

function getProductionView_(options) {
  options = options || {};
  const bundle = getDataBundle_();

  const filteredOrders = filterOrders_(bundle.orders, options);

  const overlay = options.allocOverlay || {
    remainingByArticle: {},
    allocatedByCustArticle: {},
    allocatedTotalByCustomer: {},
  };

  const remainingByArticle = overlay.remainingByArticle || {};
  const allocatedByCustArticle = overlay.allocatedByCustArticle || {};

  // booked per article
  const bookedByArticle = new Map();

  /**
   * customer-article -> { totalBooked, groups: Map(sizeRaw -> bookedSets) }
   * NOTE: we must keep size in grouping, not lose it.
   */
  const custArticleMap = new Map(); // key: cid||article

  // also keep "booked size ranges as provided" per article
  const sizeRangesByArticle = new Map(); // article -> Set(sizeRaw)

  filteredOrders.forEach(o => {
    const articleNo = norm(o.articleNo);
    const cid = norm(o.customerId);
    const sizeRaw = norm(o.size);
    const sets = toNum(o.sets || 0);

    if (!articleNo || !cid || sets <= 0) return;

    bookedByArticle.set(articleNo, (bookedByArticle.get(articleNo) || 0) + sets);

    const k = `${cid}||${articleNo}`;
    if (!custArticleMap.has(k)) custArticleMap.set(k, { customerId: cid, articleNo, totalBooked: 0, groups: new Map() });
    const obj = custArticleMap.get(k);

    obj.totalBooked += sets;
    obj.groups.set(sizeRaw, (obj.groups.get(sizeRaw) || 0) + sets);

    if (!sizeRangesByArticle.has(articleNo)) sizeRangesByArticle.set(articleNo, new Set());
    if (sizeRaw) sizeRangesByArticle.get(articleNo).add(sizeRaw);
  });

  // pending per article (after allocation overlay) + shortlist only out-of-stock
  const out = [];

  bookedByArticle.forEach((bookedSets, articleNo) => {
    // remaining stock after allocation OR catalogue stock
    const rem = Object.prototype.hasOwnProperty.call(remainingByArticle, articleNo)
      ? toNum(remainingByArticle[articleNo])
      : toNum(bundle.catMap.get(articleNo)?.availableSets || 0);

    if (rem > 0) return; // not out-of-stock

    // compute pending total per customer-article, then distribute into size groups proportionally,
    // then map to catalogue size-range columns and aggregate.
    let pendingTotalForArticle = 0;

    const sizeDist = {}; // catalogue size-range -> units
    // init sizes to 0 so SheetWriter can safely read keys
    STD_SIZES_.forEach(sz => sizeDist[sz] = 0);

    // Iterate all customer-article keys for this article
    custArticleMap.forEach(obj => {
      if (obj.articleNo !== articleNo) return;

      const cid = obj.customerId;
      const totalBookedCA = toNum(obj.totalBooked || 0);
      if (totalBookedCA <= 0) return;

      const allocCA = toNum((allocatedByCustArticle[cid] || {})[articleNo] || 0);
      const pendingCA = Math.max(0, totalBookedCA - allocCA);
      if (pendingCA <= 0) return;

      pendingTotalForArticle += pendingCA;

      const groupsArr = [...obj.groups.entries()].map(([sizeRaw, booked]) => ({ sizeRaw, booked: toNum(booked) }));
      const weights = groupsArr.map(g => g.booked);

      // ✅ pending distributed as INT sets (so final counts are stable integers)
      const pendingByGroup = distributeProportionalInts_(pendingCA, weights);

      groupsArr.forEach((g, idx) => {
        const grpPending = Math.round(toNum(pendingByGroup[idx] || 0));
        if (grpPending <= 0) return;

        // ✅ map booking size to Catalogue size-range header
        const key = mapToCatalogueSizeKey_(g.sizeRaw);
        if (!key) return;

        sizeDist[key] = (sizeDist[key] || 0) + grpPending;
      });
    });

    if (pendingTotalForArticle <= 0) return;

    const cat = bundle.catMap.get(articleNo) || {};
    const bookedSizeRanges = sizeRangesByArticle.has(articleNo)
      ? [...sizeRangesByArticle.get(articleNo)].filter(Boolean).join(" | ")
      : "";

    out.push({
      articleNo,
      articleName: cat.articleName || "",
      // ✅ image preview url (from Catalogue IMG column)
      imgUrl: resolveCatalogueImageUrl_(cat.img || ""),

      bookedSets,
      pendingSets: pendingTotalForArticle,

      // ✅ show booked ranges as provided
      bookedSizeRanges: bookedSizeRanges || "—",

      // ✅ final catalogue distribution for production
      sizeDistribution: sizeDist,
      sizeDistributionText: sizeDistToText_(sizeDist),
    });
  });

  // high/low demand
  const highDemand = [...out].sort((a,b)=> b.pendingSets - a.pendingSets).slice(0, 10);
  const lowDemand  = [...out].sort((a,b)=> a.pendingSets - b.pendingSets).slice(0, 10);

  // main list sorted by pending desc
  out.sort((a,b)=> b.pendingSets - a.pendingSets);

  return {
    meta: {
      generatedAt: new Date().toISOString(),
      outOfStockArticles: out.length,
    },
    outOfStock: out,
    highDemand,
    lowDemand,
  };
}

/**
 * Production drilldown: customer-wise pending for an out-of-stock article
 * ✅ show booked size ranges + final catalogue distribution per customer (based on pending)
 *
 * ✅ NEW: adds a final TOTAL row that sums ONLY all size columns.
 */
function getProductionArticleDetail_(articleNo, options) {
  options = options || {};
  const aNo = norm(articleNo);
  if (!aNo) return { meta:{}, rows:[] };

  const bundle = getDataBundle_();
  const ratingById = computeCustomerRatings_(bundle.orders);
  const filteredOrders = filterOrders_(bundle.orders, options).filter(o => norm(o.articleNo) === aNo);

  const overlay = options.allocOverlay || { allocatedByCustArticle: {} };
  const allocatedByCustArticle = overlay.allocatedByCustArticle || {};

  // customer -> { totalBooked, groups: Map(sizeRaw -> bookedSets), pdfs[] }
  const custMap = new Map();
  const pdfs = new Map();

  filteredOrders.forEach(o => {
    const cid = norm(o.customerId);
    const sizeRaw = norm(o.size);
    const sets = toNum(o.sets || 0);
    if (!cid || sets <= 0) return;

    if (!custMap.has(cid)) custMap.set(cid, { totalBooked: 0, groups: new Map() });
    const obj = custMap.get(cid);

    obj.totalBooked += sets;
    obj.groups.set(sizeRaw, (obj.groups.get(sizeRaw) || 0) + sets);

    if (o.pdf) {
      const arr = pdfs.get(cid) || [];
      if (arr.length < 5 && !arr.includes(o.pdf)) arr.push(o.pdf);
      pdfs.set(cid, arr);
    }
  });

  const rows = [];

  // ✅ Totals ONLY for size columns
  const totalSizeDist = {};
  STD_SIZES_.forEach(sz => totalSizeDist[sz] = 0);

  custMap.forEach((obj, cid) => {
    const c = bundle.custMap.get(cid) || {};
    const stars = ratingById.get(cid)?.stars || 1;

    const totalBooked = toNum(obj.totalBooked || 0);
    const alloc = toNum((allocatedByCustArticle[cid] || {})[aNo] || 0);
    const pending = Math.max(0, totalBooked - alloc);
    if (pending <= 0) return;

    const groupsArr = [...obj.groups.entries()].map(([sizeRaw, booked]) => ({ sizeRaw, booked: toNum(booked) }));
    const weights = groupsArr.map(g => g.booked);
    const pendingByGroup = distributeProportionalInts_(pending, weights);

    const sizeDist = {};
    STD_SIZES_.forEach(sz => sizeDist[sz] = 0);

    const bookedRanges = groupsArr.map(g => g.sizeRaw).filter(Boolean);

    groupsArr.forEach((g, idx) => {
      const grpPending = Math.round(toNum(pendingByGroup[idx] || 0));
      if (grpPending <= 0) return;

      // ✅ map booking size to Catalogue size-range header
      const key = mapToCatalogueSizeKey_(g.sizeRaw);
      if (!key) return;

      sizeDist[key] = (sizeDist[key] || 0) + grpPending;
    });

    // ✅ add this customer's sizeDist into totalSizeDist
    STD_SIZES_.forEach(sz => {
      totalSizeDist[sz] += Math.round(toNum(sizeDist[sz] || 0));
    });

    rows.push({
      customerId: cid,
      customerName: c.customerName || "",
      stars,
      bookedSets: totalBooked,
      allocatedSets: alloc,
      pendingSets: pending,
      agent: c.agent || "",
      pdfs: pdfs.get(cid) || [],

      bookedSizeRanges: bookedRanges.length ? bookedRanges.join(" | ") : "—",
      sizeDistribution: sizeDist,
      sizeDistributionText: sizeDistToText_(sizeDist),
    });
  });

  rows.sort((a,b)=> (b.pendingSets - a.pendingSets) || (b.stars - a.stars));

  // ✅ Append TOTAL row (ONLY size columns; other fields blank)
  if (rows.length) {
    rows.push({
      isTotalRow: true,
      customerId: "",
      customerName: "TOTAL",
      stars: "",
      bookedSets: "",
      allocatedSets: "",
      pendingSets: "",
      agent: "",
      pdfs: [],
      bookedSizeRanges: "—",
      sizeDistribution: totalSizeDist,
      sizeDistributionText: sizeDistToText_(totalSizeDist),
    });
  }

  const cat = bundle.catMap.get(aNo) || {};
  return {
    meta: {
      articleNo: aNo,
      articleName: cat.articleName || "",
      generatedAt: new Date().toISOString(),
    },
    rows,
  };
}
