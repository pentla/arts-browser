# Official Create React App reference

Source: https://github.com/facebook/create-react-app/tree/6254386531d263688ccfa542d0e628fbc0de0b28/packages/cra-template/template/src

The official MIT template and logo are pinned by commit and SHA-256 in manifest.json. LICENSE is retained. App.jsx is the upstream App.js byte-for-byte, stored with a JSX extension to distinguish reference JSX from executable engine JavaScript.

scripts/cra-fixture.mjs expresses the same React tree using React.createElement for the current owned interpreter, which has no JSX/module compiler. The official CSS and logo are unchanged. The Chrome reference and actual use that same adapted tree and assets. Animation is disabled by reduced-motion reference settings and the current static renderer.

Chrome is used for the independent reference and for rasterizing the already-generated actual SVG. It does not execute/layout the actual engine's page. Differences are retained in dist/cra/history with an engine code fingerprint.
