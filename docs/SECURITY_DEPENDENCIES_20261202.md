# 2026-12-02 開発依存の脆弱性対応

12/2の再検査で全依存に2パッケージの新しい警告、本番依存は0件。開発用であることだけで安全とは扱わず、以下の最小修正版へ更新した。

| パッケージ | 経路/旧版 | 修正版 | 調査結果 |
| --- | --- | --- | --- |
| cross-spawn | eslint 9.39.5 → 7.0.6 | 7.1.0 | Critical。Windowsのbatch起動で未信頼引数からコマンド注入。通常lintの確認済み呼出しは環境情報等で、顧客入力が渡る経路は見つからない。開発端末/CIの予防更新が必要 |
| minimatch | typescript-estree 8.71.0 → override 11.0.1 | 11.0.8 | Highの長いglobのコンパイル負荷とModerateのescape誤一致。現在のallowDefaultProject指定/escape呼出しからの到達は見つからない。両方を塞ぐ最小の同一メジャー修正版へ |

根拠：[cross-spawn公式GHSA](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)、[minimatchコンパイル負荷](https://github.com/advisories/GHSA-cf2h-pxjq-68xw)、[minimatch escape](https://github.com/advisories/GHSA-c859-jr93-m5j4)。公式npm registryで7.1.0/11.0.8とNode対応条件を確認。現行Node24で使用可能。

変更は既存のtypescript-estree配下minimatch overrideの更新とcross-spawn固定の追加。lockfileで変わった実パッケージは2件だけ。npmがWindows上で消した無関係な@emnapi/core/runtimeの他OS用ロック情報は元の値/順序で保持し、Linux配置への影響を避けた。npm install --ignore-scriptsで反映し、force更新は使っていない。業務コード/DB/権限/認証設定はこの更新で変更していない。

検証：更新後のnpm auditとnpm audit --omit=devはいずれも0件、型/lint/最適化ビルド成功。業務ソース6ddc9b2の全579件/55未実行、ポイント19件、隔離HTTPS50項目と公開59項目は直前に成功している。依存更新ではlint/ビルド経路を再確認し、業務コード不変を公開選別ファイルのハッシュで照合してから同じ試運転Previewへ再配置する。公開後の読み取り結果は次の記録で追記する。

これは検査時点で把握した脆弱性への対応であり、未知の問題が存在しない保証ではない。実iPhone/Android・実営業・バックアップの隔離復元・本運用のMFA再ONは従来の未完了項目を維持。

### 公開後の確認（2026-12-02）

業務ファイルのハッシュを確認済み6ddc9b2と比較し、公開選別230ファイルの差分がpackage.json/package-lock.jsonの2件だけであることを確認。065c0b8のPreview dpl_CZR6e2Kam4fkbyGTGDmy4iBogiMu を固定URLへ反映。公開入口59項目、既存STAFFの業務5画面と日報拒否、OWNERの7画面読み取り、MFA登録情報不変・JSエラー0を再確認した。DBの追加変更はない。更新後の全依存/本番依存auditは0。既存579件/ポイント19件/ブラウザ50項目の業務コードと同一で、依存変更に関係する型/lint/ローカルとVercelのビルドを再確認した。
