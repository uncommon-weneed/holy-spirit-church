/* 성령의교회 (구 순복음한사랑교회 · 울산 언양) 프론트엔드 앱
 * 회원 가입·승인·등급 관리 / 블로그형 에디터 / 관리자 즉시 수정(Inline CMS) /
 * 온라인 헌금 확인서 / 실시간 성도 톡 / iPhone(iOS Safari)·인앱 브라우저 완벽 호환
 */
"use strict";

const state = {
  isAdmin: false,
  isStaff: false,
  currentUser: null,
  pendingMemberCount: 0,
  newRequestCount: 0,
  newOfferingCount: 0,
  settings: {},
  posts: [],
  prayers: [],
  activeTab: "home",
  aboutSub: "intro",
  worshipCat: "전체",
  commCat: "전체",
  currentPostId: null,
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth() + 1,
  pickerYear: new Date().getFullYear(),
  pendingFiles: [],
  keepImages: [],
  lightboxImages: [],
  lightboxIdx: 0,
  chatTimer: null,
  chatLastId: 0,
  activeSlotKey: "",
  deferredInstallPrompt: null,
  compatMode: "",
};

const OFFERING_TYPES = [
  "십일조", "주일헌금", "감사헌금", "해외선교헌금", "구제헌금",
  "절기감사(부활/맥추/추수/성탄)", "생일감사", "일천번제", "목적헌금"
];

// ============================================================================
// [유틸리티: 토스트, 복사, XSS 이스케이프, 블로그 마크다운 렌더, 유튜브 파서]
// ============================================================================
function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(msg, type = "info") {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast-item ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(-8px)";
    setTimeout(() => el.remove(), 220);
  }, 3000);
}

async function copyText(text, successMsg = "복사되었습니다") {
  if (!text) return;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    showToast(successMsg, "success");
  } catch (_) {
    showToast("복사에 실패했습니다. 길게 눌러 복사해 주세요.", "error");
  }
}

function extractYoutubeId(url) {
  if (!url) return "";
  const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}

function renderMarkdownLite(raw) {
  const safe = esc(raw || "");
  const lines = safe.split(/\r?\n/);
  let out = [];
  let inList = false;

  const inlineFmt = (str) =>
    str
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("- ")) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inlineFmt(trimmed.slice(2))}</li>`);
      continue;
    } else if (inList) {
      out.push("</ul>");
      inList = false;
    }

    if (trimmed === "---") {
      out.push("<hr />");
    } else if (trimmed.startsWith("## ")) {
      out.push(`<h2>${inlineFmt(trimmed.slice(3))}</h2>`);
    } else if (trimmed.startsWith("&gt; ")) {
      out.push(`<blockquote>${inlineFmt(trimmed.slice(5))}</blockquote>`);
    } else if (trimmed === "") {
      out.push("<br />");
    } else {
      out.push(`<p style="margin:0 0 8px;">${inlineFmt(line)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

function stripMd(text) {
  return String(text || "").replace(/^##\s+/gm, "").replace(/^>\s+/gm, "").replace(/\*\*/g, "").replace(/\n+/g, " ").trim();
}

function estimateReadMin(text) {
  const len = String(text || "").trim().length;
  return Math.max(1, Math.round(len / 420));
}

// iPhone / 구형 Safari 호환 이미지 압축 (WebP 미지원 시 자동 JPEG 폴백)
async function compressImage(file, maxDim = 1600, quality = 0.82) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
        else { w = Math.round((w * maxDim) / h); h = maxDim; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);

      canvas.toBlob((blob) => {
        if (blob && blob.type === "image/webp" && blob.size > 0) {
          resolve(new File([blob], "photo.webp", { type: "image/webp" }));
        } else {
          canvas.toBlob((jpgBlob) => {
            if (jpgBlob && jpgBlob.size > 0) {
              resolve(new File([jpgBlob], "photo.jpg", { type: "image/jpeg" }));
            } else {
              resolve(file);
            }
          }, "image/jpeg", quality);
        }
      }, "image/webp", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

async function apiFetch(url, opts = {}) {
  const res = await fetch(url, { credentials: "same-origin", ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청 처리에 실패했습니다 (${res.status})`);
  return data;
}

// ============================================================================
// [브라우저 호환성 감지: 카카오톡/네이버 인앱, iOS Safari PWA]
// ============================================================================
function initBrowserCompat() {
  const ua = navigator.userAgent || "";
  const isInApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  const banner = document.getElementById("compatBanner");
  const textEl = document.getElementById("compatBannerText");
  const btnEl = document.getElementById("compatActionBtn");
  if (!banner || sessionStorage.getItem("hs_compat_dismissed") === "1") return;

  if (isInApp) {
    state.compatMode = "inapp";
    textEl.textContent = "카카오톡·네이버 인앱 브라우저에서는 앱 설치와 알림이 제한될 수 있습니다.";
    btnEl.textContent = "외부 브라우저로 열기";
    banner.classList.add("show");
  } else if (isIOS && !isStandalone) {
    state.compatMode = "ios";
    textEl.textContent = "아이폰 홈 화면에 성령의교회 앱을 추가하면 알림과 빠른 접속이 가능합니다.";
    btnEl.textContent = "추가 방법 보기";
    banner.classList.add("show");
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (!isStandalone && !isInApp) {
      state.compatMode = "android_install";
      textEl.textContent = "성령의교회 홈페이지를 스마트폰 앱처럼 바로 설치하실 수 있습니다.";
      btnEl.textContent = "앱 바로 설치";
      banner.classList.add("show");
    }
  });
}

async function handleCompatAction() {
  if (state.compatMode === "inapp") {
    const ua = navigator.userAgent || "";
    const curUrl = location.href;
    if (/KAKAOTALK/i.test(ua)) {
      location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(curUrl)}`;
      return;
    }
    await copyText(curUrl, "주소를 복사했습니다. Safari나 Chrome에 붙여넣어 열어주세요.");
  } else if (state.compatMode === "ios") {
    openInstallGuideModal();
  } else if (state.compatMode === "android_install" && state.deferredInstallPrompt) {
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice.catch(() => {});
    state.deferredInstallPrompt = null;
    dismissCompatBanner();
  }
}

function dismissCompatBanner() {
  sessionStorage.setItem("hs_compat_dismissed", "1");
  document.getElementById("compatBanner")?.classList.remove("show");
}

function openInstallGuideModal() { openModal("installGuideModal"); }

// ============================================================================
// [초기화 & 부트스트랩]
// ============================================================================
async function bootstrap() {
  try {
    const data = await apiFetch("/api/bootstrap");
    state.isAdmin = Boolean(data.isAdmin);
    state.isStaff = Boolean(data.isStaff);
    state.currentUser = data.currentUser || null;
    state.pendingMemberCount = data.pendingMemberCount || 0;
    state.newRequestCount = data.newRequestCount || 0;
    state.newOfferingCount = data.newOfferingCount || 0;
    state.settings = data.settings || {};
    state.posts = data.posts || [];
    state.prayers = data.prayers || [];

    document.body.classList.toggle("is-admin", state.isAdmin);
    applySettingsToDOM();
    updateAuthUI();
    renderHome();
    renderWorship();
    renderCommunity();
    renderGallery();
    initOfferingFormDefaults();

    // URL 파라미터 딥링크 (?post=123 또는 ?admin=members)
    const params = new URLSearchParams(location.search);
    const postId = Number(params.get("post"));
    if (postId) openPostDetail(postId);
    if (params.get("admin") && state.isAdmin) openAdminModal(params.get("admin"));
  } catch (e) {
    showToast(e.message || "데이터를 불러오지 못했습니다.", "error");
  }
}

function applySettingsToDOM() {
  const s = state.settings;
  const fullName = s.former_name ? `${s.church_name || "성령의교회"} (${s.former_name})` : (s.church_name || "성령의교회");
  document.title = `${fullName} · 울산 언양`;
  document.getElementById("hdrChurchName").textContent = s.church_name || "성령의교회";
  document.getElementById("hdrChurchSub").textContent = `${s.former_name || "구 순복음한사랑교회"} · 울산 언양`;
  document.getElementById("heroSlogan").textContent = s.slogan || "";
  document.getElementById("heroVerse").textContent = s.slogan_verse || "";
  document.getElementById("weeklyBannerText").textContent = s.weekly_banner || "이번 주 주일 예배 · 매주 주일 오전 11:00";

  // 히어로 배경 사진
  const hero = document.getElementById("heroBanner");
  if (s.hero_image_key) {
    hero.classList.add("has-photo");
    hero.style.backgroundImage = `url('/api/images/${encodeURIComponent(s.hero_image_key)}')`;
  } else {
    hero.classList.remove("has-photo");
    hero.style.backgroundImage = "";
  }

  // 담임목사 & 비전
  document.getElementById("aboutChurchHeading").textContent = fullName;
  document.getElementById("aboutPastorName").textContent = s.pastor_name || "";
  document.getElementById("aboutGreeting").textContent = s.pastor_greeting || "";
  document.getElementById("aboutVision").textContent = s.mission_vision || "";
  const pastorBox = document.getElementById("pastorPhotoBox");
  if (s.pastor_image_key) {
    pastorBox.innerHTML = `<img src="/api/images/${encodeURIComponent(s.pastor_image_key)}" alt="교회 대표 사진" />`;
  } else {
    pastorBox.innerHTML = `<span style="font-size:38px;">✝</span><span style="font-size:12px; margin-top:6px; opacity:0.85;">교회·목회자 사진</span>`;
  }

  // 예배시간 표
  let wTimes = [];
  try { wTimes = JSON.parse(s.worship_times || "[]"); } catch (_) {}
  document.getElementById("worshipTableBody").innerHTML = wTimes.map((w) =>
    `<tr><td><strong>${esc(w.name)}</strong></td><td>${esc(w.time)}</td><td>${esc(w.place)}</td></tr>`
  ).join("") || `<tr><td colspan="3">관리자 설정에서 예배 시간을 입력해 주세요.</td></tr>`;

  // 오시는 길 & 지도 링크
  const addr = s.address || "울산광역시 울주군 언양읍";
  const qAddr = encodeURIComponent(addr.replace(/\(.*?\)/g, "").trim() || "울산 울주군 언양읍");
  document.getElementById("aboutAddress").textContent = addr;
  document.getElementById("aboutParking").textContent = `🅿️ 주차 안내: ${s.parking_info || ""}`;
  document.getElementById("aboutPhone").textContent = `📞 교회 연락처: ${s.phone || ""}`;
  document.getElementById("linkNaverMap").href = `https://map.naver.com/p/search/${qAddr}`;
  document.getElementById("linkKakaoMap").href = `https://map.kakao.com/link/search/${qAddr}`;
  document.getElementById("linkTmap").href = `https://apis.openapi.sk.com/tmap/app/routes?appKey=&name=${qAddr}`;
  const cleanTel = String(s.phone || "").replace(/[^0-9-]/g, "");
  document.getElementById("linkTel").href = cleanTel ? `tel:${cleanTel}` : "#";

  // 온라인 헌금 계좌
  document.getElementById("offBankName").textContent = s.bank_name || "은행명 (관리자 설정에서 입력)";
  document.getElementById("offBankAccount").textContent = s.bank_account || "계좌번호 (관리자 설정에서 입력)";
  document.getElementById("offBankHolder").textContent = `예금주: ${s.bank_holder || s.church_name || "성령의교회"}`;
  document.getElementById("offGuideText").textContent = s.offering_info || "";

  // 푸터
  document.getElementById("footerChurchName").textContent = fullName;
  document.getElementById("footerAddress").textContent = `${addr} · ${s.phone || ""}`;
}

function updateAuthUI() {
  const btn = document.getElementById("btnAuth");
  const u = state.currentUser;
  if (u) {
    const badgeTotal = state.isAdmin ? (state.pendingMemberCount + state.newRequestCount + state.newOfferingCount) : 0;
    btn.className = "auth-pill logged";
    btn.innerHTML = `${state.isAdmin ? "⚙️ " : "👤 "}${esc(u.name)}${badgeTotal > 0 ? ` <span class="badge-dot">${badgeTotal}</span>` : ""}`;
  } else {
    btn.className = "auth-pill";
    btn.textContent = "로그인 / 가입";
  }
  document.getElementById("btnWriteWorship").style.display = state.isStaff ? "inline-flex" : "none";
  document.getElementById("btnWriteGallery").style.display = state.isStaff ? "inline-flex" : "none";
  document.getElementById("btnAddSchedule").style.display = state.isStaff ? "inline-flex" : "none";
  document.getElementById("prayerAuthorField").style.display = u ? "none" : "block";
  document.getElementById("chatGuestName").style.display = u ? "none" : "block";
}

// ============================================================================
// [탭 전환 & 네비게이션]
// ============================================================================
function switchTab(tab, sub = null) {
  state.activeTab = tab;
  document.querySelectorAll(".view-section").forEach((el) => el.classList.toggle("active", el.id === `view-${tab}`));
  document.querySelectorAll(".pc-nav-btn, .mob-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (tab === "about" && sub) switchAboutSub(sub);
  if (tab === "worship" && sub) filterWorship(sub);
  if (tab === "community" && sub) filterCommunity(sub);

  // 성도 톡 스마트 폴링 제어
  if (tab === "chat") {
    loadChat(false);
    if (!state.chatTimer) state.chatTimer = setInterval(() => loadChat(true), 5000);
  } else if (state.chatTimer) {
    clearInterval(state.chatTimer);
    state.chatTimer = null;
  }
}

function switchAboutSub(sub) {
  state.aboutSub = sub;
  document.querySelectorAll("[data-about-sub]").forEach((b) => b.classList.toggle("active", b.dataset.aboutSub === sub));
  ["intro", "worship", "offering"].forEach((k) => {
    document.getElementById(`about-sub-${k}`).style.display = k === sub ? "block" : "none";
  });
}

// ============================================================================
// [홈 / 말씀·주보 / 소식·선교 / 갤러리 렌더링]
// ============================================================================
function renderArticleCard(p) {
  const ytId = extractYoutubeId(p.youtube_url);
  let thumbHtml = "";
  if (p.images && p.images.length > 0) {
    thumbHtml = `<img class="article-thumb" src="/api/images/${encodeURIComponent(p.images[0])}" alt="${esc(p.title)}" loading="lazy" />`;
  } else if (ytId) {
    thumbHtml = `<img class="article-thumb" src="https://img.youtube.com/vi/${ytId}/hqdefault.jpg" alt="${esc(p.title)}" loading="lazy" />`;
  }
  const catCls = p.category === "해외선교" ? "cat-pill mission" : (p.is_pinned ? "cat-pill pin" : "cat-pill");
  const dateStr = (p.event_date || p.created_at || "").slice(0, 10);
  const excerpt = stripMd(p.content).slice(0, 110);
  return `
    <article class="article-card" onclick="openPostDetail(${p.id})">
      ${thumbHtml}
      <div class="article-body">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="${catCls}">${p.is_pinned ? "📌 " : ""}${esc(p.category)}</span>
          ${p.scripture ? `<span style="font-size:12px; color:var(--gold-dark); font-weight:700;">${esc(p.scripture)}</span>` : ""}
        </div>
        <h3 class="article-title">${esc(p.title)}</h3>
        <p class="card-excerpt">${esc(excerpt || "내용을 클릭해 확인하세요.")}</p>
        <div class="article-meta">
          <span>${esc(p.author)} · ${esc(dateStr)}</span>
          <span>👁 ${p.view_count || 0} · 💬 ${p.comment_count || 0}</span>
        </div>
      </div>
    </article>`;
}

function renderHome() {
  const sermons = state.posts.filter((p) => p.category === "설교");
  const featWrap = document.getElementById("homeFeaturedSermon");
  if (sermons.length > 0) {
    const s0 = sermons[0];
    const ytId = extractYoutubeId(s0.youtube_url);
    const thumb = ytId
      ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
      : (s0.images?.[0] ? `/api/images/${encodeURIComponent(s0.images[0])}` : "");
    featWrap.innerHTML = `
      <div class="featured-sermon" onclick="openPostDetail(${s0.id})">
        <div class="featured-sermon-media">
          ${thumb ? `<img src="${thumb}" alt="${esc(s0.title)}" />` : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#F6DFA4;font-size:44px;">✝</div>`}
          <div class="play-badge"><div class="play-circle">▶</div></div>
        </div>
        <div class="featured-sermon-body">
          <span class="cat-pill" style="align-self:flex-start;">최신 주일 설교</span>
          <h3 style="font-family:var(--font-serif); font-size:21px; margin:10px 0 6px; line-height:1.35;">${esc(s0.title)}</h3>
          <p style="font-size:13.5px; color:var(--gold-dark); font-weight:700; margin:0 0 8px;">${esc(s0.scripture || "")} ${s0.event_date ? `· ${esc(s0.event_date)}` : ""}</p>
          <p style="font-size:14px; color:var(--text-muted); margin:0 0 14px;">${esc(stripMd(s0.content).slice(0, 140))}</p>
          <span style="font-size:13px; font-weight:700; color:var(--navy);">설교 말씀 듣기 & 요약 보기 →</span>
        </div>
      </div>`;
  } else {
    featWrap.innerHTML = "";
  }
  document.getElementById("homeSermonList").innerHTML = sermons.slice(1, 4).map(renderArticleCard).join("");

  const recent = state.posts.filter((p) => ["공지", "해외선교", "은혜나눔", "주보"].includes(p.category)).slice(0, 6);
  document.getElementById("homeRecentPosts").innerHTML = recent.map(renderArticleCard).join("") || `<div class="card">등록된 소식이 아직 없습니다.</div>`;

  const prayers = state.prayers.slice(0, 3);
  document.getElementById("homePrayerPreview").innerHTML = prayers.map(renderPrayerCard).join("") ||
    `<div class="card" style="text-align:center; color:var(--text-muted);">첫 번째 중보기도 제목을 나누어 주세요 🙏</div>`;
}

function filterWorship(cat) {
  state.worshipCat = cat;
  document.querySelectorAll("[data-worship-cat]").forEach((b) => b.classList.toggle("active", b.dataset.worshipCat === cat));
  renderWorship();
}

function renderWorship() {
  const q = (document.getElementById("worshipSearch")?.value || "").trim().toLowerCase();
  const list = state.posts.filter((p) => {
    if (!["설교", "주보"].includes(p.category)) return false;
    if (state.worshipCat !== "전체" && p.category !== state.worshipCat) return false;
    if (q && !(`${p.title} ${p.scripture} ${p.content}`).toLowerCase().includes(q)) return false;
    return true;
  });
  document.getElementById("worshipList").innerHTML = list.map(renderArticleCard).join("") ||
    `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">검색된 설교나 주보가 없습니다.</div>`;
}

function filterCommunity(cat) {
  state.commCat = cat;
  document.querySelectorAll("[data-comm-cat]").forEach((b) => b.classList.toggle("active", b.dataset.commCat === cat));
  document.getElementById("commBoardWrap").style.display = (cat === "중보기도" || cat === "일정") ? "none" : "block";
  document.getElementById("commPrayerWrap").style.display = cat === "중보기도" ? "block" : "none";
  document.getElementById("commCalendarWrap").style.display = cat === "일정" ? "block" : "none";
  renderCommunity();
}

function renderCommunity() {
  if (state.commCat === "중보기도") {
    document.getElementById("prayerList").innerHTML = state.prayers.map(renderPrayerCard).join("") ||
      `<div class="card" style="text-align:center; color:var(--text-muted);">등록된 중보기도 제목이 없습니다.</div>`;
    return;
  }
  if (state.commCat === "일정") {
    renderCalendar();
    return;
  }
  const q = (document.getElementById("commSearch")?.value || "").trim().toLowerCase();
  const list = state.posts.filter((p) => {
    if (!["공지", "해외선교", "은혜나눔"].includes(p.category)) return false;
    if (state.commCat !== "전체" && p.category !== state.commCat) return false;
    if (q && !(`${p.title} ${p.content} ${p.author}`).toLowerCase().includes(q)) return false;
    return true;
  });
  document.getElementById("commPostList").innerHTML = list.map(renderArticleCard).join("") ||
    `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">등록된 글이 없습니다.</div>`;
}

function renderPrayerCard(pr) {
  const canDel = state.isStaff || (state.currentUser && state.currentUser.id > 0 && pr.author_user_id === state.currentUser.id);
  return `
    <div class="prayer-card ${pr.is_private ? "private" : ""}">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
        <strong>${pr.is_private ? "🔒 " : "🙏 "}${esc(pr.author)} ${pr.is_private ? '<span style="font-size:11px; color:var(--navy);">(목회자 비공개)</span>' : ""}</strong>
        <span style="font-size:12px; color:var(--text-muted);">${esc((pr.created_at || "").slice(0, 16))}</span>
      </div>
      <div style="white-space:pre-line; font-size:14.5px; margin-bottom:10px;">${esc(pr.content)}</div>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <button class="amen-btn" type="button" onclick="clickAmen(${pr.id})">🙏 아멘 (${pr.amen_count || 0})</button>
        ${canDel ? `<button class="btn btn-danger btn-sm" type="button" onclick="deletePrayer(${pr.id})">삭제</button>` : ""}
      </div>
    </div>`;
}

function renderGallery() {
  const items = [];
  for (const p of state.posts) {
    if (p.images && p.images.length > 0 && ["갤러리", "해외선교", "공지", "은혜나눔"].includes(p.category)) {
      p.images.forEach((key) => items.push({ key, title: p.title, postId: p.id }));
    }
  }
  document.getElementById("galleryGrid").innerHTML = items.map((it, idx) => `
    <div class="gallery-item" onclick="openLightbox(${JSON.stringify(items.map(x => '/api/images/' + encodeURIComponent(x.key))).replace(/"/g, '&quot;')}, ${idx})">
      <img src="/api/images/${encodeURIComponent(it.key)}" alt="${esc(it.title)}" loading="lazy" />
      <div class="gallery-caption">${esc(it.title)}</div>
    </div>`).join("") || `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">아직 등록된 사진이 없습니다.</div>`;
}

// ============================================================================
// [교회 일정 캘린더 + 년/월 원클릭 선택기]
// ============================================================================
function renderCalendar() {
  const y = state.calYear, m = state.calMonth;
  document.getElementById("calYmLabel").textContent = `${y}년 ${m}월 ▾`;
  const firstDow = new Date(y, m - 1, 1).getDay();
  const lastDay = new Date(y, m, 0).getDate();
  const todayStr = new Date().toISOString().slice(0, 10);
  const ymPrefix = `${y}-${String(m).padStart(2, "0")}`;

  const events = state.posts.filter((p) => p.category === "일정" || (p.event_date && p.event_date.startsWith(ymPrefix)));
  const eventDays = new Set(events.filter((e) => e.event_date?.startsWith(ymPrefix)).map((e) => Number(e.event_date.slice(8, 10))));

  let html = ["일","월","화","수","목","금","토"].map((d) => `<div class="cal-dow">${d}</div>`).join("");
  for (let i = 0; i < firstDow; i++) html += `<div class="cal-cell other"></div>`;
  for (let d = 1; d <= lastDay; d++) {
    const ds = `${ymPrefix}-${String(d).padStart(2, "0")}`;
    html += `<div class="cal-cell ${ds === todayStr ? "today" : ""}"><span>${d}</span>${eventDays.has(d) ? '<span class="cal-dot"></span>' : ""}</div>`;
  }
  document.getElementById("calGrid").innerHTML = html;

  const monthEvents = events.filter((e) => e.event_date && e.event_date.startsWith(ymPrefix));
  document.getElementById("calEventList").innerHTML = monthEvents.map(renderArticleCard).join("") ||
    `<div class="card" style="text-align:center; color:var(--text-muted);">${y}년 ${m}월에 등록된 교회 일정이 없습니다.</div>`;
}

function shiftMonth(delta) {
  const d = new Date(state.calYear, state.calMonth - 1 + delta, 1);
  state.calYear = d.getFullYear();
  state.calMonth = d.getMonth() + 1;
  renderCalendar();
}

function toggleYmPicker() {
  const el = document.getElementById("ymPicker");
  el.classList.toggle("open");
  state.pickerYear = state.calYear;
  renderYmPicker();
}

function shiftPickerYear(delta) { state.pickerYear += delta; renderYmPicker(); }

function renderYmPicker() {
  document.getElementById("ymPickerYear").textContent = `${state.pickerYear}년`;
  document.getElementById("ymMonthsGrid").innerHTML = Array.from({ length: 12 }, (_, i) => {
    const mm = i + 1;
    const act = state.pickerYear === state.calYear && mm === state.calMonth;
    return `<button type="button" class="btn ${act ? "btn-navy" : "btn-soft"} btn-sm" onclick="selectYmMonth(${mm})">${mm}월</button>`;
  }).join("");
}

function selectYmMonth(mm) {
  state.calYear = state.pickerYear;
  state.calMonth = mm;
  document.getElementById("ymPicker").classList.remove("open");
  renderCalendar();
}

// ============================================================================
// [온라인 헌금 확인서 (hansarang.church 스타일)]
// ============================================================================
function initOfferingFormDefaults() {
  const today = new Date().toISOString().slice(0, 10);
  const dateEl = document.getElementById("offDate");
  if (dateEl && !dateEl.value) dateEl.value = today;

  const saved = (() => { try { return JSON.parse(localStorage.getItem("hs_offering_profile") || "null"); } catch (_) { return null; } })();
  if (saved) {
    document.getElementById("offDonorName").value = saved.name || "";
    document.getElementById("offPhone").value = saved.phone || "";
    document.getElementById("offRememberMe").checked = true;
  } else if (state.currentUser && !state.currentUser.isMaster) {
    document.getElementById("offDonorName").value = state.currentUser.name || "";
    document.getElementById("offPhone").value = state.currentUser.phone || "";
  }

  const wrap = document.getElementById("offeringItemsWrap");
  if (wrap && wrap.children.length === 0) addOfferingRow("십일조");
}

function addOfferingRow(defaultType = "주일헌금") {
  const wrap = document.getElementById("offeringItemsWrap");
  const row = document.createElement("div");
  row.className = "offering-row";
  row.innerHTML = `
    <select class="off-type">${OFFERING_TYPES.map((t) => `<option value="${t}" ${t === defaultType ? "selected" : ""}>${t}</option>`).join("")}</select>
    <input type="number" class="off-amount" min="0" step="1000" placeholder="금액 (원)" oninput="recalcOfferingTotal()" />
    <button type="button" class="btn btn-danger btn-sm" onclick="this.parentElement.remove(); recalcOfferingTotal();">✕</button>`;
  wrap.appendChild(row);
  recalcOfferingTotal();
}

function recalcOfferingTotal() {
  let total = 0;
  document.querySelectorAll(".off-amount").forEach((inp) => { total += Math.max(0, Number(inp.value) || 0); });
  document.getElementById("offTotalDisplay").textContent = `₩${total.toLocaleString()}`;
}

async function submitOfferingForm(e) {
  e.preventDefault();
  const items = [];
  document.querySelectorAll(".offering-row").forEach((row) => {
    const type = row.querySelector(".off-type").value;
    const amount = Number(row.querySelector(".off-amount").value) || 0;
    if (amount > 0) items.push({ type, amount });
  });
  if (items.length === 0) return showToast("헌금 금액을 1개 이상 입력해 주세요.", "error");

  const donorName = document.getElementById("offDonorName").value.trim();
  const phone = document.getElementById("offPhone").value.trim();
  if (document.getElementById("offRememberMe").checked) {
    localStorage.setItem("hs_offering_profile", JSON.stringify({ name: donorName, phone }));
  } else {
    localStorage.removeItem("hs_offering_profile");
  }

  try {
    await apiFetch("/api/offerings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transfer_date: document.getElementById("offDate").value,
        donor_name: donorName,
        phone,
        prayer: document.getElementById("offPrayer").value.trim(),
        items,
      }),
    });
    showToast("온라인 헌금 확인서가 안전하게 접수되었습니다. 감사합니다!", "success");
    document.getElementById("offPrayer").value = "";
    document.getElementById("offeringItemsWrap").innerHTML = "";
    addOfferingRow("십일조");
  } catch (err) { showToast(err.message, "error"); }
}

// ============================================================================
// [블로그형 글쓰기 / 수정 에디터 (서식 툴바 · 미리보기 · 임시저장 · 사진편집)]
// ============================================================================
function openEditorModal(defaultCat = null, editPost = null) {
  const allowGuestGrace = state.settings.allow_guest_grace_post === "true";
  if (!state.isStaff && !state.currentUser && !allowGuestGrace) {
    showToast("글쓰기는 승인된 회원 로그인 후 이용하실 수 있습니다.", "error");
    openAuthModal();
    return;
  }

  const sel = document.getElementById("edCategory");
  const cats = state.isStaff
    ? ["공지", "해외선교", "설교", "주보", "은혜나눔", "일정", "갤러리"]
    : ["은혜나눔"];
  sel.innerHTML = cats.map((c) => `<option value="${c}">${c}</option>`).join("");

  state.pendingFiles = [];
  state.keepImages = editPost ? [...(editPost.images || [])] : [];
  document.getElementById("edFiles").value = "";
  document.getElementById("edPostId").value = editPost ? String(editPost.id) : "";
  document.getElementById("editorModalTitle").textContent = editPost ? "✏️ 게시글 수정" : "✍️ 새 글 쓰기";

  if (editPost) {
    sel.value = cats.includes(editPost.category) ? editPost.category : cats[0];
    sel.disabled = true;
    document.getElementById("edTitle").value = editPost.title || "";
    document.getElementById("edContent").value = editPost.content || "";
    document.getElementById("edScripture").value = editPost.scripture || "";
    document.getElementById("edYoutube").value = editPost.youtube_url || "";
    document.getElementById("edDate").value = editPost.event_date || "";
    document.getElementById("edEndDate").value = editPost.event_end_date || "";
    document.getElementById("edPinned").checked = Boolean(editPost.is_pinned);
  } else {
    sel.disabled = false;
    sel.value = (defaultCat && cats.includes(defaultCat)) ? defaultCat : cats[0];
    const draft = (() => { try { return JSON.parse(localStorage.getItem("hs_post_draft") || "null"); } catch (_) { return null; } })();
    document.getElementById("edTitle").value = draft?.title || "";
    document.getElementById("edContent").value = draft?.content || "";
    document.getElementById("edScripture").value = "";
    document.getElementById("edYoutube").value = "";
    document.getElementById("edDate").value = new Date().toISOString().slice(0, 10);
    document.getElementById("edEndDate").value = "";
    document.getElementById("edPinned").checked = false;
  }

  document.getElementById("edAuthorWrap").style.display = state.currentUser ? "none" : "block";
  document.getElementById("edPinWrap").style.display = state.isStaff ? "flex" : "none";
  setEditorPreview(false);
  updateEditorFields();
  onEditorInput();
  renderEditorPreviews();
  openModal("editorModal");
}

function updateEditorFields() {
  const cat = document.getElementById("edCategory").value;
  document.getElementById("edSermonFields").style.display = cat === "설교" ? "block" : "none";
  document.getElementById("edDateFields").style.display = ["일정", "설교", "주보", "해외선교"].includes(cat) ? "block" : "none";
}

function insertMd(prefix, suffix) {
  const ta = document.getElementById("edContent");
  const start = ta.selectionStart || 0;
  const end = ta.selectionEnd || 0;
  const sel = ta.value.slice(start, end);
  ta.value = ta.value.slice(0, start) + prefix + sel + suffix + ta.value.slice(end);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = start + prefix.length + sel.length;
  onEditorInput();
}

function onEditorInput() {
  const val = document.getElementById("edContent").value;
  document.getElementById("edWordCount").textContent = `${val.length}자 · 약 ${estimateReadMin(val)}분`;
  if (!document.getElementById("edPostId").value) {
    localStorage.setItem("hs_post_draft", JSON.stringify({ title: document.getElementById("edTitle").value, content: val }));
  }
}

function setEditorPreview(isPreview) {
  document.getElementById("edContent").style.display = isPreview ? "none" : "block";
  document.getElementById("edToolbar").style.display = isPreview ? "none" : "flex";
  const box = document.getElementById("edPreviewBox");
  box.style.display = isPreview ? "block" : "none";
  if (isPreview) box.innerHTML = renderMarkdownLite(document.getElementById("edContent").value || "내용을 입력하시면 미리보기가 표시됩니다.");
  document.getElementById("btnEdWriteMode").className = `btn ${isPreview ? "btn-soft" : "btn-navy"} btn-sm`;
  document.getElementById("btnEdPreviewMode").className = `btn ${isPreview ? "btn-navy" : "btn-soft"} btn-sm`;
}

async function handleFileSelect(e) {
  const files = Array.from(e.target.files || []);
  for (const f of files) {
    if (!f.type.startsWith("image/")) continue;
    const compressed = await compressImage(f);
    state.pendingFiles.push({ file: compressed, previewUrl: URL.createObjectURL(compressed) });
  }
  e.target.value = "";
  renderEditorPreviews();
}

function renderEditorPreviews() {
  const strip = document.getElementById("edPreviewStrip");
  let html = state.keepImages.map((k, idx) => `
    <div class="img-preview-box">
      <img src="/api/images/${encodeURIComponent(k)}" alt="기존 사진" />
      <button type="button" class="img-preview-del" onclick="removeKeepImage(${idx})">✕</button>
    </div>`).join("");
  html += state.pendingFiles.map((item, idx) => `
    <div class="img-preview-box">
      <img src="${item.previewUrl}" alt="새 사진" />
      <button type="button" class="img-preview-del" onclick="removePendingFile(${idx})">✕</button>
    </div>`).join("");
  strip.innerHTML = html;
}

function removeKeepImage(idx) { state.keepImages.splice(idx, 1); renderEditorPreviews(); }
function removePendingFile(idx) {
  URL.revokeObjectURL(state.pendingFiles[idx].previewUrl);
  state.pendingFiles.splice(idx, 1);
  renderEditorPreviews();
}

async function submitPost(e) {
  e.preventDefault();
  const btn = document.getElementById("btnSubmitPost");
  btn.disabled = true;
  btn.textContent = "저장 중...";
  try {
    const editId = document.getElementById("edPostId").value;
    const fd = new FormData();
    if (editId) {
      fd.append("id", editId);
      fd.append("keep_images", JSON.stringify(state.keepImages));
    }
    fd.append("category", document.getElementById("edCategory").value);
    fd.append("title", document.getElementById("edTitle").value.trim());
    fd.append("content", document.getElementById("edContent").value.trim());
    fd.append("author", document.getElementById("edAuthor").value.trim());
    fd.append("scripture", document.getElementById("edScripture").value.trim());
    fd.append("youtube_url", document.getElementById("edYoutube").value.trim());
    fd.append("event_date", document.getElementById("edDate").value);
    fd.append("event_end_date", document.getElementById("edEndDate").value);
    fd.append("is_pinned", document.getElementById("edPinned").checked ? "1" : "0");
    state.pendingFiles.forEach((p) => fd.append("images", p.file));

    await apiFetch("/api/posts", { method: editId ? "PUT" : "POST", body: fd });
    if (!editId) localStorage.removeItem("hs_post_draft");
    closeModal("editorModal");
    showToast(editId ? "글과 사진이 수정되었습니다!" : "새 글이 게시되었습니다!", "success");
    await bootstrap();
    if (editId) openPostDetail(Number(editId));
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "저장 및 게시하기";
  }
}

// ============================================================================
// [게시글 상세 & 댓글]
// ============================================================================
async function openPostDetail(postId) {
  const post = state.posts.find((p) => p.id === postId);
  if (!post) return;
  state.currentPostId = postId;

  // 조회수 비동기 증가
  fetch("/api/posts/view", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: postId }) }).catch(() => {});

  document.getElementById("detCatPill").textContent = post.category;
  document.getElementById("detMetaSmall").textContent = `${(post.event_date || post.created_at || "").slice(0, 10)} · 읽는 시간 약 ${estimateReadMin(post.content)}분`;
  document.getElementById("detTitle").textContent = post.title;
  document.getElementById("detSubInfo").innerHTML = `
    <span>✍️ ${esc(post.author)}</span>
    ${post.scripture ? `<span>📖 ${esc(post.scripture)}</span>` : ""}
    <span>👁 ${(post.view_count || 0) + 1}</span>`;

  const ytId = extractYoutubeId(post.youtube_url);
  document.getElementById("detYoutube").innerHTML = ytId
    ? `<div class="yt-embed"><iframe src="https://www.youtube.com/embed/${ytId}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`
    : "";

  const imgUrls = (post.images || []).map((k) => `/api/images/${encodeURIComponent(k)}`);
  document.getElementById("detImages").innerHTML = imgUrls.map((u, idx) =>
    `<img src="${u}" alt="첨부 사진" style="border-radius:12px; cursor:zoom-in;" onclick="openLightbox(${JSON.stringify(imgUrls).replace(/"/g, '&quot;')}, ${idx})" />`
  ).join("");

  document.getElementById("detBody").innerHTML = renderMarkdownLite(post.content);

  const canModify = state.isStaff || (state.currentUser && state.currentUser.id > 0 && post.author_user_id === state.currentUser.id);
  document.getElementById("btnDetEdit").style.display = canModify ? "inline-flex" : "none";
  document.getElementById("btnDetDelete").style.display = canModify ? "inline-flex" : "none";
  document.getElementById("cmtAuthor").style.display = state.currentUser ? "none" : "block";

  openModal("detailModal");
  await loadComments(postId);
}

async function loadComments(postId) {
  try {
    const data = await apiFetch(`/api/comments?post_id=${postId}`);
    const list = data.comments || [];
    document.getElementById("detCommentCount").textContent = String(list.length);
    document.getElementById("detComments").innerHTML = list.map((c) => {
      const canDel = state.isStaff || (state.currentUser && state.currentUser.id > 0 && c.author_user_id === state.currentUser.id);
      return `
        <div style="padding:10px 12px; border-radius:10px; background:var(--surface-2); margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px;">
            <strong>${esc(c.author)}</strong>
            <span style="color:var(--text-muted);">${esc((c.created_at || "").slice(0, 16))} ${canDel ? `<button type="button" style="color:var(--danger); margin-left:6px;" onclick="deleteComment(${c.id})">삭제</button>` : ""}</span>
          </div>
          <div style="font-size:14px;">${esc(c.content)}</div>
        </div>`;
    }).join("") || `<div style="font-size:13px; color:var(--text-muted);">첫 번째 댓글을 남겨주세요.</div>`;
  } catch (_) {}
}

async function submitComment(e) {
  e.preventDefault();
  try {
    await apiFetch("/api/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        post_id: state.currentPostId,
        author: document.getElementById("cmtAuthor").value.trim(),
        content: document.getElementById("cmtContent").value.trim(),
      }),
    });
    document.getElementById("cmtContent").value = "";
    await loadComments(state.currentPostId);
    showToast("댓글이 등록되었습니다.", "success");
  } catch (err) { showToast(err.message, "error"); }
}

async function deleteComment(id) {
  if (!confirm("댓글을 삭제할까요?")) return;
  try {
    await apiFetch("/api/comments", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    await loadComments(state.currentPostId);
  } catch (err) { showToast(err.message, "error"); }
}

function editCurrentPost() {
  const post = state.posts.find((p) => p.id === state.currentPostId);
  if (!post) return;
  closeModal("detailModal");
  openEditorModal(post.category, post);
}

async function deleteCurrentPost() {
  if (!confirm("이 게시글을 삭제할까요?")) return;
  try {
    await apiFetch("/api/posts", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: state.currentPostId }) });
    closeModal("detailModal");
    showToast("게시글이 삭제되었습니다.", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function shareCurrentPost() {
  const post = state.posts.find((p) => p.id === state.currentPostId);
  const shareUrl = `${location.origin}/?post=${state.currentPostId}`;
  if (navigator.share) {
    try { await navigator.share({ title: post?.title || "성령의교회", url: shareUrl }); return; } catch (_) {}
  }
  await copyText(shareUrl, "게시글 링크를 복사했습니다. 카카오톡에 붙여넣어 공유하세요!");
}

// ============================================================================
// [중보기도 & 새가족 신청]
// ============================================================================
async function submitPrayer(e) {
  e.preventDefault();
  try {
    await apiFetch("/api/prayers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        author: document.getElementById("prayerAuthor").value.trim(),
        content: document.getElementById("prayerContent").value.trim(),
        is_private: document.getElementById("prayerPrivate").checked,
      }),
    });
    document.getElementById("prayerContent").value = "";
    document.getElementById("prayerPrivate").checked = false;
    showToast("기도제목이 등록되었습니다 🙏", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function clickAmen(id) {
  try {
    await apiFetch("/api/prayers/amen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const p = state.prayers.find((x) => x.id === id);
    if (p) p.amen_count = (p.amen_count || 0) + 1;
    renderHome();
    if (state.commCat === "중보기도") renderCommunity();
    showToast("🙏 아멘! 함께 기도합니다.");
  } catch (_) {}
}

async function deletePrayer(id) {
  if (!confirm("기도제목을 삭제할까요?")) return;
  try {
    await apiFetch("/api/prayers", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

function openRequestModal(defaultType = "새가족") {
  document.getElementById("reqType").value = defaultType;
  openModal("requestModal");
}

async function submitRequestForm(e) {
  e.preventDefault();
  try {
    await apiFetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        req_type: document.getElementById("reqType").value,
        name: document.getElementById("reqName").value.trim(),
        phone: document.getElementById("reqPhone").value.trim(),
        message: document.getElementById("reqMessage").value.trim(),
      }),
    });
    closeModal("requestModal");
    e.target.reset();
    showToast("신청이 정상적으로 접수되었습니다. 교회에서 연락드리겠습니다!", "success");
  } catch (err) { showToast(err.message, "error"); }
}

// ============================================================================
// [실시간 성도 교제 톡]
// ============================================================================
async function loadChat(incremental = false) {
  try {
    const q = incremental && state.chatLastId > 0 ? `?after_id=${state.chatLastId}` : "";
    const data = await apiFetch(`/api/chat${q}`);
    const msgs = data.messages || [];
    const box = document.getElementById("chatMessages");
    if (!incremental) {
      box.innerHTML = "";
      state.chatLastId = 0;
    }
    if (msgs.length === 0 && !incremental) {
      box.innerHTML = `<div style="text-align:center; color:var(--text-muted); margin:auto;">첫 인사를 남겨 성도들과 따뜻한 교제를 시작해 보세요 😊</div>`;
      return;
    }
    for (const m of msgs) {
      state.chatLastId = Math.max(state.chatLastId, m.id);
      const isMine = state.currentUser && ((state.currentUser.isMaster && m.role === "admin") || (state.currentUser.id > 0 && m.author_user_id === state.currentUser.id));
      const canDel = state.isStaff || isMine;
      const div = document.createElement("div");
      div.className = `chat-bubble-wrap ${isMine ? "mine" : ""}`;
      div.innerHTML = `
        <div class="chat-author">${esc(m.author)} ${m.role === "admin" ? "⭐" : ""}</div>
        <div class="chat-bubble">${esc(m.message)}</div>
        <div class="chat-time">${esc((m.created_at || "").slice(11, 16))} ${canDel ? `<button type="button" style="color:var(--danger); margin-left:4px;" onclick="deleteChatMsg(${m.id})">삭제</button>` : ""}</div>`;
      box.appendChild(div);
    }
    if (msgs.length > 0) box.scrollTop = box.scrollHeight;
  } catch (_) {}
}

async function submitChat(e) {
  e.preventDefault();
  const inp = document.getElementById("chatInput");
  const msg = inp.value.trim();
  if (!msg) return;
  inp.value = "";
  await postChatMessage(msg);
}

async function sendQuickChat(msg) { await postChatMessage(msg); }

async function postChatMessage(message) {
  try {
    const guestName = document.getElementById("chatGuestName").value.trim();
    await apiFetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, author: guestName || "성도" }),
    });
    await loadChat(true);
  } catch (err) { showToast(err.message, "error"); }
}

async function deleteChatMsg(id) {
  try {
    await apiFetch("/api/chat", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    await loadChat(false);
  } catch (err) { showToast(err.message, "error"); }
}

// ============================================================================
// [로그인 · 회원가입 · 내 계정]
// ============================================================================
function openAuthModal() {
  const u = state.currentUser;
  document.getElementById("authGuestView").style.display = u ? "none" : "block";
  document.getElementById("authUserView").style.display = u ? "block" : "none";
  if (u) {
    const roleLabel = u.role === "admin" ? "관리자" : (u.role === "staff" ? "교역자/임원" : "승인 성도");
    document.getElementById("authModalTitle").textContent = "내 계정 정보";
    document.getElementById("profileName").textContent = `${u.name} (${u.duty || roleLabel})`;
    document.getElementById("profileMeta").textContent = `아이디: ${u.username} · 권한: ${roleLabel}`;
    document.getElementById("adminQuickBtnWrap").style.display = state.isAdmin ? "block" : "none";
    document.getElementById("formChangePw").style.display = u.isMaster ? "none" : "block";
  } else {
    document.getElementById("authModalTitle").textContent = "회원 로그인 · 가입";
    switchAuthTab("login");
  }
  openModal("authModal");
}

function switchAuthTab(tab) {
  document.querySelectorAll("[data-auth-tab]").forEach((b) => b.classList.toggle("active", b.dataset.authTab === tab));
  document.getElementById("formLogin").style.display = tab === "login" ? "block" : "none";
  document.getElementById("formRegister").style.display = tab === "register" ? "block" : "none";
  document.getElementById("formAdminLogin").style.display = tab === "admin" ? "block" : "none";
}

async function submitMemberLogin(e) {
  e.preventDefault();
  try {
    await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("loginUsername").value.trim(),
        password: document.getElementById("loginPassword").value,
      }),
    });
    closeModal("authModal");
    showToast("환영합니다! 로그인되었습니다.", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function submitRegister(e) {
  e.preventDefault();
  try {
    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("regUsername").value.trim(),
        password: document.getElementById("regPassword").value,
        name: document.getElementById("regName").value.trim(),
        duty: document.getElementById("regDuty").value,
        phone: document.getElementById("regPhone").value.trim(),
        memo: document.getElementById("regMemo").value.trim(),
      }),
    });
    e.target.reset();
    switchAuthTab("login");
    showToast(res.message || "회원가입 신청이 접수되었습니다. 관리자 승인 후 로그인해 주세요.", "success");
  } catch (err) { showToast(err.message, "error"); }
}

async function submitAdminLogin(e) {
  e.preventDefault();
  try {
    await apiFetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: document.getElementById("adminOnlyPw").value }),
    });
    document.getElementById("adminOnlyPw").value = "";
    closeModal("authModal");
    showToast("관리자 모드로 로그인되었습니다. 페이지 곳곳에서 바로 수정하실 수 있습니다!", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function submitChangePassword(e) {
  e.preventDefault();
  try {
    await apiFetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentPassword: document.getElementById("curPw").value,
        newPassword: document.getElementById("newUserPw").value,
      }),
    });
    e.target.reset();
    showToast("비밀번호가 안전하게 변경되었습니다.", "success");
  } catch (err) { showToast(err.message, "error"); }
}

async function logoutAll() {
  await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  closeModal("authModal");
  showToast("로그아웃되었습니다.");
  await bootstrap();
}

// ============================================================================
// [관리자 즉시 수정 (Inline CMS): 텍스트·배너·사진 바로 교체]
// ============================================================================
function openInlineEdit(key, title, isMultiline) {
  document.getElementById("inlineEditKey").value = key;
  document.getElementById("inlineEditTitle").textContent = `✏️ ${title}`;
  const extraWrap = document.getElementById("inlineFieldExtraWrap");
  const extraLabel = document.getElementById("inlineFieldExtraLabel");
  const extraInput = document.getElementById("inlineFieldExtra");
  const mainLabel = document.getElementById("inlineFieldMainLabel");
  const mainInput = document.getElementById("inlineFieldMain");
  mainInput.rows = isMultiline ? 5 : 2;

  if (key === "hero") {
    extraWrap.style.display = "block";
    extraLabel.textContent = "메인 표어 (큰 제목)";
    extraInput.value = state.settings.slogan || "";
    mainLabel.textContent = "표어 성경구절";
    mainInput.value = state.settings.slogan_verse || "";
  } else if (key === "pastor") {
    extraWrap.style.display = "block";
    extraLabel.textContent = "담임목사 성함 / 직함";
    extraInput.value = state.settings.pastor_name || "";
    mainLabel.textContent = "담임목사 인사말";
    mainInput.value = state.settings.pastor_greeting || "";
  } else {
    extraWrap.style.display = "none";
    mainLabel.textContent = title;
    mainInput.value = state.settings[key] || "";
  }
  openModal("inlineEditModal");
}

async function submitInlineEdit(e) {
  e.preventDefault();
  const key = document.getElementById("inlineEditKey").value;
  const payload = {};
  if (key === "hero") {
    payload.slogan = document.getElementById("inlineFieldExtra").value.trim();
    payload.slogan_verse = document.getElementById("inlineFieldMain").value.trim();
  } else if (key === "pastor") {
    payload.pastor_name = document.getElementById("inlineFieldExtra").value.trim();
    payload.pastor_greeting = document.getElementById("inlineFieldMain").value.trim();
  } else {
    payload[key] = document.getElementById("inlineFieldMain").value.trim();
  }
  try {
    await apiFetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: payload }),
    });
    closeModal("inlineEditModal");
    showToast("즉시 반영되었습니다!", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

function triggerSlotImageUpload(slotKey) {
  state.activeSlotKey = slotKey;
  const inp = document.getElementById("inlineSlotFileInput");
  inp.value = "";
  inp.click();
}

async function handleSlotImageSelected(e) {
  const file = e.target.files?.[0];
  if (!file || !state.activeSlotKey) return;
  try {
    showToast("사진을 최적화해 업로드 중입니다...");
    const compressed = await compressImage(file, 1920, 0.84);
    const fd = new FormData();
    fd.append("slot", state.activeSlotKey);
    fd.append("image", compressed);
    await apiFetch("/api/settings/image", { method: "POST", body: fd });
    showToast("대표 사진이 즉시 교체되었습니다!", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function clearSlotImage(slotKey) {
  if (!confirm("기본 디자인 배경으로 되돌릴까요?")) return;
  try {
    const fd = new FormData();
    fd.append("slot", slotKey);
    fd.append("clear", "1");
    await apiFetch("/api/settings/image", { method: "POST", body: fd });
    showToast("기본 배경으로 초기화되었습니다.", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

// ============================================================================
// [관리자 통합 센터: 회원 승인/권한 · 헌금확인서 · 새가족신청 · 교회설정 · 푸시/로그]
// ============================================================================
async function openAdminModal(initialTab = "members") {
  if (!state.isAdmin) return showToast("관리자 로그인이 필요합니다.", "error");
  openModal("adminModal");
  switchAdminTab(initialTab);
  fillSettingsForm();
  await loadAdminDashboard();
}

function switchAdminTab(tab) {
  document.querySelectorAll("[data-adm-tab]").forEach((b) => b.classList.toggle("active", b.dataset.admTab === tab));
  ["members", "offerings", "requests", "settings", "system"].forEach((k) => {
    document.getElementById(`adm-tab-${k}`).style.display = k === tab ? "block" : "none";
  });
}

async function loadAdminDashboard() {
  try {
    const d = await apiFetch("/api/admin/dashboard");

    // 1. 회원 승인 및 관리
    document.getElementById("adm-tab-members").innerHTML = (d.members || []).map((m) => `
      <div class="card" style="margin-bottom:10px; padding:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <div>
            <strong>${esc(m.name)}</strong> (${esc(m.duty)}) · <code>${esc(m.username)}</code>
            <span class="status-badge status-${esc(m.status)}">${m.status === "pending" ? "승인대기" : (m.status === "approved" ? "승인완료" : (m.status === "suspended" ? "정지" : "반려"))}</span>
          </div>
          <span style="font-size:12px; color:var(--text-muted);">${esc((m.created_at || "").slice(0, 10))}</span>
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin:6px 0 10px;">
          ${m.phone ? `📞 ${esc(m.phone)} · ` : ""}${m.memo ? esc(m.memo) : "가입 메모 없음"}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
          ${m.status !== "approved" ? `<button class="btn btn-gold btn-sm" type="button" onclick="adminMemberAction(${m.id},'approve')">✅ 승인</button>` : ""}
          ${m.status === "pending" ? `<button class="btn btn-danger btn-sm" type="button" onclick="adminMemberAction(${m.id},'reject')">반려</button>` : ""}
          ${m.status === "approved" ? `
            <select style="width:auto; padding:5px 26px 5px 10px; font-size:12.5px;" onchange="adminMemberAction(${m.id},'set_role',this.value)">
              <option value="member" ${m.role === "member" ? "selected" : ""}>일반 성도</option>
              <option value="staff" ${m.role === "staff" ? "selected" : ""}>교역자/임원 (공지·설교 작성)</option>
              <option value="admin" ${m.role === "admin" ? "selected" : ""}>공동 관리자</option>
            </select>
            <button class="btn btn-soft btn-sm" type="button" onclick="adminMemberAction(${m.id},'reset_password')">비밀번호 초기화</button>
            <button class="btn btn-soft btn-sm" type="button" onclick="adminMemberAction(${m.id},'suspend')">정지</button>
          ` : ""}
          <button class="btn btn-danger btn-sm" type="button" onclick="adminMemberAction(${m.id},'delete')">삭제</button>
        </div>
      </div>`).join("") || `<div class="card" style="text-align:center; color:var(--text-muted);">가입한 회원이 아직 없습니다.</div>`;

    // 2. 온라인 헌금 확인서
    document.getElementById("adm-tab-offerings").innerHTML = (d.offerings || []).map((o) => `
      <div class="card" style="margin-bottom:10px; padding:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <strong>💝 ${esc(o.donor_name)} · ₩${Number(o.total_amount || 0).toLocaleString()}</strong>
          <span class="status-badge ${o.status === "new" ? "status-pending" : "status-approved"}">${o.status === "new" ? "미확인" : "확인완료"}</span>
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin:4px 0;">이체일: ${esc(o.transfer_date)} ${o.phone ? `· 📞 ${esc(o.phone)}` : ""}</div>
        <div style="font-size:13px; margin:6px 0;">${(o.items || []).map((it) => `${esc(it.type)} ₩${Number(it.amount).toLocaleString()}`).join(" / ")}</div>
        ${o.prayer ? `<div style="font-size:13px; background:var(--surface-2); padding:8px 10px; border-radius:8px; margin:6px 0;">🙏 ${esc(o.prayer)}</div>` : ""}
        <div style="display:flex; gap:6px; margin-top:8px;">
          ${o.status === "new" ? `<button class="btn btn-navy btn-sm" type="button" onclick="adminOfferingAction(${o.id},'done')">확인 완료</button>` : ""}
          <button class="btn btn-danger btn-sm" type="button" onclick="adminOfferingAction(${o.id},'delete')">삭제</button>
        </div>
      </div>`).join("") || `<div class="card" style="text-align:center; color:var(--text-muted);">접수된 온라인 헌금 확인서가 없습니다.</div>`;

    // 3. 새가족 · 기도 신청서
    document.getElementById("adm-tab-requests").innerHTML = (d.requests || []).map((r) => `
      <div class="card" style="margin-bottom:10px; padding:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>[${esc(r.req_type)}] ${esc(r.name)}</strong>
          <span class="status-badge ${r.status === "new" ? "status-pending" : "status-approved"}">${r.status === "new" ? "새 신청" : "처리완료"}</span>
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin:4px 0;">${esc(r.created_at)} ${r.phone ? `· 📞 ${esc(r.phone)}` : ""}</div>
        <div style="font-size:13.5px; white-space:pre-line; margin:6px 0;">${esc(r.message)}</div>
        <div style="display:flex; gap:6px; margin-top:8px;">
          ${r.status === "new" ? `<button class="btn btn-navy btn-sm" type="button" onclick="adminRequestAction(${r.id},'done')">처리 완료</button>` : ""}
          <button class="btn btn-danger btn-sm" type="button" onclick="adminRequestAction(${r.id},'delete')">삭제</button>
        </div>
      </div>`).join("") || `<div class="card" style="text-align:center; color:var(--text-muted);">접수된 신청서가 없습니다.</div>`;

    // 4. 푸시 통계 & 로그
    const totalPush = (d.pushStats || []).reduce((s, r) => s + Number(r.cnt || 0), 0);
    document.getElementById("admPushStats").textContent = `현재 알림 구독 기기: 총 ${totalPush}대`;
    document.getElementById("admLogsList").innerHTML = (d.logs || []).map((l) =>
      `<div style="padding:6px 0; border-bottom:1px solid var(--border);"><strong>${esc(l.actor)}</strong> · ${esc(l.action)} <span style="color:var(--text-muted);">(${esc(l.detail)})</span> <span style="float:right; color:var(--text-muted);">${esc((l.created_at || "").slice(5, 16))}</span></div>`
    ).join("") || "기록이 없습니다.";
  } catch (err) { showToast(err.message, "error"); }
}

async function adminMemberAction(id, action, role = "") {
  if (action === "delete" && !confirm("이 회원을 완전히 삭제할까요?")) return;
  try {
    const res = await apiFetch("/api/admin/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action, role }),
    });
    if (action === "reset_password" && res.tempPassword) {
      await copyText(res.tempPassword, `임시 비밀번호(${res.tempPassword})가 복사되었습니다. 성도님께 전달해 주세요.`);
    } else {
      showToast("회원 상태가 업데이트되었습니다.", "success");
    }
    await loadAdminDashboard();
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function adminOfferingAction(id, action) {
  if (action === "delete" && !confirm("헌금 확인서를 삭제할까요?")) return;
  await apiFetch("/api/admin/offerings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) });
  await loadAdminDashboard();
  await bootstrap();
}

async function adminRequestAction(id, action) {
  if (action === "delete" && !confirm("신청서를 삭제할까요?")) return;
  await apiFetch("/api/admin/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) });
  await loadAdminDashboard();
  await bootstrap();
}

function fillSettingsForm() {
  const s = state.settings;
  document.getElementById("setChurchName").value = s.church_name || "";
  document.getElementById("setFormerName").value = s.former_name || "";
  document.getElementById("setSlogan").value = s.slogan || "";
  document.getElementById("setVerse").value = s.slogan_verse || "";
  document.getElementById("setPastorName").value = s.pastor_name || "";
  document.getElementById("setGreeting").value = s.pastor_greeting || "";
  document.getElementById("setVision").value = s.mission_vision || "";
  document.getElementById("setAddress").value = s.address || "";
  document.getElementById("setParking").value = s.parking_info || "";
  document.getElementById("setPhone").value = s.phone || "";
  document.getElementById("setBankName").value = s.bank_name || "";
  document.getElementById("setBankAccount").value = s.bank_account || "";
  document.getElementById("setBankHolder").value = s.bank_holder || "";
  document.getElementById("setOfferingInfo").value = s.offering_info || "";
  document.getElementById("setYoutubeChannel").value = s.youtube_channel_url || "";
  document.getElementById("setAllowGuestGrace").checked = s.allow_guest_grace_post === "true";
  document.getElementById("setNewAdminPw").value = "";

  let wLines = "";
  try {
    const arr = JSON.parse(s.worship_times || "[]");
    wLines = arr.map((w) => `${w.name} | ${w.time} | ${w.place}`).join("\n");
  } catch (_) {}
  document.getElementById("setWorshipLines").value = wLines;
}

async function saveChurchSettings(e) {
  e.preventDefault();
  const worshipArr = document.getElementById("setWorshipLines").value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name = "", time = "", place = ""] = l.split("|").map((x) => x.trim());
      return { name, time, place };
    });

  const settings = {
    church_name: document.getElementById("setChurchName").value.trim(),
    former_name: document.getElementById("setFormerName").value.trim(),
    slogan: document.getElementById("setSlogan").value.trim(),
    slogan_verse: document.getElementById("setVerse").value.trim(),
    pastor_name: document.getElementById("setPastorName").value.trim(),
    pastor_greeting: document.getElementById("setGreeting").value.trim(),
    mission_vision: document.getElementById("setVision").value.trim(),
    address: document.getElementById("setAddress").value.trim(),
    parking_info: document.getElementById("setParking").value.trim(),
    phone: document.getElementById("setPhone").value.trim(),
    worship_times: JSON.stringify(worshipArr),
    bank_name: document.getElementById("setBankName").value.trim(),
    bank_account: document.getElementById("setBankAccount").value.trim(),
    bank_holder: document.getElementById("setBankHolder").value.trim(),
    offering_info: document.getElementById("setOfferingInfo").value.trim(),
    youtube_channel_url: document.getElementById("setYoutubeChannel").value.trim(),
    allow_guest_grace_post: document.getElementById("setAllowGuestGrace").checked ? "true" : "false",
  };

  try {
    await apiFetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings, newPassword: document.getElementById("setNewAdminPw").value.trim() }),
    });
    showToast("교회 설정이 저장되었습니다!", "success");
    await bootstrap();
  } catch (err) { showToast(err.message, "error"); }
}

async function sendBroadcastPush(e) {
  e.preventDefault();
  try {
    const res = await apiFetch("/api/admin/push-broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: document.getElementById("pushTitle").value.trim(),
        body: document.getElementById("pushBody").value.trim(),
        target: document.getElementById("pushTarget").value,
      }),
    });
    e.target.reset();
    showToast(`푸시 알림 발송 완료 (${res.sent}/${res.total}대)`, "success");
  } catch (err) { showToast(err.message, "error"); }
}

// ============================================================================
// [Web Push, 큰 글씨, 다크모드, 모달, 라이트박스]
// ============================================================================
async function subscribePush() {
  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (isIOS && !isStandalone) {
    openInstallGuideModal();
    showToast("아이폰은 '홈 화면에 추가' 후 앱에서 알림을 켜실 수 있습니다.", "info");
    return;
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return showToast("현재 브라우저에서는 푸시 알림을 지원하지 않습니다. Chrome 또는 Safari(홈 화면 추가)를 이용해 주세요.", "error");
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return showToast("알림 권한이 허용되지 않았습니다.", "error");
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await apiFetch("/api/push/vapid-public-key");
    const pad = "=".repeat((4 - (publicKey.length % 4)) % 4);
    const raw = atob((publicKey + pad).replace(/-/g, "+").replace(/_/g, "/"));
    const appKey = Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
    await apiFetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), deviceInfo: navigator.userAgent.slice(0, 100) }),
    });
    document.getElementById("btnPushSub").classList.add("active-toggle");
    showToast("🔔 성령의교회 새 소식 알림이 설정되었습니다!", "success");
  } catch (err) { showToast(err.message || "알림 설정에 실패했습니다.", "error"); }
}

function toggleLargeText() {
  const on = document.body.classList.toggle("large-text");
  localStorage.setItem("hs_large_text", on ? "1" : "0");
  document.getElementById("btnLargeText").classList.toggle("active-toggle", on);
  showToast(on ? "큰 글씨 모드가 켜졌습니다." : "기본 글씨 크기로 돌아왔습니다.");
}

function toggleDarkMode() {
  const on = document.body.classList.toggle("dark-mode");
  localStorage.setItem("hs_dark_mode", on ? "1" : "0");
  document.getElementById("btnDarkMode").textContent = on ? "☀️" : "🌙";
}

function openModal(id) {
  document.getElementById(id)?.classList.add("open");
  document.body.style.overflow = "hidden";
}
function closeModal(id) {
  document.getElementById(id)?.classList.remove("open");
  if (!document.querySelector(".modal-backdrop.open")) document.body.style.overflow = "";
}

function openLightbox(images, idx = 0) {
  state.lightboxImages = images;
  state.lightboxIdx = idx;
  updateLightbox();
  document.getElementById("lightbox").classList.add("open");
}
function closeLightbox() { document.getElementById("lightbox").classList.remove("open"); }
function stepLightbox(delta) {
  if (!state.lightboxImages.length) return;
  state.lightboxIdx = (state.lightboxIdx + delta + state.lightboxImages.length) % state.lightboxImages.length;
  updateLightbox();
}
function updateLightbox() {
  document.getElementById("lightboxImg").src = state.lightboxImages[state.lightboxIdx] || "";
  document.getElementById("lightboxCounter").textContent = `${state.lightboxIdx + 1} / ${state.lightboxImages.length}`;
}

// ============================================================================
// [초기 실행]
// ============================================================================
document.addEventListener("DOMContentLoaded", () => {
  if (localStorage.getItem("hs_large_text") === "1") {
    document.body.classList.add("large-text");
    document.getElementById("btnLargeText")?.classList.add("active-toggle");
  }
  if (localStorage.getItem("hs_dark_mode") === "1") {
    document.body.classList.add("dark-mode");
    const dm = document.getElementById("btnDarkMode");
    if (dm) dm.textContent = "☀️";
  }
  initBrowserCompat();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  bootstrap();
});
