(function(){const a=document.createElement("link").relList;if(a&&a.supports&&a.supports("modulepreload"))return;for(const r of document.querySelectorAll('link[rel="modulepreload"]'))e(r);new MutationObserver(r=>{for(const c of r)if(c.type==="childList")for(const o of c.addedNodes)o.tagName==="LINK"&&o.rel==="modulepreload"&&e(o)}).observe(document,{childList:!0,subtree:!0});function n(r){const c={};return r.integrity&&(c.integrity=r.integrity),r.referrerPolicy&&(c.referrerPolicy=r.referrerPolicy),r.crossOrigin==="use-credentials"?c.credentials="include":r.crossOrigin==="anonymous"?c.credentials="omit":c.credentials="same-origin",c}function e(r){if(r.ep)return;r.ep=!0;const c=n(r);fetch(r.href,c)}})();const T=8,O=T*4,$=`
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
`;async function q(t,a){if(!navigator.gpu)throw new Error("WebGPU not available (navigator.gpu undefined).");const n=await navigator.gpu.requestAdapter();if(!n)throw new Error("No WebGPU adapter.");const e=await n.requestDevice(),r=t.getContext("webgpu");if(!r)throw new Error("Failed to get a WebGPU canvas context.");const c=navigator.gpu.getPreferredCanvasFormat();r.configure({device:e,format:c,alphaMode:"opaque"});const o=e.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:"bench-camera"}),i=e.createBuffer({size:a*O,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,label:"bench-instances"}),s=e.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"uniform"}},{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}}]}),m=e.createBindGroup({layout:s,entries:[{binding:0,resource:{buffer:o}},{binding:1,resource:{buffer:i}}]}),d=e.createShaderModule({code:$}),x=e.createRenderPipeline({layout:e.createPipelineLayout({bindGroupLayouts:[s]}),vertex:{module:d,entryPoint:"vs"},fragment:{module:d,entryPoint:"fs",targets:[{format:c,blend:{color:{srcFactor:"one",dstFactor:"one-minus-src-alpha"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha"}}}]},primitive:{topology:"triangle-list",cullMode:"none"}}),h=new Float32Array(4);return{device:e,capacity:a,resize(){const f=Math.min(window.devicePixelRatio||1,2),p=Math.max(1,Math.round(t.clientWidth*f)),l=Math.max(1,Math.round(t.clientHeight*f));return(t.width!==p||t.height!==l)&&(t.width=p,t.height=l),{width:p,height:l}},writeCamera(f,p,l,u){h[0]=f,h[1]=p,h[2]=l,h[3]=u,e.queue.writeBuffer(o,0,h.buffer)},writeInstances(f,p){e.queue.writeBuffer(i,p*O,f.buffer,f.byteOffset,f.byteLength)},frame(f,p){const l=e.createCommandEncoder(),u=l.beginRenderPass({colorAttachments:[{view:r.getCurrentTexture().createView(),clearValue:p,loadOp:"clear",storeOp:"store"}]});f>0&&(u.setPipeline(x),u.setBindGroup(0,m),u.draw(6,f)),u.end(),e.queue.submit([l.finish()])}}}const M=24,D=10,L=36,y=16,A=1600,B=1100,G=240,I=[[220,1],[340,.55],[25,.55],[150,.45],[275,.5],[55,.6],[0,.5],[195,.5]];function H(t){let a=t>>>0;return()=>{a=a+1831565813>>>0;let n=a;return n=Math.imul(n^n>>>15,n|1),n^=n+Math.imul(n^n>>>7,n|61),((n^n>>>14)>>>0)/4294967296}}function W(t,a,n){const e=(1-Math.abs(2*n-1))*a,r=e*(1-Math.abs(t/60%2-1)),c=n-e/2;let o;return t<60?o=[e,r,0]:t<120?o=[r,e,0]:t<180?o=[0,e,r]:t<240?o=[0,r,e]:t<300?o=[r,0,e]:o=[e,0,r],[o[0]+c,o[1]+c,o[2]+c]}function V(t){const a=H(4277006349),n=new Float32Array(t*M),e=y*y,r=Math.ceil(t/e),c=A+G,o=B+G,i=y*c/2,s=y*o/2;let m=0;for(let d=0;d<e&&m<t;d++){const x=d%y,h=d/y|0,f=x*c-i+A/2,p=h*o-s+B/2,l=I[d%I.length],u=l[0],v=l[1];for(let E=0;E<r&&m<t;E++,m++){const S=a();let g,w;S<.08?(g=80+a()*60,w=200+a()*600):S<.18?(g=16+a()*24,w=g):S<.32?(g=180+a()*220,w=120+a()*180):(g=60+a()*360,w=14+a()*28);const C=f+(a()-.5)*(A-g),P=p+(a()-.5)*(B-w),R=(u+(a()-.5)*40+360)%360,k=.55+(a()-.5)*.25,[N,X,_]=W(R,v,k),z=.85+a()*.15,b=m*M;n[b+0]=C,n[b+1]=P,n[b+2]=(a()-.5)*2*L,n[b+3]=(a()-.5)*2*L,n[b+4]=g*.5,n[b+5]=w*.5,n[b+6]=N,n[b+7]=X,n[b+8]=_,n[b+9]=z;for(let F=D;F<M;F++)n[b+F]=a()}}return{count:m,base:n,world:{minX:-i,minY:-s,maxX:i,maxY:s}}}const j=`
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
`;function U(t){return t<1024?`${t} B`:t<1024*1024?`${(t/1024).toFixed(1)} KB`:`${(t/(1024*1024)).toFixed(1)} MB`}const K=new Intl.NumberFormat("en-US");function J(t){if(!document.getElementById("bench-stats-css")){const l=document.createElement("style");l.id="bench-stats-css",l.textContent=j,document.head.appendChild(l)}const a=document.createElement("aside");a.className="bench-stats",a.innerHTML=`
    <h1 style="color:${t.accent}">${t.title}</h1>
    <div class="grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k">frame</span><span class="v" data-frame>—</span>
      <span class="k">pack</span><span class="v" data-pack>—</span>
      <span class="k sep">shapes</span><span class="v sep" data-count>${K.format(t.count)}</span>
      <span class="k">heap</span><span class="v" data-heap>—</span>
      <span class="k">est.</span><span class="v" data-est>${U(t.bytesEstimate)}</span>
    </div>`,document.body.appendChild(a);const n=l=>a.querySelector(l),e=n("[data-fps]"),r=n("[data-frame]"),c=n("[data-pack]"),o=n("[data-heap]");let i=performance.now(),s=16.7,m=0,d=!1,x=0;const h=performance.measureUserAgentSpecificMemory,f=performance.memory;function p(l){if(!(l-x<1e3))if(x=l,h&&crossOriginIsolated){if(d)return;d=!0,h.call(performance).then(u=>{o.textContent=U(u.bytes),d=!1})}else f?o.textContent=`${U(f.usedJSHeapSize)} *`:o.textContent="n/a"}return{frame(l){const u=performance.now(),v=u-i;i=u,s+=(v-s)*.1,u-m>200&&(m=u,e.textContent=(1e3/s).toFixed(0),r.textContent=`${s.toFixed(2)} ms`,c.textContent=`${l.toFixed(2)} ms`),p(u)}}}const Q=262144;async function Z(t,a={}){const n=a.count??Q,e=document.getElementById("stage");if(!e)throw new Error("Missing #stage canvas.");const r=await q(e,n),c=V(n);t.build(c);const o=new Float32Array(c.count*T),i=J({title:t.title,accent:t.accent,count:c.count,bytesEstimate:t.bytesEstimate()}),{minX:s,minY:m,maxX:d,maxY:x}=c.world,h=d-s,f=x-m,p=(s+d)*.5,l=(m+x)*.5,u={r:.055,g:.06,b:.075,a:1},v=performance.now();function E(){const S=(performance.now()-v)/1e3,g=r.resize(),w=Math.min(g.width/h,g.height/f)*.96;r.writeCamera(p,l,2*w/g.width,-(2*w)/g.height);const C=performance.now();t.packFrame(o,S);const P=performance.now()-C;r.writeInstances(o,0),r.frame(c.count,u),i.frame(P),requestAnimationFrame(E)}requestAnimationFrame(E)}const Y={speed:1.4};function ee(){let t=0,a=[];return{name:"aos",title:"AoS · array of objects",accent:"#ff6b6b",build(n){t=n.count,a=new Array(t);const e=n.base,r=new Uint32Array(t);for(let o=0;o<t;o++)r[o]=o;let c=2654435761;for(let o=t-1;o>0;o--){c=Math.imul(c^c>>>15,739982445)+1>>>0;const i=c%(o+1),s=r[o];r[o]=r[i],r[i]=s}for(let o=0;o<t;o++){const i=r[o],s=i*M;a[i]={x:e[s+0],y:e[s+1],orbitX:e[s+2],orbitY:e[s+3],halfWidth:e[s+4],halfHeight:e[s+5],r:e[s+6],g:e[s+7],b:e[s+8],a:e[s+9],rotation:e[s+10],opacity:e[s+11],skewX:e[s+12],skewY:e[s+13],strokeW:e[s+14],strokeAlign:e[s+15],shadowX:e[s+16],shadowY:e[s+17],shadowBlur:e[s+18],blend:e[s+19],constraintX:e[s+20],constraintY:e[s+21],layout:e[s+22],z:e[s+23]}}},packFrame(n,e){const r=Math.cos(e*Y.speed),c=Math.sin(e*Y.speed);for(let o=0;o<t;o++){const i=a[o],s=o*T;n[s+0]=i.x+i.orbitX*r-i.orbitY*c,n[s+1]=i.y+i.orbitX*c+i.orbitY*r,n[s+2]=i.halfWidth,n[s+3]=i.halfHeight,n[s+4]=i.r,n[s+5]=i.g,n[s+6]=i.b,n[s+7]=i.a}},bytesEstimate(){return t*(M*8+24+8)}}}Z(ee()).catch(t=>{const a=document.createElement("pre");a.style.cssText="color:#f88;padding:2rem;font:14px ui-monospace,monospace",a.textContent=`Benchmark boot failed:

${t instanceof Error?t.message:String(t)}`,document.body.appendChild(a)});
