/********************* CUSTOMER VIEW SERVICE *********************/
/**
 * Customer View requirements:
 * - Rating display (GLOBAL)
 * - Group by rating
 * - Completion % (CASE-BASED): (CasesCompleted*CASE_SIZE / BookedSets) * 100
 * - Cases Completed: floor(AllocatedSets / CASE_SIZE)
 * - Drill-down: total booked + total allocated
 * - Case filters: likely complete, already completed
 */
function getCustomerView_(options) {
  options = options || {};
  const bundle = getDataBundle_();

  const ratingById = computeCustomerRatings_(bundle.orders);

  // bookings (can be filtered)
  const filteredOrders = filterOrders_(bundle.orders, options);

  const overlay = options.allocOverlay || { allocatedTotalByCustomer: {}, allocatedByCustArticle: {} };
  const allocatedTotalByCustomer = overlay.allocatedTotalByCustomer || {};

  // totals per customer
  const bookedTotalByCustomer = new Map();
  const custOrderList = new Map(); // customerId -> Set(orderNo)

  filteredOrders.forEach(o => {
    bookedTotalByCustomer.set(o.customerId, (bookedTotalByCustomer.get(o.customerId) || 0) + o.sets);

    if (!custOrderList.has(o.customerId)) custOrderList.set(o.customerId, new Set());
    custOrderList.get(o.customerId).add(o.orderNo);
  });

  const allCustomers = new Set([
    ...bundle.custMap.keys(),
    ...bookedTotalByCustomer.keys(),
  ]);

  const rows = [];
  allCustomers.forEach(cid => {
    const c = bundle.custMap.get(cid) || { customerName: "" };
    const stars = ratingById.get(cid)?.stars || 1;

    const bookedTotal = toNum(bookedTotalByCustomer.get(cid) || 0);
    const allocatedTotal = toNum(allocatedTotalByCustomer[cid] || 0);
    const pendingTotal = Math.max(0, bookedTotal - allocatedTotal);

    const totalOrders = (custOrderList.get(cid) || new Set()).size;

    // ✅ Case-based completion
    const casesCompleted = Math.floor(allocatedTotal / CONFIG.CASE_SIZE);

    // Only count FULL cases as completed sets
    const completedSetsByCases = Math.min(bookedTotal, casesCompleted * CONFIG.CASE_SIZE);

    const completionPct = bookedTotal
      ? Math.round((completedSetsByCases / bookedTotal) * 100)
      : 0;

    // likely case completion: can reach next case with pending
    const likelyCompleteCase =
      (allocatedTotal + pendingTotal) >= (casesCompleted + 1) * CONFIG.CASE_SIZE;

    rows.push({
      customerId: cid,
      customerName: c.customerName || "",
      stars,
      bookedTotal,
      allocatedTotal,
      pendingTotal,
      totalOrders,
      casesCompleted,
      completionPct,
      likelyCompleteCase,
    });
  });

  // filters: rating group + case status
  const ratingFilter = options.ratingFilter ? Number(options.ratingFilter) : 0; // 0 = all
  const caseFilter = norm(options.caseFilter); // ALL / LIKELY / COMPLETED

  let filtered = rows.filter(r => {
    if (ratingFilter && r.stars !== ratingFilter) return false;
    if (caseFilter === "LIKELY" && !r.likelyCompleteCase) return false;
    if (caseFilter === "COMPLETED" && !(r.casesCompleted >= 1)) return false;
    return true;
  });

  filtered.sort((a,b) =>
    (b.stars - a.stars) ||
    (b.bookedTotal - a.bookedTotal) ||
    (b.completionPct - a.completionPct)
  );

  // group by rating
  const groups = { 5:[], 4:[], 3:[], 2:[], 1:[] };
  filtered.forEach(r => groups[r.stars].push(r));

  return {
    meta: { generatedAt: new Date().toISOString(), totalCustomers: filtered.length },
    rows: filtered,
    groups,
  };
}

/**
 * Customer drill-down detail (UPDATED: size-wise like Production view)
 */
function getCustomerDetail_(customerId, options) {
  options = options || {};
  const cid = norm(customerId);
  if (!cid) return { meta:{}, items:[] };

  const bundle = getDataBundle_();
  const ratingById = computeCustomerRatings_(bundle.orders);

  const filteredOrders = filterOrders_(bundle.orders, options).filter(o => o.customerId === cid);

  const overlay = options.allocOverlay || { allocatedByCustArticle: {}, allocatedTotalByCustomer: {} };
  const allocatedByCustArticle = overlay.allocatedByCustArticle || {};
  const allocatedTotalByCustomer = overlay.allocatedTotalByCustomer || {};

  const bookedByArticle = new Map();
  const orderSet = new Set();

  filteredOrders.forEach(o => {
    bookedByArticle.set(o.articleNo, (bookedByArticle.get(o.articleNo) || 0) + o.sets);
    orderSet.add(o.orderNo);
  });

  const items = [];
  bookedByArticle.forEach((bookedSets, articleNo) => {
    const alloc = toNum((allocatedByCustArticle[cid] || {})[articleNo] || 0);

    const lines = filteredOrders.filter(x => x.articleNo === articleNo);
    const distObj = buildSizeDistributionFromOrders_(lines);

    items.push({
      articleNo,
      articleName: bundle.catMap.get(articleNo)?.articleName || "",
      bookedSets,
      allocatedSets: alloc,
      pendingSets: Math.max(0, bookedSets - alloc),

      // ✅ NEW (like Production view)
      bookedSizeRanges: distObj.bookedSizeRanges,
      sizeDistribution: distObj.sizeDistribution,
      sizeDistributionText: distObj.sizeDistributionText,
    });
  });

  items.sort((a,b) => (b.pendingSets - a.pendingSets) || (b.bookedSets - a.bookedSets));

  const c = bundle.custMap.get(cid) || {};
  const stars = ratingById.get(cid)?.stars || 1;

  return {
    meta: {
      customerId: cid,
      customerName: c.customerName || "",
      stars,
      totalBooked: items.reduce((s,x)=>s+x.bookedSets,0),
      totalAllocated: toNum(allocatedTotalByCustomer[cid] || 0),
      totalOrders: orderSet.size,
      generatedAt: new Date().toISOString(),
    },
    items,
  };
}

/********************* HELPERS (Customer Size Distribution) *********************/
const CUSTOMER_STD_SIZES_ = [
  "S TO L","S TO XL","M TO L","L TO XL","M TO XL","M TO XXL","L TO XXL",
  "3XL TO 4XL","3XL TO 5XL","5XL TO 7XL","6XL TO 7XL",
  "26 To 32","32 To 36","26 To 36","26 To 30"
];

function buildSizeDistributionFromOrders_(orderLines) {
  const alias = {};
  CUSTOMER_STD_SIZES_.forEach(k => alias[String(k).toUpperCase()] = k);

  const dist = {};
  CUSTOMER_STD_SIZES_.forEach(k => dist[k] = 0);

  const used = new Set();

  (orderLines || []).forEach(o => {
    const sets = toNum(o.sets || 0);
    if (!sets) return;

    // safely try multiple possible fields
    const raw =
      o.sizeRange || o.size || o.sizeSet || o.sizeGroup || o.sizeRangeText || o.bookedSizeRange || "";

    const key = alias[String(raw || "").trim().toUpperCase()];
    if (!key) return;

    dist[key] = toNum(dist[key]) + sets;
    used.add(key);
  });

  const bookedSizeRanges = Array.from(used).join(", ") || "—";
  const sizeDistributionText = sizeDistributionToText_(dist);

  return {
    bookedSizeRanges,
    sizeDistribution: dist,
    sizeDistributionText
  };
}

function sizeDistributionToText_(dist) {
  const parts = [];
  CUSTOMER_STD_SIZES_.forEach(k => {
    const v = toNum((dist || {})[k] || 0);
    if (v > 0) parts.push(`${k}:${v}`);
  });
  return parts.length ? parts.join(", ") : "—";
}
