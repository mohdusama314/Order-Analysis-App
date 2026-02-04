/********************* ALLOCATION SERVICE *********************/
/**
 * Allocation Criteria:
 * - Priority by rating (higher stars first)
 * - Special condition:
 *   lowest rating customer gets priority ONLY IF case completion is assured (18 sets)
 *
 * options:
 * { dateFrom?, dateTo?, agent?, state?, city? }  // if you pass filters -> allocation uses filtered bookings
 * If you pass empty options -> allocation uses all bookings (all-time)
 */
function runGlobalAllocation_(options) {
  options = options || {};
  const bundle = getDataBundle_();

  const ordersForAlloc = filterOrders_(bundle.orders, options);

  // Ratings MUST be GLOBAL (performance metric)
  const ratingById = computeCustomerRatings_(bundle.orders);

  // ✅ Manual allocations (LIVE)
  const manual = readManualAllocations_();
  const manualByArticle = manual.byArticle || {};
  const manualByCustomer = manual.byCustomer || {};
  const manualByCustArticle = manual.byCustArticle || {};

  // stock per article (reduce by manual first)
  const stock = new Map();
  bundle.catMap.forEach((v, k) => {
    const avail = v.availableSets || 0;
    const m = toNum(manualByArticle[k] || 0);
    stock.set(k, Math.max(0, avail - m));
  });

  // booked per customer per article
  const bookedCA = new Map(); // cid||article -> bookedSets
  const bookedTotalByCustomer = new Map(); // cid -> bookedTotalSets
  const pdfsByCustomer = new Map();

  ordersForAlloc.forEach(o => {
    const key = `${o.customerId}||${o.articleNo}`;
    bookedCA.set(key, (bookedCA.get(key) || 0) + o.sets);
    bookedTotalByCustomer.set(o.customerId, (bookedTotalByCustomer.get(o.customerId) || 0) + o.sets);

    if (o.pdf) {
      const arr = pdfsByCustomer.get(o.customerId) || [];
      if (arr.length < 5 && !arr.includes(o.pdf)) arr.push(o.pdf);
      pdfsByCustomer.set(o.customerId, arr);
    }
  });

  function custMeta(id) {
    const c = bundle.custMap.get(id) || {};
    const r = ratingById.get(id) || { stars: 1, totalSets: 0 };
    return {
      customerId: id,
      customerName: c.customerName || "",
      agent: c.agent || "",
      city: c.city || "",
      state: c.state || "",
      phone: c.phone || "",
      stars: r.stars,
      totalOrderedSets: r.totalSets || 0,
      pdfs: (pdfsByCustomer.get(id) || []),
    };
  }

  const customers = uniq(ordersForAlloc.map(o => o.customerId)).map(id => {
    const bookedTotal = bookedTotalByCustomer.get(id) || 0;
    const manualTotal = toNum(manualByCustomer[id] || 0);

    return {
      ...custMeta(id),
      pendingTotal: Math.max(0, bookedTotal - manualTotal),
      allocatedTotal: manualTotal, // ✅ start from manual
    };
  });

  const articlesByCustomer = new Map();
  customers.forEach(c => articlesByCustomer.set(c.customerId, []));

  bookedCA.forEach((sets, key) => {
    const [cid, aid] = key.split("||");
    if (!articlesByCustomer.has(cid)) articlesByCustomer.set(cid, []);

    const m = toNum(((manualByCustArticle[cid] || {})[aid]) || 0);
    const pending = Math.max(0, sets - m);

    articlesByCustomer.get(cid).push({
      articleNo: aid,
      bookedSets: sets,
      pendingSets: pending
    });
  });

  const allocations = [];

  // ✅ AUTO-only overlays (manual stays separate)
  const allocatedByArticle = {};
  const allocatedTotalByCustomer = {};
  const allocatedByCustArticle = {}; // cid -> { article -> allocated }

  function addAllocRow_(cust, articleNo, give, ruleApplied) {
    const cat = bundle.catMap.get(articleNo) || {};
    allocations.push({
      timestamp: new Date(),
      ruleApplied,
      customerId: cust.customerId,
      customerName: cust.customerName,
      stars: cust.stars,
      articleNo,
      articleName: cat.articleName || "",
      allocatedSets: give,
      remainingStockSets: stock.get(articleNo) || 0,
    });

    allocatedByArticle[articleNo] = (allocatedByArticle[articleNo] || 0) + give;
    allocatedTotalByCustomer[cust.customerId] = (allocatedTotalByCustomer[cust.customerId] || 0) + give;

    if (!allocatedByCustArticle[cust.customerId]) allocatedByCustArticle[cust.customerId] = {};
    allocatedByCustArticle[cust.customerId][articleNo] =
      (allocatedByCustArticle[cust.customerId][articleNo] || 0) + give;
  }

  function customerStockPotential_(cid) {
    const items = articlesByCustomer.get(cid) || [];
    return items.reduce((sum, it) => sum + Math.min(it.pendingSets, stock.get(it.articleNo) || 0), 0);
  }

  function allocateToCustomer_(cust, maxSets, rule) {
    let remainingToGive = maxSets;
    const items = (articlesByCustomer.get(cust.customerId) || []).sort((a,b) => b.pendingSets - a.pendingSets);

    for (const it of items) {
      if (remainingToGive <= 0) break;
      const available = stock.get(it.articleNo) || 0;
      if (available <= 0) continue;

      const need = it.pendingSets;
      if (need <= 0) continue;

      const give = Math.min(need, available, remainingToGive);
      if (give <= 0) continue;

      it.pendingSets -= give;
      stock.set(it.articleNo, available - give);

      cust.allocatedTotal += give;
      cust.pendingTotal -= give;

      addAllocRow_(cust, it.articleNo, give, rule);
      remainingToGive -= give;
    }
  }

  // ---- Special condition: lowest rating case completion (assured only) ----
  const minStars = customers.length ? Math.min(...customers.map(c => c.stars)) : 1;
  const lowStarCustomers = customers.filter(c => c.stars === minStars);

  lowStarCustomers
    .sort((a,b) => (b.pendingTotal - a.pendingTotal))
    .forEach(c => {
      const mod = c.allocatedTotal % CONFIG.CASE_SIZE;
      const gap = mod === 0 ? 0 : (CONFIG.CASE_SIZE - mod);

      if (gap <= 0) return;
      if ((c.pendingTotal || 0) < gap) return;

      const potential = customerStockPotential_(c.customerId);
      if (potential < gap) return;

      allocateToCustomer_(c, gap, "CASE_COMPLETION_EXCEPTION");
    });

  // ---- Normal allocation by stars ----
  customers
    .sort((a,b) =>
      (b.stars - a.stars) ||
      (b.totalOrderedSets - a.totalOrderedSets) ||
      (b.pendingTotal - a.pendingTotal)
    )
    .forEach(c => allocateToCustomer_(c, Infinity, "RATING_PRIORITY"));

  return {
    meta: {
      generatedAt: new Date().toISOString(),
      totalAllocations: allocations.length,
    },
    allocations,
    overlay: {
      // ✅ AUTO-only overlay (manual merged later in WebApp.getLastAllocOverlay_)
      allocatedByArticle,
      allocatedTotalByCustomer,
      allocatedByCustArticle,
      remainingByArticle: {} // kept for compatibility; will be computed dynamically
    },
  };
}
