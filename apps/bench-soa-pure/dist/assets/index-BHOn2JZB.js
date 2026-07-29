(function(){const n=document.createElement("link").relList;if(n&&n.supports&&n.supports("modulepreload"))return;for(const o of document.querySelectorAll('link[rel="modulepreload"]'))r(o);new MutationObserver(o=>{for(const a of o)if(a.type==="childList")for(const c of a.addedNodes)c.tagName==="LINK"&&c.rel==="modulepreload"&&r(c)}).observe(document,{childList:!0,subtree:!0});function s(o){const a={};return o.integrity&&(a.integrity=o.integrity),o.referrerPolicy&&(a.referrerPolicy=o.referrerPolicy),o.crossOrigin==="use-credentials"?a.credentials="include":o.crossOrigin==="anonymous"?a.credentials="omit":a.credentials="same-origin",a}function r(o){if(o.ep)return;o.ep=!0;const a=s(o);fetch(o.href,a)}})();const y=8,O=y*4,q=`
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
`;async function D(t,n){if(!navigator.gpu)throw new Error("WebGPU not available (navigator.gpu undefined).");const s=await navigator.gpu.requestAdapter();if(!s)throw new Error("No WebGPU adapter.");const r=await s.requestDevice(),o=t.getContext("webgpu");if(!o)throw new Error("Failed to get a WebGPU canvas context.");const a=navigator.gpu.getPreferredCanvasFormat();o.configure({device:r,format:a,alphaMode:"opaque"});const c=r.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:"bench-camera"}),h=r.createBuffer({size:n*O,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,label:"bench-instances"}),f=r.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}}]}),p=r.createBindGroup({layout:f,entries:[{binding:0,resource:{buffer:c}},{binding:1,resource:{buffer:h}}]}),u=r.createShaderModule({code:q}),b=r.createRenderPipeline({layout:r.createPipelineLayout({bindGroupLayouts:[f]}),vertex:{module:u,entryPoint:"vs"},fragment:{module:u,entryPoint:"fs",targets:[{format:a,blend:{color:{srcFactor:"one",dstFactor:"one-minus-src-alpha"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha"}}}]},primitive:{topology:"triangle-list",cullMode:"none"}}),m=new Float32Array(4);return{device:r,capacity:n,resize(){const l=Math.min(window.devicePixelRatio||1,2),d=Math.max(1,Math.round(t.clientWidth*l)),i=Math.max(1,Math.round(t.clientHeight*l));return(t.width!==d||t.height!==i)&&(t.width=d,t.height=i),{width:d,height:i}},writeCamera(l,d,i,e){m[0]=l,m[1]=d,m[2]=i,m[3]=e,r.queue.writeBuffer(c,0,m.buffer)},writeInstances(l,d){r.queue.writeBuffer(h,d*O,l.buffer,l.byteOffset,l.byteLength)},frame(l,d){const i=r.createCommandEncoder(),e=i.beginRenderPass({colorAttachments:[{view:o.getCurrentTexture().createView(),clearValue:d,loadOp:"clear",storeOp:"store"}]});l>0&&(e.setPipeline(b),e.setBindGroup(0,p),e.draw(6,l)),e.end(),r.queue.submit([i.finish()])}}}const v=24,X=10,L=36,E=16,U=1600,B=1100,G=240,I=[[220,1],[340,.55],[25,.55],[150,.45],[275,.5],[55,.6],[0,.5],[195,.5]];function H(t){let n=t>>>0;return()=>{n=n+1831565813>>>0;let s=n;return s=Math.imul(s^s>>>15,s|1),s^=s+Math.imul(s^s>>>7,s|61),((s^s>>>14)>>>0)/4294967296}}function V(t,n,s){const r=(1-Math.abs(2*s-1))*n,o=r*(1-Math.abs(t/60%2-1)),a=s-r/2;let c;return t<60?c=[r,o,0]:t<120?c=[o,r,0]:t<180?c=[0,r,o]:t<240?c=[0,o,r]:t<300?c=[o,0,r]:c=[r,0,o],[c[0]+a,c[1]+a,c[2]+a]}function W(t){const n=H(4277006349),s=new Float32Array(t*v),r=E*E,o=Math.ceil(t/r),a=U+G,c=B+G,h=E*a/2,f=E*c/2;let p=0;for(let u=0;u<r&&p<t;u++){const b=u%E,m=u/E|0,l=b*a-h+U/2,d=m*c-f+B/2,i=I[u%I.length],e=i[0],S=i[1];for(let C=0;C<o&&p<t;C++,p++){const M=n();let g,w;M<.08?(g=80+n()*60,w=200+n()*600):M<.18?(g=16+n()*24,w=g):M<.32?(g=180+n()*220,w=120+n()*180):(g=60+n()*360,w=14+n()*28);const F=l+(n()-.5)*(U-g),P=d+(n()-.5)*(B-w),N=(e+(n()-.5)*40+360)%360,_=.55+(n()-.5)*.25,[z,Y,$]=V(N,S,_),k=.85+n()*.15,x=p*v;s[x+0]=F,s[x+1]=P,s[x+2]=(n()-.5)*2*L,s[x+3]=(n()-.5)*2*L,s[x+4]=g*.5,s[x+5]=w*.5,s[x+6]=z,s[x+7]=Y,s[x+8]=$,s[x+9]=k;for(let A=X;A<v;A++)s[x+A]=n()}}return{count:p,base:s,world:{minX:-h,minY:-f,maxX:h,maxY:f}}}const K=`
.bench-stats {
  position: fixed; top: 16px; left: 16px; z-index: 10;
  background: rgba(16, 18, 24, 0.82); border: 1px solid rgba(255,255,255,0.08);
  border-radius: 12px; padding: 14px 18px; min-inline-size: 230px;
  font: 14px/1.5 ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  color: #e8e6f0; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
  user-select: none; backdrop-filter: blur(8px);
}
.bench-stats h1 {
  margin: 0 0 10px; font-size: 15px; letter-spacing: 0.04em; font-weight: 700;
}
.bench-stats .grid {
  display: grid; grid-template-columns: max-content 1fr; column-gap: 20px; row-gap: 5px;
  font-variant-numeric: tabular-nums;
}
.bench-stats .k {
  color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em;
  align-self: center;
}
.bench-stats .v { text-align: end; font-weight: 500; }
.bench-stats .big { font-size: 22px; font-weight: 700; }
.bench-stats .sep { margin-block-start: 6px; padding-block-start: 6px;
  border-block-start: 1px solid rgba(255,255,255,0.08); }
`;function T(t){return t<1024?`${t} B`:t<1024*1024?`${(t/1024).toFixed(1)} KB`:`${(t/(1024*1024)).toFixed(1)} MB`}const J=new Intl.NumberFormat("en-US");function j(t){if(!document.getElementById("bench-stats-css")){const i=document.createElement("style");i.id="bench-stats-css",i.textContent=K,document.head.appendChild(i)}const n=document.createElement("aside");n.className="bench-stats",n.innerHTML=`
    <h1 style="color:${t.accent}">${t.title}</h1>
    <div class="grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k">frame</span><span class="v" data-frame>—</span>
      <span class="k">pack</span><span class="v" data-pack>—</span>
      <span class="k sep">shapes</span><span class="v sep" data-count>${J.format(t.count)}</span>
      <span class="k">heap</span><span class="v" data-heap>—</span>
      <span class="k">est.</span><span class="v" data-est>${T(t.bytesEstimate)}</span>
    </div>`,document.body.appendChild(n);const s=i=>n.querySelector(i),r=s("[data-fps]"),o=s("[data-frame]"),a=s("[data-pack]"),c=s("[data-heap]");let h=performance.now(),f=16.7,p=0,u=!1,b=0;const m=performance.measureUserAgentSpecificMemory,l=performance.memory;function d(i){if(!(i-b<1e3))if(b=i,m&&crossOriginIsolated){if(u)return;u=!0,m.call(performance).then(e=>{c.textContent=T(e.bytes),u=!1})}else l?c.textContent=`${T(l.usedJSHeapSize)} *`:c.textContent="n/a"}return{frame(i){const e=performance.now(),S=e-h;h=e,f+=(S-f)*.1,e-p>200&&(p=e,r.textContent=(1e3/f).toFixed(0),o.textContent=`${f.toFixed(2)} ms`,a.textContent=`${i.toFixed(2)} ms`),d(e)}}}const Q=262144;async function Z(t,n={}){const s=n.count??Q,r=document.getElementById("stage");if(!r)throw new Error("Missing #stage canvas.");const o=await D(r,s),a=W(s);t.build(a);const c=new Float32Array(a.count*y),h=j({title:t.title,accent:t.accent,count:a.count,bytesEstimate:t.bytesEstimate()}),{minX:f,minY:p,maxX:u,maxY:b}=a.world,m=u-f,l=b-p,d=(f+u)*.5,i=(p+b)*.5,e={r:.055,g:.06,b:.075,a:1},S=performance.now();function C(){const M=(performance.now()-S)/1e3,g=o.resize(),w=Math.min(g.width/m,g.height/l)*.96;o.writeCamera(d,i,2*w/g.width,-(2*w)/g.height);const F=performance.now();t.packFrame(c,M);const P=performance.now()-F;o.writeInstances(c,0),o.frame(a.count,e),h.frame(P),requestAnimationFrame(C)}requestAnimationFrame(C)}const R={speed:1.4};function ee(){let t=0,n=[];return{name:"soa-pure",title:"SoA · one pass per field",accent:"#f59e0b",build(s){t=s.count,n=Array.from({length:v},()=>new Float32Array(t));const r=s.base;for(let o=0;o<t;o++){const a=o*v;for(let c=0;c<v;c++)n[c][o]=r[a+c]}},packFrame(s,r){const o=Math.cos(r*R.speed),a=Math.sin(r*R.speed),c=n[0],h=n[1],f=n[2],p=n[3],u=n[4],b=n[5],m=n[6],l=n[7],d=n[8],i=n[9];for(let e=0;e<t;e++)s[e*y+0]=c[e]+f[e]*o-p[e]*a;for(let e=0;e<t;e++)s[e*y+1]=h[e]+f[e]*a+p[e]*o;for(let e=0;e<t;e++)s[e*y+2]=u[e];for(let e=0;e<t;e++)s[e*y+3]=b[e];for(let e=0;e<t;e++)s[e*y+4]=m[e];for(let e=0;e<t;e++)s[e*y+5]=l[e];for(let e=0;e<t;e++)s[e*y+6]=d[e];for(let e=0;e<t;e++)s[e*y+7]=i[e]},bytesEstimate(){return t*v*4}}}Z(ee()).catch(t=>{const n=document.createElement("pre");n.style.cssText="color:#f88;padding:2rem;font:14px ui-monospace,monospace",n.textContent=`Benchmark boot failed:

${t instanceof Error?t.message:String(t)}`,document.body.appendChild(n)});
