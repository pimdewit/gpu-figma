(function(){const c=document.createElement("link").relList;if(c&&c.supports&&c.supports("modulepreload"))return;for(const o of document.querySelectorAll('link[rel="modulepreload"]'))e(o);new MutationObserver(o=>{for(const n of o)if(n.type==="childList")for(const a of n.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&e(a)}).observe(document,{childList:!0,subtree:!0});function u(o){const n={};return o.integrity&&(n.integrity=o.integrity),o.referrerPolicy&&(n.referrerPolicy=o.referrerPolicy),o.crossOrigin==="use-credentials"?n.credentials="include":o.crossOrigin==="anonymous"?n.credentials="omit":n.credentials="same-origin",n}function e(o){if(o.ep)return;o.ep=!0;const n=u(o);fetch(o.href,n)}})();const E=8,V=E*4,$=`
struct Camera { tx: f32, ty: f32, sx: f32, sy: f32 };
@group(0) @binding(0) var<uniform> cam: Camera;

struct Inst { cx: f32, cy: f32, hw: f32, hh: f32, r: f32, g: f32, b: f32, a: f32 };
@group(0) @binding(1) var<storage, read> insts: array<Inst>;

struct VOut { @builtin(position) pos: vec4f, @location(0) color: vec4f };

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  let inst = insts[ii];
  let c = corners[vi];
  let world = vec2f(inst.cx + c.x * inst.hw, inst.cy + c.y * inst.hh);
  let ndc = vec2f((world.x - cam.tx) * cam.sx, (world.y - cam.ty) * cam.sy);
  var out: VOut;
  out.pos = vec4f(ndc, 0.0, 1.0);
  out.color = vec4f(inst.r, inst.g, inst.b, inst.a);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // Premultiplied — matches the one/one-minus-src-alpha blend below.
  return vec4f(in.color.rgb * in.color.a, in.color.a);
}
`;async function j(r,c){if(!navigator.gpu)throw new Error("WebGPU not available (navigator.gpu undefined).");const u=await navigator.gpu.requestAdapter();if(!u)throw new Error("No WebGPU adapter.");const e=await u.requestDevice(),o=r.getContext("webgpu");if(!o)throw new Error("Failed to get a WebGPU canvas context.");const n=navigator.gpu.getPreferredCanvasFormat();o.configure({device:e,format:n,alphaMode:"opaque"});const a=e.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:"bench-camera"}),w=e.createBuffer({size:c*V,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,label:"bench-instances"}),v=e.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}}]}),y=e.createBindGroup({layout:v,entries:[{binding:0,resource:{buffer:a}},{binding:1,resource:{buffer:w}}]}),p=e.createShaderModule({code:$}),A=e.createRenderPipeline({layout:e.createPipelineLayout({bindGroupLayouts:[v]}),vertex:{module:p,entryPoint:"vs"},fragment:{module:p,entryPoint:"fs",targets:[{format:n,blend:{color:{srcFactor:"one",dstFactor:"one-minus-src-alpha"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha"}}}]},primitive:{topology:"triangle-list",cullMode:"none"}}),s=new Float32Array(4);return{device:e,capacity:c,resize(){const i=Math.min(window.devicePixelRatio||1,2),d=Math.max(1,Math.round(r.clientWidth*i)),m=Math.max(1,Math.round(r.clientHeight*i));return(r.width!==d||r.height!==m)&&(r.width=d,r.height=m),{width:d,height:m}},writeCamera(i,d,m,b){s[0]=i,s[1]=d,s[2]=m,s[3]=b,e.queue.writeBuffer(a,0,s.buffer)},writeInstances(i,d){e.queue.writeBuffer(w,d*V,i.buffer,i.byteOffset,i.byteLength)},frame(i,d){const m=e.createCommandEncoder(),b=m.beginRenderPass({colorAttachments:[{view:o.getCurrentTexture().createView(),clearValue:d,loadOp:"clear",storeOp:"store"}]});i>0&&(b.setPipeline(A),b.setBindGroup(0,y),b.draw(6,i)),b.end(),e.queue.submit([m.finish()])}}}function K(r){return new Worker("/assets/sim.worker-CGfe2veT.js",{type:"module",name:r?.name})}const h=2e5,C=1600,X=9,J=1/60,Y=0,B=1,D=Math.max(1,(navigator.hardwareConcurrency||8)-1);async function Q(){if(!crossOriginIsolated)throw new Error("Not cross-origin isolated — SharedArrayBuffer unavailable (need COOP/COEP).");const r=document.getElementById("stage");if(!r)throw new Error("Missing #stage canvas.");const c=new Float32Array(new SharedArrayBuffer(h*4)),u=new Float32Array(new SharedArrayBuffer(h*4)),e=new Float32Array(new SharedArrayBuffer(h*4)),o=new Float32Array(new SharedArrayBuffer(h*4)),n=new Int32Array(new SharedArrayBuffer(8)),a=new Float32Array(new SharedArrayBuffer(16));a[2]=J;let w=305441741;const v=()=>{w=w+1831565813>>>0;let t=w;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296},y=await j(r,h),p=new Float32Array(h*E);for(let t=0;t<h;t++){const l=v()*Math.PI*2,g=Math.sqrt(v())*C*.55;c[t]=Math.cos(l)*g,u[t]=Math.sin(l)*g;const f=t*E;p[f+2]=X,p[f+3]=X;const[S,x,G]=ee(l*180/Math.PI,.7,.6);p[f+4]=S,p[f+5]=x,p[f+6]=G,p[f+7]=.9}let A=[],s=0;function i(t){for(const g of A)g.terminate();A=[],Atomics.store(n,B,0);const l=Math.ceil(h/t);for(let g=0;g<t;g++){const f=new K,S=g*l,x=Math.min(h,S+l);f.postMessage({type:"init",pxBuf:c.buffer,pyBuf:u.buffer,vxBuf:e.buffer,vyBuf:o.buffer,ctrlBuf:n.buffer,paramsBuf:a.buffer,start:S,end:x}),A.push(f)}s=t}async function d(){Atomics.store(n,B,0),Atomics.add(n,Y,1),Atomics.notify(n,Y);let t=Atomics.load(n,B);for(;t<s;){const l=Atomics.waitAsync(n,B,t);l.async&&await l.value,t=Atomics.load(n,B)}}let m=0,b=0,P=!1,T=0,I=0,O=1,F=1;r.addEventListener("pointermove",t=>{const l=r.getBoundingClientRect(),g=(t.clientX-l.left)/l.width*2-1,f=(t.clientY-l.top)/l.height*2-1;T=g/O,I=f/F,P=!0}),r.addEventListener("pointerleave",()=>{P=!1});const q=Z(D,t=>{M=t});let M=Math.min(4,D);i(M),q.setWorkers(M);let L=16.7,U=1,R=performance.now(),N=0;const _={r:.04,g:.045,b:.06,a:1},H=performance.now();async function W(){M!==s&&i(M);const t=(performance.now()-H)/1e3;P?(m=T,b=I):(m=Math.cos(t*.6)*C*.4,b=Math.sin(t*.6)*C*.4),a[0]=m,a[1]=b;const l=performance.now();await d();const g=performance.now()-l;for(let k=0;k<h;k++){const z=k*E;p[z]=c[k],p[z+1]=u[k]}const f=y.resize(),S=Math.min(f.width,f.height)/(C*2)*.96;O=2*S/f.width,F=-(2*S)/f.height,y.writeCamera(0,0,O,F),y.writeInstances(p,0),y.frame(h,_);const x=performance.now(),G=x-R;R=x,L+=(G-L)*.1,U+=(g-U)*.1,x-N>200&&(N=x,q.setStats({fps:1e3/L,simMs:U,workers:s,particles:h})),requestAnimationFrame(()=>{W()})}requestAnimationFrame(()=>{W()})}function Z(r,c){const u=document.createElement("style");u.textContent=`
    .par-panel { position: fixed; top: 16px; left: 16px; z-index: 10;
      background: rgba(16,18,24,0.82); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px; padding: 14px 18px; min-inline-size: 220px; color: #e8e6f0;
      font: 14px/1.5 ui-monospace, Menlo, monospace; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
      user-select: none; backdrop-filter: blur(8px); }
    .par-panel h1 { margin: 0 0 10px; font-size: 14px; letter-spacing: 0.04em; color: #7dd3fc; }
    .par-grid { display: grid; grid-template-columns: max-content 1fr; column-gap: 20px;
      row-gap: 5px; font-variant-numeric: tabular-nums; }
    .par-grid .k { color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; align-self: center; }
    .par-grid .v { text-align: end; font-weight: 500; }
    .par-grid .big { font-size: 22px; font-weight: 700; }
    .par-workers { display: flex; gap: 6px; margin-block-start: 12px; }
    .par-workers button { flex: 1; padding: 6px 0; border-radius: 8px; cursor: pointer;
      border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05);
      color: #e8e6f0; font: inherit; font-size: 13px; }
    .par-workers button.on { background: rgba(125,211,252,0.22); border-color: rgba(125,211,252,0.6); color: #7dd3fc; }
    .par-hint { margin-block-start: 8px; font-size: 11px; color: #8a8794; }
  `,document.head.appendChild(u);const e=document.createElement("aside");e.className="par-panel",e.innerHTML=`
    <h1>SoA · SharedArrayBuffer</h1>
    <div class="par-grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k">sim</span><span class="v" data-sim>—</span>
      <span class="k">workers</span><span class="v" data-workers>—</span>
      <span class="k">particles</span><span class="v" data-particles>—</span>
    </div>
    <div class="par-workers" data-workers-btns></div>
    <div class="par-hint">move the cursor to pull the field</div>`,document.body.appendChild(e);const o=e.querySelector("[data-workers-btns]"),n=[1,2,4,8].filter(s=>s<=r);n.includes(r)||n.push(r);const a=new Map;for(const s of n){const i=document.createElement("button");i.textContent=String(s),i.addEventListener("click",()=>{c(s);for(const[d,m]of a)m.classList.toggle("on",d===s)}),o.appendChild(i),a.set(s,i)}const w=new Intl.NumberFormat("en-US"),v=e.querySelector("[data-fps]"),y=e.querySelector("[data-sim]"),p=e.querySelector("[data-workers]"),A=e.querySelector("[data-particles]");return{setWorkers(s){for(const[i,d]of a)d.classList.toggle("on",i===s)},setStats(s){v.textContent=s.fps.toFixed(0),y.textContent=`${s.simMs.toFixed(2)} ms`,p.textContent=String(s.workers),A.textContent=w.format(s.particles)}}}function ee(r,c,u){const e=(1-Math.abs(2*u-1))*c,o=e*(1-Math.abs(r/60%2-1)),n=u-e/2;let a;return r<60?a=[e,o,0]:r<120?a=[o,e,0]:r<180?a=[0,e,o]:r<240?a=[0,o,e]:r<300?a=[o,0,e]:a=[e,0,o],[a[0]+n,a[1]+n,a[2]+n]}Q().catch(r=>{const c=document.createElement("pre");c.style.cssText="color:#f88;padding:2rem;font:14px ui-monospace,monospace",c.textContent=`Boot failed:

${r instanceof Error?r.message:String(r)}`,document.body.appendChild(c)});
