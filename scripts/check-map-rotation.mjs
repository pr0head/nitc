import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
const fromRoot=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const css=fromRoot('node_modules/leaflet/dist/leaflet.css');
const leaflet=fromRoot('node_modules/leaflet/dist/leaflet.js');
const rotate=fromRoot('node_modules/leaflet-rotate/dist/leaflet-rotate.js');
const moduleBody=(path)=>fromRoot(path).replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
const panes=moduleBody('src/map/panes.js');
const label=moduleBody('src/map/label.js');
const overlay=moduleBody('src/map/overlay.js');
const html=`<!doctype html><meta charset="utf-8"><style>${css}
#map{position:absolute;left:8px;top:8px;width:825px;height:370px;background:#d3d9df}.fixture-marker{border-radius:100%;background:#c53751}</style>
<div id="map"></div><pre id="result">PENDING</pre>
<script>${leaflet}</script><script>${rotate}</script>
<script>
${panes}
${label}
${overlay}
try {
  const map = L.map('map', {center:[55.75,37.62], zoom:14, rotate:true, zoomControl:false, attributionControl:false});
  const geo=createMapPane(map,'testGeometry',640);
  const upright=createMapPane(map,'testMarker',645,{upright:true});
  if(geo.parentElement!==map.getPane('rotatePane') || upright.parentElement!==map.getPane('norotatePane')) throw Error('pane parents');
  const at=[55.754,37.631], rect=map.getContainer().getBoundingClientRect();
  const circle=L.circleMarker(at,{pane:'testGeometry',renderer:L.svg({pane:'testGeometry'}), radius:12}).addTo(map);
  const marker=L.marker(at,{pane:'testMarker',draggable:true,icon:L.divIcon({className:'fixture-marker',iconSize:[10,10],iconAnchor:[5,5]})}).addTo(map);
  const highlight=createHighlightLayer().addTo(map);
  highlight.setData([{lat:at[0],lng:at[1],r:12,top:'#007755',bottom:'#007755',text:'15'}],[{ring:[[55.748,37.6],[55.755,37.61],[55.756,37.62]],text:'17 MU',color:'#163a6a'}]);
  if(highlight.getPane().parentElement!==geo.parentElement) throw Error('canvas pane parent');
  const pointCenter=(r)=>[r.left+r.width/2-rect.left,r.top+r.height/2-rect.top];
  function check(angle){
    map.setBearing(angle);
    const p=map.latLngToContainerPoint(at), ground=map.latLngToLayerPoint(at);
    for(const node of [marker.getElement(),circle.getElement()]){
      const [x,y]=pointCenter(node.getBoundingClientRect());
      if(Math.hypot(x-p.x,y-p.y)>2) throw Error('overlay not anchored at '+angle+': '+x+','+y+' vs '+p);
    }
    const b=highlight._bounds, dpr=highlight._dpr;
    for(const corner of [[0,0],[0,370],[825,0],[825,370]]){
      if(!b.contains(map.containerPointToLayerPoint(corner))) throw Error('highlight clips a corner at '+angle);
    }
    const sample=highlight._ctx.getImageData(Math.round((ground.x-b.min.x)*dpr),Math.round((ground.y-b.min.y-14)*dpr),1,1).data;
    if(sample[3]===0) throw Error('highlight not rasterized at '+angle);
  }
  for(const angle of [0,45,90,137,180,270,0]) check(angle);
  map.panBy([45,-25],{animate:false});
  map.setZoom(15,{animate:false});
  for(const angle of [30,90,120,0]) check(angle);
  const sampleMap=L.map(document.createElement('div'));
  const plain=createMapPane(sampleMap,'testPlain',643);
  if(plain.parentElement!==sampleMap.getPane('mapPane')) throw Error('standard map fallback');
  document.getElementById('result').textContent='ROTATION_PASS 11 bearings across pan/zoom';
} catch(e) { document.getElementById('result').textContent='ROTATION_FAIL '+e.stack; }
</script>`;
const scratch=mkdtempSync(join(tmpdir(),'nitc-rotation-'));
const page=join(scratch,'fixture.html');
writeFileSync(page,html);
const browser=process.env.CHROMIUM || (process.platform==='win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'chromium');
const {status,stdout,stderr,error}=spawnSync(browser,['--headless=new','--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run','--disable-gpu','--window-size=1050,650','--user-data-dir='+join(scratch,'profile'),'--virtual-time-budget=1200','--dump-dom',pathToFileURL(page).href],{encoding:'utf8',timeout:25000,windowsHide:true,maxBuffer:4*1024*1024});
const result=stdout?.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1];
if(status!==0||!result?.startsWith('ROTATION_PASS')) throw new Error(result||error?.message||stderr);
console.log(result);
