# React compatibility fixtures

These are unmodified **18.2.0 UMD development** distributions, pinned for reproducible local compatibility work. This is a deliberate baseline, not a claim that 18.2.0 is the latest React release or a production recommendation.

The [official legacy CDN documentation](https://legacy.reactjs.org/docs/cdn-links.html) identifies the React/ReactDOM UMD distribution paths and explains how to pin a specific version. The [official v18.2.0 license](https://github.com/facebook/react/blob/v18.2.0/LICENSE) is MIT. Both package license files are retained here verbatim. `manifest.json` records the exact URLs, byte lengths and SHA-256 digests of the downloaded files. Digests detect local changes relative to this acquisition; they are not an independently authenticated upstream signature.

No package installation or upstream script execution is needed to use these files. `npm run diagnose:react` verifies all bytes and invokes only the project's own tokenizer/parser/interpreter. It writes `dist/react-diagnostic.json`. Do not import/require these distributions into Node to claim engine compatibility.

Current validation: the complete React and ReactDOM distributions initialize in the owned runtime. Real useState counter/list fixtures mount, update through coordinate clicks, and reload. The shared diagnostic is `npm run diagnose:react:shared`; `demo:react` saves render artifacts. The isolated ReactDOM diagnostic intentionally lacks its React dependency and is not an app mount test.
