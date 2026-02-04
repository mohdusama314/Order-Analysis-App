/********************* ORDER FILTER SERVICE *********************/

/**
 * ✅ Series matching rules:
 * - "ALL" or empty -> no filter
 * - "DES-*" -> any article starting with "DES-"
 * - "DES-RNF" -> match "DES-RNF-..." (prefix) OR exact "DES-RNF"
 * - Any other value -> treat as prefix
 */
function matchSeries_(articleNo, series) {
  const s = norm(series);
  if (!s || s === "ALL") return true;

  const a = norm(articleNo);
  if (!a) return false;

  if (s === "DES-*") return a.startsWith("DES-");

  // strict prefix: "DES-RNF" should match "DES-RNF-001" etc.
  if (a === s) return true;
  return a.startsWith(s + "-") || a.startsWith(s);
}

/**
 * ✅ Search matching rules:
 * - q matches Article No OR Customer Name (case-insensitive)
 * - also tries customerId as fallback (helpful)
 */
function matchSearch_(orderObj, q) {
  const query = norm(q).toLowerCase();
  if (!query) return true;

  const a = norm(orderObj.articleNo).toLowerCase();
  const cn = norm(orderObj.customerName).toLowerCase();
  const cid = norm(orderObj.customerId).toLowerCase();

  return (
    (a && a.includes(query)) ||
    (cn && cn.includes(query)) ||
    (cid && cid.includes(query))
  );
}

/**
 * ✅ Main orders filter used by ALL views.
 * Now supports:
 * - dateFrom/dateTo
 * - agent/state/city
 * - q (search)
 * - series
 */
function filterOrders_(orders, options) {
  options = options || {};

  const dateFrom = options.dateFrom ? new Date(options.dateFrom) : null;
  const dateTo = options.dateTo ? new Date(options.dateTo) : null;

  const agent = norm(options.agent);
  const state = norm(options.state);
  const city  = norm(options.city);

  const q = norm(options.q);
  const series = norm(options.series) || "ALL";

  return (orders || []).filter(o => {
    // ✅ date range
    if (dateFrom || dateTo) {
      const d = toDate(o.timestamp);
      if (!d) return false;
      if (dateFrom && d < dateFrom) return false;

      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        if (d > end) return false;
      }
    }

    // ✅ agent/state/city
    if (agent && norm(o.agent).toLowerCase() !== agent.toLowerCase()) return false;
    if (state && norm(o.state).toLowerCase() !== state.toLowerCase()) return false;
    if (city  && norm(o.city).toLowerCase()  !== city.toLowerCase())  return false;

    // ✅ series filter (article based)
    if (!matchSeries_(o.articleNo, series)) return false;

    // ✅ search filter (article OR customer name)
    if (!matchSearch_(o, q)) return false;

    return true;
  });
}

/**
 * Product filter remains same.
 */
function applyProductFilter_(rows, filterType, topN) {
  const r = [...(rows || [])];
  topN = Number(topN || 20);

  switch (filterType) {
    case "CURRENT_STOCK":
      return r.filter(x => (x.availableSets || 0) > 0);

    case "MAX_BOOKED":
      return r.filter(x => (x.bookedSets || 0) > 0)
        .sort((a,b) => (b.bookedSets||0)-(a.bookedSets||0))
        .slice(0, topN);

    case "MIN_BOOKED":
      return r.filter(x => (x.bookedSets || 0) > 0)
        .sort((a,b) => (a.bookedSets||0)-(b.bookedSets||0))
        .slice(0, topN);

    case "BOOKED_NOT_AVAILABLE":
      return r.filter(x => (x.bookedSets||0) > 0 && (x.availableSets||0) === 0);

    case "PARTIALLY_AVAILABLE":
      return r.filter(x =>
        (x.bookedSets||0) > 0 &&
        (x.availableSets||0) > 0 &&
        (x.availableSets||0) < (x.bookedSets||0)
      );

    case "BOOKED_BY_5STAR":
      return r.filter(x => (x.bookedBy5StarSets||0) > 0);

    default:
      return r;
  }
}
