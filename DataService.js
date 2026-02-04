/********************* DATA SERVICE *********************/
function getSheet_(name) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(name);
  if (!sh) throw new Error(`Sheet not found: ${name}`);
  return sh;
}

function getTable_(sheetName) {
  const sh = getSheet_(sheetName);
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return { headers: [], rows: [] };

  const headers = values[0].map(h => String(h).trim());
  const rows = values.slice(1).map(r => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = r[i]);
    return obj;
  });
  return { headers, rows };
}

function mustGet_(row, key, fallback = "") {
  return (row[key] !== undefined && row[key] !== null) ? row[key] : fallback;
}

function getDataBundle_() {
  const customers = getTable_(CONFIG.SHEETS.CUSTOMERS);
  const ordersRaw = getTable_(CONFIG.SHEETS.ORDERS);
  const catalogue = getTable_(CONFIG.SHEETS.CATALOGUE);

  // customers map
  const custMap = new Map();
  customers.rows.forEach(r => {
    const id = norm(mustGet_(r, CONFIG.HEADERS.CUSTOMERS.CUSTOMER_ID));
    if (!id) return;
    custMap.set(id, {
      customerId: id,
      customerName: norm(mustGet_(r, CONFIG.HEADERS.CUSTOMERS.CUSTOMER_NAME)),
      phone: norm(mustGet_(r, CONFIG.HEADERS.CUSTOMERS.PHONE)),
      agent: norm(mustGet_(r, CONFIG.HEADERS.CUSTOMERS.AGENT)),
      city: norm(mustGet_(r, CONFIG.HEADERS.CUSTOMERS.CITY)),
      state: norm(mustGet_(r, CONFIG.HEADERS.CUSTOMERS.STATE)),
    });
  });

  // catalogue map
  const catMap = new Map();
  catalogue.rows.forEach(r => {
    const a = norm(mustGet_(r, CONFIG.HEADERS.CATALOGUE.ARTICLE_NO));
    if (!a) return;
    catMap.set(a, {
      articleNo: a,
      img: norm(mustGet_(r, CONFIG.HEADERS.CATALOGUE.IMG)),
      qr: norm(mustGet_(r, CONFIG.HEADERS.CATALOGUE.QR)),
      articleName: norm(mustGet_(r, CONFIG.HEADERS.CATALOGUE.ARTICLE_NAME)),
      availableSets: toNum(mustGet_(r, CONFIG.HEADERS.CATALOGUE.AVAILABLE_SETS)),
    });
  });

  // normalize orders
  const orders = ordersRaw.rows.map(r => ({
    timestamp: mustGet_(r, CONFIG.HEADERS.ORDERS.TS),
    orderNo: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.ORDER_NO)),
    customerId: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.CUSTOMER_ID)),
    articleNo: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.ARTICLE_NO)),
    size: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.SIZE)),
    sets: toNum(mustGet_(r, CONFIG.HEADERS.ORDERS.SETS)),
    customerName: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.CUSTOMER_NAME)),
    agent: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.AGENT)),
    city: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.CITY)),
    state: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.STATE)),
    phone: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.PHONE)),
    pdf: norm(mustGet_(r, CONFIG.HEADERS.ORDERS.PDF)),
  })).filter(o => o.customerId && o.articleNo && o.orderNo);

  return { customers, orders, catalogue, custMap, catMap };
}
