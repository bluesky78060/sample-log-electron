class m{constructor(t){this.searchBtn=t.searchBtn,this.postcodeInput=t.postcodeInput,this.roadInput=t.roadInput,this.detailInput=t.detailInput,this.hiddenInput=t.hiddenInput,this.modal=t.modal,this.closeBtn=t.closeBtn,this.container=t.container,this._page=1,this._pageSize=10,this._lastKeyword="",this._total=0,this._items=[],this._searchSeq=0,this._inflight=null,this._closeTimer=null,this._uiReady=!1,this.init()}init(){if(this.closeBtn&&this.closeBtn.addEventListener("click",()=>this.closeModal()),this.modal){const t=this.modal.querySelector(".modal-overlay");t&&t.addEventListener("click",()=>this.closeModal())}if(this.searchBtn&&this.searchBtn.addEventListener("click",()=>this.openSearch()),!this._delegateBound){this._delegateBound=!0;const t=this.searchBtn,i=t&&t.id||"searchAddressBtn";document.addEventListener("click",s=>{s.target&&s.target.closest&&s.target.closest("#"+i)&&(this.modal&&!this.modal.classList.contains("hidden")||this.openSearch())})}this.detailInput&&this.detailInput.addEventListener("input",()=>this.updateFullAddress())}openSearch(){var t;if(!this.container){alert("주소 검색 컨테이너가 존재하지 않습니다.");return}if(!window.JusoService||!((t=window.electronAPI)!=null&&t.jusoSearch)){alert("juso 주소 검색은 데스크톱(Electron) 환경에서만 사용 가능합니다.");return}this.modal&&this.modal.classList.remove("hidden"),this._closeTimer&&(clearTimeout(this._closeTimer),this._resetSearchState()),this._renderSearchUI(),setTimeout(()=>{const i=this.container.querySelector(".juso-search-input");i&&i.focus()},50)}_renderSearchUI(){if(this._uiReady&&this.container.querySelector(".juso-search-input"))return;const t=["봉화군 삼계리","봉화초등학교","봉화군청"],i="juso-"+Math.random().toString(36).slice(2,8);this.container.innerHTML=`
            <div class="juso-search-wrap" data-id="${i}">
                <div class="juso-search-row">
                    <input type="text" class="juso-search-input"
                        placeholder="도로명/지번/건물명 검색 (예: 봉화군 삼계리)"
                        autocomplete="off" maxlength="80">
                    <button type="button" class="juso-search-btn">검색</button>
                </div>
                <div class="juso-search-hint">예: ${t.map(n=>`<button type="button" class="juso-example" data-q="${n}">${n}</button>`).join(", ")}</div>
                <div class="juso-search-status" aria-live="polite"></div>
                <ul class="juso-search-results"></ul>
                <div class="juso-search-pager">
                    <button type="button" class="juso-page-prev" disabled>← 이전</button>
                    <span class="juso-page-info">0 건</span>
                    <button type="button" class="juso-page-next" disabled>다음 →</button>
                </div>
            </div>
        `;const s=this.container.querySelector(".juso-search-input"),a=this.container.querySelector(".juso-search-btn"),e=this.container.querySelector(".juso-search-results"),r=this.container.querySelector(".juso-page-prev"),u=this.container.querySelector(".juso-page-next"),c=(n=1)=>{const o=(s.value||"").trim();o&&(this._lastKeyword=o,this._page=n,this._runSearch())};a.addEventListener("click",()=>c(1)),s.addEventListener("keydown",n=>{n.key==="Enter"&&(n.preventDefault(),c(1))}),r.addEventListener("click",()=>{this._page>1&&c(this._page-1)}),u.addEventListener("click",()=>{const n=Math.max(1,Math.ceil(this._total/this._pageSize));this._page<n&&c(this._page+1)}),this.container.querySelector(".juso-search-hint").addEventListener("click",n=>{const o=n.target.closest(".juso-example");o&&(s.value=o.dataset.q,c(1),s.focus())}),e.addEventListener("click",n=>{const o=n.target.closest("li[data-idx]");if(!o)return;const l=Number(o.dataset.idx),h=this._items[l];h&&this._onJusoSelected(h)}),e.addEventListener("keydown",n=>{if(n.key!=="Enter")return;const o=document.activeElement;if(o&&o.dataset&&o.dataset.idx!==void 0){n.preventDefault();const l=Number(o.dataset.idx),h=this._items[l];h&&this._onJusoSelected(h)}}),this._uiReady=!0}async _runSearch(){const t=this.container.querySelector(".juso-search-status"),i=this.container.querySelector(".juso-search-results"),s=this.container.querySelector(".juso-page-prev"),a=this.container.querySelector(".juso-page-next"),e=this.container.querySelector(".juso-page-info"),r=this.container.querySelector(".juso-search-btn"),u=this._lastKeyword,c=this._page;if(this._inflight&&this._inflight.keyword===u&&this._inflight.page===c)return;const n=++this._searchSeq;this._inflight={keyword:u,page:c},r&&(r.disabled=!0),t.textContent="검색 중...",i.innerHTML="",s.disabled=!0,a.disabled=!0;try{const o=await window.JusoService.search(u,{page:c,size:this._pageSize});if(n!==this._searchSeq)return;if(!o.ok){t.textContent=`오류: ${o.error||"검색 실패"}`,e.textContent="0 건",this._items=[],this._total=0;return}if(this._items=o.items||[],this._total=Number(o.total)||0,this._items.length===0){t.textContent="검색 결과가 없습니다.",e.textContent="0 건";return}t.textContent="",this._renderResults(i);const l=Math.max(1,Math.ceil(this._total/this._pageSize));e.textContent=`${this._total.toLocaleString()} 건 (${this._page}/${l})`,s.disabled=this._page<=1,a.disabled=this._page>=l}catch(o){if(n!==this._searchSeq)return;t.textContent=`오류: ${(o==null?void 0:o.message)||"알 수 없는 오류"}`}finally{n===this._searchSeq&&(this._inflight=null,r&&(r.disabled=!1))}}_renderResults(t){var a;const i=((a=window.sanitize)==null?void 0:a.escapeHTML)||(e=>String(e??"").replace(/[&<>"']/g,r=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[r])),s=this._items.map((e,r)=>{const u=i(e.roadAddr||e.roadAddrPart1||""),c=i(e.jibunAddr||""),n=i(e.zipNo||""),o=i(e.bdNm||"");return`
                <li data-idx="${r}" tabindex="0">
                    <div class="juso-item-road">
                        <span class="juso-zip">[${n}]</span>
                        <strong>${u}</strong>
                        ${o?`<span class="juso-bdnm">(${o})</span>`:""}
                    </div>
                    <div class="juso-item-jibun">지번: ${c}</div>
                </li>
            `}).join("");t.innerHTML=s}_onJusoSelected(t){const i=String(t.bdKdcd||"")==="1",s={zonecode:t.zipNo||"",roadAddress:t.roadAddr||t.roadAddrPart1||"",jibunAddress:t.jibunAddr||"",bname:t.liNm||t.emdNm||"",buildingName:t.bdNm||"",apartment:i?"Y":"N",sido:t.siNm||"",sigungu:t.sggNm||""};this.onAddressSelected(s)}onAddressSelected(t){const i=t.roadAddress||"";let s="";t.bname&&/[동로가]$/.test(t.bname)&&(s+=t.bname),t.buildingName&&t.apartment==="Y"&&(s+=s!==""?", "+t.buildingName:t.buildingName),s!==""&&(s=" ("+s+")"),this.postcodeInput&&(this.postcodeInput.value=t.zonecode||""),this.roadInput&&(this.roadInput.value=i+s),this.detailInput&&this.detailInput.focus(),this.updateFullAddress(),this.closeModal()}closeModal(){this.modal&&this.modal.classList.add("hidden"),this._searchSeq++,this._inflight=null,clearTimeout(this._closeTimer),this._closeTimer=setTimeout(()=>this._resetSearchState(),100)}_resetSearchState(){this._closeTimer=null,this.container&&(this.container.innerHTML=""),this._uiReady=!1,this._items=[],this._page=1,this._total=0,this._lastKeyword=""}updateFullAddress(){var a,e,r;if(!this.hiddenInput)return;const t=((a=this.postcodeInput)==null?void 0:a.value)||"",i=((e=this.roadInput)==null?void 0:e.value)||"",s=((r=this.detailInput)==null?void 0:r.value)||"";t&&i?this.hiddenInput.value=`(${t}) ${i}${s?" "+s:""}`:this.hiddenInput.value=""}clear(){this.postcodeInput&&(this.postcodeInput.value=""),this.roadInput&&(this.roadInput.value=""),this.detailInput&&(this.detailInput.value=""),this.hiddenInput&&(this.hiddenInput.value="")}setValue(t,i,s){this.postcodeInput&&(this.postcodeInput.value=t||""),this.roadInput&&(this.roadInput.value=i||""),this.detailInput&&(this.detailInput.value=s||""),this.updateFullAddress()}}(function(){if(typeof document>"u"||document.getElementById("juso-search-style"))return;const t=document.createElement("style");t.id="juso-search-style",t.textContent=`
        .juso-search-wrap { display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
        .juso-search-row { display: flex; gap: 6px; }
        .juso-search-input { flex: 1; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 6px; font-size: 14px; outline: none; }
        .juso-search-input:focus { border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,0.2); }
        .juso-search-btn { padding: 8px 14px; background: #2563eb; color: #fff; border: 0; border-radius: 6px; cursor: pointer; font-weight: 500; }
        .juso-search-btn:hover { background: #1d4ed8; }
        .juso-search-hint { font-size: 12px; color: #6b7280; }
        .juso-example { font: inherit; padding: 0; background: none; border: 0; color: #2563eb; cursor: pointer; text-decoration: underline; }
        .juso-example:hover { color: #1d4ed8; }
        .juso-example:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; border-radius: 2px; }
        .juso-search-status { min-height: 18px; font-size: 12px; color: #6b7280; }
        .juso-search-results { list-style: none; padding: 0; margin: 0; max-height: 360px; overflow-y: auto; border: 1px solid #e5e7eb; border-radius: 6px; }
        .juso-search-results:empty { border: 0; }
        .juso-search-results li { padding: 10px 12px; border-bottom: 1px solid #f3f4f6; cursor: pointer; outline: none; }
        .juso-search-results li:last-child { border-bottom: 0; }
        .juso-search-results li:hover, .juso-search-results li:focus { background: #eff6ff; }
        .juso-item-road { font-size: 14px; color: #111827; }
        .juso-item-road strong { font-weight: 600; }
        .juso-zip { display: inline-block; min-width: 50px; color: #2563eb; font-size: 12px; margin-right: 4px; }
        .juso-bdnm { color: #6b7280; font-size: 12px; margin-left: 4px; }
        .juso-item-jibun { font-size: 12px; color: #6b7280; margin-top: 2px; }
        .juso-search-pager { display: flex; justify-content: space-between; align-items: center; padding-top: 4px; font-size: 13px; }
        .juso-search-pager button { padding: 4px 10px; background: #f3f4f6; border: 1px solid #d1d5db; border-radius: 4px; cursor: pointer; }
        .juso-search-pager button:disabled { opacity: 0.4; cursor: not-allowed; }
        .juso-page-info { color: #6b7280; }
        /* 다크 모드 */
        [data-theme="dark"] .juso-search-input { background: #1f2937; color: #f9fafb; border-color: #374151; }
        [data-theme="dark"] .juso-search-input:focus { border-color: #60a5fa; }
        [data-theme="dark"] .juso-search-hint, [data-theme="dark"] .juso-search-status, [data-theme="dark"] .juso-page-info, [data-theme="dark"] .juso-item-jibun, [data-theme="dark"] .juso-bdnm { color: #9ca3af; }
        [data-theme="dark"] .juso-search-results { border-color: #374151; }
        [data-theme="dark"] .juso-search-results li { border-color: #1f2937; color: #e5e7eb; }
        [data-theme="dark"] .juso-search-results li:hover, [data-theme="dark"] .juso-search-results li:focus { background: #1e3a8a; }
        [data-theme="dark"] .juso-item-road { color: #f9fafb; }
        [data-theme="dark"] .juso-search-pager button { background: #1f2937; border-color: #374151; color: #e5e7eb; }
        [data-theme="dark"] .juso-example { color: #60a5fa; }
        [data-theme="dark"] .juso-example:hover { color: #93c5fd; }
        [data-theme="dark"] .juso-zip { color: #60a5fa; }
    `,document.head.appendChild(t)})();window.AddressManager=m;const f=["서울특별시","부산광역시","대구광역시","인천광역시","광주광역시","대전광역시","울산광역시","세종특별자치시","경기도","강원특별자치도","강원도","충청북도","충청남도","전라북도","전북특별자치도","전라남도","경상북도","경상남도","제주특별자치도"],p={서울:"서울특별시",부산:"부산광역시",대구:"대구광역시",인천:"인천광역시",광주:"광주광역시",대전:"대전광역시",울산:"울산광역시",세종:"세종특별자치시",경기:"경기도",강원:"강원특별자치도",충북:"충청북도",충남:"충청남도",전북:"전북특별자치도",전남:"전라남도",경북:"경상북도",경남:"경상남도",제주:"제주특별자치도"};function g(d){return d?f.includes(d)?d:p[d]||d:""}function b(d){if(!d||d==="-")return{sido:"",sigungu:"",eupmyeondong:"",rest:""};d=d.replace(/^\(\d{5}\)\s*/,"").trim();let t="",i="",s="",a="";const e=d.split(/\s+/);if(e.length>0){const r=e[0];f.includes(r)?(t=r,e.shift()):p[r]&&(t=p[r],e.shift())}return e.length>0&&/(시|군|구)$/.test(e[0])&&(i=e.shift()??"",e.length>0&&/구$/.test(e[0])&&(i+=" "+e.shift())),e.length>0&&/(읍|면|동|리|가)$/.test(e[0])&&(s=e.shift()??""),a=e.join(" "),{sido:t,sigungu:i,eupmyeondong:s,rest:a}}window.parseAddressParts=b;window.SIDO_LIST=f;window.SIDO_SHORT_MAP=p;window.expandSido=g;
