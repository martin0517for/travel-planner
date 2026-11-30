/**
 * noteMultiPicker.js — 一次勾選多則這趟筆記的畫面（v0.15.0 備忘錄用，2026-11-30 確認事項 G）。
 *
 * openNoteMultiPicker({ title, tripId, selectedIds, max, onDone })
 *   只列這趟旅程的筆記：未完成在前、完成在後，新的在上面（同筆記頁）。
 *   點一下勾選，再點一次取消；底部「完成（已選 N 則）」；按右上角 × ＝不套用這次的變更。
 *   有搜尋框 → 照規則整頁顯示（core/sheet.js）；搜尋框輸入中暫時藏起底部按鈕。
 *   這個畫面不能新增筆記（到「清單 → 筆記」新增）。
 *
 * 外觀沿用多選地點畫面（placeMultiPicker.js）。
 * 資安：只用存在資料裡的筆記 id；標題一律跳脫。
 */
import { html, render } from "../../core/html.js";
import { icon } from "../../core/icons.js";
import { openSheet } from "../../core/sheet.js";
import { noteStore, noteKind, noteKindLabel } from "../../data/notes.js";
import { doneLabel } from "./noteDetail.js";

export function openNoteMultiPicker({ title = "選擇筆記", tripId, selectedIds = [], max = 30, onDone } = {}) {
  const all = noteStore.listByTrip(tripId);
  const notes = [...all.filter((n) => !n.done), ...all.filter((n) => n.done)];
  const exists = new Set(notes.map((n) => n.id));
  const selected = selectedIds.filter((id) => exists.has(id)); // 已刪除的筆記不帶進來
  let q = "";

  openSheet({
    title,
    body: html`
      <div class="place-toolbar">
        <label class="search-box">
          ${icon("search")}
          <span class="sr-only">搜尋這趟的筆記</span>
          <input type="search" id="memo-note-q" placeholder="搜尋這趟的筆記" autocomplete="off"
                 autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" />
        </label>
      </div>
      <div class="adder-results"></div>
      <div class="adder-bar">
        <button type="button" class="btn btn--primary btn--block" data-action="confirm">完成</button>
      </div>
    `,
    onMount(panel, close) {
      panel.classList.add("sheet--no-tail");
      const input = panel.querySelector("#memo-note-q");
      const resultsBox = panel.querySelector(".adder-results");
      const bar = panel.querySelector(".adder-bar");
      const confirmBtn = panel.querySelector('[data-action="confirm"]');

      const paintBar = () =>
        (confirmBtn.textContent = selected.length ? `完成（已選 ${selected.length} 則筆記）` : "完成（不選筆記）");

      /** 只重畫清單（打字搜尋時不重畫搜尋框） */
      function paintResults() {
        const text = q.trim().toLowerCase();
        const shown = notes.filter((n) => !text || [n.title, n.body, n.customKind].some((t) => t.toLowerCase().includes(text)));
        render(
          resultsBox,
          notes.length
            ? shown.length
              ? html`
                  <p class="field__hint adder-hint">點一下勾選，再點一次取消</p>
                  <ul class="place-list">${shown.map((n) => row(n, selected.includes(n.id)))}</ul>
                `
              : html`<p class="muted center">沒有符合的筆記。</p>`
            : html`<p class="muted center">這趟還沒有筆記。<br />可以到「清單 → 筆記」新增。</p>`
        );
        resultsBox.querySelectorAll("[data-toggle]").forEach((btn) =>
          btn.addEventListener("click", () => {
            const id = btn.dataset.toggle;
            const i = selected.indexOf(id);
            if (i === -1) {
              if (selected.length >= max) {
                window.alert(`最多 ${max} 則筆記`);
                return;
              }
              selected.push(id);
            } else {
              selected.splice(i, 1);
            }
            const on = i === -1;
            btn.classList.toggle("is-selected", on);
            btn.setAttribute("aria-checked", on ? "true" : "false");
            btn.querySelector(".adder-check").classList.toggle("is-on", on);
            paintBar();
          })
        );
      }

      input.addEventListener("input", () => {
        q = input.value;
        paintResults();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
      });
      input.addEventListener("focus", () => bar.classList.add("is-hidden"));
      input.addEventListener("blur", () => bar.classList.remove("is-hidden"));

      confirmBtn.addEventListener("click", () => {
        const ids = selected.filter((id) => noteStore.get(id)); // 完成前再確認筆記還存在
        close();
        if (onDone) onDone(ids);
      });

      paintResults();
      paintBar();
    },
  });
}

function row(n, isSelected) {
  const k = noteKind(n.kind);
  const sub = [noteKindLabel(n), n.done ? doneLabel(n.kind) : ""].filter(Boolean).join("・");
  return html`
    <li>
      <button type="button" class="place-row adder-row ${isSelected ? "is-selected" : ""}" data-toggle="${n.id}"
              role="checkbox" aria-checked="${isSelected ? "true" : "false"}">
        <span class="adder-check ${isSelected ? "is-on" : ""}" aria-hidden="true">${icon("check")}</span>
        <span class="place-row__icon ${k.cat}" title="${noteKindLabel(n)}">${icon(k.icon)}</span>
        <span class="place-row__body">
          <span class="place-row__name">${n.title}</span>
          <span class="place-row__sub">${sub}</span>
        </span>
      </button>
    </li>
  `;
}
