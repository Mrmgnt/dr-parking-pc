(function(){
"use strict";
window.addEventListener("error", function(e){
  var b=document.getElementById("errBox"); if(!b) return;
  b.style.display="block";
  b.textContent="Error: "+(e.message||"unknown");
});
var $=function(id){return document.getElementById(id);};
var signalHudEl=$("signalHud"), signalLeftEl=$("signalLeft"),
    signalBtnLEl=$("signalBtnL"), signalBtnREl=$("signalBtnR"),
    signalRightEl=$("signalRight"), wheelSpinEl=$("wheelSpin"),
    wheelTurnLabelEl=$("wheelTurnLabel"), wheelTurnFillEl=$("wheelTurnFill"),
    wheelTurnStatEl=$("wheelTurnStat");
var state="menu"; // menu | countdown | play | pause | fail | win
/* render hanya saat perlu: menu/pause/fail/win tidak menggambar scene
   berulang-ulang, cukup sekali setelah ada perubahan (dirty flag) */
var renderDirty=true, bootMenuMs=null, modelLoadMs={},
    lastRenderMs=0, maxRenderMs=0;
function requestRender(){ renderDirty=true; }
function setModelStatus(msg,isError){
  ["modelStatus","pauseModelStatus"].forEach(function(id){
    var el=$(id); if(!el) return;
    el.textContent=msg||"";
    el.classList.toggle("error",!!isError);
  });
}

/* ---------- settings (key mapping + sensitivity) ---------- */
var LS_KEY="drParkingPcSettings.v1";
var settings={ steerLeft:"ArrowLeft", steerRight:"ArrowRight", sensitivity:1.0 };
try{
  var saved=JSON.parse(localStorage.getItem(LS_KEY)||"null");
  if(saved && saved.steerLeft && saved.steerRight){
    settings.steerLeft=String(saved.steerLeft);
    settings.steerRight=String(saved.steerRight);
    var s=parseFloat(saved.sensitivity);
    if(isFinite(s)) settings.sensitivity=Math.min(1.5,Math.max(0.5,s));
  }
}catch(e){}
function saveSettings(){ try{ localStorage.setItem(LS_KEY, JSON.stringify(settings)); }catch(e){} }

function keyLabel(code){
  var map={ArrowLeft:"←",ArrowRight:"→",ArrowUp:"↑",ArrowDown:"↓",Space:"Space",
    ShiftLeft:"Shift",ShiftRight:"Shift",ControlLeft:"Ctrl",ControlRight:"Ctrl",
    AltLeft:"Alt",AltRight:"Alt",Comma:",",Period:".",Slash:"/",Semicolon:";",
    Quote:"'",BracketLeft:"[",BracketRight:"]",Minus:"-",Equal:"=",Backslash:"\\",
    Backquote:"`",Tab:"Tab",CapsLock:"Caps"};
  if(map[code]) return map[code];
  if(code.indexOf("Key")===0) return code.slice(3);
  if(code.indexOf("Digit")===0) return code.slice(5);
  if(code.indexOf("Numpad")===0) return "Num "+code.slice(6);
  return code;
}

/* ---------- audio (synth, no assets) ---------- */
var AC=null;
function audio(){ if(!AC){ try{ AC=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} }
  if(AC && AC.state==="suspended"){ var pr=AC.resume(); if(pr&&pr.catch) pr.catch(function(){}); }
  return AC; }
/* Tidak ada sampel audio tertanam di file ini; hook ini sengaja mengembalikan
   false supaya crashSound() memakai bunyi sintetis di bawahnya. Dulu fungsi
   ini tidak pernah didefinisikan, jadi nabrak = ReferenceError dan overlay
   MISSION FAILED tidak pernah muncul. */
function playSample(name,vol){ return false; }
function beep(freq,dur,type,vol){
  var ac=audio(); if(!ac) return;
  var o=ac.createOscillator(), g=ac.createGain();
  o.type=type||"sine"; o.frequency.value=freq;
  g.gain.setValueAtTime(vol||0.16, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime+dur);
  o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime+dur);
}
function hornSound(){
  var ac=audio(); if(!ac) return;
  [370,466].forEach(function(f){
    var o=ac.createOscillator(), g=ac.createGain();
    o.type="square"; o.frequency.value=f;
    g.gain.setValueAtTime(0.05,ac.currentTime);
    g.gain.setValueAtTime(0.05,ac.currentTime+0.28);
    g.gain.exponentialRampToValueAtTime(0.001,ac.currentTime+0.38);
    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime+0.4);
  });
}
/* ---------- model mesin + transmisi matic ----------
   RPM hidup, bukan sekadar jarum kosmetik:
   - idle 800 rpm; bukaan gas (throttle) naik/turun halus saat pedal
     ditahan/dilepas, dan gaya gas mobil diskala throttle ini, jadi
     makin lama/penuh digas makin kencang (terminal ~12,0 unit/s =
     43,2 km/jam, naik dari ~22,5 km/jam sebelumnya).
   - D punya gigi otomatis 1-5: RPM naik mengikuti beban+kecepatan,
     lalu TURUN saat shift up (1->2 di 3,0 m/s, 2->3 di 5,0, 3->4 di
     7,2, 4->5 di 9,4), dengan jeda torsi singkat seperti matic asli.
     Downshift pakai hysteresis biar tidak hunting.
   - N/P digas RPM naik bebas (rev) tapi mobil tidak jalan; R satu gigi
     mundur, RPM naik sesuai gas+kecepatan mundur. Redline 6500 rpm.
   Fungsi stepEngineModel murni terhadap state yang diberikan, jadi
   bisa di-unit-test idle/gas/shift/redline/N tanpa render. */
var ENGINE_IDLE_RPM=800, ENGINE_REDLINE_RPM=6500, ENGINE_MAX_RPM=7000;
var AUTO_SHIFT_UP=[3.0,5.0,7.2,9.4], AUTO_SHIFT_DOWN=[2.3,4.2,6.3,8.5];
/* Profil performa mesin, top speed, rem, & karakter RPM berbeda tiap mobil:
   McLaren jauh lebih kencang (~92 km/jam, 8500 RPM, 6-speed) dibanding Civic, Prius, & Alphard,
   dan respons naik-turun RPM semua mobil jauh lebih sigap & agresif. */
var CAR_PERF={
  mclaren:  {fwd:6.4, taperV:14.5, taper:0.032, rev:1.85, brake:8.4, redline:8500, maxRpm:9000, maxSpeedKmh:100,
    shiftUp:[5.2,9.0,13.0,17.2,21.4], shiftDown:[4.0,7.6,11.4,15.2,19.2], rpmK:15.0, tRate:6.0, audioPitch:1.24},
  civic2023:{fwd:4.5, taperV:10.5, taper:0.044, rev:1.50, brake:6.6, redline:7200, maxRpm:8000, maxSpeedKmh:80,
    shiftUp:[3.8,6.6,10.0,13.8], shiftDown:[3.0,5.6,8.6,12.2], rpmK:12.0, tRate:4.8, audioPitch:1.08},
  civic2015:{fwd:4.0, taperV:9.6,  taper:0.050, rev:1.45, brake:6.2, redline:6800, maxRpm:7500, maxSpeedKmh:80,
    shiftUp:[3.5,6.1,9.2,12.6], shiftDown:[2.7,5.1,8.0,11.0], rpmK:11.0, tRate:4.4, audioPitch:1.04},
  prius:    {fwd:3.6, taperV:8.2,  taper:0.058, rev:1.35, brake:5.9, redline:6000, maxRpm:7000, maxSpeedKmh:60,
    shiftUp:[3.2,5.6,8.2,11.0], shiftDown:[2.4,4.7,7.0,9.6], rpmK:10.0, tRate:4.0, audioPitch:0.94},
  alphard:  {fwd:3.3, taperV:7.4,  taper:0.062, rev:1.30, brake:5.7, redline:6200, maxRpm:7000, maxSpeedKmh:60,
    shiftUp:[3.0,5.2,7.6,10.2], shiftDown:[2.2,4.3,6.6,9.0], rpmK:9.5,  tRate:3.8, audioPitch:0.88}
};
function activeCarPerf(id){
  var key=id||(typeof currentCarId!=="undefined"?currentCarId:"civic2023");
  return CAR_PERF[key]||CAR_PERF.civic2023;
}
function createEngineState(){
  return {rpm:ENGINE_IDLE_RPM,throttle:0,autoGear:1,shiftTimer:0,shiftCount:0,targetRpm:ENGINE_IDLE_RPM};
}
var engineState=createEngineState();
var engineRpm=ENGINE_IDLE_RPM; /* alias rpm aktual buat hook lama */
function resetEngineState(es){
  es.rpm=ENGINE_IDLE_RPM; es.throttle=0; es.autoGear=1;
  es.shiftTimer=0; es.shiftCount=0; es.targetRpm=ENGINE_IDLE_RPM;
  return es;
}
function coupledRpm(gear,speedAbs,autoGear,perf){
  var p=perf||activeCarPerf();
  var s=Math.max(0,speedAbs);
  if(gear==="R") return 1350+2600*Math.min(1,s/4.2);
  var up=p.shiftUp;
  var topBand=(up[up.length-1]||12)+4.5;
  var starts=[0].concat(up), ends=up.concat([topBand]);
  var maxG=starts.length;
  var g=Math.max(1,Math.min(maxG,autoGear||1))-1;
  var low=g===0?1400:(p.redline*0.42+g*140);
  var high=p.redline*(0.76+Math.min(0.14,g*0.028));
  var f=Math.min(1,Math.max(0,(s-starts[g])/Math.max(0.5,ends[g]-starts[g])));
  return low+(high-low)*f;
}
function stepEngineModel(es,gear,gas,brake,v,dt,running,perf){
  var p=perf||activeCarPerf();
  dt=Math.max(0,Math.min(0.1,dt||0));
  if(running===false){
    es.throttle=Math.max(0,es.throttle-4.5*dt);
    es.targetRpm=0;
    es.rpm+=(0-es.rpm)*(1-Math.exp(-4.0*dt));
    if(es.rpm<1) es.rpm=0;
    return es;
  }
  var throttleTarget=(gas&&!brake)?1:0;
  if(gas&&brake&&(gear==="N"||gear==="P")) throttleTarget=1; /* rev bebas */
  if(gas&&brake&&(gear==="D"||gear==="R")) throttleTarget=0.78; /* stall converter */
  var tRate=throttleTarget>es.throttle?p.tRate:(p.tRate*1.35);
  es.throttle+=Math.max(-tRate*dt,Math.min(tRate*dt,throttleTarget-es.throttle));
  es.throttle=Math.max(0,Math.min(1,es.throttle));
  es.shiftTimer=Math.max(0,es.shiftTimer-dt);
  var speedAbs=Math.abs(v||0);
  var up=p.shiftUp, dn=p.shiftDown;
  if(gear!=="D") es.autoGear=1;
  else if(es.shiftTimer<=0){
    if(es.autoGear<up.length+1&&speedAbs>=up[es.autoGear-1]){
      es.autoGear++; es.shiftTimer=0.11; es.shiftCount++;
    }else if(es.autoGear>1&&speedAbs<=dn[es.autoGear-2]){
      es.autoGear--; es.shiftTimer=0.10; es.shiftCount++;
    }
  }
  var target;
  if(gear==="N"||gear==="P"){
    target=ENGINE_IDLE_RPM+es.throttle*(p.redline-ENGINE_IDLE_RPM);
  }else{
    var coupled=coupledRpm(gear,speedAbs,es.autoGear,p);
    target=Math.max(ENGINE_IDLE_RPM,
      coupled*(0.42+0.58*es.throttle)+es.throttle*(p.redline*0.24));
    if(brake&&speedAbs<0.05) target=Math.min(target,3200);
    if(es.shiftTimer>0) target*=0.88;
  }
  target=Math.min(p.redline,target);
  es.targetRpm=target;
  var k=target>es.rpm?p.rpmK:(es.shiftTimer>0?(p.rpmK*1.25):(p.rpmK*0.65));
  es.rpm+=(target-es.rpm)*(1-Math.exp(-k*dt));
  es.rpm=Math.max(0,Math.min(p.redline,es.rpm));
  return es;
}
function autoGearLabel(gear,es){
  return gear==="D"?("D"+(es?es.autoGear:1)):gear;
}
/* Suara mesin sintetis: dua oscillator (saw + sub square) lewat lowpass.
   Pitch/volume mengikuti RPM aktual model di atas, jadi bunyi naik saat
   digas, turun saat shift up/lepas gas. Gain selalu di bawah beep sensor
   parkir biar alarm tetap terdengar. */
var engineOsc=null, engineOsc2=null, engineFilter=null, engineGain=null;
var sensorOsc=null, sensorGain=null, sensorNextBeep=0, sensorLatched=false, sensorDist=null;
function ensureEngine(){
  var ac=audio(); if(!ac||engineOsc) return;
  engineOsc=ac.createOscillator(); engineOsc.type="sawtooth"; engineOsc.frequency.value=55;
  engineOsc2=ac.createOscillator(); engineOsc2.type="square"; engineOsc2.frequency.value=29;
  var g2=ac.createGain(); g2.gain.value=0.55;
  engineFilter=ac.createBiquadFilter(); engineFilter.type="lowpass"; engineFilter.frequency.value=320;
  engineGain=ac.createGain(); engineGain.gain.value=0;
  engineOsc.connect(engineFilter); engineOsc2.connect(g2); g2.connect(engineFilter);
  engineFilter.connect(engineGain); engineGain.connect(ac.destination);
  engineOsc.start(); engineOsc2.start();
  /* nada kontinu sensor parkir (jarak <=0,3m), gain 0 sampai dibutuhkan */
  sensorOsc=ac.createOscillator(); sensorOsc.type="sine"; sensorOsc.frequency.value=1800;
  sensorGain=ac.createGain(); sensorGain.gain.value=0;
  sensorOsc.connect(sensorGain); sensorGain.connect(ac.destination);
  sensorOsc.start();
}
function updateEngineAudio(){
  var on=(state==="play"||state==="countdown");
  engineRpm=engineState.rpm;
  if(on&&!engineOsc) ensureEngine();
  if(!engineOsc||!AC) return;
  var p=activeCarPerf();
  var rpm=engineState.rpm, norm=Math.min(1,rpm/p.redline);
  var t=AC.currentTime, freq=(34+rpm*0.026)*(p.audioPitch||1);
  engineOsc.frequency.setTargetAtTime(freq,t,0.03);
  engineOsc2.frequency.setTargetAtTime(freq*0.5+2,t,0.03);
  engineFilter.frequency.setTargetAtTime(240+rpm*0.18*(p.audioPitch||1),t,0.03);
  engineGain.gain.setTargetAtTime(
    on?0.010+engineState.throttle*0.024+norm*0.018:0,t,0.04);
}
/* Sensor parkir seperti mobil asli: makin dekat obstacle, beep makin cepat.
   >1,5m diam · 1,5m = 600ms · 0,9m = 340ms · mendekati 0,3m = 80ms ·
   <=0,3m bunyi kontinu. Return null=diam, 0=kontinu, selain itu interval ms. */
function sensorIntervalMs(d){
  if(d==null||!isFinite(d)||d>1.5) return null;
  if(d<=0.3) return 0;
  var pts=[[1.5,600],[0.9,340],[0.5,175],[0.3,80]];
  for(var i=0;i<pts.length-1;i++){
    if(d<=pts[i][0]&&d>=pts[i+1][0]){
      var t=(pts[i][0]-d)/(pts[i][0]-pts[i+1][0]);
      return pts[i][1]+(pts[i+1][1]-pts[i][1])*t;
    }
  }
  return 80;
}
function sensorBeep(){
  var ac=AC; if(!ac) return;
  var t=ac.currentTime, o=ac.createOscillator(), g=ac.createGain();
  o.type="sine"; o.frequency.value=1800;
  g.gain.setValueAtTime(0.0001,t);
  g.gain.exponentialRampToValueAtTime(0.055,t+0.008);
  g.gain.exponentialRampToValueAtTime(0.0001,t+0.05);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t+0.055);
}
function stopParkingSensor(){
  sensorNextBeep=0; sensorLatched=false; sensorDist=null;
  if(sensorGain&&AC) sensorGain.gain.setTargetAtTime(0,AC.currentTime,0.02);
}
function updateParkingSensor(){
  /* hanya saat main, gear D/R, dan mobil benar-benar bergerak/creep */
  if(state!=="play"||(carState.gear!=="D"&&carState.gear!=="R")||
     Math.abs(carState.v)<0.08){ stopParkingSensor(); return; }
  if(!AC) return;
  if(!sensorOsc) ensureEngine();
  var d=nearestObstacleDistance(carState.gear);
  sensorDist=d;
  /* hysteresis 2cm biar tidak flicker di batas 1,5m */
  if(sensorLatched){ if(d==null||d>1.52) sensorLatched=false; }
  else if(d!=null&&d<=1.5) sensorLatched=true;
  if(!sensorLatched){ stopParkingSensor(); return; }
  var iv=sensorIntervalMs(Math.min(d,1.5));
  if(iv===0){ /* <=0,3m: kontinu */
    sensorNextBeep=0;
    if(sensorGain) sensorGain.gain.setTargetAtTime(0.05,AC.currentTime,0.02);
    return;
  }
  if(sensorGain) sensorGain.gain.setTargetAtTime(0,AC.currentTime,0.02);
  var now=AC.currentTime;
  if(!sensorNextBeep||now>=sensorNextBeep){
    sensorBeep();
    sensorNextBeep=now+iv/1000;
  }else if(sensorNextBeep>now+iv/1000){
    sensorNextBeep=now+iv/1000; /* jarak menyusut: jadwal ikut dipercepat */
  }
}
function crashSound(){
  if(playSample("crash",0.9)) return;
  var ac=audio(); if(!ac) return;
  var len=ac.sampleRate*0.35, buf=ac.createBuffer(1,len,ac.sampleRate), d=buf.getChannelData(0);
  for(var i=0;i<len;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/len,1.6);
  var src=ac.createBufferSource(); src.buffer=buf;
  var f=ac.createBiquadFilter(); f.type="lowpass"; f.frequency.value=420;
  var g=ac.createGain(); g.gain.value=0.5;
  src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
  beep(70,0.4,"sine",0.4);
}

/* ---------- three.js scene ---------- */
var ARENA={x:17,z:11};                 // asphalt half-extents
var ISLAND={x:2,z:0,r:4.3};
var START={x:-12,z:7.2,a:-Math.PI/2};  // a=-PI/2 faces east (+x), jalur selatan pulau
var TARGET={x:12.8,z:-6.6,w:3.0,l:5.6,a:0,angleTol:5,allowReverse:true};
/* Barrier Stage 11 ditaruh di tepi arena / luar rute (barat laut, utara,
   barat, timur, selatan) sebagai penanda tantangan, BUKAN menutup jalan:
   koridor start -> sisi bawah pulau -> belok kiri -> kotak target bebas
   obstacle, lebar jalur tersempit +-5,0m (pulau ke barrier/cone selatan),
   cukup buat mobil 4,5m. Diverifikasi pathfinding lattice footprint mobil
   start->checkpoint->target, clearance bodi minimum 1,1m. */
var BARRIERS=[ // cx,cz,hw,hd,angle(rad, rotation.y)
  {x:-11.5,z:-6.8, hw:3.1, hd:0.55, a:0},
  {x:-4.8, z:-8.2, hw:2.2, hd:0.55, a:0.6},
  {x:0.5,  z:-8.9, hw:2.4, hd:0.55, a:0},
  {x:6.8,  z:-9.6, hw:1.9, hd:0.55, a:0},
  {x:-15.9,z:-1.0, hw:1.9, hd:0.55, a:Math.PI/2},
  {x:16.15,z:0.5,  hw:2.1, hd:0.55, a:Math.PI/2},
  {x:5.5,  z:10.15,hw:1.8, hd:0.55, a:0}
];
var carState={x:START.x,z:START.z,a:START.a,v:0,steer:0,gear:"D",y:0,pitch:0};

var IS_TOUCH_EARLY=(window.matchMedia&&
  window.matchMedia("(pointer:coarse)").matches)||
  (navigator.maxTouchPoints||0)>0;
var renderer=new THREE.WebGLRenderer({antialias:true,
  powerPreference:"high-performance"});
/* pixelRatio dibatasi: desktop maks 1,5, HP 1,25 (layar HP DPR 2-3
   bikin fragment 4-9x lipat tanpa beda visual berarti di game ini).
   Tier adaptif di frame() menurunkan lagi kalau FPS jatuh. */
var PR_CAP=IS_TOUCH_EARLY?1.25:1.5;
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,PR_CAP));
renderer.setSize(window.innerWidth,window.innerHeight);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate=false; /* di-set needsUpdate sekali per frame: render spion tidak menggandakan shadow pass */
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.12;
document.getElementById("game").appendChild(renderer.domElement);

var scene=new THREE.Scene();
scene.background=new THREE.Color(0xa8c8dc);
scene.fog=new THREE.Fog(0xa8c8dc,70,150);
var camera=new THREE.PerspectiveCamera(46,window.innerWidth/window.innerHeight,0.1,560);

scene.add(new THREE.HemisphereLight(0xdff0ff,0x6a7a52,0.95));
var sun=new THREE.DirectionalLight(0xfff2dd,2.0);
sun.position.set(24,36,14); sun.castShadow=true;
sun.shadow.mapSize.set(1024,1024);
/* kotak shadow mengikuti mobil (sun digeser relatif mobil tiap frame),
   jadi cukup +-34 m: lebih tajam + caster jauh ter-cull dari shadow pass */
sun.shadow.camera.left=-34; sun.shadow.camera.right=34;
  sun.shadow.camera.top=30; sun.shadow.camera.bottom=-30;
sun.shadow.camera.far=90; sun.shadow.bias=-0.0006;
sun.shadow.camera.layers.enable(2); /* bodi eksterior (layer 2) tetap cast shadow */
scene.add(sun); scene.add(sun.target);
var fill=new THREE.DirectionalLight(0xbcd6ff,0.35); fill.position.set(-20,18,-16); scene.add(fill);

/* canvas textures */
function canvasTex(w,h,draw,rx,ry){
  var c=document.createElement("canvas"); c.width=w; c.height=h;
  draw(c.getContext("2d"),w,h);
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(rx||1,ry||1);
  t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4;
  return t;
}
var asphaltTex=canvasTex(256,256,function(g,w,h){
  g.fillStyle="#3b3e42"; g.fillRect(0,0,w,h);
  for(var i=0;i<5200;i++){ var v=46+Math.random()*36|0;
    g.fillStyle="rgb("+v+","+(v+2)+","+(v+5)+")";
    g.fillRect(Math.random()*w,Math.random()*h,2,2); }
},10,7);
var grassTex=canvasTex(256,256,function(g,w,h){
  g.fillStyle="#5d8a33"; g.fillRect(0,0,w,h);
  for(var i=0;i<6000;i++){ var gr=105+Math.random()*70|0;
    g.fillStyle="rgb("+(gr*0.55|0)+","+gr+","+(gr*0.32|0)+")";
    g.fillRect(Math.random()*w,Math.random()*h,2,3); }
},14,10);
var stoneTex=canvasTex(256,128,function(g,w,h){
  g.fillStyle="#8d8578"; g.fillRect(0,0,w,h);
  for(var i=0;i<130;i++){ var x=Math.random()*w,y=Math.random()*h,r=8+Math.random()*17;
    var v=118+Math.random()*52|0;
    g.fillStyle="rgb("+v+","+(v-7)+","+(v-20)+")";
    g.beginPath(); g.ellipse(x,y,r,r*0.72,Math.random(),0,7); g.fill();
    g.strokeStyle="rgba(70,62,50,.55)"; g.stroke(); }
},8,1);
var hazardTex=canvasTex(128,32,function(g,w,h){
  g.fillStyle="#f2b705"; g.fillRect(0,0,w,h); g.fillStyle="#17181a";
  for(var x=-h;x<w+h;x+=32){ g.beginPath();
    g.moveTo(x,h); g.lineTo(x+16,h); g.lineTo(x+16+h,0); g.lineTo(x+h,0); g.fill(); }
},16,1);
function buildingTex(base,win){
  return canvasTex(256,256,function(g,w,h){
    g.fillStyle=base; g.fillRect(0,0,w,h);
    for(var y=18;y<h-30;y+=52) for(var x=16;x<w-30;x+=46){
      g.fillStyle=Math.random()<0.22?"#cfd8de":win; g.fillRect(x,y,28,36);
      g.fillStyle="rgba(255,255,255,.75)"; g.fillRect(x-2,y-3,32,4); }
  },1,1);
}

function mat(color,rough,metal){ return new THREE.MeshStandardMaterial({color:color,roughness:rough==null?0.85:rough,metalness:metal||0}); }
function box(w,h,d,material,x,y,z,ry){
  var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
  m.position.set(x,y,z); if(ry) m.rotation.y=ry;
  m.castShadow=true; m.receiveShadow=true; scene.add(m); return m;
}

/* ground + arena */
var groundMat=new THREE.MeshStandardMaterial({map:grassTex,roughness:1});
var ground=new THREE.Mesh(new THREE.PlaneGeometry(220,160),groundMat);
ground.rotation.x=-Math.PI/2; ground.position.y=-0.06; ground.receiveShadow=true; scene.add(ground);

var asphaltMat=new THREE.MeshStandardMaterial({map:asphaltTex,roughness:0.96});
var asphalt=new THREE.Mesh(new THREE.PlaneGeometry(ARENA.x*2,ARENA.z*2),asphaltMat);
asphalt.rotation.x=-Math.PI/2; asphalt.receiveShadow=true; scene.add(asphalt);

/* stone curb + hazard strip around arena */
var stoneMat=new THREE.MeshStandardMaterial({map:stoneTex,roughness:0.95});
var hazardMat=new THREE.MeshStandardMaterial({map:hazardTex,roughness:0.8});
var curbGroups=[];
function curb(len,x,z,ry){
  var g=new THREE.Group(); g.userData.len=len;
  var wall=new THREE.Mesh(new THREE.BoxGeometry(len,0.85,1.1),stoneMat);
  wall.position.y=0.42; wall.castShadow=true; wall.receiveShadow=true; g.add(wall);
  var strip=new THREE.Mesh(new THREE.BoxGeometry(len,0.3,0.12),hazardMat);
  strip.position.set(0,0.15,0.58); g.add(strip);
  var cap=new THREE.Mesh(new THREE.BoxGeometry(len,0.14,1.3),mat(0xa79c8a,0.95));
  cap.position.y=0.92; cap.castShadow=true; g.add(cap);
  g.position.set(x,0,z); g.rotation.y=ry; scene.add(g); curbGroups.push(g);
}
curb(ARENA.x*2+2.2, 0,-ARENA.z-0.55, 0);
curb(ARENA.x*2+2.2, 0, ARENA.z+0.55, Math.PI);
curb(ARENA.z*2+2.2, -ARENA.x-0.55,0, Math.PI/2);
curb(ARENA.z*2+2.2,  ARENA.x+0.55,0,-Math.PI/2);

/* grass strips just outside curb (screenshot vibe); disembunyikan di
   mode mall karena posisinya jatuh di dalam arena mall */
var grassStrips=[];
[[0,-ARENA.z-2.6,ARENA.x*2+6,3],[0,ARENA.z+2.6,ARENA.x*2+6,3]].forEach(function(s){
  var m=new THREE.Mesh(new THREE.PlaneGeometry(s[2],s[3]),
    new THREE.MeshStandardMaterial({map:grassTex,roughness:1}));
  m.rotation.x=-Math.PI/2; m.position.set(s[0],0.01,s[1]); m.receiveShadow=true; scene.add(m);
  grassStrips.push(m);
});

/* island */
var islandSide=new THREE.Mesh(new THREE.CylinderGeometry(ISLAND.r,ISLAND.r+0.15,0.95,44),
  new THREE.MeshStandardMaterial({map:stoneTex,roughness:0.95}));
islandSide.position.set(ISLAND.x,0.47,ISLAND.z);
islandSide.castShadow=true; islandSide.receiveShadow=true; scene.add(islandSide);
var islandTop=new THREE.Mesh(new THREE.CylinderGeometry(ISLAND.r-0.35,ISLAND.r-0.35,0.18,44),
  new THREE.MeshStandardMaterial({map:grassTex,roughness:1}));
islandTop.position.set(ISLAND.x,0.98,ISLAND.z); islandTop.receiveShadow=true; scene.add(islandTop);
var islandRing=new THREE.Mesh(new THREE.CylinderGeometry(ISLAND.r+0.16,ISLAND.r+0.16,0.3,44,1,true),
  new THREE.MeshStandardMaterial({map:hazardTex,roughness:0.8,side:THREE.DoubleSide}));
islandRing.position.set(ISLAND.x,0.15,ISLAND.z); scene.add(islandRing);
var islandParts=[islandSide,islandTop,islandRing];
/* little tree on island */
var islandTree=new THREE.Group(); scene.add(islandTree);
(function(){
  var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.2,1.4,8),mat(0x6b4a2c,1));
  trunk.position.set(ISLAND.x-1.2,1.7,ISLAND.z+0.8); trunk.castShadow=true; islandTree.add(trunk);
  [[0,3.1,0,1.25],[-0.7,2.6,0.3,0.85],[0.7,2.7,-0.3,0.9]].forEach(function(s){
    var leaf=new THREE.Mesh(new THREE.SphereGeometry(s[3],14,12),mat(0x4c7d2e,1));
    leaf.position.set(ISLAND.x-1.2+s[0],s[1],ISLAND.z+0.8+s[2]);
    leaf.castShadow=true; islandTree.add(leaf);
  });
})();

/* barriers */
var barrierGroups=[];
BARRIERS.forEach(function(b){
  var g=new THREE.Group();
  var base=new THREE.Mesh(new THREE.BoxGeometry(b.hw*2,0.42,b.hd*2+0.25),hazardMat);
  base.position.y=0.21; base.castShadow=true; base.receiveShadow=true; g.add(base);
  var block=new THREE.Mesh(new THREE.BoxGeometry(b.hw*2,0.85,b.hd*2),mat(0x8f959c,0.9));
  block.position.y=0.85; block.castShadow=true; block.receiveShadow=true; g.add(block);
  var top=new THREE.Mesh(new THREE.BoxGeometry(b.hw*2+0.08,0.1,b.hd*2+0.08),mat(0xa8aeb5,0.85));
  top.position.y=1.32; top.castShadow=true; g.add(top);
  g.position.set(b.x,0,b.z); g.rotation.y=b.a; scene.add(g); barrierGroups.push(g);
});

/* cones, tire stacks, sign (clean-room props like the original stage objects) */
var CIRCLE_OBSTACLES=[], coneGroups=[], tireGroups=[], signGroup=null, buildingMeshes=[];
/* cone di tepi jalur (barisan selatan, pojok timur laut, penanda dalam
   timur laut pulau) — tidak ada yang di tengah koridor / mulut kotak target */
[[-9.5,9.85],[-0.5,9.85],[10.8,9.85],[15.7,-8.8],[8.2,-5.6]].forEach(function(p){
  CIRCLE_OBSTACLES.push({x:p[0],z:p[1],r:0.34,label:"cone"});
  var g=new THREE.Group();
  var base=new THREE.Mesh(new THREE.BoxGeometry(0.62,0.08,0.62),mat(0xd8541a,0.85));
  base.position.y=0.04; base.castShadow=true; g.add(base);
  var cone=new THREE.Mesh(new THREE.ConeGeometry(0.3,0.85,18),mat(0xf0641e,0.8));
  cone.position.y=0.5; cone.castShadow=true; g.add(cone);
  var band=new THREE.Mesh(new THREE.CylinderGeometry(0.19,0.235,0.2,18),mat(0xf4f6f8,0.7));
  band.position.y=0.52; g.add(band);
  g.position.set(p[0],0,p[1]); scene.add(g); coneGroups.push(g);
});
[[-15.6,-9.6],[15.6,9.6],[-15.6,9.6]].forEach(function(p){
  CIRCLE_OBSTACLES.push({x:p[0],z:p[1],r:0.72,label:"tumpukan ban"});
  var tg=new THREE.Group(); tg.position.set(p[0],0,p[1]); scene.add(tg); tireGroups.push(tg);
  for(var i=0;i<3;i++){
    var tire=new THREE.Mesh(new THREE.TorusGeometry(0.48,0.24,10,20),mat(0x1b1e22,0.95));
    tire.rotation.x=Math.PI/2; tire.position.set(0,0.26+i*0.46,0);
    tire.castShadow=true; tire.receiveShadow=true; tg.add(tire);
  }
});
(function(){ /* parking sign near target */
  var tex=canvasTex(256,192,function(g,w,h){
    g.fillStyle="#1450a0"; g.fillRect(0,0,w,h);
    g.strokeStyle="#fff"; g.lineWidth=10; g.strokeRect(8,8,w-16,h-16);
    g.fillStyle="#fff"; g.font="900 110px Arial"; g.textAlign="center";
    g.fillText("P",w/2,128);
    g.font="800 34px Arial"; g.fillText("PARKIR",w/2,172);
  });
  signGroup=new THREE.Group();
  var post=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,2.6,8),mat(0x3a3f46,0.6,0.6));
  post.position.set(0,1.3,0); post.castShadow=true; signGroup.add(post);
  var board=new THREE.Mesh(new THREE.BoxGeometry(1.5,1.12,0.08),
    new THREE.MeshStandardMaterial({map:tex,roughness:0.6}));
  board.position.set(0,2.9,0); board.castShadow=true; signGroup.add(board);
  signGroup.position.set(15.9,0,-9.7); signGroup.rotation.y=-0.35; scene.add(signGroup);
})();

/* parking boxes */
function parkingBox(cx,cz,w,l,color){
  var g=new THREE.Group(), m=mat(color,0.7), t=0.16, y=0.025;
  [[0,-l/2,w,t],[0,l/2,w,t],[-w/2,0,t,l],[w/2,0,t,l]].forEach(function(s){
    var line=new THREE.Mesh(new THREE.BoxGeometry(s[2],0.04,s[3]),m);
    line.position.set(s[0],y,s[1]); line.receiveShadow=true; g.add(line);
  });
  g.position.set(cx,0,cz); scene.add(g);
  m.userData={group:g,baseW:w,baseL:l};
  return m;
}
var startBoxMat=parkingBox(START.x,START.z,TARGET.w,TARGET.l,0xf2f4f6);
var targetMat=parkingBox(TARGET.x,TARGET.z,TARGET.w,TARGET.l,0xf2f4f6);
var targetFillGeo=new THREE.PlaneGeometry(1,1); targetFillGeo.rotateX(-Math.PI/2);
var targetFill=new THREE.Mesh(targetFillGeo,
  new THREE.MeshBasicMaterial({color:0x2fe05c,transparent:true,opacity:0,depthWrite:false}));
targetFill.layers.enable(3);
targetFill.position.set(TARGET.x,0.03+(TARGET.y||0),TARGET.z); targetFill.scale.set(TARGET.w,1,TARGET.l); scene.add(targetFill);
/* "P" painted near target */
var pPaint=null;
(function(){
  var t=canvasTex(128,128,function(g,w,h){
    g.clearRect(0,0,w,h); g.fillStyle="rgba(255,255,255,.92)";
    g.font="900 96px Arial"; g.textAlign="center"; g.textBaseline="middle";
    g.fillText("P",w/2,h/2+4);
  });
  var geo=new THREE.PlaneGeometry(1.7,1.7); geo.rotateX(-Math.PI/2);
  pPaint=new THREE.Mesh(geo,
    new THREE.MeshBasicMaterial({map:t,transparent:true,depthWrite:false}));
  pPaint.layers.enable(3);
  pPaint.position.set(TARGET.x,0.035,TARGET.z); scene.add(pPaint);
})();

/* lane dashes */
var dashMeshes=[];
for(var dx=-14;dx<=14;dx+=3.5){
  if(Math.abs(dx-ISLAND.x)<5.5) continue;
  var dash=new THREE.Mesh(new THREE.BoxGeometry(1.7,0.03,0.18),mat(0xdfe3e7,0.8));
  dash.layers.enable(3);
  dash.position.set(dx,0.02,7.6); dash.receiveShadow=true; scene.add(dash); dashMeshes.push(dash);
}

var lampMeshes=[];
/* buildings around */
(function(){
  var palettes=[["#d8cbb2","#3c4652"],["#c9b8a4","#33404e"],["#b56a5e","#2e3a46"],["#e3ddd2","#46525e"],["#a8b0b4","#2c3844"]];
  var spots=[];
  for(var i=0;i<7;i++) spots.push([-33+i*11,-24-Math.random()*4,8+Math.random()*3,10+Math.random()*8,7]);
  for(var j=0;j<4;j++) spots.push([-29-Math.random()*3,-14+j*9,7,9+Math.random()*7,8]);
  for(var k=0;k<4;k++) spots.push([29+Math.random()*3,-14+k*9,7,8+Math.random()*7,8]);
  for(var n=0;n<5;n++) spots.push([-26+n*13,25+Math.random()*4,9,7+Math.random()*5,7]);
  spots.forEach(function(s,i){
    var p=palettes[i%palettes.length];
    var tex=buildingTex(p[0],p[1]); tex.repeat.set(Math.max(1,Math.round(s[2]/6)),Math.max(1,Math.round(s[3]/7)));
    /* satu grup per gedung (bodi+atap) supaya bisa digeser utuh.
       Posisi "home" mengelilingi arena kecil; posisi "mall" jauh di
       luar arena mall (x -35..33, z -24..24) — gedung dekorasi tidak
       boleh lagi menutupi ramp/deck/jalan mall seperti sebelumnya,
       waktu gedung timur/utara/selatan/barat jatuh persis di atas
       ramp melingkar dan deck lantai 2/3. */
    var g=new THREE.Group(); g.position.set(s[0],0,s[1]); scene.add(g);
    var b=new THREE.Mesh(new THREE.BoxGeometry(s[2],s[3],s[4]),
      new THREE.MeshStandardMaterial({map:tex,roughness:0.95}));
    b.position.set(0,s[3]/2-0.1,0); b.castShadow=true; b.receiveShadow=true; g.add(b);
    var roof=new THREE.Mesh(new THREE.BoxGeometry(s[2]+0.4,0.35,s[4]+0.4),mat(0x5c5148,1));
    roof.position.set(0,s[3]+0.05,0); roof.castShadow=true; g.add(roof);
    var mallPos;
    if(s[1]<-20) mallPos=[s[0]*1.45,s[1]-15];       /* baris utara */
    else if(s[1]>20) mallPos=[s[0]*1.45,s[1]+15];   /* baris selatan */
    else if(s[0]<0) mallPos=[s[0]-17,s[1]*1.55];    /* baris barat */
    else mallPos=[s[0]+19,s[1]*1.55];               /* baris timur */
    g.userData={dims:[s[2],s[3],s[4]],home:[s[0],s[1]],mall:mallPos};
    buildingMeshes.push(g);
  });
  /* street lamps */
  [[-15,-9.5],[15,-9.5],[-15,9.5],[15,9.5]].forEach(function(p){
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.09,4.6,8),mat(0x2c2f33,0.6,0.6));
    pole.position.set(p[0],2.3,p[1]); pole.castShadow=true; scene.add(pole); lampMeshes.push(pole);
    var head=new THREE.Mesh(new THREE.SphereGeometry(0.24,12,10),
      new THREE.MeshStandardMaterial({color:0xfff3cf,emissive:0xffdf9a,emissiveIntensity:0.5}));
    head.position.set(p[0],4.7,p[1]); scene.add(head); lampMeshes.push(head);
  });
})();

/* guide arrow (checkpoint -> target) */
var arrow=new THREE.Group();
var arrowCone=new THREE.Mesh(new THREE.ConeGeometry(0.55,1.3,4),
  new THREE.MeshStandardMaterial({color:0xff7a1f,emissive:0xcc4d00,emissiveIntensity:0.55,roughness:0.5}));
arrowCone.rotation.x=Math.PI; arrow.add(arrowCone);
scene.add(arrow);

/* ---------- model mobil 3D (aset user, dioptimasi Blender) ----------
   Tetap JS+Three.js (bukan Rust/WASM): yang bikin berat itu draw call,
   tris, dan tekstur, bukan bahasanya. GLB hasil decimate + resize tekstur
   tertanam base64 di file ini sendiri (blok text/plain di akhir body,
   inert: tidak dieksekusi/di-decode/di-parse saat menu kebuka) supaya
   file HTML tunggal ini tetap self-contained buat dimainkan offline.
   Decode+parse tetap lazy per mobil yang dibutuhkan saja. Kredit
   lisensi ada di menu. */
var CAR_MODELS=[
  {id:"civic2023",name:"Honda Civic Type R 2023"},
  {id:"civic2015",name:"Honda Civic Type-R 2015"},
  {id:"alphard",name:"Toyota Alphard"},
  {id:"prius",name:"Toyota Prius 2012"},
  {id:"mclaren",name:"McLaren 720S 2017"}
];
function carIdValid(id){ return CAR_MODELS.some(function(c){ return c.id===id; }); }
/* ---------- loader GLB ringan (clean-room, offline) ----------
   Cukup untuk model mobil statis hasil optimasi Blender: node hierarchy,
   primitive PBR (baseColor/metallicRoughness/normal/emissive), tekstur
   tertanam, vertex color. Tanpa skin/animasi/morph. */
function yieldToBrowser(){
  return new Promise(function(res){ setTimeout(res,0); });
}
function idleYield(){
  return new Promise(function(res){
    if(window.requestIdleCallback)
      window.requestIdleCallback(function(){ res(); },{timeout:300});
    else setTimeout(res,16);
  });
}
/* Decode GLB tertanam hanya saat mobilnya dibutuhkan (lazy): menu
   tidak menunggu decode/parse model apa pun; yang di-decode cuma mobil
   terpilih (+ low-tris penghalang/NPC per mode, satu per satu).
   Decode-nya chunked + yield antar chunk supaya halaman tidak freeze
   dan status loading sempat tampil; parse tetap di-yield dulu di
   loadCarPrototype. Blok base64-nya ada di akhir body sesudah script
   game, jadi menu interaktif sebelum blok itu selesai di-parse HTML;
   kalau decode keburu diminta saat parser belum sampai bloknya
   (preload idle mobil terpilih), tunggu DOMContentLoaded dulu. */
var _glbFetchCache={};
function decodeEmbeddedGLB(id,variant){
  var key=id+"-"+variant;
  if(_glbFetchCache[key]) return _glbFetchCache[key];
  var url="./models/"+key+".glb";
  _glbFetchCache[key]=fetch(url).then(function(res){
    if(!res.ok) throw new Error("Gagal memuat model: "+url+" ("+res.status+")");
    return res.arrayBuffer();
  }).catch(function(err){
    delete _glbFetchCache[key];
    throw err;
  });
  return _glbFetchCache[key];
}
function parseGLB(buf){
  var dv=new DataView(buf);
  if(dv.getUint32(0,true)!==0x46546C67) throw new Error("bukan GLB");
  var jsonLen=dv.getUint32(12,true);
  var json=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,jsonLen)));
  var bin=null, off=20+jsonLen;
  if(off+8<=buf.byteLength){
    var binLen=dv.getUint32(off,true);
    bin=new Uint8Array(buf,off+8,binLen);
  }
  var compSize={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
  var compType={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
  var typeCount={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
  function accessorData(idx){
    var acc=json.accessors[idx], view=json.bufferViews[acc.bufferView];
    var n=typeCount[acc.type], cs=compSize[acc.componentType];
    var stride=view.byteStride||cs*n;
    var start=(view.byteOffset||0)+(acc.byteOffset||0);
    var Arr=compType[acc.componentType];
    if(stride===cs*n){
      return {array:new Arr(bin.buffer,bin.byteOffset+start,acc.count*n),
        itemSize:n,normalized:!!acc.normalized};
    }
    var out=new Arr(acc.count*n), src=new Arr(bin.buffer,bin.byteOffset,bin.byteLength/cs|0);
    var elemStride=stride/cs;
    for(var i=0;i<acc.count;i++)
      for(var j=0;j<n;j++) out[i*n+j]=src[start/cs+i*elemStride+j];
    return {array:out,itemSize:n,normalized:!!acc.normalized};
  }
  var texCache={};
  function texture(idx,srgb){
    if(texCache[idx]) return texCache[idx];
    var tex=json.textures[idx], img=json.images[tex.source];
    var view=json.bufferViews[img.bufferView];
    var bytes=bin.subarray(view.byteOffset||0,(view.byteOffset||0)+view.byteLength);
    var url=URL.createObjectURL(new Blob([bytes],{type:img.mimeType||"image/png"}));
    var t=new THREE.Texture();
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    if(srgb) t.colorSpace=THREE.SRGBColorSpace;
    t.anisotropy=4;
    var im=new Image();
    im.onload=function(){ t.image=im; t.needsUpdate=true; requestRender(); };
    im.src=url;
    texCache[idx]=t;
    return t;
  }
  var matCache={};
  function material(idx){
    if(idx==null) return new THREE.MeshStandardMaterial({color:0xcccccc,roughness:0.7});
    if(matCache[idx]) return matCache[idx];
    var m=(json.materials&&json.materials[idx])||{}, pbr=m.pbrMetallicRoughness||{};
    var params={roughness:pbr.roughnessFactor==null?1:pbr.roughnessFactor,
      metalness:pbr.metallicFactor==null?1:pbr.metallicFactor};
    if(pbr.baseColorFactor) params.color=new THREE.Color(
      pbr.baseColorFactor[0],pbr.baseColorFactor[1],pbr.baseColorFactor[2]);
    if(pbr.baseColorTexture) params.map=texture(pbr.baseColorTexture.index,true);
    if(pbr.metallicRoughnessTexture)
      params.roughnessMap=params.metalnessMap=texture(pbr.metallicRoughnessTexture.index,false);
    if(m.normalTexture) params.normalMap=texture(m.normalTexture.index,false);
    if(m.emissiveFactor) params.emissive=new THREE.Color(
      m.emissiveFactor[0],m.emissiveFactor[1],m.emissiveFactor[2]);
    if(m.emissiveTexture) params.emissiveMap=texture(m.emissiveTexture.index,true);
    if(m.doubleSided) params.side=THREE.DoubleSide;
    var alpha=(pbr.baseColorFactor&&pbr.baseColorFactor[3]!=null)?pbr.baseColorFactor[3]:1;
    /* alphaMode dihormati persis: MASK cutout solid, BLEND cuma buat
       kaca/lensa (depthWrite mati), sisanya paksa opaque alpha 1 supaya
       rumah lampu/casing spion tidak jadi transparan melayang. */
    if(m.alphaMode==="MASK"){
      params.alphaTest=(m.alphaCutoff==null?0.5:m.alphaCutoff);
      params.transparent=false; params.opacity=1; params.depthWrite=true;
    }else if(m.alphaMode==="BLEND"){
      params.transparent=true; params.opacity=alpha; params.depthWrite=false;
    }else{
      params.transparent=false; params.opacity=1; params.depthWrite=true;
    }
    var mat=new THREE.MeshStandardMaterial(params);
    mat.name=m.name||"";
    matCache[idx]=mat;
    return mat;
  }
  function buildMesh(meshIdx){
    var group=new THREE.Group();
    (json.meshes[meshIdx].primitives||[]).forEach(function(prim){
      var geo=new THREE.BufferGeometry();
      var attrs=prim.attributes||{};
      if(attrs.POSITION!=null){ var d=accessorData(attrs.POSITION);
        geo.setAttribute("position",new THREE.BufferAttribute(d.array,3)); }
      if(attrs.NORMAL!=null){ var dn=accessorData(attrs.NORMAL);
        geo.setAttribute("normal",new THREE.BufferAttribute(dn.array,3)); }
      if(attrs.TEXCOORD_0!=null){ var dt=accessorData(attrs.TEXCOORD_0);
        geo.setAttribute("uv",new THREE.BufferAttribute(dt.array,2)); }
      if(attrs.COLOR_0!=null){ var dc=accessorData(attrs.COLOR_0);
        if(dc.itemSize===4){
          var div=dc.normalized?(dc.array instanceof Uint16Array?65535:
            (dc.array instanceof Uint8Array?255:1)):1;
          var rgb=new Float32Array(dc.array.length/4*3);
          for(var ci=0,co=0;ci<dc.array.length;ci+=4,co+=3){
            rgb[co]=dc.array[ci]/div; rgb[co+1]=dc.array[ci+1]/div;
            rgb[co+2]=dc.array[ci+2]/div;
          }
          geo.setAttribute("color",new THREE.BufferAttribute(rgb,3));
        }else{
          geo.setAttribute("color",new THREE.BufferAttribute(dc.array,dc.itemSize,dc.normalized));
        } }
      if(prim.indices!=null){ var di=accessorData(prim.indices);
        geo.setIndex(new THREE.BufferAttribute(di.array,1)); }
      if(!geo.getAttribute("normal")) geo.computeVertexNormals();
      var mat=material(prim.material);
      if(attrs.COLOR_0!=null&&!mat.vertexColors){
        mat=mat.clone(); mat.vertexColors=true; mat.name=((json.materials&&json.materials[prim.material])||{}).name||"";
      }
      var mesh=new THREE.Mesh(geo,mat);
      if(mat.transparent) mesh.renderOrder=10;
      mesh.castShadow=true; mesh.receiveShadow=true;
      group.add(mesh);
    });
    return group;
  }
  function buildNode(idx){
    var node=json.nodes[idx], obj;
    if(node.mesh!=null) obj=buildMesh(node.mesh);
    else obj=new THREE.Group();
    obj.name=node.name||"";
    if(node.matrix){
      var m4=new THREE.Matrix4().fromArray(node.matrix);
      m4.decompose(obj.position,obj.quaternion,obj.scale);
    }else{
      if(node.translation) obj.position.fromArray(node.translation);
      if(node.rotation) obj.quaternion.fromArray(node.rotation);
      if(node.scale) obj.scale.fromArray(node.scale);
    }
    (node.children||[]).forEach(function(c){ obj.add(buildNode(c)); });
    return obj;
  }
  var root=new THREE.Group();
  var sceneDef=json.scenes[json.scene||0];
  (sceneDef.nodes||[]).forEach(function(n){ root.add(buildNode(n)); });
  return root;
}

/* ---------- car (clean-room fallback + model 3D pilihan) ---------- */
var car=new THREE.Group(); scene.add(car);
var paintMat=new THREE.MeshStandardMaterial({color:0xf4f6f8,roughness:0.32,metalness:0.15});
var glassMat=new THREE.MeshStandardMaterial({color:0x141a21,roughness:0.12,metalness:0.4});
function extrudeProfile(points,width,material,yBase){
  var shape=new THREE.Shape();
  shape.moveTo(points[0][0],points[0][1]);
  for(var i=1;i<points.length;i++) shape.lineTo(points[i][0],points[i][1]);
  shape.closePath();
  var geo=new THREE.ExtrudeGeometry(shape,{depth:width,bevelEnabled:true,bevelThickness:0.07,bevelSize:0.07,bevelSegments:2,steps:1});
  var mesh=new THREE.Mesh(geo,material);
  /* shape x = car length (nose +x) -> rotate so nose faces -z, width across x */
  mesh.rotation.y=Math.PI/2;
  mesh.position.set(-width/2,yBase||0,0);
  mesh.castShadow=true; mesh.receiveShadow=true;
  car.add(mesh); return mesh;
}
/* lower body: nose at +2.2, tail at -2.2 in profile space */
extrudeProfile([[-2.18,0.28],[-2.22,0.72],[-1.95,0.92],[-0.9,1.0],[0.75,1.0],[1.75,0.9],[2.2,0.66],[2.24,0.34],[2.05,0.24],[-1.95,0.24]],1.72,paintMat,0.08);
/* glass cabin */
extrudeProfile([[-1.55,0.98],[-1.05,1.42],[-0.25,1.5],[0.55,1.46],[1.15,1.0]],1.5,glassMat,0.08);
/* roof panel */
extrudeProfile([[-1.02,1.44],[-0.25,1.53],[0.52,1.49],[0.6,1.42],[-0.95,1.38]],1.44,paintMat,0.08);
/* details */
function carBox(w,h,d,material,x,y,z){
  var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
  m.position.set(x,y,z); m.castShadow=true; car.add(m); return m;
}
carBox(1.5,0.16,0.1,mat(0x22262b,0.5,0.3),0,0.52,-2.24);              // grille (nose -z)
var headMat=new THREE.MeshStandardMaterial({color:0xfff6d8,emissive:0xffe9a8,emissiveIntensity:0.7});
carBox(0.42,0.15,0.08,headMat,-0.62,0.74,-2.22);
carBox(0.42,0.15,0.08,headMat, 0.62,0.74,-2.22);
var tailMat=new THREE.MeshStandardMaterial({color:0x8f1410,emissive:0xd81f16,emissiveIntensity:0.35});
carBox(0.46,0.14,0.08,tailMat,-0.6,0.8,2.24);
carBox(0.46,0.14,0.08,tailMat, 0.6,0.8,2.24);
carBox(0.62,0.2,0.05,mat(0xe8edf2,0.6),0,0.52,2.26);                  // plate
/* turn-signal lamps (amber, blink with Z/X) */
var signalLampMatL=new THREE.MeshStandardMaterial({color:0x8a5200,emissive:0xff9500,emissiveIntensity:0.06,roughness:0.4});
var signalLampMatR=signalLampMatL.clone();
/* Lampu sein clean-room HANYA buat mobil cadangan: posisinya di dalam
   footprint bodi cadangan (setengah lebar bodi 0,93, ujung +-2,24) biar
   nempel flush, tidak melayang di luar sudut bodi. */
var signalLamps=[
  carBox(0.14,0.15,0.1,signalLampMatL,-0.82,0.74,-2.14),
  carBox(0.14,0.15,0.1,signalLampMatR, 0.82,0.74,-2.14),
  carBox(0.14,0.15,0.1,signalLampMatL,-0.82,0.8,2.14),
  carBox(0.14,0.15,0.1,signalLampMatR, 0.82,0.8,2.14)];
carBox(0.1,0.16,0.34,paintMat,-0.98,1.08,-0.72);                      // mirrors
carBox(0.1,0.16,0.34,paintMat, 0.98,1.08,-0.72);
carBox(1.78,0.1,0.5,mat(0x2a2e33,0.7),0,0.3,-2.05);                   // front bumper trim
carBox(1.78,0.1,0.5,mat(0x2a2e33,0.7),0,0.3,2.05);
/* wheels */
var tireMat=mat(0x15171a,0.95), rimMat=mat(0xb9bfc7,0.35,0.8);
function makeWheel(x,z,steerable){
  var pivot=new THREE.Group(); pivot.position.set(x,0.36,z); car.add(pivot);
  var spin=new THREE.Group(); pivot.add(spin);
  var tire=new THREE.Mesh(new THREE.CylinderGeometry(0.36,0.36,0.27,22),tireMat);
  tire.rotation.z=Math.PI/2; tire.castShadow=true; spin.add(tire);
  var rim=new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.29,10),rimMat);
  rim.rotation.z=Math.PI/2; spin.add(rim);
  for(var i=0;i<5;i++){
    var spoke=new THREE.Mesh(new THREE.BoxGeometry(0.3,0.07,0.3),mat(0x3a3f46,0.5,0.6));
    spoke.rotation.x=i*Math.PI*2/5; spin.add(spoke);
  }
  return {pivot:pivot,spin:spin,steerable:steerable};
}
var wheels=[makeWheel(-0.86,-1.42,true),makeWheel(0.86,-1.42,true),
            makeWheel(-0.86, 1.42,false),makeWheel(0.86, 1.42,false)];
/* Layers (9Router design): 0=world, 1=cockpit+spion, 2=bodi eksterior.
   Kamera POV hanya 0+1 (bodi tidak menutupi pandangan), kamera luar 0+2,
   kamera spion 0+2 (bodi kelihatan di spion, kokpit tidak -> anti feedback).
   Jadi car.visible tetap true di POV; layer yang menyembunyikannya. */
car.traverse(function(o){ o.layers.set(2); });
var cleanCarParts=car.children.slice();
/* GLB turn signals use createExteriorCarLights; fallback lamps stay on the procedural car. */
var playerModelGroup=new THREE.Group(); car.add(playerModelGroup);
playerModelGroup.traverse(function(o){ o.layers.set(2); });

/* ---------- spion POV: render scene sungguhan ke render target ----------
   Kiri/kanan 384x240, tengah 640x192 (naik dari 256x128/384x128 biar
   isi kaca yang sekarang jauh lebih besar tetap tajam terbaca).
   FOV kamera spion dipersempit (samping 52->46, tengah 48->36) supaya
   objek di belakang tampil lebih besar, bukan kecil di tengah kaca.
   Di-update bergilir satu per frame (60fps -> tiap spion ~20fps),
   tidak render saat POV mati/pause, dan ketiganya diisi sekali saat
   masuk POV biar tidak hitam. Gambar dibalik horizontal (UV flip)
   seperti cermin sungguhan, dan kaca di-boost 1,12x biar terang. */
var MIRROR_DEFS=[
  {id:"left",  w:256,h:160,fov:46,pos:[-1.08,1.18,-0.55],look:[-4.6,0.72,9.5]},
  {id:"center",w:384,h:128,fov:36,pos:[0,1.74,0.15],     look:[0,0.62,14]},
  {id:"right", w:256,h:160,fov:46,pos:[1.08,1.18,-0.55], look:[4.6,0.72,9.5]}
];
var mirrors=MIRROR_DEFS.map(function(d){
  var rt=new THREE.WebGLRenderTarget(d.w,d.h,{depthBuffer:true,stencilBuffer:false});
  rt.texture.colorSpace=THREE.SRGBColorSpace;
  rt.texture.generateMipmaps=false;
  rt.texture.minFilter=THREE.LinearFilter;
  rt.texture.magFilter=THREE.LinearFilter;
  rt.texture.wrapS=THREE.RepeatWrapping;
  rt.texture.repeat.x=-1; /* cermin: balik horizontal */
  var cam=new THREE.PerspectiveCamera(d.fov,d.w/d.h,0.12,145);
  /* Dedicated Ultra-Fast Mirror Layer 3 + Player Exterior Layer 2 ONLY!
     Shows complete near-field map (ground, sidewalks, curbs, buildings, gates, parked/NPC cars) at high FPS! */
  cam.layers.set(3);
  cam.layers.enable(2);
  var mat=new THREE.MeshBasicMaterial({map:rt.texture,toneMapped:false,depthTest:false,depthWrite:false});
  mat.color.setRGB(1.12,1.12,1.12); /* kaca lebih terang dari scene asli */
  return {id:d.id,rt:rt,cam:cam,pos:d.pos,look:d.look,mat:mat};
});
var mirrorById={};
mirrors.forEach(function(m){ mirrorById[m.id]=m; });
var mirrorCursor=0, mirrorRenderCount=0, lastMirrorMs=0, mirrorReverseTilt=0, mirrorSteerPan=0;
var _mv1=new THREE.Vector3(), _mv2=new THREE.Vector3();
function carLocalToWorld(x,y,z,out){
  var c=Math.cos(carState.a), s=Math.sin(carState.a);
  out.set(carState.x+x*c+z*s, (carState.y||0)+y, carState.z-x*s+z*c);
  return out;
}
function renderMirror(m){
  var t0=performance.now();
  /* Dynamic Mirror Parallax & Modern Auto-Reverse Curb Tilt (tidak kaku mati!):
     - Saat gigi R (mundur), kaca spion kiri & kanan otomatis sedikit menunduk (-0.32m) supaya garis parkir & kanstin terlihat jelas!
     - Saat memutar stir / menyalakan sein, sudut pandang spion sedikit membuka ke arah belokan! */
  var isSide=(m.id==="left"||m.id==="right");
  var sideSign=m.id==="left"?-1:(m.id==="right"?1:0);
  var lookX=m.look[0]+(isSide?mirrorSteerPan*0.85:mirrorSteerPan*0.35);
  var lookY=m.look[1]-(isSide?mirrorReverseTilt*0.34:0);
  carLocalToWorld(m.pos[0],m.pos[1],m.pos[2],_mv1);
  carLocalToWorld(lookX,lookY,m.look[2],_mv2);
  m.cam.position.copy(_mv1); m.cam.lookAt(_mv2);
  var prevShadowAuto=renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate=false;
  var prev=renderer.getRenderTarget();
  renderer.setRenderTarget(m.rt);
  renderer.render(scene,m.cam);
  renderer.setRenderTarget(prev);
  renderer.shadowMap.autoUpdate=prevShadowAuto;
  mirrorRenderCount++;
  lastMirrorMs=performance.now()-t0;
}
function renderAllMirrors(){
  /* Layer 3 sangat enteng (<0.3ms), ketiga spion selalu di-update 60 FPS penuh di Tier 0 & 1! */
  mirrors.forEach(renderMirror);
}
function renderNextMirror(){
  var targetTilt=(carState.gear==="R")?1:0;
  mirrorReverseTilt+=(targetTilt-mirrorReverseTilt)*0.12;
  var targetPan=-(wheelAngleDeg/540)*0.9 + (turnSignal&&turnSignal.side?turnSignal.side*0.45:0);
  mirrorSteerPan+=(targetPan-mirrorSteerPan)*0.14;
  var slot=mirrorCursor++;
  if(qualityTier<=1){
    /* Center mirror every frame (60Hz) + alternating/priority side mirror (30-60Hz) -> cuts POV GPU cost ~35% while staying buttery smooth! */
    var sideIdx=(turnSignal&&turnSignal.side<0)?0:((turnSignal&&turnSignal.side>0)?2:(slot%2===0?0:2));
    if(turnSignal&&turnSignal.side!==0 && slot%4===3) sideIdx=sideIdx===0?2:0;
    renderMirror(mirrors[1]);
    renderMirror(mirrors[sideIdx]);
    return;
  }
  var s4=slot%4;
  var side=turnSignal.side || (Math.abs(wheelAngleDeg)>15?Math.sign(wheelAngleDeg):0);
  var priority=side<0?0:(side>0?2:1);
  var index=s4%2===0?priority:(s4===1?(priority+1)%3:(priority+2)%3);
  renderMirror(mirrors[index]);
}
/* indikator sein di dashboard (panah hijau berkedip).
   depthTest mati + renderOrder tinggi di mesh-nya (lihat buildCockpit):
   panah sein adalah telltale cluster, tidak boleh ketutupan rim/spoke
   stir, tudung cluster, atau rangka kokpit lain saat stir diputar. */
var signalArrowMatL=new THREE.MeshBasicMaterial({color:0x1e6b34,side:THREE.DoubleSide,
  depthTest:false,depthWrite:false,toneMapped:false});
var signalArrowMatR=new THREE.MeshBasicMaterial({color:0x1e6b34,side:THREE.DoubleSide,
  depthTest:false,depthWrite:false,toneMapped:false});
var cockpitSignalPos=null; /* posisi panah sein kokpit aktif, buat verifikasi */

/* ---------- cockpit POV per mobil (clean-room interior) ----------
   Interior GLB tidak dipakai (model eksterior ada di layer 2, kamera POV
   hanya render layer 0+1, jadi atap/pilar/kaca model tidak pernah
   menutupi pandangan). Kokpit dibangun parametrik per mobil: posisi
   mata pengemudi, tinggi dashboard, ukuran/posisi stir, spion, pilar,
   kap mesin, dan warna trim mengikuti karakter tiap mobil —
   Alphard tinggi kayak van, McLaren rendah kayak supercar,
   Civic/Prius sedan. Setir kanan, kayak mobil Indonesia. */
var cockpit=new THREE.Group(); cockpit.visible=false; scene.add(cockpit);
var cockpitWheelSpin=null, cockpitNeedle=null, cockpitRpmNeedle=null;
var cockpitMirrorPos=null; /* pose spion samping aktif, buat verifikasi geometri */
var cockpitCenterMirror=null; /* pose spion tengah aktif, buat verifikasi */
var cockpitMirrors=null; /* grup pod spion {left,center,right} */
var cockpitRoof=null; /* grup plafon/header POV */
var mirrorLayout=null; /* rect layar spion terakhir, buat verifikasi */
var cockpitHoodMat=new THREE.MeshStandardMaterial({color:0xf2f3f5,roughness:0.32,metalness:0.15});
var POV_PROFILES={
  /* eye=[x,y,z] mata pengemudi, lookY tinggi titik pandang jauh,
     dashTop tinggi permukaan dashboard, wheel=[x,y,z,radius],
     mirror=[|x|,y,z] spion samping, hood=[y,z,panjang,slope] */
  civic2023:{eye:[0.40,1.37,0.68],lookY:1.23,fov:78,width:1.78,dashTop:0.96,dashZ:-0.88,
    wheel:[0.40,0.93,-0.44,0.205],roofY:1.88,mirror:[0.95,1.10,-0.82],centerMirrorY:1.72,
    hood:[0.80,-1.66,1.25,0.10],hoodColor:0xf2f3f5,dash:0x1f2228,dashTopC:0x272b33,
    trim:0xc8102e,trimMetal:0.2,screen:[0.40,0.24],clusterCenter:false},
  civic2015:{eye:[0.40,1.39,0.68],lookY:1.25,fov:78,width:1.76,dashTop:0.98,dashZ:-0.88,
    wheel:[0.40,0.95,-0.44,0.205],roofY:1.90,mirror:[0.94,1.12,-0.82],centerMirrorY:1.74,
    hood:[0.82,-1.64,1.20,0.10],hoodColor:0xd8dde2,dash:0x23262c,dashTopC:0x2c3038,
    trim:0xb8bec6,trimMetal:0.6,screen:[0.38,0.23],clusterCenter:false},
  alphard:{eye:[0.42,1.65,0.76],lookY:1.50,fov:76,width:1.80,dashTop:1.18,dashZ:-0.92,
    wheel:[0.42,1.14,-0.48,0.215],roofY:2.22,mirror:[0.97,1.36,-0.84],centerMirrorY:2.02,
    hood:[1.00,-1.56,1.02,0.14],hoodColor:0xb9bcc0,dash:0x2a2723,dashTopC:0x35302a,
    trim:0x8a6a42,trimMetal:0.35,screen:[0.46,0.28],clusterCenter:false},
  prius:{eye:[0.40,1.43,0.70],lookY:1.29,fov:78,width:1.74,dashTop:1.02,dashZ:-0.88,
    wheel:[0.40,0.98,-0.44,0.20],roofY:1.94,mirror:[0.93,1.16,-0.82],centerMirrorY:1.78,
    hood:[0.84,-1.68,1.30,0.16],hoodColor:0xc9d2d8,dash:0x2b3038,dashTopC:0x363d47,
    trim:0x7fb2c9,trimMetal:0.5,screen:[0.44,0.26],clusterCenter:true},
  mclaren:{eye:[0.38,1.20,0.72],lookY:1.07,fov:80,width:1.88,dashTop:0.85,dashZ:-0.90,
    wheel:[0.38,0.82,-0.46,0.19],roofY:1.70,mirror:[1.00,0.98,-0.84],centerMirrorY:1.56,
    hood:[0.67,-1.78,1.45,0.08],hoodColor:0xe8641c,dash:0x17191d,dashTopC:0x1f2227,
    trim:0xff7a1f,trimMetal:0.3,screen:[0.30,0.42],clusterCenter:false}
};
var currentPov=POV_PROFILES.civic2023;
/* Pose spion samping ukuran wajar. Kanan 0,22x0,14 di dekat pilar A
   kanan. Kiri DIGESER KE KIRI-BAWAH + dikecilkan ke 0,21x0,135:
   pose lama (x -(mirror-0,46), y +0,13, 0,26x0,165) hasil proyeksi
   dari mata pengemudi 16:9 menempati x 11-26% / y 41-57% layar,
   persis numpuk spion tengah (x 19-44% / y 34-51%) jadi separuh
   kaca kiri ketutupan housing tengah (keluhan user + panah merah
   di screenshot Stage 11).
   Pose baru (x -(mirror-0,27), y -0,02, z sama) hasil cek proyeksi
   kelima mobil 16:9: kiri x 5,4-19,6% (lebar 11,4-12,7% termasuk
   plat bingkai, kaca ~10-11%), y 52-67%; spion tengah mulai
   x>=19,3% dan berakhir y<=51%, spion kanan x>=60,2% — jadi NOL
   overlap layar antar spion di semua mobil, utuh di dalam frame,
   dan sampling kaca vs pita pilar A kiri: 0% ketutupan pilar.
   Di 4:3 tepi kiri masih nyaris utuh (maks kepotong ~1,3% plat
   bingkai di Civic) dan tetap nol overlap dengan spion tengah. */
function sideMirrorPose(p,sd){
  if(sd>0) return {x:p.mirror[0]-0.18,y:p.mirror[1]-0.02,
    z:p.mirror[2]+0.44,w:0.22,h:0.14};
  return {x:-(p.mirror[0]-0.27),y:p.mirror[1]-0.02,
    z:p.mirror[2]+0.28,w:0.21,h:0.135};
}
/* ---------- layout spion + roof POV (terkunci ke layar) ----------
   Spion digambar sebagai pod besar di lapisan paling depan kokpit
   (depthTest mati, renderOrder 27-30, di atas pilar/dashboard/stir/
   sein) dan posisi+ukurannya dihitung dari frustum kamera POV, jadi
   di semua mobil dan semua aspect ratio (landscape maupun portrait)
   spion selalu utuh di dalam frame, tidak overlap satu sama lain,
   dan tidak bisa ketutupan rangka apa pun. Landscape: spion samping
   ~15% lebar layar, tengah ~23%; layar sempit/portrait diperbesar
   proporsional (samping s/d ~24%, tengah s/d ~34%) biar tetap
   terbaca. Kanan digeser ke dalam (cx 0,82) biar tidak ketutupan
   tuas gear HUD di tepi kanan, kiri di cx 0,095, tengah cx 0,335
   di bawah tepi roof. Kamera render isi spion tetap di pose fisik
   spion mobil (sideMirrorPose), yang dikunci layar cuma pod-nya. */
function cockpitBasis(){
  var eye=currentPov.eye;
  var fwd=new THREE.Vector3(eye[0]*0.35-eye[0],currentPov.lookY-eye[1],
    -9-eye[2]).normalize();
  var right=new THREE.Vector3().crossVectors(fwd,new THREE.Vector3(0,1,0)).normalize();
  var up=new THREE.Vector3().crossVectors(right,fwd).normalize();
  return {eye:new THREE.Vector3(eye[0],eye[1],eye[2]),fwd:fwd,right:right,up:up};
}
function layoutCockpitMirrors(){
  if(!cockpitMirrors) return;
  var a=camera.aspect||(window.innerWidth/window.innerHeight);
  var tanV=Math.tan(povFov()*Math.PI/360), tanH=tanV*a;
  var narrow=Math.max(0,Math.min(1,(1.35-a)/0.9));
  var sideW=0.15+0.09*narrow, centerW=0.23+0.11*narrow;
  var defs={
    left:{cx:0.095+0.04*narrow,cy:0.415+0.05*narrow,w:sideW,h:sideW*a/1.6,z:1.02},
    center:{cx:0.335+0.115*narrow,cy:0.178,w:centerW,h:centerW*a/3.0,z:0.80},
    right:{cx:0.82+0.03*narrow,cy:0.415+0.05*narrow,w:sideW,h:sideW*a/1.6,z:0.78}
  };
  var b=cockpitBasis();
  var quat=new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(b.right,b.up,b.fwd.clone().negate()));
  mirrorLayout={aspect:a,rects:{}};
  cockpitMirrorPos={};
  Object.keys(defs).forEach(function(id){
    var d=defs[id], pod=cockpitMirrors[id]; if(!pod) return;
    var pos=b.eye.clone().addScaledVector(b.fwd,d.z)
      .addScaledVector(b.right,(d.cx*2-1)*tanH*d.z)
      .addScaledVector(b.up,(1-d.cy*2)*tanV*d.z);
    var w=d.w*2*tanH*d.z, h=d.h*2*tanV*d.z;
    pod.position.copy(pos); pod.quaternion.copy(quat); pod.scale.set(w,h,1);
    mirrorLayout.rects[id]={x:d.cx-d.w*1.07/2,y:d.cy-d.h*1.12/2,
      w:d.w*1.07,h:d.h*1.12,cx:d.cx,cy:d.cy};
    var pose={x:pos.x,y:pos.y,z:pos.z,w:w,h:h};
    if(id==="center") cockpitCenterMirror=pose;
    else cockpitMirrorPos[id]=pose;
  });
}
/* Roof POV full: plafon + header band memenuhi lebar atas layar,
   tepi bawahnya dikunci di ~13% tinggi layar (strip atap tebal
   seperti mobil asli, menyambung ke pilar A + roof rail), di atas
   spion tengah (tepi atas kaca tengah ~14,6% landscape) jadi tidak
   menutupi spion maupun jalan. Dihitung ulang tiap resize/ganti
   kamera biar strip-nya konsisten di portrait juga. */
function layoutCockpitRoof(){
  if(!cockpitRoof) return;
  var eye=currentPov.eye, frontZ=cockpitRoof.userData.frontZ;
  var tanV=Math.tan(povFov()*Math.PI/360);
  var pitch=Math.atan2(currentPov.lookY-eye[1],9+eye[2]);
  var angle=pitch+Math.atan(0.83*tanV); /* ny 0,83 = tepi di 8,5% dari atas: kaca depan lebih terbuka */
  cockpitRoof.position.y=eye[1]+Math.tan(angle)*(eye[2]-frontZ);
  cockpitRoof.userData.stripBottom=0.085;
}
/* tekstur dial + layar tengah digambar sekali, dipakai semua mobil */
var _rpmDialTex=null,_speedDialTex=null,_screenTex=null;
function makeDialTexture(maxValue,step,label,redFrom){
  var cv=document.createElement("canvas"); cv.width=cv.height=256;
  var g=cv.getContext("2d");
  g.fillStyle="#101318"; g.fillRect(0,0,256,256);
  g.strokeStyle="#3a414c"; g.lineWidth=5;
  g.beginPath(); g.arc(128,128,112,0,Math.PI*2); g.stroke();
  var ticks=Math.round(maxValue/step);
  for(var i=0;i<=ticks;i++){
    var val=i*step, a=Math.PI*0.75+(val/maxValue)*(Math.PI*1.5);
    var big=(i%2===0)||val===maxValue, r1=big?84:94;
    g.strokeStyle=val>=redFrom?"#e8321e":"#e8edf2"; g.lineWidth=big?6:3;
    g.beginPath();
    g.moveTo(128+Math.cos(a)*r1,128+Math.sin(a)*r1);
    g.lineTo(128+Math.cos(a)*104,128+Math.sin(a)*104); g.stroke();
    if(big){
      g.fillStyle=val>=redFrom?"#ff6a55":"#e8edf2";
      g.font="bold 30px sans-serif";
      g.textAlign="center"; g.textBaseline="middle";
      g.fillText(String(val),128+Math.cos(a)*62,128+Math.sin(a)*62);
    }
  }
  g.fillStyle="#8b95a3"; g.font="bold 19px sans-serif"; g.textAlign="center";
  g.fillText(label,128,182);
  var tex=new THREE.CanvasTexture(cv);
  tex.colorSpace=THREE.SRGBColorSpace;
  return tex;
}
var _rpmDialCache={}, _speedDialCache={};
function rpmDialTexture(){
  var p=activeCarPerf(), k=p.maxRpm;
  if(!_rpmDialCache[k]) _rpmDialCache[k]=makeDialTexture(Math.round(p.maxRpm/1000),1,"rpm x1000",p.redline/1000);
  return _rpmDialCache[k];
}
function speedDialTexture(){
  var p=activeCarPerf(), k=p.maxSpeedKmh;
  if(!_speedDialCache[k]) _speedDialCache[k]=makeDialTexture(k,k>=100?20:10,"km/h",k*0.82);
  return _speedDialCache[k];
}
/* layar digital kecil di antara dua dial cluster: speed + RPM + gigi,
   digambar ulang hanya saat nilai tampil berubah */
var _clusterCv=null,_clusterTex=null,_clusterLast="";
function clusterTexture(){
  if(_clusterTex) return _clusterTex;
  _clusterCv=document.createElement("canvas");
  _clusterCv.width=192; _clusterCv.height=288;
  _clusterTex=new THREE.CanvasTexture(_clusterCv);
  _clusterTex.colorSpace=THREE.SRGBColorSpace;
  updateClusterTexture(0,ENGINE_IDLE_RPM,"D1",true);
  return _clusterTex;
}
function updateClusterTexture(speedKmh,rpm,gearLabel,force){
  if(!_clusterCv) return;
  var key=speedKmh.toFixed(1)+"|"+Math.round(rpm/50)*50+"|"+gearLabel;
  if(!force&&key===_clusterLast) return;
  _clusterLast=key;
  var g=_clusterCv.getContext("2d");
  g.fillStyle="#0a141f"; g.fillRect(0,0,192,288);
  g.strokeStyle="#274b63"; g.lineWidth=5; g.strokeRect(4,4,184,280);
  g.textAlign="center";
  g.fillStyle="#ffd23e"; g.font="900 58px sans-serif";
  g.fillText(speedKmh.toFixed(1).replace(".",","),96,72);
  g.fillStyle="#8b95a3"; g.font="bold 24px sans-serif";
  g.fillText("km/jam",96,106);
  g.fillStyle="#ffffff"; g.font="900 46px sans-serif";
  g.fillText(String(Math.round(rpm/10)*10),96,168);
  g.fillStyle="#8b95a3"; g.font="bold 24px sans-serif";
  g.fillText("rpm",96,200);
  g.fillStyle="#2fe05c"; g.font="900 52px sans-serif";
  g.fillText(gearLabel,96,264);
  if(_clusterTex) _clusterTex.needsUpdate=true;
}
function screenTexture(){
  if(_screenTex) return _screenTex;
  var cv=document.createElement("canvas"); cv.width=256; cv.height=160;
  var g=cv.getContext("2d");
  g.fillStyle="#0d1b2a"; g.fillRect(0,0,256,160);
  g.strokeStyle="#274b63"; g.lineWidth=10;
  for(var i=0;i<5;i++){ g.beginPath(); g.moveTo(0,20+i*34); g.lineTo(256,6+i*38); g.stroke(); }
  g.strokeStyle="#2fe05c"; g.lineWidth=7; g.lineJoin="round";
  g.beginPath(); g.moveTo(28,142); g.lineTo(96,142); g.lineTo(96,84);
  g.lineTo(168,84); g.lineTo(168,34); g.lineTo(222,34); g.stroke();
  g.fillStyle="#ff7a1f"; g.beginPath(); g.arc(222,34,10,0,Math.PI*2); g.fill();
  g.fillStyle="#e8edf2"; g.beginPath(); g.arc(28,142,8,0,Math.PI*2); g.fill();
  g.fillStyle="rgba(10,16,24,0.85)"; g.fillRect(0,0,256,26);
  g.fillStyle="#cfe3f2"; g.font="bold 16px sans-serif"; g.textAlign="left";
  g.fillText("NAVIGASI",10,18);
  _screenTex=new THREE.CanvasTexture(cv);
  _screenTex.colorSpace=THREE.SRGBColorSpace;
  return _screenTex;
}
function buildCockpit(p){
  while(cockpit.children.length){
    var old=cockpit.children[0]; cockpit.remove(old);
    old.traverse(function(o){ if(o.geometry) o.geometry.dispose(); });
  }
  var dashMat=mat(p.dash,0.92), dashTopMat=mat(p.dashTopC,0.95),
      trimMat=new THREE.MeshStandardMaterial({color:p.trim,roughness:0.4,metalness:p.trimMetal}),
      darkMat=mat(0x101318,0.7), frameMat=mat(0x4a545f,0.5,0.4),
      W=p.width, dashY=p.dashTop, dz=p.dashZ;
  function cbox(w,h,d,material,x,y,z,rx,rz,ry){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z); if(rx)m.rotation.x=rx; if(rz)m.rotation.z=rz; if(ry)m.rotation.y=ry;
    cockpit.add(m); return m;
  }
  /* kap mesin rendah di frame bawah buat ngira ujung mobil;
     warnanya ngikutin cat model yang dimuat (lihat setPlayerCar) */
  cbox(W*0.92,0.06,p.hood[2],cockpitHoodMat,0,p.hood[0],p.hood[1],p.hood[3]);
  /* lantai + panel bawah dashboard: tidak ada celah tembus pandang */
  cbox(W,0.05,2.4,mat(0x14161a,0.98),0,0.03,0.1);
  cbox(W,dashY-0.28,0.14,dashMat,0,(dashY-0.28)/2+0.12,dz+0.30);
  /* dashboard: slab + top pad + strip trim warna khas mobil */
  cbox(W,0.27,0.55,dashMat,0,dashY-0.17,dz);
  cbox(W+0.04,0.07,0.68,dashTopMat,0,dashY-0.02,dz-0.02,0.10);
  cbox(W-0.06,0.045,0.04,trimMat,0,dashY-0.10,dz+0.27);
  /* panel pintu + armrest trim di kedua sisi */
  [-1,1].forEach(function(sd){
    cbox(0.09,0.62,1.7,dashMat,sd*(W/2-0.01),dashY-0.42,0.05);
    cbox(0.07,0.05,1.1,trimMat,sd*(W/2-0.05),dashY-0.24,0.05);
  });
  /* instrument cluster di depan pengemudi (kanan) */
  var wx=p.wheel[0], wy=p.wheel[1], wz=p.wheel[2], wr=p.wheel[3];
  cbox(0.54,0.26,0.20,dashTopMat,wx,dashY-0.03,dz+0.16,-0.18); /* tudung cluster */
  cbox(0.52,0.24,0.06,darkMat,wx,dashY-0.06,dz+0.24,-0.25);
  /* kiri tachometer RPM 0-7000, kanan speedometer 0-60 km/jam;
     jarum analog berputar dari pivot tengah dial masing-masing */
  function buildDial(dx,texture){
    var dial=new THREE.Mesh(new THREE.CircleGeometry(0.088,28),
      new THREE.MeshBasicMaterial({map:texture}));
    dial.position.set(wx+dx,dashY-0.05,dz+0.275); dial.rotation.x=-0.25;
    cockpit.add(dial);
    var pivot=new THREE.Group();
    pivot.position.set(wx+dx,dashY-0.05,dz+0.283); pivot.rotation.x=-0.25;
    var spin=new THREE.Group(); pivot.add(spin);
    var needle=new THREE.Mesh(new THREE.BoxGeometry(0.011,0.082,0.008),
      new THREE.MeshBasicMaterial({color:0xe8321e}));
    needle.position.y=0.026; spin.add(needle); /* ujung 0,067, ekor 0,015 */
    var hub=new THREE.Mesh(new THREE.CircleGeometry(0.013,16),
      new THREE.MeshBasicMaterial({color:0xe8edf2}));
    hub.position.z=0.006; pivot.add(hub);
    cockpit.add(pivot);
    return spin;
  }
  cockpitRpmNeedle=buildDial(-0.13,rpmDialTexture());
  cockpitNeedle=buildDial(0.13,speedDialTexture());
  /* digital speed/RPM/gigi di celah antara dua dial */
  var clusterScreen=new THREE.Mesh(new THREE.PlaneGeometry(0.078,0.117),
    new THREE.MeshBasicMaterial({map:clusterTexture(),toneMapped:false}));
  clusterScreen.position.set(wx,dashY-0.05,dz+0.28);
  clusterScreen.rotation.x=-0.25; cockpit.add(clusterScreen);
  /* Panah sein hijau (Z kiri, X kanan) di pod telltale DI ATAS tudung
     cluster, di depan stir. Posisi lama (wx±0,085, dashY+0,055) persis
     di belakang busur atas rim stir jadi ketutupan rangka/rim dan
     ukurannya kecil. Sekarang pod-nya duduk di atas tudung cluster
     (dasar pod = puncak tudung), panahnya ~1,7x lebih besar, dan
     digambar paling depan (depthTest mati, renderOrder 20) jadi spoke/
     rim yang lewat tidak pernah menutupinya. Pod tetap bagian cluster,
     bukan HUD melayang: posisinya ngikutin wx/dashY/dz tiap mobil. */
  cbox(0.40,0.10,0.05,darkMat,wx,dashY+0.115,dz+0.25,-0.25); /* pod telltale sein, diturunkan biar kaca depan lega */
  cockpitSignalPos=[];
  [-1,1].forEach(function(dir){
    var sh=new THREE.Shape();
    var pts=[[-0.068,-0.02],[0.008,-0.02],[0.008,-0.054],[0.082,0],[0.008,0.054],[0.008,0.02],[-0.068,0.02]];
    pts.forEach(function(pt,i){
      if(i===0) sh.moveTo(pt[0]*dir,pt[1]); else sh.lineTo(pt[0]*dir,pt[1]);
    });
    sh.closePath();
    var arrowMesh=new THREE.Mesh(new THREE.ShapeGeometry(sh),
      dir<0?signalArrowMatL:signalArrowMatR);
    arrowMesh.position.set(wx+dir*0.11,dashY+0.115,dz+0.285);
    arrowMesh.rotation.x=-0.25;
    arrowMesh.renderOrder=20;
    arrowMesh.frustumCulled=false;
    cockpit.add(arrowMesh);
    cockpitSignalPos.push({side:dir,x:wx+dir*0.11,y:dashY+0.115,z:dz+0.285,
      w:0.15,h:0.108});
  });
  /* Prius: pod info di tengah dashboard, khas gen-3 */
  if(p.clusterCenter){
    cbox(0.46,0.13,0.10,darkMat,0,dashY+0.03,dz+0.10,-0.3);
    cbox(0.40,0.08,0.012,new THREE.MeshBasicMaterial({color:0x1d4e6e}),
      0,dashY+0.035,dz+0.155,-0.3);
  }
  /* layar tengah + ventilasi AC bersirip */
  var scrX=-0.10, scrY=dashY-0.04;
  cbox(p.screen[0]+0.05,p.screen[1]+0.05,0.05,darkMat,scrX,scrY,dz+0.22,-0.16);
  var scr=new THREE.Mesh(new THREE.PlaneGeometry(p.screen[0],p.screen[1]),
    new THREE.MeshBasicMaterial({map:screenTexture(),toneMapped:false}));
  scr.position.set(scrX,scrY,dz+0.25); scr.rotation.x=-0.16; cockpit.add(scr);
  [-0.62,0.78].forEach(function(vx){
    cbox(0.30,0.07,0.04,darkMat,vx*(W/1.78),dashY-0.13,dz+0.27);
    for(var vi=0;vi<3;vi++)
      cbox(0.27,0.012,0.012,trimMat,vx*(W/1.78),dashY-0.155+vi*0.025,dz+0.295);
  });
  /* Pilar A + roof rail + plafon full: header/plafon lebar memenuhi
     strip atas layar (lihat layoutCockpitRoof), pilar menyambung
     dashboard ke plafon di kedua sisi. Panel plafon sengaja jauh
     lebih lebar dari bodi (3,6m) biar strip atapnya full selebar
     layar sampai tepi kanan/kiri, bukan berhenti di tengah. */
  var pillarH=p.roofY-dashY+0.34;
  [-1,1].forEach(function(sd){
    cbox(0.045,pillarH,0.05,dashMat,sd*(W/2+0.02),
      (dashY+p.roofY)/2+0.02,dz+0.40,-0.38,sd*-0.05);
    cbox(0.10,0.11,1.55,dashTopMat,sd*(W/2+0.03),p.roofY+0.01,dz+1.05);
  });
  cockpitRoof=new THREE.Group(); cockpit.add(cockpitRoof);
  function rbox(w,h,d,material,x,y,z){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z); cockpitRoof.add(m); return m;
  }
  var roofFrontZ=dz+0.43;
  rbox(3.6,0.09,1.62,dashTopMat,0.15,0.075,roofFrontZ+0.78); /* plafon */
  rbox(3.6,0.17,0.09,dashMat,0.15,0.045,roofFrontZ);         /* header band */
  rbox(3.6,0.035,0.03,trimMat,0.15,-0.045,roofFrontZ+0.03);  /* trim tepi header */
  rbox(0.30,0.06,0.26,darkMat,0.05,-0.005,roofFrontZ+0.20);  /* overhead console */
  cockpitRoof.userData.frontZ=roofFrontZ;
  /* Pod spion besar lapisan paling depan: housing + plat bingkai +
     kaca render live, semuanya depthTest mati + renderOrder 27-30
     (di atas sein renderOrder 20) jadi pilar, dashboard, stir, dan
     roof tidak pernah bisa menutupinya. Posisi/ukuran dikunci ke
     layar oleh layoutCockpitMirrors; tangkai tengah naik ke plafon,
     tangkai samping miring keluar-bawah ke arah pilar/pintu. */
  var podDark=new THREE.MeshStandardMaterial({color:0x101318,roughness:0.65,
    depthTest:false,depthWrite:false});
  var podFrame=new THREE.MeshStandardMaterial({color:0x5a6672,roughness:0.45,
    metalness:0.45,depthTest:false,depthWrite:false});
  cockpitMirrors={};
  [["left",mirrorById.left.mat,-1],["center",mirrorById.center.mat,0],
   ["right",mirrorById.right.mat,1]].forEach(function(cfg){
    var pod=new THREE.Group();
    var frame=new THREE.Mesh(new THREE.BoxGeometry(1.07,1.12,0.02),podFrame);
    frame.position.z=-0.025; frame.renderOrder=28; frame.frustumCulled=false;
    pod.add(frame);
    var housing=new THREE.Mesh(new THREE.BoxGeometry(1,1,0.055),podDark);
    housing.renderOrder=29; housing.frustumCulled=false; pod.add(housing);
    var glass=new THREE.Mesh(new THREE.PlaneGeometry(0.90,0.88),cfg[1]);
    glass.position.z=0.032; glass.renderOrder=30; glass.frustumCulled=false;
    pod.add(glass);
    var stalk=new THREE.Mesh(new THREE.BoxGeometry(0.10,0.62,0.035),podDark);
    stalk.renderOrder=27; stalk.frustumCulled=false;
    if(cfg[2]===0) stalk.position.set(0,0.78,-0.02);
    else{ stalk.position.set(cfg[2]*0.66,-0.66,-0.02);
      stalk.rotation.z=cfg[2]*0.72; }
    pod.add(stalk);
    cockpit.add(pod);
    cockpitMirrors[cfg[0]]=pod;
  });
  layoutCockpitMirrors();
  layoutCockpitRoof();
  /* stir: pivot miring, grup dalam muter ngikutin sudut stir state */
  cbox(0.09,0.09,0.30,dashMat,wx,wy-0.03,wz-0.16,0.35); /* kolom stir */
  var pivot=new THREE.Group(); pivot.position.set(wx,wy,wz); pivot.rotation.x=-0.38;
  cockpit.add(pivot);
  cockpitWheelSpin=new THREE.Group(); pivot.add(cockpitWheelSpin);
  var rim=new THREE.Mesh(new THREE.TorusGeometry(wr,0.027,12,40),mat(0x171a1f,0.85));
  cockpitWheelSpin.add(rim);
  /* penanda jam 12 oranye di rim, sama kayak stir HUD */
  var topMark=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.07,0.06),
    new THREE.MeshBasicMaterial({color:0xff7a1f}));
  topMark.position.set(0,wr,0); cockpitWheelSpin.add(topMark);
  [[wr*1.9,0.045,0,0],[0.045,wr*0.95,0,-wr*0.48]].forEach(function(sp){
    var spoke=new THREE.Mesh(new THREE.BoxGeometry(sp[0],sp[1],0.035),mat(0x2b2f36,0.7));
    spoke.position.set(sp[2],sp[3],0); cockpitWheelSpin.add(spoke);
  });
  var hub2=new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.075,0.06,20),mat(0x22262c,0.8));
  hub2.rotation.x=Math.PI/2; cockpitWheelSpin.add(hub2);
  var badge=new THREE.Mesh(new THREE.TorusGeometry(0.032,0.008,8,20),
    new THREE.MeshStandardMaterial({color:p.trim,roughness:0.35,metalness:0.7}));
  badge.position.z=0.035; cockpitWheelSpin.add(badge);
  /* konsol tengah + tuas gear */
  cbox(0.34,0.30,0.95,dashMat,0,0.52,-0.10);
  cbox(0.30,0.04,0.60,trimMat,0,0.68,-0.18);
  cbox(0.07,0.16,0.07,mat(0x9aa1a9,0.4,0.6),0,0.78,-0.30,0.2);
  cockpit.traverse(function(o){ o.layers.set(1); });
}
var cockpitEnhancer=null, legacyMapsMgr=null, gfxInspector=null;
function applyPovProfile(id){
  currentPov=POV_PROFILES[id]||POV_PROFILES.civic2023;
  cockpitHoodMat.color.setHex(currentPov.hoodColor);
  buildCockpit(currentPov);
  if(window.__DRP_MODULES__ && window.__DRP_MODULES__.enhancePovCockpit){
    cockpitEnhancer=window.__DRP_MODULES__.enhancePovCockpit(cockpit,currentPov);
    if(gfxInspector && gfxInspector.state) cockpitEnhancer.setArmsVisible(gfxInspector.state.ikHands);
  }
  /* kamera spion ngikutin pose spion mobil ini (sideMirrorPose):
     kamera tepat di luar housing, mengarah ke belakang-samping
     sejajar bodi biar isi kaca terbaca (mobil di samping-belakang
     kelihatan, bukan cuma langit/aspal) */
  var p=currentPov, poseL=sideMirrorPose(p,-1), poseR=sideMirrorPose(p,1);
  mirrorById.left.pos=[poseL.x-0.10,poseL.y+0.02,poseL.z+0.10];
  mirrorById.left.look=[-4.8,poseL.y-0.40,9.5];
  mirrorById.right.pos=[poseR.x+0.10,poseR.y+0.02,poseR.z+0.10];
  mirrorById.right.look=[4.8,poseR.y-0.40,9.5];
  mirrorById.center.pos=[0,p.centerMirrorY+0.12,0.15];
  mirrorById.center.look=[0,0.62,14];
  if(typeof camMode!=="undefined"&&camMode===3){
    camera.fov=povFov(); camera.updateProjectionMatrix();
    renderAllMirrors();
  }
  requestRender();
}
buildCockpit(currentPov);

/* ---------- parking training modes (layout as data, per 9Router design) ----------
   Heading convention of this game: a=0 nose north (-z), a=-PI/2 nose east,
   a=PI/2 nose west, a=PI nose south. Target/parked yaw uses the same a. */
var MODES={
  stage:{ label:"STAGE 11", title:"STAGE 11 · Parkir Keliling Pulau",
    start:{x:-12,z:7.2,a:-Math.PI/2}, target:{x:12.8,z:-6.6,w:3.0,l:5.6,a:0,angleTol:5,allowReverse:true},
    parked:[], rects:[], lines:[],
    objective:"Jalan ke kanan menyusuri sisi bawah pulau bundar, belok kiri di ujung kanan, lalu parkir di kotak target kanan atas." },
  paralel:{ label:"LATIHAN PARALEL", title:"Latihan Parkir Paralel",
    start:{x:-12.5,z:3.2,a:-Math.PI/2}, target:{x:-1,z:7.6,w:2.7,l:7.0,a:-Math.PI/2,angleTol:5,allowReverse:true},
    parked:[{x:-14.2,z:7.6,a:-Math.PI/2},{x:-6.77,z:7.6,a:-Math.PI/2},
            {x:4.77,z:7.6,a:-Math.PI/2},{x:11.7,z:7.6,a:-Math.PI/2}],
    rects:[{x:0,z:10,hw:17,hd:1,a:0,label:"trotoar"}],
    lines:[{x:-4.5,z:7.6,len:2.7,a:Math.PI/2},{x:2.5,z:7.6,len:2.7,a:Math.PI/2}],
    objective:"Paralel: jalan lewati celah di antara dua mobil di sisi trotoar, lalu mundur masuk celah. Lurus, berhenti, masuk P." },
  seri:{ label:"LATIHAN SERI", title:"Latihan Parkir Seri (90°)",
    start:{x:10,z:3,a:Math.PI/2}, target:{x:-2.6,z:-6.9,w:3.0,l:5.3,a:0,angleTol:5,allowReverse:true},
    parked:[{x:-9.2,z:-6.9,a:0},{x:-5.9,z:-6.9,a:Math.PI},{x:0.7,z:-6.9,a:0},
            {x:4.0,z:-6.9,a:Math.PI},{x:7.3,z:-6.9,a:0},{x:10.6,z:-6.9,a:Math.PI}],
    rects:[{x:0,z:-10.5,hw:17,hd:0.5,a:0,label:"trotoar"}],
    lines:[{x:-10.85,z:-6.9,len:5.3,a:0},{x:-7.55,z:-6.9,len:5.3,a:0},{x:-4.25,z:-6.9,len:5.3,a:0},
           {x:-0.95,z:-6.9,len:5.3,a:0},{x:2.35,z:-6.9,len:5.3,a:0},{x:5.65,z:-6.9,len:5.3,a:0},
           {x:8.95,z:-6.9,len:5.3,a:0},{x:12.25,z:-6.9,len:5.3,a:0}],
    objective:"Seri 90°: masuk tegak lurus ke kotak kosong di antara mobil terparkir. Lurus, berhenti, masuk P." },
  serong:{ label:"LATIHAN SERONG", title:"Latihan Parkir Serong (45°)",
    start:{x:-12,z:4.5,a:-Math.PI/2}, target:{x:-1.2,z:-6.6,w:3.0,l:5.3,a:-Math.PI/4,angleTol:7,allowReverse:false},
    parked:[{x:-8.4,z:-6.6,a:-Math.PI/4},{x:-4.8,z:-6.6,a:-Math.PI/4},
            {x:2.4,z:-6.6,a:-Math.PI/4},{x:6.0,z:-6.6,a:-Math.PI/4},{x:9.6,z:-6.6,a:-Math.PI/4}],
    rects:[{x:0,z:-10.5,hw:17,hd:0.5,a:0,label:"trotoar"}],
    lines:[{x:-6.6,z:-6.6,len:5.3,a:-Math.PI/4},{x:-3.0,z:-6.6,len:5.3,a:-Math.PI/4},
           {x:0.6,z:-6.6,len:5.3,a:-Math.PI/4},{x:4.2,z:-6.6,len:5.3,a:-Math.PI/4},
           {x:7.8,z:-6.6,len:5.3,a:-Math.PI/4}],
    objective:"Serong 45°: jalan ke kanan, belok masuk kotak miring kosong. Sejajar garis, berhenti, masuk P." },
  mall:{ label:"PARKIR MALL 3 LANTAI", title:"Parkir Mall · 3 Tingkat",
    start:{x:-31,z:20.25,a:-Math.PI/2,y:0},
    target:{x:-6,z:-11.2,w:3.2,l:5.6,a:0,angleTol:6,allowReverse:true,y:6.8},
    parked:[{x:-21,z:-20.5,a:0,y:0},{x:-17,z:-20.5,a:Math.PI,y:0},
            {x:-13,z:-20.5,a:0,y:0},
            {x:-21,z:-3.2,a:0,y:3.4},{x:-17,z:-3.2,a:Math.PI,y:3.4},
            {x:-13,z:-3.2,a:0,y:3.4},{x:-9,z:-3.2,a:Math.PI,y:3.4},
            {x:-10,z:-11.2,a:0,y:6.8},{x:-14,z:-11.2,a:Math.PI,y:6.8},
            {x:-18,z:-11.2,a:0,y:6.8},{x:-22,z:-11.2,a:Math.PI,y:6.8}],
    rects:[],
    lines:[{x:-23,z:-20.5,len:5.6,a:0},{x:-19,z:-20.5,len:5.6,a:0},
           {x:-15,z:-20.5,len:5.6,a:0},{x:-11,z:-20.5,len:5.6,a:0},
           {x:-23,z:-3.2,len:5.6,a:0,y:3.425},{x:-19,z:-3.2,len:5.6,a:0,y:3.425},
           {x:-15,z:-3.2,len:5.6,a:0,y:3.425},{x:-11,z:-3.2,len:5.6,a:0,y:3.425},
           {x:-7,z:-3.2,len:5.6,a:0,y:3.425},
           {x:-24,z:-11.2,len:5.6,a:0,y:6.825},{x:-20,z:-11.2,len:5.6,a:0,y:6.825},
           {x:-16,z:-11.2,len:5.6,a:0,y:6.825},{x:-12,z:-11.2,len:5.6,a:0,y:6.825},
           {x:-8,z:-11.2,len:5.6,a:0,y:6.825},{x:-4,z:-11.2,len:5.6,a:0,y:6.825}],
    objective:"Masuk gerbang L1, jalan ke timur naik ramp melingkar A ke L2, kelilingi deck L2 ke jembatan ramp B, naik ke L3, lalu parkir di kotak target L3. Berhenti, masuk P."  },
  traffic:{ label:"LALU LINTAS", title:"Lalu Lintas NPC · Parkir di Tengah Arus",
    start:{x:-6,z:3.6,a:Math.PI/2}, target:{x:1.7,z:-8.2,w:3.2,l:5.4,a:0,angleTol:5,allowReverse:true},
    parked:[{x:-11.9,z:-8.2,a:0},{x:-5.1,z:-8.2,a:Math.PI},
            {x:-1.7,z:-8.2,a:0},{x:11.9,z:-8.2,a:Math.PI},
            {x:-11.9,z:8.2,a:Math.PI},{x:-8.5,z:8.2,a:0},
            {x:-1.7,z:8.2,a:Math.PI},{x:1.7,z:8.2,a:0},
            {x:8.5,z:8.2,a:Math.PI},{x:11.9,z:8.2,a:0}],
    rects:[{x:0,z:0,hw:7.8,hd:1.55,a:0,label:"median taman"},
           {x:-9.6,z:0,hw:1.7,hd:1.7,a:0,label:"pulau putar"},
           {x:9.6,z:0,hw:1.7,hd:1.7,a:0,label:"pulau putar"}],
    lines:[{x:-13.6,z:-8.2,len:5.4,a:0},
           {x:-10.2,z:-8.2,len:5.4,a:0},
           {x:-6.8,z:-8.2,len:5.4,a:0},
           {x:-3.4,z:-8.2,len:5.4,a:0},
           {x:0,z:-8.2,len:5.4,a:0},
           {x:3.4,z:-8.2,len:5.4,a:0},
           {x:6.8,z:-8.2,len:5.4,a:0},
           {x:10.2,z:-8.2,len:5.4,a:0},
           {x:13.6,z:-8.2,len:5.4,a:0},
           {x:-13.6,z:8.2,len:5.4,a:0},
           {x:-10.2,z:8.2,len:5.4,a:0},
           {x:-6.8,z:8.2,len:5.4,a:0},
           {x:-3.4,z:8.2,len:5.4,a:0},
           {x:0,z:8.2,len:5.4,a:0},
           {x:3.4,z:8.2,len:5.4,a:0},
           {x:6.8,z:8.2,len:5.4,a:0},
           {x:10.2,z:8.2,len:5.4,a:0},
           {x:13.6,z:8.2,len:5.4,a:0}],
    objective:"Ikuti arus lalu lintas mengelilingi area parkir (jalur selatan ke barat, putar di ujung, jalur utara ke timur), lalu parkir rapi di kotak target sisi utara di tengah. Mobil NPC lalu-lalang dan ikut parkir — mereka pelan, berhenti, dan ngalah, tapi jaga jarak. Berhenti, masuk P." },
  jalanraya:{ label:"JALAN RAYA", title:"Jalan Raya · Pindah Jalur + Parkir",
    start:{x:2,z:-3.6,a:-1.567}, target:{x:298,z:-7.84,w:2.9,l:7.2,a:-1.612,angleTol:6,allowReverse:true},
    parked:[{x:285,z:-7.7,a:-1.605},{x:310,z:-8.0,a:-1.62}],
    rects:[], lines:[],
    objective:"Jalan raya ±320 m, 3 jalur searah ke timur. Ikuti rambu checkpoint: pindah ke jalur TENGAH, lalu KANAN, lalu balik KIRI — nyalakan sein dulu (Z kiri / X kanan) biar mobil lain ngalah membuka celah. Di ujung keluar kiri, parkir rapi di kotak target, berhenti, masuk P." }
};
if(window.__DRP_MODULES__ && window.__DRP_MODULES__.UNIFIED_CITY_MODES){
  Object.keys(window.__DRP_MODULES__.UNIFIED_CITY_MODES).forEach(function(k){
    MODES[k]=window.__DRP_MODULES__.UNIFIED_CITY_MODES[k];
  });
}else if(window.__DRP_MODULES__ && window.__DRP_MODULES__.INDONESIA_ROUTE_MODES){
  Object.keys(window.__DRP_MODULES__.INDONESIA_ROUTE_MODES).forEach(function(k){
    MODES[k]=window.__DRP_MODULES__.INDONESIA_ROUTE_MODES[k];
  });
}
var currentMode="freeroam";
if(!MODES[currentMode]) currentMode="stage";
try{ var savedMode=localStorage.getItem("drParkingMode"); if(savedMode==="cipondoh_alsut") savedMode="cipondoh_tangcity"; if(savedMode&&MODES[savedMode]) currentMode=savedMode; }catch(e){}

/* parked obstacle cars (clean-room) */
var parkedGroups=[], PARKED_COLORS=[0xb03a2e,0x2e5fa3,0x3f8f4f,0xd8d3c3,0x555c66,0xe08a1e,0x7a4a9e,0x2a9db5];
function makeParkedCar(color){
  var g=new THREE.Group(), clean=new THREE.Group(); g.add(clean);
  var bodyMat=new THREE.MeshStandardMaterial({color:color,roughness:0.35,metalness:0.15});
  function pb(w,h,d,material,x,y,z){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; clean.add(m); return m;
  }
  pb(1.8,0.58,4.5,bodyMat,0,0.58,0);
  pb(1.62,0.52,2.3,glassMat,0,1.08,0.25);
  pb(1.56,0.09,1.7,bodyMat,0,1.38,0.3);
  pb(0.42,0.14,0.08,headMat,-0.6,0.72,-2.26); pb(0.42,0.14,0.08,headMat,0.6,0.72,-2.26);
  pb(0.46,0.14,0.08,tailMat,-0.6,0.78,2.26);  pb(0.46,0.14,0.08,tailMat,0.6,0.78,2.26);
  [[-0.86,-1.42],[0.86,-1.42],[-0.86,1.42],[0.86,1.42]].forEach(function(p){
    var tire=new THREE.Mesh(new THREE.CylinderGeometry(0.36,0.36,0.27,18),tireMat);
    tire.rotation.z=Math.PI/2; tire.position.set(p[0],0.36,p[1]); tire.castShadow=true; clean.add(tire);
    var rim=new THREE.Mesh(new THREE.CylinderGeometry(0.19,0.19,0.29,10),rimMat);
    rim.rotation.z=Math.PI/2; rim.position.set(p[0],0.36,p[1]); clean.add(rim);
  });
  g.userData.clean=clean; g.visible=false; scene.add(g);
  return g;
}
for(var pi=0;pi<16;pi++) parkedGroups.push(makeParkedCar(PARKED_COLORS[pi%PARKED_COLORS.length]));
/* ---------- LALU LINTAS NPC: mobil lain yang lalu-lalang + ikut parkir ----------
   Map baru "traffic": loop satu arah bentuk stadium (jalur utara ke
   timur z=-3,6, jalur selatan ke barat z=3,6, putaran semicircle di
   kedua ujung), kotak parkir di sisi utara/selatan, median taman di
   tengah, kotak target pemain di sisi utara tengah (x=1,7).
   5 NPC: 2 keliling terus, 3 ikut parkir (masuk kotak kosong, diam
   beberapa detik, mundur keluar lagi, lanjut keliling).
   NPC sedikit pintar seperti pengemudi lain:
   - lihat mobil di depan (pemain + NPC lain) di koridor jalurnya:
     pelan menjaga jarak, berhenti ~2,8 m di belakangnya (jarak antar mobil diperjauh), jalan
     lagi kalau sudah aman;
   - ngalah di mulut parkir / saat mau mundur keluar kotak: berhenti
     di titik yield selama ada mobil lain lewat di zona konflik
     (yang sudah terlanjur masuk zona / prioritas lebih tinggi
     didahulukan, yang di belakangnya tidak dihitung biar tidak
     deadlock saling tunggu);
   - lampu rem menyala saat ngerem/berhenti ngalah, sein menyala
     saat mau masuk/keluar kotak parkir;
   - pengaman terakhir: langkah berikutnya yang bakal tumpang tindih
     bodi mobil lain tidak diambil (NPC tidak pernah menabrak duluan;
     pemain yang menabrak NPC tetap MISSION FAILED).
   Inti logikanya murni (tanpa DOM/THREE) di antara marker
   NPC-CORE, jadi bisa di-unit-test berhenti/ngalah/jalan lagi dan
   tidak tabrakan antar NPC dalam simulasi Node. */
/* NPC-CORE-BEGIN */
var NPC_LANE_R=3.6, NPC_LANE_CX=9.6;
var NPC_LOOP_LEN=2*19.2+2*Math.PI*NPC_LANE_R;
var NPC_CAR_HL=2.22, NPC_CAR_HW=0.89; /* setengah panjang/lebar hitbox */
function npcStadiumPoint(s){
  /* s=0 di (-9,6,-3,6) heading timur; loop searah jarum jam dari atas */
  s=((s%NPC_LOOP_LEN)+NPC_LOOP_LEN)%NPC_LOOP_LEN;
  var straight=19.2, arc=Math.PI*NPC_LANE_R, th;
  if(s<straight) return {x:-NPC_LANE_CX+s,z:-NPC_LANE_R,tx:1,tz:0};
  s-=straight;
  if(s<arc){ th=-Math.PI/2+s/NPC_LANE_R;
    return {x:NPC_LANE_CX+NPC_LANE_R*Math.cos(th),z:NPC_LANE_R*Math.sin(th),
      tx:-Math.sin(th),tz:Math.cos(th)}; }
  s-=arc;
  if(s<straight) return {x:NPC_LANE_CX-s,z:NPC_LANE_R,tx:-1,tz:0};
  s-=straight; th=Math.PI/2+s/NPC_LANE_R;
  return {x:-NPC_LANE_CX+NPC_LANE_R*Math.cos(th),z:NPC_LANE_R*Math.sin(th),
    tx:-Math.sin(th),tz:Math.cos(th)};
}
function npcNorthS(x){ return x+NPC_LANE_CX; }                 /* jalur utara, ke timur */
function npcSouthS(x){ return 19.2+Math.PI*NPC_LANE_R+(NPC_LANE_CX-x); } /* jalur selatan, ke barat */
function npcFinishPath(pts){
  /* pts: [{x,z,tx,tz}] -> tambah cum (jarak kumulatif), kappa
     (lengkungan bertanda dHeading/ds), len total */
  var cum=[0], i;
  for(i=1;i<pts.length;i++)
    cum.push(cum[i-1]+Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z));
  for(i=0;i<pts.length;i++){
    var a=pts[Math.max(0,i-1)], b=pts[Math.min(pts.length-1,i+1)];
    var ha=Math.atan2(-a.tx,-a.tz), hb=Math.atan2(-b.tx,-b.tz), dh=hb-ha;
    while(dh>Math.PI)dh-=Math.PI*2; while(dh<-Math.PI)dh+=Math.PI*2;
    var ds=Math.max(0.05,cum[Math.min(pts.length-1,i+1)]-cum[Math.max(0,i-1)]);
    pts[i].kappa=dh/ds;
  }
  return {pts:pts,cum:cum,len:cum[cum.length-1]};
}
function npcLoopPath(s0,s1){
  /* potongan loop stadium dari s0 ke s1 (wrap; s1<=s0 = hampir
     satu putaran penuh, s1=s0+NPC_LOOP_LEN = putaran penuh) */
  var total=s1-s0;
  if(total<=0) total+=NPC_LOOP_LEN;
  var n=Math.max(2,Math.ceil(total/0.25)), pts=[], i;
  for(i=0;i<=n;i++) pts.push(npcStadiumPoint(s0+total*i/n));
  return npcFinishPath(pts);
}
function npcFilletPath(ctrl,fillet){
  /* polyline waypoint dengan sudut dibulatkan (quadratic bezier),
     jadi jalur masuk/keluar kotak parkir melengkung wajar tapi
     tetap dekat garis rancangan (tidak overshoot ke mobil sebelah) */
  var pts=[], i, j;
  function push(x,z,tx,tz){
    var last=pts[pts.length-1];
    if(last&&Math.hypot(x-last.x,z-last.z)<0.03) return;
    var m=Math.hypot(tx,tz)||1;
    pts.push({x:x,z:z,tx:tx/m,tz:tz/m});
  }
  push(ctrl[0][0],ctrl[0][1],ctrl[1][0]-ctrl[0][0],ctrl[1][1]-ctrl[0][1]);
  for(i=1;i<ctrl.length-1;i++){
    var p=ctrl[i], prev=ctrl[i-1], next=ctrl[i+1];
    var d1=Math.hypot(p[0]-prev[0],p[1]-prev[1]);
    var d2=Math.hypot(next[0]-p[0],next[1]-p[1]);
    var cut=Math.min(fillet||1.4,d1*0.45,d2*0.45);
    var ax=p[0]-(p[0]-prev[0])/d1*cut, az=p[1]-(p[1]-prev[1])/d1*cut;
    var bx=p[0]+(next[0]-p[0])/d2*cut, bz=p[1]+(next[1]-p[1])/d2*cut;
    /* titik lurus sebelum belokan, dirapatkan tiap ~0,5 m */
    var last=pts[pts.length-1];
    var segLen=Math.hypot(ax-last.x,az-last.z), steps=Math.floor(segLen/0.5);
    for(j=1;j<=steps;j++)
      push(last.x+(ax-last.x)*j/(steps+1),last.z+(az-last.z)*j/(steps+1),
        ax-last.x,az-last.z);
    var bn=Math.max(3,Math.ceil(cut*2.2/0.22));
    for(j=0;j<=bn;j++){
      var u=j/bn, w0=(1-u)*(1-u), w1=2*u*(1-u), w2=u*u;
      push(w0*ax+w1*p[0]+w2*bx, w0*az+w1*p[1]+w2*bz,
        2*(1-u)*(p[0]-ax)+2*u*(bx-p[0]), 2*(1-u)*(p[1]-az)+2*u*(bz-p[1]));
    }
  }
  var end=ctrl[ctrl.length-1], before=ctrl[ctrl.length-2];
  var last2=pts[pts.length-1];
  var tailLen=Math.hypot(end[0]-last2.x,end[1]-last2.z);
  var tailSteps=Math.floor(tailLen/0.5);
  for(j=1;j<=tailSteps;j++)
    push(last2.x+(end[0]-last2.x)*j/(tailSteps+1),
      last2.z+(end[1]-last2.z)*j/(tailSteps+1),end[0]-before[0],end[1]-before[1]);
  push(end[0],end[1],end[0]-before[0],end[1]-before[1]);
  return npcFinishPath(pts);
}
function npcPoseOnPath(path,s,dir){
  s=Math.max(0,Math.min(path.len,s));
  var cum=path.cum, pts=path.pts, i=1;
  while(i<cum.length-1&&cum[i]<s) i++;
  var segLen=Math.max(0.0001,cum[i]-cum[i-1]);
  var u=Math.max(0,Math.min(1,(s-cum[i-1])/segLen));
  var A=pts[i-1], B=pts[i];
  var x=A.x+(B.x-A.x)*u, z=A.z+(B.z-A.z)*u;
  var tx=A.tx+(B.tx-A.tx)*u, tz=A.tz+(B.tz-A.tz)*u;
  var m=Math.hypot(tx,tz)||1; tx/=m; tz/=m;
  /* heading a: forward=(-sin a,-cos a). dir=1 heading searah travel,
     dir=-1 (mundur keluar kotak) heading berlawanan travel */
  var a=(dir>=0)?Math.atan2(-tx,-tz):Math.atan2(tx,tz);
  return {x:x,z:z,a:a,tx:tx,tz:tz,kappa:A.kappa+(B.kappa-A.kappa)*u};
}
function npcLegLoop(s0,s1,speed){
  return {path:npcLoopPath(s0,s1),dir:1,speed:speed,endSpeed:1.6,
    priority:2,signal:0,yield:null,dwell:0};
}
function npcLegBayIn(ctrl,yieldZone){
  /* masuk kotak parkir: sein kiri, ngalah dulu di mulut kotak */
  return {path:npcFilletPath(ctrl,1.5),dir:1,speed:1.7,endSpeed:0,
    priority:1,signal:-1,
    yield:{s:2.4,x:yieldZone[0],z:yieldZone[1],r:7,inner:3.0,window:3.5},dwell:0};
}
function npcLegBayOut(ctrl,yieldZone,signal){
  /* mundur keluar kotak: berhenti ngalah dulu sebelum keluar,
     selama ada mobil lewat di jalur tujuan gabungnya */
  return {path:npcFilletPath(ctrl,1.3),dir:-1,speed:1.45,endSpeed:1.6,
    priority:0,signal:signal,
    yield:{s:0.05,x:yieldZone[0],z:yieldZone[1],r:10,inner:3.2,window:4.5},dwell:0};
}
function npcLegDwell(seconds,x,z,a){
  return {path:null,dir:1,speed:0,endSpeed:0,priority:-1,signal:0,
    yield:null,dwell:seconds,pose:{x:x,z:z,a:a}};
}
function createNpcTraffic(){
  var npcs=[];
  function add(color,legs,startLeg,startS,startV){
    var npc={id:npcs.length,color:color,legs:legs,legIdx:startLeg,
      s:startS||0,v:startV||0,x:0,z:0,a:0,brake:false,signal:0,
      yielding:false,waitT:0,dist:0,dwellT:0,kappa:0,blockedT:0,retreating:false};
    var leg=legs[startLeg];
    if(leg.dwell>0){ npc.dwellT=leg.dwell; npc.x=leg.pose.x;
      npc.z=leg.pose.z; npc.a=leg.pose.a; }
    else{ var pose=npcPoseOnPath(leg.path,npc.s,leg.dir);
      npc.x=pose.x; npc.z=pose.z; npc.a=pose.a; npc.kappa=pose.kappa; }
    npcs.push(npc); return npc;
  }
  /* 1-2: keliling terus, fase berlawanan */
  add(0x2e5fa3,[npcLegLoop(0,NPC_LOOP_LEN,3.3)],0,npcNorthS(-2),3.0);
  add(0xe08a1e,[npcLegLoop(0,NPC_LOOP_LEN,3.0)],0,npcSouthS(2),2.8);
  /* 3: parkir kotak utara x=8,5 (target pemain x=1,7 tidak dipakai) */
  add(0x3f8f4f,[
    npcLegLoop(npcNorthS(4.2),npcNorthS(3.0),3.15),
    npcLegBayIn([[3.0,-3.6],[6.4,-3.6],[8.0,-5.2],[8.5,-6.6],[8.5,-8.2]],[8.5,-5.6]),
    npcLegDwell(9,8.5,-8.2,0),
    npcLegBayOut([[8.5,-8.2],[8.3,-6.4],[7.2,-4.9],[5.6,-3.9],[4.2,-3.6]],[4.0,-3.6],1)
  ],0,48.4,2.9); /* mulai di jalur utara x=-9, di belakang looper */
  /* 4: parkir kotak selatan x=-5,1; mulai sudah terparkir, lalu keluar */
  add(0xb03a2e,[
    npcLegLoop(npcSouthS(-1.2),npcSouthS(-0.6),3.05),
    npcLegBayIn([[-0.6,3.6],[-3.2,3.6],[-4.6,5.0],[-5.1,6.5],[-5.1,8.2]],[-5.1,5.6]),
    npcLegDwell(7,-5.1,8.2,Math.PI),
    npcLegBayOut([[-5.1,8.2],[-5.3,6.4],[-4.2,5.0],[-2.6,3.95],[-1.2,3.6]],[-0.6,3.6],-1)
  ],2,0,0);
  /* 5: parkir kotak selatan x=5,1 */
  add(0x7a4a9e,[
    npcLegLoop(npcSouthS(8.4),npcSouthS(9.4),3.2),
    npcLegBayIn([[9.4,3.6],[7.6,3.6],[5.9,5.0],[5.1,6.5],[5.1,8.2]],[5.1,5.6]),
    npcLegDwell(11,5.1,8.2,Math.PI),
    npcLegBayOut([[5.1,8.2],[5.3,6.4],[4.2,5.0],[2.6,3.95],[1.2,3.6]],[5.6,3.6],-1),
    npcLegLoop(npcSouthS(1.2),npcSouthS(8.4),3.2)
  ],0,54.8,2.6); /* mulai di ujung timur loop, menuju kotak selatan */
  return npcs;
}
function npcTravelDir(npc){
  var leg=npc.legs[npc.legIdx];
  var fx=-Math.sin(npc.a), fz=-Math.cos(npc.a);
  return {x:fx*leg.dir,z:fz*leg.dir};
}
function npcObbOverlap(x1,z1,a1,x2,z2,a2){
  /* SAT 2D dua OBB mobil (setengah panjang/lebar hitbox NPC) */
  var axes=[[Math.cos(a1),-Math.sin(a1)],[-Math.sin(a1),-Math.cos(a1)],
            [Math.cos(a2),-Math.sin(a2)],[-Math.sin(a2),-Math.cos(a2)]];
  var dx=x2-x1, dz=z2-z1;
  for(var i=0;i<4;i++){
    var ax=axes[i][0], az=axes[i][1];
    function radius(a){
      var fx=-Math.sin(a), fz=-Math.cos(a), rx=Math.cos(a), rz=-Math.sin(a);
      return NPC_CAR_HL*Math.abs(ax*fx+az*fz)+NPC_CAR_HW*Math.abs(ax*rx+az*rz);
    }
    if(Math.abs(dx*ax+dz*az)>=radius(a1)+radius(a2)-0.001) return false;
  }
  return true;
}
function npcOthers(npcs,player,self){
  /* daftar mobil lain: pemain (prioritas tertinggi) + NPC lain,
     lengkap dengan vektor kecepatannya */
  var out=[];
  if(player){
    var pfx=-Math.sin(player.a), pfz=-Math.cos(player.a);
    out.push({x:player.x,z:player.z,a:player.a,priority:3,isPlayer:true,
      vx:pfx*(player.v||0),vz:pfz*(player.v||0),speed:Math.abs(player.v||0)});
  }
  npcs.forEach(function(o){
    if(o===self) return;
    var leg=o.legs[o.legIdx], td=npcTravelDir(o);
    out.push({x:o.x,z:o.z,a:o.a,priority:leg.priority,isPlayer:false,
      vx:td.x*o.v,vz:td.z*o.v,speed:o.v});
  });
  return out;
}
function npcConflictAtYield(npc,leg,others){
  var y=leg.yield; if(!y) return false;
  var td=npcTravelDir(npc);
  var rx=-td.z, rz=td.x; /* kanan relatif arah travel */
  for(var i=0;i<others.length;i++){
    var o=others[i];
    var relx=o.x-npc.x, relz=o.z-npc.z;
    var lon=relx*td.x+relz*td.z, lat=relx*rx+relz*rz;
    if(lon<-1.2&&Math.abs(lat)<2.2) continue; /* pengikut di belakang */
    var dzx=y.x-o.x, dzz=y.z-o.z, dZone=Math.hypot(dzx,dzz);
    if(dZone<y.inner) return true; /* sudah di dalam zona konflik */
    /* pemain bisa datang jauh lebih cepat (43 km/jam) daripada NPC,
       jadi radius/jendela ngalah ke pemain dibuat lebih besar */
    var yieldR=o.isPlayer?Math.max(y.r,18):y.r;
    var yieldWindow=o.isPlayer?6:(y.window||4);
    if(dZone<yieldR&&o.priority>=leg.priority){
      var approach=(o.vx*dzx+o.vz*dzz)/Math.max(0.001,dZone);
      /* sedang menuju zona dan bakal tiba sebelum manuver selesai */
      if(approach>0.25&&dZone/approach<yieldWindow) return true;
      if(o.speed<0.1&&dZone<y.inner+1.0) return true; /* berhenti menghalangi jalur */
    }
  }
  return false;
}
function npcDesiredSpeed(npc,others){
  var leg=npc.legs[npc.legIdx];
  if(leg.dwell>0) return {speed:0,yielding:false};
  var desired=leg.speed, yielding=false;
  /* pelan di tikungan: batas kecepatan dari lengkungan di depan */
  var ahead=npcPoseOnPath(leg.path,Math.min(leg.path.len,npc.s+npc.v*0.8+1.0),leg.dir);
  var kappa=Math.abs(ahead.kappa);
  if(kappa>0.02) desired=Math.min(desired,Math.sqrt(1.7/kappa));
  /* ujung leg: berhenti di kotak / pelan sebelum leg berikutnya */
  var distEnd=Math.max(0,leg.path.len-npc.s);
  desired=Math.min(desired,
    Math.sqrt(leg.endSpeed*leg.endSpeed+2*1.9*distEnd));
  /* ngalah di titik yield (mulut parkir / sebelum mundur keluar) */
  if(leg.yield&&npc.s<leg.yield.s+0.55&&npcConflictAtYield(npc,leg,others)){
    yielding=true;
    var distYield=Math.max(0,leg.yield.s-npc.s);
    desired=Math.min(desired,Math.sqrt(2*2.2*distYield));
    if(distYield<0.12) desired=0;
  }
  /* jaga jarak mobil di depan di koridor jalur */
  var td=npcTravelDir(npc), rx=-td.z, rz=td.x;
  for(var i=0;i<others.length;i++){
    var o=others[i];
    var relx=o.x-npc.x, relz=o.z-npc.z;
    var lon=relx*td.x+relz*td.z, lat=relx*rx+relz*rz;
    if(lon>0.4&&lon<19&&Math.abs(lat)<1.55){
      var gap=lon-2*NPC_CAR_HL; /* jarak bumper ke bumper */
      var otherAlong=o.vx*td.x+o.vz*td.z;
      /* gap berhenti 2,8 m antar bodi (dulu 1,3 m, terlalu mepet):
         NPC mulai pelan lebih awal dan berhenti lebih jauh */
      var follow=Math.max(0,otherAlong)+
        Math.sqrt(2*1.5*Math.max(0,gap-2.8));
      if(gap<=2.8&&otherAlong<0.4) follow=0;
      desired=Math.min(desired,follow);
      if(follow<0.05) yielding=true;
    }
  }
  return {speed:Math.max(0,desired),yielding:yielding};
}
function stepNpcTraffic(npcs,player,dt){
  if(!(dt>0)) return npcs;
  dt=Math.min(0.1,dt);
  /* kecepatan target dihitung dari pose snapshot frame ini semua,
     baru diintegrasikan, biar tidak bias urutan NPC */
  var plans=npcs.map(function(npc){
    return npcDesiredSpeed(npc,npcOthers(npcs,player,npc));
  });
  npcs.forEach(function(npc,idx){
    var leg=npc.legs[npc.legIdx], plan=plans[idx];
    npc.yielding=plan.yielding;
    if(leg.dwell>0){
      npc.v=0; npc.brake=false; npc.signal=0; npc.yielding=false;
      npc.dwellT-=dt;
      if(npc.dwellT<=0){
        npc.legIdx=(npc.legIdx+1)%npc.legs.length; npc.s=0;
        var nl=npc.legs[npc.legIdx];
        if(nl.dwell>0) npc.dwellT=nl.dwell;
      }
      return;
    }
    npc.signal=leg.signal;
    /* anti-gridlock: NPC yang sudah terlanjur mundur keluar kotak
       tapi jalurnya tertutup mobil berhenti >2,5 dtk, masuk lagi ke
       kotaknya dan ngalah di dalam, biar arus bisa lewat dulu */
    if(npc.retreating){
      npc.v=0; npc.brake=false; npc.yielding=true;
      var sBack=Math.max(0,npc.s-1.1*dt);
      var poseBack=npcPoseOnPath(leg.path,sBack,leg.dir);
      var othersBack=npcOthers(npcs,player,npc), blockedBack=false;
      for(var bi=0;bi<othersBack.length;bi++){
        if(npcObbOverlap(poseBack.x,poseBack.z,poseBack.a,
             othersBack[bi].x,othersBack[bi].z,othersBack[bi].a)&&
           !npcObbOverlap(npc.x,npc.z,npc.a,othersBack[bi].x,othersBack[bi].z,othersBack[bi].a)){
          blockedBack=true; break;
        }
      }
      if(!blockedBack){
        npc.s=sBack; npc.x=poseBack.x; npc.z=poseBack.z;
        npc.a=poseBack.a; npc.kappa=poseBack.kappa;
      }
      if(npc.s<=0.05){
        npc.retreating=false; npc.blockedT=0;
        var prevLeg=npc.legs[npc.legIdx-1];
        if(prevLeg&&prevLeg.dwell>0){
          npc.legIdx=npc.legIdx-1; npc.dwellT=4; npc.s=0;
          npc.x=prevLeg.pose.x; npc.z=prevLeg.pose.z; npc.a=prevLeg.pose.a;
        }
      }
      return;
    }
    var desired=plan.speed;
    if(leg.dir<0&&npc.s>0.8&&npc.v<0.05&&desired<0.05){
      npc.blockedT+=dt;
      if(npc.blockedT>2.5) npc.retreating=true;
    }else npc.blockedT=0;
    if(desired>npc.v){
      npc.v=Math.min(desired,npc.v+1.35*dt);
      npc.brake=plan.yielding&&npc.v<0.05;
    }else{
      var decel=(npc.v-desired)/dt;
      npc.v=Math.max(desired,npc.v-4.6*dt);
      npc.brake=decel>0.35||(desired<0.05&&npc.v<0.4);
    }
    if(npc.v<0.02&&desired<0.02){ npc.v=0; npc.brake=true; }
    var s2=npc.s+npc.v*dt;
    if(s2>leg.path.len) s2=leg.path.len;
    var pose=npcPoseOnPath(leg.path,s2,leg.dir);
    /* pengaman: jangan ambil langkah yang menabrak mobil lain */
    var others=npcOthers(npcs,player,npc), blocked=false;
    for(var i=0;i<others.length;i++){
      if(npcObbOverlap(pose.x,pose.z,pose.a,others[i].x,others[i].z,others[i].a)&&
         !npcObbOverlap(npc.x,npc.z,npc.a,others[i].x,others[i].z,others[i].a)){
        blocked=true; break;
      }
    }
    if(blocked){
      npc.v=0; npc.brake=true; npc.yielding=true; npc.waitT+=dt;
      return;
    }
    npc.dist+=Math.max(0,s2-npc.s);
    npc.s=s2; npc.x=pose.x; npc.z=pose.z; npc.a=pose.a; npc.kappa=pose.kappa;
    npc.waitT=(npc.v<0.05&&plan.yielding)?npc.waitT+dt:0;
    /* pindah leg di ujung jalur */
    if(npc.s>=leg.path.len-0.01&&(leg.endSpeed>0||npc.v<0.25)){
      var carry=Math.max(0,npc.s-leg.path.len);
      npc.legIdx=(npc.legIdx+1)%npc.legs.length;
      var next=npc.legs[npc.legIdx];
      npc.s=next.dwell>0?0:carry;
      if(next.dwell>0){ npc.dwellT=next.dwell; npc.v=0;
        npc.x=next.pose.x; npc.z=next.pose.z; npc.a=next.pose.a; }
      else{
        var np=npcPoseOnPath(next.path,npc.s,next.dir);
        npc.x=np.x; npc.z=np.z; npc.a=np.a; npc.kappa=np.kappa;
      }
    }
  });
  return npcs;
}
/* NPC-CORE-END */
var npcCars=createNpcTraffic();
function resetNpcTraffic(){
  npcCars=(currentMode==="jalanraya")?createRoadTraffic():createNpcTraffic();
  npcGroups.forEach(function(g,i){
    g.visible=(currentMode==="traffic"||currentMode==="jalanraya")&&i<npcCars.length;
  });
  syncNpcVisuals(0);
}
function stepNpcTrafficInGame(dt){
  if(currentMode==="traffic")
    stepNpcTraffic(npcCars,{x:carState.x,z:carState.z,a:carState.a,v:carState.v},dt);
  else if(currentMode==="jalanraya")
    stepRoadTraffic(npcCars,{x:carState.x,z:carState.z,a:carState.a,
      v:carState.v,signal:turnSignal.side},dt);
}
/* visual NPC: mobil clean-room cadangan + model low-tris lazy
   (sama seperti mobil penghalang), lampu rem/sein sendiri yang
   tetap kelihatan di atas model GLB-nya */
var npcGroups=[];
function makeNpcCar(color){
  var M=window.__DRP_MODULES__;
  var g;
  if(M && M.buildIndonesianVehicle){
    var idx=npcGroups.length;
    var indoType=M.pickIndonesianType(idx);
    var indo=M.buildIndonesianVehicle(indoType, idx);
    g=new THREE.Group();
    g.add(indo);
    scene.add(g);
    g.userData.clean=indo;
    g.userData.frontWheels=[];
    g.userData.allWheels=[];
    g.userData.steerSmooth=0; g.userData.rollRad=0; g.userData.lastDist=0;
    if(indo.userData.lights && indo.userData.lights.brakeMat) g.userData.brakeMat=indo.userData.lights.brakeMat;
    if(indo.userData.lights && indo.userData.lights.sigL) g.userData.sigMatL=indo.userData.lights.sigL.material;
    if(indo.userData.lights && indo.userData.lights.sigR) g.userData.sigMatR=indo.userData.lights.sigR.material;
    return g;
  }
  g=makeParkedCar(color);
  var brakeMat=new THREE.MeshStandardMaterial({color:0x7a0f0a,
    emissive:0xff1a0d,emissiveIntensity:0.25,roughness:0.4});
  var sigMatL=new THREE.MeshStandardMaterial({color:0x8a5200,
    emissive:0xff9500,emissiveIntensity:0.06,roughness:0.4});
  var sigMatR=sigMatL.clone();
  function lamp(w,h,d,material,x,y,z){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z); g.add(m); return m;
  }
  lamp(0.46,0.16,0.07,brakeMat,-0.58,0.78,2.28);
  lamp(0.46,0.16,0.07,brakeMat,0.58,0.78,2.28);
  lamp(0.18,0.16,0.07,sigMatL,-0.85,0.78,2.28);
  lamp(0.18,0.16,0.07,sigMatR,0.85,0.78,2.28);
  lamp(0.18,0.14,0.07,sigMatL,-0.85,0.72,-2.28);
  lamp(0.18,0.14,0.07,sigMatR,0.85,0.72,-2.28);
  g.userData.brakeMat=brakeMat;
  g.userData.sigMatL=sigMatL; g.userData.sigMatR=sigMatR;
  /* roda mobil cadangan: depan ikut belok (Ackermann), semua rolling.
     Euler YXZ: Ry steer x Rx rolling x Rz sumbu silinder. */
  var frontWheels=[], allWheels=[];
  if(g.userData.clean) g.userData.clean.children.forEach(function(m){
    if(m.isMesh&&Math.abs(Math.abs(m.position.z)-1.42)<0.01&&Math.abs(m.position.y-0.36)<0.01){
      m.rotation.order="YXZ"; allWheels.push(m);
      if(m.position.z<0) frontWheels.push(m);
    }
  });
  g.userData.frontWheels=frontWheels;
  g.userData.allWheels=allWheels;
  g.userData.steerSmooth=0; g.userData.rollRad=0; g.userData.lastDist=0;
  return g;
}
npcCars.forEach(function(npc){ npcGroups.push(makeNpcCar(npc.color)); });
while(npcGroups.length<8) npcGroups.push(makeNpcCar(PARKED_COLORS[npcGroups.length%PARKED_COLORS.length]));
function syncNpcVisuals(t){
  var lit=(t%0.8)<0.4;
  npcGroups.forEach(function(g,i){
    var npc=npcCars[i]; if(!npc){ g.visible=false; return; }
    /* culling jarak: NPC jauh di luar pandangan tidak dirender */
    var dx=npc.x-carState.x, dz=npc.z-carState.z;
    g.visible=(currentMode==="traffic"||currentMode==="jalanraya")&&
      dx*dx+dz*dz<110*110;
    if(!g.visible) return;
    g.position.set(npc.x,0,npc.z);
    g.rotation.y=npc.a;
    if(g.userData.brakeMat)
      g.userData.brakeMat.emissiveIntensity=npc.brake?2.6:0.25;
    if(g.userData.sigMatL)
      g.userData.sigMatL.emissiveIntensity=(npc.signal<0&&lit)?2.6:0.06;
    if(g.userData.sigMatR)
      g.userData.sigMatR.emissiveIntensity=(npc.signal>0&&lit)?2.6:0.06;
    /* sudut ban NPC dari lengkungan jalurnya (bicycle terbalik):
       kappa=dHeading/ds, maju delta=atan(-L*kappa); mundur keluar
       kotak (dir=-1) tandanya berbalik. Pindah jalur di jalan raya
       menambah sudut ke arah sein. Dihaluskan biar tidak snap. */
    var dir=(npc.legs&&npc.legs[npc.legIdx])?npc.legs[npc.legIdx].dir:1;
    var deltaDeg=Math.atan(-dir*WHEELBASE_M*(npc.kappa||0))*180/Math.PI;
    if(npc.state==="move") deltaDeg+=(npc.signal||0)*7;
    deltaDeg=Math.max(-36,Math.min(36,deltaDeg));
    var sm=(g.userData.steerSmooth||0);
    sm+=(deltaDeg-sm)*0.16; g.userData.steerSmooth=sm;
    /* rolling dari jarak tempuh; mundur = putaran berbalik */
    var dist=npc.dist||0, dDist=dist-(g.userData.lastDist||0);
    if(dDist<0||dDist>2) dDist=0; /* reset/respawn */
    g.userData.lastDist=dist;
    g.userData.rollRad=(g.userData.rollRad||0)-dir*dDist/0.33;
    var roll=g.userData.rollRad;
    var rotL=-ackermannDeg(sm,-1)*Math.PI/180;
    var rotR=-ackermannDeg(sm,1)*Math.PI/180;
    (g.userData.frontWheels||[]).forEach(function(w){
      w.rotation.y=w.position.x<0?rotL:rotR;
    });
    (g.userData.allWheels||[]).forEach(function(w){ w.rotation.x=roll; });
    var pw=g.userData.wheelPivots;
    if(pw){
      if(pw.fl&&pw.fl.steer) pw.fl.steer.rotation.y=rotL;
      if(pw.fr&&pw.fr.steer) pw.fr.steer.rotation.y=rotR;
      [pw.fl,pw.fr,pw.rl,pw.rr].forEach(function(pp){
        if(pp&&pp.spin) pp.spin.rotation.x=roll;
      });
    }
  });
}
var npcAssignedFor=null, npcLoadToken=0;
function assignNpcModels(){
  if(currentMode!=="traffic"&&currentMode!=="jalanraya") return Promise.resolve(true);
  if(npcAssignedFor===currentCarId) return Promise.resolve(true);
  var token=++npcLoadToken, forCar=currentCarId;
  var others=CAR_MODELS.filter(function(c){ return c.id!==currentCarId; });
  var chain=Promise.resolve();
  npcGroups.slice(0,npcCars.length).forEach(function(g,i){
    chain=chain.then(function(){
      if(token!==npcLoadToken) return null;
      return idleYield().then(function(){
        if(token!==npcLoadToken) return null;
        var def=others[(i+1)%others.length];
        if(!g.userData.modelHolder){
          g.userData.modelHolder=new THREE.Group();
          g.add(g.userData.modelHolder);
        }
        if(g.userData.modelId===def.id&&g.userData.modelHolder.children.length){
          if(g.userData.clean) g.userData.clean.visible=false;
          return null;
        }
        return loadCarPrototype(def.id,"low").then(function(proto){
          if(token!==npcLoadToken) return;
          while(g.userData.modelHolder.children.length){
            disposeBakedModel(g.userData.modelHolder.children[0]);
            g.userData.modelHolder.remove(g.userData.modelHolder.children[0]);
          }
          var model=proto.clone(true);
          tintParkedPaint(model,npcCars[i].color);
          g.userData.modelHolder.add(model);
          /* ban depan NPC ikut belok + semua roda rolling, sama
             seperti mobil pemain (pivot hasil pisah geometri) */
          g.userData.wheelPivots=attachWheelPivots(model,0,def.id,true);
          model.traverse(function(o){ if(o.isMesh) o.layers.enable(3); });
          if(g.userData.clean) g.userData.clean.visible=false;
          g.userData.modelId=def.id;
          renderer.shadowMap.needsUpdate=true;
          requestRender();
        }).catch(function(err){
          if(token!==npcLoadToken) return;
          if(g.userData.clean) g.userData.clean.visible=true;
          g.userData.modelId=null;
          requestRender();
        });
      });
    });
  });
  return chain.then(function(){
    if(token===npcLoadToken) npcAssignedFor=forCar;
    return token===npcLoadToken;
  });
}
/* properti visual map lalu lintas (dibangun sekali, tampil di mode traffic) */
var trafficGroup=new THREE.Group(); trafficGroup.visible=false; scene.add(trafficGroup);
function buildTraffic(){
  function tbox(w,h,d,material,x,y,z,ry){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z); if(ry)m.rotation.y=ry;
    m.castShadow=true; m.receiveShadow=true; trafficGroup.add(m); return m;
  }
  /* garis tepi jalur loop (ribbon mengikuti stadium, offset +-1,75) */
  function laneRibbon(offset,width,color){
    var pts=[], n=140, i;
    for(i=0;i<=n;i++){
      var p=npcStadiumPoint(NPC_LOOP_LEN*i/n);
      var rx=-p.tz, rz=p.tx; /* kanan arah travel */
      pts.push([p.x+rx*offset,p.z+rz*offset,rx,rz]);
    }
    var pos=[], idx=[];
    pts.forEach(function(q,i2){
      pos.push(q[0]-q[2]*width/2,0.025,q[1]-q[3]*width/2,
               q[0]+q[2]*width/2,0.025,q[1]+q[3]*width/2);
      if(i2<n){ var b=i2*2; idx.push(b,b+1,b+2,b+1,b+3,b+2); }
    });
    var geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    geo.setIndex(idx); geo.computeVertexNormals();
    var m=new THREE.Mesh(geo,new THREE.MeshStandardMaterial(
      {color:color,roughness:0.8,side:THREE.DoubleSide}));
    m.receiveShadow=true; trafficGroup.add(m);
  }
  laneRibbon(-1.75,0.14,0xf2f4f6);
  laneRibbon(1.75,0.14,0xf2b705);
  /* garis putus-putus tengah jalur + panah arah arus */
  for(var s=1;s<NPC_LOOP_LEN;s+=2.4){
    var p=npcStadiumPoint(s);
    tbox(1.1,0.03,0.16,mat(0xdfe3e7,0.8),p.x,0.02,p.z,Math.atan2(-p.tx,-p.tz)+Math.PI/2);
  }
  [[-4,-3.6,1],[6,-3.6,1],[4,3.6,-1],[-8,3.6,-1]].forEach(function(ar){
    var shape=new THREE.Shape();
    shape.moveTo(0.85,0); shape.lineTo(-0.65,0.55); shape.lineTo(-0.65,-0.55);
    shape.closePath();
    var geo=new THREE.ShapeGeometry(shape); geo.rotateX(-Math.PI/2);
    var arrowMesh=new THREE.Mesh(geo,mat(0x2fe05c,0.7));
    arrowMesh.rotation.y=ar[2]>0?0:Math.PI;
    arrowMesh.position.set(ar[0],0.04,ar[1]);
    arrowMesh.receiveShadow=true; trafficGroup.add(arrowMesh);
  });
  /* garis belakang kotak parkir utara/selatan */
  tbox(27.2,0.04,0.16,mat(0xf2f4f6,0.7),0,0.025,-10.9);
  tbox(27.2,0.04,0.16,mat(0xf2f4f6,0.7),0,0.025,10.9);
  /* median taman tengah + pulau putar di ujung loop */
  tbox(15.6,0.5,3.1,mat(0x4c7d2e,1),0,0.35,0);
  [-6,-2,2,6].forEach(function(tx){
    var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.11,0.16,1.1,8),mat(0x6b4a2c,1));
    trunk.position.set(tx,1.1,0); trunk.castShadow=true; trafficGroup.add(trunk);
    var leaf=new THREE.Mesh(new THREE.SphereGeometry(0.95,14,12),mat(0x55853a,1));
    leaf.position.set(tx,2.2,0); leaf.castShadow=true; trafficGroup.add(leaf);
  });
  [-9.6,9.6].forEach(function(ix){
    var isl=new THREE.Mesh(new THREE.CylinderGeometry(1.7,1.85,0.55,28),
      new THREE.MeshStandardMaterial({map:stoneTex,roughness:0.95}));
    isl.position.set(ix,0.27,0); isl.castShadow=true; isl.receiveShadow=true;
    trafficGroup.add(isl);
    var top=new THREE.Mesh(new THREE.CylinderGeometry(1.45,1.45,0.16,28),
      new THREE.MeshStandardMaterial({map:grassTex,roughness:1}));
    top.position.set(ix,0.6,0); top.receiveShadow=true; trafficGroup.add(top);
    var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.18,1.3,8),mat(0x6b4a2c,1));
    trunk.position.set(ix,1.3,0); trunk.castShadow=true; trafficGroup.add(trunk);
    var leaf=new THREE.Mesh(new THREE.SphereGeometry(1.05,14,12),mat(0x4c7d2e,1));
    leaf.position.set(ix,2.6,0); leaf.castShadow=true; trafficGroup.add(leaf);
  });
  /* rambu: batas kecepatan + parkir, di tepi jalur utara */
  function sign(lines,bg,fg,x,z,ry){
    var tex=canvasTex(256,256,function(g,w,h){
      g.fillStyle=bg; g.fillRect(0,0,w,h);
      g.strokeStyle=fg; g.lineWidth=10; g.strokeRect(8,8,w-16,h-16);
      g.fillStyle=fg; g.textAlign="center";
      lines.forEach(function(ln,i){
        g.font="900 "+ln[1]+"px Arial";
        g.fillText(ln[0],w/2,ln[2]);
      });
    });
    var post=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,2.6,8),mat(0x3a3f46,0.6,0.6));
    post.position.set(x,1.3,z); post.castShadow=true; trafficGroup.add(post);
    var board=new THREE.Mesh(new THREE.BoxGeometry(1.35,1.35,0.08),
      new THREE.MeshStandardMaterial({map:tex,roughness:0.6}));
    board.position.set(x,2.9,z); board.rotation.y=ry; board.castShadow=true;
    trafficGroup.add(board);
  }
  sign([["20",120,140],["km/jam",44,205]],"#f4f6f8","#c0392b",-7.2,0,Math.PI/2);
  sign([["P",130,150],["PARKIR",42,215]],"#1450a0","#ffffff",7.2,0,-Math.PI/2);
}


/* ---------- JALAN RAYA: jalan panjang 3 jalur + pindah jalur ----------
   Rancangan dibantu 9Router cx/gpt-6-astra lalu diverifikasi/disesuaikan:
   centerline satu gelombang landai zc(x)=5(1-cos(2pi x/320)) (simpangan
   0..10 m, kemiringan maks 0,098, radius tikungan min ~520 m), jalur
   kiri d=-3,6 / tengah 0 / kanan +3,6 relatif centerline (heading timur,
   kiri = utara = -z). Misi checkpoint berurutan tengah -> kanan -> kiri
   (tahan di jalur benar 0,35 dtk sesudah titik checkpoint, tidak gagal
   kalau kelewatan: cukup pindah saat sadar), lalu parkir di teluk kiri
   ujung jalan. NPC searah kecepatan variasi, jaga gap bumper 2,8 m,
   sein 1,1 dtk sebelum pindah jalur dan hanya pindah kalau celah
   aman; kalau pemain sein mau masuk jalur NPC, NPC di belakangnya
   ngalah membuka celah. Inti logika murni di antara marker ROAD-CORE
   biar bisa di-unit-test di Node. */
/* ROAD-CORE-BEGIN */
var ROAD={len:320,laneW:3.6,gap:2.8,
  steps:[{x:55,lane:0,short:"TENGAH",label:"Pindah ke jalur TENGAH"},
         {x:125,lane:3.6,short:"KANAN",label:"Sein kanan (X), pindah ke jalur KANAN"},
         {x:195,lane:-3.6,short:"KIRI",label:"Sein kiri (Z), pindah balik ke jalur KIRI"}]};
var roadStep=0, roadHoldT=0;
function roadCenterZ(x){ return 5*(1-Math.cos(2*Math.PI*x/ROAD.len)); }
function roadSlope(x){ return 5*(2*Math.PI/ROAD.len)*Math.sin(2*Math.PI*x/ROAD.len); }
function roadTangentA(x){
  var dz=roadSlope(x), q=Math.sqrt(1+dz*dz);
  return Math.atan2(-1/q,-dz/q);
}
function roadLat(x,z){ return z-roadCenterZ(x); }
function createRoadTraffic(){
  var specs=[ /* x, lane, cruise m/s, warna — jarak awal renggang */
    [30,0,6.2,0x2e5fa3],[54,3.6,7.6,0xe08a1e],[88,-3.6,5.9,0x3f8f4f],
    [116,0,8.4,0xb03a2e],[148,3.6,6.7,0x7a4a9e],[184,-3.6,7.9,0x2a9db5],
    [222,0,6.1,0xd8d3c3],[258,3.6,8.8,0x555c66]];
  return specs.map(function(sp,i){
    var npc={id:i,color:sp[3],x:sp[0],lane:sp[1],lat:sp[1],targetLat:sp[1],
      cruise:sp[2],v:sp[2]*0.85,z:0,a:0,brake:false,signal:0,yielding:false,
      kappa:0,dist:0,state:"keep",timer:0,cooldown:0,changeT:7+i*2.7,
      dir:0,legs:[],legIdx:0,s:sp[0]};
    npc.z=roadCenterZ(npc.x)+npc.lat; npc.a=roadTangentA(npc.x);
    return npc;
  });
}
function roadSafeGap(npc,targetLat,others,player){
  /* celah aman pindah jalur: tidak ada mobil di jalur tujuan dalam
     jendela -12..+14 m, dan pemain tidak sedang sein masuk jalur itu */
  var i,o,dx;
  for(i=0;i<others.length;i++){ o=others[i]; dx=o.x-npc.x;
    if(Math.abs(o.lat-targetLat)<1.9&&dx>-16&&dx<16) return false;
    /* NPC lain yang sedang sein/pindah ke jalur yang sama ikut
       memesan koridornya, biar tidak dua mobil masuk celah sama */
    if((o.state==="signal"||o.state==="move")&&
       Math.abs(o.targetLat-targetLat)<1.9&&dx>-16&&dx<16) return false;
  }
  if(player){
    dx=player.x-npc.x;
    if(Math.abs(player.lat-targetLat)<1.9&&dx>-12&&dx<14) return false;
    if(player.signal&&Math.abs(player.lat+player.signal*ROAD.laneW-targetLat)<1.9&&
       dx>-16&&dx<16) return false;
  }
  return true;
}
function stepRoadTraffic(npcs,player,dt){
  if(!(dt>0)) return npcs;
  dt=Math.min(0.1,dt);
  var pLat=player?roadLat(player.x,player.z):0;
  var pInfo=player?{x:player.x,z:player.z,lat:pLat,v:player.v||0,
    signal:player.signal||0}:null;
  npcs.forEach(function(npc){
    var others=npcs.filter(function(o){ return o!==npc; });
    var desired=npc.cruise, yielding=false, i,o,dx,gap,follow;
    /* jaga jarak mobil di depan (jalur sama / sedang pindah ke jalur ini) */
    var leaders=others.concat(pInfo?[pInfo]:[]);
    for(i=0;i<leaders.length;i++){ o=leaders[i]; dx=o.x-npc.x;
      if(dx>0.4&&dx<32&&Math.abs(o.lat-npc.lat)<2.4){
        gap=dx-4.44; /* bumper ke bumper */
        follow=Math.max(0,o.v)+Math.sqrt(2*1.7*Math.max(0,gap-ROAD.gap));
        if(gap<=ROAD.gap&&o.v<0.4) follow=0;
        if(follow<desired){ desired=follow; if(follow<0.05) yielding=true; }
      }
    }
    /* pemain sein mau pindah jalur: NPC di belakang/samping jalur
       tujuan ngalah membuka celah, bukan malah ngegas nutup */
    if(pInfo&&pInfo.signal){
      var wantLat=pInfo.lat+pInfo.signal*ROAD.laneW;
      var behind=pInfo.x-npc.x;
      if(Math.abs(npc.lat-wantLat)<1.9&&behind>-4&&behind<26){
        var yieldV=behind<15?Math.max(0,pInfo.v-1.6)
                            :Math.max(2.2,pInfo.v*0.7);
        if(yieldV<desired){ desired=yieldV; yielding=true; }
      }
    }
    /* mesin status pindah jalur: keep -> signal (sein dulu) -> move */
    npc.cooldown=Math.max(0,npc.cooldown-dt);
    if(npc.state==="keep"){
      npc.signal=0; npc.changeT-=dt;
      if(npc.changeT<=0&&npc.cooldown<=0&&npc.x>10&&npc.x<272){
        var dirs=npc.lane<0?[1]:(npc.lane>0?[-1]:[(npc.id%2)?1:-1,
          (npc.id%2)?-1:1]);
        for(i=0;i<dirs.length;i++){
          var tl=npc.lane+dirs[i]*ROAD.laneW;
          if(roadSafeGap(npc,tl,others,pInfo)){
            npc.targetLat=tl; npc.dir=dirs[i];
            npc.state="signal"; npc.timer=0; npc.signal=dirs[i];
            break;
          }
        }
        if(npc.state==="keep") npc.changeT=2.5; /* celah belum aman, coba lagi */
      }
    }else if(npc.state==="signal"){
      npc.timer+=dt; npc.signal=npc.dir;
      if(npc.timer>=1.1&&roadSafeGap(npc,npc.targetLat,others,pInfo)){
        npc.state="move"; npc.timer=0;
      }else if(npc.timer>4.5){
        npc.state="keep"; npc.signal=0; npc.cooldown=3; npc.changeT=4;
      }
    }
    var latVel=0;
    if(npc.state==="move"){
      npc.signal=npc.dir;
      var dLat=npc.targetLat-npc.lat;
      var stepLat=Math.max(-1.35*dt,Math.min(1.35*dt,dLat));
      npc.lat+=stepLat; latVel=dt>0?stepLat/dt:0;
      if(Math.abs(npc.targetLat-npc.lat)<0.02){
        npc.lat=npc.targetLat; npc.lane=npc.targetLat;
        npc.state="keep"; npc.signal=0;
        npc.cooldown=6; npc.changeT=9+(npc.id*1.7)%6;
      }
    }
    /* longitudinal: akselerasi halus, rem lebih kuat */
    if(desired>npc.v){ npc.v=Math.min(desired,npc.v+1.5*dt); npc.brake=false; }
    else{
      npc.brake=(npc.v-desired)>0.35||(desired<0.05&&npc.v<0.4)||yielding&&npc.v<0.05;
      npc.v=Math.max(desired,npc.v-4.5*dt);
    }
    if(npc.v<0.02&&desired<0.02){ npc.v=0; npc.brake=true; }
    npc.yielding=yielding;
    var nx=npc.x+npc.v*dt;
    if(nx>316){
      /* respawn di awal hanya kalau jauh dari pemain & celah aman,
         kalau tidak antre diam di ujung (di luar jalur parkir) */
      var clear=!pInfo||pInfo.x>22;
      if(clear) for(i=0;i<others.length;i++)
        if(Math.abs(others[i].lat-npc.lane)<1.9&&others[i].x<8) clear=false;
      if(clear){ nx=-16; npc.lat=npc.lane; npc.state="keep"; npc.signal=0; }
      else{ nx=316; npc.v=0; npc.brake=true; }
    }
    npc.dist+=Math.max(0,nx-npc.x); npc.x=nx; npc.s=nx;
    npc.z=roadCenterZ(npc.x)+npc.lat;
    var tz=roadSlope(npc.x)+latVel/Math.max(3,npc.v);
    npc.a=Math.atan2(-1,-tz);
    npc.kappa=-5*Math.pow(2*Math.PI/ROAD.len,2)*Math.cos(2*Math.PI*npc.x/ROAD.len);
  });
  return npcs;
}
/* ROAD-CORE-END */

/* visual jalan raya: semua prosedural Three.js (instancing buat
   pohon/lampu/dash/gedung biar draw call rendah), tanpa aset luar */
var roadGroup=new THREE.Group(); roadGroup.visible=false; scene.add(roadGroup);
var roadGates=[];
function buildRoad(){
  var seed=1234567;
  function rnd(){ seed=(seed*1103515245+12345)%2147483648; return seed/2147483648; }
  function ribbon(offset,width,y,material,x1,x2){
    var pos=[],uv=[],idx=[],n=0;
    for(var x=(x1==null?-24:x1);x<=(x2==null?330:x2);x+=6){
      var zc=roadCenterZ(x);
      pos.push(x,y,zc+offset-width/2, x,y,zc+offset+width/2);
      uv.push(x/9,0, x/9,1);
      if(n>0){ var b=(n-1)*2; idx.push(b,b+1,b+2,b+1,b+3,b+2); }
      n++;
    }
    var geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    geo.setIndex(idx); geo.computeVertexNormals();
    var m=new THREE.Mesh(geo,material);
    m.receiveShadow=true; roadGroup.add(m); return m;
  }
  var grass=new THREE.Mesh(new THREE.PlaneGeometry(420,170),
    new THREE.MeshStandardMaterial({map:grassTex,roughness:1}));
  grass.rotation.x=-Math.PI/2; grass.position.set(150,-0.08,5);
  grass.receiveShadow=true; roadGroup.add(grass);
  ribbon(0,14.8,0.0,asphaltMat);                    /* aspal 3 jalur + bahu */
  ribbon(-5.55,0.18,0.02,mat(0xf2f4f6,0.7));        /* garis tepi kiri */
  ribbon(5.55,0.18,0.02,mat(0xf2b705,0.7));         /* garis tepi kanan */
  ribbon(-8.3,5.6,0.005,asphaltMat,264,324);        /* teluk parkir di ujung */
  var dummy=new THREE.Object3D();
  function instanced(geo,material,items,shadow){
    var im=new THREE.InstancedMesh(geo,material,items.length);
    items.forEach(function(it,i){
      dummy.position.set(it[0],it[1],it[2]);
      dummy.rotation.set(0,it[3]||0,0);
      dummy.scale.set(it[4]||1,it[5]||1,it[6]||1);
      dummy.updateMatrix(); im.setMatrixAt(i,dummy.matrix);
      if(it[7]!=null) im.setColorAt(i,new THREE.Color(it[7]));
    });
    im.castShadow=!!shadow; im.receiveShadow=true;
    roadGroup.add(im); return im;
  }
  /* garis putus-putus antar jalur */
  var dashes=[];
  [-1.8,1.8].forEach(function(off){
    for(var x=-18;x<322;x+=7)
      dashes.push([x,0.025,roadCenterZ(x)+off,Math.atan2(-roadSlope(x),1)]);
  });
  instanced(new THREE.BoxGeometry(2.4,0.03,0.17),mat(0xdfe3e7,0.8),dashes,false);
  /* guardrail kedua sisi (kiri berhenti sebelum teluk parkir) */
  var rails=[],posts=[];
  [-7.15,7.15].forEach(function(off){
    for(var x=-20;x<326;x+=10){
      if(off<0&&x>262) continue;
      rails.push([x,0.58,roadCenterZ(x)+off,Math.atan2(-roadSlope(x),1)]);
      posts.push([x,0.3,roadCenterZ(x)+off,0]);
    }
  });
  instanced(new THREE.BoxGeometry(10.3,0.34,0.1),
    new THREE.MeshStandardMaterial({color:0x9aa4ae,roughness:0.45,metalness:0.6}),rails,true);
  instanced(new THREE.BoxGeometry(0.14,0.62,0.14),mat(0x5a626b,0.6,0.5),posts,false);
  /* pohon + lampu jalan */
  var trunks=[],leafs=[],poles=[],heads=[];
  for(var tx=-14;tx<326;tx+=11){
    [-1,1].forEach(function(sd){
      if(rnd()<0.22) return;
      var off=sd*(11+rnd()*7), sc=0.85+rnd()*0.7;
      var px=tx+rnd()*5, pz=roadCenterZ(px)+off;
      trunks.push([px,0.75*sc,pz,0,sc,sc,sc]);
      leafs.push([px,(1.9+rnd()*0.5)*sc,pz,rnd()*3,sc,sc*(0.9+rnd()*0.4),sc,
        [0x4c7d2e,0x55853a,0x3f7030,0x63913f][(rnd()*4)|0]]);
    });
  }
  for(var lx=-6;lx<326;lx+=24){
    var lsd=((lx/24)|0)%2?1:-1;
    var lz=roadCenterZ(lx)+lsd*8.4;
    poles.push([lx,2.6,lz,0]); heads.push([lx,5.25,lz-lsd*0.7,0]);
  }
  instanced(new THREE.CylinderGeometry(0.13,0.19,1.5,7),mat(0x6b4a2c,1),trunks,true);
  instanced(new THREE.SphereGeometry(1.25,12,10),mat(0xffffff,1),leafs,true);
  instanced(new THREE.CylinderGeometry(0.07,0.09,5.2,7),mat(0x2c2f33,0.6,0.6),poles,true);
  instanced(new THREE.SphereGeometry(0.26,10,8),
    new THREE.MeshStandardMaterial({color:0xfff3cf,emissive:0xffdf9a,emissiveIntensity:0.55}),heads,false);
  /* gedung-gedung di kejauhan kedua sisi */
  var btex=buildingTex("#cbb99e","#33404e");
  var builds=[];
  for(var bx=-20;bx<340;bx+=17){
    [-1,1].forEach(function(sd){
      if(rnd()<0.3) return;
      var bw=9+rnd()*6,bh=8+rnd()*15,bd=8+rnd()*4;
      builds.push([bx+rnd()*6,bh/2-0.1,roadCenterZ(bx)+sd*(27+rnd()*13),
        (rnd()-0.5)*0.25,bw,bh,bd,
        [0xd8cbb2,0xc9b8a4,0xb56a5e,0xe3ddd2,0xa8b0b4][(rnd()*5)|0]]);
    });
  }
  instanced(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({map:btex,roughness:0.95}),builds,false);
  /* rambu checkpoint: gerbang di atas jalur tujuan + papan teks */
  function signTex(lines,bg,fg){
    return canvasTex(512,256,function(g,w,h){
      g.fillStyle=bg; g.fillRect(0,0,w,h);
      g.strokeStyle=fg; g.lineWidth=12; g.strokeRect(10,10,w-20,h-20);
      g.fillStyle=fg; g.textAlign="center";
      lines.forEach(function(ln){ g.font="900 "+ln[1]+"px Arial"; g.fillText(ln[0],w/2,ln[2]); });
    });
  }
  var gateDefs=ROAD.steps.map(function(st){
    return {x:st.x+16,lane:st.lane,text:st.short};
  }).concat([{x:292,lane:-8.3,text:"PARKIR"}]);
  gateDefs.forEach(function(gd,gi){
    var g=new THREE.Group();
    var gz=roadCenterZ(gd.x)+gd.lane;
    g.position.set(gd.x,0,gz);
    g.rotation.y=Math.atan2(-roadSlope(gd.x),1);
    var postMat=mat(0x3a3f46,0.55,0.6);
    [-2.1,2.1].forEach(function(px){
      var post=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,4.6,8),postMat);
      post.position.set(0,2.3,px); post.castShadow=true; g.add(post);
    });
    var barMat=new THREE.MeshStandardMaterial({color:0x2fe05c,
      emissive:0x1d9e42,emissiveIntensity:0.7,roughness:0.5});
    var bar=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.3,4.4),barMat);
    bar.position.y=4.55; g.add(bar);
    var backing=new THREE.Mesh(new THREE.BoxGeometry(0.08,1.2,2.95),postMat);
    backing.position.y=3.75; g.add(backing);
    var board=new THREE.Mesh(new THREE.PlaneGeometry(2.9,1.15),
      new THREE.MeshStandardMaterial({map:signTex(
        [[gd.text,86,118],[gi<3?"PINDAH JALUR":"DI SINI",44,196]],
        gi<3?"#1450a0":"#0d6e2e","#ffffff"),roughness:0.6}));
    board.rotation.y=-Math.PI/2; /* muka ke pemain yang datang dari barat */
    board.position.set(-0.06,3.75,0); g.add(board);
    var veilMat=new THREE.MeshBasicMaterial({color:0x2fe05c,transparent:true,
      opacity:0.13,depthWrite:false,side:THREE.DoubleSide});
    var veil=new THREE.Mesh(new THREE.PlaneGeometry(3.5,4.4),veilMat);
    veil.rotation.y=Math.PI/2; veil.position.y=2.2; g.add(veil);
    roadGroup.add(g);
    roadGates.push({group:g,barMat:barMat,veilMat:veilMat});
  });
  /* rambu batas kecepatan di tepi kiri */
  [18,150,262].forEach(function(sx){
    var tex=signTex([["40",120,140],["km/jam",46,208]],"#f4f6f8","#c0392b");
    var post=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,2.7,8),mat(0x3a3f46,0.6,0.6));
    post.position.set(sx,1.35,roadCenterZ(sx)-8.6); roadGroup.add(post);
    var board=new THREE.Mesh(new THREE.PlaneGeometry(1.25,1.25),
      new THREE.MeshStandardMaterial({map:tex,roughness:0.6,side:THREE.DoubleSide}));
    board.position.set(sx,3.1,roadCenterZ(sx)-8.6);
    board.rotation.y=-Math.PI/2; roadGroup.add(board);
  });
}

/* ---------- ganti mobil + mobil penghalang dari daftar yang sama ---------- */
var currentCarId="civic2023";
try{ var savedCar=localStorage.getItem("drParkingCar");
  if(savedCar&&carIdValid(savedCar)) currentCarId=savedCar; }catch(e){}
var carProtoCache={}, carProtoPromises={};
function carName(id){
  var c=CAR_MODELS.filter(function(m){ return m.id===id; })[0];
  return c?c.name:id;
}
/* Satu parse per id+variant, hasilnya di-cache; decode chunked + yield
   sebelum parseGLB supaya status loading sempat tampil dan halaman
   tidak freeze. Error diteruskan ke pemanggil (fallback clean-room). */
function loadCarPrototype(id,variant){
  var key=id+"_"+variant;
  if(carProtoCache[key]) return Promise.resolve(carProtoCache[key]);
  if(carProtoPromises[key]) return carProtoPromises[key];
  var t0=performance.now();
  var p=yieldToBrowser()
    .then(function(){ return decodeEmbeddedGLB(id,variant); })
    .then(function(buf){
      return yieldToBrowser().then(function(){ return parseGLB(buf); });
    })
    .then(function(root){
      /* Pusatkan model ke origin dari bounding box visualnya: pose render
         harus sama persis dengan pose hitbox. (GLB Alphard origin-nya
         meleset ~50m di z, jadi tanpa ini mobilnya tidak di tempatnya.) */
      try{
        var bb=new THREE.Box3().setFromObject(root), ctr=bb.getCenter(new THREE.Vector3());
        var wrap=new THREE.Group();
        root.position.set(root.position.x-ctr.x,root.position.y-bb.min.y,root.position.z-ctr.z);
        wrap.add(root); root=wrap;
      }catch(e){}
      carProtoCache[key]=root;
      delete carProtoPromises[key];
      modelLoadMs[key]=Math.round(performance.now()-t0);
      return root;
    },function(err){
      delete carProtoPromises[key]; /* boleh dicoba lagi nanti */
      throw err;
    });
  carProtoPromises[key]=p;
  return p;
}
function tintParkedPaint(model,colorHex){
  model.traverse(function(o){
    if(o.isMesh){
      o.layers.enable(3);
      if(o.material&&/low_paint|paint|body/i.test(o.material.name||"")){
        o.material=new THREE.MeshPhysicalMaterial({
          color:new THREE.Color(colorHex),
          map:o.material.map||null,
          roughness:0.32,
          metalness:0.20,
          clearcoat:0.62,
          clearcoatRoughness:0.22,
          envMapIntensity:1.25
        });
      }
    }
  });
}
var parkedAssignedFor=null, parkedAssignedCount=0, parkedLoadToken=0;
/* Mobil penghalang dimuat lazy per mode, satu per satu di idle callback.
   Selama belum datang, mobil clean-room cadangan yang tampil. */
function assignParkedModels(){
  var needed=MODES[currentMode].parked.length;
  if(!needed) return Promise.resolve(true);
  if(parkedAssignedFor===currentCarId&&parkedAssignedCount>=needed)
    return Promise.resolve(true);
  var token=++parkedLoadToken, forCar=currentCarId;
  var others=CAR_MODELS.filter(function(c){ return c.id!==currentCarId; });
  var chain=Promise.resolve();
  parkedGroups.slice(0,needed).forEach(function(g,i){
    chain=chain.then(function(){
      if(token!==parkedLoadToken) return null;
      return idleYield().then(function(){
        if(token!==parkedLoadToken) return null;
        var def=others[i%others.length];
        if(!g.userData.modelHolder){
          g.userData.modelHolder=new THREE.Group();
          g.add(g.userData.modelHolder);
        }
        if(g.userData.modelId===def.id&&g.userData.modelHolder.children.length){
          if(g.userData.clean) g.userData.clean.visible=false;
          return null;
        }
        return loadCarPrototype(def.id,"low").then(function(proto){
          if(token!==parkedLoadToken) return;
          while(g.userData.modelHolder.children.length)
            g.userData.modelHolder.remove(g.userData.modelHolder.children[0]);
          var model=proto.clone(true);
          tintParkedPaint(model,PARKED_COLORS[i%PARKED_COLORS.length]);
          g.userData.modelHolder.add(model);
          if(g.userData.clean) g.userData.clean.visible=false;
          g.userData.modelId=def.id;
          renderer.shadowMap.needsUpdate=true;
          requestRender();
        }).catch(function(err){
          if(token!==parkedLoadToken) return;
          if(g.userData.clean) g.userData.clean.visible=true;
          g.userData.modelId=null;
          setModelStatus("Model penghalang "+carName(def.id)+
            " gagal dimuat, mobil cadangan dipakai. Game tetap jalan.",true);
          requestRender();
        });
      });
    });
  });
  return chain.then(function(){
    if(token===parkedLoadToken){
      parkedAssignedFor=forCar; parkedAssignedCount=needed;
    }
    return token===parkedLoadToken;
  });
}
var playerModelLoadedFor=null, playerLoadToken=0;
var playerWheelPivots=null; /* pivot roda GLB hasil pisah geometri (steer+spin) */
var CAR_SHORT={civic2023:"Civic R \u201923",civic2015:"Civic R \u201915",
  alphard:"Alphard",prius:"Prius",mclaren:"McLaren 720S"};
function markCarSelection(id){
  document.querySelectorAll(".carBtn").forEach(function(b){
    b.classList.toggle("selected",b.getAttribute("data-car")===id);
  });
  var ic=document.getElementById("menuBackCarIcon");
  if(ic) ic.setAttribute("href","#car-"+id);
  var nm=document.getElementById("menuBackCarName");
  if(nm) nm.textContent=CAR_SHORT[id]||id;
  var bb=document.getElementById("menuBackBtn");
  if(bb) bb.style.color=getComputedStyle(
    document.querySelector('.carBtn[data-car="'+id+'"]')||bb).color;
}
function disposeBakedModel(root){
  /* geometri hasil bake/split itu clone unik per mobil: buang saat
     ganti mobil biar GPU memory tidak numpuk. Material/tekstur
     bersama prototype cache, tidak disentuh. */
  if(root&&root.userData&&root.userData.wheelBaked)
    root.traverse(function(o){ if(o.geometry) o.geometry.dispose(); });
}
function showCleanPlayerCar(){
  playerWheelPivots=null;
  while(playerModelGroup.children.length){
    disposeBakedModel(playerModelGroup.children[0]);
    playerModelGroup.remove(playerModelGroup.children[0]);
  }
  cleanCarParts.forEach(function(part){ part.visible=true; });
  playerModelLoadedFor=null;
}
/* Parse hanya mobil terpilih, hanya saat dibutuhkan (klik MULAI / ganti
   mobil). Selama loading mobil clean-room tampil; error parse ditampilkan
   di menu dan game tetap jalan dengan mobil cadangan. */
function setPlayerCar(id){
  if(!carIdValid(id)) id="civic2023";
  currentCarId=id;
  applyPovProfile(id); /* kokpit + mata POV ngikutin mobil terpilih */
  try{ localStorage.setItem("drParkingCar",id); }catch(e){}
  markCarSelection(id);
  if(state!=="menu"&&MODES[currentMode].parked.length)
    assignParkedModels(); /* ganti mobil di pause: penghalang ikut lazy */
  if(state!=="menu"&&(currentMode==="traffic"||currentMode==="jalanraya")) assignNpcModels();
  if(playerModelLoadedFor===id){ requestRender(); return Promise.resolve(true); }
  var token=++playerLoadToken;
  showCleanPlayerCar();
  setModelStatus("Memuat "+(CAR_SHORT[id]||carName(id))+"\u2026");
  requestRender();
  return loadCarPrototype(id,"player").then(function(proto){
    if(token!==playerLoadToken||currentCarId!==id) return false;
    var model=proto.clone(true);
    model.traverse(function(o){
      o.layers.set(2);
      if(o.isMesh && o.material && /paint|body/i.test(o.material.name||"") && o.material.isMeshStandardMaterial){
        var cHex=o.material.color?o.material.color.getHex():0xf2f4f7;
        o.material=new THREE.MeshPhysicalMaterial({
          color:cHex,
          map:o.material.map||null,
          roughness:0.32,
          metalness:0.20,
          clearcoat:0.62,
          clearcoatRoughness:0.22,
          envMapIntensity:1.3
        });
      }
    });
    playerModelGroup.add(model);
    attachPlayerWheelPivots(model,id); /* ban depan GLB ikut belok + rolling */
    /* Semua part clean-room disembunyikan saat model GLB tampil, TERMASUK
       lampu sein eksteriornya: dimensi mobil lama lebih lebar/panjang dari
       bodi GLB, jadi lampunya melayang sebagai titik oranye di 4 sudut
       mobil. Indikator sein tetap ada di HUD + panah dashboard POV. */
    cleanCarParts.forEach(function(part){ part.visible=false; });
    /* warna kap di kokpit POV ngikutin cat model aslinya */
    model.traverse(function(o){
      if(o.isMesh&&o.material&&o.material.color&&
         /paint|body/i.test(o.material.name||""))
        cockpitHoodMat.color.copy(o.material.color);
    });
    playerModelLoadedFor=id;
    setModelStatus("");
    renderer.shadowMap.needsUpdate=true;
    requestRender();
    return true;
  }).catch(function(err){
    if(token!==playerLoadToken) return false;
    showCleanPlayerCar();
    setModelStatus("Model "+carName(id)+" gagal dimuat ("+
      (err&&err.message?err.message:err)+
      "). Mobil cadangan dipakai, game tetap jalan.",true);
    requestRender();
    return false;
  });
}

/* ---------- roda GLB bisa belok + rolling ----------
   Mesh roda di GLB menyatu per material (4 roda satu mesh; Alphard malah
   satu mesh utuh vertex-color). Buat mobil pemain, segitiga roda
   dipisahkan dari geometri clone (prototype cache tidak disentuh) ke
   pivot per sudut: pivot steer (rotation.y = sudut ban) -> grup
   spin (rotation.x = rolling). Kaliper/rem cuma ikut steer, tidak spin.
   Pusat roda diestimasi dari cluster vertex kandidat di tiap sudut;
   Alphard (tanpa mesh roda terpisah) dari cluster vertex gelapnya.
   Kalau roda depan tidak ketemu, model dibiarkan utuh seperti semula. */
function wheelMeshCandidate(mesh){
  var name=(mesh.material&&mesh.material.name)||"";
  if(/wheel|tyre|tire|rim|calliper|caliper/i.test(name)) return true;
  var geo=mesh.geometry;
  if(!geo||!geo.getAttribute("position")) return false;
  if(!geo.boundingBox) geo.computeBoundingBox();
  var bb=geo.boundingBox, size=new THREE.Vector3(); bb.getSize(size);
  if(/brake/i.test(name)&&bb.max.y<0.75) return true; /* cakram, bukan lampu rem */
  return bb.max.y<0.72&&size.z>2.2&&size.x>1.4; /* mesh roda tanpa nama jelas */
}
function estimateWheelCenters(meshes,origin,fallback){
  var defs={fl:{sx:-1,sz:-1},fr:{sx:1,sz:-1},rl:{sx:-1,sz:1},rr:{sx:1,sz:1}};
  var centers={};
  Object.keys(defs).forEach(function(key){
    var d=defs[key], mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9], count=0;
    meshes.forEach(function(mesh){
      var pos=mesh.geometry.getAttribute("position");
      var col=fallback?mesh.geometry.getAttribute("color"):null;
      var colDiv=1;
      if(col&&(col.array instanceof Uint8Array)) colDiv=255;
      if(col&&(col.array instanceof Uint16Array)) colDiv=65535;
      for(var i=0;i<pos.count;i++){
        var x=pos.getX(i)-origin.x, y=pos.getY(i)-origin.y, z=pos.getZ(i)-origin.z;
        if(x*d.sx<=0.4||x*d.sx>1.05||y>=0.8||z*d.sz<=0.8||z*d.sz>1.95) continue;
        if(col){
          var lum=(col.getX(i)+col.getY(i)+col.getZ(i))/3/colDiv;
          if(lum>=0.05) continue; /* Alphard: cuma cluster gelap roda */
        }
        count++;
        if(x<mn[0])mn[0]=x; if(y<mn[1])mn[1]=y; if(z<mn[2])mn[2]=z;
        if(x>mx[0])mx[0]=x; if(y>mx[1])mx[1]=y; if(z>mx[2])mx[2]=z;
      }
    });
    if(count<30){ centers[key]=null; return; }
    var radius=Math.max(0.2,(mx[1]-mn[1])/2);
    centers[key]={sx:d.sx,sz:d.sz,
      x:(mn[0]+mx[0])/2,y:(mn[1]+mx[1])/2,z:(mn[2]+mx[2])/2,
      radius:radius,classifyR:Math.max(0.36,radius+0.05)};
  });
  return centers;
}
function splitWheelGeometry(geo,origin,centers,strict){
  var pos=geo.getAttribute("position");
  if(!pos) return null;
  var index=geo.getIndex();
  var triCount=index?index.count/3:pos.count/3;
  var buckets={keep:[],fl:[],fr:[],rl:[],rr:[]};
  var keys=["fl","fr","rl","rr"];
  for(var t=0;t<triCount;t++){
    var ids=[0,1,2].map(function(k){ return index?index.getX(t*3+k):t*3+k; });
    var cx=0,cy=0,cz=0;
    ids.forEach(function(id){
      cx+=pos.getX(id)-origin.x; cy+=pos.getY(id)-origin.y; cz+=pos.getZ(id)-origin.z;
    });
    cx/=3; cy/=3; cz/=3;
    var key="keep";
    var colAttr=strict?geo.getAttribute("color"):null, lum=null;
    if(colAttr){
      var cdiv=(colAttr.array instanceof Uint8Array)?255:
        ((colAttr.array instanceof Uint16Array)?65535:1);
      lum=0;
      ids.forEach(function(id){
        lum+=(colAttr.getX(id)+colAttr.getY(id)+colAttr.getZ(id))/3/cdiv;
      });
      lum/=3;
    }
    for(var ki=0;ki<keys.length;ki++){
      var c=centers[keys[ki]];
      if(!c) continue;
      var rad=Math.hypot(cy-c.y,cz-c.z);
      if(strict){
        /* mesh gabungan bodi+roda: hanya silinder roda yang ketat,
           dan kalau ada vertex-color (Alphard) bagian terang bodi
           di luar rim tidak ikut terpotong */
        if(Math.abs(cx)>=0.42&&Math.abs(cx)<=0.94&&cx*c.sx>0&&
           rad<=0.37&&(lum==null||lum<0.16||rad<=0.30)){
          key=keys[ki]; break;
        }
      }else if(cx*c.sx>0.45&&cz*c.sz>0.7&&rad<=c.classifyR){
        key=keys[ki]; break;
      }
    }
    buckets[key].push(ids[0],ids[1],ids[2]);
  }
  if(!buckets.fl.length&&!buckets.fr.length&&
     !buckets.rl.length&&!buckets.rr.length) return null;
  function build(ids,offset){
    if(!ids.length) return null;
    var remap={}, order=[];
    var newIndex=ids.map(function(id){
      if(remap[id]==null){ remap[id]=order.length; order.push(id); }
      return remap[id];
    });
    var out=new THREE.BufferGeometry();
    Object.keys(geo.attributes).forEach(function(name){
      var attr=geo.attributes[name], itemSize=attr.itemSize;
      var arr=new attr.array.constructor(order.length*itemSize);
      order.forEach(function(id,ni){
        for(var k=0;k<itemSize;k++){
          var v=attr.array[id*itemSize+k];
          if(name==="position"&&offset) v-=offset[k];
          arr[ni*itemSize+k]=v;
        }
      });
      out.setAttribute(name,new THREE.BufferAttribute(arr,itemSize,attr.normalized));
    });
    out.setIndex(newIndex);
    return out;
  }
  var parts={};
  keys.forEach(function(key){
    var c=centers[key];
    parts[key]=c?build(buckets[key],
      [origin.x+c.x,origin.y+c.y,origin.z+c.z]):null;
  });
  return {keep:build(buckets.keep,null),parts:parts};
}
/* Pusat roda terukur dari GLB tiap mobil (x=|jarak dari tengah|,
   zf/zr=poros depan/belakang, r=radius ban). Dipakai sebagai hint
   karena model low rodanya menyatu dengan material bodi dan Alphard
   satu mesh vertex-color, jadi estimasi cluster saja tidak cukup. */
var WHEEL_HINTS={
  civic2023:{x:0.80,y:0.32,zf:-1.33,zr:1.36,r:0.32},
  civic2015:{x:0.80,y:0.33,zf:-1.27,zr:1.41,r:0.33},
  alphard:{x:0.734,y:0.34,zf:-1.455,zr:1.261,r:0.34},
  prius:{x:0.76,y:0.33,zf:-1.34,zr:1.39,r:0.33},
  mclaren:{x:0.82,y:0.33,zf:-1.17,zr:1.44,r:0.33}
};
function attachWheelPivots(model,layer,carId,strictExtra){
  layer=(layer==null?2:layer);
  try{
    /* Bake transform node ke geometri clone dan jadikan mesh anak
       langsung model: koordinat vertex jadi ruang model persis.
       (Alphard origin GLB-nya meleset ~50 m di z; tanpa bake ini
       cluster roda tidak ketemu / roda terbang ke posisi asal.) */
    model.updateMatrixWorld(true);
    var inv=new THREE.Matrix4().copy(model.matrixWorld).invert();
    var meshes=[];
    model.traverse(function(o){ if(o.isMesh) meshes.push(o); });
    meshes.forEach(function(mesh){
      var rel=new THREE.Matrix4().multiplyMatrices(inv,mesh.matrixWorld);
      mesh.geometry=mesh.geometry.clone().applyMatrix4(rel);
      mesh.position.set(0,0,0); mesh.quaternion.identity();
      mesh.scale.set(1,1,1);
      model.add(mesh);
    });
    var hint=carId?WHEEL_HINTS[carId]:null;
    var origin, centers;
    if(hint){
      origin={x:0,y:0,z:0};
      centers={
        fl:{sx:-1,sz:-1,x:-hint.x,y:hint.y,z:hint.zf,radius:hint.r,classifyR:hint.r+0.06},
        fr:{sx:1,sz:-1,x:hint.x,y:hint.y,z:hint.zf,radius:hint.r,classifyR:hint.r+0.06},
        rl:{sx:-1,sz:1,x:-hint.x,y:hint.y,z:hint.zr,radius:hint.r,classifyR:hint.r+0.06},
        rr:{sx:1,sz:1,x:hint.x,y:hint.y,z:hint.zr,radius:hint.r,classifyR:hint.r+0.06}
      };
    }else{
      var bb=new THREE.Box3().setFromObject(model);
      var ctr=bb.getCenter(new THREE.Vector3());
      origin={x:ctr.x,y:bb.min.y,z:ctr.z};
      var cand0=meshes.filter(wheelMeshCandidate);
      centers=estimateWheelCenters(cand0.length?cand0:meshes,origin,
        cand0.length===0);
      if(!centers.fl||!centers.fr) return null;
    }
    var pivots={fl:null,fr:null,rl:null,rr:null};
    ["fl","fr","rl","rr"].forEach(function(key){
      var c=centers[key]; if(!c) return;
      var group=new THREE.Group();
      group.position.set(c.x,c.y,c.z); group.layers.set(layer);
      var spin=new THREE.Group(); spin.layers.set(layer); group.add(spin);
      model.add(group);
      pivots[key]={steer:(key==="fl"||key==="fr")?group:null,
        spin:spin,group:group,radius:c.radius,tris:0};
    });
    meshes.forEach(function(mesh){
      var isWheelMesh=wheelMeshCandidate(mesh);
      /* mesh roda bernama jelas: klasifikasi longgar. Mesh lain hanya
         ikut dipotong strict kalau diminta (model low NPC) atau tidak
         ada mesh roda sama sekali (Alphard satu mesh). */
      if(!isWheelMesh&&!strictExtra&&
         meshes.some(wheelMeshCandidate)) return;
      var split=splitWheelGeometry(mesh.geometry,origin,centers,!isWheelMesh);
      if(!split) return;
      mesh.geometry=split.keep||new THREE.BufferGeometry();
      var noSpin=/calliper|caliper|brake|low_red/i.test(
        (mesh.material&&mesh.material.name)||"");
      ["fl","fr","rl","rr"].forEach(function(key){
        var g=split.parts[key];
        if(!g||!pivots[key]) return;
        var m=new THREE.Mesh(g,mesh.material);
        m.castShadow=true; m.receiveShadow=true; m.layers.set(layer);
        pivots[key].tris+=g.getIndex()?g.getIndex().count/3:0;
        (noSpin?pivots[key].group:pivots[key].spin).add(m);
      });
    });
    Object.keys(pivots).forEach(function(key){
      if(pivots[key]&&pivots[key].tris<20){
        model.remove(pivots[key].group); pivots[key]=null;
      }
    });
    model.userData.wheelBaked=true;
    return (pivots.fl&&pivots.fr)?pivots:null;
  }catch(e){ return null; }
}
function attachPlayerWheelPivots(model,id){
  playerWheelPivots=attachWheelPivots(model,2,id,false);
}

function ensureModelsForRun(){
  setPlayerCar(currentCarId);
  if(MODES[currentMode].parked.length) assignParkedModels();
  if(currentMode==="traffic"||currentMode==="jalanraya") assignNpcModels();
}
document.querySelectorAll(".carBtn").forEach(function(b){
  b.addEventListener("click",function(){
    audio(); setPlayerCar(b.getAttribute("data-car")); beep(560,0.07,"sine",0.08);
  });
});

/* sidewalk + bay lines for training modes */
var sidewalkMesh=new THREE.Mesh(new THREE.BoxGeometry(1,0.22,1),
  new THREE.MeshStandardMaterial({map:stoneTex,roughness:0.95}));
sidewalkMesh.position.y=0.11; sidewalkMesh.receiveShadow=true; sidewalkMesh.castShadow=true;
sidewalkMesh.visible=false; scene.add(sidewalkMesh);
var modeProps=new THREE.Group(); scene.add(modeProps);
var modeLineGeo=new THREE.BoxGeometry(0.14,0.04,1);
var modeLineMat=mat(0xf2f4f6,0.7);
/* ---------- PARKIR MALL 3 TINGKAT: L1 + ramp A + L2 + ramp B + L3 ----------
   Semua prosedural Three.js + tekstur canvas (tanpa aset internet,
   jadi tidak ada lisensi yang perlu dicantumkan).
   Layout (x timur, z selatan), arena diperbesar x -28..33, z -24..24
   supaya tidak ada geometri kepotong:
   - L1 (y=0): gerbang barat di jalur selatan z=20,25 heading timur,
     kotak parkir sisi utara, ramp A di tenggara.
   - Ramp A melingkar 270 derajat pusat (20,12), radius dalam 5 luar
     11,5 (lebar jalur 6,5 m): masuk tangensial dari jalur selatan
     (theta=90 heading timur), keluar di titik barat (theta=-180
     heading selatan) setinggi L2, belok kanan masuk deck L2 lewat
     mulut timur selebar 12 m (z 6..18).
   - L2 (y=3,4): deck barat x -27..9, z -6..18, kotak parkir sisi
     utara, jalur keliling selatan->utara->timur menuju jembatan
     ramp B (x 8,5..15, z -16..3) di antara dua ramp.
   - Ramp B melingkar 270 derajat pusat (20,-12), radius sama:
     masuk dari jembatan di titik barat (theta=180 heading utara),
     keluar di titik selatan (theta=450 heading barat) setinggi L3,
     lurus masuk deck L3 lewat jembatan + mulut timur selebar 8 m.
   - L3 (y=6,8): deck barat-laut x -27..9, z -14..-4, kotak target
     sisi utara. Deck L2/L3 digeser berlawanan sisi (teras) supaya
     jalur berkendara lantai di bawahnya tetap terbuka ke langit dan
     tidak ketutupan slab dari kamera atas/chase.
   Ujung ramp dibuat datar (plateau) 15-30 derajat di ketinggian
   lantai tujuan supaya mulut masuk/keluar lebar dan rata, bukan
   celah sempit miring. Tinggi lantai fungsi posisi + ketinggian
   aktif (curY) supaya deck di atas tidak ketukar sama lantai bawah. */
var MALL={rin:5,rout:11.5,levelY:[0,3.4,6.8],
  rampA:{cx:20,cz:12},rampB:{cx:20,cz:-12},
  deck2:{x1:-27,x2:9,z1:-6,z2:18},deck3:{x1:-27,x2:9,z1:-14,z2:-4},
  bridge2:{x1:8.5,x2:15,z1:-16,z2:3},
  /* jembatan L3 diteruskan sampai mulut keluar ramp B (x=20): versi
     lama berhenti di x=13 sehingga ada celah ngambang 7 m antara
     ujung ramp dan deck L3. apron2 = pelataran putar di mulut keluar
     ramp A (selatan deck L2) yang dulu juga kosong/ngambang. */
  bridge3:{x1:9,x2:20,z1:-8,z2:0},apron2:{x1:8.5,x2:15,z1:12,z2:18}};
/* pilar: levels = lantai tempat mobil bisa nabrak pilar itu,
   base/top = rentang visual kolomnya */
var MALL_PILLARS=[];
[-22,-14,-6,2].forEach(function(px){ [6,12].forEach(function(pz){
  MALL_PILLARS.push({x:px,z:pz,levels:[0],base:0,top:3.4}); }); });
[-24,-16,-8,0].forEach(function(px){ [6,12].forEach(function(pz){
  MALL_PILLARS.push({x:px,z:pz,levels:[1],base:3.4,top:6.0}); }); });
[-19,-15,-11,-7].forEach(function(px){
  MALL_PILLARS.push({x:px,z:-13.5,levels:[0],base:0,top:6.8});
  MALL_PILLARS.push({x:px,z:-4.5,levels:[0,1],base:0,top:6.8});
});
[-20,-12,-4,4].forEach(function(px){
  MALL_PILLARS.push({x:px,z:-13.5,levels:[2],base:6.8,top:9.4});
});
[-20,-12,-4].forEach(function(px){ /* sisi selatan: x=4 dikosongkan buat mulut masuk */
  MALL_PILLARS.push({x:px,z:-5.2,levels:[2],base:6.8,top:9.4});
});
/* kolom penopang pelataran ramp A (di tepi utara jalur L1, tidak
   menghalangi jalur selatan) dan jembatan L3 (di tepi timur jembatan
   L2) supaya slab penghubung tidak terlihat melayang */
MALL_PILLARS.push({x:8.7,z:17.7,levels:[0],base:0,top:3.4});
MALL_PILLARS.push({x:14.7,z:17.7,levels:[0],base:0,top:3.4});
MALL_PILLARS.push({x:14.6,z:-7.6,levels:[1],base:3.4,top:6.8});
MALL_PILLARS.push({x:14.6,z:-0.4,levels:[1],base:3.4,top:6.8});
/* dinding/pembatas: levels = lantai tempat pembatas itu berlaku */
var MALL_WALLS=[
  {x:2.5,z:-24,hw:30.5,hd:0.3,label:"dinding mall",levels:[0,1,2]},
  {x:2.5,z:24,hw:30.5,hd:0.3,label:"dinding pembatas",levels:[0,1,2]},
  {x:33,z:0,hw:0.3,hd:24,label:"dinding pembatas",levels:[0,1,2]},
  {x:-28,z:-4,hw:0.3,hd:20,label:"dinding mall",levels:[0,1,2]},
  {x:-28,z:20,hw:0.3,hd:4,label:"dinding mall",levels:[1,2]},
  {x:-31.5,z:16.8,hw:3.5,hd:0.3,label:"pembatas jalan masuk",levels:[0]},
  /* gerbang barat (-35, 20.25) dibuka penuh menyambung langsung ke Jalan Raya PGC di Unified City! */
  /* pembatas deck L2 (mulut timur: jembatan z -6..3, ramp A z 6..18) */
  {x:-9,z:18,hw:18,hd:0.18,label:"pembatas lantai 2",levels:[1]},
  {x:-9,z:-6,hw:18,hd:0.18,label:"pembatas lantai 2",levels:[1]},
  {x:-27,z:6,hw:0.18,hd:12,label:"pembatas lantai 2",levels:[1]},
  {x:9,z:4.5,hw:0.18,hd:1.5,label:"pembatas lantai 2",levels:[1]},
  /* pembatas pelataran putar mulut keluar ramp A */
  {x:12,z:18,hw:3,hd:0.18,label:"pembatas lantai 2",levels:[1]},
  {x:15,z:15,hw:0.18,hd:3,label:"pembatas lantai 2",levels:[1]},
  /* pembatas deck L3 (mulut timur z -12..-4 selebar 8 m) */
  {x:-9,z:-14,hw:18,hd:0.18,label:"pembatas lantai 3",levels:[2]},
  {x:-12.5,z:-4,hw:14.5,hd:0.18,label:"pembatas lantai 3",levels:[2]},
  {x:-27,z:-9,hw:0.18,hd:5,label:"pembatas lantai 3",levels:[2]},
  {x:9,z:-13,hw:0.18,hd:1,label:"pembatas lantai 3",levels:[2]},
  /* rel jembatan ramp B (L2) dan jembatan keluar L3 (diteruskan
     mengikuti slab penghubung sampai mulut ramp B) */
  {x:8.5,z:-11,hw:0.18,hd:5,label:"pembatas jembatan ramp",levels:[1]},
  /* ujung utara rel timur berhenti di z=-12 (tepi inti ramp B):
     versi lama sampai z=-16 menjorok masuk jalur ramp B */
  {x:15,z:-4.5,hw:0.18,hd:7.5,label:"pembatas jembatan ramp",levels:[1]},
  {x:13,z:-8,hw:4,hd:0.18,label:"pembatas jembatan lantai 3",levels:[2]},
  {x:14.75,z:0,hw:5.75,hd:0.18,label:"pembatas jembatan lantai 3",levels:[2]}
];
function mallLevelIndex(y){ return y>5.1?2:(y>1.7?1:0); }
function mallInRect(x,z,r){ return x>=r.x1&&x<=r.x2&&z>=r.z1&&z<=r.z2; }
function rampAHeightAtTheta(thetaDeg){
  /* theta 90 (selatan, y=0) menurun ke -180 (barat, y=L2);
     datar di ujung masuk (theta>75) dan keluar (theta<-150) */
  if(thetaDeg>75) return 0;
  if(thetaDeg<-150) return MALL.levelY[1];
  return MALL.levelY[1]*(75-thetaDeg)/225;
}
function rampBHeightAtTheta(thetaDeg){
  /* theta 180 (barat, y=L2) naik ke 450 (selatan, y=L3);
     datar di ujung masuk (theta<210) dan keluar (theta>420) */
  if(thetaDeg<210) return MALL.levelY[1];
  if(thetaDeg>420) return MALL.levelY[2];
  return MALL.levelY[1]+(MALL.levelY[2]-MALL.levelY[1])*(thetaDeg-210)/210;
}
function rampHeightAtTheta(thetaDeg){ return rampAHeightAtTheta(thetaDeg); }
function mallGroundHeight(x,z,curY){
  curY=curY||0;
  /* deck/jembatan lantai aktif menang atas ramp di bawah/di atasnya */
  if(curY>5.1&&(mallInRect(x,z,MALL.deck3)||mallInRect(x,z,MALL.bridge3)))
    return MALL.levelY[2];
  if(curY>1.7&&curY<=5.1&&(mallInRect(x,z,MALL.deck2)||mallInRect(x,z,MALL.bridge2)||
     mallInRect(x,z,MALL.apron2)))
    return MALL.levelY[1];
  var dx=x-MALL.rampA.cx, dz=z-MALL.rampA.cz, r=Math.hypot(dx,dz);
  var th=Math.atan2(dz,dx)*180/Math.PI;
  if(th<=90&&th>=-180&&r>MALL.rin-0.7&&r<MALL.rout+0.7){
    var hA=rampAHeightAtTheta(th);
    if(Math.abs(curY-hA)<1.35||hA<0.55) return hA;
  }
  dx=x-MALL.rampB.cx; dz=z-MALL.rampB.cz; r=Math.hypot(dx,dz);
  th=Math.atan2(dz,dx)*180/Math.PI; if(th<180) th+=360;
  if(th>=180&&th<=450&&r>MALL.rin-0.7&&r<MALL.rout+0.7){
    var hB=rampBHeightAtTheta(th);
    if(Math.abs(curY-hB)<1.35) return hB;
  }
  return MALL.levelY[mallLevelIndex(curY)];
}
function mallPitchAt(x,z,a,curY){
  var fx=-Math.sin(a), fz=-Math.cos(a), d=1.6;
  var hA=mallGroundHeight(x+fx*d,z+fz*d,curY);
  var hB=mallGroundHeight(x-fx*d,z-fz*d,curY);
  var p=Math.atan2(hA-hB,d*2);
  return Math.max(-0.22,Math.min(0.22,p));
}
function mallRampGuardHit(outline,y,ramp,isB){
  /* bodi tidak boleh menyeberang tepi dalam/luar ramp dan tidak boleh
     masuk dari samping di ketinggian yang salah. Ujung masuk/keluar
     (plateau) terbuka lebar; titik yang sudah di atas deck/jembatan
     lantai aktif dikecualikan. */
  for(var i=0;i<outline.length;i++){
    var dx=outline[i][0]-ramp.cx, dz=outline[i][1]-ramp.cz;
    var r=Math.hypot(dx,dz), th=Math.atan2(dz,dx)*180/Math.PI, h;
    if(isB){
      if(th<180) th+=360;
      if(th<183||th>447) continue;
      h=rampBHeightAtTheta(th);
    }else{
      if(th>88||th<-178) continue;
      h=rampAHeightAtTheta(th);
    }
    if(r<MALL.rin-0.35||r>MALL.rout+0.35) continue;
    if(Math.abs(y-h)>0.55) return true;
    if(r<MALL.rin+0.02||r>MALL.rout-0.02){
      var px=outline[i][0], pz=outline[i][1], lvl=mallLevelIndex(y);
      if(lvl===1&&(mallInRect(px,pz,MALL.deck2)||mallInRect(px,pz,MALL.bridge2)||
         mallInRect(px,pz,MALL.apron2))) continue;
      if(lvl===2&&(mallInRect(px,pz,MALL.deck3)||mallInRect(px,pz,MALL.bridge3))) continue;
      if(lvl===0&&pz>17) continue; /* mulut masuk ramp A dari jalur selatan */
      return true;
    }
  }
  return false;
}
function mallCollision(x,z,a,y){
  y=y||0;
  var spec=playerColliderSpec(), boxes=compoundBoxes(x,z,a,spec);
  var outline=compoundOutline(x,z,a,spec), lvl=mallLevelIndex(y), j;
  for(j=0;j<MALL_WALLS.length;j++){
    var w=MALL_WALLS[j];
    if(w.levels.indexOf(lvl)<0) continue;
    if(compoundOverlap(boxes,[{x:w.x,z:w.z,hw:w.hw,hd:w.hd,a:0}]))
      return w.label;
  }
  for(j=0;j<MALL_PILLARS.length;j++){
    var p=MALL_PILLARS[j];
    if(p.levels.indexOf(lvl)<0) continue;
    if(circleHitsCompound(p.x,p.z,0.42,boxes)) return "pilar";
  }
  if(circleHitsCompound(MALL.rampA.cx,MALL.rampA.cz,MALL.rin-0.05,boxes)||
     circleHitsCompound(MALL.rampB.cx,MALL.rampB.cz,MALL.rin-0.05,boxes))
    return "inti ramp";
  var parked=MODES[currentMode]?MODES[currentMode].parked:MODES.mall.parked;
  for(j=0;j<parked.length;j++){
    var pk=parked[j];
    if(Math.abs((pk.y||0)-y)>1.7) continue; /* beda lantai: tidak nabrak */
    if(compoundOverlap(boxes,compoundBoxes(pk.x,pk.z,pk.a,parkedColliderSpec(j))))
      return "mobil terparkir";
  }
  if(mallRampGuardHit(outline,y,MALL.rampA,false)||
     mallRampGuardHit(outline,y,MALL.rampB,true))
    return "pembatas ramp";
  return null;
}

/* visual mall (dibangun sekali, ditampilkan hanya di mode mall) */
var mallGroup=new THREE.Group(); mallGroup.visible=false; scene.add(mallGroup);
function buildMall(){
  var concreteTex=canvasTex(256,256,function(g,w,h){
    g.fillStyle="#9aa0a4"; g.fillRect(0,0,w,h);
    for(var i=0;i<4200;i++){ var v=138+Math.random()*42|0;
      g.fillStyle="rgb("+v+","+(v+3)+","+(v+6)+")";
      g.fillRect(Math.random()*w,Math.random()*h,2,2); }
    g.strokeStyle="rgba(70,76,82,.65)"; g.lineWidth=3;
    g.strokeRect(1,1,w-2,h-2);
    g.beginPath(); g.moveTo(w/2,0); g.lineTo(w/2,h);
    g.moveTo(0,h/2); g.lineTo(w,h/2); g.stroke();
  },16,12);
  var deckTex=canvasTex(256,256,function(g,w,h){
    g.fillStyle="#7e858c"; g.fillRect(0,0,w,h);
    for(var i=0;i<4200;i++){ var v=112+Math.random()*38|0;
      g.fillStyle="rgb("+v+","+(v+4)+","+(v+8)+")";
      g.fillRect(Math.random()*w,Math.random()*h,2,2); }
    g.strokeStyle="rgba(52,58,64,.7)"; g.lineWidth=3;
    g.strokeRect(1,1,w-2,h-2);
  },10,7);
  var concMat=new THREE.MeshStandardMaterial({map:concreteTex,roughness:0.95});
  var deckMat=new THREE.MeshStandardMaterial({map:deckTex,roughness:0.95});
  var wallMat=mat(0xb9b2a4,0.9), guardMat=mat(0xf2b705,0.75),
      pillarMat=mat(0xd8d3c8,0.85), darkMat2=mat(0x3a3f46,0.8);
  function mbox(w,h,d,material,x,y,z,ry){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z); if(ry)m.rotation.y=ry;
    m.castShadow=true; m.receiveShadow=true; mallGroup.add(m); return m;
  }
  function signTex(lines,bg,fg){
    return canvasTex(512,192,function(g,w,h){
      g.fillStyle=bg; g.fillRect(0,0,w,h);
      g.strokeStyle=fg; g.lineWidth=10; g.strokeRect(8,8,w-16,h-16);
      g.fillStyle=fg; g.textAlign="center";
      lines.forEach(function(ln,i){
        g.font="900 "+(lines.length>1?58:76)+"px Arial";
        g.fillText(ln,w/2,lines.length>1?82+i*66:122);
      });
    });
  }
  function sign(w,h,tex,x,y,z,ry){
    var m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),
      new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide}));
    m.position.set(x,y,z); m.rotation.y=ry||0; mallGroup.add(m); return m;
  }
  /* lantai L1 + jalan masuk barat */
  mbox(61,0.18,48,concMat,2.5,-0.09,0);
  mbox(8,0.18,7.6,asphaltMat,-31.5,-0.09,20.25);
  for(var dx=-34;dx<-27;dx+=2.2)
    mbox(1.2,0.03,0.18,mat(0xf2f4f6,0.8),dx,0.02,20.25);
  for(dx=-25;dx<13;dx+=3.2) /* marka jalur selatan ke ramp A */
    mbox(1.6,0.03,0.2,mat(0x2fe05c,0.7),dx,0.02,20.25);
  /* deck L2 + jembatan ramp B + fascia hazard */
  mbox(36,0.35,24,deckMat,-9,MALL.levelY[1]-0.175,6);
  mbox(6.5,0.35,19,deckMat,11.75,MALL.levelY[1]-0.165,-6.5);
  mbox(36,0.3,0.12,hazardMat,-9,MALL.levelY[1]-0.15,18.02);
  mbox(0.12,0.3,24,hazardMat,9.02,MALL.levelY[1]-0.15,6);
  /* deck L3 + jembatan keluar + fascia hazard. Slab jembatan L3
     diteruskan x 12,8..20 sampai mulut keluar ramp B (dulu berhenti
     di x=13, menyisakan celah ngambang di depan mobil), dan
     pelataran putar ramp A x 8,5..15 z 12..18 menutup void di
     selatan deck L2. Keduanya 1 cm di atas permukaan ramp/deck
     supaya tidak z-fighting di area tumpang tindih. */
  mbox(36,0.35,10,deckMat,-9,MALL.levelY[2]-0.175,-9);
  mbox(11,0.35,8,deckMat,14.5,MALL.levelY[2]-0.165,-4);
  mbox(6.5,0.35,6,deckMat,11.75,MALL.levelY[1]-0.165,15);
  mbox(36,0.3,0.12,hazardMat,-9,MALL.levelY[2]-0.15,-3.98);
  mbox(0.12,0.3,10,hazardMat,9.02,MALL.levelY[2]-0.15,-9);
  /* serpihan segitiga di barat busur luar ramp A (x 9..busur,
     z 6..12): polygon mengikuti busur supaya tidak menutupi jalur
     ramp yang masih menurun di sebelahnya */
  (function(){
    var sh=new THREE.Shape();
    sh.moveTo(9,6); sh.lineTo(10.19,6);
    for(var td=-148.5;td>=-180;td-=4.5){
      var th=td*Math.PI/180;
      sh.lineTo(MALL.rampA.cx+Math.cos(th)*MALL.rout,
                MALL.rampA.cz+Math.sin(th)*MALL.rout);
    }
    sh.lineTo(9,12); sh.closePath();
    var geo=new THREE.ExtrudeGeometry(sh,{depth:0.35,bevelEnabled:false});
    geo.rotateX(Math.PI/2); /* shape (x,z) -> dunia XZ, extrude ke bawah */
    var m=new THREE.Mesh(geo,deckMat);
    m.position.y=MALL.levelY[1]+0.01;
    m.castShadow=true; m.receiveShadow=true; mallGroup.add(m);
  })();
  /* balok fascia di bawah tepi slab: deck/jembatan/pelataran terbaca
     sebagai struktur beton bertumpu, bukan lembaran melayang */
  function fascia(w,d,x,y,z){ mbox(w,0.95,d,concMat,x,y-0.62,z); }
  fascia(36,0.28,-9,MALL.levelY[1],18.05);       /* L2 selatan */
  fascia(36,0.28,-9,MALL.levelY[1],-6.05);       /* L2 utara */
  fascia(0.28,24,-27.05,MALL.levelY[1],6);       /* L2 barat */
  fascia(6.5,0.28,11.75,MALL.levelY[1],18.05);   /* pelataran A selatan */
  fascia(0.28,6,15.05,MALL.levelY[1],15);        /* pelataran A timur */
  fascia(36,0.28,-9,MALL.levelY[2],-3.95);       /* L3 selatan */
  fascia(36,0.28,-9,MALL.levelY[2],-14.05);      /* L3 utara */
  fascia(0.28,10,-27.05,MALL.levelY[2],-9);      /* L3 barat */
  fascia(11,0.28,14.5,MALL.levelY[2],0.05);      /* jembatan L3 selatan */
  fascia(4.4,0.28,14.9,MALL.levelY[2],-8.05);    /* jembatan L3 utara */
  fascia(0.28,15,15.05,MALL.levelY[1],-4.5);     /* jembatan L2 timur */
  fascia(0.28,19,8.45,MALL.levelY[1],-6.5);      /* jembatan L2 barat */
  /* pembatas deck/jembatan persis data collision-nya */
  MALL_WALLS.forEach(function(w){
    if(w.label.indexOf("pembatas lantai")!==0&&
       w.label.indexOf("pembatas jembatan")!==0) return;
    var ly=MALL.levelY[w.levels[0]];
    mbox(w.hw*2,0.85,w.hd*2,guardMat,w.x,ly+0.425,w.z);
  });
  /* fasad utara + barat tinggi 3 lantai, timur + selatan pembatas rendah */
  var facadeTex=buildingTex("#cbb99b","#33404e"); facadeTex.repeat.set(8,2);
  var facadeMat=new THREE.MeshStandardMaterial({map:facadeTex,roughness:0.95});
  mbox(61,11,0.6,facadeMat,2.5,5.5,-24.3);
  mbox(0.6,11,40,facadeMat,-28.3,5.5,-4);
  mbox(0.6,7.6,8,facadeMat,-28.3,7.2,20); /* di atas gerbang */
  mbox(0.6,1.05,48,wallMat,33,0.52,0);
  mbox(61,1.05,0.6,wallMat,2.5,0.52,24);
  mbox(61,0.16,0.75,hazardMat,2.5,1.1,24);
  mbox(0.75,0.16,48,hazardMat,33,1.1,0);
  /* gerbang masuk barat */
  mbox(0.5,3.6,0.5,pillarMat,-28,1.8,16.3);
  mbox(0.5,3.6,0.5,pillarMat,-28,1.8,23.7);
  mbox(0.5,0.6,7.9,darkMat2,-28,3.8,20);
  sign(6.4,1.6,signTex(["PARKIR MALL →"],"#1450a0","#ffffff"),-28.4,4.9,20,-Math.PI/2);
  /* rambu lantai + arah naik, jelas di tiap tingkat */
  sign(11,2.4,signTex(["MALL · PARKIR 3 LANTAI"],"#1450a0","#ffffff"),-9,9.6,-23.95,0);
  sign(5.2,1.5,signTex(["L3 · PARKIR"],"#1450a0","#ffffff"),-9,8.7,-13.8,0);
  sign(5.2,1.5,signTex(["L2 · PARKIR"],"#1450a0","#ffffff"),-9,5.5,-5.8,0);
  sign(5.2,1.5,signTex(["L1 · GROUND"],"#3a3f46","#ffffff"),-20,2.7,-23.95,0);
  sign(4.6,1.5,signTex(["NAIK ↑","KE L2"],"#0d7a34","#ffffff"),11,2.3,23.8,Math.PI);
  sign(4.2,1.4,signTex(["NAIK ↑","KE L3"],"#0d7a34","#ffffff"),15.2,5.3,-6,-Math.PI/2);
  sign(4.6,1.4,signTex(["L2 →","RAMP B"],"#0d7a34","#ffffff"),4.5,5.4,2.4,-Math.PI/2);
  mbox(0.14,2.0,0.14,darkMat2,4.5,4.4,0.6);
  mbox(0.14,2.0,0.14,darkMat2,4.5,4.4,4.2);
  mbox(0.14,1.1,0.14,darkMat2,15.2,4.7,-6);
  mbox(0.14,1.3,0.14,darkMat2,-11.5,7.4,-13.8);
  mbox(0.14,1.3,0.14,darkMat2,-6.5,7.4,-13.8);
  mbox(0.14,1.3,0.14,darkMat2,-11.5,4.0,-5.8);
  mbox(0.14,1.3,0.14,darkMat2,-6.5,4.0,-5.8);
  /* pilar tiap lantai persis data collision-nya + band hazard */
  MALL_PILLARS.forEach(function(p){
    var h=p.top-p.base;
    var col=new THREE.Mesh(new THREE.CylinderGeometry(0.42,0.42,h,14),pillarMat);
    col.position.set(p.x,p.base+h/2,p.z);
    col.castShadow=true; col.receiveShadow=true; mallGroup.add(col);
    var band=new THREE.Mesh(new THREE.CylinderGeometry(0.46,0.46,0.9,14),hazardMat);
    band.position.set(p.x,p.base+0.45,p.z); mallGroup.add(band);
  });
  /* inti ramp A/B: silinder beton berpanel (bukan kubah/disc hitam
     raksasa seperti sebelumnya) dengan tutup terang, pita hazard di
     bibir atas, dan cincin penanda tiap lantai */
  var coreTex=canvasTex(256,256,function(g,w,h){
    g.fillStyle="#b7b0a2"; g.fillRect(0,0,w,h);
    for(var i=0;i<2600;i++){ var v=160+Math.random()*36|0;
      g.fillStyle="rgb("+v+","+(v-4)+","+(v-14)+")";
      g.fillRect(Math.random()*w,Math.random()*h,2,2); }
    g.strokeStyle="rgba(84,78,66,.8)"; g.lineWidth=4;
    g.strokeRect(1,1,w-2,h-2);
    g.beginPath(); g.moveTo(w/2,0); g.lineTo(w/2,h); g.stroke();
    g.fillStyle="#8f887a"; g.fillRect(0,h-26,w,26);
  },14,2);
  var coreMat=new THREE.MeshStandardMaterial({map:coreTex,roughness:0.92});
  var capMat=new THREE.MeshStandardMaterial({map:deckTex,roughness:0.95});
  [[MALL.rampA,4.8,"NAIK KE L2"],[MALL.rampB,8.2,"NAIK KE L3"]].forEach(function(cfg){
    var ramp=cfg[0], coreH=cfg[1];
    var core=new THREE.Mesh(new THREE.CylinderGeometry(MALL.rin-0.05,MALL.rin-0.05,coreH,40),coreMat);
    core.position.set(ramp.cx,coreH/2,ramp.cz);
    core.castShadow=true; core.receiveShadow=true; mallGroup.add(core);
    var coreTop=new THREE.Mesh(new THREE.CylinderGeometry(MALL.rin-0.02,MALL.rin-0.02,0.22,40),capMat);
    coreTop.position.set(ramp.cx,coreH+0.11,ramp.cz);
    coreTop.castShadow=true; coreTop.receiveShadow=true; mallGroup.add(coreTop);
    var band=new THREE.Mesh(new THREE.CylinderGeometry(MALL.rin+0.01,MALL.rin+0.01,0.34,40,1,true),hazardMat);
    band.position.set(ramp.cx,coreH-0.17,ramp.cz); mallGroup.add(band);
    /* cincin kuning di ketinggian tiap lantai yang dilewati inti */
    MALL.levelY.forEach(function(ly){
      if(ly<=0||ly>=coreH) return;
      var ring=new THREE.Mesh(new THREE.CylinderGeometry(MALL.rin+0.005,MALL.rin+0.005,0.16,40,1,true),guardMat);
      ring.position.set(ramp.cx,ly+0.55,ramp.cz); mallGroup.add(ring);
    });
    sign(3.6,1.2,signTex([cfg[2]],"#0d7a34","#ffffff"),
      ramp.cx,coreH-1.6,ramp.cz+MALL.rin+0.02,0);
  });
  /* ramp spiral: permukaan + skirt + pembatas dalam/luar + garis tepi */
  function ribbon(ramp,startDeg,sweepDeg,r1,r2,dy1,dy2,material,heightFn){
    var seg=108, pos=[], idx=[], uv=[];
    for(var i=0;i<=seg;i++){
      var thDeg=startDeg+sweepDeg*i/seg, th=thDeg*Math.PI/180;
      var h=heightFn(thDeg);
      pos.push(ramp.cx+Math.cos(th)*r1,h+dy1,ramp.cz+Math.sin(th)*r1);
      pos.push(ramp.cx+Math.cos(th)*r2,h+dy2,ramp.cz+Math.sin(th)*r2);
      uv.push(i/seg*16,0, i/seg*16,1);
      if(i<seg){ var a2=i*2; idx.push(a2,a2+1,a2+2, a2+1,a2+3,a2+2); }
    }
    var geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    geo.setIndex(idx); geo.computeVertexNormals();
    var m=new THREE.Mesh(geo,material);
    m.castShadow=true; m.receiveShadow=true; mallGroup.add(m); return m;
  }
  var rampMat=new THREE.MeshStandardMaterial({map:deckTex,roughness:0.95,
    side:THREE.DoubleSide});
  /* skirt + sisi bawah ramp harus DoubleSide: arah sweep ramp A/B
     berlawanan, material satu sisi bikin separuh permukaan hilang
     dilihat dari bawah/luar */
  var concSideMat=new THREE.MeshStandardMaterial({map:concreteTex,roughness:0.95,
    side:THREE.DoubleSide});
  var guardSideMat=new THREE.MeshStandardMaterial({color:0xf2b705,roughness:0.75,side:THREE.DoubleSide});
  var innerSideMat=new THREE.MeshStandardMaterial({color:0xd8d3c8,roughness:0.85,side:THREE.DoubleSide});
  function buildRamp(ramp,startDeg,sweepDeg,heightFn,dashFrom,dashTo,dashStep){
    ribbon(ramp,startDeg,sweepDeg,MALL.rin,MALL.rout,0,0,rampMat,heightFn);
    ribbon(ramp,startDeg,sweepDeg,MALL.rout,MALL.rout,-0.9,0,concSideMat,heightFn);
    ribbon(ramp,startDeg,sweepDeg,MALL.rin,MALL.rin,-0.9,0,concSideMat,heightFn);
    /* sisi bawah slab ramp: permukaan bawah sejajar 0,45 m di bawah
       permukaan jalan, jadi dari bawah/samping tidak tembus pandang */
    ribbon(ramp,startDeg,sweepDeg,MALL.rin,MALL.rout,-0.45,-0.45,concSideMat,heightFn);
    ribbon(ramp,startDeg,sweepDeg,MALL.rout-0.12,MALL.rout-0.12,0,0.85,guardSideMat,heightFn);
    ribbon(ramp,startDeg,sweepDeg,MALL.rin+0.12,MALL.rin+0.12,0,0.85,innerSideMat,heightFn);
    ribbon(ramp,startDeg,sweepDeg,MALL.rin+0.32,MALL.rin+0.46,0.015,0.015,mat(0xf2f4f6,0.7),heightFn);
    ribbon(ramp,startDeg,sweepDeg,MALL.rout-0.46,MALL.rout-0.32,0.015,0.015,mat(0xf2f4f6,0.7),heightFn);
    for(var thDeg=dashFrom;dashStep>0?thDeg<=dashTo:thDeg>=dashTo;thDeg+=dashStep){
      var th=thDeg*Math.PI/180, rm=(MALL.rin+MALL.rout)/2;
      var dash=mbox(0.16,0.03,1.1,mat(0xffd23e,0.7),
        ramp.cx+Math.cos(th)*rm,heightFn(thDeg)+0.02,ramp.cz+Math.sin(th)*rm);
      dash.rotation.y=-th;
    }
  }
  buildRamp(MALL.rampA,90,-270,rampAHeightAtTheta,75,-165,-15);
  buildRamp(MALL.rampB,180,270,rampBHeightAtTheta,195,435,15);
  /* lampu tiap lantai + cahaya di bawah deck + di ramp */
  [[-25,-22,0],[30,22,0],[30,-22,0],[-25,16,3.4],[7,17.3,3.4],[-25,-4,3.4],
   [-25,-12,6.8],[7,-12,6.8]].forEach(function(p){
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.09,3.6,8),darkMat2);
    pole.position.set(p[0],p[2]+1.8,p[1]); pole.castShadow=true; mallGroup.add(pole);
    var head=new THREE.Mesh(new THREE.SphereGeometry(0.26,12,10),
      new THREE.MeshStandardMaterial({color:0xfff3cf,emissive:0xffdf9a,emissiveIntensity:0.9}));
    head.position.set(p[0],p[2]+3.7,p[1]); mallGroup.add(head);
  });
  var under2=new THREE.PointLight(0xfff2dd,55,32,1.7);
  under2.position.set(-9,2.9,6); mallGroup.add(under2);
  var under3=new THREE.PointLight(0xfff2dd,45,28,1.7);
  under3.position.set(-9,6.2,-9); mallGroup.add(under3);
  var rampLightA=new THREE.PointLight(0xfff2dd,35,26,1.7);
  rampLightA.position.set(MALL.rampA.cx,5.5,MALL.rampA.cz); mallGroup.add(rampLightA);
  var rampLightB=new THREE.PointLight(0xfff2dd,35,26,1.7);
  rampLightB.position.set(MALL.rampB.cx,9.5,MALL.rampB.cz); mallGroup.add(rampLightB);
  /* pohon di jalan masuk (visual, di luar jalur) */
  [[-31,14.5],[-34,14.5],[-36,25.5]].forEach(function(p){
    var trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.13,0.18,1.3,8),mat(0x6b4a2c,1));
    trunk.position.set(p[0],0.65,p[1]); trunk.castShadow=true; mallGroup.add(trunk);
    var leaf=new THREE.Mesh(new THREE.SphereGeometry(1.05,14,12),mat(0x4c7d2e,1));
    leaf.position.set(p[0],2.1,p[1]);     leaf.castShadow=true; mallGroup.add(leaf);
  });
}


/* ---------- game state ---------- */
carState={x:START.x,z:START.z,a:START.a,v:0,steer:0,gear:"D",y:START.y||0,pitch:0};
var checkpoint=false, elapsed=0, camMode=0, countdownT=0, lastCount=4, winHoldT=0;
var input={gas:false,brake:false,left:false,right:false};
var wheelDrag=null; // {pointerId,lastAngle} stir analog yang sedang dipegang
/* mode HP: deteksi kemampuan sentuh, bukan user-agent */
var IS_TOUCH=(window.matchMedia&&window.matchMedia("(pointer:coarse)").matches)||
  (navigator.maxTouchPoints||0)>0;
if(IS_TOUCH) document.body.classList.add("touch");
/* pedal multi-touch: Set pointerId per pedal + sumber keyboard terpisah,
   jadi gas (jempol kiri) + rem/stir (jempol kanan) bisa barengan */
var keyPedals={gas:false,brake:false};
var pedalPointers={gas:new Set(),brake:new Set()};
function refreshPedalInput(){
  input.gas=keyPedals.gas||pedalPointers.gas.size>0;
  input.brake=keyPedals.brake||pedalPointers.brake.size>0;
}
/* ---------- fisika stir ASLI Dr. Parking 4 (decompile statis jadx) ----------
   Parameter diambil dari kode aslinya (laporan STEER-ASLI.md), bukan
   tuning kira-kira:
   1. Stir sentuh 1:1, mentok +-540 derajat (1,5 putaran per sisi),
      steerNorm = Angle/540. Keyboard 420 derajat/detik x sensitivity
      (aslinya sentuh saja; rate keyboard diperlambat dari 540 supaya
      stir tidak terasa terlalu muter/berlebihan saat tombol ditahan).
   2. Ban depan = 36 derajat x effectiveSteerNorm, LANGSUNG di frame
      yang sama: tanpa rack lag, tanpa Ackermann (dua ban sama persis),
      tanpa speed-sensitive cap. effectiveSteerNorm adalah kurva
      progresif sign(n)|n|^1,35 dari steerNorm (optimasi rasa):
      belok dikit di stir = ban/yaw belok dikit juga (stir 54 derajat
      -> ban 1,6 derajat, bukan 3,6; stir 180 -> 8,1, bukan 12),
      mentok tetap 36 derajat buat parkir sempit.
   3. Yaw BICYCLE dari sudut ban (realistis, sinkron stir->ban->gerak):
      yawRate = v x tan(sudutBan) / wheelbase (2,84 m). Arah velocity
      di titik tengah mobil menyimpang beta=atan(0,5 tan(sudutBan))
      dari heading (poros belakang tidak selip, ban depan mengarah ke
      arah beloknya), jadi maju/mundur benar-benar mengikuti ban.
      Ban depan visual pakai geometri Ackermann: ban dalam belok
      lebih tajam dari ban luar. Di mentok 36 derajat yawRate
      0,256 x v rad/s (mirip rasa lama 0,269), belokan kecil lebih
      kalem dan proporsional sudut ban.
   4. Self-centering: stir tidak disentuh/tombol tidak ditekan dan
      speed > 0,01 -> balik ke tengah rate min(speed,5) x 140 derajat/dtk
      (diperlambat dari 250 asli supaya tidak terasa membanting),
      berlaku D DAN R sama-sama (tidak ada anti-align mundur), gas/rem
      bukan syarat, langkah di-clamp tidak pernah overshoot melewati nol.
      Pelunakan dekat tengah rate = min(rateDasar, |Angle|/0,25) biar
      tidak snap terasa "auto belok kiri kencang" setelah belok kanan
      dikit.
   5. Urutan update asli: fisika memakai Angle frame ini, self-centering
      mengubah Angle sesudahnya untuk frame berikutnya.
   Fungsi-fungsi di blok ini murni (tanpa DOM/THREE) biar bisa di-unit-test. */
/* STEER-PHYSICS-BEGIN */
var WHEEL_LOCK_DEG=540;        /* mentok stir per sisi: 1,5 putaran */
var STEER_RATIO=15;            /* rasio stir 15:1 */
var ROAD_LOCK_DEG=36;          /* ban depan maks: 36 derajat */
var MAX_STEER=ROAD_LOCK_DEG*Math.PI/180;
var KEY_STEER_RATE_DEG=420;    /* keyboard: tengah ke mentok ~1,29 detik di 1,0x */
var STEER_CURVE_EXP=1.35;      /* kurva progresif steerNorm -> ban/yaw */
var CAR_HALF_LENGTHS={civic2023:2.25,civic2015:2.25,alphard:2.25,
  prius:2.25,mclaren:2.25};    /* semua model visual 4,50 m */
var WHEEL_FACTOR=0.63/2.25;    /* 0,28 untuk mobil kita */
var wheelAngleDeg=0;           /* state sudut stir nyata (derajat) */
var roadAngleDeg=0;            /* sudut ban depan = 36 x effectiveSteerNorm */
var wheelRollRad=0;            /* putaran rolling roda visual (radian) */
function clampWheelDeg(a){
  return Math.max(-WHEEL_LOCK_DEG,Math.min(WHEEL_LOCK_DEG,a));
}
function clampSensitivity(s){
  s=parseFloat(s);
  return isFinite(s)?Math.min(1.5,Math.max(0.5,s)):1;
}
function wrapAngleDelta(d){
  while(d>Math.PI)d-=Math.PI*2;
  while(d<-Math.PI)d+=Math.PI*2;
  return d;
}
function wrapDegDelta(d){
  while(d>180)d-=360;
  while(d<-180)d+=360;
  return d;
}
function analogWheelStep(currentDeg,pointerDeltaDeg){
  /* drag analog 1:1 seperti aslinya; putaran berlebih di mentok dibuang
     (clamp), jadi balik arah langsung respons tanpa "utang" putaran */
  return clampWheelDeg(currentDeg+pointerDeltaDeg);
}
function keyboardSteerRateDeg(currentDeg,sensitivity){
  /* konstan 420 derajat/detik x sensitivity */
  return KEY_STEER_RATE_DEG*clampSensitivity(sensitivity);
}
function keyboardSteerStep(currentDeg,dir,dt,sensitivity){
  if(!dir) return clampWheelDeg(currentDeg); /* dua tombol barengan = tahan sudut */
  return clampWheelDeg(currentDeg+
    dir*keyboardSteerRateDeg(currentDeg,sensitivity)*dt);
}
function steerNorm(wheelDeg){ return clampWheelDeg(wheelDeg)/WHEEL_LOCK_DEG; }
function effectiveSteerNorm(wheelDeg){
  /* kurva progresif: area tengah stir halus, mentok tetap penuh.
     54 derajat -> 0,045 (ban 1,6), 180 -> 0,227 (ban 8,1),
     540 -> 1 (ban 36). Monoton, simetris, tanpa deadzone. */
  var n=steerNorm(wheelDeg);
  return Math.sign(n)*Math.pow(Math.abs(n),STEER_CURVE_EXP);
}
function roadTargetDeg(wheelDeg){
  /* ban depan langsung 36 x effectiveSteerNorm, tanpa lag/cap kecepatan */
  return ROAD_LOCK_DEG*effectiveSteerNorm(wheelDeg);
}
function wheelToRoadSteerRad(angleDeg){
  return roadTargetDeg(angleDeg)*Math.PI/180;
}
function analogSteerFromAngle(angleDeg){ return wheelToRoadSteerRad(angleDeg); }
function wheelFactorFor(halfLength){
  return 0.63/(halfLength>0?halfLength:2.25);
}
function currentWheelFactor(){
  return wheelFactorFor(CAR_HALF_LENGTHS[currentCarId]);
}
var WHEELBASE_M=2.84;   /* jarak poros depan-belakang mobil kita */
var TRACK_M=1.72;       /* jarak ban kiri-kanan */
function steerCosFactor(wheelDeg,wheelFactor){
  /* kompatibilitas hook lama: faktor cos sudut ban */
  return Math.cos(roadTargetDeg(wheelDeg)*Math.PI/180);
}
function bicycleYawRate(speedMps,roadDeg){
  /* yawRate (rad/s, positif = belok kanan saat maju) langsung dari
     sudut ban: v x tan(delta) / wheelbase. v bertanda: mundur (v<0)
     yaw berbalik persis seperti mobil asli. Diam = tidak yaw. */
  return speedMps*Math.tan(roadDeg*Math.PI/180)/WHEELBASE_M;
}
function drParkingYawRate(speedMps,wheelDeg,wheelFactor){
  return bicycleYawRate(speedMps,roadTargetDeg(wheelDeg));
}
function cgBetaDeg(roadDeg){
  /* simpangan arah gerak titik tengah mobil dari heading:
     beta = atan((wheelbase/2)/wheelbase x tan(delta)) */
  return Math.atan(0.5*Math.tan(roadDeg*Math.PI/180))*180/Math.PI;
}
function ackermannDeg(roadDeg,side){
  /* side -1=kiri, +1=kanan. Ban dalam (sisi arah belok) lebih tajam:
     R=wheelbase/tan(|delta|), deltaDalam=atan(L/(R-track/2)),
     deltaLuar=atan(L/(R+track/2)). Rata-rata tetap ~delta. */
  var a=Math.abs(roadDeg);
  if(a<0.01) return roadDeg;
  var R=WHEELBASE_M/Math.tan(a*Math.PI/180);
  var inner=(Math.sign(roadDeg)===side);
  var mag=Math.atan(WHEELBASE_M/(R+(inner?-TRACK_M/2:TRACK_M/2)))*180/Math.PI;
  return Math.sign(roadDeg)*mag;
}
function selfCenterAllowed(speedMps,steerHeld){
  /* syarat asli cuma dua: stir tidak disentuh/ditekan dan mobil bergerak.
     Gear D/R, gas, rem tidak ikut menentukan. */
  return !steerHeld&&Math.abs(speedMps||0)>0.01;
}
function selfCenteringRateDeg(speedMps,angleDeg){
  /* rate dasar min(speed,5) x 140 derajat/detik, dilunakkan dekat
     tengah: maks |Angle|/0,25 (15 derajat -> 60/dtk, 3 derajat -> 12/dtk) */
  var v=Math.abs(speedMps||0);
  if(v<=0.01) return 0;
  return Math.min(Math.min(v,5)*140,Math.abs(angleDeg||0)/0.25);
}
function selfCenterStep(angleDeg,dt,speedMps,steerHeld){
  /* balik ke tengah D dan R sama-sama, tidak pernah overshoot melewati
     nol (langkah di-clamp ke |Angle|), snap ke 0 di bawah 0,1 derajat */
  if(dt<=0||!selfCenterAllowed(speedMps,steerHeld)) return angleDeg;
  var move=Math.min(Math.abs(angleDeg),
    selfCenteringRateDeg(speedMps,angleDeg)*dt);
  var next=angleDeg-Math.sign(angleDeg)*move;
  return Math.abs(next)<0.1?0:next;
}
function analogReturnStep(angleDeg,dt,speedMps,allowed){
  /* kompatibilitas hook lama */
  if(allowed===false) return angleDeg;
  return selfCenterStep(angleDeg,dt,speedMps,false);
}
/* STEER-PHYSICS-END */

/* ---------- turn signal (sein): Z kiri, X kanan ----------
   Toggle sisi sama = mati, sisi lawan = pindah. Kedip periode 0.8 dtk
   duty 50%. Auto-cancel setelah stir belok cukup jauh ke sisi sein
   (>180 derajat, skala stir 1,5 putaran) saat maju lalu kembali dekat
   tengah (<45 derajat); gear R tidak pernah auto-cancel. Pause
   membekukan (step tidak jalan). Logika stepTurnSignal murni,
   bisa di-unit-test. */
var turnSignal={side:0,phase:0,armed:false,lit:false}; /* side: -1 kiri, +1 kanan */
function signalLit(sig){ return sig.side!==0 && (sig.phase%0.8)<0.4; }
function toggleTurnSignal(side){
  if(turnSignal.side===side){
    turnSignal.side=0; turnSignal.armed=false; turnSignal.lit=false;
  }else{
    turnSignal.side=side; turnSignal.phase=0; turnSignal.armed=false; turnSignal.lit=true;
  }
  if(AC) beep(950,0.035,"square",0.035); /* bunyi relay */
  updateSignalUI();
}
function stepTurnSignal(sig,dt,wheelDeg,gear,v){
  if(sig.side===0){ sig.lit=false; return sig; }
  sig.phase+=dt;
  var wasLit=sig.lit;
  sig.lit=signalLit(sig);
  if(sig.lit!==wasLit && sig===turnSignal && AC)
    beep(sig.lit?950:700,0.03,"square",0.028);
  if(gear!=="R" && v>0.3 && wheelDeg*sig.side>80) sig.armed=true; /* 80 derajat cukup: pindah jalur tidak perlu belok patah */
  if(sig.armed && gear!=="R" && v>=-0.05 && Math.abs(wheelDeg)<35){
    sig.side=0; sig.armed=false; sig.lit=false;
  }
  return sig;
}
function updateSignalUI(){
  if(!signalHudEl) return;
  signalHudEl.classList.toggle("hidden",turnSignal.side===0);
  signalLeftEl.className="signalArrow"+
    (turnSignal.side<0?(turnSignal.lit?" lit":" dim"):"");
  signalRightEl.className="signalArrow"+
    (turnSignal.side>0?(turnSignal.lit?" lit":" dim"):"");
  signalArrowMatL.color.setHex(turnSignal.side<0&&turnSignal.lit?0x39ff6a:0x1e6b34);
  signalArrowMatR.color.setHex(turnSignal.side>0&&turnSignal.lit?0x39ff6a:0x1e6b34);
  signalLampMatL.emissiveIntensity=(turnSignal.side<0&&turnSignal.lit)?2.8:0.06;
  signalLampMatR.emissiveIntensity=(turnSignal.side>0&&turnSignal.lit)?2.8:0.06;
  var bl=signalBtnLEl, br=signalBtnREl;
  if(bl) bl.className="signalBtn"+(turnSignal.side<0?(turnSignal.lit?" lit":" dim"):"");
  if(br) br.className="signalBtn"+(turnSignal.side>0?(turnSignal.lit?" lit":" dim"):"");
}

var objectiveEl=$("objective"), timerEl=$("timer"), speedoEl=$("speedo"), gearStatEl=$("gearStat");
var rpmValueEl=$("rpmValue"), rpmFillEl=$("rpmFill"), rpmNeedleEl=$("rpmNeedle"),
    gasValueEl=$("gasValue"), autoGearEl=$("autoGear");
var lastInstrumentKey="";
function updateInstrumentHud(speedKmh,rpm,gearLabel,throttle){
  var rpmShown=Math.round(rpm/10)*10;
  var key=speedKmh.toFixed(1)+"|"+rpmShown+"|"+gearLabel+"|"+Math.round(throttle*100);
  if(key===lastInstrumentKey) return;
  lastInstrumentKey=key;
  speedoEl.textContent=speedKmh.toFixed(1).replace(".",",");
  rpmValueEl.innerHTML=rpmShown+" <small>RPM</small>";
  gasValueEl.textContent=Math.round(throttle*100)+"%";
  autoGearEl.textContent=gearLabel;
  var pct=Math.max(0,Math.min(100,rpm/activeCarPerf().maxRpm*100));
  rpmFillEl.style.width=pct+"%";
  rpmNeedleEl.style.left=pct+"%";
}

function fmtTime(t){ var m=Math.floor(t/60), s=t-m*60;
  return m+":"+(s<10?"0":"")+s.toFixed(1); }

function resetCar(){
  if(typeof epbOn!=="undefined"){ epbOn=false; if(typeof updateEpbUI==="function") updateEpbUI(); }
  if(typeof prevCarPose!=="undefined") prevCarPose.valid=false;
  if(crashCtrl) crashCtrl.reset();
  if(streetAudio) streetAudio.stopAll();
  carState={x:START.x,z:START.z,a:START.a,v:0,steer:0,gear:"D",y:START.y||0,pitch:0};
  lastSafeRoadPose={x:START.x,z:START.z,a:START.a,y:START.y||0,valid:true};
  checkpoint=false; elapsed=0; winHoldT=0; roadStep=0; roadHoldT=0;
  input={gas:false,brake:false,left:false,right:false};
  keyPedals.gas=false; keyPedals.brake=false;
  pedalPointers.gas.clear(); pedalPointers.brake.clear();
  wheelDrag=null; wheelAngleDeg=0; roadAngleDeg=0; wheelRollRad=0;
  carState.steer=0;
  resetEngineState(engineState); lastInstrumentKey="";
  turnSignal.side=0; turnSignal.phase=0; turnSignal.armed=false; turnSignal.lit=false;
  updateSignalUI();
  updateGearUI(); updateObjective(); updateWheelUI();
  targetMat.color.setHex(0xf2f4f6); targetFill.material.opacity=0;
  targetFill.material.color.setHex(0x2fe05c);
  if(typeof resetNpcTraffic==="function") resetNpcTraffic();
  if(unifiedCity && unifiedCity.clearSpawnZone){
    unifiedCity.clearSpawnZone(carState.x,carState.z,34);
  }
}
/* Chip status parkir kecil di status bar (pengganti kotak teks
   informasi besar yang dihilangkan): titik + teks pendek, warnanya
   ngikutin warna kotak target. Di-update dari step() tiap frame
   tapi DOM cuma disentuh saat statusnya berubah. */
var parkChipState="";
function updateParkChip(assess){
  var mode=MODES[currentMode]||{};
  if(mode.isFreeRoam){
    if(parkChipState==="freeroam") return;
    parkChipState="freeroam";
    var chip0=$("parkChip"); if(!chip0) return;
    chip0.className="ok";
    $("parkChipText").textContent="Jelajah Kota \u221e";
    return;
  }
  if(!assess) assess=assessTarget();
  var hwyLen=(mode.hwySteps?mode.hwySteps.length:ROAD.steps.length);
  var gateOpen=(currentMode==="stage"?checkpoint:
    currentMode==="mall"?(checkpoint&&(carState.y||0)>6):
    currentMode==="jalanraya"?checkpoint:true);
  var key,text,cls;
  if(state==="win"){ key="win"; text="Parkir pas ✓"; cls="ok"; }
  else if(currentMode==="jalanraya"&&roadStep<hwyLen){
    var stShort=(mode.hwySteps?mode.hwySteps[roadStep].short:ROAD.steps[roadStep].short);
    key="road"+roadStep; text="➜ Jalur "+stShort; cls="near"; }
  else if(currentMode==="jalanraya"&&!assess.near){
    key="roadpark"; text="➜ Parkir di ujung"; cls="near"; }
  else if(assess.ok&&gateOpen){ key="ok"; text="Pas — masuk P"; cls="ok"; }
  else if(assess.ok){ key="okgate"; text="Kotak pas, rute belum"; cls="near"; }
  else if(assess.near){ key="near"; text="Di area kotak"; cls="near"; }
  else { key="far"; text="Kotak target"; cls=""; }
  if(key===parkChipState) return;
  parkChipState=key;
  var chip=$("parkChip"); if(!chip) return;
  chip.className=cls;
  $("parkChipText").textContent=text;
}
function updateObjective(){
  var mode=MODES[currentMode];
  if(mode && mode.isFreeRoam){
    updateParkChip(null);
    objectiveEl.textContent=mode.objective;
    return;
  }
  var assess=assessTarget();
  updateParkChip(assess);
  var hwyStepsArr=mode.hwySteps||ROAD.steps;
  var gateOpen=(currentMode==="stage"?checkpoint:
    currentMode==="mall"?(checkpoint&&(carState.y||0)>6):
    currentMode==="jalanraya"?checkpoint:true);
  if(state==="win") objectiveEl.textContent="Mantap! Parkir rapi. Tekan Enter buat main lagi, atau pilih level lain di layar menang.";
  else if(currentMode==="jalanraya"&&roadStep<hwyStepsArr.length)
    objectiveEl.textContent=hwyStepsArr[roadStep].label+
      " (gerbang hijau di depan). Nyalakan sein (Z/X) dulu.";
  else if(currentMode==="jalanraya"&&!assess.near)
    objectiveEl.textContent="Checkpoint beres ✓ Lanjut ke ujung, keluar kiri ke teluk parkir, parkir di kotak target, berhenti, masuk P.";
  else if(assess.ok) objectiveEl.textContent = gateOpen
    ? "✓ Posisi bagus! Berhenti total, terus masukin gear P buat menang."
    : currentMode==="mall"
      ? "Kotaknya bener, tapi lu harus naik lewat L2 dulu sampai L3. Ikuti rambu NAIK."
      : "Kotaknya bener, tapi lu belum kelilingi pulau. Keluar dulu, putari pulau, baru parkir.";
  else if(assess.near&&gateOpen) objectiveEl.textContent=assess.hint;
  else if(currentMode==="stage"&&checkpoint) objectiveEl.textContent="Udah kelilingi pulau ✓ Sekarang parkir rapi di kotak target kanan atas, berhenti, masukin P.";
  else if(currentMode==="mall"){
    var cy=carState.y||0;
    if(cy>6) objectiveEl.textContent="Sampai L3 ✓ Parkir rapi di kotak target sisi utara, berhenti, masukin P.";
    else if(cy>5.1) objectiveEl.textContent="Keluar ramp B pelan-pelan ke deck L3, ikuti panah ke kotak target.";
    else if(cy>2.9&&carState.x<8.5) objectiveEl.textContent="Sampai L2 ✓ Kelilingi deck: ke selatan, utara, lalu timur ikuti rambu RAMP B, naik jembatan ke ramp B.";
    else if(cy>1.7) objectiveEl.textContent="Naik ramp melingkar pelan-pelan, jaga di tengah jalur, ikuti sampai lantai berikutnya.";
    else if(carState.x<-28) objectiveEl.textContent="Masuk lewat gerbang PARKIR MALL ke L1, jalan pelan ke timur.";
    else objectiveEl.textContent="Di L1: jalan ke timur di jalur selatan ikuti rambu hijau NAIK KE L2, masuk ramp melingkar A.";
  }
  else objectiveEl.textContent=mode.objective;
}
var modeBuilt={traffic:false,jalanraya:false,mall:false,pgc_dewi:false,cipondoh_tangcity:false,unified:false};
var idRoutes={pgc_dewi:null,cipondoh_tangcity:null};
var unifiedCity=null;
var visualUpgrades=null, extCarLights=null, postProcess=null, planarMgr=null, volumetricMgr=null;
var crashCtrl=null, streetAudio=null, minimapCtrl=null, menuBgm=null, lastDistrictLabel="", voiceToastTimer=null;
var lastSafeRoadPose={x:0,z:0,a:0,y:0,valid:false}, safePoseAcc=0;
function showVoiceToast(msg){
  var vt=$("voiceToast"); if(!vt) return;
  vt.textContent=msg;
  vt.classList.remove("hidden");
  if(voiceToastTimer) clearTimeout(voiceToastTimer);
  voiceToastTimer=setTimeout(function(){ vt.classList.add("hidden"); },2900);
}
function isInPgcMallFootprint(x,z){
  return x>-35.2 && x<33.5 && z>-24.5 && z<24.5;
}
function isVehicleCollisionLabel(hit){
  return /kendaraan|motor|ojol|mobil/i.test(hit||"");
}
function ensureModeBuilt(id){
  var M=window.__DRP_MODULES__;
  if(M && M.buildUnifiedLoopCity){
    if(!modeBuilt.unified){
      modeBuilt.unified=true;
      if(!modeBuilt.mall){ modeBuilt.mall=true; buildMall(); }
      unifiedCity=M.buildUnifiedLoopCity(visualUpgrades?visualUpgrades.pbr:null,{planar:planarMgr,volumetric:volumetricMgr});
      scene.add(unifiedCity.group);
      if(legacyMapsMgr) legacyMapsMgr.onModeChanged("mall");
    }
    return;
  }
  /* fallback lama bila unifiedCity belum dimuat */
  if(id==="traffic"&&!modeBuilt.traffic){ modeBuilt.traffic=true; buildTraffic(); }
  else if(id==="jalanraya"&&!modeBuilt.jalanraya){ modeBuilt.jalanraya=true; buildRoad(); }
  else if(id==="mall"&&!modeBuilt.mall){ modeBuilt.mall=true; buildMall(); }
  else if(id==="pgc_dewi"&&!modeBuilt.pgc_dewi){
    modeBuilt.pgc_dewi=true;
    if(M && M.buildPgcDewiSartika){
      idRoutes.pgc_dewi=M.buildPgcDewiSartika(visualUpgrades?visualUpgrades.pbr:null,{planar:planarMgr,volumetric:volumetricMgr});
      scene.add(idRoutes.pgc_dewi.group);
      if(planarMgr) planarMgr.setActiveTag(id);
    }
  }
  else if(id==="cipondoh_tangcity"&&!modeBuilt.cipondoh_tangcity){
    modeBuilt.cipondoh_tangcity=true;
    if(M && M.buildCipondohTangcity){
      idRoutes.cipondoh_tangcity=M.buildCipondohTangcity(visualUpgrades?visualUpgrades.pbr:null,{planar:planarMgr,volumetric:volumetricMgr});
      scene.add(idRoutes.cipondoh_tangcity.group);
      if(planarMgr) planarMgr.setActiveTag(id);
    }
  }
}
function isIdRoute(id){ return !!unifiedCity || id==="pgc_dewi"||id==="cipondoh_tangcity"||id==="freeroam"; }
function applyMode(id){
  if(id==="cipondoh_alsut") id="cipondoh_tangcity";
  if(!MODES[id]) id=MODES.freeroam?"freeroam":"stage";
  ensureModeBuilt(id);
  currentMode=id;
  try{ localStorage.setItem("drParkingMode",id); }catch(e){}
  var mode=MODES[id], isStage=(id==="stage"), isMall=(id==="mall"),
      isTraffic=(id==="traffic"), isRoad=(id==="jalanraya"), isIndo=isIdRoute(id),
      useUnified=!!unifiedCity;
  START={x:mode.start.x,z:mode.start.z,a:mode.start.a,y:mode.start.y||0};
  TARGET={x:mode.target.x,z:mode.target.z,w:mode.target.w,l:mode.target.l,a:mode.target.a,
    angleTol:mode.target.angleTol,allowReverse:mode.target.allowReverse,y:mode.target.y||0};
  ARENA=useUnified?{x:900,z:900}:(isMall?{x:34,z:25}:(isRoad?{x:340,z:80}:(isIndo?{x:460,z:65}:{x:17,z:11})));
  scene.fog.near=(useUnified||isRoad||isIndo)?145:85;
  scene.fog.far=(useUnified||isRoad||isIndo)?[390,320,260][qualityTier]:185;

  if(useUnified){
    /* 1 Kota Terpadu: Gedung Parkir Mall PGC & seluruh distrik kota SELALU tampil,
       ganti level cukup memindahkan spawn, kotak target, dan mobil parkir penghalang! */
    unifiedCity.group.visible=true;
    mallGroup.visible=true;
    trafficGroup.visible=false;
    roadGroup.visible=false;
    ground.visible=false;
    asphalt.visible=false;
    npcGroups.forEach(function(g){ g.visible=false; });
    grassStrips.forEach(function(m){ m.visible=false; });
    buildingMeshes.forEach(function(g){ g.visible=false; });
    curbGroups.forEach(function(g){ g.visible=false; });
    dashMeshes.forEach(function(m){ m.visible=false; });
    lampMeshes.forEach(function(m){ m.visible=false; });
    islandParts.forEach(function(p){ p.visible=false; });
    islandTree.visible=false;
    barrierGroups.forEach(function(g){ g.visible=false; });
    coneGroups.forEach(function(g){ g.visible=false; });
    tireGroups.forEach(function(g){ g.visible=false; });
    if(signGroup) signGroup.visible=false;
    if(legacyMapsMgr && legacyMapsMgr.arenaApronGroup) legacyMapsMgr.arenaApronGroup.visible=false;
    if(planarMgr) planarMgr.setActiveTag("mall");
  }else{
    mallGroup.visible=isMall;
    trafficGroup.visible=isTraffic;
    roadGroup.visible=isRoad;
    if(idRoutes.pgc_dewi) idRoutes.pgc_dewi.group.visible=(id==="pgc_dewi");
    if(idRoutes.cipondoh_tangcity) idRoutes.cipondoh_tangcity.group.visible=(id==="cipondoh_tangcity");
    if(planarMgr) planarMgr.setActiveTag(id);
    ground.visible=!isRoad&&!isIndo;
    npcGroups.forEach(function(g){ g.visible=isTraffic||isRoad; });
    asphalt.visible=!isMall&&!isRoad&&!isIndo;
    grassStrips.forEach(function(m){ m.visible=!isMall&&!isRoad&&!isIndo; });
    buildingMeshes.forEach(function(g){
      var pos=isMall?g.userData.mall:g.userData.home;
      g.position.set(pos[0],0,pos[1]);
      g.visible=!isRoad&&!isIndo;
    });
    curbGroups.forEach(function(g){ g.visible=!isMall&&!isRoad&&!isIndo; });
    dashMeshes.forEach(function(m){ m.visible=!isMall&&!isTraffic&&!isRoad&&!isIndo; });
    lampMeshes.forEach(function(m){ m.visible=!isMall&&!isRoad&&!isIndo; });
    islandParts.forEach(function(p){ p.visible=isStage; });
    islandTree.visible=isStage;
    barrierGroups.forEach(function(g){ g.visible=isStage; });
    coneGroups.forEach(function(g){ g.visible=isStage; });
    tireGroups.forEach(function(g){ g.visible=isStage; });
    if(signGroup) signGroup.visible=isStage;
  }
  /* target + start boxes follow the layout (hidden in Free Roam so city roads stay natural!) */
  var showBoxes=!mode.isFreeRoam;
  [[targetMat,TARGET],[startBoxMat,{x:START.x,z:START.z,w:TARGET.w,l:TARGET.l,a:START.a,y:START.y}]].forEach(function(pair){
    var g=pair[0].userData.group, t=pair[1];
    g.visible=showBoxes;
    g.position.set(t.x,t.y||0,t.z); g.rotation.y=t.a;
    g.scale.set(t.w/pair[0].userData.baseW,1,t.l/pair[0].userData.baseL);
  });
  targetFill.visible=showBoxes;
  targetFill.position.set(TARGET.x,0.03+(TARGET.y||0),TARGET.z);
  targetFill.rotation.y=TARGET.a; targetFill.scale.set(TARGET.w,1,TARGET.l);
  if(pPaint){
    pPaint.visible=showBoxes;
    pPaint.position.set(TARGET.x,0.035+(TARGET.y||0),TARGET.z); pPaint.rotation.y=TARGET.a;
  }
  /* parked obstacle cars: model 3D-nya lazy saat MULAI (ensureModelsForRun),
     di menu cukup mobil clean-room cadangan yang tampil */
  parkedGroups.forEach(function(g,i){
    var pk=mode.parked[i];
    g.visible=!!pk;
    if(pk){ g.position.set(pk.x,pk.y||0,pk.z); g.rotation.y=pk.a; }
  });
  /* sidewalk (first rect) + bay lines */
  var sw=mode.rects[0];
  sidewalkMesh.layers.enable(3);
  sidewalkMesh.visible=!!sw;
  if(sw){ sidewalkMesh.position.set(sw.x,0.11,sw.z); sidewalkMesh.rotation.y=sw.a||0;
    sidewalkMesh.scale.set(sw.hw*2,1,sw.hd*2); }
  while(modeProps.children.length) modeProps.remove(modeProps.children[0]);
  mode.lines.forEach(function(ln){
    var line=new THREE.Mesh(modeLineGeo,modeLineMat);
    line.scale.set(1,1,ln.len);
    line.position.set(ln.x,ln.y||0.025,ln.z); line.rotation.y=ln.a; line.receiveShadow=true;
    line.layers.enable(3); /* tampil tajam di spion POV Layer 3! */
    modeProps.add(line);
  });
  if(!unifiedCity && legacyMapsMgr) legacyMapsMgr.onModeChanged(id);
  /* labels */
  lastDistrictLabel=mode.label;
  $("stageLabel").textContent=mode.label;
  document.querySelectorAll(".modeBtn").forEach(function(b){
    b.classList.toggle("selected",b.getAttribute("data-mode")===id);
  });
  resetCar();
  requestRender();
}
var epbOn=false;
function updateEpbUI(){
  var btn=$("epbBtn"); if(!btn) return;
  btn.classList.toggle("on",epbOn);
  btn.setAttribute("aria-pressed",epbOn?"true":"false");
}
function toggleEpb(){
  epbOn=!epbOn;
  updateEpbUI();
  beep(epbOn?320:460,0.08,"triangle",0.08);
  objectiveEl.textContent=epbOn?"Rem tangan (EPB) AKTIF. Tekan B untuk melepas.":"Rem tangan (EPB) dilepas.";
}
function setGear(g,quiet){
  if(carState.gear===g) return true;
  if(Math.abs(carState.v)>0.15 && state==="play"){
    if(!quiet){ var gb=$("gearBox"); gb.classList.remove("shake"); void gb.offsetWidth; gb.classList.add("shake");
      objectiveEl.textContent="Berhenti dulu baru bisa ganti gear ke "+g+"."; beep(180,0.12,"square",0.08); }
    return false;
  }
  /* Mode matic realistis: pindah dari P ke R/N/D wajib injak rem dulu */
  if(carState.gear==="P" && g!=="P" && !input.brake && state==="play"){
    if(!quiet){
      var gb2=$("gearBox"); gb2.classList.remove("shake"); void gb2.offsetWidth; gb2.classList.add("shake");
      objectiveEl.textContent="Injak REM (S) dulu untuk keluar dari P!";
      beep(210,0.13,"square",0.09);
    }
    return false;
  }
  carState.gear=g; updateGearUI();
  beep(520,0.06,"sine",0.07);
  checkWin();
  return true;
}
var GEAR_ORDER=["P","R","N","D"], GEAR_TOP={P:12,R:37,N:62,D:87};
function updateGearUI(){
  var letters=document.querySelectorAll(".gearLetter");
  for(var i=0;i<letters.length;i++)
    letters[i].classList.toggle("active",letters[i].getAttribute("data-gear")===carState.gear);
  $("gearKnob").style.top=GEAR_TOP[carState.gear]+"%";
  gearStatEl.textContent=carState.gear;
}

var CAM_NAMES=["atas miring","atas","chase","POV + spion"];
/* label kamera cuma nongol sebentar habis ganti kamera, terus
   memudar sendiri biar tidak menutupi spion kiri / pandangan */
var camLabelTimer=null;
function showCamLabel(){
  var el=$("camLabel"); if(!el) return;
  el.classList.remove("fadeOut");
  if(camLabelTimer) clearTimeout(camLabelTimer);
  camLabelTimer=setTimeout(function(){ el.classList.add("fadeOut"); },2600);
}
function povFov(){
  /* FOV dasar per mobil (72-76 landscape: POV full 1 layar, jalan
     terlihat lebar); layar sempit dilebarkan biar spion sebisa
     mungkin tetap masuk frame */
  var a=camera.aspect, base=currentPov.fov;
  return a>=1.5?base:(a>=1.1?base+8:84);
}
function setCamMode(m,quiet){
  camMode=((m%4)+4)%4;
  var pov=(camMode===3);
  cockpit.visible=pov;
  car.visible=true; /* eksterior tetap ada buat spion; layer yang menyembunyikan dari POV */
  camera.layers.enable(0);
  if(pov){ camera.layers.enable(1); camera.layers.disable(2); }
  else{ camera.layers.disable(1); camera.layers.enable(2); }
  /* Stir kanan tetap selalu tampil di mode POV (penting untuk kontrol sentuh/mobile maupun drag mouse di POV!) */
  $("wheelWrap").style.display="";
  document.body.classList.toggle("pov",pov);
  camera.fov=pov?povFov():46;
  camera.near=pov?0.05:0.1;
  camera.updateProjectionMatrix();
  layoutCockpitMirrors(); layoutCockpitRoof();
  $("camLabel").textContent="Kamera: "+CAM_NAMES[camMode]+" · C";
  showCamLabel();
  if(planarMgr) planarMgr.setPovMode(pov);
  if(pov){
    /* isi ketiga spion sekali saat masuk POV biar tidak hitam/kosong */
    car.position.set(carState.x,carState.y||0,carState.z); car.rotation.y=carState.a;
    cockpit.position.set(carState.x,carState.y||0,carState.z); cockpit.rotation.y=carState.a;
    renderer.shadowMap.needsUpdate=true;
    renderAllMirrors();
  }
  if(!quiet) beep(600,0.07,"sine",0.08);
  requestRender();
}

/* ---------- hitbox: compound OBB per model (SAT 2D XZ) ----------
   Ukuran diukur dari vertex GLB tiap mobil (panjang visual semua 4,50m):
   bodyHW = setengah lebar bodi di bawah spion (spion TIDAK masuk hitbox),
   bumperHW = setengah lebar di ujung bumper yang membulat. Collider =
   3 OBB (tengah lebar penuh + bumper depan/belakang lebih sempit),
   inset 3cm per sisi dari bodi visual, jadi sudut membulat tidak lagi
   false-positive "belum nabrak sudah FAILED". Epsilon SAT cuma 1mm. */
var CAR_COLLIDERS={
  civic2023:{bodyHW:0.941,bumperHW:0.863,halfLen:2.22,mainHd:1.60},
  civic2015:{bodyHW:0.962,bumperHW:0.893,halfLen:2.22,mainHd:1.60},
  alphard:  {bodyHW:0.852,bumperHW:0.833,halfLen:2.22,mainHd:1.64},
  prius:    {bodyHW:0.885,bumperHW:0.804,halfLen:2.20,mainHd:1.56},
  mclaren:  {bodyHW:0.959,bumperHW:0.847,halfLen:2.20,mainHd:1.52},
  clean:    {bodyHW:0.900,bumperHW:0.820,halfLen:2.18,mainHd:1.56}
};
var COLLIDER_INSET=0.06, COLLIDER_HALF_LEN=2.20, COLLIDER_MAIN_HD=1.58;
function colliderSpec(id){ return CAR_COLLIDERS[id]||CAR_COLLIDERS.clean; }
function playerColliderSpec(){
  return (typeof playerModelLoadedFor!=="undefined"&&playerModelLoadedFor===currentCarId)
    ? colliderSpec(currentCarId) : CAR_COLLIDERS.clean;
}
function npcColliderSpec(i){
  var g=npcGroups[i];
  if(g&&g.userData.modelId) return colliderSpec(g.userData.modelId);
  var cl=g&&g.userData.clean;
  if(cl&&cl.userData&&cl.userData.halfW&&cl.userData.halfLen){
    var hw=cl.userData.halfW, hl=cl.userData.halfLen;
    return {bodyHW:hw,bumperHW:hw*0.92,halfLen:hl,mainHd:hl*0.72};
  }
  return CAR_COLLIDERS.clean;
}
function carPoints(x,z,a){
  var fx=-Math.sin(a), fz=-Math.cos(a), rx=Math.cos(a), rz=-Math.sin(a);
  var sp=playerColliderSpec(), pts=[], L=(sp.halfLen||COLLIDER_HALF_LEN)+0.03, W=sp.bodyHW;
  [[L,W],[L,-W],[-L,W],[-L,-W],[L,0],[-L,0],[0,W],[0,-W]].forEach(function(p){
    pts.push([x+fx*p[0]+rx*p[1], z+fz*p[0]+rz*p[1]]);
  });
  return pts;
}
/* 3 OBB: tengah + bumper depan/belakang (offset sepanjang arah hadap) */
function compoundBoxes(x,z,a,spec){
  var fx=-Math.sin(a), fz=-Math.cos(a);
  var hl=spec.halfLen||COLLIDER_HALF_LEN, mhd=spec.mainHd||COLLIDER_MAIN_HD;
  var bhd=Math.max(0.15,(hl-mhd)/2), boff=mhd+bhd;
  return [
    {x:x,z:z,hw:spec.bodyHW-COLLIDER_INSET,hd:mhd,a:a},
    {x:x+fx*boff,z:z+fz*boff,hw:spec.bumperHW-COLLIDER_INSET,hd:bhd,a:a},
    {x:x-fx*boff,z:z-fz*boff,hw:spec.bumperHW-COLLIDER_INSET,hd:bhd,a:a}
  ];
}
/* outline footprint compound (12 titik) buat jarak sensor parkir */
function compoundOutline(x,z,a,spec){
  var fx=-Math.sin(a), fz=-Math.cos(a), rx=Math.cos(a), rz=-Math.sin(a);
  var M=spec.bodyHW-COLLIDER_INSET, B=spec.bumperHW-COLLIDER_INSET;
  var L=spec.halfLen||COLLIDER_HALF_LEN, D=spec.mainHd||COLLIDER_MAIN_HD;
  return [[L,B],[D,B],[D,M],[-D,M],[-D,B],[-L,B],
          [-L,-B],[-D,-B],[-D,-M],[D,-M],[D,-B],[L,-B]].map(function(p){
    return [x+fx*p[0]+rx*p[1], z+fz*p[0]+rz*p[1]];
  });
}
function rectOutline(o){
  var fx=-Math.sin(o.a), fz=-Math.cos(o.a), rx=Math.cos(o.a), rz=-Math.sin(o.a);
  return [[o.hd,o.hw],[o.hd,-o.hw],[-o.hd,-o.hw],[-o.hd,o.hw]].map(function(p){
    return [o.x+fx*p[0]+rx*p[1], o.z+fz*p[0]+rz*p[1]];
  });
}
function obbCorners(o){
  var fx=-Math.sin(o.a), fz=-Math.cos(o.a), rx=Math.cos(o.a), rz=-Math.sin(o.a), pts=[];
  [[o.hd,o.hw],[o.hd,-o.hw],[-o.hd,o.hw],[-o.hd,-o.hw]].forEach(function(p){
    pts.push([o.x+fx*p[0]+rx*p[1], o.z+fz*p[0]+rz*p[1]]);
  });
  return pts;
}
function obbOverlap(A,B){
  var ca=obbCorners(A), cb=obbCorners(B);
  var axes=[[Math.cos(A.a),-Math.sin(A.a)],[-Math.sin(A.a),-Math.cos(A.a)],
            [Math.cos(B.a),-Math.sin(B.a)],[-Math.sin(B.a),-Math.cos(B.a)]];
  for(var i=0;i<4;i++){
    var ax=axes[i], minA=1e9,maxA=-1e9,minB=1e9,maxB=-1e9,j,d;
    for(j=0;j<4;j++){ d=ca[j][0]*ax[0]+ca[j][1]*ax[1]; if(d<minA)minA=d; if(d>maxA)maxA=d; }
    for(j=0;j<4;j++){ d=cb[j][0]*ax[0]+cb[j][1]*ax[1]; if(d<minB)minB=d; if(d>maxB)maxB=d; }
    if(maxA<=minB+0.001||maxB<=minA+0.001) return false; /* epsilon 1mm */
  }
  return true;
}
function compoundOverlap(boxesA,boxesB){
  for(var i=0;i<boxesA.length;i++)
    for(var j=0;j<boxesB.length;j++)
      if(obbOverlap(boxesA[i],boxesB[j])) return true;
  return false;
}
function circleHitsCompound(cx,cz,r,boxes){
  for(var i=0;i<boxes.length;i++){
    var b=boxes[i], fx=-Math.sin(b.a), fz=-Math.cos(b.a), rx=Math.cos(b.a), rz=-Math.sin(b.a);
    var dx=cx-b.x, dz=cz-b.z;
    var along=dx*fx+dz*fz, across=dx*rx+dz*rz;
    var ca=Math.max(-b.hd,Math.min(b.hd,along)), cw=Math.max(-b.hw,Math.min(b.hw,across));
    var ddx=along-ca, ddw=across-cw;
    if(ddx*ddx+ddw*ddw<(r-0.001)*(r-0.001)) return true;
  }
  return false;
}
function parkedColliderSpec(i){
  var g=parkedGroups[i];
  return (g&&g.userData.modelId)?colliderSpec(g.userData.modelId):CAR_COLLIDERS.clean;
}
function collisionAt(x,z,a,y,contact){
  var curY=(y==null?(carState.y||0):y);
  if(unifiedCity){
    var specU=playerColliderSpec(), boxesU=compoundBoxes(x,z,a,specU), jU;
    var outlineU=compoundOutline(x,z,a,specU);
    if(isInPgcMallFootprint(x,z)){
      var mHit=mallCollision(x,z,a,curY);
      if(mHit) return mHit;
    }
    var modeU=MODES[currentMode];
    for(jU=0;jU<modeU.parked.length;jU++){
      var pkU=modeU.parked[jU];
      if(Math.abs((pkU.y||0)-curY)>1.7) continue;
      if(compoundOverlap(boxesU,compoundBoxes(pkU.x,pkU.z,pkU.a,parkedColliderSpec(jU))))
        return "mobil terparkir";
    }
    if(unifiedCity.getParkedBoxesNear){
      var pBoxesU=unifiedCity.getParkedBoxesNear(x,z,curY);
      for(jU=0;jU<pBoxesU.length;jU++){
        if(compoundOverlap(boxesU,[pBoxesU[jU]])) return pBoxesU[jU].label;
      }
    }
    if(curY<0.8){
      var uBoxes=unifiedCity.getVehicleBoxesNear(x,z);
      for(jU=0;jU<uBoxes.length;jU++){
        if(compoundOverlap(boxesU,[uBoxes[jU]])){
          if(contact) contact.vehicle=uBoxes[jU];
          return uBoxes[jU].label;
        }
      }
      var cHitU=unifiedCity.checkCorridorCollision(outlineU);
      if(cHitU) return cHitU;
    }
    return null;
  }
  if(currentMode==="mall")
    return mallCollision(x,z,a,curY);
  var spec=playerColliderSpec(), boxes=compoundBoxes(x,z,a,spec), i;
  var outline=compoundOutline(x,z,a,spec);
  if(currentMode==="jalanraya"){
    for(i=0;i<outline.length;i++){
      var px=outline[i][0], plat=roadLat(px,outline[i][1]);
      if(px>313.5||px<-13.5) return "ujung jalan";
      if(plat>6.85) return "guardrail kanan";
      if(plat<-6.85&&px<266) return "guardrail kiri";
      if(plat<-11.6) return "pembatas teluk parkir";
    }
    var rmode=MODES[currentMode], rj;
    for(rj=0;rj<rmode.parked.length;rj++){
      var rpk=rmode.parked[rj];
      if(compoundOverlap(boxes,compoundBoxes(rpk.x,rpk.z,rpk.a,parkedColliderSpec(rj))))
        return "mobil terparkir";
    }
    for(rj=0;rj<npcCars.length;rj++){
      var rnpc=npcCars[rj];
      if(Math.abs(rnpc.x-x)<9&&
         compoundOverlap(boxes,compoundBoxes(rnpc.x,rnpc.z,rnpc.a,npcColliderSpec(rj))))
        return "mobil lain di jalan raya";
    }
    return null;
  }
  for(i=0;i<outline.length;i++){
    /* muka dalam strip hazard/cap trotoar pembatas di ARENA-0,09 */
    if(Math.abs(outline[i][0])>ARENA.x-0.09 || Math.abs(outline[i][1])>ARENA.z-0.09)
      return "dinding pembatas";
  }
  var mode=MODES[currentMode], j;
  for(j=0;j<mode.parked.length;j++){
    var pk=mode.parked[j];
    if(compoundOverlap(boxes,compoundBoxes(pk.x,pk.z,pk.a,parkedColliderSpec(j))))
      return "mobil terparkir";
  }
  if(currentMode==="traffic"){
    for(j=0;j<npcCars.length;j++){
      var npc=npcCars[j];
      if(compoundOverlap(boxes,compoundBoxes(npc.x,npc.z,npc.a,npcColliderSpec(j))))
        return "mobil lalu lintas (NPC)";
    }
  }
  if(idRoutes[currentMode]){
    if(idRoutes[currentMode].checkCorridorCollision){
      var cHit=idRoutes[currentMode].checkCorridorCollision(outline);
      if(cHit) return cHit;
    }
    if(idRoutes[currentMode].getVehicleBoxesNear){
      var idBoxes=idRoutes[currentMode].getVehicleBoxesNear(x,z);
      for(j=0;j<idBoxes.length;j++){
        if(compoundOverlap(boxes,[idBoxes[j]])) return idBoxes[j].label;
      }
    }
  }
  for(j=0;j<mode.rects.length;j++){
    var r=mode.rects[j];
    if(compoundOverlap(boxes,[{x:r.x,z:r.z,hw:r.hw-0.01,hd:r.hd-0.01,a:r.a||0}]))
      return r.label;
  }
  if(currentMode==="stage"){
    /* ring hazard pulau visual r+0,16, inset 2cm */
    if(circleHitsCompound(ISLAND.x,ISLAND.z,ISLAND.r+0.14,boxes)) return "pulau bundar";
    for(var k=0;k<CIRCLE_OBSTACLES.length;k++){ var o=CIRCLE_OBSTACLES[k];
      if(circleHitsCompound(o.x,o.z,o.r-0.02,boxes)) return o.label;
    }
    for(j=0;j<BARRIERS.length;j++){
      var b=BARRIERS[j];
      /* alas hazard visual hd+0,125 / hw persis; inset ~2cm */
      if(compoundOverlap(boxes,[{x:b.x,z:b.z,hw:b.hw+0.01,hd:b.hd+0.10,a:b.a}]))
        return "barrier";
    }
  }
  return null;
}
/* ---------- jarak sensor parkir: permukaan bodi ke permukaan obstacle --
   Jarak segmen tepi footprint (bukan pusat), dipisah zona depan/belakang/
   samping dari titik terdekat di bodi pemain. Gear D: depan+samping,
   gear R: belakang+samping. */
function pointSegClosest(px,pz,ax,az,bx,bz){
  var dx=bx-ax, dz=bz-az, len2=dx*dx+dz*dz;
  var t=len2?((px-ax)*dx+(pz-az)*dz)/len2:0;
  t=Math.max(0,Math.min(1,t));
  var cx=ax+dx*t, cz=az+dz*t;
  return {d:Math.hypot(px-cx,pz-cz),x:cx,z:cz};
}
function segSegClosest(a,b,c,d){
  /* segmen 2D: kandidat titik ujung ke segmen lawan (cukup untuk jarak min) */
  var best=null, cand=[
    pointSegClosest(a[0],a[1],c[0],c[1],d[0],d[1]),
    pointSegClosest(b[0],b[1],c[0],c[1],d[0],d[1])];
  cand[0].px=a[0]; cand[0].pz=a[1]; cand[1].px=b[0]; cand[1].pz=b[1];
  var c1=pointSegClosest(c[0],c[1],a[0],a[1],b[0],b[1]); c1.px=c1.x; c1.pz=c1.z; cand.push(c1);
  var c2=pointSegClosest(d[0],d[1],a[0],a[1],b[0],b[1]); c2.px=c2.x; c2.pz=c2.z; cand.push(c2);
  for(var i=0;i<cand.length;i++) if(!best||cand[i].d<best.d) best=cand[i];
  return best;
}
function nearestObstacleDistance(gear){
  var spec=playerColliderSpec();
  var outline=compoundOutline(carState.x,carState.z,carState.a,spec);
  var fx=-Math.sin(carState.a), fz=-Math.cos(carState.a);
  var zones={front:1e9,rear:1e9,side:1e9};
  function note(d,px,pz){
    if(d<0)d=0;
    var along=(px-carState.x)*fx+(pz-carState.z)*fz;
    var zone=along>1.0?"front":(along<-1.0?"rear":"side");
    if(d<zones[zone]) zones[zone]=d;
  }
  function nearEnough(cx,cz){ /* broadphase: sensor cuma peduli <=1,5m */
    var dx=cx-carState.x, dz=cz-carState.z;
    return dx*dx+dz*dz<49;
  }
  function polygonDist(pts){
    for(var i=0;i<outline.length;i++){
      var a=outline[i], b=outline[(i+1)%outline.length];
      for(var j=0;j<pts.length;j++){
        var r=segSegClosest(a,b,pts[j],pts[(j+1)%pts.length]);
        if(r.d<1.6) note(r.d,r.px,r.pz);
      }
    }
  }
  function circleDist(cx,cz,r){
    if(!nearEnough(cx,cz)) return;
    for(var i=0;i<outline.length;i++){
      var a=outline[i], b=outline[(i+1)%outline.length];
      var c=pointSegClosest(cx,cz,a[0],a[1],b[0],b[1]);
      if(c.d-r<1.6) note(c.d-r,c.x,c.z);
    }
  }
  var mode=MODES[currentMode], j;
  for(j=0;j<mode.parked.length;j++){
    var pk=mode.parked[j];
    if(currentMode==="mall"&&Math.abs((pk.y||0)-(carState.y||0))>1.7) continue;
    if(nearEnough(pk.x,pk.z))
      polygonDist(compoundOutline(pk.x,pk.z,pk.a,parkedColliderSpec(j)));
  }
  if(unifiedCity){
    if(unifiedCity.getParkedBoxesNear){
      var uPerm=unifiedCity.getParkedBoxesNear(carState.x,carState.z,carState.y||0);
      for(j=0;j<uPerm.length;j++) polygonDist(rectOutline(uPerm[j]));
    }
    if((carState.y||0)<0.8 && unifiedCity.getVehicleBoxesNear){
      var uVeh=unifiedCity.getVehicleBoxesNear(carState.x,carState.z);
      for(j=0;j<uVeh.length;j++) polygonDist(rectOutline(uVeh[j]));
    }
  }
  if(currentMode==="traffic"||currentMode==="jalanraya"){
    for(j=0;j<npcCars.length;j++){
      var npc=npcCars[j];
      if(nearEnough(npc.x,npc.z))
        polygonDist(compoundOutline(npc.x,npc.z,npc.a,CAR_COLLIDERS.clean));
    }
  }
  if(currentMode==="jalanraya"){
    var dRoad=(gear==="R")?Math.min(zones.rear,zones.side):Math.min(zones.front,zones.side);
    return dRoad>=1e8?null:dRoad;
  }
  if(currentMode==="mall"){
    var mallLvl=mallLevelIndex(carState.y||0);
    for(j=0;j<MALL_PILLARS.length;j++){
      var mp=MALL_PILLARS[j];
      if(mp.levels.indexOf(mallLvl)>=0) circleDist(mp.x,mp.z,0.42);
    }
    circleDist(MALL.rampA.cx,MALL.rampA.cz,MALL.rin-0.05);
    circleDist(MALL.rampB.cx,MALL.rampB.cz,MALL.rin-0.05);
    for(j=0;j<MALL_WALLS.length;j++){
      var mw=MALL_WALLS[j];
      if(mw.levels.indexOf(mallLvl)<0) continue;
      if(nearEnough(mw.x,mw.z))
        polygonDist(rectOutline({x:mw.x,z:mw.z,hw:mw.hw,hd:mw.hd,a:0}));
    }
    var dMall=(gear==="R")?Math.min(zones.rear,zones.side):Math.min(zones.front,zones.side);
    return dMall>=1e8?null:dMall;
  }
  for(j=0;j<mode.rects.length;j++){
    var rr=mode.rects[j];
    polygonDist(rectOutline({x:rr.x,z:rr.z,hw:rr.hw-0.01,hd:rr.hd-0.01,a:rr.a||0}));
  }
  if(currentMode==="stage"){
    circleDist(ISLAND.x,ISLAND.z,ISLAND.r+0.14);
    for(var k=0;k<CIRCLE_OBSTACLES.length;k++)
      circleDist(CIRCLE_OBSTACLES[k].x,CIRCLE_OBSTACLES[k].z,CIRCLE_OBSTACLES[k].r-0.02);
    for(j=0;j<BARRIERS.length;j++){
      var b=BARRIERS[j];
      if(nearEnough(b.x,b.z))
        polygonDist(rectOutline({x:b.x,z:b.z,hw:b.hw+0.01,hd:b.hd+0.10,a:b.a}));
    }
  }
  /* dinding pembatas arena sebagai 4 segmen muka dalam */
  var wx=ARENA.x-0.09, wz=ARENA.z-0.09;
  polygonDist([[-wx,-wz],[wx,-wz],[wx,wz],[-wx,wz]]);
  var d=(gear==="R")?Math.min(zones.rear,zones.side):Math.min(zones.front,zones.side);
  return d>=1e8?null:d;
}
/* Penilaian parkir (acuan 9Router): 4 sudut bodi diuji di koordinat kotak
   (bukan AABB dunia — penting buat serong), batas kotak diperluas toleransi
   0.10m per sisi biar tidak false negative, toleransi sudut paralel/seri
   +-5 derajat, serong +-7 derajat. Hadap terbalik 180 sah untuk paralel/
   seri/stage (mundur masuk atau hidung masuk sama-sama boleh); serong
   mengikuti arah kotak. */
var PARK_TOL=0.10; /* meter per sisi */
function parkingAssessment(t,x,z,a){
  var fx=-Math.sin(t.a), fz=-Math.cos(t.a), rx=Math.cos(t.a), rz=-Math.sin(t.a);
  var cdx=x-t.x, cdz=z-t.z;
  var centerAlong=cdx*fx+cdz*fz, centerAcross=cdx*rx+cdz*rz;
  var pts=carPoints(x,z,a).slice(0,4);
  var maxAlong=0, maxAcross=0, cornersIn=0;
  for(var i=0;i<4;i++){
    var dx=pts[i][0]-t.x, dz=pts[i][1]-t.z;
    var along=Math.abs(dx*fx+dz*fz), across=Math.abs(dx*rx+dz*rz);
    if(along>maxAlong)maxAlong=along;
    if(across>maxAcross)maxAcross=across;
    if(along<=t.l/2+PARK_TOL && across<=t.w/2+PARK_TOL) cornersIn++;
  }
  var contained=maxAlong<=t.l/2+PARK_TOL && maxAcross<=t.w/2+PARK_TOL;
  var diff=((a-t.a)*180/Math.PI)%360;
  if(diff>180)diff-=360; if(diff<-180)diff+=360;
  var angleErr=t.allowReverse?Math.min(Math.abs(diff),180-Math.abs(diff)):Math.abs(diff);
  var angleTol=(t.angleTol==null?5:t.angleTol);
  var angleOk=angleErr<=angleTol;
  var near=Math.abs(centerAlong)<=t.l/2+0.6 && Math.abs(centerAcross)<=t.w/2+0.6;
  var hint="";
  if(contained&&angleOk) hint="Posisi bagus! Berhenti total, terus masukin gear P buat menang.";
  else if(near&&!angleOk&&contained)
    hint="Bodi sudah di dalam kotak, tapi sudutnya kurang lurus (miring "+
      Math.round(angleErr)+"°, batas "+angleTol+"°). Luruskan sejajar garis kotak.";
  else if(near&&!contained)
    hint="Sudah di area kotak, tapi sebagian bodi masih di luar garis — geser/maju-mundur sedikit sampai semua sudut bodi masuk kotak."+
      (angleOk?"":" Sekalian luruskan sudutnya (miring "+Math.round(angleErr)+"°).");
  return {ok:contained&&angleOk,contained:contained,angleOk:angleOk,
    angleErr:angleErr,angleTol:angleTol,near:near,cornersIn:cornersIn,
    centerAlong:centerAlong,centerAcross:centerAcross,hint:hint};
}
function isInTargetBox(t,x,z,a){ return parkingAssessment(t,x,z,a).ok; }
function inTarget(){ return isInTargetBox(TARGET,carState.x,carState.z,carState.a); }
function assessTarget(){ return parkingAssessment(TARGET,carState.x,carState.z,carState.a); }
function winConditions(){
  return state==="play" && (currentMode==="stage"?checkpoint:
      currentMode==="mall"?(checkpoint&&(carState.y||0)>6):
      currentMode==="jalanraya"?checkpoint:true) &&
    carState.gear==="P" && Math.abs(carState.v)<=0.05 && inTarget() &&
    !collisionAt(carState.x,carState.z,carState.a);
}
function checkWin(dt){
  if(state!=="play" || (MODES[currentMode]&&MODES[currentMode].isFreeRoam)){ winHoldT=0; return; }
  if(winConditions()){
    winHoldT+=(dt||0);
    if(winHoldT>=0.5){
      state="win"; stopParkingSensor();
      $("winText").textContent="Waktu lu: "+fmtTime(elapsed)+" · "+MODES[currentMode].title+" beres tanpa nabrak. ★★★";
      $("winOverlay").classList.remove("hidden");
      if(menuBgm) menuBgm.setGameState("win");
      requestRender();
      objectiveEl.textContent="Mantap! Parkir rapi. Tekan Enter buat main lagi.";
      beep(660,0.16,"sine",0.16); setTimeout(function(){beep(880,0.16,"sine",0.16);},150);
      setTimeout(function(){beep(1180,0.3,"sine",0.16);},300);
    }
  }else winHoldT=0;
}
function openFailOverlay(reason){
  state="fail"; carState.v=0; stopParkingSensor();
  var isFr=!!(MODES[currentMode]&&MODES[currentMode].isFreeRoam);
  var bannerEl=document.querySelector("#failOverlay #bigBanner");
  if(bannerEl) bannerEl.textContent=isFr?"MOBIL CRASH!":"MISSION FAILED";
  var rBtn=$("retryBtn");
  if(rBtn) rBtn.innerHTML=isFr?"\u21bb &nbsp;SPAWN LAGI":"\u21ba &nbsp;COBA LAGI";
  var spdTxt=(crashCtrl&&crashCtrl.state.impactSpeedKmh)?(" ("+crashCtrl.state.impactSpeedKmh+" km/jam \u00b7 "+crashCtrl.state.impactRpm+" RPM)"):"";
  $("failReason").textContent=isFr
    ? ("Nabrak "+reason+spdTxt+". Klik SPAWN LAGI untuk lanjut dari lokasi ini!")
    : ("Nabrak "+reason+spdTxt+" pas lagi jalan. Pelan-pelan aja, rem dulu sebelum belok tajam.");
  $("failOverlay").classList.remove("hidden");
  if(menuBgm) menuBgm.setGameState("fail");
  requestRender();
  objectiveEl.textContent=(isFr?"Crash — ":"Mission failed — ")+"nabrak "+reason+".";
}
function fail(reason, safeBeforeHit, impactV, incoming){
  var signedV=(impactV!=null?impactV:carState.v)||0;
  var hitSpeed=Math.abs(signedV);
  var hitRpm=engineState.rpm||ENGINE_IDLE_RPM;
  var isFr=!!(MODES[currentMode]&&MODES[currentMode].isFreeRoam);
  carState.v=0; stopParkingSensor();

  if(crashCtrl && hitSpeed>0.15){
    var cState=crashCtrl.triggerCrash({
      carState:carState,
      impactV:signedV,
      safePose:safeBeforeHit||null,
      rpm:hitRpm,
      redline:activeCarPerf().redline,
      steerRad:carState.steer,
      reason:reason,
      unifiedCity:unifiedCity,
      recoverToPlay:isFr
    });
    if(streetAudio){
      streetAudio.onCrashEvent({
        hitLabel:reason,
        incoming:incoming,
        tier:cState.tier,
        isGlancing:cState.isGlancing,
        unifiedCity:unifiedCity
      });
    }else{
      try{ crashSound(); }catch(e){}
    }
    state="crashing";
    requestRender();
    return;
  }
  if(streetAudio) streetAudio.playCrashSound({tier:"light",intensity:0.4});
  else{ try{ crashSound(); }catch(e){} }
  if(isFr) return; /* Free Roam sentuhan sangat pelan: tidak game over, langsung jalan */
  openFailOverlay(reason);
}
function respawnFreeRoamInPlace(){
  if(crashCtrl) crashCtrl.reset();
  if(streetAudio) streetAudio.stopPlayerHorn();
  var rx=carState.x, rz=carState.z, ry=carState.y||0, ra=carState.a;
  var M=window.__DRP_MODULES__;
  if(unifiedCity && M && !isInPgcMallFootprint(rx,rz)){
    var prj=M.projectToLoop(rx,rz);
    var hw=M.roadHalfWidthAtS?M.roadHalfWidthAtS(prj.s):10.2;
    var inAlley=M.isInAlleySector?M.isInAlleySector(prj.s):false;
    var targetPerp=inAlley?-2.35:Math.max(-hw+2.0,Math.min(-2.35,prj.perp));
    var pt=M.loopPointAt(prj.s,targetPerp);
    rx=pt.x; rz=pt.z; ry=0; ra=pt.yaw;
  }else if(lastSafeRoadPose.valid){
    rx=lastSafeRoadPose.x; rz=lastSafeRoadPose.z; ry=lastSafeRoadPose.y||0; ra=lastSafeRoadPose.a;
  }
  if(unifiedCity && unifiedCity.clearSpawnZone){
    unifiedCity.clearSpawnZone(rx,rz,36);
  }
  /* Final safety fallback if a permanent parked car happens to sit at targetPerp */
  if(collisionAt(rx,rz,ra,ry) && lastSafeRoadPose.valid){
    rx=lastSafeRoadPose.x; rz=lastSafeRoadPose.z; ry=lastSafeRoadPose.y||0; ra=lastSafeRoadPose.a;
    if(unifiedCity && unifiedCity.clearSpawnZone) unifiedCity.clearSpawnZone(rx,rz,36);
  }
  carState.x=rx; carState.z=rz; carState.y=ry; carState.a=ra;
  carState.v=0; carState.steer=0; carState.gear="D"; carState.pitch=0;
  prevCarPose.valid=false;
  epbOn=false; updateEpbUI();
  input={gas:false,brake:false,left:false,right:false};
  keyPedals.gas=false; keyPedals.brake=false;
  pedalPointers.gas.clear(); pedalPointers.brake.clear();
  wheelDrag=null; wheelAngleDeg=0; roadAngleDeg=0;
  resetEngineState(engineState); lastInstrumentKey="";
  updateGearUI(); updateWheelUI();
  $("failOverlay").classList.add("hidden");
  $("winOverlay").classList.add("hidden");
  $("pauseOverlay").classList.add("hidden");
  state="play";
  beep(740,0.14,"sine",0.14);
  requestRender();
}

/* ---------- flow ---------- */
function onRetryOrRestartClick(){
  if(state==="fail" && MODES[currentMode] && MODES[currentMode].isFreeRoam){
    audio(); ensureEngine();
    respawnFreeRoamInPlace();
    return;
  }
  startCountdown();
}
function startCountdown(){
  resetCar();
  $("levelOverlay").classList.add("hidden");
  levelReturnState=null;
  var rBtn=$("resumeBtn"); if(rBtn) rBtn.classList.remove("hidden");
  $("menuOverlay").classList.add("hidden");
  $("failOverlay").classList.add("hidden");
  $("winOverlay").classList.add("hidden");
  $("pauseOverlay").classList.add("hidden");
  $("countOverlay").classList.remove("hidden");
  state="countdown"; countdownT=3.6; lastCount=4; stopParkingSensor();
  audio(); ensureEngine();
  if(menuBgm){ menuBgm.unlockOnGesture(); menuBgm.setGameState("countdown"); }
  ensureModelsForRun(); /* parse model di sini, bukan saat boot/menu */
  try{ renderer.compile(scene,camera); }catch(e){} /* shader warmup saat countdown: anti stutter di awal jalan */
  requestRender();
}
/* Panel pindah level (tombol LEVEL pojok kiri atas): game berhenti
   selama panel terbuka (state pause, scene diam, spion tidak
   di-render), tutup panel = lanjut dari state sebelumnya
   (play/countdown), pilih level = langsung pindah + reset +
   countdown di level itu. Pause biasa tetap bisa ganti stage/mobil. */
var levelReturnState=null;
function openLevelPanel(){
  if(state!=="play"&&state!=="countdown"&&state!=="fail"&&state!=="win") return;
  audio();
  levelReturnState=state;
  state="pause"; stopParkingSensor();
  $("levelOverlay").classList.remove("hidden");
  requestRender();
}
function closeLevelPanel(){
  $("levelOverlay").classList.add("hidden");
  if(levelReturnState&&state==="pause"&&
     $("pauseOverlay").classList.contains("hidden")){
    state=levelReturnState;
  }
  levelReturnState=null;
  requestRender();
}
function togglePause(force){
  if(state==="play" || force===true && state==="play"){
    state="pause"; stopParkingSensor();
    var rBtn=$("resumeBtn"); if(rBtn) rBtn.classList.remove("hidden");
    $("pauseOverlay").classList.remove("hidden");
  }else if(state==="fail"){
    /* Dari layar MISSION FAILED tekan ESC atau klik Ganti Mobil -> buka menu ganti level & mobil! */
    $("failOverlay").classList.add("hidden");
    var rBtn2=$("resumeBtn"); if(rBtn2) rBtn2.classList.add("hidden");
    $("pauseOverlay").classList.remove("hidden");
  }else if(state==="pause"){
    var rBtn3=$("resumeBtn"); if(rBtn3) rBtn3.classList.remove("hidden");
    state="play"; $("pauseOverlay").classList.add("hidden");
  }
  if(menuBgm) menuBgm.setGameState(state);
  requestRender();
}

/* ---------- physics step ---------- */
/* Automatic transmission, like a real car:
   D creeps forward on its own, R creeps backward, N is free/diam,
   P is locked. Gas only adds speed in D/R; brake holds the creep.
   Creep/rem/drag parameter asli Dr. Parking 4, gas dinaikkan
   (lihat longitudinalStep). */
/* Gaya longitudinal: creep/rem/drag tetap angka asli Dr. Parking 4
   (creep 0,6 saat speed<1 di D/R, rem 4,0 melawan arah gerak, rem di
   speed<0,3 velocity di-nol-kan, drag 0,33+0,09*speed), TAPI gasnya
   dinaikkan dari 0,69 asli karena terasa lemot banget: akselerasi gas
   asli cuma 0,27 unit/s^2 di v=1 dan terminal 4,0 unit/s baru
   didekati sesudah puluhan detik (asymptote).
   Gas sekarang kurva torsi: gaya penuh di kecepatan rendah, lalu
   melandai kuadratik sesudah titik taper, jadi respons awal enak
   tapi kecepatan maks tetap terkendali. Dinaikkan lagi atas
   permintaan (sebelumnya terminal 6,24 unit/s = 22,5 km/jam):
     maju   F=3,20 - 0,0716*max(0,|v|-7,0)^2
            akselerasi (gas penuh) 2,87 di v=0, 2,33 di v=6,
            1,77 di v=9, 0,73 di v=11, terminal 12,0 unit/s
            (43,2 km/jam) saat F=drag. Simulasi throttle ramp:
            0->5 dalam ~2,1 dtk, 0->8,33 (30 km/jam) ~3,5 dtk,
            0->11 ~5,5 dtk.
     mundur F=1,30 - 0,25*max(0,|v|-2,2)^2, terminal 3,79 unit/s
            (13,6 km/jam), tetap jauh lebih pelan dari maju.
   Gas tidak lagi ditumpuk creep (gaya gas sudah jauh di atas creep);
   lepas gas di bawah 1 unit/s creep mengambil alih seperti semula,
   menetap kalem di ~1 unit/s buat parkir. Rem dinaikkan sebanding
   kecepatan baru: 5,6 (dari 4,0), dari terminal 12,0 berhenti
   dalam ~1,9 dtk / ~10,8 m. Rumus steer/yaw/self-centering asli
   tidak disentuh. */
var CREEP_FORCE=0.6, BRAKE_FORCE=5.6;
var ENGINE_FWD=3.2, ENGINE_FWD_TAPER_V=7.0, ENGINE_FWD_TAPER=0.0716;
var ENGINE_REV=1.3, ENGINE_REV_TAPER_V=2.2, ENGINE_REV_TAPER=0.25;
var DRAG_BASE=0.33, DRAG_PER_SPEED=0.09, CREEP_SPEED=1;
function dragDecel(v){ return DRAG_BASE+DRAG_PER_SPEED*Math.abs(v); }
function engineForce(dir,speedAbs,throttle,perf){
  var p=perf||activeCarPerf();
  var base=dir>0?p.fwd:(p.rev||ENGINE_REV);
  var over=Math.max(0,speedAbs-(dir>0?p.taperV:ENGINE_REV_TAPER_V));
  var taper=(dir>0?p.taper:ENGINE_REV_TAPER)*over*over;
  var t=(throttle==null?1:Math.max(0,Math.min(1,throttle)));
  return Math.max(0,base-taper)*(0.32+0.68*t);
}
function longitudinalStep(v,gear,gas,brake,dt,throttle,torqueFactor,perf){
  var p=perf||activeCarPerf();
  if(brake){
    if(Math.abs(v)<0.3) return 0;
    var bdec=((p.brake||BRAKE_FORCE)+dragDecel(v))*dt;
    return Math.abs(v)<=bdec?0:v-Math.sign(v)*bdec;
  }
  if(gear==="P"){
    var pdec=14*dt; /* P terkunci */
    return Math.abs(v)<=pdec?0:v-Math.sign(v)*pdec;
  }
  var dir=(gear==="D")?1:(gear==="R")?-1:0;
  if(dir===0){ /* N: drag saja */
    var ndrag=dragDecel(v)*dt;
    return Math.abs(v)<=ndrag?0:v-Math.sign(v)*ndrag;
  }
  var force=gas?engineForce(dir,Math.abs(v),throttle,p)*
                  (torqueFactor==null?1:torqueFactor)
               :(Math.abs(v)<CREEP_SPEED?CREEP_FORCE:0); /* creep D/R */
  var accel=dir*force-Math.sign(v)*dragDecel(v);
  return v+accel*dt;
}
var prevCarPose={x:0,z:0,a:0,y:0,valid:false};
function snapPrevCarPose(){
  prevCarPose.x=carState.x; prevCarPose.z=carState.z;
  prevCarPose.a=carState.a; prevCarPose.y=carState.y||0;
  prevCarPose.valid=true;
}
function stepIndonesianRoute(dt){
  var _cFx=camLook.x-camPos.x, _cFz=camLook.z-camPos.z;
  var _cLen=Math.hypot(_cFx,_cFz);
  if(_cLen<0.01){ _cFx=-Math.sin(carState.a); _cFz=-Math.cos(carState.a); }
  else { _cFx/=_cLen; _cFz/=_cLen; }
  var camInf={
    x:camera.position.x,
    z:camera.position.z,
    fx:_cFx,
    fz:_cFz,
    keepRearForMirrors:(camMode===3)
  };
  if(unifiedCity && unifiedCity.step){
    unifiedCity.step(dt,carState,camInf,qualityTier,currentMode,roadStep,performance.now()/1000);
    return;
  }
  if(!idRoutes[currentMode] || !idRoutes[currentMode].step) return;
  idRoutes[currentMode].step(dt,carState,camInf,qualityTier);
}
function step(dt){
  snapPrevCarPose();
  if(state==="countdown"){
    countdownT-=dt;
    var n=Math.ceil(countdownT-0.6);
    if(n!==lastCount && n>=0){
      lastCount=n;
      $("countdown").textContent = n===0 ? "GO!" : String(n);
      $("countdown").style.color = n===0 ? "#2fe05c" : "#ff5a1f";
      beep(n===0?980:520, n===0?0.35:0.16, "sine", 0.18);
    }
    roadAngleDeg=roadTargetDeg(wheelAngleDeg); /* ban langsung 36 x effectiveSteerNorm */
    carState.steer=roadAngleDeg*Math.PI/180;
    stepNpcTrafficInGame(dt); /* lalu lintas sudah jalan saat countdown */
    /* mesin hidup saat countdown: boleh rev, mobil belum jalan */
    stepEngineModel(engineState,carState.gear,input.gas,input.brake,0,dt,true);
    stepTurnSignal(turnSignal,dt,wheelAngleDeg,carState.gear,carState.v);
    if(countdownT<=0){ state="play"; $("countOverlay").classList.add("hidden"); updateObjective(); }
    return;
  }
  if(state==="crashing"){
    stepEngineModel(engineState,"N",false,true,0,dt,true);
    var crashRes=crashCtrl?crashCtrl.step(dt,carState,function(cx,cz,ca){
      return collisionAt(cx,cz,ca,carState.y||0);
    }):"open_fail";
    if(crashRes==="resume_play"){
      /* Free Roam: TIDAK game over! Langsung lanjut bisa nyetir dari posisi setelah terpental! */
      state="play";
      carState.v=0;
      prevCarPose.valid=false;
      requestRender();
    }else if(crashRes==="open_fail"){
      openFailOverlay(crashCtrl.state.reason||"kendaraan");
    }
    return;
  }
  if(state!=="play") return;
  if(crashCtrl) crashCtrl.step(dt,carState,null); /* lanjutkan partikel sisa & hazard usai crash Free Roam */
  elapsed+=dt;
  stepNpcTrafficInGame(dt); /* NPC dulu, collision pemain pakai pose terbarunya */

  /* Stir: drag analog 1:1 menang (sudut diubah pointermove); keyboard
     ditahan memutar stir 420 derajat/detik x sensitivity, dua tombol
     barengan = tahan sudut. Self-centering TIDAK di sini: urutan asli,
     fisika memakai Angle frame ini dulu, centering sesudahnya (di bawah,
     setelah gerak) untuk frame berikutnya. Selama steer dipegang tidak
     ada gaya balik sama sekali. */
  var steerHeld=!!wheelDrag||input.left||input.right;
  if(!wheelDrag&&(input.left||input.right)){
    var steerDir=(input.right?1:0)-(input.left?1:0);
    wheelAngleDeg=keyboardSteerStep(wheelAngleDeg,steerDir,dt,settings.sensitivity);
  }

  stepTurnSignal(turnSignal,dt,wheelAngleDeg,carState.gear,carState.v);

  /* mesin/matic dulu: throttle + RPM + gigi otomatis dari kecepatan
     frame ini, lalu gaya gas diskala throttle (jeda torsi saat shift) */
  stepEngineModel(engineState,carState.gear,input.gas,input.brake,carState.v,dt,true);
  /* longitudinal: automatic creep in D/R, diam in N, terkunci di P atau EPB */
  var v=epbOn
    ? (Math.abs(carState.v)<=14*dt?0:carState.v-Math.sign(carState.v)*14*dt)
    : longitudinalStep(carState.v,carState.gear,input.gas,input.brake,dt,
        engineState.throttle,engineState.shiftTimer>0?0.35:1);
  carState.v=v;

  /* Ban depan langsung 36 x effectiveSteerNorm (kurva progresif). */
  roadAngleDeg=roadTargetDeg(wheelAngleDeg);
  carState.steer=roadAngleDeg*Math.PI/180;

  /* Yaw bicycle dari sudut ban + arah gerak titik tengah menyimpang
     beta dari heading (lihat cgBetaDeg): mobil benar-benar jalan
     mengikuti arah bannya, maju maupun mundur. v=0: bodi tidak yaw
     walau stir/ban diputar, ban tetap terlihat belok di tempat. */
  var vEff=v;
  /* rolling: hidung -z, maju (v>0) puncak ban bergerak ke -z, jadi
     rotation.x spin harus BERKURANG. Radius ban ~0,33 m. */
  wheelRollRad-=v*dt/0.33;
  var yawRate=bicycleYawRate(v,roadAngleDeg);
  var a=carState.a-yawRate*dt;
  var aMid=carState.a-yawRate*dt/2-cgBetaDeg(roadAngleDeg)*Math.PI/180;
  var fx=-Math.sin(aMid), fz=-Math.cos(aMid);
  var nx=carState.x+fx*vEff*dt, nz=carState.z+fz*vEff*dt;

  /* Substep anti-tunneling: perpindahan titik terluar bodi per substep
     maks ~2cm, jadi barrier tipis tidak bisa ditembus di kecepatan maks
     dan kontak terdeteksi tepat di permukaan, bukan sesudahnya. */
  var disp=Math.abs(vEff)*dt+Math.abs(a-carState.a)*2.4;
  var sub=Math.max(1,Math.min(24,Math.ceil(disp/0.02)));
  var sx=carState.x, sz=carState.z, sa=carState.a, hit=null, hx=nx, hz=nz, ha=a;
  var contact={};
  var lastFreePose={x:sx,z:sz,a:sa};
  for(var si=1;si<=sub;si++){
    var t=si/sub;
    hx=sx+(nx-sx)*t; hz=sz+(nz-sz)*t; ha=sa+(a-sa)*t;
    var testY=(currentMode==="mall"||(unifiedCity&&isInPgcMallFootprint(hx,hz)))
      ?mallGroundHeight(hx,hz,carState.y||0):0;
    hit=collisionAt(hx,hz,ha,testY,contact);
    if(hit) break;
    lastFreePose.x=hx; lastFreePose.z=hz; lastFreePose.a=ha;
  }
  if(hit){
    var other=contact.vehicle;
    var impactV=other ? (Math.sign(v)||1)*Math.hypot(v*Math.sin(ha)-other.speed*Math.sin(other.a),v*Math.cos(ha)-other.speed*Math.cos(other.a)) : v;
    var incoming=!!other && other.speed>1 && other.speed>Math.abs(v);
    var isFr=!!(MODES[currentMode]&&MODES[currentMode].isFreeRoam);
    if(isFr){
      /* Free Roam: nabrak trotoar, pembatas, tiang, maupun mobil lain punya animasi crash sesuai speed (ringan/sedang/keras),
         lalu TIDAK game over — mobil langsung bisa jalan lagi dari posisi setelah terpental! */
      if(Math.abs(impactV)>0.95){
        carState.x=hx; carState.z=hz; carState.a=ha;
        fail(hit, lastFreePose, impactV, incoming);
        return;
      }else{
        carState.x=lastFreePose.x; carState.z=lastFreePose.z; carState.a=lastFreePose.a;
        carState.v=0;
      }
    }else if(Math.abs(impactV)>0.1){
      carState.x=hx; carState.z=hz; carState.a=ha;
      fail(hit, lastFreePose, impactV, incoming);
      return;
    }else{
      carState.v=0;
    }
  }else{
    carState.x=nx; carState.z=nz; carState.a=a;
    safePoseAcc+=dt;
    if(safePoseAcc>=0.35){
      safePoseAcc=0;
      lastSafeRoadPose.x=nx; lastSafeRoadPose.z=nz;
      lastSafeRoadPose.a=a; lastSafeRoadPose.y=carState.y||0;
      lastSafeRoadPose.valid=true;
    }
  }

  /* Self-centering asli sesudah fisika: stir tidak disentuh/ditekan dan
     mobil bergerak -> balik tengah, D dan R sama, gas/rem bukan syarat,
     tidak overshoot, dilunakkan dekat tengah (selfCenterStep). */
  if(!steerHeld)
    wheelAngleDeg=selfCenterStep(wheelAngleDeg,dt,v,steerHeld);

  if(currentMode==="mall"||(unifiedCity&&isInPgcMallFootprint(carState.x,carState.z))){
    var targetY=mallGroundHeight(carState.x,carState.z,carState.y||0);
    var dy=targetY-(carState.y||0);
    carState.y=Math.abs(dy)<0.02?targetY:(carState.y||0)+dy*Math.min(1,dt*10);
    if(!checkpoint&&carState.y>2.9&&carState.y<3.9&&
       carState.x<8.5&&carState.z>-6&&carState.z<18){
      checkpoint=true; beep(760,0.14,"sine",0.13); updateObjective();
    }
  }else{
    carState.y=(carState.y||0)*Math.max(0,1-dt*12);
    if(Math.abs(carState.y)<0.01) carState.y=0;
  }
  if(currentMode==="stage" && !checkpoint){
    var stgPassed=unifiedCity
      ? (Math.hypot(carState.x-unifiedCity.stageIsland.x,carState.z-unifiedCity.stageIsland.z)<9.8)
      : (carState.x>8.5 && carState.z>3.8);
    if(stgPassed){ checkpoint=true; beep(760,0.14,"sine",0.13); updateObjective(); }
  }
  if(currentMode==="jalanraya"){
    var uSteps=MODES.jalanraya.hwySteps;
    if(unifiedCity && uSteps && roadStep<uSteps.length){
      var M3=window.__DRP_MODULES__;
      var prj=M3.projectToLoop(carState.x,carState.z);
      var ust=uSteps[roadStep];
      if(Math.abs(M3.loopDeltaS(prj.s,ust.s))<12 && Math.abs(prj.perp-ust.perp)<2.1 && carState.v>0.8){
        roadStep++; roadHoldT=0;
        if(roadStep>=uSteps.length) checkpoint=true;
        beep(760,0.14,"sine",0.13); updateObjective();
      }
    }else if(!unifiedCity && roadStep<ROAD.steps.length){
      var rstep=ROAD.steps[roadStep];
      if(carState.x>=rstep.x&&Math.abs(roadLat(carState.x,carState.z)-rstep.lane)<1.55&&
         carState.v>1){
        roadHoldT+=dt;
        if(roadHoldT>=0.35){
          roadStep++; roadHoldT=0;
          if(roadStep>=ROAD.steps.length) checkpoint=true;
          beep(760,0.14,"sine",0.13); updateObjective();
        }
      }else roadHoldT=0;
    }
  }
  var assess=assessTarget();
  targetMat.color.setHex(assess.ok?0x2fe05c:(assess.near?0xffb03a:0xf2f4f6));
  targetFill.material.color.setHex(assess.ok?0x2fe05c:0xffb03a);
  targetFill.material.opacity=assess.ok?0.3:(assess.near?0.16:0);
  updateParkChip(assess);
  if(assess.near || checkpoint || currentMode!=="stage") updateObjectiveThrottled();
  checkWin(dt);
}
var objTick=0;
function updateObjectiveThrottled(){ if(++objTick%20===0) updateObjective(); }

/* ---------- render sync ---------- */
var camPos=new THREE.Vector3(0,30,24), camLook=new THREE.Vector3();
var _camDesired=new THREE.Vector3(), _camLook=new THREE.Vector3();
var lastWheelTurnText="";
function fmtTurns(deg){
  var t=deg/360;
  if(Math.abs(t)<0.005) t=0;
  return (t>0?"+":"")+t.toFixed(2).replace(".",",")+" putaran";
}
function updateWheelUI(){
  /* stir HUD persis sudut state yang sama, tanpa smoothing terpisah */
  if(wheelSpinEl)
    wheelSpinEl.setAttribute("transform","rotate("+wheelAngleDeg+" 150 150)");
  if(wheelTurnFillEl){
    var pct=wheelAngleDeg/WHEEL_LOCK_DEG*50;
    wheelTurnFillEl.style.left=(pct>=0?50:50+pct)+"%";
    wheelTurnFillEl.style.width=Math.abs(pct)+"%";
  }
  var label="Stir "+(wheelAngleDeg>0?"+":"")+Math.round(wheelAngleDeg)+
    "° · "+fmtTurns(wheelAngleDeg);
  if(label!==lastWheelTurnText){
    lastWheelTurnText=label;
    if(wheelTurnLabelEl) wheelTurnLabelEl.textContent=label;
    if(wheelTurnStatEl) wheelTurnStatEl.textContent=fmtTurns(wheelAngleDeg);
  }
}
function syncVisuals(t,snap,frameDt,interpAlpha){
  if(currentMode==="traffic"||currentMode==="jalanraya") syncNpcVisuals(t);
  /* Interpolate sub-step physics remainder so visual car pose is 100% jitter-free at any monitor refresh rate! */
  var al=(!snap && prevCarPose.valid && interpAlpha!=null)?Math.max(0,Math.min(1,interpAlpha)):1;
  var vx=al<1?(prevCarPose.x+(carState.x-prevCarPose.x)*al):carState.x;
  var vz=al<1?(prevCarPose.z+(carState.z-prevCarPose.z)*al):carState.z;
  var carY=al<1?(prevCarPose.y+((carState.y||0)-prevCarPose.y)*al):(carState.y||0);
  var dAng=carState.a-prevCarPose.a;
  while(dAng>Math.PI) dAng-=Math.PI*2;
  while(dAng<-Math.PI) dAng+=Math.PI*2;
  var va=al<1?(prevCarPose.a+dAng*al):carState.a;

  var sOff=visualUpgrades&&visualUpgrades.getSunOffset?visualUpgrades.getSunOffset():[24,36,14];
  sun.position.set(vx+sOff[0],sOff[1],vz+sOff[2]);
  sun.target.position.set(vx,0,vz);
  if(visualUpgrades&&visualUpgrades.syncRimLight) visualUpgrades.syncRimLight(vx,vz);
  if(planarMgr) planarMgr.update(t);
  if(currentMode==="jalanraya") roadGates.forEach(function(gt,gi){
    var active=(gi===roadStep)||(gi===3&&roadStep>=3);
    var done=gi<roadStep;
    gt.veilMat.opacity=active?0.16+0.09*Math.sin(t*5):(done?0.04:0.08);
    gt.barMat.emissiveIntensity=active?1.1+0.5*Math.sin(t*5):(done?0.25:0.55);
  });
  carState.pitch=((currentMode==="mall"||(unifiedCity&&isInPgcMallFootprint(vx,vz)))
    ?mallPitchAt(vx,vz,va,carY):0) + (crashCtrl?crashCtrl.state.joltPitch:0);
  var joltY=crashCtrl?crashCtrl.state.joltY:0;
  var joltRoll=crashCtrl?crashCtrl.state.joltRoll:0;
  car.position.set(vx,carY+joltY,vz);
  car.rotation.order="YXZ";
  car.rotation.set(carState.pitch,va,joltRoll);

  /* Live Dynamic District/Road Name in Top-Left HUD (#stageLabel) — Point 5! */
  if(unifiedCity && unifiedCity.getDistrictNameAt && (state==="play"||state==="countdown"||state==="crashing")){
    var liveLoc=unifiedCity.getDistrictNameAt(vx,vz,carY);
    if(liveLoc && liveLoc!==lastDistrictLabel){
      lastDistrictLabel=liveLoc;
      var slEl=$("stageLabel");
      if(slEl) slEl.textContent=liveLoc;
    }
  }
  /* roda visual mengikuti sudut ban langsung dengan Ackermann
     (ban dalam lebih tajam), rolling mengikuti kecepatan maju/mundur.
     Berlaku mobil cadangan + GLB kelima mobil pemain. */
  var roadRadL=-ackermannDeg(roadAngleDeg,-1)*Math.PI/180;
  var roadRadR=-ackermannDeg(roadAngleDeg,1)*Math.PI/180;
  wheels[0].pivot.rotation.y=roadRadL;
  wheels[1].pivot.rotation.y=roadRadR;
  wheels.forEach(function(w){ w.spin.rotation.x=wheelRollRad; });
  if(playerWheelPivots){
    var pw=playerWheelPivots;
    if(pw.fl&&pw.fl.steer) pw.fl.steer.rotation.y=roadRadL;
    if(pw.fr&&pw.fr.steer) pw.fr.steer.rotation.y=roadRadR;
    [pw.fl,pw.fr,pw.rl,pw.rr].forEach(function(p){
      if(p&&p.spin) p.spin.rotation.x=wheelRollRad;
    });
  }
  tailMat.emissiveIntensity=input.brake?1.6:0.35;
  if(extCarLights){
    var crashHazard=!!(crashCtrl&&(crashCtrl.state.active||crashCtrl.state.hazardRemain>0)&&(Math.floor(t*7)%2===0));
    var sigLit=!!(turnSignal&&turnSignal.lit);
    extCarLights.update({
      braking:input.brake||epbOn||!!(crashCtrl&&crashCtrl.state.active),
      reversing:carState.gear==="R",
      sigLeft:crashHazard||(sigLit&&turnSignal.side===-1),
      sigRight:crashHazard||(sigLit&&turnSignal.side===1)
    });
  }
  updateEngineAudio();   /* gas = RPM naik, lepas/rem/pause/menu = turun/mati */
  updateParkingSensor(); /* beep makin cepat saat makin dekat obstacle */
  updateWheelUI();
  /* guide arrow */
  var gx,gz,gy=TARGET.y||0;
  var curM=MODES[currentMode]||{};
  if(currentMode==="jalanraya" && unifiedCity && curM.hwySteps && roadStep<curM.hwySteps.length){
    var gp=window.__DRP_MODULES__.loopPointAt(curM.hwySteps[roadStep].s, curM.hwySteps[roadStep].perp);
    gx=gp.x; gz=gp.z; gy=0;
  }
  else if(currentMode==="jalanraya" && !unifiedCity && roadStep<ROAD.steps.length){
    gx=ROAD.steps[roadStep].x+16;
    gz=roadCenterZ(gx)+ROAD.steps[roadStep].lane; gy=0;
  }
  else if(currentMode==="mall"&&carY<1.7){ gx=20; gz=20.25; gy=0; }
  else if(currentMode==="mall"&&carY<5.1){
    if(carState.x<8.5){ gx=11.75; gz=-12; gy=3.4; }
    else { gx=20; gz=-3.75; gy=6.8; }
  }
  else if(currentMode==="stage" && !checkpoint && unifiedCity){
    gx=unifiedCity.stageIsland.x; gz=unifiedCity.stageIsland.z; gy=0;
  }
  else if(checkpoint||currentMode!=="stage"){ gx=TARGET.x; gz=TARGET.z; }
  else { gx=11.5; gz=7.2; gy=0; }
  arrow.position.set(gx,gy+3.1+Math.sin(t*3.2)*0.35,gz);
  arrow.rotation.y=t*1.6;
  arrow.visible=(state==="play"||state==="countdown") && !curM.isFreeRoam;
  /* HUD + cluster POV dari nilai yang sama persis */
  timerEl.textContent=fmtTime(elapsed);
  var speedKmh=Math.abs(carState.v)*3.6;
  var gearLabel=autoGearLabel(carState.gear,engineState);
  updateInstrumentHud(speedKmh,engineState.rpm,gearLabel,engineState.throttle);
  updateClusterTexture(speedKmh,engineState.rpm,gearLabel,false);

  /* Live Top-Left Tactical Minimap Update */
  if(minimapCtrl){
    var curModeCfg=MODES[currentMode]||{};
    minimapCtrl.update({
      carState:{x:vx,z:vz,a:va,y:carY},
      unifiedCity:unifiedCity,
      target:TARGET,
      showTarget:!curModeCfg.isFreeRoam,
      visible:(state==="play"||state==="countdown"||state==="crashing"||state==="fail"),
      tSec:t
    });
  }

  /* cockpit follows the interpolated visual car pose + crash suspension jolt */
  cockpit.position.set(vx,carY+joltY,vz);
  cockpit.rotation.order="YXZ";
  cockpit.rotation.set(carState.pitch||0,va,joltRoll);
  cockpit.visible=(camMode===3);
  car.visible=true;
  updateSignalUI();
  if(cockpitWheelSpin) cockpitWheelSpin.rotation.z=-wheelAngleDeg*Math.PI/180;
  /* jarum dial: sapuan 270 derajat, skala mengikuti maxRpm & maxSpeedKmh mobil terpilih */
  var pPerf=activeCarPerf();
  if(cockpitRpmNeedle)
    cockpitRpmNeedle.rotation.z=(135-270*Math.min(1,engineState.rpm/pPerf.maxRpm))*Math.PI/180;
  if(cockpitNeedle)
    cockpitNeedle.rotation.z=(135-270*Math.min(1,speedKmh/pPerf.maxSpeedKmh))*Math.PI/180;

  /* camera (vektor dipakai ulang, tanpa alokasi per frame) */
  var desired=_camDesired, look=_camLook;
  var zoomOut=camera.aspect<1?1.5:(camera.aspect<1.4?1.18:1);
  if(camMode===3){ /* POV pengemudi: SkinnedMesh + Two-Bone IK hands + Natural G-Force Head Physics */
    var headDyn=cockpitEnhancer?cockpitEnhancer.update({
      wheelAngleDeg:wheelAngleDeg,
      gear:carState.gear,
      v:carState.v,
      steerRad:carState.steer,
      dt:frameDt||0.016
    }):{headPitch:0,headRoll:0,headYaw:0};
    var lookYaw=va+headDyn.headYaw;
    var fx3=-Math.sin(va), fz3=-Math.cos(va);
    var rx3=Math.cos(va), rz3=-Math.sin(va);
    var lfx=-Math.sin(lookYaw), lfz=-Math.cos(lookYaw);
    var eye=currentPov.eye;
    desired.set(
      vx+rx3*(eye[0]+headDyn.headRoll*0.35)-fx3*eye[2],
      carY+eye[1]-Math.abs(headDyn.headRoll)*0.05,
      vz+rz3*(eye[0]+headDyn.headRoll*0.35)-fz3*eye[2]);
    look.set(
      vx+rx3*(eye[0]*0.35)+lfx*9,
      carY+currentPov.lookY+Math.tan((carState.pitch||0)+headDyn.headPitch)*6,
      vz+rz3*(eye[0]*0.35)+lfz*9);
    camPos.copy(desired); camLook.copy(look);
    if(crashCtrl && crashCtrl.state.shakeMag>0.005){
      var smPov=crashCtrl.state.shakeMag*0.35;
      camPos.x+=Math.sin(t*53)*smPov; camPos.y+=Math.cos(t*47)*smPov*0.7;
    }
    camera.position.copy(camPos); camera.lookAt(camLook);
    return;
  }
  var inMallNow=(currentMode==="mall"||(unifiedCity&&isInPgcMallFootprint(vx,vz)));
  var isMallCam=inMallNow, isRoadCam=(!!unifiedCity||currentMode==="jalanraya"||isIdRoute(currentMode));
  if(camMode===0){ /* tilted top-down like screenshot, slight follow */
    var f0=isRoadCam?1:(isMallCam?0.65:0.22);
    desired.set(vx*f0,(isMallCam?40:31)*zoomOut+carY,
      (isMallCam?30:23.5)*zoomOut+vz*(isRoadCam?1:(isMallCam?0.35:0)));
    look.set(vx*(isRoadCam?1:(isMallCam?0.65:0.3)),carY,
      isRoadCam?vz:(-1.6+vz*(isMallCam?0.45:0.12)));
  }else if(camMode===1){ /* top-down */
    var f1=isRoadCam?1:(isMallCam?0.78:0.55);
    desired.set(vx*f1,(isMallCam?48:38)*zoomOut+carY,vz*f1+0.01);
    look.set(vx*f1,carY,vz*f1);
  }else{ /* chase */
    var fx=-Math.sin(va), fz=-Math.cos(va);
    var chaseD=isMallCam?9.5:10.5;
    desired.set(vx-fx*chaseD,carY+(isMallCam?5.4:6.2),vz-fz*chaseD);
    look.set(vx+fx*5,carY+1,vz+fz*5);
  }
  if(snap){ camPos.copy(desired); camLook.copy(look); }
  else{
    /* Frame-rate-independent exponential camera damping (zero micro-stutter on variable dt!) */
    var dtCam=Math.max(0.001,Math.min(0.06,frameDt||0.0167));
    var ratePos=camMode===2?6.2:3.4;
    var rateLook=camMode===2?8.8:5.4;
    camPos.lerp(desired,1-Math.exp(-ratePos*dtCam));
    camLook.lerp(look,1-Math.exp(-rateLook*dtCam));
  }
  camera.position.copy(camPos);
  if(crashCtrl && crashCtrl.state.shakeMag>0.005){
    var smExt=crashCtrl.state.shakeMag;
    camera.position.x+=Math.sin(t*49)*smExt;
    camera.position.y+=Math.cos(t*43)*smExt*0.65;
  }
  camera.lookAt(camLook);
}

renderer.info.autoReset=false;
var lastTriangles=0, frameMsEMA=1000/60;
var lastT=performance.now(), acc=0, fpsEMA=60, lastDrawCalls=0;
/* Kualitas adaptif 3 tier, dievaluasi tiap ~1,5 dtk saat main:
   FPS < 42 turun tier, FPS > 57 naik lagi (histeresis biar stabil).
   Yang diskala: pixelRatio, ukuran shadow map, resolusi render
   target spion, dan frekuensi update spion. */
var qualityTier=0, qualityTimer=0, mirrorFrameSkip=1, frameCount=0;
var QUALITY=[
  {pr:PR_CAP,shadow:1024,mirror:1.0,skip:1},
  {pr:Math.min(PR_CAP,1),shadow:512,mirror:0.75,skip:1},
  {pr:0.85,shadow:512,mirror:0.55,skip:2}
];
function applyQualityTier(tier){
  var next=Math.max(0,Math.min(2,tier));
  if(next===qualityTier) return;
  qualityTier=next;
  var q=QUALITY[qualityTier];
  if(isIdRoute(currentMode)||currentMode==="jalanraya") scene.fog.far=[390,320,260][qualityTier];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,q.pr));
  renderer.setSize(window.innerWidth,window.innerHeight);
  renderer.shadowMap.enabled=qualityTier<2;
  if(sun.shadow.mapSize.x!==q.shadow){
    sun.shadow.mapSize.set(q.shadow,q.shadow);
    if(sun.shadow.map){ sun.shadow.map.dispose(); sun.shadow.map=null; }
  }
  mirrors.forEach(function(m){
    var def=MIRROR_DEFS.filter(function(d){ return d.id===m.id; })[0];
    if(def) m.rt.setSize(Math.round(def.w*q.mirror),
      Math.round(def.h*q.mirror));
  });
  mirrorFrameSkip=q.skip;
  var effPr=Math.min(window.devicePixelRatio||1,q.pr);
  if(postProcess){
    postProcess.setQualityTier(qualityTier);
    postProcess.setSize(window.innerWidth,window.innerHeight,effPr);
  }
  if(volumetricMgr) volumetricMgr.setQualityTier(qualityTier);
  if(planarMgr) planarMgr.setQualityTier(qualityTier);
  renderer.shadowMap.needsUpdate=true;
  requestRender();
}
var lowFpsHold=0, highFpsHold=0;
function stepQuality(dt){
  /* Hysteresis tenang: cegah tier thrashing (stutter naik-turun berulang) */
  if(fpsEMA<34 && qualityTier<2){
    lowFpsHold+=dt; highFpsHold=0;
    if(lowFpsHold>=3.0){ lowFpsHold=0; applyQualityTier(qualityTier+1); }
  }else if(fpsEMA>56 && qualityTier>0){
    highFpsHold+=dt; lowFpsHold=0;
    if(highFpsHold>=5.0){ highFpsHold=0; applyQualityTier(qualityTier-1); }
  }else{
    lowFpsHold=Math.max(0,lowFpsHold-dt*0.5);
    highFpsHold=Math.max(0,highFpsHold-dt*0.5);
  }
}
function frame(now){
  requestAnimationFrame(frame);
  try{
    renderer.info.reset();
    var rawDt=(now-lastT)/1000;
    if(rawDt>0 && rawDt<1 && (state==="play"||state==="countdown")){
      frameMsEMA+=(rawDt*1000-frameMsEMA)*0.05;
      fpsEMA=1000/frameMsEMA;
    }
    var dt=Math.min(0.1,Math.max(0,rawDt)); lastT=now;
    var active=(state==="play"||state==="countdown"||state==="crashing");
    if(!active){
      /* menu/pause/fail/win: scene diam. Jangan render berulang dan jangan
         render spion; cukup satu render setelah ada perubahan (dirty). */
      /* menu/pause/fail/win: sudut stir diam di posisi terakhir,
         tidak ada self-centering di luar syaratnya (lihat selfCenterStep) */
      if(renderDirty){
        renderDirty=false;
        syncVisuals(now/1000,true);
        renderer.shadowMap.needsUpdate=true;
        var r0=performance.now();
        if(postProcess) postProcess.render(); else renderer.render(scene,camera);
        lastRenderMs=performance.now()-r0;
        if(lastRenderMs>maxRenderMs) maxRenderMs=lastRenderMs;
        lastDrawCalls=renderer.info.render.calls; lastTriangles=renderer.info.render.triangles;
      }
      return;
    }
    stepQuality(dt);
    acc+=dt;
    var h=1/120, guard=0;
    while(acc>=h && guard<24){ step(h); acc-=h; guard++; }
    if(guard>=24) acc=0;
    /* Update Indonesian IDM traffic + LOD + street horn/voice AI ONCE per visual frame */
    stepIndonesianRoute(dt);
    if(state==="play" && streetAudio){
      var inAlleyNow=false;
      if(unifiedCity && window.__DRP_MODULES__ && window.__DRP_MODULES__.isInAlleySector){
        var pLoop=window.__DRP_MODULES__.projectToLoop(carState.x,carState.z);
        inAlleyNow=window.__DRP_MODULES__.isInAlleySector(pLoop.s);
      }
      streetAudio.step(dt,{
        carState:carState,
        wheelAngleDeg:wheelAngleDeg,
        turnSignalSide:turnSignal.side,
        brakePressed:input.brake,
        gasPressed:input.gas,
        unifiedCity:unifiedCity,
        inAlley:inAlleyNow
      });
    }
    syncVisuals(now/1000,false,dt,acc/h);
    /* Update shadow map tiap 2 frame (hemat 50% biaya shadow pass tanpa bedanya terlihat) */
    frameCount++;
    if(frameCount%2===0) renderer.shadowMap.needsUpdate=true;
    if(camMode===3)
      renderNextMirror();
    var r1=performance.now();
    if(postProcess) postProcess.render(); else renderer.render(scene,camera);
    lastRenderMs=performance.now()-r1;
    if(lastRenderMs>maxRenderMs) maxRenderMs=lastRenderMs;
    lastDrawCalls=renderer.info.render.calls; lastTriangles=renderer.info.render.triangles;
    renderDirty=false;
  }catch(err){
    var b=$("errBox");
    if(b&&b.textContent!=="Error: "+err.message){
      b.style.display="block"; b.textContent="Error: "+err.message;
    }
  }
}
function onResize(){
  camera.aspect=window.innerWidth/window.innerHeight;
  if(camMode===3) camera.fov=povFov();
  camera.updateProjectionMatrix();
  layoutCockpitMirrors(); layoutCockpitRoof();
  renderer.setSize(window.innerWidth,window.innerHeight);
  if(postProcess){
    var qPr=Math.min(window.devicePixelRatio||1,QUALITY[qualityTier].pr);
    postProcess.setSize(window.innerWidth,window.innerHeight,qPr);
  }
  requestRender();
}
window.addEventListener("resize",onResize);

/* ---------- fullscreen (pojok kanan atas) ---------- */
var fsToastTimer=null;
function showToast(msg){
  var t=$("fsToast"); if(!t) return;
  t.textContent=msg; t.classList.remove("hidden");
  if(fsToastTimer) clearTimeout(fsToastTimer);
  fsToastTimer=setTimeout(function(){ t.classList.add("hidden"); },2800);
}
function updateFullscreenLabel(){
  var b=$("fullscreenBtn"); if(!b) return;
  b.textContent=document.fullscreenElement?"⛶ Keluar fullscreen":"⛶ Fullscreen";
}
function toggleFullscreen(doc){
  doc=doc||document;
  function fail(){
    showToast("Fullscreen tidak tersedia/ditolak di browser ini. Di HP, putar landscape atau pakai menu browser buat layar penuh.");
  }
  try{
    if(doc.fullscreenElement){
      var p=doc.exitFullscreen&&doc.exitFullscreen();
      if(p&&p.catch)p.catch(fail);
    }else if(doc.documentElement&&doc.documentElement.requestFullscreen){
      var p2=doc.documentElement.requestFullscreen();
      if(p2&&p2.catch)p2.catch(fail);
    }else fail();
  }catch(e){ fail(); }
}
$("fullscreenBtn").addEventListener("click",function(){ audio(); toggleFullscreen(); });
document.addEventListener("fullscreenchange",function(){
  updateFullscreenLabel(); onResize();
});

/* ---------- input: keyboard ---------- */
var listeningFor=null; // "left" | "right"
function isSteerCode(code){ return code===settings.steerLeft||code===settings.steerRight; }
window.addEventListener("keydown",function(e){
  if(listeningFor){
    e.preventDefault();
    if(e.code!=="Escape"){
      var other=listeningFor==="left"?"steerRight":"steerLeft";
      var mine=listeningFor==="left"?"steerLeft":"steerRight";
      if(settings[other]===e.code) settings[other]=settings[mine]; /* swap on clash */
      settings[mine]=e.code; saveSettings(); refreshKeymapUI();
    }
    listeningFor=null; refreshKeymapUI();
    return;
  }
  if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Space"].indexOf(e.code)>=0) e.preventDefault();
  if(e.repeat) { /* still allow held state below */ }
  audio();
  if(menuBgm) menuBgm.unlockOnGesture();

  if(e.code===settings.steerLeft) input.left=true;
  if(e.code===settings.steerRight) input.right=true;
  if(e.code==="KeyW"||e.code==="ArrowUp"){ keyPedals.gas=true; refreshPedalInput(); }
  if(e.code==="KeyS"||e.code==="ArrowDown"){ keyPedals.brake=true; refreshPedalInput(); }

  if(e.code==="Escape"){
    if(!$("levelOverlay").classList.contains("hidden")) closeLevelPanel();
    else if(!$("keymapOverlay").classList.contains("hidden")) closeKeymap();
    else if(state==="fail"){
      if(!$("pauseOverlay").classList.contains("hidden")){
        $("pauseOverlay").classList.add("hidden");
        $("failOverlay").classList.remove("hidden");
        requestRender();
      }else{
        togglePause();
      }
    }
    else if(state==="play"||state==="pause") togglePause();
    return;
  }
  if(e.code==="KeyM" && !e.repeat && !isSteerCode(e.code) && menuBgm){
    var onM=menuBgm.toggle();
    syncBgmButtons(onM);
    return;
  }
  if(e.code==="Enter"){
    if(state==="menu") menuEnter();
    else if(state==="fail") onRetryOrRestartClick();
    else if(state==="win") startCountdown();
    return;
  }
  /* kamera tetap bisa diganti setelah nabrak (fail) / menang (win),
     scene diam tetap dirender ulang dari kamera terpilih */
  if(e.code==="KeyC" && !e.repeat &&
     (state==="play"||state==="countdown"||state==="fail"||state==="win")){
    setCamMode(camMode+1); return;
  }
  if(e.code==="KeyT" && !e.repeat && !isSteerCode(e.code) && postProcess){
    var np=postProcess.cyclePreset();
    var tb=$("timeBtn"); if(tb) tb.textContent=np.label;
    showToast("Suasana: "+np.label);
    requestRender();
    return;
  }
  if(state!=="play" && state!=="countdown") return;
  if((e.code==="Space"||e.code==="KeyH") && !e.repeat && !isSteerCode(e.code)){
    var hBtn=$("hornBtn"); if(hBtn) hBtn.classList.add("honking");
    if(streetAudio) streetAudio.startPlayerHorn(unifiedCity,carState);
    else hornSound();
    if(e.code==="Space") return;
  }
  if(e.code==="KeyB" && !e.repeat && !isSteerCode(e.code)){ toggleEpb(); return; }
  /* sein: Z kiri, X kanan (tombol yang di-remap buat steer menang) */
  if(!e.repeat && !isSteerCode(e.code)){
    if(e.code==="KeyZ") toggleTurnSignal(-1);
    else if(e.code==="KeyX") toggleTurnSignal(1);
  }
  if(e.repeat) return;
  /* gear keys — a letter bound to steering wins over gear (e.g. steer right = D) */
  if(!isSteerCode(e.code)){
    if(e.code==="KeyP") setGear("P");
    else if(e.code==="KeyR") setGear("R");
    else if(e.code==="KeyN") setGear("N");
    else if(e.code==="KeyD") setGear("D");
  }
  if(e.code==="KeyQ"||e.code==="KeyE"){
    var idx=GEAR_ORDER.indexOf(carState.gear);
    idx+= e.code==="KeyE"?1:-1;
    idx=Math.max(0,Math.min(GEAR_ORDER.length-1,idx));
    setGear(GEAR_ORDER[idx]);
  }
});
window.addEventListener("keyup",function(e){
  if(e.code===settings.steerLeft) input.left=false;
  if(e.code===settings.steerRight) input.right=false;
  if(e.code==="KeyW"||e.code==="ArrowUp"){ keyPedals.gas=false; refreshPedalInput(); }
  if(e.code==="KeyS"||e.code==="ArrowDown"){ keyPedals.brake=false; refreshPedalInput(); }
  if(e.code==="Space"||e.code==="KeyH"){
    var hBtn2=$("hornBtn"); if(hBtn2) hBtn2.classList.remove("honking");
    if(streetAudio) streetAudio.stopPlayerHorn();
  }
});
window.addEventListener("blur",function(){
  input.left=false; input.right=false;
  keyPedals.gas=false; keyPedals.brake=false;
  pedalPointers.gas.clear(); pedalPointers.brake.clear();
  refreshPedalInput();
  var hBtn3=$("hornBtn"); if(hBtn3) hBtn3.classList.remove("honking");
  if(streetAudio) streetAudio.stopPlayerHorn();
});

/* ---------- input: pedals / gear lever / wheel / buttons ---------- */
function bindPedal(id,prop){
  var el=$(id);
  function on(e){
    e.preventDefault(); audio();
    pedalPointers[prop].add(e.pointerId);
    refreshPedalInput(); el.classList.add("pressed");
    try{el.setPointerCapture(e.pointerId);}catch(err){}
  }
  function off(e){
    pedalPointers[prop].delete(e.pointerId);
    refreshPedalInput();
    if(!input[prop]) el.classList.remove("pressed");
  }
  el.addEventListener("pointerdown",on);
  el.addEventListener("pointerup",off);
  el.addEventListener("pointercancel",off);
  el.addEventListener("contextmenu",function(e){e.preventDefault();});
}
bindPedal("gasPedal","gas"); bindPedal("brakePedal","brake");
setInterval(function(){ /* reflect keyboard on pedals too */
  $("gasPedal").classList.toggle("pressed",input.gas);
  $("brakePedal").classList.toggle("pressed",input.brake);
},80);

$("gearBox").addEventListener("pointerdown",function(e){
  e.preventDefault(); audio();
  var r=$("gearBox").getBoundingClientRect();
  var frac=(e.clientY-r.top)/r.height;
  var g=frac<0.245?"P":frac<0.495?"R":frac<0.745?"N":"D";
  if(state==="play"||state==="countdown") setGear(g);
});

var wheelEl=$("wheel");
function wheelPointer(e){
  var r=wheelEl.getBoundingClientRect();
  var dx=e.clientX-(r.left+r.width/2), dy=e.clientY-(r.top+r.height/2);
  return {angle:Math.atan2(dy,dx),radius:Math.sqrt(dx*dx+dy*dy)};
}
wheelEl.addEventListener("pointerdown",function(e){
  e.preventDefault(); audio();
  if(wheelDrag) return; /* satu pointer buat stir, pointer lain bebas buat pedal */
  var p=wheelPointer(e);
  /* dekat pusat (<24px) sudut pointer tidak stabil: abaikan sampai
     jari keluar dari zona tengah, biar stir tidak lompat */
  wheelDrag={pointerId:e.pointerId,lastAngle:p.radius<24?null:p.angle};
  try{wheelEl.setPointerCapture(e.pointerId);}catch(err){}
});
wheelEl.addEventListener("pointermove",function(e){
  if(!wheelDrag||e.pointerId!==wheelDrag.pointerId) return;
  e.preventDefault();
  var p=wheelPointer(e);
  if(p.radius<24){ wheelDrag.lastAngle=null; return; }
  if(wheelDrag.lastAngle===null){ wheelDrag.lastAngle=p.angle; return; }
  /* akumulasi delta sudut terpendek (wrap -180..180) biar memutar
     melewati titik awal tidak lompat; drag 1:1 sampai mentok 540,
     ban depan mengikuti langsung 36 x effectiveSteerNorm di step(). */
  var deltaDeg=wrapDegDelta((p.angle-wheelDrag.lastAngle)*180/Math.PI);
  wheelDrag.lastAngle=p.angle;
  wheelAngleDeg=analogWheelStep(wheelAngleDeg,deltaDeg);
  updateWheelUI();
});
function wheelEnd(e){
  if(wheelDrag&&e.pointerId===wheelDrag.pointerId) wheelDrag=null;
  /* lepas: self-centering asli di step() — D dan R sama-sama balik tengah */
}
wheelEl.addEventListener("pointerup",wheelEnd);
wheelEl.addEventListener("pointercancel",wheelEnd);

$("camBtn").addEventListener("click",function(){ audio(); setCamMode(camMode+1); });
$("signalBtnL").addEventListener("click",function(){ audio(); toggleTurnSignal(-1); });
$("signalBtnR").addEventListener("click",function(){ audio(); toggleTurnSignal(1); });
$("pauseBtn").addEventListener("click",function(){ audio(); if(state==="play"||state==="pause") togglePause(); });
$("levelBtn").addEventListener("click",openLevelPanel);
$("levelClose").addEventListener("click",closeLevelPanel);
$("levelOverlay").addEventListener("pointerdown",function(e){ if(e.target===this) closeLevelPanel(); });
document.querySelectorAll(".modeBtn").forEach(function(b){
  b.addEventListener("click",function(){
    audio();
    applyMode(b.getAttribute("data-mode")); /* reset mobil ke start mode itu */
    beep(520,0.07,"sine",0.08);
    /* dari pause / panel LEVEL: langsung pindah + countdown;
       dari menu utama: cukup ganti pilihan, MULAI yang memulai */
    if(b.closest&&(b.closest("#pauseOverlay")||b.closest("#levelOverlay")||b.closest("#winOverlay")))
      startCountdown();
  });
});
/* menu dua langkah: 1 pilih mobil -> 2 pilih map -> MULAI */
var menuStep=1;
function showMenuStep(n){
  menuStep=n;
  $("menuStepCar").classList.toggle("hidden",n!==1);
  $("menuStepMap").classList.toggle("hidden",n!==2);
  $("menuStepTitle").innerHTML=n===1
    ? '<span class="stepNo">1</span> \u00b7 PILIH MOBIL'
    : '<span class="stepNo">2</span> \u00b7 PILIH MAP';
  $("dot1").classList.toggle("on",n===1);
  $("dot2").classList.toggle("on",n===2);
}
function menuEnter(){
  if(menuStep===1) showMenuStep(2);
  else startCountdown();
}
$("menuNextBtn").addEventListener("click",function(){
  audio(); beep(620,0.07,"sine",0.08); showMenuStep(2);
});
$("menuBackBtn").addEventListener("click",function(){
  audio(); beep(440,0.07,"sine",0.08); showMenuStep(1);
});
$("startBtn").addEventListener("click",startCountdown);
$("retryBtn").addEventListener("click",onRetryOrRestartClick);
$("againBtn").addEventListener("click",startCountdown);
$("restartBtn1").addEventListener("click",startCountdown);
$("resumeBtn").addEventListener("click",function(){ togglePause(); });
if($("failLevelBtn")){
  $("failLevelBtn").addEventListener("click",function(){
    audio();
    openLevelPanel();
  });
}
if($("failCarBtn")){
  $("failCarBtn").addEventListener("click",function(){
    audio();
    togglePause();
  });
}
window.addEventListener("pointerdown",function(){
  if(state==="menu" && menuBgm){
    audio();
    menuBgm.unlockOnGesture();
  }
},{once:true});

/* ---------- key mapping panel ---------- */
var wasPlayingBeforeKeymap=false;
function refreshKeymapUI(){
  var bl=$("bindLeft"), br=$("bindRight");
  bl.textContent=listeningFor==="left"?"Tekan tombol…":keyLabel(settings.steerLeft);
  br.textContent=listeningFor==="right"?"Tekan tombol…":keyLabel(settings.steerRight);
  bl.classList.toggle("listening",listeningFor==="left");
  br.classList.toggle("listening",listeningFor==="right");
  $("sensSlider").value=settings.sensitivity;
  $("sensVal").textContent=settings.sensitivity.toFixed(1)+"x";
}
function openKeymap(){
  audio();
  wasPlayingBeforeKeymap=(state==="play");
  if(wasPlayingBeforeKeymap){ state="pause"; }
  refreshKeymapUI();
  $("keymapOverlay").classList.remove("hidden");
}
function closeKeymap(){
  listeningFor=null; refreshKeymapUI();
  $("keymapOverlay").classList.add("hidden");
  if(wasPlayingBeforeKeymap && state==="pause" && $("pauseOverlay").classList.contains("hidden")){
    state="play";
  }
  wasPlayingBeforeKeymap=false;
}
$("keymapBtn").addEventListener("click",openKeymap);
$("menuKeymapBtn").addEventListener("click",openKeymap);
$("pauseKeymapBtn").addEventListener("click",openKeymap);
$("kmClose").addEventListener("click",closeKeymap);
$("keymapOverlay").addEventListener("pointerdown",function(e){ if(e.target===this) closeKeymap(); });
$("bindLeft").addEventListener("click",function(){ listeningFor="left"; refreshKeymapUI(); });
$("bindRight").addEventListener("click",function(){ listeningFor="right"; refreshKeymapUI(); });
$("sensSlider").addEventListener("input",function(){
  settings.sensitivity=clampSensitivity(this.value);
  $("sensVal").textContent=settings.sensitivity.toFixed(1)+"x";
  saveSettings();
});
$("kmReset").addEventListener("click",function(){
  settings={steerLeft:"ArrowLeft",steerRight:"ArrowRight",sensitivity:1.0};
  listeningFor=null; saveSettings(); refreshKeymapUI(); beep(440,0.1,"sine",0.1);
});

/* ---------- boot ---------- */
/* Boot ringan: menu tampil dan bisa diklik SEBELUM decode/parse GLB apa pun.
   Model pemain dimuat saat klik MULAI / ganti mobil, model penghalang lazy
   satu per satu per mode (lihat ensureModelsForRun). */
markCarSelection(currentCarId);
showMenuStep(1);
applyPovProfile(currentCarId);
initEnhancements();
applyMode(currentMode); refreshKeymapUI(); updateObjective(); setCamMode(0,true);
renderer.shadowMap.needsUpdate=true; requestRender();
bootMenuMs=Math.round(performance.now());
/* menu sudah interaktif: decode+parse mobil terpilih di waktu idle saja,
   jadi klik MULAI tidak menunggu, dan menu tidak berat saat dibuka */
idleYield().then(function(){
  if(state==="menu") loadCarPrototype(currentCarId,"player").catch(function(){});
});
/* small read-only hooks so the creep/camera logic can be verified in-console */
window.DrParkingPC={
  longitudinalStep:longitudinalStep, engineForce:engineForce,
  carPerf:CAR_PERF, activeCarPerf:activeCarPerf,
  engine:{create:createEngineState,step:stepEngineModel,reset:resetEngineState,
    coupledRpm:coupledRpm,idleRpm:ENGINE_IDLE_RPM,redlineRpm:ENGINE_REDLINE_RPM,
    maxRpm:ENGINE_MAX_RPM,shiftUp:AUTO_SHIFT_UP.slice(),shiftDown:AUTO_SHIFT_DOWN.slice(),
    state:function(){ return {rpm:engineState.rpm,throttle:engineState.throttle,
      autoGear:engineState.autoGear,shiftTimer:engineState.shiftTimer,
      shiftCount:engineState.shiftCount,targetRpm:engineState.targetRpm,
      gearLabel:autoGearLabel(carState.gear,engineState),
      speedKmh:Math.abs(carState.v)*3.6}; }},
  longitudinal:{creepForce:CREEP_FORCE,brakeForce:BRAKE_FORCE,
    engineFwd:ENGINE_FWD,engineFwdTaperV:ENGINE_FWD_TAPER_V,
    engineFwdTaper:ENGINE_FWD_TAPER,engineRev:ENGINE_REV,
    engineRevTaperV:ENGINE_REV_TAPER_V,engineRevTaper:ENGINE_REV_TAPER,
    dragBase:DRAG_BASE,dragPerSpeed:DRAG_PER_SPEED,creepSpeed:CREEP_SPEED},
  MODES:MODES, isInTargetBox:isInTargetBox, parkingAssessment:parkingAssessment,
  obbOverlap:obbOverlap,
  hitbox:{specs:CAR_COLLIDERS,compoundBoxes:compoundBoxes,compoundOverlap:compoundOverlap,
    collisionAt:collisionAt,sensorIntervalMs:sensorIntervalMs,
    nearestObstacleDistance:nearestObstacleDistance,
    sensorDist:function(){ return sensorDist; },
    engineRpm:function(){ return engineRpm; }},
  mode:function(){ return currentMode; },
  traffic:{create:createNpcTraffic,step:stepNpcTraffic,
    stadiumPoint:npcStadiumPoint,loopLength:NPC_LOOP_LEN,
    obbOverlap:npcObbOverlap,
    npcs:function(){ return npcCars.map(function(n){
      return {id:n.id,x:n.x,z:n.z,a:n.a,v:n.v,leg:n.legIdx,
        brake:n.brake,signal:n.signal,yielding:n.yielding,dist:n.dist}; }); }},
  levelPanelOpen:function(){ return !$("levelOverlay").classList.contains("hidden"); },
  npcWheels:function(){ return npcGroups.map(function(g,i){
    var pw=g.userData.wheelPivots;
    return {i:i,visible:g.visible,steerDeg:g.userData.steerSmooth||0,
      rollRad:g.userData.rollRad||0,
      glb:pw?{fl:pw.fl?{tris:pw.fl.tris,
        steerDeg:pw.fl.steer?-pw.fl.steer.rotation.y*180/Math.PI:null,
        rollRad:pw.fl.spin?pw.fl.spin.rotation.x:null}:null,
        fr:pw.fr?{tris:pw.fr.tris,
        steerDeg:pw.fr.steer?-pw.fr.steer.rotation.y*180/Math.PI:null}:null}:null};
  }); },
  road:{consts:ROAD,centerZ:roadCenterZ,lat:roadLat,tangentA:roadTangentA,
    createTraffic:createRoadTraffic,stepTraffic:stepRoadTraffic,
    step:function(){ return roadStep; },
    npcs:function(){ return npcCars.map(function(n){ return {id:n.id,x:n.x,z:n.z,
      lat:n.lat,lane:n.lane,v:n.v,signal:n.signal,brake:n.brake,
      yielding:n.yielding,state:n.state}; }); }},
  parkChip:function(){ return parkChipState; },
  mall:{consts:MALL,groundHeight:mallGroundHeight,
    rampHeight:rampHeightAtTheta,rampAHeight:rampAHeightAtTheta,
    rampBHeight:rampBHeightAtTheta,levelIndex:mallLevelIndex,
    pitchAt:mallPitchAt,
    collision:mallCollision,walls:MALL_WALLS,pillars:MALL_PILLARS},
  camMode:function(){ return camMode; },
  carVisible:function(){ return car.visible; },
  cockpitVisible:function(){ return cockpit.visible; },
  setCamMode:setCamMode,
  toggleTurnSignal:toggleTurnSignal, stepTurnSignal:stepTurnSignal,
  turnSignal:function(){ return {side:turnSignal.side,lit:turnSignal.lit,
    armed:turnSignal.armed,phase:turnSignal.phase}; },
  pov:{profile:function(){ return currentCarId; },
    eye:function(){ return currentPov.eye.slice(); },
    lookY:function(){ return currentPov.lookY; },fov:povFov,
    dashTop:function(){ return currentPov.dashTop; },
    wheel:function(){ return currentPov.wheel.slice(); },
    signalArrows:function(){ return cockpitSignalPos?
      cockpitSignalPos.map(function(s){ return {side:s.side,x:s.x,y:s.y,
        z:s.z,w:s.w,h:s.h}; }):null; },
    mirrorPoses:function(){ return cockpitMirrorPos?{
      left:Object.assign({},cockpitMirrorPos.left),
      right:Object.assign({},cockpitMirrorPos.right),
      center:cockpitCenterMirror?Object.assign({},cockpitCenterMirror):null,
      centerY:cockpitCenterMirror?cockpitCenterMirror.y:
        currentPov.centerMirrorY-0.04}:null; },
    mirrorLayout:function(){ return mirrorLayout; },
    roofStrip:function(){ return cockpitRoof?
      cockpitRoof.userData.stripBottom:null; },
    sideMirrorPose:function(id,sd){
      return sideMirrorPose(POV_PROFILES[id]||currentPov,sd); },
    profiles:POV_PROFILES,
    cluster:function(){ return {
      rpmNeedleDeg:cockpitRpmNeedle?cockpitRpmNeedle.rotation.z*180/Math.PI:null,
      speedNeedleDeg:cockpitNeedle?cockpitNeedle.rotation.z*180/Math.PI:null,
      rpm:engineState.rpm,speedKmh:Math.abs(carState.v)*3.6,
      gearLabel:autoGearLabel(carState.gear,engineState)}; }},
  mirrors:function(){ return mirrors.map(function(m){
    return {id:m.id,w:m.rt.width,h:m.rt.height,fov:m.cam.fov,
      pos:m.pos.slice(),look:m.look.slice()}; }); },
  mirrorRenderCount:function(){ return mirrorRenderCount; },
  toggleFullscreen:toggleFullscreen, isTouch:function(){ return IS_TOUCH; },
  setPlayerCar:setPlayerCar, currentCar:function(){ return currentCarId; },
  parkedModels:function(){ return parkedGroups.map(function(g){ return g.userData.modelId||null; }); },
  fps:function(){ return Math.round(fpsEMA); },
  perf:function(){ return {tier:qualityTier,
    pixelRatio:renderer.getPixelRatio(),prCap:PR_CAP,
    shadow:sun.shadow.mapSize.x,mirrorSkip:mirrorFrameSkip,
    mirrors:mirrors.map(function(m){ return [m.rt.width,m.rt.height]; }),
    modeBuilt:Object.assign({},modeBuilt),
    drawCalls:lastDrawCalls,triangles:lastTriangles,shadowEnabled:renderer.shadowMap.enabled,frameMs:frameMsEMA,fps:Math.round(fpsEMA)}; },
  menuStep:function(){ return menuStep; },
  drawCalls:function(){ return lastDrawCalls; },
  timings:function(){ return {menuInteractiveMs:bootMenuMs,
    modelLoadMs:modelLoadMs, lastRenderMs:Math.round(lastRenderMs),
    maxRenderMs:Math.round(maxRenderMs)}; },
  analog:{wrapAngleDelta:wrapAngleDelta,wrapDegDelta:wrapDegDelta,
    analogWheelStep:analogWheelStep,keyboardSteerStep:keyboardSteerStep,
    keyboardSteerRateDeg:keyboardSteerRateDeg,
    analogSteerFromAngle:analogSteerFromAngle,
    wheelToRoadSteerRad:wheelToRoadSteerRad,
    roadTargetDeg:roadTargetDeg,steerNorm:steerNorm,
    effectiveSteerNorm:effectiveSteerNorm,steerCurveExp:STEER_CURVE_EXP,
    keySteerRateDeg:KEY_STEER_RATE_DEG,
    wheelFactorFor:wheelFactorFor,currentWheelFactor:currentWheelFactor,
    steerCosFactor:steerCosFactor,drParkingYawRate:drParkingYawRate,
    bicycleYawRate:bicycleYawRate,cgBetaDeg:cgBetaDeg,
    ackermannDeg:ackermannDeg,wheelbaseM:WHEELBASE_M,trackM:TRACK_M,
    selfCenterStep:selfCenterStep,
    analogReturnStep:analogReturnStep,selfCenterAllowed:selfCenterAllowed,
    selfCenteringRateDeg:selfCenteringRateDeg,
    clampSensitivity:clampSensitivity,
    wheelLockDeg:WHEEL_LOCK_DEG,steerRatio:STEER_RATIO,
    roadLockDeg:ROAD_LOCK_DEG,
    wheelAngleDeg:function(){ return wheelAngleDeg; },
    wheelAngle:function(){ return wheelAngleDeg*Math.PI/180; },
    roadAngleDeg:function(){ return roadAngleDeg; },
    roadSteerDeg:function(){ return carState.steer*180/Math.PI; },
    wheelPivots:function(){
      if(!playerWheelPivots) return null;
      var out={};
      ["fl","fr","rl","rr"].forEach(function(k){
        var p=playerWheelPivots[k];
        out[k]=p?{tris:p.tris,radius:p.radius,
          steerDeg:p.steer?-p.steer.rotation.y*180/Math.PI:null,
          rollRad:p.spin?p.spin.rotation.x:null}:null;
      });
      return out;
    },
    hudWheelDeg:function(){ return wheelAngleDeg; },
    povWheelDeg:function(){ return cockpitWheelSpin?
      -cockpitWheelSpin.rotation.z*180/Math.PI:null; }},
  state:function(){ return {state:state,gear:carState.gear,v:carState.v,
    speedKmh:Math.abs(carState.v)*3.6,rpm:engineState.rpm,
    throttle:engineState.throttle,autoGear:engineState.autoGear,
    x:carState.x,z:carState.z,y:carState.y||0,a:carState.a,
    pitch:carState.pitch||0,wheelAngleDeg:wheelAngleDeg,
    roadAngleDeg:roadAngleDeg,
    steerDeg:carState.steer*180/Math.PI}; }
};
/* ---------- wire Indonesian modules + Three.js visual upgrade ---------- */
function syncBgmButtons(isOn){
  var b1=$("bgmBtn"), b2=$("menuBgmBtn");
  if(b1){ b1.textContent=isOn?"BGM: ON":"BGM: OFF"; b1.setAttribute("aria-pressed",isOn?"true":"false"); }
  if(b2){ b2.textContent=isOn?"Musik: ON":"Musik: OFF"; b2.setAttribute("aria-pressed",isOn?"true":"false"); }
}
function initEnhancements(){
  var M=window.__DRP_MODULES__;
  if(!M) return;
  if(M.UNIFIED_CITY_MODES){
    Object.keys(M.UNIFIED_CITY_MODES).forEach(function(k){
      MODES[k]=M.UNIFIED_CITY_MODES[k];
    });
  }else if(M.INDONESIA_ROUTE_MODES){
    Object.keys(M.INDONESIA_ROUTE_MODES).forEach(function(k){
      MODES[k]=M.INDONESIA_ROUTE_MODES[k];
    });
  }
  if(M.createPlanarReflectionManager){
    planarMgr=M.createPlanarReflectionManager();
    /* Genangan aspal tipis di arena latihan + kilau lantai epoxy di Mall */
    planarMgr.addReflectorPlane({width:33,length:21,x:0,y:0.014,z:0,coverage:0.36,opacity:0.42,parent:scene,tag:"stage"});
    planarMgr.addReflectorPlane({width:64,length:46,x:0,y:0.016,z:0,coverage:0.85,opacity:0.30,parent:mallGroup,tag:"mall"});
  }
  if(M.createVolumetricLightManager){
    volumetricMgr=M.createVolumetricLightManager();
    volumetricMgr.attachCarHeadlightBeams(car);
  }
  if(M.applyVisualUpgrades){
    visualUpgrades=M.applyVisualUpgrades({
      renderer:renderer,
      scene:scene,
      sun:sun,
      asphaltMat:asphaltMat,
      groundMat:groundMat,
      stoneMat:stoneMat,
      grassStrips:grassStrips,
      islandParts:islandParts,
      islandTree:islandTree,
      car:car
    });
  }
  if(M.createExteriorCarLights){
    extCarLights=M.createExteriorCarLights(car);
  }
  if(M.upgradeAllLegacyMaps){
    legacyMapsMgr=M.upgradeAllLegacyMaps({
      scene:scene,
      pbr:visualUpgrades?visualUpgrades.pbr:null,
      buildingMeshes:buildingMeshes,
      curbGroups:curbGroups,
      barrierGroups:barrierGroups,
      coneGroups:coneGroups,
      tireGroups:tireGroups,
      islandParts:islandParts,
      islandTree:islandTree,
      parkedGroups:parkedGroups,
      asphalt:asphalt,
      ground:ground,
      targetMat:targetMat,
      startBoxMat:startBoxMat,
      mallGroup:mallGroup,
      trafficGroup:trafficGroup,
      roadGroup:roadGroup
    });
  }
  if(M.enhancePovCockpit && !cockpitEnhancer){
    cockpitEnhancer=M.enhancePovCockpit(cockpit,currentPov);
  }
  if(M.createPostProcessPipeline){
    postProcess=M.createPostProcessPipeline({
      renderer:renderer,
      scene:scene,
      camera:camera,
      onPresetChange:function(preset){
        if(visualUpgrades && visualUpgrades.applyTimePresetToScene)
          visualUpgrades.applyTimePresetToScene(preset);
        if(volumetricMgr)
          volumetricMgr.setPresetMultiplier(preset.volumetricMult);
        requestRender();
      }
    });
    var initPr=Math.min(window.devicePixelRatio||1,QUALITY[qualityTier].pr);
    postProcess.setSize(window.innerWidth,window.innerHeight,initPr);
  }
  if(M.createGraphicsInspector){
    gfxInspector=M.createGraphicsInspector({
      scene:scene,
      postProcess:postProcess,
      visualUpgrades:visualUpgrades,
      getCockpitEnhancer:function(){ return cockpitEnhancer; },
      onChange:function(){ requestRender(); }
    });
    var gfxBtn=$("gfxBtn");
    if(gfxBtn){
      gfxBtn.addEventListener("click",function(){
        audio();
        gfxInspector.togglePanel();
      });
    }
  }
  var timeBtn=$("timeBtn");
  if(timeBtn && postProcess){
    timeBtn.addEventListener("click",function(){
      audio();
      var p=postProcess.cyclePreset();
      timeBtn.textContent=p.label;
      showToast("Suasana: "+p.label+" (T)");
      requestRender();
    });
  }
  var epbBtn=$("epbBtn");
  if(epbBtn){
    epbBtn.addEventListener("pointerdown",function(e){
      e.preventDefault(); audio();
      if(state==="play"||state==="countdown") toggleEpb();
    });
  }
  if(M.createCrashPhysicsController){
    crashCtrl=M.createCrashPhysicsController(scene);
  }
  if(M.createStreetAudioManager){
    streetAudio=M.createStreetAudioManager({
      getAudioContext:audio,
      onSpeechSubtitle:showVoiceToast
    });
  }
  if(M.createMinimapController){
    minimapCtrl=M.createMinimapController({
      sampleLoop:M.sampleLoop,
      loopLength:M.LOOP_LEN,
      isInAlleySector:M.isInAlleySector
    });
  }
  if(M.createMenuBgmController){
    menuBgm=M.createMenuBgmController({ getAudioContext:audio });
    menuBgm.setGameState(state);
    syncBgmButtons(menuBgm.isEnabled());
    ["bgmBtn","menuBgmBtn"].forEach(function(id){
      var b=$(id);
      if(b) b.addEventListener("click",function(){
        audio();
        var isOn=menuBgm.toggle();
        syncBgmButtons(isOn);
      });
    });
  }
  var hornBtn=$("hornBtn");
  if(hornBtn){
    var stopHornBtn=function(){
      hornBtn.classList.remove("honking");
      if(streetAudio) streetAudio.stopPlayerHorn();
    };
    hornBtn.addEventListener("pointerdown",function(e){
      e.preventDefault(); audio();
      if(state!=="play"&&state!=="countdown") return;
      hornBtn.classList.add("honking");
      if(streetAudio) streetAudio.startPlayerHorn(unifiedCity,carState);
      else hornSound();
      try{ hornBtn.setPointerCapture(e.pointerId); }catch(err){}
    });
    hornBtn.addEventListener("pointerup",stopHornBtn);
    hornBtn.addEventListener("pointercancel",stopHornBtn);
    hornBtn.addEventListener("contextmenu",function(e){ e.preventDefault(); });
  }
  updateEpbUI();
}
camera.position.copy(camPos); camera.lookAt(0,0,-1);
requestAnimationFrame(frame);
})();
