/**
 * tripShareUi.js — 旅程預覽、分享面板、刪除旅程確認（v0.16.0，2026-12-17 使用者決定，預覽圖方案 1）。
 *
 *   openTripDetail   總覽頁旅程資訊的「詳細」→ 預覽（日期、內容數量），底部「分享｜編輯」
 *   openShareSheet   分享面板：一定會帶的內容＋4 個選項（A-3、A-4）→ iPhone 分享選單
 *   openDeleteTripConfirm  刪除旅程確認（底部面板）；匯入的旅程多一個「一起刪除匯入時新增的地點」
 */
import { html, render } from "../../core/html.js";
import { icon } from "../../core/icons.js";
import { openSheet } from "../../core/sheet.js";
import { tripStatus, formatDateShort, parseDate, daysBetween } from "../../core/dates.js";
import { shareJsonFile } from "../../core/shareFile.js";
import { tripStore } from "../../data/trips.js";
import { buildTripShare, shareCounts, shareFileName } from "../../data/tripShare.js";
import { importedPlacesPlan, deleteTrip } from "../../data/tripDelete.js";
import { openTripForm } from "./tripForm.js";

function detailRow(label, value) {
  return html`<div class="detail-row"><div class="detail-row__label">${label}</div><div class="detail-row__value">${value}</div></div>`;
}

function statusLabel(status) {
  switch (status.kind) {
    case "upcoming":
      return status.days === 0 ? "今天出發" : `還有 ${status.days} 天出發`;
    case "ongoing":
      return `進行中・第 ${status.day} 天`;
    case "ended":
      return "已結束";
    default:
      return "日期未定";
  }
}

/** 總覽頁「詳細」→ 旅程預覽 */
export function openTripDetail({ trip, onChanged, onDeleted }) {
  const status = tripStatus(trip.startDate, trip.endDate);
  const start = parseDate(trip.startDate);
  const end = parseDate(trip.endDate);
  const days = start && end ? daysBetween(start, end) + 1 : start ? 1 : 0;
  const c = shareCounts(trip.id);
  const content = [
    ["航班", c.flights], ["住宿", c.accommodations], ["活動", c.activities],
    ["想去的地點", c.tripPlaces], ["筆記", c.notes], ["備忘錄", c.memos],
  ].filter(([, n]) => n).map(([label, n]) => `${label} ${n}`).join("・");
  const dates = trip.startDate
    ? [formatDateShort(trip.startDate, true), trip.endDate && trip.endDate !== trip.startDate ? formatDateShort(trip.endDate, true) : ""].filter(Boolean).join(" → ")
    : "未定";

  openSheet({
    title: trip.name,
    body: html`
      <div class="detail-badges">
        ${trip.destination ? html`<span class="badge">${trip.destination}</span>` : ""}
        ${days ? html`<span class="badge">${days} 天</span>` : ""}
        <span class="badge">${statusLabel(status)}</span>
      </div>
      ${detailRow("日期", dates)}
      ${detailRow("內容", content || "還沒有內容")}
      <div class="form__actions form__actions--spaced">
        <button type="button" class="btn btn--ghost" data-action="share">${icon("share")}分享</button>
        <button type="button" class="btn btn--primary" data-action="edit">編輯</button>
      </div>
    `,
    onMount(panel, close) {
      panel.querySelector('[data-action="share"]').addEventListener("click", () => {
        close();
        openShareSheet(trip);
      });
      panel.querySelector('[data-action="edit"]').addEventListener("click", () => {
        close();
        openTripForm({
          trip,
          onSaved: (updated) => {
            if (onChanged) onChanged();
            openTripDetail({ trip: tripStore.get(updated.id) || updated, onChanged, onDeleted });
          },
          onDeleted,
        });
      });
    },
  });
}

function optionRow(key, on, title, sub) {
  return html`
    <button type="button" class="share-opt" data-opt="${key}" role="checkbox" aria-checked="${on ? "true" : "false"}">
      <span class="tp-check ${on ? "is-checked" : ""}"><span class="tp-check__box">${on ? icon("check") : ""}</span></span>
      <span class="share-opt__text">
        <span class="share-opt__title">${title}</span>
        ${sub ? html`<span class="share-opt__sub">${sub}</span>` : ""}
      </span>
    </button>
  `;
}

function setOption(btn, on) {
  btn.setAttribute("aria-checked", on ? "true" : "false");
  const box = btn.querySelector(".tp-check");
  box.classList.toggle("is-checked", on);
  render(box.querySelector(".tp-check__box"), on ? icon("check") : html``);
}

/** 分享面板（A-3、A-4） */
export function openShareSheet(trip) {
  const c = shareCounts(trip.id);
  const pkgAll = buildTripShare(trip.id, { booking: true, notes: true, memos: true, clear: false });
  const hasBooking = Boolean(
    pkgAll && (pkgAll.data.flights.some((f) => f.bookingRef || f.seat) || pkgAll.data.accommodations.some((s) => s.bookingRef))
  );
  const state = { booking: false, notes: false, memos: false, clear: true };
  const lines = [
    [["航班", c.flights], ["住宿", c.accommodations], ["活動", c.activities]].filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join("・"),
    c.days ? `每日行程 ${c.days} 天` : "",
    c.tripPlaces ? `想去的地點 ${c.tripPlaces}（含這趟的備註）` : "",
  ].filter(Boolean);
  const placeCount = () => {
    const pkg = buildTripShare(trip.id, state);
    return pkg ? pkg.data.places.length : 0;
  };
  const fileName = shareFileName(trip.name);

  openSheet({
    title: "分享旅程",
    body: html`
      <p class="share-lead">把「${trip.name}」存成一個檔案，用 LINE、AirDrop 傳給別人，或存到「檔案」搬到另一支手機。對方匯入後會變成他自己的一趟，之後你改了要再傳一次。</p>
      <ul class="imp-list">
        ${lines.map((l) => html`<li>${l}</li>`)}
        <li>用到的地點 <span data-place-count>${placeCount()}</span> 個</li>
      </ul>
      <div class="share-opts">
        ${hasBooking ? optionRow("booking", false, "包含訂位代號、訂房代號、座位", "訂位代號加上姓氏就能改訂位，給別人時建議不要帶") : ""}
        ${c.notes ? optionRow("notes", false, `包含筆記（${c.notes} 則）`, "") : ""}
        ${c.memos ? optionRow("memos", false, `包含備忘錄（${c.memos} 則）`, "") : ""}
        ${optionRow("clear", true, "清除打勾", "去過、買了、完成 都變回沒勾，對方從頭開始")}
      </div>
      <div class="form__errors" role="alert" hidden></div>
      <div class="form__actions form__actions--spaced">
        <button type="button" class="btn btn--ghost" data-action="cancel">取消</button>
        <button type="button" class="btn btn--primary" data-action="share">${icon("share")}分享</button>
      </div>
      <p class="share-foot">檔名：${fileName}</p>
    `,
    onMount(panel, close) {
      const count = panel.querySelector("[data-place-count]");
      panel.querySelectorAll("[data-opt]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const key = btn.dataset.opt;
          state[key] = !state[key];
          setOption(btn, state[key]);
          count.textContent = String(placeCount());
        })
      );
      panel.querySelector('[data-action="cancel"]').addEventListener("click", close);
      const shareBtn = panel.querySelector('[data-action="share"]');
      shareBtn.addEventListener("click", async () => {
        const pkg = buildTripShare(trip.id, state);
        const errors = panel.querySelector(".form__errors");
        if (!pkg) {
          errors.textContent = "找不到這趟旅程";
          errors.hidden = false;
          return;
        }
        shareBtn.disabled = true;
        const done = await shareJsonFile(fileName, JSON.stringify(pkg, null, 2));
        shareBtn.disabled = false;
        if (done) close();
      });
    },
  });
}

/**
 * 刪除旅程確認（A-5）。onDone(result) 在刪除成功後呼叫。
 * 匯入的旅程：勾選「一起刪除這趟匯入時新增的地點（N 個）」，預設打勾。
 */
export function openDeleteTripConfirm({ trip, onDone }) {
  const plan = importedPlacesPlan(trip);
  const showPlaces = plan.removable.length > 0;
  let withPlaces = true;
  openSheet({
    title: "刪除旅程",
    body: html`
      <p class="share-lead">確定要刪除「${trip.name}」嗎？航班、住宿、活動、行程、清單、筆記、備忘錄會一起刪除，無法復原。</p>
      ${showPlaces
        ? html`<div class="share-opts">
            ${optionRow(
              "places",
              true,
              `一起刪除這趟匯入時新增的地點（${plan.removable.length} 個）`,
              plan.kept ? `另外 ${plan.kept} 個用在其他旅程，會保留` : "沒有用在其他旅程"
            )}
          </div>`
        : html`<p class="muted">地點資料庫裡的地點會保留。${plan.kept ? `（匯入時新增的 ${plan.kept} 個地點用在其他旅程）` : ""}</p>`}
      <div class="form__errors" role="alert" hidden></div>
      <div class="form__actions form__actions--spaced">
        <button type="button" class="btn btn--ghost" data-action="cancel">取消</button>
        <button type="button" class="btn btn--danger" data-action="delete">刪除</button>
      </div>
    `,
    onMount(panel, close) {
      const opt = panel.querySelector('[data-opt="places"]');
      if (opt)
        opt.addEventListener("click", () => {
          withPlaces = !withPlaces;
          setOption(opt, withPlaces);
        });
      panel.querySelector('[data-action="cancel"]').addEventListener("click", close);
      panel.querySelector('[data-action="delete"]').addEventListener("click", () => {
        const result = deleteTrip(trip, { withPlaces: showPlaces && withPlaces });
        if (!result.ok) {
          const errors = panel.querySelector(".form__errors");
          errors.textContent = result.errors.join("\n");
          errors.hidden = false;
          return;
        }
        close();
        if (onDone) onDone(result);
      });
    },
  });
}
