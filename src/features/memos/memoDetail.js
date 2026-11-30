/**
 * memoDetail.js — 備忘錄預覽（唯讀，底部面板，v0.15.0，2026-11-30 確認事項 E）。
 * 版面：「完成」徽章（完成時）→ 地點列表（點了疊上地點預覽，右邊「導航」）
 *       → 筆記列表（點了疊上筆記預覽，裡面有「到筆記頁編輯」）→ 內容 → 底部「刪除｜編輯」。
 * 疊上來的那層底部是「返回備忘錄」。
 */
import { html } from "../../core/html.js";
import { icon } from "../../core/icons.js";
import { openSheet } from "../../core/sheet.js";
import { linkify } from "../../core/linkify.js";
import { memoStore } from "../../data/memos.js";
import { noteStore } from "../../data/notes.js";
import { detailPlaceList, wirePlaceLinks } from "../places/placeLinks.js";
import { notesSection, wireNoteLinks } from "../notes/noteLinks.js";
import { openMemoForm } from "./memoForm.js";

export function openMemoDetail({ memo, onChanged }) {
  const notes = memo.noteIds.map((id) => noteStore.get(id)).filter(Boolean); // 已刪除的筆記不顯示

  openSheet({
    title: memo.title,
    body: html`
      ${memo.done ? html`<div class="detail-badges"><span class="badge tp-status is-visited">${icon("check")}完成</span></div>` : ""}

      ${memo.placeIds.length
        ? html`<div class="detail-row">
            <div class="detail-row__label">地點<span class="act-count">${memo.placeIds.length}</span></div>
            ${detailPlaceList(memo.placeIds)}
          </div>`
        : ""}

      ${notesSection(notes)}

      <div class="detail-row">
        <div class="detail-row__label">內容</div>
        ${memo.body.trim()
          ? html`<div class="detail-row__value is-prewrap note-body">${linkify(memo.body)}</div>`
          : html`<div class="detail-row__value muted">還沒有寫內容</div>`}
      </div>

      <div class="form__actions form__actions--spaced">
        <button type="button" class="btn btn--danger" data-action="delete">刪除</button>
        <button type="button" class="btn btn--primary" data-action="edit">編輯</button>
      </div>
    `,
    onMount(panel, close) {
      wirePlaceLinks(panel, { tripId: memo.tripId, backLabel: "返回備忘錄" });
      wireNoteLinks(panel, { backLabel: "返回備忘錄" });
      panel.querySelector('[data-action="delete"]').addEventListener("click", () => {
        if (!window.confirm(`確定要刪除「${memo.title}」嗎？這個動作無法復原。`)) return;
        const result = memoStore.remove(memo.id);
        if (!result.ok) return window.alert(result.errors.join("\n"));
        close();
        if (onChanged) onChanged();
      });
      panel.querySelector('[data-action="edit"]').addEventListener("click", () => {
        close();
        openMemoForm({
          tripId: memo.tripId,
          memo,
          onSaved: (fresh) => {
            if (onChanged) onChanged();
            openMemoDetail({ memo: fresh, onChanged }); // 存好後打開更新過的預覽
          },
        });
      });
    },
  });
}
