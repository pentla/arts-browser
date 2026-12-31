# 自作RegExpの受入記録

自作正規表現実装の現在地。ECMAScript全仕様への準拠、Reactのmount成功を意味しない。

| 受入項目 | 実装 | 検証 |
|---|---|---|
| pattern parser・評価器 | src/regexp-engine.mjsのUTF-16 parserと反復backtracking bytecode VM | test/regexp-engine.test.mjs: class/range/escape、capture/noncapture、alternation、greedy/lazy/count、anchor/boundary、capture復元、長い反復 |
| literal・constructor・exec/test | src/javascript.mjsのliteral評価とsrc/regexp-builtins.mjsのowned object/private slot | test/javascript-regexp.test.mjs、test/javascript-regexp-builtins.test.mjs: fresh identity、copy、brand、owned capture配列、getter/変換順序 |
| flags・lastIndex | g/i/m/s/y、g/yの成功/失敗時更新、ToLength、readonly判定 | 上記builtinsテストとengineテスト: sticky開始、失敗reset、non-global変換副作用、zero-length時非自動advance |
| String・symbol protocol | src/regexp-string.mjsのmatch/search/replace/split、custom exec/hook、owned species constructor選択 | test/javascript-regexp-string.test.mjs、replace/splitテスト: raw引数、callback、capture substitution、limit、空match、search復元、clone |
| ページ統合 | fixtures/regexp-report.html | test/regexp-integration.test.mjs: 4入力状態、10座標クリック、DOM identity・描画命令、共有regexのlastIndex、reload |
| リソース上限 | compile/match・protocol反復でruntime.tickを使用 | 指数backtracking・infinite exec・巨大capture等がcatch不能なExecutionLimitで終了 |
| 実物React再診断 | 固定18.2.0 fixtureを自作実行系で処理 | npm run diagnose:react: ReactはRegExp初期化を通り、1785行69列のMap未定義へ進行。ReactDOM単独診断はReact未供給で停止 |

検証時、host RegExpはテスト内の独立oracleとしてだけ使用する。ページpatternの構築・matching・String protocolにhost RegExpを使わない。ホストの文字列部分取得・文字コード・case変換・literal indexOfなどの基礎操作は使用する。

## 境界

u/v/d flags、lookaround、backreference、named group、legacy octal/brace互換は明示拒否。named groupsの置換テストはcustom execが返すgroupsを扱うもので、patternのnamed group対応ではない。Unicode-aware空match前進もcustom protocol向けであり、u/v patternの評価対応ではない。

nesting/captureは各128まで。pattern検証はliteral評価時であり、parse時early errorとは異なる。一般のsubclass/newTarget・cross-runtime slot共有・legacy compile API・matchAll/replaceAllは未対応。任意native objectへの汎用bridgeは対象外。

## 再現

`npm run check`、`npm run test:core`、`npm run demo`、`npm run diagnose:react`を実行する。診断のexit 0は診断ファイル生成成功を表し、React実行成功ではない。最初の未対応箇所はdist/react-diagnostic.jsonに保存する。
