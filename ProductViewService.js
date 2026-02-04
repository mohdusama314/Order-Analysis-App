
/********************* PRODUCT VIEW SERVICE *********************/

/**
 * Product View requirements:
 * - Filters (current stock, max/min booked, booked but not available, partially available, booked by 5★)
 * - KPI: show unique orders + lines + total sets (meta)
 * - Drilldown: customer-wise bookings for an article
 * Enhancements:
 * - Drilldown: Total Booked = TOTAL SETS booked by customer (not article count)
 * - Drilldown: remove city/state from UI (handled in Index.html)
 *
 * NOTE:
 * Manual allocation functions/constants are kept ONLY in ManualAllocationService.gs
 * to avoid "Identifier ... already been declared" errors.
 */

function getProductView_(options) {
  options = options || {};
  const bundle = getDataBundle_();

  // ratings global
  const ratingById = computeCustomerRatings_(bundle.orders);

  // bookings can be filtered
  const filteredOrders = filterOrders_(bundle.orders, options);

  // KPIs
  const uniqueOrders = uniq(filteredOrders.map(o => o.orderNo)).length;
  const orderLines = filteredOrders.length;
  const totalBookedSets = filteredOrders.reduce((s, o) => s + (Number(o.sets) || 0), 0);

  // keep old name so UI doesn't break
  const totalBookedOrders = uniqueOrders;

  // optional allocation overlay (MERGED auto + manual is already passed from WebApp)
  const overlay = options.allocOverlay || { allocatedByArticle: {}, remainingByArticle: {} };
  const allocatedByArticle = overlay.allocatedByArticle || {};
  const remainingByArticle = overlay.remainingByArticle || {};

  const byArticleBooked = new Map();
  const byArticleOrders = new Map();
  const byArticleBookedBy5 = new Map();

  filteredOrders.forEach(o => {
    const a = o.articleNo;
    byArticleBooked.set(a, (byArticleBooked.get(a) || 0) + o.sets);
    byArticleOrders.set(`${a}||${o.orderNo}`, true);

    const stars = (ratingById.get(o.customerId)?.stars) || 1;
    if (stars === 5) {
      byArticleBookedBy5.set(a, (byArticleBookedBy5.get(a) || 0) + o.sets);
    }
  });

  const allArticles = new Set([...bundle.catMap.keys(), ...byArticleBooked.keys()]);
  const rows = [];

  allArticles.forEach(articleNo => {
    const cat = bundle.catMap.get(articleNo) || {
      articleNo,
      qr: "",
      articleName: "",
      availableSets: 0
    };

    const bookedSets = byArticleBooked.get(articleNo) || 0;
    const bookedOrdersCount = [...byArticleOrders.keys()].filter(k => k.startsWith(articleNo + "||")).length;
    const bookedBy5StarSets = byArticleBookedBy5.get(articleNo) || 0;

    // ✅ allocatedByArticle is already (auto + manual) from WebApp overlay
    const allocatedSets = toNum(allocatedByArticle[articleNo] || 0);

    const remainingAfterAlloc = Object.prototype.hasOwnProperty.call(remainingByArticle, articleNo)
      ? toNum(remainingByArticle[articleNo])
      : Math.max(0, (cat.availableSets || 0) - allocatedSets);

      rows.push({
        articleNo: cat.articleNo,
        articleName: cat.articleName,
        imgUrl: resolveCatalogueImageUrl_(cat.img || ""),

        qr: cat.qr,
        availableSets: cat.availableSets,
        bookedSets,
        bookedOrdersCount,
        bookedBy5StarSets,
        shortageSets: Math.max(0, bookedSets - (cat.availableSets || 0)),
        allocatedSets,
        remainingAfterAlloc
      });

  });

const filterType = options.filterType || "MAX_BOOKED"; // ✅ default as requested
const topN = Number(options.topN || 100);              // ✅ default 100

  const finalRows = applyProductFilter_(rows, filterType, topN)
    .sort((a, b) => (b.bookedSets - a.bookedSets) || (b.availableSets - a.availableSets));

  return {
    meta: {
      filterType,
      totalBookedOrders,
      uniqueOrders,
      orderLines,
      totalBookedSets,
      generatedAt: new Date().toISOString()
    },
    rows: finalRows
  };
}


/**
 * Drill-down: customer-wise bookings + allocated + pending for one article
 * Enhancement:
 * - Total Booked = TOTAL SETS booked by customer (across all articles, under same filters)
 * NEW:
 * - Total Allocated = TOTAL allocated sets of that customer (across all articles)
 * - Cases Completed = floor(Total Allocated / 18)
 * NEW (MANUAL):
 * - Manual Allocation field per customer per article (saved in ManualAllocations sheet)
 * - Allocated + Pending reflect (system allocation + manual allocation)
 */
function getArticleCustomerDrilldown_(articleNo, options) {
  options = options || {};
  const aNo = norm(articleNo);
  if (!aNo) return { meta: {}, rows: [] };

  const bundle = getDataBundle_();
  const ratingById = computeCustomerRatings_(bundle.orders);

  // All filtered orders (for total booked per customer)
  const allFiltered = filterOrders_(bundle.orders, options);

  const totalBookedByCustomer = new Map();
  allFiltered.forEach(o => {
    totalBookedByCustomer.set(
      o.customerId,
      (totalBookedByCustomer.get(o.customerId) || 0) + (Number(o.sets) || 0)
    );
  });

  // Filter only this article for drilldown rows
  const filteredOrders = allFiltered.filter(o => norm(o.articleNo) === aNo);

  // ✅ MERGED overlay (auto + manual) is already passed from WebApp
  const overlay = options.allocOverlay || { allocatedByCustArticle: {}, allocatedTotalByCustomer: {} };
  const allocatedByCustArticle = overlay.allocatedByCustArticle || {};
  const allocatedTotalByCustomer = overlay.allocatedTotalByCustomer || {};

  // ✅ manual only (for input field display) - comes from ManualAllocationService.gs
  const manual = readManualAllocations_();
  const manualByCustArticle = manual.byCustArticle || {};

  const byCustomerBooked = new Map();
  const orderCount = new Map();
  const pdfs = new Map();

  filteredOrders.forEach(o => {
    byCustomerBooked.set(o.customerId, (byCustomerBooked.get(o.customerId) || 0) + (Number(o.sets) || 0));
    orderCount.set(`${o.customerId}||${o.orderNo}`, true);

    if (o.pdf) {
      const arr = pdfs.get(o.customerId) || [];
      if (arr.length < 5 && !arr.includes(o.pdf)) arr.push(o.pdf);
      pdfs.set(o.customerId, arr);
    }
  });

  const rows = [];
  byCustomerBooked.forEach((bookedSets, cid) => {
    const c = bundle.custMap.get(cid) || {};
    const stars = ratingById.get(cid)?.stars || 1;

    // ✅ allocated includes auto + manual (merged overlay)
    const alloc = toNum((allocatedByCustArticle[cid] || {})[aNo] || 0);
    const pending = Math.max(0, bookedSets - alloc);

    const totalAllocatedSets = toNum(allocatedTotalByCustomer[cid] || 0);
    const casesCompleted = Math.floor(totalAllocatedSets / 18);

    // ✅ manual only value (for input)
    const manualAlloc = toNum((manualByCustArticle[cid] || {})[aNo] || 0);

    rows.push({
      customerId: cid,
      customerName: c.customerName || "",
      stars,

      totalBookedSets: toNum(totalBookedByCustomer.get(cid) || 0),

      totalAllocatedSets,
      casesCompleted,

      bookedSets,
      allocatedSets: alloc,
      pendingSets: pending,

      manualAllocatedSets: manualAlloc,

      ordersCount: [...orderCount.keys()].filter(k => k.startsWith(cid + "||")).length,

      city: c.city || "",
      state: c.state || "",
      agent: c.agent || "",
      pdfs: pdfs.get(cid) || []
    });
  });

  rows.sort((x, y) => (y.stars - x.stars) || (y.pendingSets - x.pendingSets));

  const cat = bundle.catMap.get(aNo) || {};
  return {
    meta: {
      articleNo: aNo,
      articleName: cat.articleName || "",
      availableSets: toNum(cat.availableSets || 0),
      generatedAt: new Date().toISOString()
    },
    rows
  };
}
