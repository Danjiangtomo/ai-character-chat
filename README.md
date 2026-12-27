# Character Room

好きなキャラクターの資料を読み込み、人格分析・資料検索・会話を行うローカルファーストのWebアプリです。

## 現在実装している機能

- キャラクターの作成・削除
- TXT / MD / JSON / CSV形式のセリフ集・設定資料の読み込み
- 資料・キャラクター情報・会話履歴・長期記憶をIndexedDBに保存
- 資料本文から人格プロフィールをAI分析
- 分析結果の「資料から確認できた特徴」と「AIの推測」の区別
- 分析プロフィールをJSON形式で編集・保存
- 質問に関連する資料の段落を端末内で検索し、上位の抜粋だけを会話時にAIへ送信
- 人格プロフィール・関連資料・直近の会話・長期記憶を使ったキャラクター会話
- 8回以上のユーザー発言が蓄積した段階で会話の長期記憶を自動整理
- キャラクター・資料・会話・長期記憶を含むJSONバックアップと復元
- AIキーはCloudflare Worker側に置き、ブラウザにはOpenAI APIキーを保存しない構成

## 公開URL

GitHub Pages: https://danjiangtomo.github.io/ai-character-chat/

mainブランチへのpush後、GitHub Actionsが構文検査を行い、成功するとGitHub Pagesへデプロイします。

## AIサーバー（Cloudflare Workers）の設定

このアプリは静的Webアプリなので、OpenAI APIキーをブラウザに置きません。AI処理はCloudflare Workerを経由します。

1. Cloudflare DashboardでWorkers & Pagesを開き、新しいWorkerを作成します。
2. リポジトリの `worker/index.js` の内容をWorkerのコードとして登録してデプロイします。
3. WorkerのSettings → Variables and Secretsで、次を登録します。

| 種類 | 名前 | 内容 |
|---|---|---|
| Secret | `OPENAI_API_KEY` | OpenAI APIキー |
| Secret | `APP_ACCESS_TOKEN` | 十分に長く推測されにくい専用パスワード |
| Variable | `OPENAI_MODEL` | OpenAI APIで利用可能なモデル名 |
| Variable | `ALLOWED_ORIGINS` | `https://danjiangtomo.github.io` |

4. Workerを再デプロイし、WorkerのURLを控えます。
5. アプリを開き、「設定・バックアップ」のAIサーバー欄にWorker URLと、上記の `APP_ACCESS_TOKEN` を入力して保存します。
6. 「接続テスト」を押して接続状態を確認します。

WorkerのURLには `/api` を付けず、WorkerのベースURLを入力してください。アプリはその後ろに `/api/analyze`、`/api/chat` などを付けて通信します。

Cloudflareのレート制限機能を設定できる場合は、Workerの利用回数も制限してください。アクセス用パスワードはこのアプリを使う本人だけが管理し、公開場所やGitHubのコードに書かないでください。

## データとプライバシー

- キャラクター、資料、会話履歴、長期記憶は利用者のブラウザ内のIndexedDBに保存されます。アプリ運営側のデータベースには保存しません。
- ブラウザのデータ削除、端末故障、ブラウザの容量管理などでローカルデータが消える可能性があるため、定期的にバックアップしてください。
- 人格分析では登録資料の先頭から最大90,000文字をAIサーバーへ送信します。
- 会話時は、利用者のメッセージ、分析プロフィール、長期記憶、直近の会話、およびローカル検索で関連度が高い資料抜粋（最大6件）をAIサーバーへ送信します。
- 長期記憶の更新時には、以前の記憶と直近の会話をAIサーバーへ送信します。
- Workerを経由しても、AI処理のために送信したデータは外部AIサービスで処理されます。送信前に資料内容を確認し、個人情報など不要な情報を含めないでください。
- OpenAI APIの利用料金が発生します。ChatGPTの月額プランとは別です。
- この初期版にはユーザー登録・複数端末同期はありません。データは登録したブラウザ・端末ごとに独立しています。

## 現時点の制限・次の開発段階

- 資料入力はテキスト形式のみです。画像・動画・音声・PDF解析は未実装です。
- 画像・動画からの外見・表情・動作分析は未実装です。
- 2Dアバター・3Dモデル表示や音声会話は未実装です。
- 大量の資料を扱う場合の高度な分割分析・検索インデックスは、今後改善します。
- 会話履歴の自動要約は現在、一定数の発言ごとに直近の会話を整理する初期方式です。重要な事実を必ず保持できる保証はないため、バックアップを推奨します。

## 開発方針

優先順位は、(1)テキスト資料の理解、(2)人格の一貫した会話、(3)長期記憶と資料検索の精度改善、(4)画像・動画の理解、(5)2D・3D表示です。Supabaseなどのクラウドデータベースは初期構成では使用しません。

## Workerの自動デプロイ

Workerのコードは `worker/index.js` で管理し、GitHub ActionsからCloudflareへ自動デプロイします。

初回のみ、GitHubリポジトリの Settings → Secrets and variables → Actions → New repository secret に次の2つを登録してください。

- `CLOUDFLARE_API_TOKEN`: Cloudflareで作成した、対象アカウントのWorkers Scripts編集権限を持つAPIトークン
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflareダッシュボードに表示されるアカウントID

登録後、Actionsの「Deploy Character Room Worker」を手動実行するか、`worker/`、`wrangler.toml`、デプロイworkflowの変更をmainへpushすると自動デプロイされます。APIトークンはGitHub Secretにだけ保存し、チャット・ソースコード・通常の環境変数には書かないでください。

Worker側には別途、CloudflareのSettings → Variables and Secretsで次を設定します。

- Secret `OPENAI_API_KEY`
- Secret `APP_ACCESS_TOKEN`
- Variable `OPENAI_MODEL`

`ALLOWED_ORIGINS` は `wrangler.toml` で設定済みです。OpenAI APIキーの利用にはChatGPTの月額プランとは別の料金が発生します。利用開始前に保護者と費用・利用条件を確認してください。
