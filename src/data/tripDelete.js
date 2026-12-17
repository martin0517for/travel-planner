/**
 * tripDelete.js — 刪除旅程，以及「一起刪除這趟匯入時新增的地點」（v0.16.0，A-5）。
 *
 * 匯入的旅程記著 importedPlaceIds。刪除那趟時，確認畫面多一個勾選（預設打勾）：
 *   - 只刪「沒有用在其他旅程」的地點；用在其他旅程的保留，畫面寫「另外 N 個用在其他旅程，會保留」
 *   - 已經被使用者自己刪掉的地點略過
 * 自己建立的旅程 importedPlaceIds 是 []，刪除時地點照舊保留。
 *
 * 獨立成一個檔案：trips.js 不能 import places.js（places.js → placeUsage.js → trips.js）。
 */
import { readCollection } from "../core/storage.js";
import { tripStore } from "./trips.js";
import { placeStore } from "./places.js";
import { normalizeFlight } from "./flights.js";
import { normalizeAccommodation } from "./accommodations.js";
import { normalizeActivity } from "./activities.js";
import { normalizePlan } from "./dayPlans.js";
import { normalizeTripPlace } from "./tripPlaces.js";
import { normalizeNote } from "./notes.js";
import { normalizeMemo } from "./memos.js";

/** 其他旅程（不是 tripId 那一趟）用到的所有地點 id */
function placesUsedByOtherTrips(tripId) {
  const used = new Set();
  const read = (key, normalize) => readCollection(key).map(normalize).filter((x) => x && x.tripId !== tripId);
  read("flights", normalizeFlight).forEach((f) => (used.add(f.departurePlaceId), used.add(f.arrivalPlaceId)));
  read("accommodations", normalizeAccommodation).forEach((s) => used.add(s.placeId));
  read("activities", normalizeActivity).forEach((a) => a.placeIds.forEach((id) => used.add(id)));
  read("dayPlans", normalizePlan).forEach((p) => p.items.forEach((it) => used.add(it.placeId)));
  read("tripPlaces", normalizeTripPlace).forEach((t) => used.add(t.placeId));
  read("notes", normalizeNote).forEach((n) => n.placeIds.forEach((id) => used.add(id)));
  read("memos", normalizeMemo).forEach((m) => m.placeIds.forEach((id) => used.add(id)));
  used.delete("");
  return used;
}

/** 刪除前的計畫 → { removable: [地點 id], kept: 用在其他旅程而保留的數量 } */
export function importedPlacesPlan(trip) {
  const ids = (trip && trip.importedPlaceIds) || [];
  if (!ids.length) return { removable: [], kept: 0 };
  const existing = ids.filter((id) => placeStore.get(id));
  const other = placesUsedByOtherTrips(trip.id);
  const removable = existing.filter((id) => !other.has(id));
  return { removable, kept: existing.length - removable.length };
}

/**
 * 刪除旅程（連同航班、住宿…）；withPlaces＝一起刪除匯入時新增、沒有用在其他旅程的地點
 * → { ok: true, removedPlaces } 或 { ok: false, errors }
 */
export function deleteTrip(trip, { withPlaces = false } = {}) {
  const plan = withPlaces ? importedPlacesPlan(trip) : { removable: [] };
  const result = tripStore.remove(trip.id);
  if (!result.ok) return result;
  let removedPlaces = 0;
  for (const id of plan.removable) {
    // placeStore.remove 會再檢查一次有沒有被使用，被用到的不會刪
    if (placeStore.remove(id).ok) removedPlaces++;
  }
  return { ok: true, removedPlaces };
}
