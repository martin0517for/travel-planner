/**
 * memoForm.js — 新增／編輯備忘錄（整頁表單，v0.15.0，2026-11-30）。
 *
 * openMemoForm({ tripId, memo, onSaved })
 *   memo 為 null → 新增；有值 → 編輯
 *
 * 欄位（確認事項 C）：標題（必填 60 字）→ 內容（1000 字，可不填）
 *   → 地點（多個，▲▼、×，最多 30；沿用活動、筆記的 places/placeLinks.js）
 *   → 筆記（多則這趟的筆記，▲▼、×，最多 30；選的畫面是 notes/noteMultiPicker.js）。
 * 存好後地點自動加入這趟的「想去的地點」（資料層 memos.js）。
 */
import { html, raw, render } from "../../core/html.js";
import { icon } from "../../core/icons.js";
import { openSheet } from "../../core/sheet.js";
import { memoStore, MEMO_LIMITS } from "../../data/memos.js";
import { noteStore, noteKind, noteKindLabel } from "../../data/notes.js";
import { mountPlaceListField } from "../places/placeLinks.js";
import { openNoteMultiPicker } from "../notes/noteMultiPicker.js";

// 所有文字欄位用同一組設定（同一種鍵盤，避免切換欄位時鍵盤高度不同而跳動）
const TEXT_ATTRS = 'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" enterkeyhint="done"';

export function openMemoForm({ tripId, memo = null, onSaved } = {}) {
  const isEdit = Boolean(memo);
  const v = memo || { title: "", body: "", placeIds: [], noteIds: [] };
  const theTrip = tripId || (memo && memo.tripId) || "";

  openSheet({
    title: isEdit ? "編輯備忘錄" : "新增備忘錄",
    body: html`
      <form class="form" novalidate>
        <div class="field">
          <label for="mm-title">標題</label>
          <input id="mm-title" ${raw(TEXT_ATTRS)} name="memoTitle" maxlength="${MEMO_LIMITS.title}"
                 placeholder="例如：訂 JR Pass、換日幣" value="${v.title}" />
        </div>

        <div class="field">
          <label for="mm-body">內容</label>
          <textarea id="mm-body" name="memoBody" rows="4" maxlength="${MEMO_LIMITS.body}"
                    autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                    placeholder="可不填，例如：要帶護照、在哪裡買比較便宜">${v.body}</textarea>
          <p class="field__hint field__hint--tight" data-count></p>
        </div>

        <div class="field" data-places></div>
        <div class="field" data-notes></div>

        <div class="form__errors" role="alert" hidden></div>

        <div class="form__actions">
          <button type="button" class="btn btn--ghost" data-action="cancel">取消</button>
          <button type="submit" class="btn btn--primary">${isEdit ? "儲存" : "新增"}</button>
        </div>
      </form>
    `,
    onMount(panel, close) {
      const form = panel.querySelector("form");
      const errorsBox = panel.querySelector(".form__errors");
      const body = form.elements.memoBody;
      const count = panel.querySelector("[data-count]");
      const paintCount = () => (count.textContent = `${body.value.length} / ${MEMO_LIMITS.body}`);
      body.addEventListener("input", paintCount);
      paintCount();

      const places = mountPlaceListField(panel.querySelector("[data-places]"), {
        tripId: theTrip,
        pickerTitle: "選擇備忘錄的地點",
        placeIds: v.placeIds || [],
        max: MEMO_LIMITS.places,
        emptyText: "選擇地點（可不選，可以選很多個）",
      });
      const notes = mountNoteListField(panel.querySelector("[data-notes]"), {
        tripId: theTrip,
        noteIds: v.noteIds || [],
        max: MEMO_LIMITS.notes,
      });

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = { title: form.elements.memoTitle.value, body: body.value, placeIds: places.get(), noteIds: notes.get() };
        const result = isEdit ? memoStore.update(memo.id, input) : memoStore.create(theTrip, input);
        if (!result.ok) {
          render(errorsBox, html`${result.errors.map((err) => html`<div>${err}</div>`)}`);
          errorsBox.hidden = false;
          return;
        }
        close();
        if (onSaved) onSaved(result.memo);
      });

      panel.querySelector('[data-action="cancel"]').addEventListener("click", close);
    },
  });
}

/**
 * 表單裡的筆記欄位：已選的筆記（編號、類型圖示、標題，右邊 ▲▼、×）＋「選擇筆記」按鈕。
 * 外觀同地點欄位（placeLinks.js 的 mountPlaceListField）。回傳 { get() }。
 */
function mountNoteListField(box, { tripId, noteIds = [], max = 30 }) {
  let ids = noteIds.filter((id) => noteStore.get(id)); // 已刪除的筆記不帶進來

  function paint() {
    render(
      box,
      html`
        <div class="field__legend">筆記${ids.length ? html`<span class="act-count">${ids.length}</span>` : ""}</div>
        ${ids.length ? html`<ol class="act-places">${ids.map((id, i) => noteRow(id, i, ids.length))}</ol>` : ""}
        <button type="button" class="picker-btn" data-action="pick-notes">
          ${icon("plus")}
          <span class="picker-btn__text"><span class="is-empty">${ids.length ? "增加或取消筆記" : "選擇這趟的筆記（可不選）"}</span></span>
        </button>
      `
    );
    box.querySelector('[data-action="pick-notes"]').addEventListener("click", () =>
      openNoteMultiPicker({
        title: "選擇備忘錄的筆記",
        tripId,
        selectedIds: ids,
        max,
        onDone: (next) => {
          ids = next;
          paint();
        },
      })
    );
    box.querySelectorAll("[data-move]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.index);
        const j = btn.dataset.move === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        paint();
        const again = box.querySelector(`[data-move="${btn.dataset.move}"][data-index="${j}"]`);
        if (again && !again.disabled) again.focus({ preventScroll: true });
      })
    );
    box.querySelectorAll("[data-remove]").forEach((btn) =>
      btn.addEventListener("click", () => {
        ids.splice(Number(btn.dataset.remove), 1);
        paint();
      })
    );
  }
  paint();

  return { get: () => ids.filter((id) => noteStore.get(id)) };
}

function noteRow(id, index, total) {
  const n = noteStore.get(id);
  const k = n ? noteKind(n.kind) : null;
  return html`
    <li class="act-place">
      <span class="act-place__num">${index + 1}</span>
      ${n
        ? html`<span class="place-row__icon ${k.cat}" title="${noteKindLabel(n)}">${icon(k.icon)}</span>
            <span class="act-place__body"><span class="act-place__name">${n.title}</span></span>`
        : html`<span class="act-place__body"><span class="act-place__name is-missing">（筆記已刪除）</span></span>`}
      <button type="button" class="act-place__btn" data-move="up" data-index="${index}" aria-label="往上移"
              ${index === 0 ? html`disabled` : ""}>${icon("up")}</button>
      <button type="button" class="act-place__btn" data-move="down" data-index="${index}" aria-label="往下移"
              ${index === total - 1 ? html`disabled` : ""}>${icon("down")}</button>
      <button type="button" class="act-place__btn" data-remove="${index}" aria-label="移除這則筆記">${icon("remove")}</button>
    </li>
  `;
}
