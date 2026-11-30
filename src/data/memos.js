/**
 * memos.js — 備忘錄（Memo）：總覽頁的待辦事項（v0.15.0，2026-11-30 使用者決定）。
 *
 * 一條一條的待辦，例如「訂 JR Pass」「換日幣」。每條可以再加內容、地點、筆記。
 * 跟清單頁籤的「筆記」分工：筆記放資料、參考文章；備忘錄放要去做的事。
 *
 * Memo 欄位：
 *   id         string   例如 "memo_k3x9q2m7a1bc"
 *   tripId     string   屬於哪一趟旅程（刪除旅程時連帶刪除）
 *   title      string   標題（必填），最多 60 字
 *   body       string   內容，最多 1000 字（網址在預覽裡會變成連結）；可空
 *   placeIds   string[] 地點 id（依使用者排的順序），最多 30 個、不重複
 *                      存檔時自動加入這趟的「想去的地點」，但不算「已排入」（同筆記）；刪除地點時會被擋下
 *   noteIds    string[] 這趟的筆記 id，最多 30 個、不重複；筆記被刪除時自動拿掉（notes.js 的 remove）
 *   done       boolean  完成
 *   createdAt / updatedAt   列表照新增順序，先加的在上面
 *
 * 資安：寫入前一律經過 validateMemoInput；從本機讀出的資料也經過 normalizeMemo，格式不對的略過。
 * 所有寫入操作回傳 { ok: true, memo } 或 { ok: false, errors: [...] }。
 */
import { readCollection, writeCollection, newId, isValidId } from "../core/storage.js";
import { tripPlaceStore } from "./tripPlaces.js";

const COLLECTION = "memos";
const STORAGE_FAIL = "儲存失敗：手機本機空間不足，或瀏覽器不允許儲存（例如無痕模式）";

export const MEMO_LIMITS = { title: 60, body: 1000, places: 30, notes: 30 };

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanIds(list, max) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const id of list) {
    if (isValidId(id) && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

function cleanMemo(raw) {
  return {
    title: cleanText(raw.title, MEMO_LIMITS.title),
    body: typeof raw.body === "string" ? raw.body.slice(0, MEMO_LIMITS.body) : "",
    placeIds: cleanIds(raw.placeIds, MEMO_LIMITS.places),
    noteIds: cleanIds(raw.noteIds, MEMO_LIMITS.notes),
  };
}

export function normalizeMemo(raw) {
  if (!raw || typeof raw !== "object" || !isValidId(raw.id) || !isValidId(raw.tripId)) return null;
  const memo = cleanMemo(raw);
  if (!memo.title) return null;
  return {
    id: raw.id,
    tripId: raw.tripId,
    ...memo,
    done: raw.done === true,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

function loadAll() {
  const seen = new Set();
  return readCollection(COLLECTION)
    .map(normalizeMemo)
    .filter((m) => m && !seen.has(m.id) && seen.add(m.id));
}

const save = (all) => writeCollection(COLLECTION, all);

export function validateMemoInput(input) {
  const errors = [];
  const title = cleanText(input.title, MEMO_LIMITS.title + 1);
  if (!title) errors.push("請輸入標題");
  else if (title.length > MEMO_LIMITS.title) errors.push(`標題最多 ${MEMO_LIMITS.title} 字`);
  if (typeof input.body === "string" && input.body.length > MEMO_LIMITS.body) errors.push(`內容最多 ${MEMO_LIMITS.body} 字`);
  if (Array.isArray(input.placeIds) && input.placeIds.length > MEMO_LIMITS.places) errors.push(`地點最多 ${MEMO_LIMITS.places} 個`);
  if (Array.isArray(input.noteIds) && input.noteIds.length > MEMO_LIMITS.notes) errors.push(`筆記最多 ${MEMO_LIMITS.notes} 則`);
  return { errors, value: cleanMemo(input) };
}

/** 備忘錄的地點自動加入這趟的「想去的地點」清單（同筆記） */
function addPlacesToTripList(memo) {
  if (memo.placeIds.length) tripPlaceStore.addMany(memo.tripId, memo.placeIds);
}

export const memoStore = {
  /** 這趟旅程的備忘錄，照新增順序（先加的在上面） */
  listByTrip(tripId) {
    return loadAll()
      .filter((m) => m.tripId === tripId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  get(id) {
    if (!isValidId(id)) return null;
    return loadAll().find((m) => m.id === id) || null;
  },

  create(tripId, input) {
    if (!isValidId(tripId)) return { ok: false, errors: ["找不到這趟旅程"] };
    const { errors, value } = validateMemoInput(input);
    if (errors.length) return { ok: false, errors };
    const now = new Date().toISOString();
    const memo = { id: newId("memo"), tripId, ...value, done: false, createdAt: now, updatedAt: now };
    const all = loadAll();
    all.push(memo);
    if (!save(all)) return { ok: false, errors: [STORAGE_FAIL] };
    addPlacesToTripList(memo);
    return { ok: true, memo };
  },

  update(id, input) {
    const { errors, value } = validateMemoInput(input);
    if (errors.length) return { ok: false, errors };
    const all = loadAll();
    const index = all.findIndex((m) => m.id === id);
    if (index === -1) return { ok: false, errors: ["找不到這則備忘錄"] };
    all[index] = { ...all[index], ...value, updatedAt: new Date().toISOString() };
    if (!save(all)) return { ok: false, errors: [STORAGE_FAIL] };
    addPlacesToTripList(all[index]);
    return { ok: true, memo: all[index] };
  },

  /** 勾選／取消「完成」 */
  setDone(id, done) {
    const all = loadAll();
    const memo = all.find((m) => m.id === id);
    if (!memo) return { ok: false, errors: ["找不到這則備忘錄"] };
    memo.done = done === true;
    memo.updatedAt = new Date().toISOString();
    if (!save(all)) return { ok: false, errors: [STORAGE_FAIL] };
    return { ok: true, memo };
  },

  remove(id) {
    const all = loadAll();
    const next = all.filter((m) => m.id !== id);
    if (next.length === all.length) return { ok: false, errors: ["找不到這則備忘錄"] };
    if (!save(next)) return { ok: false, errors: [STORAGE_FAIL] };
    return { ok: true };
  },

  /** 有哪些備忘錄用到這個地點（刪除地點前檢查用） */
  usingPlace(placeId) {
    return loadAll().filter((m) => m.placeIds.includes(placeId));
  },

  /** 筆記被刪除時呼叫：從所有備忘錄拿掉這則筆記（F：不擋刪除） */
  dropNote(noteId) {
    const all = loadAll();
    let changed = false;
    for (const m of all) {
      if (m.noteIds.includes(noteId)) {
        m.noteIds = m.noteIds.filter((id) => id !== noteId);
        changed = true;
      }
    }
    return changed ? save(all) : true;
  },

  /** 刪除旅程時呼叫 */
  removeByTrip(tripId) {
    const all = loadAll();
    const next = all.filter((m) => m.tripId !== tripId);
    if (next.length === all.length) return true;
    return save(next);
  },
};
