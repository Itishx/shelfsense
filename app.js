// ShelfSense demo engine. Everything runs in the browser on simulated data.
// Model 1: hourly demand forecast = item base rate x day-of-week factor x hour-of-day curve,
//          with the base rate learned by exponential smoothing over 60 days of history.
// Model 2: phantom stock = Poisson test. P(zero sales in last h hours | expected λ) = e^-λ.
// Model 3: stock-out risk = days of cover vs supplier lead time + safety stock.

const STORES = ["Arima-24 Andheri", "Arima-24 Koramangala", "Arima-24 Saket"];
const ITEMS = [
  ["Amul Toned Milk 500ml",32,"Dairy",1],["Amul Butter 100g",58,"Dairy",2],["Mother Dairy Curd 400g",45,"Dairy",1],["Eggs (6)",48,"Dairy",1],
  ["Britannia Bread",40,"Bakery",1],["Brown Bread",50,"Bakery",1],["Aashirvaad Atta 5kg",265,"Staples",3],["India Gate Basmati 1kg",145,"Staples",3],
  ["Tata Salt 1kg",28,"Staples",4],["Fortune Sunflower Oil 1L",155,"Staples",3],["Toor Dal 1kg",160,"Staples",3],["Sugar 1kg",48,"Staples",3],
  ["Maggi Noodles 4-pack",56,"Snacks",2],["Lay's Classic 52g",20,"Snacks",2],["Parle-G 250g",25,"Snacks",3],["Kurkure 90g",20,"Snacks",2],
  ["Coca-Cola 750ml",40,"Drinks",2],["Bisleri 1L",20,"Drinks",2],["Tropicana Orange 1L",120,"Drinks",3],["Red Label Tea 250g",140,"Drinks",4],
  ["Nescafé Classic 50g",175,"Drinks",4],["Onion 1kg",40,"Produce",1],["Tomato 1kg",36,"Produce",1],["Potato 1kg",30,"Produce",1],
  ["Banana (dozen)",60,"Produce",1],["Apple Shimla 1kg",180,"Produce",2],["Coriander bunch",10,"Produce",1],["Surf Excel 1kg",135,"Home",4],
  ["Vim Bar",20,"Home",4],["Harpic 500ml",99,"Home",4],["Colgate 200g",110,"Personal",4],["Dove Soap 3-pack",165,"Personal",4],
  ["Head & Shoulders 180ml",190,"Personal",4],["Whisper Ultra",185,"Personal",4],["Pampers M 20",399,"Baby",3],["Cerelac 300g",250,"Baby",3],
  ["Paneer 200g",90,"Dairy",1],["Dairy Milk 50g",50,"Snacks",3],["Kissan Ketchup 950g",130,"Staples",4],["Haldiram Bhujia 200g",55,"Snacks",3],
];
const HOUR = [0,0,0,0,0,0,0,.02,.05,.07,.07,.06,.06,.06,.05,.05,.06,.08,.1,.1,.08,.04,0,0]; // store open 7-22
const DOW = [1.25,.9,.88,.9,.95,1.1,1.3]; // Sun..Sat
const AISLE = {Dairy:"Aisle 1 (chiller)",Bakery:"Aisle 2",Staples:"Aisle 5",Snacks:"Aisle 7",Drinks:"Aisle 8",Produce:"Front produce",Home:"Aisle 10",Personal:"Aisle 11",Baby:"Aisle 12"};
const LEAD = {Dairy:1,Bakery:1,Produce:1,Staples:3,Snacks:2,Drinks:2,Home:4,Personal:4,Baby:3};

let seed = 7; const rnd = () => (seed = (seed*16807)%2147483647)/2147483647;
const pois = l => { let L=Math.exp(-l),k=0,p=1; do{k++;p*=rnd()}while(p>L); return k-1; };
const inr = n => "₹" + Math.round(n).toLocaleString("en-IN");

let S, store = 0, hour = 11, saved = 0, sel = null, doneSet = new Set();

function build(){
  S = STORES.map((_, si) => ITEMS.map(([name,price,cat,tier], ii) => {
    const base = (tier===1? 60 : tier===2? 30 : tier===3? 16 : 8) * (0.6 + rnd()*0.8) * (1 + si*0.1);
    const hist = []; let ew = base;
    for (let d=0; d<60; d++){ const q = pois(base*DOW[d%7]); hist.push(q); ew = 0.85*ew + 0.15*(q/DOW[d%7]); }
    const today = 3; // Wednesday
    const fc = ew*DOW[today];
    let stock = Math.round(fc*(LEAD[cat] + 1.5 + rnd()*3)) + 10;
    let kind = "ok";
    const r = rnd();
    if (r < 0.12) kind = "phantom";
    else if (r < 0.24) { kind = "runout"; stock = Math.max(3, Math.round(fc*LEAD[cat]*(0.3 + rnd()*0.5))); }
    const hourly = []; const exp = [];
    for (let h=0; h<24; h++){ exp.push(fc*HOUR[h]); }
    return { si, ii, name, price, cat, base:ew, fc, hist, stock, startStock:stock, kind, hourly, exp, lead:LEAD[cat], phantomFrom: 8 + Math.floor(rnd()*3) };
  }));
  hour = 11; saved = 0; doneSet = new Set();
  for (const st of S) for (const it of st) for (let h=0; h<hour; h++) sim(it, h);
}
function sim(it, h){
  let q = pois(it.exp[h]);
  if (it.kind==="phantom" && h >= it.phantomFrom) q = 0;   // not on shelf: nobody can buy it
  q = Math.min(q, it.stock); it.stock -= q; it.hourly[h] = q;
}
function analyse(it){
  let lam=0, sold=0, quiet=0;
  for (let h=hour-1; h>=7; h--){ if (it.hourly[h]>0) break; lam += it.exp[h]; quiet++; }
  for (let h=0; h<hour; h++) sold += it.hourly[h];
  const pZero = Math.exp(-lam);
  const restOfDay = it.exp.slice(hour).reduce((a,b)=>a+b,0);
  const cover = it.stock / it.fc;
  const need = it.fc*(it.lead + 1) ; // lead time + 1 day safety
  const out = { it, quiet, lam, pZero, sold, restOfDay, cover, type:"ok", risk:0 };
  if (it.stock>0 && quiet>=2 && pZero < 0.02) {
    out.type="phantom"; out.risk = Math.min(it.stock, restOfDay)*it.price;
    out.conf = 1-pZero;
  } else if (cover < it.lead + 0.5) {
    out.type="runout"; out.order = Math.ceil(need - it.stock);
    out.risk = Math.max(0, it.fc*it.lead - it.stock)*it.price;
    out.conf = Math.min(.99, 0.6 + (it.lead - cover)/it.lead*0.4);
  }
  return out;
}
function render(){
  const all = S[store].map(analyse);
  const alerts = all.filter(a=>a.type!=="ok").sort((a,b)=>b.risk-a.risk);
  document.getElementById("clock").textContent = `Wednesday · ${String(hour).padStart(2,"0")}:00`;
  const open = alerts.filter(a=>!doneSet.has(key(a.it)));
  k1.textContent = inr(open.reduce((s,a)=>s+a.risk,0));
  k2.textContent = open.filter(a=>a.type==="phantom").length;
  k3.textContent = open.filter(a=>a.type==="runout").length;
  k4.textContent = inr(saved);
  const box = document.getElementById("alerts");
  box.innerHTML = alerts.length ? "" : `<p style="color:var(--soft)">All shelves look healthy right now.</p>`;
  for (const a of alerts){
    const d = document.createElement("div"); const done = doneSet.has(key(a.it));
    d.className = "alert" + (done?" done":"");
    const ph = a.type==="phantom";
    d.innerHTML = `<div><span class="pill ${ph?"ph":"so"}">${ph?"Phantom stock":"Running out"}</span> <span class="t">${a.it.name}</span></div>
      <div class="r num">${inr(a.risk)}</div>
      <div class="w">${ph ? `System shows ${a.it.stock} in stock, but zero sold for ${a.quiet} hours. Normally ~${a.lam.toFixed(1)} would have sold. Chance this is luck: ${(a.pZero*100).toFixed(2)}%.`
                          : `${a.it.stock} left, ${a.cover.toFixed(1)} days of cover. Supplier takes ${a.it.lead} day${a.it.lead>1?"s":""}.`}</div>
      <div class="do">→ ${ph ? `Check ${AISLE[a.it.cat]} and the back room. Likely misplaced or not refilled.` : `Reorder ${a.order} units today.`}
        <button class="btn" style="padding:4px 10px;font-size:12px;margin-left:6px" data-k="${key(a.it)}">${done?"Done ✓":"Mark done"}</button></div>`;
    d.onclick = e => { if (e.target.dataset.k){ e.stopPropagation(); if(!done){doneSet.add(e.target.dataset.k); saved += a.risk; if(ph){a.it.kind="fixed";} else {a.it.stock += a.order;} } render(); return; } sel = a.it; detail(); };
    box.appendChild(d);
  }
  if (!sel || sel.si!==store) sel = (alerts[0]||all[0]).it;
  detail();
}
const key = it => it.si+"-"+it.ii;
function detail(){
  const a = analyse(sel), it = sel;
  pname.textContent = it.name;
  pstatus.innerHTML = a.type==="phantom" ? `<span class="ph">Phantom stock · ${(a.conf*100).toFixed(1)}% sure</span>` : a.type==="runout" ? `<span class="so">Will run out · reorder ${a.order}</span>` : `<span class="ok">Healthy</span>`;
  const W=520,H=230,P=24, maxQ = Math.max(...it.exp, ...it.hourly.filter(x=>x!=null), 1)*1.2, maxS = it.startStock*1.1||1;
  const x = h => P + (h-7)/(22-7)*(W-2*P), yq = v => H-P - v/maxQ*(H-2*P), ys = v => H-P - v/maxS*(H-2*P);
  let fcP="", acP="", stP="", s=it.startStock;
  for (let h=7; h<=22; h++){ fcP += `${h===7?"M":"L"}${x(h)},${yq(it.exp[h])} `; }
  for (let h=7; h<hour; h++){ acP += `${h===7?"M":"L"}${x(h)},${yq(it.hourly[h])} `; }
  stP = `M${x(7)},${ys(s)} `; for (let h=7; h<hour; h++){ s -= it.hourly[h]||0; stP += `L${x(h+1)},${ys(s)} `; }
  let ticks=""; for (let h=8; h<=22; h+=2) ticks += `<text x="${x(h)}" y="${H-6}" font-size="10" fill="var(--faint)" text-anchor="middle">${h}:00</text>`;
  chart.innerHTML = `<line x1="${P}" x2="${W-P}" y1="${H-P}" y2="${H-P}" stroke="var(--line)"/>
    <line x1="${x(hour)}" x2="${x(hour)}" y1="${P}" y2="${H-P}" stroke="var(--line2)" stroke-dasharray="3 3"/>
    <path d="${stP}" fill="none" stroke="var(--red)" stroke-width="1.5" opacity=".7"/>
    <path d="${fcP}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-dasharray="5 4"/>
    <path d="${acP}" fill="none" stroke="var(--ink)" stroke-width="2.2"/>${ticks}`;
  facts.innerHTML = `<div><span>Forecast today</span>${it.fc.toFixed(0)} units</div><div><span>Sold so far</span>${a.sold} units</div>
    <div><span>On system</span>${it.stock} units</div><div><span>Days of cover</span>${a.cover.toFixed(1)} (lead ${it.lead}d)</div>
    <div><span>Location</span>${AISLE[it.cat]}</div><div><span>Price</span>${inr(it.price)}</div>`;
}
function ask(q){
  q = q.toLowerCase(); const all = S[store].map(analyse);
  const hit = all.find(a => a.it.name.toLowerCase().split(/[\s(]/).some(w => w.length>3 && q.includes(w)));
  if (hit){
    sel = hit.it; detail(); const a = hit;
    if (a.type==="phantom") return `${a.it.name}: the system says ${a.it.stock} are in stock, but nothing has sold for ${a.quiet} hours. On a normal Wednesday about ${a.lam.toFixed(1)} would have sold by now, so there is only a ${(a.pZero*100).toFixed(2)}% chance this is bad luck.\n\nMost likely it is still in the back room or put on the wrong shelf. Send someone to ${AISLE[a.it.cat]} now. Leaving it costs about ${inr(a.risk)} today.`;
    if (a.type==="runout") return `${a.it.name} is really running low: ${a.it.stock} left, about ${a.it.fc.toFixed(0)} sell a day, so it lasts ${a.cover.toFixed(1)} days. Delivery takes ${a.it.lead} day${a.it.lead>1?"s":""}.\n\nReorder ${a.order} units today to cover the lead time plus one safe day.`;
    return `${a.it.name} looks healthy. ${a.sold} sold so far against a forecast of ${a.it.fc.toFixed(0)} for the day, and ${a.cover.toFixed(1)} days of cover.`;
  }
  const al = all.filter(a=>a.type!=="ok").sort((a,b)=>b.risk-a.risk);
  if (/reorder|order|buy/.test(q)){ const r = al.filter(a=>a.type==="runout"); return r.length ? "Reorder today:\n" + r.map(a=>`• ${a.it.name}: ${a.order} units`).join("\n") : "Nothing needs reordering right now."; }
  if (/phantom|missing|shelf|empty/.test(q)){ const r = al.filter(a=>a.type==="phantom"); return r.length ? "Probably missing from the shelf:\n" + r.map(a=>`• ${a.it.name}: check ${AISLE[a.it.cat]}`).join("\n") : "No phantom stock right now."; }
  return al.length ? `The top 3 things to do now at ${STORES[store]}:\n` + al.slice(0,3).map(a=>`• ${a.it.name}: ${a.type==="phantom"?"check the shelf":"reorder "+a.order}, ${inr(a.risk)} at stake`).join("\n") : "All clear right now.";
}
const sel_ = document.getElementById("store");
STORES.forEach((s,i)=> sel_.add(new Option(s,i)));
sel_.onchange = () => { store = +sel_.value; sel = null; render(); };
document.getElementById("tick").onclick = () => { if (hour>=22) return; for (const st of S) for (const it of st) sim(it, hour); hour++; render(); };
document.getElementById("reset").onclick = () => { seed = Math.floor(Math.random()*1e6)+1; build(); sel=null; render(); };
document.getElementById("askf").onsubmit = e => { e.preventDefault(); ans.textContent = ask(q.value); };
build(); render();
