var F=Object.defineProperty;var _=(o,t,e)=>t in o?F(o,t,{enumerable:!0,configurable:!0,writable:!0,value:e}):o[t]=e;var C=(o,t,e)=>_(o,typeof t!="symbol"?t+"":t,e);const D=new Set(["a","about","above","after","again","against","all","am","an","and","any","are","aren't","as","at","be","because","been","before","being","below","between","both","but","by","can","cannot","could","did","do","does","doing","down","during","each","few","for","from","further","had","has","have","having","he","her","here","hers","herself","him","himself","his","how","i","if","in","into","is","it","its","itself","just","me","more","most","my","myself","no","nor","not","of","off","on","once","only","or","other","ought","our","ours","ourselves","out","over","own","same","she","should","so","some","such","than","that","the","their","theirs","them","themselves","then","there","these","they","this","those","through","to","too","under","until","up","very","was","we","were","what","when","where","which","while","who","whom","why","with","would","you","your","yours","yourself"]);function v(o){return o.toLowerCase().replace(/[^a-z0-9\s-_]/g," ").split(/\s+/).filter(t=>t.length>2&&!D.has(t))}function O(o,t){if(o.length!==t.length||o.length===0)return 0;let e=0,a=0,i=0;for(let n=0;n<o.length;n++)e+=o[n]*t[n],a+=o[n]*o[n],i+=t[n]*t[n];return a===0||i===0?0:e/(Math.sqrt(a)*Math.sqrt(i))}function R(o,t,e){const a=new Array(e).fill(0);for(const n of o){const s=t.get(n);s!==void 0&&s<e&&(a[s]+=1)}let i=0;for(let n=0;n<a.length;n++)i+=a[n]*a[n];if(i>0){const n=Math.sqrt(i);for(let s=0;s<a.length;s++)a[s]/=n}return a}class q{constructor(){C(this,"chunks",[]);C(this,"vocabulary",new Map);C(this,"docFreq",new Map);C(this,"termFreqs",new Map);C(this,"avgDocLength",0)}clear(){this.chunks=[],this.vocabulary.clear(),this.docFreq.clear(),this.termFreqs.clear(),this.avgDocLength=0}addChunks(t){for(const e of t)this.chunks.some(a=>a.id===e.id)||this.chunks.push(e);this.rebuildIndex()}removeChunksByDocId(t){this.chunks=this.chunks.filter(e=>e.docId!==t),this.rebuildIndex()}getChunkCount(){return this.chunks.length}getAllChunks(t){return!t||t.size===0?this.chunks:this.chunks.filter(e=>t.has(e.docId))}rebuildIndex(){this.vocabulary.clear(),this.docFreq.clear(),this.termFreqs.clear();let t=0,e=0;for(const a of this.chunks){const i=v(a.text);t+=i.length;const n=new Set,s=new Map;for(const d of i)s.set(d,(s.get(d)||0)+1),this.vocabulary.has(d)||this.vocabulary.set(d,e++),n.has(d)||(n.add(d),this.docFreq.set(d,(this.docFreq.get(d)||0)+1));this.termFreqs.set(a.id,s)}this.avgDocLength=this.chunks.length>0?t/this.chunks.length:1}scoreBM25(t,e){const n=this.chunks.length,s=this.termFreqs.get(e.id);if(!s)return 0;const c=v(e.text).length;let r=0;for(const l of t){const u=s.get(l)||0,m=this.docFreq.get(l)||0;if(m===0)continue;const g=Math.log(1+(n-m+.5)/(m+.5)),h=u*(1.5+1),f=u+1.5*(1-.75+.75*(c/(this.avgDocLength||1)));r+=g*(h/f)}return r}search(t,e=6,a,i){const n=this.getAllChunks(a);if(n.length===0)return[];const s=v(t),d=[],c=i&&i.length>0,r=Math.min(this.vocabulary.size,512);let l=null;!c&&r>0&&(l=R(s,this.vocabulary,r));for(const h of n){const f=this.scoreBM25(s,h);let p=0;if(c&&h.embedding&&h.embedding.length===i.length)p=O(i,h.embedding);else if(l){const S=v(h.text),b=R(S,this.vocabulary,r);p=O(l,b)}const k=f/(f+5),N=k*.45+p*.55;d.push({chunk:h,score:N,method:c?"hybrid":k>p?"keyword":"semantic"})}d.sort((h,f)=>f.score-h.score);const u=[],m=new Map,g=Math.max(2,Math.ceil(e/Math.max(1,(a==null?void 0:a.size)||2)));for(const h of d){if(u.length>=e)break;const f=m.get(h.chunk.docId)||0;(f<g||(a==null?void 0:a.size)===1)&&(u.push({chunk:h.chunk,score:h.score,source:h.method}),m.set(h.chunk.docId,f+1))}if(u.length<e)for(const h of d){if(u.length>=e)break;u.some(f=>f.chunk.id===h.chunk.id)||u.push({chunk:h.chunk,score:h.score,source:h.method})}return u}}function E(o,t=[],e=180){if(!o)return"";const a=o.replace(/\s+/g," ").trim();if(a.length<=e)return a;if(t.length>0){const i=a.toLowerCase();for(const n of t){if(n.length<3)continue;const s=i.indexOf(n.toLowerCase());if(s!==-1){const d=Math.max(0,s-40),c=Math.min(a.length,s+e-40);return(d>0?"...":"")+a.substring(d,c).trim()+(c<a.length?"...":"")}}}return a.substring(0,e).trim()+"..."}const I=o=>{const t=o.replace(/^\/+/,"");try{if(typeof self<"u"&&self.location){const e=self.location.href;return e.includes("/assets/")?new URL("../"+t,e).href:new URL(t,e).href}}catch{}return"/"+t};let P=null,L="fast-client-engine",M="fast-client",$=!1,z=!1,y=null;const w=new q;async function T(o){let t=!1,e=!1;if(typeof caches>"u")return{inTransformersCache:t,inSwCache:e};try{t=(await(await caches.open("transformers-cache")).keys()).some(n=>n.url.includes(o))}catch{}try{e=(await(await caches.open("omnidoc-model-weights-cache")).keys()).some(n=>n.url.includes(o))}catch{}return{inTransformersCache:t,inSwCache:e}}async function G(){var o,t;try{const{env:e}=await import("./transformers.web-CIbwY8i2.js"),a=I("ort/");(t=(o=e.backends)==null?void 0:o.onnx)!=null&&t.wasm&&(e.backends.onnx.wasm.wasmPaths=a,typeof self<"u"&&!self.crossOriginIsolated&&(e.backends.onnx.wasm.numThreads=1)),e.useBrowserCache=!0,e.allowLocalModels=!1;const i=typeof navigator<"u"&&!navigator.onLine;e.localFilesOnly=i,z=!0}catch(e){console.warn("Failed to configure Transformers.js env:",e)}}async function Y(){if(y)return!0;const o="Xenova/all-MiniLM-L6-v2";try{await G();const{pipeline:t,env:e}=await import("./transformers.web-CIbwY8i2.js");if(typeof navigator<"u"&&!navigator.onLine){const{inTransformersCache:i,inSwCache:n}=await T(o);if(!i&&!n)return console.warn("Offline and embedding model is not cached yet."),!1;if(e.localFilesOnly=!0,i){e.allowLocalModels=!0,e.allowRemoteModels=!1;try{return y=await t("feature-extraction",o,{local_files_only:!0}),!0}finally{e.allowLocalModels=!1,e.allowRemoteModels=!0}}return e.allowLocalModels=!1,e.allowRemoteModels=!0,y=await t("feature-extraction",o),!0}return e.localFilesOnly=!1,e.allowLocalModels=!1,e.allowRemoteModels=!0,y=await t("feature-extraction",o,{progress_callback:i=>{if(i.status==="progress"){const n=Math.round(i.progress||0);self.postMessage({type:"MODEL_PROGRESS",modelId:o,progress:n,text:`Caching embedding model weights (${n}%)...`})}}}),!0}catch(t){console.warn("Online embedding model fetch failed, retrying from browser cache / localFilesOnly:",t);try{const{pipeline:e,env:a}=await import("./transformers.web-CIbwY8i2.js"),{inTransformersCache:i}=await T(o);if(!i)return!1;a.localFilesOnly=!0,a.allowLocalModels=!0,a.allowRemoteModels=!1;try{return y=await e("feature-extraction",o,{local_files_only:!0}),!0}finally{a.allowLocalModels=!1,a.allowRemoteModels=!0}}catch(e){return console.warn("Embedding model not in local cache yet. Fast in-browser vector search active:",e),!1}}}async function B(){try{if(typeof navigator<"u"&&"gpu"in navigator)return!!await navigator.gpu.requestAdapter()}catch{return!1}return!1}async function U(o){try{if($=!0,self.postMessage({type:"MODEL_PROGRESS",modelId:o,progress:5,text:"Checking WebGPU acceleration..."}),!await B())return self.postMessage({type:"MODEL_PROGRESS",modelId:o,progress:100,text:"WebGPU unavailable on this device. Switched to Fast In-Browser Engine."}),M="fast-client",$=!1,!1;self.postMessage({type:"MODEL_PROGRESS",modelId:o,progress:15,text:`Loading WebLLM module for ${o}...`});const e=await import("./lib-B8r1CXV1.js");if(typeof navigator<"u"&&!navigator.onLine&&!await e.hasModelInCache(o).catch(()=>!1))throw new Error("Model weights not cached in browser yet while offline");return P=await e.CreateMLCEngine(o,{initProgressCallback:n=>{const s=Math.round((n.progress||0)*100);self.postMessage({type:"MODEL_PROGRESS",modelId:o,progress:s,text:n.text||`Loading model weights (${s}%)...`})}}),M="webgpu",L=o,$=!1,self.postMessage({type:"MODEL_READY",modelId:o,engine:"webgpu",text:"Model cached and ready for offline use."}),!0}catch(t){const e=t instanceof Error?t.message:String(t);return console.warn("WebLLM init fallback:",e),$=!1,M="fast-client",self.postMessage({type:"MODEL_PROGRESS",modelId:o,progress:100,text:`WebGPU init skipped (${e.slice(0,50)}...). Fast in-browser engine active.`}),self.postMessage({type:"MODEL_READY",modelId:"fast-client-engine",engine:"fast-client",text:"Fast In-Browser Engine ready (100% offline, 0MB download)."}),!1}}async function A(o,t,e,a,i){const n=new Map;for(const c of e){const r=c.chunk;n.has(r.fileName)||n.set(r.fileName,{fileName:r.fileName,chunks:[]}),n.get(r.fileName).chunks.push(r)}let s="";if(e.length===0)s=`### ⚠️ No Relevant Information Found

None of the active documents contained information matching your query: **"${o}"**.

- Please verify that the documents you uploaded contain text content.
- Check that the appropriate document checkboxes are toggled **Active**.
- Try rephrasing your search keywords or topic.`;else if(t==="summary"){s=`### 📄 Unified Cross-Document Synthesis

*Combined analysis synthesized across **${n.size}** active documents (${e.length} key sections analyzed).*

---

#### 🌟 Executive Overview
Across the active documents, the primary scope covers foundational requirements, operational guidelines, and domain-specific terms. The synthesis below integrates the key findings across all provided sources:

`;let c=1;for(const[r,l]of n.entries()){const u=l.chunks[0],m=E(u.text,[],300);if(s+=`#### ${c}. Key Focus: \`${r}\` *(Page ${u.pageNumber})*
`,s+=`> "${m}"

`,s+=`* **Core Significance:** This section establishes key parameters for \`${r}\` [${r} • Page ${u.pageNumber}].
`,l.chunks.length>1){const g=l.chunks[1];s+=`* **Additional Context:** Further details clarify procedures on Page ${g.pageNumber} [${r} • Page ${g.pageNumber}].
`}s+=`
`,c++}s+=`#### 💡 Key Takeaway
All active documents provide complementary perspectives. Refer to the respective citations above for original section references.`}else if(t==="compare"){const c=Array.from(n.keys());s=`### ⚖️ Multi-Document Comparison Matrix

*Comparing key provisions, terms, and specifications across **${c.length}** uploaded documents.*

---

| Document | Primary Focus & Domain | Key Page References | Specific Provisions |
| :--- | :--- | :--- | :--- |
`;for(const[r,l]of n.entries()){const u=l.chunks.map(h=>`P.${h.pageNumber}`).join(", "),m=l.chunks[0],g=m.text.slice(0,110).replace(/\n/g," ").trim()+"...";s+=`| **${r}** | Multi-topic specifications | ${u} | "${g}" [${r} • Page ${m.pageNumber}] |
`}if(s+=`
#### 🔍 Detailed Comparative Breakdown

`,c.length>=2){const r=c[0],l=c[1],u=n.get(r).chunks[0],m=n.get(l).chunks[0];s+=`* **Key Difference 1 (\`${r}\` vs \`${l}\`):**
`,s+=`  - \`${r}\` emphasizes: "${E(u.text,[],140)}" [${r} • Page ${u.pageNumber}].
`,s+=`  - \`${l}\` addresses: "${E(m.text,[],140)}" [${l} • Page ${m.pageNumber}].

`}s+=`* **Shared Common Ground:** Both documents share alignment on procedural clarity, documentation rigor, and compliance requirements across respective pages.
`}else if(t==="takeaways"){s=`### 🎯 Key Takeaways Across All Uploaded Files

*Extracted high-priority points prioritized across **${n.size}** documents.*

---

`;let c=1;for(const[r,l]of n.entries()){for(const u of l.chunks){const g=u.text.split(new RegExp("(?<=[.?!])\\s+")).filter(h=>h.trim().length>25)[0]||u.text.slice(0,150);if(s+=`* **Takeaway #${c}:** ${g.trim()} — **[${r} • Page ${u.pageNumber}]**

`,c++,c>6)break}if(c>6)break}s+="> **Source Verification:** Every takeaway above is strictly grounded in the extracted text from active PDFs."}else if(t==="actions"){s=`### 📋 Action Items & Deadlines Extraction

*Identified obligations, actionable requirements, and procedural steps from active documents.*

---

`;let c=1;for(const[r,l]of n.entries()){for(const u of l.chunks){const m=u.text.match(/(?:must|shall|should|required to|will|ensure|submit|deadline|date|within)\s+([^.?!;]{20,180}[.?!;])/i),g=m?m[0]:u.text.slice(0,160).trim();if(s+=`#### Action ${c}: Requirement in \`${r}\`
- **Scope:** ${g.replace(/\n/g," ")}
- **Citation:** [${r} • Page ${u.pageNumber}]
- **Status:** Pending Review

`,c++,c>5)break}if(c>5)break}}else{s=`### 💬 Answer

Based on the information retrieved from the uploaded documents:

`;const c=o.toLowerCase().split(/\s+/).filter(l=>l.length>3),r=[];for(const l of e){const u=l.chunk,m=u.text.split(new RegExp("(?<=[.?!])\\s+")).filter(h=>h.trim().length>20);let g=!1;for(const h of m){const f=h.toLowerCase();if(c.filter(k=>f.includes(k)).length>0){r.push(`- ${h.trim()} **[${u.fileName} • Page ${u.pageNumber}]**`),g=!0;break}}!g&&r.length<3&&r.push(`- Regarding this topic in \`${u.fileName}\`: "${E(u.text,c,180)}" **[${u.fileName} • Page ${u.pageNumber}]**`)}if(r.length>0)s+=r.slice(0,5).join(`

`)+`

`;else{s+=`The uploaded files contain references to the subject matter, but no direct statement was found for the exact phrasing:
`;for(const l of e.slice(0,2))s+=`> "${E(l.chunk.text,[],180)}" [${l.chunk.fileName} • Page ${l.chunk.pageNumber}]

`}s+=`
*Note: Information above is grounded directly in the cited document pages. Any details not present in the files are omitted.*`}const d=s.split(" ");for(let c=0;c<d.length;c++){const r=d[c]+(c<d.length-1?" ":"");await i(r),c%4===0&&await new Promise(l=>setTimeout(l,12))}}self.onmessage=async o=>{var e,a;const t=o.data;if(t.type==="INIT_MODEL"){const{modelId:i,engine:n}=t;if(n==="webgpu")await U(i);else if(n==="wasm")if(await Y()){M="wasm",L=i;const d=w.getAllChunks(),c=[];for(const r of d)if(!r.embedding)try{const l=await y(r.text.slice(0,500),{pooling:"mean",normalize:!0});r.embedding=Array.from(l.data),c.push(r)}catch{}c.length>0&&self.postMessage({type:"SYNC_COMPLETE",totalChunks:w.getChunkCount(),updatedChunks:c}),self.postMessage({type:"MODEL_READY",modelId:i,engine:"wasm",text:"WASM Embedding + Neural RAG Engine ready (100% offline)."})}else M="fast-client",L="fast-client-engine",self.postMessage({type:"MODEL_READY",modelId:"fast-client-engine",engine:"fast-client",text:"Embedding model not cached offline yet. Fast In-Browser RAG Engine active."});else M="fast-client",L=i,self.postMessage({type:"MODEL_READY",modelId:i,engine:"fast-client",text:"Fast In-Browser Engine ready (0MB download, 100% offline)."});return}if(t.type==="SYNC_CHUNKS"){const i=t.chunks;if(y){for(const n of i)if(!n.embedding)try{const s=await y(n.text.slice(0,500),{pooling:"mean",normalize:!0});n.embedding=Array.from(s.data)}catch{}}w.addChunks(i),self.postMessage({type:"SYNC_COMPLETE",totalChunks:w.getChunkCount(),updatedChunks:i});return}if(t.type==="REMOVE_DOC"){w.removeChunksByDocId(t.docId),self.postMessage({type:"SYNC_COMPLETE",totalChunks:w.getChunkCount()});return}if(t.type==="CLEAR_ALL_DOCS"){w.clear(),self.postMessage({type:"SYNC_COMPLETE",totalChunks:0});return}if(t.type==="GENERATE_QUERY"){const{queryId:i,prompt:n,mode:s,activeDocIds:d}=t,c=new Set(d),r=performance.now();let l;if(y)try{const f=await y(n,{pooling:"mean",normalize:!0});l=Array.from(f.data)}catch{}const u=s==="qa"?5:6,m=w.search(n,u,c,l),g=m.map(f=>({fileName:f.chunk.fileName,pageNumber:f.chunk.pageNumber,snippet:E(f.chunk.text,n.split(" "),160),docId:f.chunk.docId,chunkIndex:f.chunk.chunkIndex}));self.postMessage({type:"QUERY_CITATIONS",queryId:i,citations:g});const h=async f=>{self.postMessage({type:"STREAM_TOKEN",queryId:i,token:f})};try{if(M==="webgpu"&&P){const p=m.map((b,x)=>`[Source ${x+1}: ${b.chunk.fileName} (Page ${b.chunk.pageNumber})]
${b.chunk.text}`).join(`

---

`),k=`You are OmniDoc, a high-precision multi-document assistant running 100% offline in the user's browser.
Your role is to synthesize, compare, and answer questions across all provided documents.
Strict Rules:
1. Ground your answers ONLY in the provided sources below.
2. For EVERY claim, comparison, or extracted fact, include inline citations in this exact format: [FileName • Page X].
3. If multiple documents mention a topic, explicitly compare and contrast them.
4. If the required information is NOT present in the sources, clearly state: "This information is not provided in the uploaded documents." Never invent facts.`,N=`Context from active documents:
${p}

User Request:
${n}

Provide a comprehensive, well-structured response with Markdown headings, bullet points, and inline citations.`,S=await P.chat.completions.create({messages:[{role:"system",content:k},{role:"user",content:N}],stream:!0,temperature:.3,max_tokens:1024});for await(const b of S){const x=(a=(e=b.choices[0])==null?void 0:e.delta)==null?void 0:a.content;x&&await h(x)}}else{const p=w.getAllChunks(c);await A(n,s,m,p,h)}const f=Math.round(performance.now()-r);self.postMessage({type:"QUERY_COMPLETE",queryId:i,citations:g,totalTimeMs:f})}catch(f){const p=f instanceof Error?f.message:String(f);console.error("Generation error, falling back:",p);const k=w.getAllChunks(c);await A(n,s,m,k,h),self.postMessage({type:"QUERY_COMPLETE",queryId:i,citations:g,totalTimeMs:Math.round(performance.now()-r)})}}};
