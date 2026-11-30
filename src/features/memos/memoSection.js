/**
 * memoSection.js — 總覽頁的「備忘錄」區塊（v0.15.0，2026-11-30 使用者決定）。
 *
 * 位置：旅程資訊下面、航班上面（確認事項 B）。
 * 平常只列前 2 項未完成的（使用者看過預覽圖後決定 2 項）；其他的（第 3 項以後的未完成、全部已完成）
 * 收起來，卡片最下面一列「展開全部（還有 N 項）」，點了列出全部：未完成 → 「已完成 N」→ 已完成（變淡）；
 * 再點「收合」回到 2 項。展開狀態每趟各自記住，只記在記憶體（重開 App 回到收合）。
 * 每列：勾選框（只有點框才會勾）＋標題，第二行「地標 第一個地點 +N・筆記 N」（沒有就省略）。
 * 點整列 → 預覽（memoDetail.js）→ 刪除｜編輯。
 */
import { html } from "../../core/html.js";
import { icon } from "../../core/icons.js";
import { memoStore } from "../../data/memos.js";
import { placeStore } from "../../data/places.js";
import { noteStore } from "../../data/notes.js";
import { openMemoForm } from "./memoForm.js";
import { openMemoDetail } from "./memoDetail.js";

const COLLAPSED = 2; // 收合時列出幾項未完成的（2026-11-30 使用者決定 2 項）
const expanded = new Set(); // 展開中的旅程 id

export function memoSection(trip) {
  const memos = memoStore.listByTrip(trip.id);
  const todo = memos.filter((m) => !m.done);
  const done = memos.filter((m) => m.done);
  const open = expanded.has(trip.id);
  const hidden = Math.max(0, todo.length - COLLAPSED) + done.length;
  const shownTodo = open ? todo : todo.slice(0, COLLAPSED);

  let list;
  if (!memos.length) {
    list = html`<p class="muted">還沒有備忘錄。例如：訂 JR Pass、換日幣。</p>`;
  } else {
    list = html`
      <ul class="memo-list">
        ${shownTodo.map(row)}
        ${!shownTodo.length && !open ? html`<li class="memo-all-done">${icon("check")}<span>待辦都完成了</span></li>` : ""}
        ${open && done.length
          ? html`<li class="memo-divider"><span>已完成</span><span>${done.length}</span></li>${done.map(row)}`
          : ""}
        ${hidden
          ? html`<li>
              <button type="button" class="memo-toggle" data-action="memo-toggle" aria-expanded="${open ? "true" : "false"}">
                ${open ? html`收合${icon("up")}` : html`展開全部（還有 ${hidden} 項）${icon("down")}`}
              </button>
            </li>`
          : ""}
      </ul>
    `;
  }

  return html`
    <div class="section-head">
      <h3 class="section-head__title">備忘錄${todo.length ? html`<span class="memo-count">${todo.length}</span>` : ""}</h3>
      <button type="button" class="btn btn--small" data-action="add-memo">${icon("plus")}新增</button>
    </div>
    ${list}
  `;
}

export function wireMemoSection(container, trip, refresh) {
  container.querySelector('[data-action="add-memo"]').addEventListener("click", () =>
    openMemoForm({ tripId: trip.id, onSaved: refresh })
  );
  const toggle = container.querySelector('[data-action="memo-toggle"]');
  if (toggle)
    toggle.addEventListener("click", () => {
      if (expanded.has(trip.id)) expanded.delete(trip.id);
      else expanded.add(trip.id);
      refresh();
    });
  container.querySelectorAll("[data-memo-done]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const memo = memoStore.get(btn.dataset.memoDone);
      if (!memo) return;
      const result = memoStore.setDone(memo.id, !memo.done);
      if (!result.ok) return window.alert(result.errors.join("\n"));
      refresh();
    })
  );
  container.querySelectorAll("[data-memo]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const memo = memoStore.get(btn.dataset.memo);
      if (memo) openMemoDetail({ memo, onChanged: refresh });
    })
  );
}

function row(m) {
  const places = m.placeIds.map((id) => placeStore.get(id)).filter(Boolean);
  const noteCount = m.noteIds.filter((id) => noteStore.get(id)).length;
  const hasSub = places.length || noteCount;
  return html`
    <li class="memo-row ${m.done ? "is-done" : ""}">
      <button type="button" class="tp-check ${m.done ? "is-checked" : ""}" data-memo-done="${m.id}"
              role="checkbox" aria-checked="${m.done ? "true" : "false"}" aria-label="完成：${m.title}">
        <span class="tp-check__box">${m.done ? icon("check") : ""}</span>
      </button>
      <button type="button" class="memo-row__main" data-memo="${m.id}">
        <span class="memo-row__title">${m.title}</span>
        ${hasSub
          ? html`<span class="memo-row__sub">
              ${places.length
                ? html`<span class="memo-row__part">${icon("pin")}<span>${places[0].name}</span>${places.length > 1 ? html`<span class="note-place__more">+${places.length - 1}</span>` : ""}</span>`
                : ""}
              ${noteCount ? html`<span class="memo-row__part memo-row__part--fixed">${icon("note")}<span>筆記 ${noteCount}</span></span>` : ""}
            </span>`
          : ""}
      </button>
    </li>
  `;
}
