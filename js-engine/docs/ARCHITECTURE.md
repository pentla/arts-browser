# JavaScript版エンジンの構成

既存のRust版とは独立した実験用実装。HTML解析、DOM、JavaScriptの字句/構文解析・環境・評価、CSS初期cascade/layout、event、task queueをJavaScriptで実装し、SVGとして描画する。

## 実行経路

`Browser.loadFile` → local HTML/parser → 同一owned globalのscript実行 → React/ReactDOMによるDOM更新 → `Browser.flushTasks` → 自作layout → SVG。

- `src/javascript.mjs`: lexer/Pratt parser/interpreter、宣言環境・closure・例外・source frame・fatal step budget。page codeをhost eval/Function/node:vmへ渡さない。
- `src/values.mjs`と各builtins: owned descriptor/prototype/array/function、Object/primitive/Symbol/Map/Set/RegExp、変換規則とiterator。DOM callback接続には薄いhost function wrapperを使うが、本体は自作interpreterが評価する。
- `src/dom.mjs` / `dom-bridge.mjs`: 自作tree、attribute、event、clone、初期form/focusとowned値の明示bridge。任意native objectを汎用DOMとして公開しない。
- `src/browser.mjs`: file root内のscript/SVG読み込み、script順序/currentScript/readyState、owned window/global propertyとvar/function連動。realpathでroot外・symlink脱出を拒否する。
- `src/task-queue.mjs`: 決定的な仮想timer/microtask/clock。host timerへpage schedulingを委譲せず、flush時に進める。
- `src/style.mjs` / `css.mjs` / `render.mjs`: inline declaration、初期selector/cascade/inherit、block/inline/基本flex/box、local SVG image、font/color/text、hit regionsとSVG commands。
- `src/text-metrics.mjs` / `font-metrics.json`: macOS CoreTextの汎用ASCII advance/kerning/line数値cache。font outlineやpage座標ではなく、line/box配置は自作。再生成用Swift sourceをscriptsに含む。

Node.jsはfile IO、文字列/数値/時計等のprimitiveとCLIに使用する。Chromeは視覚比較の独立基準と、生成済みactual SVGのPNG化だけに使う。

## 検証

実物React/ReactDOM 18.2.0 UMDを無改変でvendor保存し、license/source/hashを保持する。counter 0→10、key付きlist追加/削除/並べ替え、条件表示、10座標操作、DOM identity、reloadを確認する。CRA初期画面は固定templateを同等createElementへ変換し、公式CSS/logoを共有して比較する。

- [React受入](REACT_ACCEPTANCE.md)
- [CRA視覚受入・再現条件](CRA_VISUAL.md)
- [RegExp subset](REGEXP.md)

公開版coreは258件。開発端末専用のautomation/loopとその3テストを公開対象から除いている。

## 現在の境界

CLI/SVGのtrusted local fixture向け。GUI/network browsing/JSX compiler/modules/async/defer/Promise、完全なHTML5・ECMAScript・CSS・WebIDLは未対応。sloppy implicit globalやWindowProxy等にも制限がある。

CSSは基本selector/specificity/important/inherit、viewport単位と単純calc、block/inline・row/column flex centerまで。grow/shrink/wrap・animation・完全なline shapingは未対応。local imageはSVG。native font cacheはASCII/normal weight/対象fontの初期対応で、未知Unicode/font等はfallbackとなる。

DOMはinput/textarea/checkbox/focus等の初期subset。select/form submission、frame navigation、live collection、AbortSignal等は未対応。Map/Setは線形record/tombstoneでWeakMap/WeakSet等なし。Dateはnowのみ。RegExp未対応部分は専用文書へ。

host functionやnative bridgeがあるため、敵対的コードを隔離するsandboxではない。全Reactアプリや一般のbrowser互換性を保証しない。
