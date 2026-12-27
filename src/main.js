const DB_NAME = "character-room";
const DB_VERSION = 1;
const $ = (selector) => document.querySelector(selector);
let db;
let stagedFiles = [];

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("characters")) database.createObjectStore("characters", { keyPath: "id" });
      if (!database.objectStoreNames.contains("documents")) {
        const store = database.createObjectStore("documents", { keyPath: "id" });
        store.createIndex("characterId", "characterId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function storeRequest(storeName, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = action(tx.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const allCharacters = () => storeRequest("characters", "readonly", s => s.getAll());
const allDocuments = () => storeRequest("documents", "readonly", s => s.getAll());
const saveRecord = (name, record) => storeRequest(name, "readwrite", s => s.put(record));
const deleteRecord = (name, id) => storeRequest(name, "readwrite", s => s.delete(id));
function id() { return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2); }
function escapeHtml(value = "") { return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c])); }
function toast(message) {
  const node = $("#toast"); node.textContent = message; node.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove("show"), 2600);
}
function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".nav-item").forEach(v => v.classList.toggle("active", v.dataset.view === name));
  if (name === "library") renderLibrary();
}
async function renderCharacters() {
  const chars = await allCharacters();
  $("#character-count").textContent = chars.length;
  $("#empty-state").hidden = chars.length > 0;
  $("#character-grid").innerHTML = chars.map(c => `<article class="character-card" data-open="${escapeHtml(c.id)}">
    <div class="avatar">${escapeHtml((c.name || "?").slice(0,1))}</div><h3>${escapeHtml(c.name)}</h3>
    <p>${escapeHtml(c.note || "まだメモはありません。資料を追加して分析を始めましょう。")}</p>
    <div class="card-meta">${new Date(c.createdAt).toLocaleDateString("ja-JP")} に作成</div></article>`).join("");
}
async function renderLibrary() {
  const [docs, chars] = await Promise.all([allDocuments(), allCharacters()]);
  const names = new Map(chars.map(c => [c.id, c.name]));
  $("#library-list").innerHTML = docs.length ? docs.map(d => `<div class="library-row"><div><strong>${escapeHtml(d.name)}</strong><small>${escapeHtml(names.get(d.characterId) || "不明なキャラクター")} ・ ${Math.max(1, Math.round((d.text || "").length / 1000))} KB相当のテキスト</small></div><button class="secondary-button" data-delete-doc="${escapeHtml(d.id)}">削除</button></div>`).join("") : '<div class="empty-state"><h3>資料はまだありません</h3><p>キャラクターを作成するときに資料を追加できます。</p></div>';
}
async function createCharacter(event) {
  event.preventDefault();
  const name = $("#character-name").value.trim();
  if (!name) return;
  const character = { id: id(), name, note: $("#character-note").value.trim(), createdAt: new Date().toISOString(), analysis: null };
  await saveRecord("characters", character);
  for (const file of stagedFiles) {
    const text = await file.text();
    await saveRecord("documents", { id: id(), characterId: character.id, name: file.name, type: file.type || "text/plain", size: file.size, text, addedAt: new Date().toISOString() });
  }
  $("#character-dialog").close(); $("#character-form").reset(); stagedFiles = []; $("#selected-files").textContent = "";
  await renderCharacters(); toast("キャラクターを作成しました");
}
async function openCharacter(characterId) {
  const [chars, docs] = await Promise.all([allCharacters(), allDocuments()]);
  const c = chars.find(x => x.id === characterId); if (!c) return;
  const related = docs.filter(d => d.characterId === c.id);
  $("#detail-content").innerHTML = `<div class="modal-head"><div><p class="eyebrow">CHARACTER PROFILE</p><h2>${escapeHtml(c.name)}</h2></div><button class="icon-button" id="detail-close">×</button></div>
  <div class="detail-body"><p>${escapeHtml(c.note || "キャラクターのメモはまだありません。")}</p>
  <div class="detail-section"><h3>登録資料（${related.length}件）</h3>${related.length ? related.map(d => `<p>▤ ${escapeHtml(d.name)} — ${(d.text || "").length.toLocaleString("ja-JP")}文字</p>`).join("") : "<p>資料はまだ登録されていません。</p>"}</div>
  <div class="detail-section"><h3>人格分析</h3><p>${c.analysis ? "分析データがあります。" : "まだ分析されていません。AI接続機能を実装後、ここから分析できるようになります。"}</p></div>
  <div class="detail-actions"><button class="secondary-button" id="delete-character">このキャラクターを削除</button></div></div>`;
  $("#detail-dialog").showModal();
  $("#detail-close").onclick = () => $("#detail-dialog").close();
  $("#delete-character").onclick = async () => {
    if (!confirm("このキャラクターと関連資料を削除しますか？")) return;
    await deleteRecord("characters", c.id);
    for (const d of related) await deleteRecord("documents", d.id);
    $("#detail-dialog").close(); await renderCharacters(); toast("削除しました");
  };
}
async function exportBackup() {
  const payload = { format: "character-room-backup", version: 1, exportedAt: new Date().toISOString(), characters: await allCharacters(), documents: await allDocuments() };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = `character-room-backup-${new Date().toISOString().slice(0,10)}.json`; a.click(); URL.revokeObjectURL(url);
  toast("バックアップを書き出しました");
}
async function importBackup(file) {
  const payload = JSON.parse(await file.text());
  if (payload.format !== "character-room-backup" || !Array.isArray(payload.characters) || !Array.isArray(payload.documents)) throw new Error("このバックアップ形式には対応していません");
  for (const c of payload.characters) await saveRecord("characters", c);
  for (const d of payload.documents) await saveRecord("documents", d);
  await renderCharacters(); toast("バックアップを復元しました");
}

document.addEventListener("click", async event => {
  const nav = event.target.closest("[data-view]"); if (nav) showView(nav.dataset.view);
  const card = event.target.closest("[data-open]"); if (card) openCharacter(card.dataset.open);
  const del = event.target.closest("[data-delete-doc]"); if (del) {
    await deleteRecord("documents", del.dataset.deleteDoc); await renderLibrary(); toast("資料を削除しました");
  }
});
$("#new-character").onclick = $("#empty-add").onclick = () => $("#character-dialog").showModal();
$("#close-dialog").onclick = $("#cancel-dialog").onclick = () => $("#character-dialog").close();
$("#source-files").onchange = event => {
  stagedFiles = [...event.target.files];
  $("#selected-files").textContent = stagedFiles.map(f => f.name).join("、") || "";
};
$("#character-form").addEventListener("submit", createCharacter);
$("#export-data").onclick = exportBackup;
$("#import-data").onchange = async event => {
  const file = event.target.files[0]; if (!file) return;
  try { await importBackup(file); } catch (error) { toast(error.message || "復元に失敗しました"); }
  event.target.value = "";
};

try {
  db = await openDatabase();
  await renderCharacters();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
} catch (error) {
  console.error(error);
  toast("端末内データベースを開けませんでした。ブラウザ設定を確認してください。");
}