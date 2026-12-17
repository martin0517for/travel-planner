/**
 * tripShare.js — 分享旅程（做法 A：檔案分享，v0.16.0，2026-12-17 使用者決定 A-1～A-10）。
 *
 * 一趟旅程打包成一個 JSON 檔，用 LINE／AirDrop 傳給別人，或存到「檔案」搬到另一支手機；
 * 對方匯入後變成「新的一趟」（不改對方任何既有的旅程和地點）。
 *
 * 分享檔格式（跟完整備份分開，用 kind 區分）：
 *   { app: "travel-planner", kind: "trip", format: 1, version: "0.16.0", exportedAt: ISO,
 *     data: { trip, places, flights, accommodations, activities, dayPlans, tripPlaces, notes, memos } }
 *
 * 打包（buildTripShare）：
 *   - 帶：旅程、航班、住宿、活動、每日行程、想去的地點（含這趟的備註、去過）、筆記、備忘錄，
 *     以及這些用到的地點。不帶：其他旅程、沒用到的地點、設定、匯入時新增的地點清單。
 *   - 選項：booking＝訂位代號、訂房代號、座位（預設不帶）；notes＝筆記；memos＝備忘錄（預設都不帶）；
 *     clear＝清除打勾（想去的地點的去過、筆記完成、備忘錄完成，預設清除）。
 *   - 不帶筆記時：筆記用到的地點仍經由「想去的地點」帶過去；備忘錄連到的筆記拿掉。
 *
 * 匯入（parseTripShare → importTripShare）：別人的檔案一律不可信（資安原則 2）
 *   - 上限 2 MB；必須是這個 App 的「單一旅程」格式；只接受認得的資料種類
 *   - 每一筆都用 App 自己的 normalize；格式不對、重複 id、不屬於這趟、引用不存在 → 整份拒絕
 *   - 寫入的是檢查過的資料；所有 id 重新產生；地點一律新增（不合併），加標籤「匯入：旅程名」
 *   - 旅程記下 importedPlaceIds（刪除旅程時可以一起刪這些地點）
 *   - 任何一種寫入失敗 → 全部還原
 *   - 不連網、不經過轉接服務
 */
import { readCollection, writeCollection, newId } from "../core/storage.js";
import { APP_VERSION } from "../core/version.js";
import { normalizeTrip } from "./trips.js";
import { normalizePlace, cleanTags, LIMITS as PLACE_LIMITS } from "./places.js";
import { normalizeFlight } from "./flights.js";
import { normalizeAccommodation } from "./accommodations.js";
import { normalizeActivity } from "./activities.js";
import { normalizePlan } from "./dayPlans.js";
import { normalizeTripPlace } from "./tripPlaces.js";
import { normalizeNote } from "./notes.js";
import { normalizeMemo } from "./memos.js";

export const MAX_SHARE_BYTES = 2 * 1024 * 1024;
const FORMAT = 1;
const KIND = "trip";
const MAX_ITEMS = 5000;
const STORAGE_FAIL = "寫入失敗（手機空間不足？），已還原成原本的資料";

// 旅程底下的資料（不含 trip 本身、places）
const KINDS = [
  { key: "flights", normalize: normalizeFlight, prefix: "flight" },
  { key: "accommodations", normalize: normalizeAccommodation, prefix: "stay" },
  { key: "activities", normalize: normalizeActivity, prefix: "act" },
  { key: "dayPlans", normalize: normalizePlan, prefix: "day" },
  { key: "tripPlaces", normalize: normalizeTripPlace, prefix: "tplace" },
  { key: "notes", normalize: normalizeNote, prefix: "note" },
  { key: "memos", normalize: normalizeMemo, prefix: "memo" },
];

/** 這趟旅程目前的資料（每一筆都整理過） */
function collect(tripId) {
  const out = {};
  for (const k of KINDS) {
    out[k.key] = readCollection(k.key).map(k.normalize).filter((x) => x && x.tripId === tripId);
  }
  return out;
}

/** 分享面板上的數量（一定會帶的、可以選的） */
export function shareCounts(tripId) {
  const d = collect(tripId);
  const trip = readCollection("trips").map(normalizeTrip).find((t) => t && t.id === tripId);
  const pkg = trip ? buildTripShare(tripId, { notes: true, memos: true }) : null;
  return {
    flights: d.flights.length,
    accommodations: d.accommodations.length,
    activities: d.activities.length,
    days: d.dayPlans.filter((p) => p.items.length || p.placed.length).length,
    tripPlaces: d.tripPlaces.length,
    notes: d.notes.length,
    memos: d.memos.length,
    places: pkg ? pkg.data.places.length : 0,
  };
}

/** 一趟旅程 → 分享檔物件；找不到旅程回傳 null */
export function buildTripShare(tripId, options = {}) {
  const opt = { booking: false, notes: false, memos: false, clear: true, ...options };
  const trip = readCollection("trips").map(normalizeTrip).find((t) => t && t.id === tripId);
  if (!trip) return null;
  const d = collect(tripId);
  const { importedPlaceIds, ...tripOut } = trip; // 匯入時新增的地點清單只屬於這支手機

  // 拿掉訂位資料後什麼都不剩的航班、住宿（例如只填了訂位代號）就不帶，不然對方匯入時會被當成壞資料
  const flights = d.flights.map((f) => (opt.booking ? f : { ...f, bookingRef: "", seat: "" })).filter((f) => normalizeFlight(f));
  const accommodations = d.accommodations.map((s) => (opt.booking ? s : { ...s, bookingRef: "" })).filter((s) => normalizeAccommodation(s));
  const tripPlaces = d.tripPlaces.map((t) => (opt.clear ? { ...t, visited: false } : t));
  const notes = opt.notes ? d.notes.map((n) => (opt.clear ? { ...n, done: false } : n)) : [];
  const noteIds = new Set(notes.map((n) => n.id));
  const memos = opt.memos
    ? d.memos.map((m) => ({ ...m, done: opt.clear ? false : m.done, noteIds: m.noteIds.filter((id) => noteIds.has(id)) }))
    : [];

  // 用到的地點：想去的地點（筆記、備忘錄的地點也已經在裡面）＋航班、住宿、活動、行程、帶過去的筆記與備忘錄
  const used = new Set();
  const add = (id) => id && used.add(id);
  tripPlaces.forEach((t) => add(t.placeId));
  flights.forEach((f) => (add(f.departurePlaceId), add(f.arrivalPlaceId)));
  accommodations.forEach((s) => add(s.placeId));
  d.activities.forEach((a) => a.placeIds.forEach(add));
  d.dayPlans.forEach((p) => p.items.forEach((it) => add(it.placeId)));
  notes.forEach((n) => n.placeIds.forEach(add));
  memos.forEach((m) => m.placeIds.forEach(add));
  const places = readCollection("places").map(normalizePlace).filter((p) => p && used.has(p.id));
  const placeIds = new Set(places.map((p) => p.id));

  // 地點已經不存在（例如資料被改壞）時，拿掉引用，避免對方匯入時整份被拒
  const keep = (id) => (id && placeIds.has(id) ? id : "");
  return {
    app: "travel-planner",
    kind: KIND,
    format: FORMAT,
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      trip: tripOut,
      places,
      flights: flights.map((f) => ({ ...f, departurePlaceId: keep(f.departurePlaceId), arrivalPlaceId: keep(f.arrivalPlaceId) })),
      accommodations: accommodations.map((s) => ({ ...s, placeId: keep(s.placeId) })),
      activities: d.activities.map((a) => ({ ...a, placeIds: a.placeIds.filter((id) => placeIds.has(id)) })),
      dayPlans: d.dayPlans.map((p) => ({
        ...p,
        items: p.items.filter((it) => !it.placeId || placeIds.has(it.placeId) || it.text).map((it) => ({ ...it, placeId: keep(it.placeId) })),
      })),
      tripPlaces: tripPlaces.filter((t) => placeIds.has(t.placeId)),
      notes: notes.map((n) => ({ ...n, placeIds: n.placeIds.filter((id) => placeIds.has(id)) })),
      memos: memos.map((m) => ({ ...m, placeIds: m.placeIds.filter((id) => placeIds.has(id)) })),
    },
  };
}

/** 檔名：東京賞櫻-2026-12-17.json（去掉檔名不能用的字） */
export function shareFileName(tripName, date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  const safe = String(tripName || "旅程")
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 40) || "旅程";
  return `${safe}-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.json`;
}

/** 這個檔案「看起來是」單一旅程的分享檔嗎（設定頁的匯入備份用來提示） */
export function looksLikeTripShare(raw) {
  return Boolean(raw && typeof raw === "object" && raw.app === "travel-planner" && raw.kind === KIND);
}

/**
 * 檢查分享檔的文字 → { ok: true, data, summary, exportedAt, hasBooking } 或 { ok: false, errors }
 * summary：[{ label, count, note? }]
 */
export function parseTripShare(text) {
  if (typeof text !== "string" || text.length > MAX_SHARE_BYTES) return fail("檔案太大（上限 2 MB）");
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("看不懂這個檔案：不是 JSON 格式");
  }
  if (!raw || typeof raw !== "object" || raw.app !== "travel-planner" || !raw.data || typeof raw.data !== "object") {
    return fail("這不是旅行規劃的旅程檔");
  }
  if (raw.kind !== KIND) {
    if (Array.isArray(raw.data.trips)) return fail("這是完整備份檔。要還原全部資料，請到「設定 → 匯入備份」。");
    return fail("這不是旅行規劃的旅程檔");
  }
  if (raw.format !== FORMAT) return fail("旅程檔的格式版本不支援");
  const known = new Set(["trip", "places", ...KINDS.map((k) => k.key)]);
  const unknown = Object.keys(raw.data).filter((k) => !known.has(k));
  if (unknown.length) return fail(`檔案裡有不認得的資料：${unknown.slice(0, 3).join("、")}`);

  const trip = normalizeTrip(raw.data.trip);
  if (!trip) return fail("旅程的資料不正確");

  const data = { trip: { ...trip, importedPlaceIds: [] } };
  const errors = [];
  const lists = [{ key: "places", normalize: normalizePlace }, ...KINDS];
  for (const k of lists) {
    const list = raw.data[k.key] === undefined ? [] : raw.data[k.key];
    if (!Array.isArray(list)) return fail(`「${k.key}」的格式不正確`);
    if (list.length > MAX_ITEMS) return fail(`「${k.key}」超過 ${MAX_ITEMS} 筆`);
    const ids = new Set();
    const out = [];
    list.forEach((item, i) => {
      const clean = k.normalize(item);
      if (!clean) return errors.push(`「${k.key}」第 ${i + 1} 筆格式不正確`);
      if (ids.has(clean.id)) return errors.push(`「${k.key}」有重複的資料（${clean.id}）`);
      if (k.key !== "places" && clean.tripId !== trip.id) return errors.push(`「${k.key}」有不屬於這趟旅程的資料`);
      ids.add(clean.id);
      out.push(clean);
    });
    data[k.key] = out;
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 5).concat(errors.length > 5 ? [`…還有 ${errors.length - 5} 個問題`] : []) };

  const refErrors = checkReferences(data);
  if (refErrors.length) return { ok: false, errors: refErrors.slice(0, 5) };

  const exportedAt = typeof raw.exportedAt === "string" && raw.exportedAt.length <= 40 && !Number.isNaN(Date.parse(raw.exportedAt)) ? raw.exportedAt : "";
  const flightBooking = data.flights.some((f) => f.bookingRef || f.seat);
  const stayBooking = data.accommodations.some((s) => s.bookingRef);
  const summary = [
    { label: "個航班", count: data.flights.length, note: flightBooking ? "含訂位代號、座位" : "不含訂位代號、座位" },
    { label: "個住宿", count: data.accommodations.length, note: stayBooking ? "含訂房代號" : "不含訂房代號" },
    { label: "個活動", count: data.activities.length },
    { label: "天的行程", count: data.dayPlans.filter((p) => p.items.length || p.placed.length).length },
    { label: "個想去的地點", count: data.tripPlaces.length },
    { label: "則筆記", count: data.notes.length },
    { label: "則備忘錄", count: data.memos.length },
  ].filter((s) => s.count > 0);
  return { ok: true, data, summary, exportedAt, placeCount: data.places.length };
}

/** 引用檢查：地點、筆記、同一天的航班／住宿／活動都要在檔案裡 */
function checkReferences(data) {
  const places = new Set(data.places.map((p) => p.id));
  const errors = [];
  const needPlace = (key, id) => {
    if (id && !places.has(id)) errors.push(`「${key}」引用了不存在的地點`);
  };
  data.flights.forEach((f) => (needPlace("flights", f.departurePlaceId), needPlace("flights", f.arrivalPlaceId)));
  data.accommodations.forEach((s) => needPlace("accommodations", s.placeId));
  data.activities.forEach((a) => a.placeIds.forEach((id) => needPlace("activities", id)));
  data.dayPlans.forEach((p) => p.items.forEach((it) => needPlace("dayPlans", it.placeId)));
  data.tripPlaces.forEach((t) => needPlace("tripPlaces", t.placeId));
  data.notes.forEach((n) => n.placeIds.forEach((id) => needPlace("notes", id)));
  data.memos.forEach((m) => m.placeIds.forEach((id) => needPlace("memos", id)));
  const notes = new Set(data.notes.map((n) => n.id));
  data.memos.forEach((m) =>
    m.noteIds.forEach((id) => {
      if (!notes.has(id)) errors.push("「memos」引用了不存在的筆記");
    })
  );
  const days = new Set();
  data.dayPlans.forEach((p) => {
    if (days.has(p.day)) errors.push("「dayPlans」同一天有兩筆");
    days.add(p.day);
  });
  const tp = new Set();
  data.tripPlaces.forEach((t) => {
    if (tp.has(t.placeId)) errors.push("「tripPlaces」有重複的地點");
    tp.add(t.placeId);
  });
  return [...new Set(errors)];
}

/** 地點加上「匯入：旅程名」標籤（20 字截斷；已經 10 個標籤就不加） */
export function importTag(tripName) {
  return `匯入：${tripName}`.slice(0, PLACE_LIMITS.tag);
}
function withTag(tags, tag) {
  if (tags.includes(tag) || tags.length >= PLACE_LIMITS.tags) return tags;
  return cleanTags([...tags, tag]);
}

/**
 * 把檢查過的資料寫成新的一趟 → { ok: true, tripId } 或 { ok: false, errors }
 * 所有 id 重新產生；每日行程的 order／placed／hidden 照新 id 重新對應（對不到的拿掉）。
 */
export function importTripShare(data) {
  if (!data || !data.trip || ["places", ...KINDS.map((k) => k.key)].some((k) => !Array.isArray(data[k]))) {
    return fail("旅程資料不完整");
  }
  const now = new Date().toISOString();
  const tag = importTag(data.trip.name);
  const map = (list, prefix) => new Map(list.map((x) => [x.id, newId(prefix)]));
  const placeMap = map(data.places, "place");
  const flightMap = map(data.flights, "flight");
  const stayMap = map(data.accommodations, "stay");
  const actMap = map(data.activities, "act");
  const noteMap = map(data.notes, "note");
  const tripId = newId("trip");
  const pid = (id) => (id ? placeMap.get(id) || "" : "");

  const out = {
    trips: [{ ...data.trip, id: tripId, importedPlaceIds: [...placeMap.values()], createdAt: now, updatedAt: now }],
    places: data.places.map((p) => ({ ...p, id: placeMap.get(p.id), tags: withTag(p.tags, tag), createdAt: now, updatedAt: now })),
    flights: data.flights.map((f) => ({
      ...f, id: flightMap.get(f.id), tripId,
      departurePlaceId: pid(f.departurePlaceId), arrivalPlaceId: pid(f.arrivalPlaceId),
    })),
    accommodations: data.accommodations.map((s) => ({ ...s, id: stayMap.get(s.id), tripId, placeId: pid(s.placeId) })),
    activities: data.activities.map((a) => ({ ...a, id: actMap.get(a.id), tripId, placeIds: a.placeIds.map(pid).filter(Boolean) })),
    dayPlans: data.dayPlans.map((p) => {
      const itemMap = new Map(p.items.map((it) => [it.id, newId("item")]));
      const ref = (r) => {
        const at = r.indexOf(":");
        const kind = r.slice(0, at);
        const id = r.slice(at + 1);
        const m = kind === "i" ? itemMap : kind === "f" ? flightMap : kind === "a" ? actMap : stayMap; // si／so／s
        const next = m.get(id);
        return next ? `${kind}:${next}` : "";
      };
      return {
        ...p, id: newId("day"), tripId,
        items: p.items.map((it) => ({ ...it, id: itemMap.get(it.id), placeId: pid(it.placeId) })),
        order: p.order.map(ref).filter(Boolean),
        placed: p.placed.map(ref).filter(Boolean),
        hidden: p.hidden.map(ref).filter(Boolean),
      };
    }),
    tripPlaces: data.tripPlaces.map((t) => ({ ...t, id: newId("tplace"), tripId, placeId: pid(t.placeId) })),
    notes: data.notes.map((n) => ({ ...n, id: noteMap.get(n.id), tripId, placeIds: n.placeIds.map(pid).filter(Boolean) })),
    memos: data.memos.map((m) => ({
      ...m, id: newId("memo"), tripId,
      placeIds: m.placeIds.map(pid).filter(Boolean),
      noteIds: m.noteIds.map((id) => noteMap.get(id)).filter(Boolean),
    })),
  };

  const keys = Object.keys(out);
  const before = {};
  for (const k of keys) before[k] = readRaw(k);
  for (const k of keys) {
    if (!out[k].length) continue;
    const current = readCollection(k);
    if (!writeCollection(k, [...current, ...out[k]])) {
      for (const kk of keys) restoreRaw(kk, before[kk]);
      return fail(STORAGE_FAIL);
    }
  }
  return { ok: true, tripId };
}

// localStorage 原文的保存／還原（只用在寫入失敗時還原，key 一律是 tp2_ 開頭）
function readRaw(name) {
  try {
    return localStorage.getItem(`tp2_${name}`);
  } catch {
    return null;
  }
}
function restoreRaw(name, value) {
  try {
    if (value === null) localStorage.removeItem(`tp2_${name}`);
    else localStorage.setItem(`tp2_${name}`, value);
  } catch {
    /* 還原失敗也不能讓 App 當掉 */
  }
}

function fail(message) {
  return { ok: false, errors: [message] };
}

