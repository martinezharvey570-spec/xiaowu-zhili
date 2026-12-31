var h,v,w;async function load_users(){try{if((me==null?void 0:me.role)!=="admin"){toast("\u4EC5\u7BA1\u7406\u5458\u53EF\u4EE5\u7BA1\u7406\u7528\u6237");return}let o=await api("/users"),e=($("userSearch").value||"").toLowerCase();o=o.filter(t=>(t.username+t.display_name+t.role).toLowerCase().includes(e)),$("userList").innerHTML=o.map(t=>`<div class="taskrow user-row is-tight" data-glass="2">
            <span class="tag">${t.role==="admin"?"\u7BA1\u7406\u5458":"\u5B66\u751F"}</span>
            <div class="tasktext">
              <b>${esc(t.display_name)}</b>
              <small>\u7528\u6237\u540D\uFF1A${esc(t.username)} \xB7 \u6CE8\u518C\uFF1A${date(t.created_at)}</small>
            </div>
            <div class="user-row-ops">
              <select data-role="${t.id}" data-xz-purpose="form" ${t.id===me.id?"disabled":""}>
                <option value="student" ${t.role==="student"?"selected":""}>\u5B66\u751F</option>
                <option value="admin" ${t.role==="admin"?"selected":""}>\u7BA1\u7406\u5458</option>
              </select>
              <button type="button" class="outline" data-reset-pwd="${t.id}" data-uname="${esc(t.display_name)}">${ico("key","ico-xs")}\u91CD\u7F6E\u5BC6\u7801</button>
              ${t.id===(me==null?void 0:me.id)?'<span class="muted user-self-tag">\u5F53\u524D\u8D26\u53F7</span>':`<button class="danger" data-delete-user="${t.id}">\u5220\u9664\u7528\u6237</button>`}
            </div>
          </div>`).join("")||'<p class="muted">\u6682\u65E0\u7528\u6237\u3002</p>',typeof enhance_selects=="function"&&enhance_selects($("userList")),document.querySelectorAll("[data-role]").forEach(t=>{t.onchange=async()=>{try{await api("/users/"+t.dataset.role,{method:"PATCH",body:JSON.stringify({role:t.value})}),toast("\u89D2\u8272\u5DF2\u66F4\u65B0"),load_users()}catch(a){toast(a.message),load_users()}}}),document.querySelectorAll("[data-reset-pwd]").forEach(t=>{t.onclick=async()=>{const a=Number(t.dataset.resetPwd),s=t.dataset.uname||"\u8BE5\u7528\u6237",i=await ui_prompt(`\u8BF7\u8F93\u5165\u7528\u6237\u201C${s}\u201D\u7684\u65B0\u5BC6\u7801\uFF08\u81F3\u5C11 8 \u4F4D\uFF09\uFF1A`,{title:"\u91CD\u7F6E\u7528\u6237\u5BC6\u7801",placeholder:"\u8F93\u5165\u81F3\u5C11 8 \u4F4D\u65B0\u5BC6\u7801",type:"password",minLength:8});if(i){if(i.length<8)return toast("\u5BC6\u7801\u957F\u5EA6\u81F3\u5C11\u9700\u8981 8 \u4F4D");try{await api("/users/"+a,{method:"PATCH",body:JSON.stringify({reset_password:i})}),toast(`\u5DF2\u91CD\u7F6E\u201C${s}\u201D\u7684\u767B\u5F55\u5BC6\u7801`)}catch(c){toast(c.message)}}}}),document.querySelectorAll("[data-delete-user]").forEach(t=>{t.onclick=async()=>{var c;const a=Number(t.dataset.deleteUser);if(a===Number(me.id))return toast("\u4E0D\u80FD\u5220\u9664\u5F53\u524D\u767B\u5F55\u7684\u8D26\u53F7");const s=t.closest(".user-row"),i=((c=s==null?void 0:s.querySelector(".tasktext b"))==null?void 0:c.textContent)||"\u8BE5\u7528\u6237";if(await ui_confirm(`\u786E\u5B9A\u5220\u9664\u7528\u6237\u201C${i}\u201D\u5417\uFF1F\u8BE5\u7528\u6237\u7684\u5F85\u529E\u4E5F\u4F1A\u5220\u9664\uFF0C\u6B64\u64CD\u4F5C\u4E0D\u53EF\u64A4\u9500\u3002`,{title:"\u5220\u9664\u7528\u6237",danger:!0})){t.disabled=!0;try{const l=await api("/users/"+a,{method:"DELETE"});toast(l.message||"\u7528\u6237\u5220\u9664\u6210\u529F"),await load_users(),await load_stats()}catch(l){toast(l.message),t.disabled=!1}}}})}catch(o){toast(o.message)}}async function load_stats(){var o;try{$("aNotices")&&($("aNotices").textContent==="0"||!$("aNotices").textContent.trim())&&($("aNotices").textContent="\u2014"),$("aStudents")&&($("aStudents").textContent==="0"||!$("aStudents").textContent.trim())&&($("aStudents").textContent="\u2014"),$("aCompletion")&&($("aCompletion").textContent==="0%"||!$("aCompletion").textContent.trim())&&($("aCompletion").textContent="\u2014");const e=await api("/stats")||{};apply_kb_count(e.knowledge_files,e.knowledge_chunks);const t=n=>n!=null&&n!==""&&Number.isFinite(Number(n)),a=(n,_="\u2014")=>t(n)?String(Number(n)):_,s=(n,_=0)=>t(n)?Number(n):_,i=s(e.knowledge_files,kb_total),c=s(e.knowledge_chunks),l=s(e.student_count),b=s(e.user_count,l),d=s(e.task_count,s(e.pending_count)+s(e.completed_count)),u=s(e.pending_count),r=s(e.completed_count),m=t(e.completion_rate)?Math.max(0,Math.min(100,Math.round(Number(e.completion_rate)))):d?Math.round(r/d*100):0,p=t(e.completion_rate)||d>0;$("aNotices").textContent=a(e.notice_count),$("aStudents").textContent=a(e.student_count),$("aCompletion").textContent=p?`${m}%`:"\u2014";const g=n=>d?Math.round(n/d*1e3)/10:0;$("statsDetails").innerHTML=`
      <div class="stat-dash">
        <div class="stat-ring-box">
          <div class="stat-ring">
            <svg viewBox="0 0 44 44" role="img" aria-label="\u4EFB\u52A1\u5B8C\u6210\u7387 ${p?m+"%":"\u6682\u65E0\u6570\u636E"}">
              <circle class="ring-track" cx="22" cy="22" r="18"/>
              ${p?`<circle class="ring-fill" cx="22" cy="22" r="18" pathLength="100" style="stroke-dasharray:${m} 100"/>`:""}
            </svg>
            <div class="ring-label"><b>${p?m+"%":"\u2014"}</b><small>\u4EFB\u52A1\u5B8C\u6210\u7387</small></div>
          </div>
          <p class="stat-ring-note">\u5DF2\u5B8C\u6210 ${r} \u9879 \xB7 \u5F85\u5904\u7406 ${u} \u9879</p>
        </div>

        <div class="stat-metrics">
          <div class="stat-metric">
            <span>\u8D26\u53F7\u603B\u6570</span>
            <b>${a(e.user_count,String(b))}</b>
            <small>\u542B\u5B66\u751F ${a(e.student_count,String(l))} \u4EBA</small>
          </div>
          <div class="stat-metric">
            <span>\u4EFB\u52A1\u603B\u6570</span>
            <b>${a(e.task_count,String(d))}</b>
            <small>\u5F85\u5904\u7406 ${a(e.pending_count,String(u))} \xB7 \u5DF2\u5B8C\u6210 ${a(e.completed_count,String(r))}</small>
          </div>
          <div class="stat-metric">
            <span>\u5185\u7F6E\u6821\u89C4\u5236\u5EA6\u5E93</span>
            <b>${i||"\u2014"}</b>
            <small>${c?`\u542B ${c} \u8282\u5236\u5EA6\u7AE0\u8282\u6761\u6B3E`:"\u5B66\u6821\u89C4\u7AE0\u5236\u5EA6\u4E0E\u529E\u4E8B\u6307\u5357"}</small>
          </div>
        </div>
      </div>

      <div class="stat-bars">
        <div class="stat-bar-head"><span>\u4EFB\u52A1\u6784\u6210</span><small>\u5171 ${d} \u9879</small></div>
        <div class="stat-bar">
          <i class="bar-done" style="width:${g(r)}%"></i>
          <i class="bar-open" style="width:${g(u)}%"></i>
        </div>
        <div class="stat-bar-legend">
          <span><i class="dot done"></i>\u5DF2\u5B8C\u6210 ${r}</span>
          <span><i class="dot open"></i>\u5F85\u5904\u7406 ${u}</span>
        </div>
      </div>`,(o=window.load_gov_insights)==null||o.call(window)}catch(e){toast(e.message)}}(h=$("userSearch"))==null||h.addEventListener("input",()=>load_users()),(v=$("reloadUsers"))==null||v.addEventListener("click",load_users),(w=$("reloadStats"))==null||w.addEventListener("click",load_stats),window.__xzAdminLoaded=!0;