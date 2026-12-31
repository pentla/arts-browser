import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { Browser } from '../src/browser.mjs';

const browser = new Browser().loadHTML(readFileSync('fixtures/dom-counter.html', 'utf8'));
mkdirSync('dist', { recursive: true });
writeFileSync('dist/counter-before.svg', browser.toSVG());
const button = browser.render().hitRegions[0];
for (let i = 0; i < 3; i++) browser.clickAt(button.x + 5, button.y + 5);
writeFileSync('dist/counter-after.svg', browser.toSVG());
console.log('Own HTML parser → own DOM → own JavaScript → layout → SVG');
console.log(`Three coordinate clicks: count=${browser.document.getElementById('count').textContent}`);
console.log('Output: dist/counter-before.svg, dist/counter-after.svg');
