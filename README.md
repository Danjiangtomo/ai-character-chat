# Character Room

資料をもとにAIキャラクターの人格を分析し、会話できるようにするプライベートアプリです。

## 現在の初期実装
- キャラクターの登録・一覧・削除
- TXT / MD / JSON / CSV資料の読み込み
- IndexedDBによるブラウザ端末内保存
- 資料ライブラリ
- JSON形式のバックアップ・復元
- GitHub ActionsによるGitHub Pages自動デプロイ設定

## 公開
GitHub Pagesの設定で **Build and deployment → Source → GitHub Actions** を選択してください。mainブランチへのpush後、ActionsのDeploy workflowが成功すると公開されます。

## 次の開発項目
1. 資料の解析・検索基盤
2. キャラクター人格分析（根拠と推定を分けて保存）
3. 分析結果の編集
4. 安全なサーバー経由のAI API接続
5. キャラクター会話・会話履歴・長期記憶

## データとプライバシー
初期版ではキャラクター情報と読み込んだ資料をブラウザのIndexedDBに保存します。ブラウザデータの消去や端末故障に備え、定期的にバックアップを作成してください。AI機能を有効にする際は、送信されるデータの範囲を画面上で明示します。

## 技術方針
静的Webアプリを基本とし、ローカルファーストで設計します。AI APIキーをブラウザ側に置かず、Workers等のサーバー側で保護する構成を予定しています。

## AI人格分析（試験実装）
- キャラクター詳細画面から登録資料をAIに送信して人格プロフィールを生成
- 分析結果はIndexedDBに保存し、再分析で更新
- AI接続先URLとアクセス用パスワードは利用者のブラウザ内に保存
- OpenAI APIキーはブラウザに置かず、Cloudflare WorkerのSecretに設定

### Cloudflare Workerの準備
1. `worker/index.js` をCloudflare Workersにデプロイ
2. Workerの環境変数 `OPENAI_MODEL` に利用可能なAPIモデル名を設定
3. WorkerのSecretに `OPENAI_API_KEY` と `APP_ACCESS_TOKEN` を登録
4. アプリの「設定・バックアップ」にWorker URLと同じ `APP_ACCESS_TOKEN` を入力
5. WorkerのCORS許可オリジンをGitHub PagesのURLに設定

※OpenAI APIの利用料金が発生します。APIキーをブラウザに直接保存しないでください。Worker URLを公開する場合は、アクセス制限・利用量監視を必ず設定してください。
