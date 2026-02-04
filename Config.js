/********************* CONFIG *********************/
const CONFIG = {
  CASE_SIZE: 18,

  CATALOGUE_IMAGES_FOLDER_ID: "1B12ZuO-7rvsk7ShKLnMdPWmPPb1EcmHK",
  
  SHEETS: {
    CUSTOMERS: "Customers",
    ORDERS: "Orders",
    CATALOGUE: "Catalogue",

    PRODUCT_VIEW: "ProductView",
    ALLOCATIONS: "Allocations",
    SHORTAGE: "ShortagePriority",

    CUSTOMER_VIEW: "CustomerView",
    CUSTOMER_DETAIL: "CustomerDetail",

    PRODUCTION_VIEW: "ProductionView",
    PRODUCTION_DETAIL: "ProductionDetail",

    // ✅ Manual allocations sheet name (single source of truth)
    MANUAL_ALLOCATIONS: "ManualAllocations",

    CONFIG: "_CONFIG",
  },

  // Customer rating bands based on Total Ordered Sets rank (GLOBAL)
  // Top 10% = 5★, next 20% = 4★, next 30% = 3★, next 20% = 2★, rest = 1★
  RATING_BANDS: [
    { pct: 0.10, stars: 5 },
    { pct: 0.20, stars: 4 },
    { pct: 0.30, stars: 3 },
    { pct: 0.20, stars: 2 },
    { pct: 1.00, stars: 1 },
  ],

  HEADERS: {
    CUSTOMERS: {
      CUSTOMER_ID: "Customer ID",
      CUSTOMER_NAME: "Customer Name",
      PHONE: "Phone No.",
      AGENT: "Agent Name",
      CITY: "City",
      STATE: "State",
    },
    CATALOGUE: {
      ARTICLE_NO: "Article No",
      IMG: "IMG",
      QR: "Article QR Code",
      ARTICLE_NAME: "Article Name",
      AVAILABLE_SETS: "Available Qty in Sets",
    },
    ORDERS: {
      TS: "Timestamp",
      ORDER_NO: "Order No",
      CUSTOMER_ID: "Customer ID",
      ARTICLE_NO: "Article No.",
      SIZE: "Size",
      SETS: "Sets",
      CUSTOMER_NAME: "Customer Name",
      AGENT: "Agent Name",
      CITY: "City",
      STATE: "State",
      PHONE: "Phone No.",
      PDF: "PDF Link",
    },
  },
};