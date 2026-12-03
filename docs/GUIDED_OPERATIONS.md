# 営業操作の画面分割

2026-12-03：1画面で1つの操作を進める構成へ変更。

## 営業の流れ

ログイン → 未営業なら営業開始 → 営業ホーム → 受付／卓／来店中・退店 → 営業終了の確認 → 終了完了。

営業開始はボタンで確定する。ログインやページ表示だけでは開始しない。営業中のログインは営業ホームへ進む。開始日と今日の日付が異なっても自動終了・新営業への変更はしない。

| 用途 | URL | 次の操作 |
| --- | --- | --- |
| 営業ホーム | /admin | 主な操作4つだけを表示 |
| 営業開始 | /admin/business-days/start | 開始できたら営業ホーム |
| 受付の方法 | /admin/reception | 登録済み／新規／QR／スタッフを選択 |
| 登録済みの受付 | /admin/reception/search | 検索して来店受付、受付済み表示 |
| 新規登録・受付 | /admin/reception/new | 名前入力、重複確認、完了表示 |
| 勤務参加・私用来店 | /admin/reception/staff | 既存の勤務／私用受付 |
| 来店中・退店 | /admin/visits | 一覧から退店する人を選択 |
| 退店の確定 | /admin/visits/[visitId] | 確定して退店完了画面へ |
| 退店完了 | /admin/visits/complete/[visitId] | 既存のポイント表示・記録を確認 |
| 卓一覧 | /admin/tables | 卓を選ぶ。入力・交代・設定フォームは並べない |
| 卓開始 | /admin/tables/start/[tableId] | 4人と席を選択、開始してその卓へ |
| 卓操作 | /admin/tables/session/[sessionId] | 順位入力／交代／履歴／終了の入口 |
| 交代・席替え | /admin/tables/session/[sessionId]/change | 保存してその卓へ |
| 卓終了 | /admin/tables/session/[sessionId]/end | 確認して全員を待機へ戻し、一覧へ |
| 営業終了 | /admin/business-days/close | 残る卓・退店を処理し、実績を確認して終了 |
| 終了完了 | /admin/business-days/complete | 履歴、OWNERの日報、次の営業への入口 |
| 営業履歴・料金 | /admin/business-days/history・settings | 日常操作とは別に表示 |
| 卓履歴・設定 | /admin/tables/history・settings | 日常操作とは別に表示 |

順位入力の「順位を保存」は、その卓の操作画面へ戻る。「保存して次の半荘へ」も残す。既存の結果詳細・訂正・点数系集計は保持する。

## 保持する処理と権限

- DB、Prismaスキーマ、migration、計算処理の変更なし。データ初期化や名簿の作り直しはしない。
- 営業開始時の当日シフト自動待機、勤務／私用の区別、スタッフの自動ポイント除外を保持。
- 各ページでサーバー認証と店舗の絞り込みを行う。他店舗の卓・来店IDは404。
- 卓設定・料金設定はOWNER／MANAGER。給与付き日報・CSVはOWNER。営業操作の権限は既存のまま。
- 保存後の遷移はサーバーが組み立てた固定の内部URLだけを使う。保存エラーは入力画面に表示し、成功した場合に次へ進む。
- 従来の営業・来店URLも残す。来店一覧の古いq付きURLは検索画面として扱い、既存のリンクを保つ。
- 顧客スマホのQR認証・マイページの流れ、MFAの本運用前再有効化条件は変更しない。

## 検証

- 既存を含む609件成功・66件未実行。画面遷移・認可等の集中70件成功。
- 型・lint・本番ビルド成功、全依存npm auditの既知脆弱性0件。
- Chrome（ローカルの本番ビルド・隔離DB）33項目、WebKit（HTTPSの隔離Preview・同じソース）33項目成功。390pxで横はみ出しなし、JavaScriptエラー0。受付・卓開始・順位保存・席替え・卓終了・全員退店・営業終了を操作し、他店舗IDの404とSTAFFの設定拒否も確認した。
- ソース 2e86700caf1f41e572e958b1d905655b470fc089 を通常Previewへ反映。固定URL https://mahjong-wave-trial.vercel.app を更新し、HTTP101＋日報15＋シフト6＝122項目成功。deployment dpl_u2dJ9ZP3gz79uRm5ZDcM57ACpRB7。Vercel Productionへの配置ではない。
- 既存STAFFのログイン／業務5画面／設定と日報CSVの拒否、OWNERのログイン／10画面を読取確認。既存QRの設定・版とMFA情報は保持し、顧客・来店・対局・ポイントを書き込まない。MFAの試運転中の必須省略は保持。
- 実iPhone／Android、実営業、通信断を含む実機受入は未確認。
