import"./modulepreload-polyfill-B5Qt9EMX.js";/* empty css                        */import{p as N}from"./logger-CIFQ19Pl.js";import"./storage-manager-DVc4x-3d.js";import"./firestore-db-CjI3aV8z.js";import"./sync-utils-Cp1-ScXJ.js";import"./cache-manager-Dtog2nkz.js";window.CacheManager&&CacheManager.checkAndAutoClean();(function(){const t=localStorage.getItem("app_org_name");if(t){const n=document.getElementById("orgNameDisplay");n&&(n.textContent=t)}})();(async function(){var n,s;const t=document.getElementById("appVersion");if((n=window.electronAPI)!=null&&n.getVersion)try{const e=await window.electronAPI.getVersion();e&&(t.textContent="v"+e)}catch(e){(((s=window.logger)==null?void 0:s.info)||console.info)("버전 정보 가져오기 실패:",e)}})();(async function(){const t=document.getElementById("syncStatus");window.storageManager&&await window.storageManager.init()==="cloud"&&(t.style.display="block",h())})();function h(){const t=document.getElementById("syncStatus");if(!t||!window.storageManager)return;const n=window.storageManager.getStatus(),s=t.querySelector(".sync-icon"),e=t.querySelector(".sync-text");n.isOnline?(s.textContent="☁️",e.textContent="클라우드 동기화",t.style.color="#22c55e"):(s.textContent="📴",e.textContent="오프라인 모드",t.style.color="#f59e0b")}window.addEventListener("online",h);window.addEventListener("offline",h);const f=[{type:"soil",name:"토양",icon:"🌱",storagePrefix:"soilSampleLogs"},{type:"water",name:"수질분석",icon:"💧",storagePrefix:"waterSampleLogs"},{type:"compost",name:"퇴·액비",icon:"🐄",storagePrefix:"compostSampleLogs"},{type:"heavyMetal",name:"토양 중금속",icon:"⚗️",storagePrefix:"heavyMetalSampleLogs"},{type:"pesticide",name:"잔류농약",icon:"🧪",storagePrefix:"pesticideSampleLogs"}],B=2020,p=document.getElementById("syncBtn"),y=document.getElementById("syncModal"),A=document.getElementById("syncModalBody"),w=document.getElementById("syncModalClose"),v=document.getElementById("syncModalOk");function S(){y.classList.remove("show")}w==null||w.addEventListener("click",S);v==null||v.addEventListener("click",S);y==null||y.addEventListener("click",t=>{t.target===y&&S()});async function F(){var a,i,g,E,L,$,I,C;if(!((a=window.firestoreDb)!=null&&a.isEnabled())&&(i=window.firebaseConfig)!=null&&i.initialize)try{await window.firebaseConfig.initialize()&&await((g=window.firestoreDb)==null?void 0:g.init())}catch(c){(((E=window.logger)==null?void 0:E.warn)||console.warn)("Firebase 초기화 실패:",c)}if(!((L=window.firestoreDb)!=null&&L.isEnabled())){alert(`Firebase가 설정되지 않았습니다.
설정 페이지에서 인증 파일을 등록해주세요.`);return}p.classList.add("syncing");const t=new Date().getFullYear(),n=[],s=f.length*(t-B+1);let e=0;H(f);try{for(let c=0;c<f.length;c++){const r=f[c];let m=0,M=[];D(c,"syncing","동기화 중...");for(let l=B;l<=t;l++){try{const u=window.firestoreDb;let d,P=!1;if(typeof u.getAllWithMeta=="function"){const o=await u.getAllWithMeta(r.type,l);d=o!=null&&o.error?null:o==null?void 0:o.documents,P=(o==null?void 0:o.fromCache)===!0}else d=await u.getAll(r.type,l);const b=`${r.storagePrefix}_${l}`;if(d&&d.length>0){let o=[];try{const x=JSON.parse(localStorage.getItem(b)||"[]");Array.isArray(x)&&(o=x)}catch{}const k=($=window.SyncUtils)!=null&&$.mergeCloudData?window.SyncUtils.mergeCloudData(o,d,{fromCache:P}).data:d;localStorage.setItem(b,JSON.stringify(k)),m+=d.length,M.push({year:l,count:d.length})}}catch(u){(((I=window.logger)==null?void 0:I.error)||console.error)(`${r.name} ${l}년 동기화 오류:`,u)}e++,W(e,s,`${r.name} ${l}년...`)}const T=m>0?`${m}건 완료`:"데이터 없음";D(c,m>0?"success":"",T),n.push({type:r.type,name:r.name,icon:r.icon,totalCount:m,yearsWithData:M,success:!0})}_(n)}catch(c){(((C=window.logger)==null?void 0:C.error)||console.error)("동기화 오류:",c),alert("동기화 중 오류가 발생했습니다: "+c.message)}finally{p.classList.remove("syncing")}}function H(t){let n=`
        <div class="sync-progress">
            <div class="sync-progress-text">
                <span id="syncProgressLabel">준비 중...</span>
                <span id="syncProgressPercent">0%</span>
            </div>
            <div class="sync-progress-bar">
                <div class="sync-progress-fill" id="syncProgressFill"></div>
            </div>
        </div>
    `;t.forEach((s,e)=>{n+=`
            <div class="sync-result-item" id="syncItem${e}">
                <div class="sync-result-type">
                    <span>${escapeHTML(s.icon)}</span>
                    <span>${escapeHTML(s.name)}</span>
                </div>
                <div class="sync-result-count" id="syncStatus${e}">대기 중</div>
            </div>
        `}),A.innerHTML=n,y.classList.add("show")}function W(t,n,s){const e=Math.round(t/n*100),a=document.getElementById("syncProgressFill"),i=document.getElementById("syncProgressLabel"),g=document.getElementById("syncProgressPercent");a&&(a.style.width=`${e}%`),i&&(i.textContent=s),g&&(g.textContent=`${e}%`)}function D(t,n,s){const e=document.getElementById(`syncItem${t}`),a=document.getElementById(`syncStatus${t}`);e&&(e.className=`sync-result-item ${n}`),a&&(a.className=`sync-result-count ${n}`,a.textContent=s)}function _(t){let n=0,s="";t.forEach(e=>{n+=e.totalCount;const a=e.totalCount>0?"success":"";e.yearsWithData.length>0&&e.yearsWithData.map(i=>`${i.year}년: ${i.count}건`).join(", "),s+=`
            <div class="sync-result-item">
                <div class="sync-result-type">
                    <span>${escapeHTML(e.icon)}</span>
                    <span>${escapeHTML(e.name)}</span>
                </div>
                <div class="sync-result-count ${a}">
                    ${e.totalCount>0?`${e.totalCount}건 동기화`:"데이터 없음"}
                </div>
            </div>
        `}),s+=`
        <div class="sync-result-item" style="margin-top: 1rem; background: linear-gradient(135deg, #22c55e20, #3b82f620);">
            <div class="sync-result-type">
                <span>📊</span>
                <span><strong>총 동기화</strong></span>
            </div>
            <div class="sync-result-count success">
                <strong>${n}건</strong>
            </div>
        </div>
    `,A.innerHTML=s,y.classList.add("show")}p==null||p.addEventListener("click",F);window.DOMPurify=N;
