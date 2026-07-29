(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const s of document.querySelectorAll('link[rel="modulepreload"]'))o(s);new MutationObserver(s=>{for(const r of s)if(r.type==="childList")for(const c of r.addedNodes)c.tagName==="LINK"&&c.rel==="modulepreload"&&o(c)}).observe(document,{childList:!0,subtree:!0});function t(s){const r={};return s.integrity&&(r.integrity=s.integrity),s.referrerPolicy&&(r.referrerPolicy=s.referrerPolicy),s.crossOrigin==="use-credentials"?r.credentials="include":s.crossOrigin==="anonymous"?r.credentials="omit":r.credentials="same-origin",r}function o(s){if(s.ep)return;s.ep=!0;const r=t(s);fetch(s.href,r)}})();const T=8,O=T*4,q=`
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
`;async function D(n,e){if(!navigator.gpu)throw new Error("WebGPU not available (navigator.gpu undefined).");const t=await navigator.gpu.requestAdapter();if(!t)throw new Error("No WebGPU adapter.");const o=await t.requestDevice(),s=n.getContext("webgpu");if(!s)throw new Error("Failed to get a WebGPU canvas context.");const r=navigator.gpu.getPreferredCanvasFormat();s.configure({device:o,format:r,alphaMode:"opaque"});const c=o.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:"bench-camera"}),g=o.createBuffer({size:e*O,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,label:"bench-instances"}),f=o.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}}]}),p=o.createBindGroup({layout:f,entries:[{binding:0,resource:{buffer:c}},{binding:1,resource:{buffer:g}}]}),u=o.createShaderModule({code:q}),x=o.createRenderPipeline({layout:o.createPipelineLayout({bindGroupLayouts:[f]}),vertex:{module:u,entryPoint:"vs"},fragment:{module:u,entryPoint:"fs",targets:[{format:r,blend:{color:{srcFactor:"one",dstFactor:"one-minus-src-alpha"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha"}}}]},primitive:{topology:"triangle-list",cullMode:"none"}}),m=new Float32Array(4);return{device:o,capacity:e,resize(){const l=Math.min(window.devicePixelRatio||1,2),d=Math.max(1,Math.round(n.clientWidth*l)),i=Math.max(1,Math.round(n.clientHeight*l));return(n.width!==d||n.height!==i)&&(n.width=d,n.height=i),{width:d,height:i}},writeCamera(l,d,i,a){m[0]=l,m[1]=d,m[2]=i,m[3]=a,o.queue.writeBuffer(c,0,m.buffer)},writeInstances(l,d){o.queue.writeBuffer(g,d*O,l.buffer,l.byteOffset,l.byteLength)},frame(l,d){const i=o.createCommandEncoder(),a=i.beginRenderPass({colorAttachments:[{view:s.getCurrentTexture().createView(),clearValue:d,loadOp:"clear",storeOp:"store"}]});l>0&&(a.setPipeline(x),a.setBindGroup(0,p),a.draw(6,l)),a.end(),o.queue.submit([i.finish()])}}}const v=24,X=10,L=36,E=16,A=1600,B=1100,G=240,I=[[220,1],[340,.55],[25,.55],[150,.45],[275,.5],[55,.6],[0,.5],[195,.5]];function H(n){let e=n>>>0;return()=>{e=e+1831565813>>>0;let t=e;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}}function V(n,e,t){const o=(1-Math.abs(2*t-1))*e,s=o*(1-Math.abs(n/60%2-1)),r=t-o/2;let c;return n<60?c=[o,s,0]:n<120?c=[s,o,0]:n<180?c=[0,o,s]:n<240?c=[0,s,o]:n<300?c=[s,0,o]:c=[o,0,s],[c[0]+r,c[1]+r,c[2]+r]}function W(n){const e=H(4277006349),t=new Float32Array(n*v),o=E*E,s=Math.ceil(n/o),r=A+G,c=B+G,g=E*r/2,f=E*c/2;let p=0;for(let u=0;u<o&&p<n;u++){const x=u%E,m=u/E|0,l=x*r-g+A/2,d=m*c-f+B/2,i=I[u%I.length],a=i[0],h=i[1];for(let S=0;S<s&&p<n;S++,p++){const C=e();let b,w;C<.08?(b=80+e()*60,w=200+e()*600):C<.18?(b=16+e()*24,w=b):C<.32?(b=180+e()*220,w=120+e()*180):(b=60+e()*360,w=14+e()*28);const M=l+(e()-.5)*(A-b),F=d+(e()-.5)*(B-w),N=(a+(e()-.5)*40+360)%360,_=.55+(e()-.5)*.25,[z,Y,$]=V(N,h,_),k=.85+e()*.15,y=p*v;t[y+0]=M,t[y+1]=F,t[y+2]=(e()-.5)*2*L,t[y+3]=(e()-.5)*2*L,t[y+4]=b*.5,t[y+5]=w*.5,t[y+6]=z,t[y+7]=Y,t[y+8]=$,t[y+9]=k;for(let P=X;P<v;P++)t[y+P]=e()}}return{count:p,base:t,world:{minX:-g,minY:-f,maxX:g,maxY:f}}}const K=`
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
`;function U(n){return n<1024?`${n} B`:n<1024*1024?`${(n/1024).toFixed(1)} KB`:`${(n/(1024*1024)).toFixed(1)} MB`}const J=new Intl.NumberFormat("en-US");function j(n){if(!document.getElementById("bench-stats-css")){const i=document.createElement("style");i.id="bench-stats-css",i.textContent=K,document.head.appendChild(i)}const e=document.createElement("aside");e.className="bench-stats",e.innerHTML=`
    <h1 style="color:${n.accent}">${n.title}</h1>
    <div class="grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k">frame</span><span class="v" data-frame>—</span>
      <span class="k">pack</span><span class="v" data-pack>—</span>
      <span class="k sep">shapes</span><span class="v sep" data-count>${J.format(n.count)}</span>
      <span class="k">heap</span><span class="v" data-heap>—</span>
      <span class="k">est.</span><span class="v" data-est>${U(n.bytesEstimate)}</span>
    </div>`,document.body.appendChild(e);const t=i=>e.querySelector(i),o=t("[data-fps]"),s=t("[data-frame]"),r=t("[data-pack]"),c=t("[data-heap]");let g=performance.now(),f=16.7,p=0,u=!1,x=0;const m=performance.measureUserAgentSpecificMemory,l=performance.memory;function d(i){if(!(i-x<1e3))if(x=i,m&&crossOriginIsolated){if(u)return;u=!0,m.call(performance).then(a=>{c.textContent=U(a.bytes),u=!1})}else l?c.textContent=`${U(l.usedJSHeapSize)} *`:c.textContent="n/a"}return{frame(i){const a=performance.now(),h=a-g;g=a,f+=(h-f)*.1,a-p>200&&(p=a,o.textContent=(1e3/f).toFixed(0),s.textContent=`${f.toFixed(2)} ms`,r.textContent=`${i.toFixed(2)} ms`),d(a)}}}const Q=262144;async function Z(n,e={}){const t=e.count??Q,o=document.getElementById("stage");if(!o)throw new Error("Missing #stage canvas.");const s=await D(o,t),r=W(t);n.build(r);const c=new Float32Array(r.count*T),g=j({title:n.title,accent:n.accent,count:r.count,bytesEstimate:n.bytesEstimate()}),{minX:f,minY:p,maxX:u,maxY:x}=r.world,m=u-f,l=x-p,d=(f+u)*.5,i=(p+x)*.5,a={r:.055,g:.06,b:.075,a:1},h=performance.now();function S(){const C=(performance.now()-h)/1e3,b=s.resize(),w=Math.min(b.width/m,b.height/l)*.96;s.writeCamera(d,i,2*w/b.width,-(2*w)/b.height);const M=performance.now();n.packFrame(c,C);const F=performance.now()-M;s.writeInstances(c,0),s.frame(r.count,a),g.frame(F),requestAnimationFrame(S)}requestAnimationFrame(S)}const R={speed:1.4};function ee(){let n=0,e=[];return{name:"soa",title:"SoA · typed arrays",accent:"#34d399",build(t){n=t.count,e=Array.from({length:v},()=>new Float32Array(n));const o=t.base;for(let s=0;s<n;s++){const r=s*v;for(let c=0;c<v;c++)e[c][s]=o[r+c]}},packFrame(t,o){const s=Math.cos(o*R.speed),r=Math.sin(o*R.speed),c=e[0],g=e[1],f=e[2],p=e[3],u=e[4],x=e[5],m=e[6],l=e[7],d=e[8],i=e[9];for(let a=0;a<n;a++){const h=a*T;t[h+0]=c[a]+f[a]*s-p[a]*r,t[h+1]=g[a]+f[a]*r+p[a]*s,t[h+2]=u[a],t[h+3]=x[a],t[h+4]=m[a],t[h+5]=l[a],t[h+6]=d[a],t[h+7]=i[a]}},bytesEstimate(){return n*v*4}}}Z(ee()).catch(n=>{const e=document.createElement("pre");e.style.cssText="color:#f88;padding:2rem;font:14px ui-monospace,monospace",e.textContent=`Benchmark boot failed:

${n instanceof Error?n.message:String(n)}`,document.body.appendChild(e)});
