/********************* RATING SERVICE *********************/
function computeCustomerRatings_(orders) {
  const totals = new Map();
  orders.forEach(o => {
    totals.set(o.customerId, (totals.get(o.customerId) || 0) + (o.sets || 0));
  });

  const ranked = [...totals.entries()]
    .map(([customerId, totalSets]) => ({ customerId, totalSets }))
    .sort((a,b) => b.totalSets - a.totalSets);

  const n = ranked.length;
  const ratingById = new Map();

  ranked.forEach((x, idx) => {
    const pctRank = (idx + 1) / Math.max(n, 1);

    let stars = 1;
    let acc = 0;
    for (const band of CONFIG.RATING_BANDS) {
      acc += band.pct;
      if (pctRank <= acc) { stars = band.stars; break; }
    }

    ratingById.set(x.customerId, {
      stars,
      totalSets: x.totalSets,
      rank: idx + 1,
      totalCustomers: n,
    });
  });

  return ratingById;
}
