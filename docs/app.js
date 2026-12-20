'use strict';
const el = id => document.getElementById(id);
const {dates, paths, benchmark, horizons} = research;
const last = dates.length - 1, colors = ['#768396','#006650','#b3451d'];
const date = i => new Date(dates[i]+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const fmt = x => x === null ? '—' : x.toFixed(3).replace('-','−');
const sign = x => (x>0?'+':'')+fmt(x);
const sum = a => a.reduce((s,v)=>s+v,0);
const num = x => x.toLocaleString('en-US');
let left=0, right=last, metrics, curves, markerIndex, graph;
const years = [2019,2020,2021,2022,2023];
const presets = [['Full period',0,last],...years.map(year=>[String(year),
  dates.findIndex(d=>d.startsWith(year)),dates.findLastIndex(d=>d.startsWith(year))])];

function button(group,label,action) {
  const b=document.createElement('button');
  b.textContent=label;
  b.type='button';
  b.addEventListener('click',action);
  el(group).append(b);
}
for (const [label,a,b] of presets) button('presets',label,()=>select(a,b));
el('from').oninput=()=>select(+el('from').value,right);
el('to').oninput=()=>select(left,+el('to').value);
el('to').max=last;
function select(a,b) {
  if (b-a < 21 || a<0 || b>last) throw Error('Choose at least 21 daily steps.');
  left=a; right=b;
  el('from').max=b-21; el('to').min=a+21;
  el('from').value=a; el('to').value=b;
  el('fromText').textContent=date(a); el('toText').textContent=date(b);
  el('from').setAttribute('aria-valuetext',date(a)); el('to').setAttribute('aria-valuetext',date(b));
  el('period').textContent=num(b-a)+' trading days';
  [...el('presets').children].forEach((btn,i)=>btn.setAttribute('aria-pressed',String(a===presets[i][1] && b===presets[i][2])));
  metrics=paths.map(seed=>seed.map(path=>score(path,a,b)));
  const means=[0,1,2].map(k=>sum(metrics.map(s=>s[k].sharpe))/paths.length);
  const gaps=metrics.map(([,ann,mps])=>mps.sharpe-ann.sharpe);
  const diff=means[2]-means[1];
  const primary=a===0 && b===last;
  const high=gaps.filter(x=>x>1e-12).length,low=gaps.filter(x=>x< -1e-12).length;
  el('windowType').textContent=primary?'Original window':'Exploratory window';
  el('winner').textContent=Math.abs(diff)<1e-12?'The signals tie':(diff>0?'MPS':'ANN')+' leads by '+(Math.abs(diff)<.0005?'<0.001':fmt(Math.abs(diff)));
  el('detail').textContent='MPS had a higher Sharpe in '+high+' of 10 pairs. ANN led in '+low+'.';
  ['sb','sa','sm'].forEach((id,i)=>el(id).textContent=fmt(means[i]));
  el('seeds').innerHTML=gaps.map((v,i)=>{
    const name=v>1e-12?'MPS':v< -1e-12?'ANN':'Tie';
    const title='Seed '+i+' · '+name+' · MPS minus ANN '+sign(v);
    return '<span class="'+name.toLowerCase()+'" title="'+title+'" aria-label="'+title+'">'+i+'</span>';
  }).join('');
  el('rows').innerHTML=metrics.map((s,i)=>'<tr><th scope="row">'+i+'</th>'+s.map(m=>'<td>'+fmt(m.sharpe)+'</td>').join('')+'<td>'+sign(gaps[i])+'</td></tr>').join('');
  el('caution').textContent=primary?'The 95% interval crosses zero. Try 2019 to see the ranking flip.':'This slice reuses the same trained agents. A different date range can reverse the ranking.';
  curves=[0,1,2].map(k=>Array.from({length:b-a+1},(_,i)=>sum(paths.map(s=>s[k][a+i]/s[k][a]))*100/paths.length));
  draw();
}
function draw() {
  const svg=el('lines');
  const w=svg.clientWidth, h=svg.clientHeight;
  if (w<100) return;
  const leftEdge=47, end=w-10, top=19, bottom=h-32;
  const minimum=Math.min(...curves.flat()), maximum=Math.max(...curves.flat());
  const step=Math.max(1,Math.ceil((maximum-minimum)/4/5)*5);
  const lo=Math.floor(minimum/step)*step, hi=Math.max(lo+step,Math.ceil(maximum/step)*step);
  const x=i=>leftEdge+(end-leftEdge)*i/(right-left);
  const y=v=>bottom-(bottom-top)*(v-lo)/(hi-lo);
  graph={leftEdge,end,top,bottom,x,y}; markerIndex=null; el('tip').hidden=true;
  svg.setAttribute('viewBox','0 0 '+w+' '+h);
  let out='';
  for(let v=lo;v<=hi;v+=step) {
    const pos=y(v);
    out+='<path d="M'+leftEdge+' '+pos+'H'+end+'" stroke="#e3e9e5"/><text x="'+(leftEdge-8)+'" y="'+(pos+4)+'" text-anchor="end" fill="#506460" font-size="12">$'+v+'</text>';
  }
  const ticks=w<460?2:4;
  for(let i=0;i<=ticks;i++){
    const day=Math.round(i*(right-left)/ticks);
    const anchor=i===0?'start':i===ticks?'end':'middle';
    const label=right-left<90?date(left+day).split(',')[0]:dates[left+day].slice(0,7);
    out+='<text y="'+(h-8)+'" x="'+x(day)+'" font-size="11" text-anchor="'+anchor+'" fill="#506460">'+label+'</text>';
  }
  curves.forEach((curve,k)=>{
    const d=curve.map((v,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(v).toFixed(2)).join('');
    out+='<path d="'+d+'" stroke="'+colors[k]+'" fill="none" stroke-linejoin="round" stroke-width="'+(k?1.8:1.4)+'" '+(k?'':'stroke-dasharray="4 3"')+'/>';
    out+='<circle cx="'+end+'" cy="'+y(curve.at(-1))+'" fill="'+colors[k]+'" r="3.3"/>';
  });
  svg.innerHTML=out+'<g id="marker"></g>';
}
function inspect(index) {
  const {x,y,top,bottom,end}=graph;
  markerIndex=Math.min(right-left,Math.max(index,0));
  const px=x(markerIndex);
  el('marker').innerHTML='<path d="M'+px+' '+top+'V'+bottom+'" stroke="#68786e"/>'+curves.map((c,k)=>'<circle cx="'+px+'" cy="'+y(c[markerIndex])+'" r="4" fill="'+colors[k]+'" stroke="white"/>').join('');
  const tip=el('tip');
  tip.innerHTML='<b>'+date(left+markerIndex)+'</b><br>'+[1,2,0].map(k=>['Base','ANN','MPS'][k]+' &nbsp;$'+curves[k][markerIndex].toFixed(2)).join('<br>');
  tip.hidden=false;
  tip.style.left=Math.max(0,(px+tip.offsetWidth+14>end ? px-tip.offsetWidth-10 : px+10))+'px';
}
function hide(){el('tip').hidden=true;el('marker').innerHTML='';markerIndex=null;}
el('chart').onpointermove=e=>{
  const local=e.clientX-el('chart').getBoundingClientRect().left;
  inspect(Math.round((local-graph.leftEdge)/(graph.end-graph.leftEdge)*(right-left)));
};
el('chart').onpointerleave=hide;
el('chart').onblur=hide;
el('chart').onkeydown=e=>{
  if (e.key==='Escape') hide();
  if (e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();
    const dir=e.key==='ArrowRight'?1:-1;
    inspect(markerIndex===null?(dir>0?0:right-left):markerIndex+dir*(e.shiftKey?21:1));
  }
};
el('tip').setAttribute('aria-live','polite');
el('download').onclick=()=>{
  const keys=Object.keys(metrics[0][0]);
  const lines=[['first_date','last_date','seed','model',...keys].join(',')];
  metrics.forEach((seed,i)=>seed.forEach((m,k)=>lines.push([dates[left],dates[right],i,['Base','ANN','MPS'][k],...keys.map(key=>m[key])].join(','))));
  const url=URL.createObjectURL(new Blob([lines.join('\r\n')+'\r\n'],{type:'text/csv'}));
  const link=document.createElement('a');
  link.href=url; link.download='splitcheck-'+dates[left]+'-'+dates[right]+'.csv';
  link.click(); setTimeout(()=>URL.revokeObjectURL(url),1500);
};

const samples=[21,63,252,504,last];
for (const days of samples) button('horizons',days===last?'Full':String(days),()=>period(days));
el('length').oninput=()=>period(+el('length').value);
function period(days){
  el('length').value=days;
  el('lengthText').textContent=num(days)+' trading days';
  const row=horizons[days-21];
  [...el('horizons').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(samples[i]===days)));
  for(const [key,name,n] of [['a','ANN',row.negative],['b','MPS',row.positive]]){
    const pct=100*n/row.count;
    el(key+'Share').textContent=name+' '+pct.toFixed(1)+'%';
    el(key+'Bar').style.width=pct+'%';
  }
  el('counts').textContent=num(row.count)+' matched comparisons across '+num(dates.length-days)+' starting date'+(days===last?'':'s')+' and 10 seeds. Mean MPS minus ANN Sharpe was '+sign(row.mean)+'.';
}
select(0,last);period(252);
el('speed').textContent=benchmark.speedup.toFixed(2)+'×';
el('timing').textContent='Five workers took '+benchmark.medianParallelMs.toFixed(1)+' ms versus '+benchmark.medianSerialMs.toFixed(1)+' ms serially on one Intel Core 7 240H. These are medians of nine warmed runs, including worker messaging and excluding data loading, worker setup and verification. The timing covers only the window sweep.';
new ResizeObserver(draw).observe(el('chart'));
