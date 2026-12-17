/**
 * scheduleDrag.js — 行程頁「編輯」模式的拖動（v0.17.0，2026-12-18 使用者決定）。
 *
 *   enableRowDrag(list, { onDrop(from, to) })
 *     同一天上下排序。按住右邊把手 ≡ 馬上拖；長按那一列約 0.4 秒也能拖
 *     （手指在 0.4 秒內移動超過 8px 就當作捲動，不拖）。
 *     拖著的那一列浮起來跟著手指，其他列讓位；拖到畫面上下邊緣自動捲動；放開才存。
 *   enableDayDrag(tabs, { onDrop(fromDay, toDay) })
 *     長按 Day 分頁約 0.4 秒 → 浮起一個分頁跟著手指，拖到另一天的分頁上放開。
 *     拖到分頁列左右邊緣時自動左右捲動。拖完之後那一次點擊不算（不會順便切換到那天）。
 *
 * 自己寫，不用外部函式庫（CSP 不用改）。只用 Pointer Events；拖動中擋掉 touchmove，
 * 不讓 iPhone 同時捲動頁面。位置用 element.style.transform（JS 設定的樣式不受 CSP 限制）。
 */

const LONG_PRESS_MS = 400;
const MOVE_TOLERANCE = 8; // 長按等待中，手指移動超過這個距離就當作捲動
const EDGE = 90; // 離畫面上下邊緣多近開始自動捲動（px）
const EDGE_BOTTOM = 120; // 底部導覽列比較高
const MAX_SPEED = 14; // 自動捲動每格最多幾 px

let dragging = false;
// 拖動中不讓 iPhone 捲動頁面（只註冊一次；passive: false 才能 preventDefault）
document.addEventListener(
  "touchmove",
  (e) => {
    if (dragging) e.preventDefault();
  },
  { passive: false }
);

/** 長按偵測：回傳 cancel()。fire(e) 在時間到、手指沒有移動時呼叫 */
function longPress(e, fire) {
  const x0 = e.clientX;
  const y0 = e.clientY;
  const target = e.currentTarget;
  let timer = setTimeout(() => {
    timer = null;
    cleanup();
    fire(e);
  }, LONG_PRESS_MS);
  const onMove = (ev) => {
    if (Math.abs(ev.clientX - x0) > MOVE_TOLERANCE || Math.abs(ev.clientY - y0) > MOVE_TOLERANCE) cancel();
  };
  function cleanup() {
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerup", cancel);
    target.removeEventListener("pointercancel", cancel);
    target.removeEventListener("pointerleave", cancel);
  }
  function cancel() {
    if (timer) clearTimeout(timer);
    timer = null;
    cleanup();
  }
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", cancel);
  target.addEventListener("pointercancel", cancel);
  target.addEventListener("pointerleave", cancel);
  return cancel;
}

/** 同一天上下排序 */
export function enableRowDrag(list, { onDrop }) {
  const rows = () => [...list.children];

  list.addEventListener("contextmenu", (e) => e.preventDefault());

  rows().forEach((li) => {
    const handle = li.querySelector("[data-handle]");
    if (handle) {
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        start(li, e);
      });
    }
    const main = li.querySelector(".sch-row__main");
    if (main) {
      main.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || dragging) return;
        li.classList.add("is-pressing");
        const cancel = longPress(e, (ev) => start(li, ev));
        const clear = () => li.classList.remove("is-pressing");
        main.addEventListener("pointerup", clear, { once: true });
        main.addEventListener("pointercancel", () => (clear(), cancel()), { once: true });
        setTimeout(clear, LONG_PRESS_MS + 50);
      });
    }
  });

  function start(li, e) {
    if (dragging) return;
    const items = rows();
    const from = items.indexOf(li);
    if (from < 0 || items.length < 2) return;
    dragging = true;
    li.classList.remove("is-pressing");

    // 原本的位置（以頁面座標記，捲動之後也能算）
    const boxes = items.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
    const height = boxes[from].height;
    const startY = e.clientY;
    const scroll0 = window.scrollY;
    let lastY = e.clientY;
    let target = from;
    let raf = 0;

    list.classList.add("is-drag-active");
    li.classList.add("is-dragging");
    try {
      li.setPointerCapture(e.pointerId);
    } catch {
      /* 有些情況拿不到，照樣用 document 的事件 */
    }

    function update() {
      const dy = lastY - startY + (window.scrollY - scroll0);
      li.style.transform = `translateY(${dy}px)`;
      const center = boxes[from].top + height / 2 + dy;
      // 拿掉自己之後，中心點在哪一列之後
      let t = 0;
      items.forEach((el, i) => {
        if (i === from) return;
        if (boxes[i].top + boxes[i].height / 2 < center) t++;
      });
      target = t;
      items.forEach((el, i) => {
        if (i === from) return;
        let shift = 0;
        if (from < target && i > from && i <= target) shift = -height;
        if (from > target && i >= target && i < from) shift = height;
        el.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    }

    function autoScroll() {
      raf = 0;
      if (!dragging) return;
      let speed = 0;
      if (lastY < EDGE) speed = -Math.ceil(((EDGE - lastY) / EDGE) * MAX_SPEED);
      else if (lastY > window.innerHeight - EDGE_BOTTOM) {
        speed = Math.ceil(((lastY - (window.innerHeight - EDGE_BOTTOM)) / EDGE_BOTTOM) * MAX_SPEED);
      }
      if (speed) {
        const before = window.scrollY;
        window.scrollBy(0, speed);
        if (window.scrollY !== before) update();
        raf = requestAnimationFrame(autoScroll);
      }
    }

    function onMove(ev) {
      lastY = ev.clientY;
      update();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    }
    function onEnd() {
      dragging = false;
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onEnd);
      document.removeEventListener("pointercancel", onEnd);
      items.forEach((el) => (el.style.transform = ""));
      li.classList.remove("is-dragging");
      list.classList.remove("is-drag-active");
      if (target !== from) onDrop(from, target);
    }
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onEnd);
    document.addEventListener("pointercancel", onEnd);
    update();
  }
}

/** 拖 Day 分頁到另一天 */
export function enableDayDrag(tabs, { onDrop }) {
  let suppressClick = false;
  // 拖完之後的那一次點擊不算（capture：比分頁自己的點擊先處理）
  tabs.addEventListener(
    "click",
    (e) => {
      if (suppressClick) {
        e.stopPropagation();
        e.preventDefault();
        suppressClick = false;
      }
    },
    true
  );
  tabs.addEventListener("contextmenu", (e) => e.preventDefault());

  tabs.querySelectorAll(".day-tab[data-day]").forEach((tab) => {
    tab.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || dragging) return;
      tab.classList.add("is-pressing");
      const clear = () => tab.classList.remove("is-pressing");
      longPress(e, (ev) => {
        clear();
        start(tab, ev);
      });
      tab.addEventListener("pointerup", clear, { once: true });
      tab.addEventListener("pointercancel", clear, { once: true });
      setTimeout(clear, LONG_PRESS_MS + 50);
    });
  });

  function start(tab, e) {
    dragging = true;
    const fromDay = Number(tab.dataset.day);
    const r = tab.getBoundingClientRect();
    const ghost = tab.cloneNode(true);
    ghost.classList.add("day-ghost");
    ghost.classList.remove("is-active");
    ghost.removeAttribute("data-day");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = `${r.width}px`;
    ghost.style.height = `${r.height}px`;
    const offX = e.clientX - r.left;
    const offY = e.clientY - r.top + r.height * 0.7; // 浮在手指上方一點，看得到放在哪一天
    document.body.appendChild(ghost);
    tab.classList.add("is-drag-source");
    tabs.classList.add("is-drag-active");
    let over = null;
    let lastX = e.clientX;
    let lastY = e.clientY;
    let raf = 0;
    try {
      tab.setPointerCapture(e.pointerId);
    } catch {
      /* 照樣用 document 的事件 */
    }

    function place() {
      ghost.style.transform = `translate(${lastX - offX}px, ${lastY - offY}px)`;
      const el = document.elementFromPoint(lastX, lastY);
      const hit = el && el.closest ? el.closest(".day-tab[data-day]") : null;
      const next = hit && tabs.contains(hit) && hit !== tab ? hit : null;
      if (next !== over) {
        if (over) over.classList.remove("is-drop-target");
        if (next) next.classList.add("is-drop-target");
        over = next;
      }
    }
    function autoScroll() {
      raf = 0;
      if (!dragging) return;
      const box = tabs.getBoundingClientRect();
      let speed = 0;
      if (lastX < box.left + 40) speed = -10;
      else if (lastX > box.right - 40) speed = 10;
      if (speed) {
        const before = tabs.scrollLeft;
        tabs.scrollLeft += speed;
        if (tabs.scrollLeft !== before) place();
        raf = requestAnimationFrame(autoScroll);
      }
    }
    function onMove(ev) {
      lastX = ev.clientX;
      lastY = ev.clientY;
      place();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    }
    function onEnd() {
      dragging = false;
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onEnd);
      document.removeEventListener("pointercancel", onEnd);
      ghost.remove();
      tab.classList.remove("is-drag-source");
      tabs.classList.remove("is-drag-active");
      if (over) over.classList.remove("is-drop-target");
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 400);
      const toDay = over ? Number(over.dataset.day) : 0;
      if (toDay && toDay !== fromDay) onDrop(fromDay, toDay);
    }
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onEnd);
    document.addEventListener("pointercancel", onEnd);
    place();
  }
}
