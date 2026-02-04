/********************* UTILS *********************/
function norm(v) { return String(v ?? "").trim(); }

function toNum(v) {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function toDate(v) {
  if (v instanceof Date) return v;
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function uniq(arr) { return [...new Set(arr)]; }

function clamp01(x) { return Math.max(0, Math.min(1, x)); }

function starsText(stars) { return "★".repeat(Math.max(1, Number(stars || 1))); }

/**
 * Extract file name from AppSheet style path:
 * "Catalogue_Images/DES-RNF-001.IMG.120832.jpg" -> "DES-RNF-001.IMG.120832.jpg"
 */
function basename_(p) {
  const s = norm(p);
  if (!s) return "";
  const parts = s.split("/");
  return parts[parts.length - 1] || s;
}

/**
 * ✅ Convert AppSheet Image path -> a browser-loadable URL
 * Strategy:
 * - If already http(s), return it
 * - Else, treat it as Drive file name (basename) and search Drive
 * - Cache fileId by name for speed
 * - Return drive "uc?export=view&id=" url
 */
function resolveCatalogueImageUrl_(imgValue) {
  const raw = norm(imgValue);
  if (!raw) return "";

  // If already a URL, use it
  if (/^https?:\/\//i.test(raw)) return raw;

  const fileName = basename_(raw);
  if (!fileName) return "";

  const cache = CacheService.getScriptCache();
  const cacheKey = "IMG_FILEID::" + fileName;
  const cachedId = cache.get(cacheKey);
  if (cachedId) {
    // ✅ thumbnail URL (fast + preview)
    return "https://drive.google.com/thumbnail?id=" + cachedId + "&sz=w200";
  }

  const folderId = getCatalogueImagesFolderId_();
  let file = null;

  try {
    if (folderId) {
      const folder = DriveApp.getFolderById(folderId);
      const it = folder.getFilesByName(fileName);
      if (it.hasNext()) file = it.next();
    }
  } catch (e) {}

  if (!file) {
    const it2 = DriveApp.getFilesByName(fileName);
    if (it2.hasNext()) file = it2.next();
  }

  if (!file) return "";

  const id = file.getId();

  // ✅ IMPORTANT: make viewable for <img> tag
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {}

  cache.put(cacheKey, id, 6 * 60 * 60);

  return "https://drive.google.com/thumbnail?id=" + id + "&sz=w200";
}


/**
 * OPTIONAL:
 * If you ever set CATALOGUE_IMAGES_FOLDER_ID in CFG or CONFIG,
 * resolver will search in that folder first (faster & accurate).
 */
function getCatalogueImagesFolderId_() {
  try {
    if (typeof CFG !== "undefined" && CFG && CFG.CATALOGUE_IMAGES_FOLDER_ID) return String(CFG.CATALOGUE_IMAGES_FOLDER_ID);
  } catch (e) {}
  try {
    if (typeof CONFIG !== "undefined" && CONFIG && CONFIG.CATALOGUE_IMAGES_FOLDER_ID) return String(CONFIG.CATALOGUE_IMAGES_FOLDER_ID);
  } catch (e) {}
  return "";
}
