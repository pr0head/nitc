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
const gestures=moduleBody('src/map/gestures.js');
const navigation=moduleBody('src/ui/rotation.js');
const preferences=moduleBody('src/state/prefs.js');
const uiCss=fromRoot('src/ui/styles.css').split('\n').filter((line)=>line.startsWith('.nitc-nav') || line.includes('{ .nitc-nav button')).join('\n');
const html=`<!doctype html><meta charset="utf-8"><style>${css}
${uiCss}
#map{position:absolute;left:8px;top:8px;width:825px;height:370px;background:#d3d9df}.fixture-marker{border-radius:100%;background:#c53751}#touch-map{position:absolute;left:8px;top:380px;width:320px;height:240px}</style>
<div id="map"></div><div id="touch-map"></div><pre id="result">PENDING</pre>
<script>${leaflet}</script><script>${rotate}</script>
<script>
${panes}
${label}
${overlay}
${gestures}
const mountLocate=(engine,bar)=>bar.append(document.createElement('button'));
const loadPreferences = () => {
${preferences}
  return prefs;
};
let prefs;
${navigation}
const frameQueue=new Map();
let frameId=0;
window.requestAnimationFrame=(callback)=>{frameQueue.set(++frameId,callback);return frameId;};
window.cancelAnimationFrame=(id)=>frameQueue.delete(id);
const flushFrame=()=>{
  const ready=[...frameQueue.values()];
  frameQueue.clear();
  ready.forEach((callback)=>callback(performance.now()));
};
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
    flushFrame();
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
  if (!L.Browser.touchNative) throw Error('native touch events unavailable');
  let el=document.getElementById('touch-map');
  const assert=(ok, why)=>{if(!ok) throw Error(why);};
  const difference=(a,b)=>Math.abs((a-b+540)%360-180);
  function tryGesture(run, { resetPrefs = true, bearing = 0 } = {}){
    if (resetPrefs) localStorage.removeItem('nitc.prefs');
    prefs = loadPreferences();
    const fresh=el.cloneNode(false);
    el.replaceWith(fresh);
    el=fresh;
    const map=L.map(el,{center:[55.75,37.62],zoom:14,touchZoom:true,touchRotate:true,
      rotate:true,bearing,shiftKeyRotate:true,pitchDrag:false,touchPitch:false,
      zoomControl:false,attributionControl:false,rotateControl:false,zoomAnimation:true});
    mountNavigation({map});
    const nav=el.querySelector('.nitc-nav'), compass=el.querySelector('.nitc-compass');
    const badge=compass.querySelector('.nitc-compass-lock');
    const live=nav.querySelector('[role=status]');
    const box=el.getBoundingClientRect();
    const originalWidth=nav.getBoundingClientRect().width;
    const navStyle=getComputedStyle(nav);
    const expectedWidth=Array.from(nav.querySelectorAll('button'),(button)=>button.getBoundingClientRect().width)
      .reduce((a,b)=>a+b,0)+3*parseFloat(navStyle.columnGap)+['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth']
      .reduce((total,prop)=>total+parseFloat(navStyle[prop]),0);
    assert(nav.querySelectorAll('button').length===4 && originalWidth===expectedWidth,'compass added to toolbar width');
    assert(nav.getBoundingClientRect().right<=box.right && nav.getBoundingClientRect().left>=box.left,'map controls outside 320 px');
    if (resetPrefs) assert(badge.hasAttribute('hidden') && badge.getBoundingClientRect().width===0,'unlocked badge is visible');
    const locked=()=>!badge.hasAttribute('hidden');
    const key=(value,repeat=false,code='')=>compass.dispatchEvent(
      new KeyboardEvent('keydown',{key:value,code,repeat,bubbles:true,cancelable:true}));
    const toggle=()=>key('l');
    const checkBadge=()=>{
      assert(locked() && badge.getBoundingClientRect().width===12 && nav.getBoundingClientRect().width===originalWidth,'locked badge or toolbar size changed');
      assert(live.textContent && compass.getAttribute('aria-description').includes(live.textContent),'missing accessible status');
      const badgeBox=badge.getBoundingClientRect(), buttonBox=compass.getBoundingClientRect();
      assert(badgeBox.left>=buttonBox.left+buttonBox.width/2 && badgeBox.bottom<=buttonBox.top+buttonBox.height/2,'badge overlaps compass centre');
    };
    const send=(kind,angle=0,distance=100,ids=[1,2])=>{
      const radians=angle*Math.PI/180;
      const touches=ids.map((id)=>new Touch({identifier:id,target:el,
        clientX:box.left+160+(id===1?1:-1)*distance*Math.cos(radians)/2,
        clientY:box.top+120+(id===1?1:-1)*distance*Math.sin(radians)/2}));
      const active=kind==='touchend'||kind==='touchcancel'?[]:touches;
      el.dispatchEvent(new TouchEvent(kind,{bubbles:true,cancelable:true,touches:active,targetTouches:active,changedTouches:touches}));
    };
    const close=(angle)=>difference(map.getBearing(),angle)<.05;
    run({map,compass,send,close,toggle,locked,key,checkBadge});
    map.remove();
  }
  tryGesture(({map,send,close})=>{
    map.setBearing(40);
    send('touchstart',0);
    for(const a of [1,-2,3,-3,5]) send('touchmove',a,120+a);
    assert(close(40),'pinch jitter rotated map');
    assert(map.getZoom()>14,'pinch scaling lost during gate');
    send('touchmove',7,130);
    assert(close(41),'wanted turn snapped at threshold');
    send('touchmove',20,145);
    assert(close(54),'wanted turn did not continue');
    send('touchend');
  });
  tryGesture(({map,toggle,send,close})=>{
    map.setBearing(35);
    send('touchstart',0);
    send('touchmove',20,120,[1,2,3]);
    assert(close(35),'a third finger opened the gate');
    send('touchmove',20,125);
    assert(close(49),'intentional rotation was suppressed');
    toggle();
    send('touchmove',45,150);
    assert(close(49) && map.getZoom()>14,'locking mid-gesture did not freeze bearing or blocked zoom');
    toggle();
    send('touchmove',65,155);
    assert(close(49),'unlock continued the previous rotation');
    send('touchcancel');
  });
  for(const [initial,small,large,end] of [[179,-179,-168,7],[-179,179,168,-7]]) {
    tryGesture(({map,send,close})=>{
      map.setBearing(55);
      send('touchstart',initial);
      send('touchmove',small,120);
      assert(close(55),'angle wrap opened gate');
      send('touchmove',large,125);
      assert(close(55+end),'intentional turn at angle wrap');
      send('touchcancel');
    });
  }
  tryGesture(({map,compass,send,close,toggle,locked,checkBadge})=>{
    map.setBearing(37);
    toggle();
    assert(locked() && close(37),'lock moved the map');
    checkBadge();
    send('touchstart',0);
    send('touchmove',28,145);
    assert(close(37) && map.getZoom()>14,'lock blocked zoom or allowed turn');
    toggle();
    send('touchmove',46,150);
    assert(close(37),'unlock rotated an active gesture');
    send('touchcancel');
    if(map._animatingZoom) map._onZoomTransitionEnd();
    assert(Number.isInteger(map.getZoom()),'snap did not settle on release');
    const atRelease=map.getBearing();
    send('touchstart',10);
    send('touchmove',12,123);
    assert(close(atRelease),'fresh gesture skipped the gate');
    send('touchmove',30,136);
    assert(close(atRelease+14),'fresh gesture failed to turn after unlock');
    send('touchend');
    toggle();
    compass.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    el.dispatchEvent(new WheelEvent('wheel',{shiftKey:true,deltaY:120,bubbles:true,cancelable:true}));
    assert(close(atRelease+14),'desktop controls bypassed lock');
    compass.click();
    assert(close(0) && locked(),'explicit north reset failed');
    toggle();
    compass.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    assert(close(15),'desktop rotation not restored');
    el.dispatchEvent(new WheelEvent('wheel',{shiftKey:true,deltaY:120,bubbles:true,cancelable:true}));
    assert(close(20),'Shift+wheel not restored');
    toggle();
    assert(map.scrollWheelZoom.enabled(),'locking after Shift+wheel left scrolling disabled');
  });
  tryGesture(({map,compass,close,locked,key,checkBadge})=>{
    const realSet=window.setTimeout, realClear=window.clearTimeout;
    const pressId=-807;
    let callback;
    window.setTimeout=(fn,ms,...args)=>{
      if(ms!==HOLD_MS) return realSet(fn,ms,...args);
      callback=fn;
      return pressId;
    };
    window.clearTimeout=(id)=>{if(id===pressId) callback=null;else realClear(id);};
    compass.setPointerCapture=()=>{};
    const pointer=(type,x=0,y=0,input='touch')=>compass.dispatchEvent(new PointerEvent(type,{
      pointerType:input,pointerId:5,isPrimary:true,button:0,clientX:x,clientY:y,
      bubbles:true,cancelable:true}));
    const click=()=>compass.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
    const hold=(jitter=0)=>{
      pointer('pointerdown');
      if (jitter) pointer('pointermove',jitter);
      assert(typeof callback==='function','long press did not start');
      callback();
      pointer('pointerup');
      click();
    };
    try {
      map.setBearing(38);
      pointer('pointerdown');
      pointer('pointerup');
      click();
      assert(close(0) && !locked() && !callback,'short tap did not reset or left a timer');
      map.setBearing(50);
      hold(8);
      checkBadge();
      assert(close(50) && !callback,'long press reset north on release');
      hold();
      assert(!locked() && close(50),'long press did not unlock at existing bearing');
      pointer('pointerdown');
      pointer('pointermove',12);
      pointer('pointerup',12);
      click();
      assert(!locked() && close(68) && !callback,'compass drag reset north or toggled lock');
      pointer('pointerdown',0,0,'mouse');
      pointer('pointermove',5,0,'mouse');
      pointer('pointerup',5,0,'mouse');
      click();
      assert(close(75.5) && !locked() && !callback,'mouse drag no longer uses a 4 px dead zone');
      pointer('pointerdown');
      pointer('pointercancel');
      assert(!callback && !locked(),'cancelled hold toggled lock');
      key('д',false,'KeyL');
      assert(locked(),'physical L shortcut failed on Cyrillic layout');
      key('д',true,'KeyL');
      assert(locked(),'holding shortcut retriggered lock');
      compass.click();
      assert(locked() && close(0),'keyboard/screen-reader activation did not reset north');
      let bubbled=false;
      el.parentElement.addEventListener('contextmenu',()=>{bubbled=true;},{once:true});
      const outside=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});
      el.dispatchEvent(outside);
      assert(bubbled && !outside.defaultPrevented,'non-compass context menu was suppressed');
    } finally {
      window.setTimeout=realSet;
      window.clearTimeout=realClear;
    }
  });
  tryGesture(({map,close,toggle,locked})=>{
    map.setBearing(48);
    toggle();
    assert(close(48) && locked(),'locking during play must preserve the bearing');
    assert(JSON.parse(localStorage.getItem('nitc.prefs')).rotationLocked === true,'lock was not persisted');
  });
  tryGesture(({map,close,locked,send,toggle})=>{
    assert(close(0) && locked(),'restored lock did not face north');
    send('touchstart',0);
    send('touchmove',30,130);
    assert(close(0) && map.getZoom()>14,'restored lock allowed rotation or blocked zoom');
    send('touchcancel');
    toggle();
    assert(JSON.parse(localStorage.getItem('nitc.prefs')).rotationLocked === false,'unlock was not persisted');
  }, { resetPrefs: false, bearing: 48 });
  tryGesture(({locked})=>{
    assert(!locked(),'unlock did not survive reloading prefs');
  }, { resetPrefs: false });
  document.getElementById('result').textContent='ROTATION_PASS 11 bearings across pan/zoom; touch jitter, angle wrap, long press, badge, drag, zoom, keyboard, wheel and lock persistence';
} catch(e) { document.getElementById('result').textContent='ROTATION_FAIL '+e.stack; }
</script>`;
const scratch=mkdtempSync(join(tmpdir(),'nitc-rotation-'));
const page=join(scratch,'fixture.html');
writeFileSync(page,html);
const browser=process.env.CHROMIUM || (process.platform==='win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'chromium');
const {status,stdout,stderr,error}=spawnSync(browser,['--headless=new','--disable-background-networking','--disable-sync','--disable-extensions','--touch-events=enabled','--no-first-run','--disable-gpu','--window-size=1050,650','--user-data-dir='+join(scratch,'profile'),'--virtual-time-budget=1200','--dump-dom',pathToFileURL(page).href],{encoding:'utf8',timeout:25000,windowsHide:true,maxBuffer:4*1024*1024});
const result=stdout?.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1];
if(status!==0||!result?.startsWith('ROTATION_PASS')) throw new Error(result||error?.message||stderr);
console.log(result);
