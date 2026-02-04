/********************* SHORTAGE PRIORITY SERVICE *********************/
function getShortagePriority_(options) {
  options = options || {};
  const bundle = getDataBundle_();
  const ratingById = computeCustomerRatings_(bundle.orders);

  const filteredOrders = filterOrders_(bundle.orders, options);

  const overlay = options.allocOverlay || {
    allocatedByCustArticle: {},
    allocatedTotalByCustomer: {},
    remainingByArticle: {},
  };

  const allocatedByCustArticle = overlay.allocatedByCustArticle || {};
  const allocatedTotalByCustomer = overlay.allocatedTotalByCustomer || {};
  const remainingByArticle = overlay.remainingByArticle || {};

  // booked by cust-article
  const bookedCA = new Map();
  const bookedTotalByCustomer = new Map();

  filteredOrders.forEach(o => {
    const key = `${o.customerId}||${o.articleNo}`;
    bookedCA.set(key, (bookedCA.get(key) || 0) + o.sets);
    bookedTotalByCustomer.set(o.customerId, (bookedTotalByCustomer.get(o.customerId) || 0) + o.sets);
  });

  const pendingByArticle = new Map();
  const customersByArticle = new Map();

  bookedCA.forEach((bookedSets, key) => {
    const [cid, article] = key.split("||");
    const alloc = toNum(((allocatedByCustArticle[cid] || {})[article]) || 0);
    const pending = Math.max(0, toNum(bookedSets) - alloc);
    if (pending <= 0) return;

    pendingByArticle.set(article, (pendingByArticle.get(article) || 0) + pending);

    if (!customersByArticle.has(article)) customersByArticle.set(article, []);
    const c = bundle.custMap.get(cid) || {};
    const stars = ratingById.get(cid)?.stars || 1;

    customersByArticle.get(article).push({
      customerId: cid,
      customerName: c.customerName || "",
      stars,
      pendingForArticle: pending,
      bookedTotal: toNum(bookedTotalByCustomer.get(cid) || 0),
      allocatedTotal: toNum(allocatedTotalByCustomer[cid] || 0),
      pendingTotal: Math.max(0, toNum(bookedTotalByCustomer.get(cid) || 0) - toNum(allocatedTotalByCustomer[cid] || 0)),
    });
  });

  const rows = [];
  customersByArticle.forEach((custList, articleNo) => {
    const totalPending = pendingByArticle.get(articleNo) || 0;
    if (totalPending <= 0) return;

    // remaining stock after alloc or catalogue
    let remaining = remainingByArticle.hasOwnProperty(articleNo)
      ? toNum(remainingByArticle[articleNo])
      : toNum((bundle.catMap.get(articleNo)?.availableSets) || 0);

    // only shortage where remaining == 0
    if (remaining > 0) return;

    const suggestions = buildCustomerSuggestions_(custList, totalPending);

    const cat = bundle.catMap.get(articleNo) || {};
    rows.push({
      articleNo,
      articleName: cat.articleName || "",
      shortageSets: totalPending,
      remainingAfterAlloc: remaining,
      s1: suggestions[0] || "",
      s2: suggestions[1] || "",
      s3: suggestions[2] || "",
    });
  });

  rows.sort((a,b) => (b.shortageSets - a.shortageSets));

  return {
    meta: { generatedAt: new Date().toISOString(), shortageArticles: rows.length },
    rows,
  };
}

function buildCustomerSuggestions_(custList, incomingSetsAssumed) {
  const list = [...custList];

  const minStars = Math.min(...list.map(x => x.stars || 1));
  const lowStar = list.filter(x => (x.stars || 1) === minStars);

  const candidates = lowStar
    .map(x => {
      const mod = (x.allocatedTotal || 0) % CONFIG.CASE_SIZE;
      const gap = mod === 0 ? CONFIG.CASE_SIZE : (CONFIG.CASE_SIZE - mod);
      const assured =
        (x.pendingTotal || 0) >= gap &&
        (x.pendingForArticle || 0) >= gap &&
        incomingSetsAssumed >= gap;
      return { ...x, gap, assured };
    })
    .filter(x => x.assured)
    .sort((a,b) => (a.gap - b.gap) || (b.pendingForArticle - a.pendingForArticle));

  list.sort((a,b) =>
    (b.stars - a.stars) ||
    (b.pendingForArticle - a.pendingForArticle) ||
    (b.pendingTotal - a.pendingTotal)
  );

  if (candidates.length) {
    const top = candidates[0];
    const idx = list.findIndex(x => x.customerId === top.customerId);
    if (idx >= 0) list.splice(idx, 1);
    list.unshift(top);
  }

  return list.slice(0,3).map((x, i) => {
    const star = starsText(x.stars);
    const reason = (candidates.length && x.customerId === candidates[0].customerId)
      ? ` • Complete Case (+${x.gap})`
      : (x.stars === 5 ? ` • High Priority` : ``);

    return `${i+1}) ${x.customerName || x.customerId} (${star}) - Pending ${x.pendingForArticle}${reason}`;
  });
}
