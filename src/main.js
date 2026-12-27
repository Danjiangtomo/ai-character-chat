const DB_NAME = "character-room";
const DB_VERSION = 2;
const $ = (selector, root = document) => root.querySelector(selector);
let db;
let stagedFiles = [];
let activeCharacterId = null;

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
      if (!database.objectStoreNames.contains("messages")) {
        const store = database.createObjectStore("messages", { keyPath: "id" });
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
    tx.onabort = () => reject(tx.error || new Error("データベースの処理に失敗しました"));
  });
}
const allCharacters = () => storeRequest("characters", "readonly", s => s.getAll());
const allDocuments = () => storeRequest("documents", "readonly", s => s.getAll());
const allMessages = () => storeRequest("messages", "readonly", s => s.getAll());
const saveRecord = (name, record) => storeRequest(name, "readwrite", s => s.put(record));
const deleteRecord = (name, recordId) => storeRequest(name, "readwrite", s => s.delete(recordId));
function id() { return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2); }
function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function toast(message) {
  const node = $("#toast");
  if (!node) return;
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 3000);
}
function getAiConfig() {
  return { endpoint: localStorage.getItem("cr-ai-endpoint") || "", token: localStorage.getItem("cr-ai-token") || "" };
}
async function callAi(path, body) {
  const config = getAiConfig();
  if (!config.endpoint || !config.token) throw new Error("先に設定画面でAI接続先とアクセス用パスワードを設定してください。");
  let response;
  try {
    response = await fetch(config.endpoint.replace(/\/$/, "") + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + config.token },
      body: JSON.stringify(body)
    });
  } catch (error) {
    throw new Error("AIサーバーに接続できません。Worker URL・公開状態・CORS設定を確認してください。");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "AIサーバーでエラーが発生しました（" + response.status + "）");
  return payload;
}
function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + name));
  document.querySelectorAll(".nav-item").forEach(v => v.classList.toggle("active", v.dataset.view === name));
  if (name === "library") {
    activeCharacterId = null;
    renderLibrary();
  }
}
async function renderCharacters() {
  const chars = await allCharacters();
  $("#character-count").textContent = chars.length;
  $("#empty-state").hidden = chars.length > 0;
  $("#character-grid").innerHTML = chars.map(c => {
    const status = c.analysis ? "人格分析済み" : "分析前";
    return '<article class="character-card" data-open="' + escapeHtml(c.id) + '">' +
      '<div class="avatar">' + escapeHtml((c.name || "?").slice(0, 1)) + '</div><h3>' + escapeHtml(c.name) + '</h3>' +
      '<p>' + escapeHtml(c.note || "資料を追加して分析を始めましょう。") + '</p>' +
      '<div class="card-meta">' + status + ' ・ ' + new Date(c.createdAt).toLocaleDateString("ja-JP") + '</div></article>';
  }).join("");
}
async function renderLibrary() {
  const values = await Promise.all([allDocuments(), allCharacters()]);
  const docs = values[0], chars = values[1];
  const names = new Map(chars.map(c => [c.id, c.name]));
  $("#library-list").innerHTML = docs.length ? docs.map(d =>
    '<div class="library-row"><div><strong>' + escapeHtml(d.name) + '</strong><small>' +
    escapeHtml(names.get(d.characterId) || "不明なキャラクター") + ' ・ ' +
    (d.text || "").length.toLocaleString("ja-JP") + '文字</small></div>' +
    '<button class="secondary-button" data-delete-doc="' + escapeHtml(d.id) + '">削除</button></div>'
  ).join("") : '<div class="empty-state"><h3>資料はまだありません</h3><p>キャラクターを作成するときに資料を追加できます。</p></div>';
}
function renderAnalysis(a) {
  if (!a) return '<p class="muted-copy">まだ分析されていません。セリフ集を登録して分析してください。</p>';
  const labels = [
    ["資料から確認できた特徴", a.source_based_facts],
    ["基本的な性格", a.personality],
    ["価値観・信念", a.values],
    ["感情表現", a.emotional_style],
    ["他人との距離感", a.relationship_style],
    ["反応・判断傾向", a.response_patterns],
    ["話し方・文章のリズム", a.speech_style],
    ["一人称・二人称", a.pronouns],
    ["口癖・特徴的な表現", a.catchphrases],
    ["沈黙・ためらい・冗談", a.silence_hesitation],
    ["相手や状況による変化", a.situation_variations],
    ["資料からの推測", a.inferences],
    ["資料不足・不確かな点", a.uncertainties],
    ["会話再現の指針", a.roleplay_guidance]
  ];
  return labels.map(item => {
    const value = item[1];
    if (!value || (Array.isArray(value) && !value.length)) return "";
    const text = Array.isArray(value) ? value.join("\n") : (typeof value === "object" ? JSON.stringify(value, null, 2) : value);
    return '<div class="analysis-item"><strong>' + escapeHtml(item[0]) + '</strong><p>' + escapeHtml(text) + '</p></div>';
  }).join("");
}
async function analyzeCharacter(characterId) {
  const button = $("#analyze-character");
  const status = $("#analysis-status");
  const character = (await allCharacters()).find(c => c.id === characterId);
  const docs = (await allDocuments()).filter(d => d.characterId === characterId);
  if (!character) return;
  if (!docs.length) { toast("先にセリフ集や設定資料を追加してください"); return; }
  button.disabled = true;
  button.textContent = "分析中…";
  status.textContent = "資料を読み取り、特徴を整理しています。";
  try {
    const sourceText = docs.map(d => "【資料：" + d.name + "】\n" + (d.text || "")).join("\n\n").slice(0, 90000);
    const payload = await callAi("/api/analyze", {
      characterName: character.name,
      note: character.note || "",
      sourceText: sourceText
    });
    if (!payload.analysis || typeof payload.analysis !== "object") throw new Error("分析結果の形式が正しくありません。");
    character.analysis = payload.analysis;
    character.analysisUpdatedAt = new Date().toISOString();
    await saveRecord("characters", character);
    $("#analysis-result").innerHTML = renderAnalysis(character.analysis);
    $("#analysis-editor").value = JSON.stringify(character.analysis, null, 2);
    status.textContent = "分析が完了しました。内容を確認し、必要に応じて編集してください。";
    button.textContent = "人格を再分析する";
    toast("人格分析が完了しました");
  } catch (error) {
    status.textContent = error.message || "分析に失敗しました";
    button.textContent = "もう一度分析する";
    toast(status.textContent);
  } finally {
    button.disabled = false;
  }
}
function saveAnalysis(characterId) {
  return (async () => {
    try {
      const character = (await allCharacters()).find(c => c.id === characterId);
      if (!character) return;
      const edited = JSON.parse($("#analysis-editor").value);
      if (!edited || typeof edited !== "object" || Array.isArray(edited)) throw new Error("JSONオブジェクトを入力してください。");
      character.analysis = edited;
      character.analysisUpdatedAt = new Date().toISOString();
      await saveRecord("characters", character);
      $("#analysis-result").innerHTML = renderAnalysis(edited);
      toast("分析プロフィールを保存しました");
    } catch (error) { toast(error.message || "保存できませんでした"); }
  })();
}
function splitIntoPassages(text, name) {
  const paragraphs = String(text || "").split(/\n{2,}/).flatMap(part => {
    const clean = part.trim();
    if (!clean) return [];
    if (clean.length <= 1200) return [clean];
    const pieces = [];
    for (let start = 0; start < clean.length; start += 1000) pieces.push(clean.slice(start, start + 1200));
    return pieces;
  });
  return paragraphs.map((content, index) => ({ name: name, index: index, content: content }));
}
function queryTerms(query) {
  const base = String(query || "").toLowerCase();
  const terms = base.match(/[一-龯ぁ-んァ-ヶー]{2,}|[a-z0-9]{2,}/gi) || [];
  const out = new Set(terms.map(x => x.toLowerCase()));
  terms.forEach(term => {
    if (/^[一-龯ぁ-んァ-ヶー]+$/.test(term)) {
      for (let i = 0; i < term.length - 1; i++) out.add(term.slice(i, i + 2));
    }
  });
  return Array.from(out).filter(x => x.length >= 2).slice(0, 80);
}
async function retrieveSources(characterId, query) {
  const docs = (await allDocuments()).filter(d => d.characterId === characterId);
  const terms = queryTerms(query);
  const candidates = [];
  docs.forEach(doc => splitIntoPassages(doc.text, doc.name).forEach(passage => {
    const lower = passage.content.toLowerCase();
    let score = 0;
    terms.forEach(term => { if (lower.includes(term)) score += term.length >= 4 ? 3 : 1; });
    const phrase = String(query || "").trim().toLowerCase();
    if (phrase.length > 3 && lower.includes(phrase)) score += 12;
    candidates.push({ name: passage.name, text: passage.content, score: score });
  }));
  candidates.sort((a, b) => b.score - a.score);
  let chosen = candidates.filter(x => x.score > 0).slice(0, 6);
  if (!chosen.length) chosen = candidates.slice(0, Math.min(3, candidates.length));
  return chosen.map((x, i) => ({ label: "資料" + (i + 1), name: x.name, excerpt: x.text.slice(0, 1100) }));
}
function renderMessages(messages) {
  const log = $("#chat-log");
  if (!log) return;
  if (!messages.length) {
    log.innerHTML = '<div class="chat-empty"><div class="empty-icon">✧</div><h3>会話を始めましょう</h3><p>読み込んだ資料と人格プロフィールを参考に、キャラクターらしい返答を生成します。</p></div>';
    return;
  }
  log.innerHTML = messages.map(m => {
    const refs = Array.isArray(m.sources) && m.sources.length ? '<div class="message-sources">参照資料：' + m.sources.map(s => escapeHtml(s.name)).join("、") + '</div>' : "";
    return '<article class="message ' + (m.role === "user" ? "user-message" : "assistant-message") + '">' +
      '<div class="message-label">' + (m.role === "user" ? "あなた" : "キャラクター") + '</div>' +
      '<div class="message-content">' + escapeHtml(m.content).replace(/\n/g, "<br>") + '</div>' + refs + '</article>';
  }).join("");
  log.scrollTop = log.scrollHeight;
}
function switchDetailTab(tab) {
  document.querySelectorAll("[data-detail-tab]").forEach(el => el.classList.toggle("active", el.dataset.detailTab === tab));
  $("#detail-profile").hidden = tab !== "profile";
  $("#detail-chat").hidden = tab !== "chat";
  if (tab === "chat") $("#chat-input").focus();
}
async function openCharacter(characterId) {
  activeCharacterId = characterId;
  const values = await Promise.all([allCharacters(), allDocuments(), allMessages()]);
  const character = values[0].find(c => c.id === characterId);
  if (!character) return;
  const docs = values[1].filter(d => d.characterId === characterId);
  const messages = values[2].filter(m => m.characterId === characterId).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  $("#detail-content").innerHTML =
    '<div class="modal-head detail-title"><div><p class="eyebrow">CHARACTER ROOM</p><h2>' + escapeHtml(character.name) + '</h2><p class="muted-copy">' + escapeHtml(character.note || "このキャラクターの資料と会話") + '</p></div><button class="icon-button" id="detail-close" aria-label="閉じる">×</button></div>' +
    '<div class="detail-tabs"><button class="detail-tab active" data-detail-tab="profile">資料・人格プロフィール</button><button class="detail-tab" data-detail-tab="chat">会話する</button></div>' +
    '<section id="detail-profile" class="detail-panel">' +
      '<div class="detail-section"><div class="section-title-row"><h3>登録資料（' + docs.length + '件）</h3><label class="secondary-button file-button">資料を追加<input id="detail-file" type="file" accept=".txt,.md,.json,.csv,text/plain,application/json,text/markdown" multiple hidden></label></div>' +
      '<div id="detail-docs" class="detail-docs">' + (docs.length ? docs.map(d => '<div class="detail-doc-row"><span>▤ ' + escapeHtml(d.name) + ' <small>' + (d.text || "").length.toLocaleString("ja-JP") + '文字</small></span><button class="text-button" data-delete-doc="' + escapeHtml(d.id) + '">削除</button></div>').join("") : '<p class="muted-copy">まだ資料がありません。まずセリフ集を追加してください。</p>') + '</div>' +
      '<p class="form-note">現在はTXT・MD・JSON・CSV形式のテキスト資料に対応しています。画像・動画の解析は今後追加します。</p></div>' +
      '<div class="detail-section"><div class="section-title-row"><h3>AI人格分析</h3><button class="primary-button" id="analyze-character">' + (character.analysis ? "再分析する" : "資料から人格を分析する") + '</button></div>' +
      '<p id="analysis-status" class="muted-copy">' + (character.analysis ? "分析済みです。資料を追加した後は再分析してください。" : "セリフ集から性格・価値観・口調・反応傾向を抽出します。") + '</p>' +
      '<div id="analysis-result" class="analysis-result">' + renderAnalysis(character.analysis) + '</div>' +
      '<label class="field-label" for="analysis-editor">分析プロフィールの編集（JSON）</label><textarea id="analysis-editor" class="text-input analysis-editor" spellcheck="false">' + escapeHtml(character.analysis ? JSON.stringify(character.analysis, null, 2) : "{}") + '</textarea>' +
      '<button class="secondary-button" id="save-analysis">編集内容を保存</button>' +
      '<p class="form-note">資料から確認できる特徴とAIの推測を分けて表示します。事実と異なる部分はここで修正できます。</p></div>' +
      '<div class="detail-section memory-section"><h3>長期記憶</h3><p class="muted-copy">' + escapeHtml(character.memorySummary || "会話を重ねると、会話の要点や継続中の話題を自動で整理します。") + '</p></div>' +
      '<div class="detail-actions"><button class="secondary-button danger-button" id="delete-character">このキャラクターと関連データを削除</button></div>' +
    '</section>' +
    '<section id="detail-chat" class="detail-panel chat-panel" hidden>' +
      '<div id="chat-log" class="chat-log"></div><div id="chat-status" class="chat-status" aria-live="polite"></div>' +
      '<form id="chat-form" class="chat-form"><textarea id="chat-input" class="text-input" rows="2" maxlength="4000" placeholder="メッセージを入力…" required></textarea><button class="primary-button" id="chat-send" type="submit">送信</button></form>' +
      '<p class="form-note">送信したメッセージと、関連度の高い資料の一部がAIサービスへ送られます。会話履歴と長期記憶はこの端末に保存されます。</p>' +
    '</section>';
  renderMessages(messages);
  const detailDialog = $("#detail-dialog");
  if (!detailDialog.open) detailDialog.showModal();
  $("#detail-close").onclick = () => $("#detail-dialog").close();
  document.querySelectorAll("[data-detail-tab]").forEach(button => button.onclick = () => switchDetailTab(button.dataset.detailTab));
  $("#analyze-character").onclick = () => analyzeCharacter(characterId);
  $("#save-analysis").onclick = () => saveAnalysis(characterId);
  $("#delete-character").onclick = async () => {
    if (!confirm("このキャラクター、資料、会話履歴をすべて削除しますか？この操作は元に戻せません。")) return;
    for (const d of docs) await deleteRecord("documents", d.id);
    for (const m of messages) await deleteRecord("messages", m.id);
    await deleteRecord("characters", characterId);
    $("#detail-dialog").close();
    await renderCharacters();
    toast("キャラクターと関連データを削除しました");
  };
  $("#detail-file").onchange = async event => {
    const files = Array.from(event.target.files || []);
    await addDocuments(characterId, files);
    event.target.value = "";
    openCharacter(characterId);
  };
  $("#chat-form").onsubmit = event => sendMessage(event, characterId);
}
async function addDocuments(characterId, files) {
  if (!files.length) return;
  for (const file of files) {
    const name = file.name.toLowerCase();
    if (!/\.(txt|md|json|csv)$/.test(name)) { toast(file.name + " は未対応の形式です"); continue; }
    if (file.size > 5 * 1024 * 1024) { toast(file.name + " は5MBを超えています"); continue; }
    const text = await file.text();
    await saveRecord("documents", { id: id(), characterId: characterId, name: file.name, type: file.type || "text/plain", size: file.size, text: text, addedAt: new Date().toISOString() });
  }
  toast("資料を追加しました");
}
async function sendMessage(event, characterId) {
  event.preventDefault();
  const input = $("#chat-input");
  const send = $("#chat-send");
  const status = $("#chat-status");
  const content = input.value.trim();
  if (!content || send.disabled) return;
  send.disabled = true;
  input.disabled = true;
  status.textContent = "資料を検索して返答を作成しています…";
  const now = new Date().toISOString();
  const userMessage = { id: id(), characterId: characterId, role: "user", content: content, createdAt: now };
  await saveRecord("messages", userMessage);
  input.value = "";
  const current = (await allMessages()).filter(m => m.characterId === characterId).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  renderMessages(current);
  try {
    const values = await Promise.all([allCharacters(), allDocuments()]);
    const character = values[0].find(c => c.id === characterId);
    if (!character) throw new Error("キャラクターが見つかりません。");
    const sources = await retrieveSources(characterId, content);
    const history = current.slice(0, -1).slice(-14).map(m => ({ role: m.role, content: m.content }));
    const payload = await callAi("/api/chat", {
      characterName: character.name,
      note: character.note || "",
      analysis: character.analysis || {},
      memory: character.memorySummary || "",
      history: history,
      message: content,
      sources: sources
    });
    if (!payload.reply) throw new Error("AIから返答を受け取れませんでした。");
    const answer = { id: id(), characterId: characterId, role: "assistant", content: payload.reply, sources: sources.map(s => ({ name: s.name })), createdAt: new Date().toISOString() };
    await saveRecord("messages", answer);
    const updated = (await allMessages()).filter(m => m.characterId === characterId).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    renderMessages(updated);
    status.textContent = "";
    await maybeUpdateMemory(character, updated);
  } catch (error) {
    // Roll back unanswered turns and restore the draft for a clean retry.
    try {
      await deleteRecord("messages", userMessage.id);
      const remaining = (await allMessages()).filter(m => m.characterId === characterId)
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      renderMessages(remaining);
    } catch (storageError) {
      console.error("Failed to roll back unanswered message", storageError);
    }
    input.value = content;
    status.textContent = error.message || "返答に失敗しました。入力内容は復元されています。";
    toast(status.textContent);
  } finally {
    send.disabled = false;
    input.disabled = false;
    input.focus();
  }
}
async function maybeUpdateMemory(character, messages) {
  const userCount = messages.filter(m => m.role === "user").length;
  const summarizedCount = Number(character.memoryMessageCount || 0);
  if (!userCount || userCount - summarizedCount < 8) return;
  const status = $("#chat-status");
  if (status) status.textContent = "会話の長期記憶を整理しています…";
  try {
    const payload = await callAi("/api/memory", {
      characterName: character.name,
      previousMemory: character.memorySummary || "",
      history: messages.slice(-20).map(m => ({ role: m.role, content: m.content }))
    });
    if (payload.memory) {
      character.memorySummary = payload.memory;
      character.memoryMessageCount = userCount;
      character.memoryUpdatedAt = new Date().toISOString();
      await saveRecord("characters", character);
    }
    if (status) status.textContent = "長期記憶を更新しました";
  } catch (error) {
    if (status) status.textContent = "会話は保存済みです。記憶の自動整理は次回に再試行します。";
  }
}
async function createCharacter(event) {
  event.preventDefault();
  const name = $("#character-name").value.trim();
  if (!name) return;
  const button = $("#character-form button[type=submit]");
  button.disabled = true;
  try {
    const character = { id: id(), name: name, note: $("#character-note").value.trim(), createdAt: new Date().toISOString(), analysis: null, memorySummary: "" };
    await saveRecord("characters", character);
    await addDocuments(character.id, stagedFiles);
    $("#character-dialog").close();
    $("#character-form").reset();
    stagedFiles = [];
    $("#selected-files").textContent = "";
    await renderCharacters();
    toast("キャラクターを作成しました");
    openCharacter(character.id);
  } catch (error) { toast(error.message || "キャラクターを作成できませんでした"); }
  finally { button.disabled = false; }
}
async function exportBackup() {
  const payload = {
    format: "character-room-backup",
    version: 2,
    exportedAt: new Date().toISOString(),
    characters: await allCharacters(),
    documents: await allDocuments(),
    messages: await allMessages()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "character-room-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("バックアップを書き出しました");
}
async function importBackup(file) {
  const payload = JSON.parse(await file.text());
  if (payload.format !== "character-room-backup" || !Array.isArray(payload.characters) || !Array.isArray(payload.documents)) throw new Error("このバックアップ形式には対応していません");
  for (const c of payload.characters) await saveRecord("characters", c);
  for (const d of payload.documents) await saveRecord("documents", d);
  for (const m of (Array.isArray(payload.messages) ? payload.messages : [])) await saveRecord("messages", m);
  await renderCharacters();
  toast("バックアップを復元しました");
}
async function testAiConnection() {
  const button = $("#test-ai");
  const status = $("#ai-status");
  button.disabled = true;
  status.textContent = "接続を確認しています…";
  try {
    const result = await callAi("/api/health", {});
    status.textContent = result.ok
      ? "接続できました。AI分析・会話を利用できます。"
      : (result.error || "WorkerにAIモデル名またはAPIキーが設定されていません。");
    toast(status.textContent);
  } catch (error) {
    status.textContent = error.message;
    toast(error.message);
  } finally { button.disabled = false; }
}

document.addEventListener("click", async event => {
  const nav = event.target.closest("[data-view]");
  if (nav) showView(nav.dataset.view);
  const card = event.target.closest("[data-open]");
  if (card) openCharacter(card.dataset.open);
  const del = event.target.closest("[data-delete-doc]");
  if (del) {
    await deleteRecord("documents", del.dataset.deleteDoc);
    if (activeCharacterId) openCharacter(activeCharacterId);
    else renderLibrary();
    toast("資料を削除しました");
  }
});
$("#new-character").onclick = $("#empty-add").onclick = () => $("#character-dialog").showModal();
$("#close-dialog").onclick = $("#cancel-dialog").onclick = () => $("#character-dialog").close();
$("#source-files").onchange = event => {
  stagedFiles = Array.from(event.target.files || []);
  $("#selected-files").textContent = stagedFiles.map(f => f.name).join("、") || "";
};
$("#character-form").addEventListener("submit", createCharacter);
$("#export-data").onclick = exportBackup;
$("#test-ai").onclick = testAiConnection;
const endpointInput = $("#ai-endpoint");
const tokenInput = $("#ai-token");
endpointInput.value = localStorage.getItem("cr-ai-endpoint") || "";
tokenInput.value = localStorage.getItem("cr-ai-token") || "";
$("#save-ai-config").onclick = () => {
  localStorage.setItem("cr-ai-endpoint", endpointInput.value.trim().replace(/\/$/, ""));
  localStorage.setItem("cr-ai-token", tokenInput.value.trim());
  toast("AI接続設定をこの端末に保存しました");
};
$("#import-data").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try { await importBackup(file); } catch (error) { toast(error.message || "復元に失敗しました"); }
  event.target.value = "";
};
try {
  db = await openDatabase();
  await renderCharacters();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
} catch (error) {
  console.error(error);
  toast("端末内データベースを開けませんでした。ブラウザ設定を確認してください。");
}
