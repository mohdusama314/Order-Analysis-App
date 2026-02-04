/********************* SHEET WRITER *********************/
function ensureSheet_(name) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  return sh;
}

function clearAndWrite_(sheetName, headers, rows) {
  const sh = ensureSheet_(sheetName);
  sh.clearContents();
  sh.getRange(1,1,1,headers.length).setValues([headers]);
  if (!rows.length) return;
  const values = rows.map(r => headers.map(h => r[h]));
  sh.getRange(2,1,values.length,headers.length).setValues(values);
}

function saveProductViewToSheet_(res) {
  const headers = [
    "Article No","Article Name","Article QR Code",
    "Available Sets","Booked Sets","Allocated Sets","Remaining After Allocation",
    "Booked by 5★ Sets","Shortage Sets"
  ];

  const rows = (res.rows||[]).map(r => ({
    "Article No": r.articleNo,
    "Article Name": r.articleName,
    "Article QR Code": r.qr,
    "Available Sets": r.availableSets,
    "Booked Sets": r.bookedSets,
    "Allocated Sets": r.allocatedSets || 0,
    "Remaining After Allocation": (r.remainingAfterAlloc ?? ""),
    "Booked by 5★ Sets": r.bookedBy5StarSets,
    "Shortage Sets": r.shortageSets,
  }));

  clearAndWrite_(CONFIG.SHEETS.PRODUCT_VIEW, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.PRODUCT_VIEW);
  sh.getRange(1, headers.length+2).setValue("Total Booked Orders");
  sh.getRange(2, headers.length+2).setValue(res.meta.totalBookedOrders || 0);
  sh.getRange(3, headers.length+2).setValue("Generated At");
  sh.getRange(4, headers.length+2).setValue(res.meta.generatedAt || "");
}

function saveAllocationsToSheet_(allocRes) {
  const headers = [
    "Timestamp","Rule Applied","Customer ID","Customer Name","Stars",
    "Article No","Article Name","Allocated Sets","Remaining Stock (Sets)"
  ];

  const rows = (allocRes.allocations||[]).map(a => ({
    "Timestamp": a.timestamp,
    "Rule Applied": a.ruleApplied,
    "Customer ID": a.customerId,
    "Customer Name": a.customerName,
    "Stars": a.stars,
    "Article No": a.articleNo,
    "Article Name": a.articleName,
    "Allocated Sets": a.allocatedSets,
    "Remaining Stock (Sets)": a.remainingStockSets,
  }));

  clearAndWrite_(CONFIG.SHEETS.ALLOCATIONS, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.ALLOCATIONS);
  sh.getRange(1, headers.length+2).setValue("Total Allocations");
  sh.getRange(2, headers.length+2).setValue(allocRes.meta.totalAllocations || 0);
  sh.getRange(3, headers.length+2).setValue("Generated At");
  sh.getRange(4, headers.length+2).setValue(allocRes.meta.generatedAt || "");
}

function saveShortagePriorityToSheet_(shortRes) {
  const headers = [
    "Article No","Article Name","Shortage Sets (Pending)","Remaining After Allocation",
    "Suggestion 1","Suggestion 2","Suggestion 3"
  ];

  const rows = (shortRes.rows||[]).map(r => ({
    "Article No": r.articleNo,
    "Article Name": r.articleName,
    "Shortage Sets (Pending)": r.shortageSets,
    "Remaining After Allocation": r.remainingAfterAlloc,
    "Suggestion 1": r.s1,
    "Suggestion 2": r.s2,
    "Suggestion 3": r.s3,
  }));

  clearAndWrite_(CONFIG.SHEETS.SHORTAGE, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.SHORTAGE);
  sh.getRange(1, headers.length+2).setValue("Shortage Articles");
  sh.getRange(2, headers.length+2).setValue(shortRes.meta.shortageArticles || 0);
  sh.getRange(3, headers.length+2).setValue("Generated At");
  sh.getRange(4, headers.length+2).setValue(shortRes.meta.generatedAt || "");
}

/** ✅ UPDATED: Customer View sheet columns match new UI */
function saveCustomerViewToSheet_(res) {
  const headers = [
    "Customer ID","Customer Name","Stars",
    "Total Booked Sets","Total Allocated Sets","Pending Sets",
    "Cases Completed","Completion %","Likely Complete Case"
  ];

  const rows = (res.rows||[]).map(r => ({
    "Customer ID": r.customerId,
    "Customer Name": r.customerName,
    "Stars": starsText(r.stars),
    "Total Booked Sets": r.bookedTotal,
    "Total Allocated Sets": r.allocatedTotal,
    "Pending Sets": r.pendingTotal,
    "Cases Completed": r.casesCompleted,
    "Completion %": r.completionPct,
    "Likely Complete Case": r.likelyCompleteCase ? "YES" : "NO",
  }));

  clearAndWrite_(CONFIG.SHEETS.CUSTOMER_VIEW, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.CUSTOMER_VIEW);
  sh.getRange(1, headers.length+2).setValue("Customers");
  sh.getRange(2, headers.length+2).setValue(res.meta.totalCustomers || 0);
  sh.getRange(3, headers.length+2).setValue("Generated At");
  sh.getRange(4, headers.length+2).setValue(res.meta.generatedAt || "");
}

/** ✅ UPDATED: Customer Detail now includes size columns + Final Size Distribution */
function saveCustomerDetailToSheet_(res) {
  const headers = [
    "Article No","Article Name","Booked Sets","Allocated Sets","Pending Sets",
    "Booked Size Ranges",
    "S TO L","S TO XL","M TO L","L TO XL","M TO XL","M TO XXL","L TO XXL",
    "3XL TO 4XL","3XL TO 5XL","5XL TO 7XL","6XL TO 7XL",
    "26 To 32","32 To 36","26 To 36","26 To 30",
    "Final Size Distribution"
  ];

  const rows = (res.items||[]).map(x => {
    const d = x.sizeDistribution || {};
    return ({
      "Article No": x.articleNo,
      "Article Name": x.articleName,
      "Booked Sets": x.bookedSets,
      "Allocated Sets": x.allocatedSets,
      "Pending Sets": x.pendingSets,
      "Booked Size Ranges": x.bookedSizeRanges || "—",

      "S TO L": Math.round(toNum(d["S TO L"] || 0)),
      "S TO XL": Math.round(toNum(d["S TO XL"] || 0)),
      "M TO L": Math.round(toNum(d["M TO L"] || 0)),
      "L TO XL": Math.round(toNum(d["L TO XL"] || 0)),
      "M TO XL": Math.round(toNum(d["M TO XL"] || 0)),
      "M TO XXL": Math.round(toNum(d["M TO XXL"] || 0)),
      "L TO XXL": Math.round(toNum(d["L TO XXL"] || 0)),
      "3XL TO 4XL": Math.round(toNum(d["3XL TO 4XL"] || 0)),
      "3XL TO 5XL": Math.round(toNum(d["3XL TO 5XL"] || 0)),
      "5XL TO 7XL": Math.round(toNum(d["5XL TO 7XL"] || 0)),
      "6XL TO 7XL": Math.round(toNum(d["6XL TO 7XL"] || 0)),

      "26 To 32": Math.round(toNum(d["26 To 32"] || 0)),
      "32 To 36": Math.round(toNum(d["32 To 36"] || 0)),
      "26 To 36": Math.round(toNum(d["26 To 36"] || 0)),
      "26 To 30": Math.round(toNum(d["26 To 30"] || 0)),

      "Final Size Distribution": x.sizeDistributionText || "—",
    });
  });

  clearAndWrite_(CONFIG.SHEETS.CUSTOMER_DETAIL, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.CUSTOMER_DETAIL);
  sh.getRange(1, headers.length+2).setValue("Customer");
  sh.getRange(2, headers.length+2).setValue(`${res.meta.customerName} (${starsText(res.meta.stars)})`);
  sh.getRange(3, headers.length+2).setValue("Total Booked");
  sh.getRange(4, headers.length+2).setValue(res.meta.totalBooked || 0);
  sh.getRange(5, headers.length+2).setValue("Total Allocated");
  sh.getRange(6, headers.length+2).setValue(res.meta.totalAllocated || 0);
  sh.getRange(7, headers.length+2).setValue("Generated At");
  sh.getRange(8, headers.length+2).setValue(res.meta.generatedAt || "");
}

/**
 * ✅ UPDATED (PRODUCTION VIEW):
 * - Still NO "Remaining Stock"
 * - Now writes separate size columns S..7XL (because you added these in Catalogue sheet)
 */
function saveProductionViewToSheet_(res) {
  const headers = [
    "Article No","Article Name",
    "Booked Sets","Pending Sets",
    "Booked Size Ranges",
    "S TO L","S TO XL","M TO L","L TO XL","M TO XL","M TO XXL","L TO XXL",
    "3XL TO 4XL","3XL TO 5XL","5XL TO 7XL","6XL TO 7XL",
    "26 To 32","32 To 36","26 To 36","26 To 30",
    "Final Size Distribution"
  ];

  const rows = (res.outOfStock||[]).map(x => {
    const d = x.sizeDistribution || {};
    return {
      "Article No": x.articleNo,
      "Article Name": x.articleName,
      "Booked Sets": x.bookedSets,
      "Pending Sets": x.pendingSets,
      "Booked Size Ranges": x.bookedSizeRanges || "—",

      "S TO L": Math.round(toNum(d["S TO L"] || 0)),
      "S TO XL": Math.round(toNum(d["S TO XL"] || 0)),
      "M TO L": Math.round(toNum(d["M TO L"] || 0)),
      "L TO XL": Math.round(toNum(d["L TO XL"] || 0)),
      "M TO XL": Math.round(toNum(d["M TO XL"] || 0)),
      "M TO XXL": Math.round(toNum(d["M TO XXL"] || 0)),
      "L TO XXL": Math.round(toNum(d["L TO XXL"] || 0)),
      "3XL TO 4XL": Math.round(toNum(d["3XL TO 4XL"] || 0)),
      "3XL TO 5XL": Math.round(toNum(d["3XL TO 5XL"] || 0)),
      "5XL TO 7XL": Math.round(toNum(d["5XL TO 7XL"] || 0)),
      "6XL TO 7XL": Math.round(toNum(d["6XL TO 7XL"] || 0)),

      "26 To 32": Math.round(toNum(d["26 To 32"] || 0)),
      "32 To 36": Math.round(toNum(d["32 To 36"] || 0)),
      "26 To 36": Math.round(toNum(d["26 To 36"] || 0)),
      "26 To 30": Math.round(toNum(d["26 To 30"] || 0)),

      "Final Size Distribution": x.sizeDistributionText || "—",
    };
  });

  clearAndWrite_(CONFIG.SHEETS.PRODUCTION_VIEW, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.PRODUCTION_VIEW);
  sh.getRange(1, headers.length+2).setValue("Out-of-Stock Articles");
  sh.getRange(2, headers.length+2).setValue(res.meta.outOfStockArticles || 0);
  sh.getRange(3, headers.length+2).setValue("Generated At");
  sh.getRange(4, headers.length+2).setValue(res.meta.generatedAt || "");
}

/**
 * ✅ UPDATED (PRODUCTION DETAIL):
 * Added size columns S..7XL as well (mandatory matching with new size system)
 */
function saveProductionDetailToSheet_(res) {
  const headers = [
    "Customer ID","Customer Name","Stars",
    "Booked Sets","Allocated Sets","Pending Sets",
    "Booked Size Ranges",
    "S TO L","S TO XL","M TO L","L TO XL","M TO XL","M TO XXL","L TO XXL",
    "3XL TO 4XL","3XL TO 5XL","5XL TO 7XL","6XL TO 7XL",
    "26 To 32","32 To 36","26 To 36","26 To 30",
    "Final Size Distribution",
    "City","State","Agent","PDFs"
  ];

  const rows = (res.rows||[]).map(r => {
    const d = r.sizeDistribution || {};
    return {
      "Customer ID": r.customerId,
      "Customer Name": r.customerName,
      "Stars": starsText(r.stars),
      "Booked Sets": r.bookedSets,
      "Allocated Sets": r.allocatedSets,
      "Pending Sets": r.pendingSets,
      "Booked Size Ranges": r.bookedSizeRanges || "—",

      "S TO L": Math.round(toNum(d["S TO L"] || 0)),
      "S TO XL": Math.round(toNum(d["S TO XL"] || 0)),
      "M TO L": Math.round(toNum(d["M TO L"] || 0)),
      "L TO XL": Math.round(toNum(d["L TO XL"] || 0)),
      "M TO XL": Math.round(toNum(d["M TO XL"] || 0)),
      "M TO XXL": Math.round(toNum(d["M TO XXL"] || 0)),
      "L TO XXL": Math.round(toNum(d["L TO XXL"] || 0)),
      "3XL TO 4XL": Math.round(toNum(d["3XL TO 4XL"] || 0)),
      "3XL TO 5XL": Math.round(toNum(d["3XL TO 5XL"] || 0)),
      "5XL TO 7XL": Math.round(toNum(d["5XL TO 7XL"] || 0)),
      "6XL TO 7XL": Math.round(toNum(d["6XL TO 7XL"] || 0)),

      "26 To 32": Math.round(toNum(d["26 To 32"] || 0)),
      "32 To 36": Math.round(toNum(d["32 To 36"] || 0)),
      "26 To 36": Math.round(toNum(d["26 To 36"] || 0)),
      "26 To 30": Math.round(toNum(d["26 To 30"] || 0)),

      "Final Size Distribution": r.sizeDistributionText || "—",

      "City": r.city,
      "State": r.state,
      "Agent": r.agent,
      "PDFs": (r.pdfs || []).join(" | "),
    };
  });

  clearAndWrite_(CONFIG.SHEETS.PRODUCTION_DETAIL, headers, rows);

  const sh = ensureSheet_(CONFIG.SHEETS.PRODUCTION_DETAIL);
  sh.getRange(1, headers.length+2).setValue("Article");
  sh.getRange(2, headers.length+2).setValue(`${res.meta.articleNo} - ${res.meta.articleName}`);
  sh.getRange(3, headers.length+2).setValue("Generated At");
  sh.getRange(4, headers.length+2).setValue(res.meta.generatedAt || "");
}
