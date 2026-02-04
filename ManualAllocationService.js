
/********************* MANUAL ALLOCATION SERVICE *********************/
/**
 * Sheet: CONFIG.SHEETS.MANUAL_ALLOCATIONS (default "ManualAllocations")
 * Columns:
 * A: Updated At
 * B: Article No
 * C: Customer ID
 * D: Manual Sets
 */

function manualAllocSheetName_() {
  return (CONFIG && CONFIG.SHEETS && CONFIG.SHEETS.MANUAL_ALLOCATIONS)
    ? CONFIG.SHEETS.MANUAL_ALLOCATIONS
    : "ManualAllocations";
}

function ensureManualAllocSheet_() {
  const ss = SpreadsheetApp.getActive();
  const name = manualAllocSheetName_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, 4).setValues([["Updated At", "Article No", "Customer ID", "Manual Sets"]]);
  }
  return sh;
}

function toIntNonNeg_(v) {
  const n = Math.floor(Number(v || 0));
  return isFinite(n) ? Math.max(0, n) : 0;
}

/**
 * Returns:
 * {
 *   byCustArticle: { [customerId]: { [articleNo]: manualSets } },
 *   byArticle: { [articleNo]: sumManualSets },
 *   byCustomer: { [customerId]: sumManualSets }
 * }
 */
function readManualAllocations_() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(manualAllocSheetName_());
  if (!sh) return { byCustArticle: {}, byArticle: {}, byCustomer: {} };

  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { byCustArticle: {}, byArticle: {}, byCustomer: {} };

  const values = sh.getRange(2, 1, lastRow - 1, 4).getValues();

  const byCustArticle = {};
  const byArticle = {};
  const byCustomer = {};

  values.forEach(r => {
    const articleNo = norm(r[1]);
    const customerId = norm(r[2]);
    const sets = toIntNonNeg_(r[3]);

    if (!articleNo || !customerId) return;

    if (!byCustArticle[customerId]) byCustArticle[customerId] = {};
    byCustArticle[customerId][articleNo] = sets;

    byArticle[articleNo] = (byArticle[articleNo] || 0) + sets;
    byCustomer[customerId] = (byCustomer[customerId] || 0) + sets;
  });

  return { byCustArticle, byArticle, byCustomer };
}

function upsertManualAllocation_(articleNo, customerId, manualSets) {
  const aNo = norm(articleNo);
  const cid = norm(customerId);
  const sets = toIntNonNeg_(manualSets);

  if (!aNo || !cid) throw new Error("Invalid article/customer");

  const sh = ensureManualAllocSheet_();
  const lastRow = sh.getLastRow();
  const now = new Date();

  if (lastRow < 2) {
    sh.appendRow([now, aNo, cid, sets]);
    return;
  }

  const data = sh.getRange(2, 1, lastRow - 1, 4).getValues();

  for (let i = 0; i < data.length; i++) {
    const rowArticle = norm(data[i][1]);
    const rowCid = norm(data[i][2]);
    if (rowArticle === aNo && rowCid === cid) {
      sh.getRange(i + 2, 1, 1, 4).setValues([[now, aNo, cid, sets]]);
      return;
    }
  }

  sh.appendRow([now, aNo, cid, sets]);
}

/** called from Index.html */
function apiSetManualAllocation(articleNo, customerId, manualSets) {
  upsertManualAllocation_(articleNo, customerId, manualSets);
  return { ok: true };
}
