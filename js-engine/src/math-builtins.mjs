import { createObject, defineData } from './values.mjs';

// Numeric primitives use host arithmetic, while object/prototype dispatch and
// page argument coercion remain owned. Never expose the host Math object.
export function installMath(runtime, random) {
  if (typeof random !== 'function') throw new TypeError('Random provider must be callable');
  const object = createObject(runtime.objectPrototype);
  for (const name of ['E','LN10','LN2','LOG10E','LOG2E','PI','SQRT1_2','SQRT2']) defineData(object,name,Math[name],{writable:false,enumerable:false,configurable:false});
  const names = ['abs','acos','acosh','asin','asinh','atan','atanh','atan2','cbrt','ceil','clz32','cos','cosh','exp','expm1','floor','fround','hypot','imul','log','log10','log1p','log2','max','min','pow','round','sign','sin','sinh','sqrt','tan','tanh','trunc'];
  for (const name of names) {
    const variadic = ['max','min','hypot'].includes(name);
    const length = ['atan2','hypot','imul','max','min','pow'].includes(name) ? 2 : 1;
    const operation = Math[name];
    defineData(object,name,runtime.builtin(name,(_receiver,args) => {
      const numbers=[];
      for(let index=0;index<(variadic ? args.length : length);index++) {runtime.tick();numbers.push(runtime.toNumber(args[index]));}
      return operation(...numbers);
    },{length}),{enumerable:false});
  }
  defineData(object,'random',runtime.builtin('random',() => {
    const value=random();
    if(typeof value!=='number' || !Number.isFinite(value) || value<0 || value>=1) throw new TypeError('Random provider must return a number in [0,1)');
    return value;
  }),{enumerable:false});
  defineData(object,runtime.wellKnownSymbols.toStringTag,'Math',{writable:false,enumerable:false});
  runtime.environment.declare('Math',object);
}
