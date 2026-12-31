import {ExecutionLimitError} from './errors.mjs';

// Deterministic browser task queue; never delegates page scheduling to host timers.
export class TaskQueue {
  constructor(runtime,{now=0}={}) {this.runtime=runtime;this.now=now;this.nextId=1;this.order=0;this.timers=new Map();this.microtasks=[];}
  install() {
    const runtime=this.runtime;
    const callback=value=>{if(typeof value!=='function')throw new TypeError('Timer callback must be callable; string callbacks are unsupported');return value;};
    for(const [name,interval] of [['setTimeout',false],['setInterval',true]]) runtime.environment.declare(name,runtime.builtin(name,(_receiver,args)=>{
      const fn=callback(args[0]),number=runtime.toNumber(args[1]);
      const delay=Number.isNaN(number) || number<0 ? 0 : Math.min(Math.trunc(number),2147483647);
      const id=this.nextId++;this.timers.set(id,{id,callback:fn,args:args.slice(2),time:this.now+delay,period:interval ? delay : null,order:this.order++});return id;
    },{length:1}));
    for(const name of ['clearTimeout','clearInterval']) runtime.environment.declare(name,runtime.builtin(name,(_receiver,args)=>{this.timers.delete(Math.trunc(runtime.toNumber(args[0])));},{length:0}));
    runtime.environment.declare('queueMicrotask',runtime.builtin('queueMicrotask',(_receiver,args)=>{this.microtasks.push(callback(args[0]));},{length:1}));
  }
  checkpoint() {
    while(this.microtasks.length){this.runtime.tick();Reflect.apply(this.microtasks.shift(),undefined,[]);}
  }
  nextTimer() {
    let next=null;
    for(const timer of this.timers.values()){this.runtime.tick();if(!next || timer.time<next.time || timer.time===next.time && timer.order<next.order)next=timer;}
    return next;
  }
  flush({maxTasks=1000,advance=true}={}) {
    if(!Number.isSafeInteger(maxTasks) || maxTasks<0)throw new TypeError('maxTasks must be a non-negative integer');
    let count=0;this.checkpoint();
    while(true){
      const timer=this.nextTimer();if(!timer || !advance && timer.time>this.now)return count;
      if(count++>=maxTasks)throw new ExecutionLimitError();
      this.now=Math.max(this.now,timer.time);
      if(timer.period===null)this.timers.delete(timer.id);
      try{Reflect.apply(timer.callback,this.runtime.globalObject,timer.args);}
      finally{if(timer.period!==null && this.timers.has(timer.id)){timer.time=this.now+timer.period;timer.order=this.order++;}}
      this.checkpoint();
    }
  }
}
