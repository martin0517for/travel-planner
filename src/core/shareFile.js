/**
 * shareFile.js — 把一個 JSON 檔交給使用者（v0.16.0 從設定頁的匯出備份抽出來，分享旅程共用）。
 *
 * iPhone：跳出分享選單（存到「檔案」、LINE、AirDrop…）。
 * 不支援分享檔案的瀏覽器：改成直接下載。
 * 回傳 true＝完成；false＝使用者取消分享。
 */
export async function shareJsonFile(name, json) {
  const file = new File([json], name, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (e) {
      if (e && e.name === "AbortError") return false; // 使用者取消分享
      // 其他錯誤（例如不允許分享）→ 改用下載
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

/** 讀使用者選的檔案 → { ok: true, text } 或 { ok: false, error } */
export async function readPickedFile(file, maxBytes, maxLabel) {
  if (!file) return { ok: false, error: "" };
  if (file.size > maxBytes) return { ok: false, error: `檔案太大（上限 ${maxLabel}）` };
  try {
    return { ok: true, text: await file.text() };
  } catch {
    return { ok: false, error: "讀不到這個檔案" };
  }
}
