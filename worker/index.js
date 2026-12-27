const corsHeaders = (origin, env) => {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  const permitted = allowed.includes(origin) ? origin : "null";
  return {
    "Access-Control-Allow-Origin": permitted,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin"
  };
};
const json = (data, status, headers) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers }
});
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (new URL(request.url).pathname !== "/api/analyze" || request.method !== "POST") return json({ error: "Not found" }, 404, cors);
    if (!env.APP_ACCESS_TOKEN || request.headers.get("Authorization") !== `Bearer ${env.APP_ACCESS_TOKEN}`) return json({ error: "アクセスが許可されていません" }, 401, cors);
    if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL) return json({ error: "WorkerのAI設定が不足しています" }, 503, cors);
    if (origin && cors["Access-Control-Allow-Origin"] === "null") return json({ error: "このサイトからの接続は許可されていません" }, 403, cors);
    try {
      const body = await request.json();
      const characterName = String(body.characterName || "").slice(0, 100);
      const note = String(body.note || "").slice(0, 2000);
      const sourceText = String(body.sourceText || "").slice(0, 70000);
      if (!characterName || !sourceText.trim()) return json({ error: "キャラクター名と資料本文が必要です" }, 400, cors);
      const prompt = `あなたはキャラクター資料の分析者です。資料に書かれている事実と、そこからの推定を区別してください。資料にない設定を事実として作らないでください。回答は日本語のJSONオブジェクトのみ。次のキーを必ず含めてください: personality（性格）, values（価値観・信念）, emotional_style（感情表現）, relationship_style（対人距離）, response_patterns（反応傾向）, speech_style（話し方）, pronouns（一人称・二人称）, catchphrases（口癖・特徴的表現）, roleplay_guidance（会話再現の指針）, uncertainties（資料不足・推定事項）。各値は短い文章または文字列配列。根拠のない情報は不明とし、uncertaintiesに理由を書くこと。引用の羅列ではなく、会話で再現するための特徴を抽出してください。\nキャラクター名: ${characterName}\n利用者メモ: ${note}\n資料:\n${sourceText}`;
      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: env.OPENAI_MODEL,
          temperature: 0.3,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "あなたは慎重で正確なキャラクター分析AIです。資料の根拠を超えて断定しません。" },
            { role: "user", content: prompt }
          ]
        })
      });
      const result = await upstream.json();
      if (!upstream.ok) return json({ error: result.error?.message || "OpenAI APIエラー" }, upstream.status, cors);
      const raw = result.choices?.[0]?.message?.content;
      if (!raw) return json({ error: "AIから分析結果を取得できませんでした" }, 502, cors);
      let analysis;
      try { analysis = JSON.parse(raw); } catch { return json({ error: "AIの分析結果をJSONとして読み取れませんでした" }, 502, cors); }
      return json({ analysis }, 200, cors);
    } catch (error) {
      return json({ error: error.message || "サーバー内部エラー" }, 500, cors);
    }
  }
};
