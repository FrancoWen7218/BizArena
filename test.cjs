"use strict";
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const html=fs.readFileSync(__dirname+"/index.html","utf8");
const scripts=Array.from(html.matchAll(/<script(?: id="engine")?>([\s\S]*?)<\/script>/g),m=>m[1]);
assert.equal(scripts.length,2);
const G=vm.runInNewContext(scripts[0]+"\nGame"),json=JSON.stringify;
const same=(x,y)=>assert.equal(json(x),json(y));
const initial=G.start(20261225),view=G.open(initial,"normal"),order={price:[600,900,750],qty:[7,5,2]};
let count=0;
function test(name,f){f();console.log("PASS",++count,name)}
function run(seed,ai=true){
 let a=G.start(seed),b=G.start(seed);
 for(let d=1;d<=30;d++){
 const shock=d===4?"hot":d===8?"delay":"normal";
 const x=G.decision(G.open(a,shock),ai);
 [a,b]=G.pair(a,b,shock,x)
 }
 return [a,b]
}
test("同种子同决策复现，不同种子改变需求",()=>{
 same(run(99),run(99));assert.notEqual(json(run(99)[0].history[0].demand),json(run(100)[0].history[0].demand));
 assert.equal(view.seed,undefined);assert.equal(view.demand,undefined);assert.equal(view.history.length,0)
});
test("当日扣款、次日收货、连续延迟与高温",()=>{
 let a=G.settle(initial,"normal",order),r=a.history[0];
 assert.equal(r.bill,5400);assert.equal(a.cash,60000-5400+r.sales-6000);same(a.way,order.qty);
 same(r.demand,G.settle(initial,"normal",{...order,qty:[0,0,0]}).history[0].demand);
 same(G.open(a,"delay").on,a.on);assert.equal(G.open(a,"hot").weather,"高温");
 a=G.settle(a,"delay",order);same(a.way,[14,10,4]);
 while(G.open(a,"normal").delay)a=G.settle(a,"normal",order);
 const next=G.open(a,"normal");same(next.on,a.on.map((n,i)=>n+a.way[i]));same(next.way,[0,0,0]);
 const sunny=Array.from({length:100},(_,i)=>G.start(i+1)).find(s=>G.open(s,"normal").weather==="晴天");
 const demand=(shock,x)=>G.settle(sunny,shock,x).history[0].demand[0];
 assert.ok(demand("hot",order)>demand("normal",order));assert.ok(demand("normal",order)>demand("normal",{...order,price:[950,900,750]}))
});
test("非法价格、数量、预算、种子、冲击和 JSON 被拒绝",()=>{
 for(const n of [0,-1,"1",NaN,1.5,1e9])assert.throws(()=>G.start(n));
 for(const n of [-1,61,NaN,Infinity,1.5,"3",null,true])assert.throws(()=>G.validate(view,{...order,qty:[n,2,3]}));
 for(const n of [349,951,350.01,"600",NaN,Infinity])assert.throws(()=>G.validate(view,{...order,price:[n,900,750]}));
 for(const x of [null,[],{...order,qty:[1,2]},{...order,qty:[60,60,60]},{...order,price:[600,900,750,800]},{...order,other:1}])assert.throws(()=>G.validate(view,x));
 for(const s of ['<script>alert(1)</script>','{"price":[600,900,750],"qty":[1,2,3],"qty":[0,0,0]}','{"__proto__":{},"qty":[0,0,0]}','null','1'.repeat(2049)])assert.throws(()=>G.parse(view,s));
 same(G.parse(view,json(order)),order);assert.throws(()=>G.open(initial,"x"));assert.throws(()=>G.restore({version:1,seed:1,actions:[{}]}))
});
test("(s,S) 等号、在途抵扣与预算限制",()=>{
 const v={...view,on:[10,12,0],way:[4,0,10]};
 same(G.decision(v,false).qty,[24,0,0]);same(G.decision({...v,cash:650},false).qty,[2,0,0]);
 same(G.decision({...v,cash:-1},true).qty,[0,0,0]);
 assert.equal(G.settle({...initial,cash:0,on:[0,0,0]},"normal",{...order,qty:[0,0,0]}).cash,-6000)
});
test("学习历史数据，候选价格随现货改变",()=>{
 const h={price:order.price,factor:[1,1,1],demand:[35,12,10]};
 assert.equal(G.plan({...view,history:[h]}).details[0].mean,20);
 assert.ok(G.plan({...view,on:[1,1,1]}).price[0]>G.plan({...view,on:[99,99,99]}).price[0])
});
test("100 个种子 × 双店 × 30 天账务、库存守恒及同场对照",()=>{
 for(let seed=1;seed<=100;seed++){
 const [a,b]=run(seed);
 for(const z of [a,b]){
 let prev=G.start(seed),total=0,miss=0;
 for(const h of z.history){
 const costs=[300,500,400],dot=(x,y)=>x.reduce((s,n,i)=>s+n*y[i],0);
 assert.equal(h.bill,dot(costs,h.qty));assert.equal(h.sales,dot(h.price,h.sold));assert.equal(h.cogs,dot(costs,h.sold));
 assert.equal(h.cash,prev.cash-h.bill+h.sales-6000);assert.equal(h.profit,h.sales-h.cogs-6000);
 assert.equal(h.assets,h.cash+dot(costs,h.on)+dot(costs,h.way));assert.equal(h.assets,prev.assets+h.profit);
 assert.ok(Number.isSafeInteger(h.assets));assert.ok(h.bill<=Math.max(prev.cash,0));
 for(let i=0;i<3;i++){
 assert.equal(h.sold[i],Math.min(h.opening[i],h.demand[i]));assert.equal(h.on[i]+h.way[i],prev.on[i]+prev.way[i]+h.qty[i]-h.sold[i]);
 assert.ok(h.on[i]>=0&&h.way[i]>=0)
 }
 total+=h.profit;miss+=h.miss;prev=h
 }
 assert.equal(z.day,31);assert.equal(z.profit,total);assert.equal(z.miss,miss);assert.throws(()=>G.settle(z,"normal",order))
 }
 same(a.history.map(h=>[h.factor,h.delay]),b.history.map(h=>[h.factor,h.delay]))
 }
 const [a,b]=run(12,false);same(a,b)
});
test("期末在途计价，按动作恢复双店",()=>{
 const [a,b]=run(20261225),data={version:1,seed:a.seed,actions:a.history.map(({shock,price,qty})=>({shock,price,qty}))};
 same(G.restore(JSON.parse(json(data))),[a,b]);
 const last=G.restore({...data,actions:data.actions.slice(0,29)})[0],z=G.settle(last,"delay",order);
 assert.ok(G.value(z.way)>0);assert.equal(z.assets,z.cash+G.value(z.on)+G.value(z.way));
 console.log("示例（第4天高温、第8天延迟，金额分）",json([a,b].map(({assets,profit,miss})=>({assets,profit,miss}))))
});
// 仅模拟页面所需接口，不模拟浏览器排版。
function page(store){
 const nodes={},timers=[];
 function collect(markup){
 for(const [,id] of markup.matchAll(/\bid=["']([\w-]+)["']/g)){
 nodes[id]={value:id==="shock"?"normal":"",dataset:{},style:{},focus(){},select(){this.selected=true},showModal(){this.open=true},close(){this.open=false},
 set innerHTML(s){this.markup=s;collect(s)},get innerHTML(){return this.markup}}
 }
 }
 collect(html.split("<script")[0]);
 const ctx=vm.createContext({Blob:class{constructor(parts){nodes.output=JSON.parse(parts[0])}},URL:{createObjectURL:()=>"blob:mock",revokeObjectURL(){}},document:{body:{append(){}},createElement:()=>({click(){nodes.filename=this.download},remove(){}}),getElementById:id=>{assert.ok(nodes[id],id);return nodes[id]},querySelectorAll:()=>[]},localStorage:store,setTimeout:f=>timers.push(f)});
 scripts.forEach(s=>vm.runInContext(s,ctx));
 return {n:nodes,get:s=>vm.runInContext(s,ctx),tick:()=>timers.splice(0).forEach(f=>f())}
}
test("页面交互：预填、拒绝注入、接管、双击保护、恢复、回放、跑完与重开",()=>{
 let raw;const storage={getItem:()=>raw,setItem:(k,s)=>raw=s};
 const {n,get,tick}=page(storage);
 assert.match(n.art.innerHTML,/<svg/);assert.doesNotMatch(n.art.innerHTML,/NaN|undefined/);
 n.auto.onclick();n.shock.value="hot";n.shock.onchange();n.why.onclick();n.apply.onclick();
 n.ani.onclick();n.copy.onclick();assert.ok(n.prompt.selected);assert.match(n.copy.textContent,/手动复制/);assert.ok(!n.prompt.value.includes('"seed"'));n.answer.value="<img onerror=alert(1)>";n.prefill.onclick();assert.ok(n.error.textContent);
 n.answer.value=json(order);n.prefill.onclick();assert.equal(get("a.day"),1);assert.equal(n.q0.value,7);
 n.q0.value="-1";n.goods.oninput();assert.ok(n.go.disabled);n.q0.value="7";n.goods.oninput();assert.equal(get("mode"),"manual");
 n.go.onclick();n.go.onclick();assert.equal(get("a.day"),2);tick();assert.equal(page(storage).get("a.day"),2);
 n.ledger.onclick();assert.match(n.body.innerHTML,/已售成本/);n.close.onclick();n.fast.onclick();n.run.onclick();tick();assert.equal(get("a.day"),31);n.review.onclick();n.close.onclick();n.export.onclick();assert.match(n.filename,/D30.json/);same(G.restore(n.output)[0].history,n.output.shop);same(G.restore(n.output)[1].history,n.output.baseline);
 n.reset.onclick();n.newseed.value="7";n.restart.onclick();assert.equal(get("a.seed"),7);assert.equal(get("a.day"),1)
});
test("存储不可用及损坏存档降级",()=>{
 const {n,get}=page();n.go.onclick();assert.equal(get("a.day"),2);assert.match(n.save.textContent,/仅本次/);
 assert.equal(page({getItem:()=>"{bad"}).get("a.day"),1)
});
console.log("全部通过",count);
