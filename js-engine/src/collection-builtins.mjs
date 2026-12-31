import { createObject, defineData, defineProperty, getData, isOwned } from './values.mjs';

// Ordered records and tombstones implement Map/Set semantics. Host Map/Set
// collection algorithms are not used for page collections.
export function installCollections(runtime) {
  for (const kind of ['Map','Set']) {
    const map = kind === 'Map', slots = new WeakMap();
    const prototype = createObject(runtime.objectPrototype);
    const stateOf = value => {
      const state = slots.get(value);
      if (!state) throw new TypeError(`Expected ${kind} receiver`);
      return state;
    };
    const find = (state, key) => {
      for (const entry of state.entries) {
        runtime.tick();
        if (entry.alive && (entry.key === key || Number.isNaN(entry.key) && Number.isNaN(key))) return entry;
      }
      return undefined;
    };
    const construct = args => {
      const object = createObject(prototype);
      slots.set(object, {entries:[],size:0});
      if (args[0] != null) {
        const adder = getData(object, map ? 'set' : 'add');
        if (typeof adder !== 'function') throw new TypeError('Collection adder is not callable');
        runtime.forEachIterable(args[0], value => {
          if (map) {
            if (!isOwned(value)) throw new TypeError('Map entry must be an owned object');
            const key = getData(value,'0'), item = getData(value,'1');
            Reflect.apply(adder,object,[key,item]);
          } else Reflect.apply(adder,object,[value]);
        });
      }
      return object;
    };
    const constructor = runtime.builtin(kind, () => { throw new TypeError(`${kind} requires new`); }, {construct,length:0});
    defineData(constructor,'prototype',prototype,{writable:false,enumerable:false,configurable:false});
    defineData(prototype,'constructor',constructor,{enumerable:false});
    defineData(prototype,runtime.wellKnownSymbols.toStringTag,kind,{writable:false,enumerable:false});
    defineProperty(constructor,runtime.wellKnownSymbols.species,{get:runtime.builtin('get [Symbol.species]', receiver => receiver),enumerable:false,configurable:true});
    defineProperty(prototype,'size',{get:runtime.builtin('get size', receiver => stateOf(receiver).size),enumerable:false,configurable:true});
    runtime.environment.declare(kind,constructor);
    const methods = {};
    const method = (name,length,callback) => {
      const fn = runtime.builtin(name,callback,{length});
      defineData(prototype,name,fn,{enumerable:false}); methods[name]=fn;
    };
    method(map ? 'set' : 'add',map ? 2 : 1,(receiver,args) => {
      const state=stateOf(receiver), key=args[0] === 0 ? 0 : args[0], value=map ? args[1] : key;
      const entry=find(state,key);
      if (entry) entry.value=value;
      else { state.entries.push({key,value,alive:true});state.size++; }
      return receiver;
    });
    if (map) method('get',1,(receiver,args) => find(stateOf(receiver),args[0])?.value);
    method('has',1,(receiver,args) => find(stateOf(receiver),args[0]) !== undefined);
    method('delete',1,(receiver,args) => {
      const state=stateOf(receiver),entry=find(state,args[0]);
      if (!entry) return false;
      entry.alive=false; state.size--; return true;
    });
    method('clear',0,receiver => {
      const state=stateOf(receiver);
      for (const entry of state.entries) { runtime.tick(); entry.alive=false; }
      state.size=0; return undefined;
    });
    method('forEach',1,(receiver,args) => {
      const state=stateOf(receiver),callback=args[0];
      if (typeof callback !== 'function') throw new TypeError('Collection callback is not callable');
      for (let index=0;index<state.entries.length;index++) {
        runtime.tick();const entry=state.entries[index];
        if (entry.alive) Reflect.apply(callback,args[1],[entry.value,entry.key,receiver]);
      }
      return undefined;
    });
    for (const name of map ? ['keys','values','entries'] : ['values','entries']) method(name,0,receiver => {
      const state=stateOf(receiver);let index=0,done=false;
      return runtime.createIterator(`${kind} Iterator`, () => {
        if (!done) while (index<state.entries.length) {
          runtime.tick();const entry=state.entries[index++];
          if (entry.alive) return runtime.iteratorResult(name === 'entries' ? runtime.arrayFrom([entry.key,entry.value]) : name === 'keys' ? entry.key : entry.value,false);
        }
        done=true;return runtime.iteratorResult(undefined,true);
      });
    });
    if (!map) defineData(prototype,'keys',methods.values,{enumerable:false});
    defineData(prototype,runtime.wellKnownSymbols.iterator,map ? methods.entries : methods.values,{enumerable:false});
  }
}
