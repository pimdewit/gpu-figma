(function(){const n=document.createElement("link").relList;if(n&&n.supports&&n.supports("modulepreload"))return;for(const e of document.querySelectorAll('link[rel="modulepreload"]'))c(e);new MutationObserver(e=>{for(const o of e)if(o.type==="childList")for(const a of o.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&c(a)}).observe(document,{childList:!0,subtree:!0});function s(e){const o={};return e.integrity&&(o.integrity=e.integrity),e.referrerPolicy&&(o.referrerPolicy=e.referrerPolicy),e.crossOrigin==="use-credentials"?o.credentials="include":e.crossOrigin==="anonymous"?o.credentials="omit":o.credentials="same-origin",o}function c(e){if(e.ep)return;e.ep=!0;const o=s(e);fetch(e.href,o)}})();const K=8,ne=K*4,Me=`
struct Camera { tx: f32, ty: f32, sx: f32, sy: f32 };
@group(0) @binding(0) var<uniform> cam: Camera;

struct Inst { cx: f32, cy: f32, hw: f32, hh: f32, angle: f32, frame: f32, alpha: f32, pad: f32 };
@group(0) @binding(1) var<storage, read> insts: array<Inst>;

struct Sheet { cols: f32, rows: f32, p0: f32, p1: f32 };
@group(0) @binding(2) var<uniform> sheet: Sheet;
@group(0) @binding(3) var tex: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) alpha: f32 };

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  // uv per corner: top of the sprite (y=+1) maps to v=0 (top of the frame).
  var uvs = array<vec2f, 6>(
    vec2f(0.0, 1.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0),
    vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(1.0, 0.0)
  );
  let inst = insts[ii];
  let c = corners[vi];
  let ca = cos(inst.angle);
  let sa = sin(inst.angle);
  let lx = c.x * inst.hw;
  let ly = c.y * inst.hh;
  let rx = lx * ca - ly * sa;
  let ry = lx * sa + ly * ca;
  let world = vec2f(inst.cx + rx, inst.cy + ry);
  let ndc = vec2f((world.x - cam.tx) * cam.sx, (world.y - cam.ty) * cam.sy);

  let f = floor(inst.frame);
  let col = f - floor(f / sheet.cols) * sheet.cols;
  let row = floor(f / sheet.cols);
  let uv = (uvs[vi] + vec2f(col, row)) / vec2f(sheet.cols, sheet.rows);

  var out: VOut;
  out.pos = vec4f(ndc, 0.0, 1.0);
  out.uv = uv;
  out.alpha = inst.alpha;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let t = textureSample(tex, samp, in.uv);
  let a = t.a * in.alpha;
  if (a < 0.01) { discard; }
  return vec4f(t.rgb * a, a); // premultiplied
}
`;async function Be(r,n,s){if(!navigator.gpu)throw new Error("WebGPU not available.");const c=await navigator.gpu.requestAdapter();if(!c)throw new Error("No WebGPU adapter.");const e=await c.requestDevice(),o=r.getContext("webgpu");if(!o)throw new Error("No WebGPU canvas context.");const a=navigator.gpu.getPreferredCanvasFormat();o.configure({device:e,format:a,alphaMode:"opaque"});const l=e.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),i=e.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});e.queue.writeBuffer(i,0,new Float32Array([s.cols,s.rows,0,0]));const p=e.createBuffer({size:n*ne,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),x=e.createTexture({size:[s.width,s.height],format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});e.queue.copyExternalImageToTexture({source:s.source},{texture:x},[s.width,s.height]);const B=e.createSampler({magFilter:"nearest",minFilter:"nearest"}),P=e.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},{binding:2,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform"}},{binding:3,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:"float"}},{binding:4,visibility:GPUShaderStage.FRAGMENT,sampler:{type:"non-filtering"}}]}),E=e.createBindGroup({layout:P,entries:[{binding:0,resource:{buffer:l}},{binding:1,resource:{buffer:p}},{binding:2,resource:{buffer:i}},{binding:3,resource:x.createView()},{binding:4,resource:B}]}),k=e.createShaderModule({code:Me}),f=e.createRenderPipeline({layout:e.createPipelineLayout({bindGroupLayouts:[P]}),vertex:{module:k,entryPoint:"vs"},fragment:{module:k,entryPoint:"fs",targets:[{format:a,blend:{color:{srcFactor:"one",dstFactor:"one-minus-src-alpha"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha"}}}]},primitive:{topology:"triangle-list",cullMode:"none"}}),h=new Float32Array(4);return{device:e,capacity:n,resize(){const u=Math.min(window.devicePixelRatio||1,2),w=Math.max(1,Math.round(r.clientWidth*u)),A=Math.max(1,Math.round(r.clientHeight*u));return(r.width!==w||r.height!==A)&&(r.width=w,r.height=A),{width:w,height:A}},writeCamera(u,w,A,T){h[0]=u,h[1]=w,h[2]=A,h[3]=T,e.queue.writeBuffer(l,0,h.buffer)},writeInstances(u,w){e.queue.writeBuffer(p,w*ne,u.buffer,u.byteOffset,u.byteLength)},frame(u,w){const A=e.createCommandEncoder(),T=A.beginRenderPass({colorAttachments:[{view:o.getCurrentTexture().createView(),clearValue:w,loadOp:"clear",storeOp:"store"}]});u>0&&(T.setPipeline(f),T.setBindGroup(0,E),T.draw(6,u)),T.end(),e.queue.submit([A.finish()])}}}function Pe(r){return new Worker("/assets/sim.worker-aIv4tTz3.js",{type:"module",name:r?.name})}const oe="./sprites.png",ae={x:1,y:461,w:52,h:51},se={x:1,y:724,w:32,h:11},ie={x:1,y:406,w:53,h:53},ce={x:1,y:737,w:31,h:11},le={x:1,y:750,w:29,h:20},fe=[[0,0,0],[1.2,-.8,.045],[-.9,.7,-.03],[.5,1.1,.06],[-1.3,-.4,-.055],[.8,.9,.025],[-.6,-1.2,-.04],[1,.3,.05]];function L(r,n,s,c,e,o,a,l,i,p){const[x,B,P]=fe[i%fe.length],E=a*(s.h/s.w);r.save(),r.translate(c+o*.5+x*p,e+o*l+B*p),r.rotate(P),r.drawImage(n,s.x,s.y,s.w,s.h,-a/2,-E/2,a,E),r.restore()}function de(r,n,s,c){r.save(),r.translate(0,n*2+s),r.scale(1,-1),c(),r.restore()}async function ke(r=8,n=64){const s=await fetch(oe);if(!s.ok)throw new Error(`Atlas fetch failed: ${s.status} ${oe}`);const c=await createImageBitmap(await s.blob()),e=document.createElement("canvas");e.width=n*r,e.height=n*2;const o=e.getContext("2d");if(!o)throw new Error("2d context unavailable for sprite sheet.");o.imageSmoothingEnabled=!1;for(let a=0;a<r;a++){const l=a*n;de(o,0,n,()=>{const p=n*.8,x=p/ae.w;L(o,c,ae,l,0,n,p,.5,a+1,1.2),L(o,c,se,l,0,n,se.w*x,.44,a+4,1)});const i=n;de(o,i,n,()=>{const p=n*.88,x=p/ie.w;L(o,c,ie,l,i,n,p,.5,a,1.2),L(o,c,ce,l,i,n,ce.w*x,.42,a+3,1),L(o,c,le,l,i,n,le.w*x,.66,a+5,1)})}return{source:e,width:e.width,height:e.height,cols:r,rows:2}}const y=5e4,D=8,ye=2,Te=20,ue=32,pe=800,Ue=7e3,_=1/60,me=330,C=40,b=300,j=C*b,F=b*b,he={cols:b,rows:b,cellSize:C,sepR2:1600,auraR:90,auraFade:70,despawn:j*.5-C,ringR:2e3,chase:150,sep:4096,damp:.92,maxSpeed:80,maxScan:512,spriteHalf:Te,animFps:ye,frames:D},we=0,R=1,ge=Math.max(1,Math.min(8,(navigator.hardwareConcurrency||4)-1));async function Ce(){if(!crossOriginIsolated)throw new Error("Not cross-origin isolated (need COOP/COEP).");const r=document.getElementById("stage");if(!r)throw new Error("Missing #stage canvas.");const n=new Float32Array(new SharedArrayBuffer(y*4)),s=new Float32Array(new SharedArrayBuffer(y*4)),c=new Float32Array(new SharedArrayBuffer(y*4)),e=new Float32Array(new SharedArrayBuffer(y*4)),o=new Float32Array(new SharedArrayBuffer(y*4)),a=new Float32Array(new SharedArrayBuffer((y+1)*K*4)),l=new Int32Array(new SharedArrayBuffer(8)),i=new Float32Array(new SharedArrayBuffer(24)),p=new Int32Array(new SharedArrayBuffer((F+1)*4)),x=new Int32Array(new SharedArrayBuffer(y*4)),B=new Int32Array(F),P=new Int32Array(F);let E=12648430;const k=()=>{E=E+1831565813>>>0;let t=E;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296};for(let t=0;t<y;t++){const m=k()*Math.PI*2,g=Math.sqrt(k())*he.ringR;n[t]=Math.cos(m)*g,s[t]=Math.sin(m)*g,o[t]=k()*4}const f=await ke(D,64),h=await Be(r,y+1,f);let u=[],w=0;function A(t){for(const g of u)g.terminate();u=[],Atomics.store(l,R,0);const m=Math.ceil(y/t);for(let g=0;g<t;g++){const d=new Pe;d.postMessage({type:"init",pxBuf:n.buffer,pyBuf:s.buffer,vxBuf:c.buffer,vyBuf:e.buffer,animBuf:o.buffer,instBuf:a.buffer,ctrlBuf:l.buffer,paramsBuf:i.buffer,cellStartBuf:p.buffer,itemsBuf:x.buffer,start:g*m,end:Math.min(y,g*m+m),...he}),u.push(d)}w=t}async function T(){Atomics.store(l,R,0),Atomics.add(l,we,1),Atomics.notify(l,we);let t=Atomics.load(l,R);for(;t<w;){const m=Atomics.waitAsync(l,R,t);m.async&&await m.value,t=Atomics.load(l,R)}}const M=new Set;window.addEventListener("keydown",t=>M.add(t.key.toLowerCase())),window.addEventListener("keyup",t=>M.delete(t.key.toLowerCase()));let I=0,O=0,W=pe;window.addEventListener("wheel",t=>{t.preventDefault(),W=Math.min(Ue,Math.max(pe,W*Math.exp(t.deltaY*.0012)))},{passive:!1});let G=ge;const J=Fe(ge,t=>{G=t});A(G),J.setWorkers(G);let H=16.7,q=1,V=1,Y=1,Q=performance.now(),Z=0,$=0;const be={r:.05,g:.06,b:.08,a:1};function xe(t,m){B.fill(0);for(let d=0;d<y;d++){let v=(n[d]-t)/C|0,S=(s[d]-m)/C|0;v<0?v=0:v>=b&&(v=b-1),S<0?S=0:S>=b&&(S=b-1),B[S*b+v]++}let g=0;for(let d=0;d<F;d++)p[d]=g,g+=B[d];p[F]=g,P.set(p.subarray(0,F));for(let d=0;d<y;d++){let v=(n[d]-t)/C|0,S=(s[d]-m)/C|0;v<0?v=0:v>=b&&(v=b-1),S<0?S=0:S>=b&&(S=b-1);const X=S*b+v;x[P[X]++]=d}}async function ee(){G!==w&&A(G);let t=0,m=0;if((M.has("w")||M.has("arrowup"))&&(m-=1),(M.has("s")||M.has("arrowdown"))&&(m+=1),(M.has("a")||M.has("arrowleft"))&&(t-=1),(M.has("d")||M.has("arrowright"))&&(t+=1),t!==0||m!==0){const re=1/Math.hypot(t,m);I+=t*re*me*_,O+=m*re*me*_}$+=_;const g=I-j/2,d=O-j/2;i[0]=I,i[1]=O,i[2]=_,i[3]=$,i[4]=g,i[5]=d;const v=performance.now();xe(g,d);const S=performance.now()-v,X=performance.now();await T();const ve=performance.now()-X,Se=performance.now(),U=y*K;a[U]=I,a[U+1]=O,a[U+2]=ue,a[U+3]=ue,a[U+4]=0,a[U+5]=D+Math.floor($*ye)%D,a[U+6]=1;const z=h.resize(),te=z.height/W;h.writeCamera(I,O,2*te/z.width,-(2*te)/z.height),h.writeInstances(a,0),h.frame(y+1,be);const Ae=performance.now()-Se,N=performance.now(),Ee=N-Q;Q=N,H+=(Ee-H)*.1,q+=(S-q)*.1,V+=(ve-V)*.1,Y+=(Ae-Y)*.1,N-Z>200&&(Z=N,J.setStats({fps:1e3/H,gridMs:q,simMs:V,drawMs:Y,enemies:y,workers:w})),requestAnimationFrame(()=>{ee()})}requestAnimationFrame(()=>{ee()})}function Fe(r,n){const s=document.createElement("style");s.textContent=`
    .horde-panel { position: fixed; top: 16px; left: 16px; z-index: 10;
      background: rgba(16,18,24,0.82); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px; padding: 14px 18px; min-inline-size: 230px; color: #e8e6f0;
      font: 14px/1.5 ui-monospace, Menlo, monospace; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
      user-select: none; backdrop-filter: blur(8px); }
    .horde-panel h1 { margin: 0 0 10px; font-size: 14px; letter-spacing: 0.04em; color: #c084fc; }
    .horde-grid { display: grid; grid-template-columns: max-content 1fr; column-gap: 20px;
      row-gap: 5px; font-variant-numeric: tabular-nums; }
    .horde-grid .k { color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; align-self: center; }
    .horde-grid .v { text-align: end; font-weight: 500; }
    .horde-grid .big { font-size: 22px; font-weight: 700; }
    .horde-grid .sim { color: #34d399; }
    .horde-grid .ser { color: #fbbf24; }
    .horde-workers { display: flex; gap: 6px; margin-block-start: 12px; }
    .horde-workers button { flex: 1; padding: 6px 0; border-radius: 8px; cursor: pointer;
      border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05);
      color: #e8e6f0; font: inherit; font-size: 13px; }
    .horde-workers button.on { background: rgba(192,132,252,0.22); border-color: rgba(192,132,252,0.6); color: #c084fc; }
    .horde-hint { margin-block-start: 8px; font-size: 11px; color: #8a8794; }
  `,document.head.appendChild(s);const c=document.createElement("aside");c.className="horde-panel",c.innerHTML=`
    <h1>Horde · SoA + workers</h1>
    <div class="horde-grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k ser">grid · serial</span><span class="v ser" data-grid>—</span>
      <span class="k sim">sim · parallel</span><span class="v sim" data-sim>—</span>
      <span class="k">draw</span><span class="v" data-draw>—</span>
      <span class="k">enemies</span><span class="v" data-enemies>—</span>
      <span class="k">workers</span><span class="v" data-workers>—</span>
    </div>
    <div class="horde-workers" data-btns></div>
    <div class="horde-hint">WASD / arrows · sim should fall with workers; grid won't</div>`,document.body.appendChild(c);const e=c.querySelector("[data-btns]"),o=[1,2,4,8].filter(f=>f<=r);o.includes(r)||o.push(r);const a=new Map;for(const f of o){const h=document.createElement("button");h.textContent=String(f),h.addEventListener("click",()=>{n(f);for(const[u,w]of a)w.classList.toggle("on",u===f)}),e.appendChild(h),a.set(f,h)}const l=new Intl.NumberFormat("en-US"),i=f=>c.querySelector(f),p=i("[data-fps]"),x=i("[data-grid]"),B=i("[data-sim]"),P=i("[data-draw]"),E=i("[data-enemies]"),k=i("[data-workers]");return{setWorkers(f){for(const[h,u]of a)u.classList.toggle("on",h===f)},setStats(f){p.textContent=f.fps.toFixed(0),x.textContent=`${f.gridMs.toFixed(2)} ms`,B.textContent=`${f.simMs.toFixed(2)} ms`,P.textContent=`${f.drawMs.toFixed(2)} ms`,E.textContent=l.format(f.enemies),k.textContent=String(f.workers)}}}Ce().catch(r=>{const n=document.createElement("pre");n.style.cssText="color:#f88;padding:2rem;font:14px ui-monospace,monospace",n.textContent=`Boot failed:

${r instanceof Error?r.message:String(r)}`,document.body.appendChild(n)});
