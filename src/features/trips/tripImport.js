/**
 * tripImport.js — 我的旅程「新增」→「新增旅程｜從檔案匯入」，以及匯入前的摘要（v0.16.0，A-6、A-7、A-9）。
 *
 * 流程：選檔案 → 嚴格檢查（data/tripShare.js）→ 摘要（各種資料數量、新增 N 個地點與標籤；
 *       已有同名旅程時多一個提醒，按鈕變「仍然匯入」）→ 寫成新的一趟 → 跳到那一趟的總覽。
 * iPhone 的 PWA 不能點檔案直接打開：要先在 LINE／AirDrop 把檔案存到「檔案」，再從這裡選。
 */
import { html } from "../../core/html.js";
import { icon } from "../../core/icons.js";
import { openSheet } from "../../core/sheet.js";
import { formatRange } from "../../core/dates.js";
import { readPickedFile } from "../../core/shareFile.js";
import { navigate } from "../../core/router.js";
import { tripStore } from "../../data/trips.js";
import { parseTripShare, importTripShare, importTag, MAX_SHARE_BYTES } from "../../data/tripShare.js";
import { openTripForm } from "./tripForm.js";

/** 「新增」→ 選擇 */
export function openAddChoice() {
  openSheet({
    title: "新增",
    body: html`
      <div class="pick-list">
        <button type="button" class="pick-row" data-action="new">
          <span class="pick-row__icon">${icon("plus")}</span>
          <span class="pick-row__text"><b>新增旅程</b><small>從頭開始規劃</small></span>
        </button>
        <button type="button" class="pick-row" data-action="import">
          <span class="pick-row__icon">${icon("fileImport")}</span>
          <span class="pick-row__text"><b>從檔案匯入</b><small>別人分享的旅程檔（.json）。先在 LINE 或 AirDrop 把檔案存到「檔案」，再從這裡選</small></span>
        </button>
      </div>
    `,
    onMount(panel, close) {
      panel.querySelector('[data-action="new"]').addEventListener("click", () => {
        close();
        openTripForm({ onSaved: (trip) => navigate(`/trips/${trip.id}`) });
      });
      panel.querySelector('[data-action="import"]').addEventListener("click", () => {
        pickFile(); // 要在點擊當下叫出選檔畫面（iPhone 規定）
        close();
      });
    },
  });
}

/** 選檔案（輸入框不放在面板裡：面板裡有輸入框會變成整頁表單） */
function pickFile() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.hidden = true;
  document.body.appendChild(input);
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    const read = await readPickedFile(file, MAX_SHARE_BYTES, "2 MB");
    if (!read.ok) return window.alert(`無法匯入：${read.error}`);
    const parsed = parseTripShare(read.text);
    if (!parsed.ok) return window.alert(`無法匯入，手機上的資料沒有變動。\n\n${parsed.errors.join("\n")}`);
    openImportSummary(parsed);
  });
  // 使用者取消選檔時不會觸發 change，留下的隱藏輸入框下次選檔前清掉
  document.querySelectorAll("input[data-trip-import]").forEach((el) => el.remove());
  input.dataset.tripImport = "1";
  input.click();
}

function formatStamp(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 匯入前的摘要 */
function openImportSummary(parsed) {
  const trip = parsed.data.trip;
  const dup = tripStore.list().some((t) => t.name === trip.name);
  const meta = [trip.destination, formatRange(trip.startDate, trip.endDate), parsed.exportedAt ? `分享時間 ${formatStamp(parsed.exportedAt)}` : ""]
    .filter(Boolean)
    .join("・");
  openSheet({
    title: "匯入旅程",
    body: html`
      <div class="imp-trip">
        <div class="imp-trip__name">${trip.name}</div>
        <div class="imp-trip__meta">${meta}</div>
      </div>
      <ul class="imp-list">
        ${parsed.summary.map((s) => html`<li>${s.count} ${s.label}${s.note ? `（${s.note}）` : ""}</li>`)}
        ${parsed.placeCount
          ? html`<li><b>新增 ${parsed.placeCount} 個地點</b>，標籤「${importTag(trip.name)}」</li>`
          : ""}
      </ul>
      ${dup
        ? html`<div class="imp-warn">${icon("warning")}<span>已經有一趟「${trip.name}」。匯入後會有<b>兩趟同名的旅程</b>，原本那趟不會被改。</span></div>`
        : html`<div class="imp-info">${icon("check")}<span>會變成新的一趟，不會改到你現有的旅程和地點。</span></div>`}
      <div class="form__actions form__actions--spaced">
        <button type="button" class="btn btn--ghost" data-action="cancel">取消</button>
        <button type="button" class="btn btn--primary" data-action="import">${dup ? "仍然匯入" : "匯入"}</button>
      </div>
    `,
    onMount(panel, close) {
      panel.querySelector('[data-action="cancel"]').addEventListener("click", close);
      panel.querySelector('[data-action="import"]').addEventListener("click", () => {
        const result = importTripShare(parsed.data);
        if (!result.ok) return window.alert(result.errors.join("\n"));
        close();
        navigate(`/trips/${result.tripId}`);
      });
    },
  });
}
