# Create React App 初期画面の視覚受入

基準と自作側はfixtures/vendor/create-react-appの固定公式MIT template/CSS/logoを共有する。commitは6254386531d263688ccfa542d0e628fbc0de0b28。JSXは同じReact treeのcreateElementに置換し、実物React/ReactDOM 18.2.0でDOMを生成する。

- 基準: 独立一時Chrome profile、800×600、device scale 1、reduced motion、image/font ready後のcapture。
- actual: src/browser.mjsによる自作DOM/JS/CSS/layout → SVG。Chromeは完成済みSVGのPNG化だけに使用する。
- 比較: ImageMagick MAE、header/logo/p/linkのlayout box差、目視。PNG/source基準や閾値は改善の都合で変更していない。

| 段階 | normalized MAE | 最大box差 |
|---|---|---|
| 初回（ロゴ/中央配置不足） | 0.803585 | ロゴ欠落 |
| image/viewport/flex対応後 | 0.00605108 | 15.4925px |
| native font advances/kerning/line metrics対応後 | 0.000279796 | 0.01253045px |

同一codeHash b02ee7bd9575fa5b2d34c067aac775f2f5102c5cbf09f660279feb1dfc215056で2回合格（stablePasses=2）。暫定条件MAE≤0.02、主要box差≤8pxを満たし、公開版core258件（開発ループ専用3件を除外）・React counter/list操作・reload・shared mount診断も成功した。

`npm run compare:cra`で再現。dist/cra/comparison.pngは左が基準、右が自作。actual.png/actual.svg/diff.png/comparison.json、history/とhistory.jsonlに画像・数値・指紋を保存する。初回画像はhistory導入前のため最初の数値のみ履歴に残る。

## フォント計測の範囲

scripts/font-metrics.swiftはmacOS CoreTextから文字advance/kerning/ascent/descent/leadingだけを取得する。page DOM/CSS/座標/基準画像は入力しない。system-ui/Menlo/Courier/Arial、印字ASCII、12〜48pxの複数サイズをsrc/font-metrics.jsonへ保存。src/text-metrics.mjsがfamily fallback、pair kerning、サイズ補間/近似を行い、自作layoutが行とboxを決定する。actualの実行時にSwift/Chromeへpage layoutを問い合わせない。

font outlinesは含まない。必要なら`swift -module-cache-path /tmp/arts-swift-cache scripts/font-metrics.swift src/font-metrics.json`でcacheを再生成できる。OS font versionが変わると比較値も変わり得る。ASCII以外、未知font、複雑なshaping、weight/variable font全機能はfallback/初期対応であり、一般の文字組版の完全互換ではない。

## 境界

reduced-motionでの初期静止画受入であり、logo animation/HMR/modulesの実装を意味しない。flexは基本row/column/center、CSS calcは単純加減、画像はlocal SVG、DOM/JSも既存subset。一般のブラウザ互換を主張しない。基準の画像やboxをactualに直接貼り込む補正は行っていない。

比較画像の例はassets/cra-comparison.png。生成画像・比較履歴はGitへ含めず、再現コマンドで生成する。
