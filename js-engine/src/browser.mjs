import { TaskQueue } from './task-queue.mjs';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installDOMBridge } from './dom-bridge.mjs';
import { BrowserEvent } from './dom.mjs';
import { parseHTML } from './html.mjs';
import { JavaScriptRuntime } from './javascript.mjs';
import { layout, toSVG, hitTest } from './render.mjs';

// Trusted local fixtures only. The native DOM bridge is not a hardened sandbox.
export class Browser {
  constructor({clockStart=0}={}) { this.clockStart=clockStart; this.document = null; this.runtime = null; this.messages = []; }
  loadFile(filename, {root = dirname(resolve(filename))} = {}) {
    const allowedRoot = realpathSync(root);
    const readLocal = url => {
      const parsed = new URL(url);
      if (parsed.protocol !== 'file:') throw new Error('Only local file scripts are supported');
      const filename = realpathSync(fileURLToPath(parsed));
      const path = relative(allowedRoot,filename);
      if (path === '..' || path.startsWith('../') || isAbsolute(path)) throw new Error('Script is outside the local resource root');
      return readFileSync(filename,'utf8');
    };
    const url = pathToFileURL(realpathSync(filename)).href;
    const images=new Map();
    const loadImage=src=>{
      const target=new URL(src,url).href;if(images.has(target))return images.get(target);
      if(!new URL(target).pathname.toLowerCase().endsWith('.svg'))throw new Error('Only local SVG images are implemented');
      const source=readLocal(target),viewBox=/viewBox=["']([^"']+)["']/i.exec(source)?.[1].trim().split(/[ ,]+/).map(Number);
      const width=Number(/\bwidth=["']([0-9.]+)/i.exec(source)?.[1] ?? viewBox?.[2] ?? 300);
      const height=Number(/\bheight=["']([0-9.]+)/i.exec(source)?.[1] ?? viewBox?.[3] ?? 150);
      if(!(width>0 && height>0))throw new Error('Invalid SVG dimensions');
      const image={href:'data:image/svg+xml;base64,'+Buffer.from(source).toString('base64'),width,height};images.set(target,image);return image;
    };
    return this.loadHTML(readLocal(url), {url,loadScript:readLocal,loadImage});
  }
  loadHTML(source, {url = 'about:blank', loadScript = null, loadImage = null} = {}) {
    this.messages = []; this.loadImage=loadImage;
    this.document = parseHTML(source);
    this.document.URL = url; this.document.documentURI = url; this.document.currentScript = null;
    const console = Object.fromEntries(['log', 'warn', 'error'].map(level => [level, (...args) => this.messages.push({ level, text: args.map(String).join(' ') })]));
    let tasks;
    this.runtime = new JavaScriptRuntime({document:this.document,console},{clock:()=>tasks?.now ?? this.clockStart});
    tasks=this.tasks=new TaskQueue(this.runtime,{now:this.clockStart});
    tasks.install();
    installDOMBridge(this.runtime);
    this.document.defaultView = this.runtime.globalObject;
    let inline = 0;
    for (const script of this.document.querySelectorAll('script')) {
      const type = script.getAttribute('type');
      if (type && !['text/javascript', 'application/javascript'].includes(type)) throw new Error(`Unsupported script type: ${type}`);
      if (script.hasAttribute('async') || script.hasAttribute('defer')) throw new Error('Async/defer scripts are not implemented');
      this.document.currentScript = script;
      try {
        if (script.hasAttribute('src')) {
          if (typeof loadScript !== 'function') throw new Error('External scripts require a local resource loader');
          const target = new URL(script.getAttribute('src'),url).href;
          const code = loadScript(target);
          if (typeof code !== 'string') throw new TypeError('Script loader must synchronously return source text');
          this.evaluate(code,{filename:target});
        } else this.evaluate(script.textContent,{filename:`${url}#inline-${++inline}`});
      } finally { this.document.currentScript = null; }
    }
    this.document.readyState = 'interactive';
    this.document.dispatchEvent(new BrowserEvent('DOMContentLoaded', { bubbles: true }));
    this.document.readyState = 'complete';
    return this;
  }
  render(options={}) { return layout(this.document, {...options,loadImage:options.loadImage ?? this.loadImage}); }
  toSVG(options) { return toSVG(this.render(options)); }
  clickAt(x, y, options) {
    const element = hitTest(this.render(options), x, y);
    if (!element) return false;
    this.runtime.remaining = this.runtime.maxSteps;
    try { element.click(); this.tasks.checkpoint(); } catch (error) { throw this.runtime.normalizeException(error); }
    return true;
  }
  evaluate(source, options) {
    if (!this.runtime) throw new Error('Load a document first');
    const result=this.runtime.run(source, options);
    this.tasks.checkpoint();
    return result;
  }
  flushTasks(options) {
    this.runtime.remaining=this.runtime.maxSteps;
    try{return this.tasks.flush(options);}catch(error){throw this.runtime.normalizeException(error);}
  }
  click(selector) {
    const element = this.document?.querySelector(selector);
    if (!element) throw new Error(`No element: ${selector}`);
    this.runtime.remaining = this.runtime.maxSteps;
    try { element.click(); this.tasks.checkpoint(); } catch (error) { throw this.runtime.normalizeException(error); }
  }
}
