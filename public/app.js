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
  worshipCat: "주보",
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
  chatPendingFile: null,
  chatReadCounts: {},
  chatLastMarkedId: 0,
  myOfferings: [],
  adminOfferings: [],
  lastSubmittedOffering: null,
  currentReceiptData: null,
  introTab: "greet",
  commPage: 1,
  homeNoticePage: 1,
  homeCatPages: {},
  homeBulletinPage: 0,
  homePopupList: [],
  homePopupIdx: 0,
  popupShownThisSession: false,
  detailFontSize: 15.5,
  heroSlideIdx: 0,
  heroPlaying: true,
  heroTimer: null,
};

const TAB_ORDER = ["home", "about", "worship", "community", "gallery", "chat"];
const TAB_LABELS = {
  home: "홈",
  about: "교회·예배·헌금",
  worship: "말씀·주보",
  community: "소식·나눔",
  gallery: "행사사진",
  chat: "성도 톡",
};

const COMM_PAGE_SIZE = 5;
const HOME_PAGE_SIZE = 5;

const DEFAULT_BOARD_CATEGORIES = [
  { id: "공지사항", label: "공지사항", visible: true, showOnHome: true, staffOnly: true, system: true },
  { id: "자유게시판", label: "자유게시판", visible: true, showOnHome: true, staffOnly: false, system: true },
  { id: "일반나눔", label: "일반나눔", visible: true, showOnHome: true, staffOnly: false, system: true },
  { id: "해외선교", label: "해외선교", visible: true, showOnHome: true, staffOnly: true, system: true },
  { id: "행사사진", label: "행사사진", visible: true, showOnHome: true, staffOnly: true, system: true },
  { id: "새가족·환영", label: "새가족·환영", visible: true, showOnHome: false, staffOnly: false, system: false },
  { id: "찬양·경배", label: "찬양·경배", visible: true, showOnHome: false, staffOnly: true, system: false },
  { id: "다음세대", label: "다음세대(교육부)", visible: true, showOnHome: false, staffOnly: true, system: false },
  { id: "구역·소그룹", label: "구역·소그룹", visible: true, showOnHome: false, staffOnly: false, system: false },
  { id: "선교후원·구제", label: "선교후원·구제", visible: false, showOnHome: false, staffOnly: true, system: false },
];

function getBoardCategories() {
  try {
    const raw = state.settings?.board_categories;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  return DEFAULT_BOARD_CATEGORIES.map((c) => ({ ...c }));
}

function normalizeBoardCat(cat) {
  if (cat === "공지") return "공지사항";
  if (cat === "은혜나눔") return "일반나눔";
  if (cat === "갤러리") return "행사사진";
  return cat || "일반나눔";
}

function getCatDisplayLabel(catId) {
  const norm = normalizeBoardCat(catId);
  const found = getBoardCategories().find((c) => c.id === norm || c.label === norm);
  return found ? found.label : norm;
}

function isNoticeCat(cat) {
  return cat === "공지사항" || cat === "공지";
}

function isCommunityBoardCat(cat) {
  if (["설교", "주보", "일정"].includes(cat)) return false;
  const norm = normalizeBoardCat(cat);
  const cats = getBoardCategories();
  if (cats.some((c) => c.id === norm || c.label === norm)) return true;
  return ["공지사항", "자유게시판", "일반나눔", "해외선교", "행사사진"].includes(norm);
}

function matchCommCategory(postCat, filterCat) {
  if (filterCat === "전체") {
    const visibleIds = new Set(getBoardCategories().filter((c) => c.visible).map((c) => c.id));
    const norm = normalizeBoardCat(postCat);
    return isCommunityBoardCat(postCat) && (visibleIds.size === 0 || visibleIds.has(norm));
  }
  return normalizeBoardCat(postCat) === normalizeBoardCat(filterCat);
}

function getKstTodayStr() {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${kst.getUTCFullYear()}-${p(kst.getUTCMonth() + 1)}-${p(kst.getUTCDate())}`;
}

function getChatClientId() {
  let cid = localStorage.getItem("hs_chat_client_id");
  if (!cid) {
    cid = "c_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 9);
    localStorage.setItem("hs_chat_client_id", cid);
  }
  return cid;
}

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
    renderCommCategoryBar();
    renderHome();
    renderWorship();
    renderCommunity();
    renderGallery();
    initOfferingFormDefaults();
    if (!state.popupShownThisSession) {
      checkAndShowHomePopup(false);
    }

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
  const churchName = s.church_name || "성령의 교회";
  const formerName = s.former_name || "구 울산순복음한사랑교회";
  const fullName = formerName ? `${churchName} (${formerName})` : churchName;
  document.title = `${fullName} · 울산 언양`;
  document.getElementById("hdrChurchName").textContent = churchName;
  document.getElementById("hdrChurchSub").textContent = `${formerName} · 울산 언양`;

  const sloganEl = document.getElementById("heroSlogan");
  if (sloganEl) sloganEl.innerHTML = esc(s.slogan || "오순절 성령의 강력한 역사,\n말씀이 살아 숨 쉬는 교회").replace(/\n/g, "<br>");
  const verseEl = document.getElementById("heroVerse");
  if (verseEl) verseEl.textContent = s.slogan_verse || "";

  const s2Title = document.getElementById("heroSlide2Title");
  if (s2Title) s2Title.innerHTML = esc(s.slide2_title || "상처받은 영혼을 치유하고\n세상의 빛과 소금이 되는 공동체").replace(/\n/g, "<br>");
  const s2Sub = document.getElementById("heroSlide2Sub");
  if (s2Sub) s2Sub.textContent = s.slide2_sub || "기독교대한하나님의성회 소속 · 열방을 품는 건강한 성령 공동체";

  document.getElementById("weeklyBannerText").textContent = s.weekly_banner || "주일 예배 오전 11:00 · 오후 2:00 | 수요 기도회 오후 7:30 · 매일 저녁 기도회 오후 8:00";

  const seasonEl = document.getElementById("heroSeasonTag");
  if (seasonEl) seasonEl.textContent = s.liturgical_season || "기독교대한하나님의성회 · 울산 언양";

  // 2장 히어로 슬라이더 표시/자동전환/배경 설정
  const sliderEl = document.getElementById("heroSlider");
  if (sliderEl) {
    sliderEl.classList.toggle("is-hidden-banner", s.hero_visible === "false");
  }
  state.heroPlaying = s.hero_autoplay !== "false";
  const playBtn = document.getElementById("heroPlayToggle");
  if (playBtn) playBtn.textContent = state.heroPlaying ? "❚❚" : "▶";
  restartHeroTimer();

  const slide1 = document.getElementById("heroSlide1");
  if (slide1) {
    if (s.hero_image_key) {
      slide1.classList.remove("has-default-1");
      slide1.style.backgroundImage = `url('/api/images/${encodeURIComponent(s.hero_image_key)}')`;
    } else {
      slide1.classList.add("has-default-1");
      slide1.style.backgroundImage = "";
    }
  }
  const slide2 = document.getElementById("heroSlide2");
  if (slide2) {
    if (s.hero_image_key_2) {
      slide2.classList.remove("has-default-2");
      slide2.style.backgroundImage = `url('/api/images/${encodeURIComponent(s.hero_image_key_2)}')`;
    } else {
      slide2.classList.add("has-default-2");
      slide2.style.backgroundImage = "";
    }
  }

  // 담임목사 & 비전 & 섬기는 사람들
  document.getElementById("aboutChurchHeading").textContent = fullName;
  const pastorLabel = s.pastor_name || "김경희 담임목사";
  document.getElementById("aboutPastorName").textContent = pastorLabel;
  const cleanPastor = pastorLabel.replace(/담임목사|목사|\(.*?\)/g, "").trim() || "김경희";
  const signEl = document.getElementById("aboutPastorSignName");
  if (signEl) signEl.textContent = cleanPastor.split("").join(" ");
  const peoplePastorEl = document.getElementById("peoplePastorName");
  if (peoplePastorEl) peoplePastorEl.textContent = `${cleanPastor} 목사`;

  document.getElementById("aboutGreeting").textContent = s.pastor_greeting || "";
  document.getElementById("aboutVision").textContent = s.mission_vision || "";
  const pastorBox = document.getElementById("pastorPhotoBox");
  if (pastorBox) {
    if (s.pastor_image_key) {
      pastorBox.innerHTML = `<img src="/api/images/${encodeURIComponent(s.pastor_image_key)}" alt="교회 대표 사진" />`;
    } else {
      pastorBox.innerHTML = `<span style="font-size:38px;">✝</span><span style="font-size:12px; margin-top:6px; opacity:0.85;">교회·목회자 사진</span>`;
    }
  }

  // 예배시간 표 + 홈 5개 정규 예배 카드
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
  document.getElementById("offBankHolder").textContent = `예금주: ${s.bank_holder || churchName}`;
  document.getElementById("offGuideText").textContent = s.offering_info || "";

  // 푸터
  document.getElementById("footerChurchName").textContent = fullName;
  document.getElementById("footerAddress").textContent = `${addr} · ${s.phone || ""}`;
}

// ============================================================================
// [2장 자동 전환 히어로 슬라이더]
// ============================================================================
function goHeroSlide(idx) {
  const total = 2;
  state.heroSlideIdx = ((idx % total) + total) % total;
  const track = document.getElementById("heroTrack");
  if (track) track.style.transform = `translateX(-${state.heroSlideIdx * 100}%)`;
  document.querySelectorAll(".hero-dot").forEach((d) => {
    d.classList.toggle("active", Number(d.dataset.slide) === state.heroSlideIdx);
  });
}

function stepHeroSlide(delta) {
  goHeroSlide(state.heroSlideIdx + delta);
  if (state.heroPlaying) restartHeroTimer();
}

function toggleHeroPlay() {
  state.heroPlaying = !state.heroPlaying;
  const btn = document.getElementById("heroPlayToggle");
  if (btn) {
    btn.textContent = state.heroPlaying ? "❚❚" : "▶";
    btn.setAttribute("aria-label", state.heroPlaying ? "자동재생 일시정지" : "자동재생 시작");
  }
  if (state.heroPlaying) restartHeroTimer();
  else if (state.heroTimer) { clearInterval(state.heroTimer); state.heroTimer = null; }
}

function restartHeroTimer() {
  if (state.heroTimer) { clearInterval(state.heroTimer); state.heroTimer = null; }
  if (!state.heroPlaying || state.settings?.hero_visible === "false") return;
  const intervalMs = Math.max(3000, Math.min(20000, Number(state.settings?.hero_interval || 5500)));
  state.heroTimer = setInterval(() => {
    if (state.activeTab === "home" && !document.querySelector(".modal-backdrop.open, .lightbox.open")) {
      goHeroSlide(state.heroSlideIdx + 1);
    }
  }, intervalMs);
}

function initHeroSlider() {
  goHeroSlide(0);
  restartHeroTimer();
  const slider = document.getElementById("heroSlider");
  if (!slider) return;
  let hsx = 0, hsy = 0, htrack = false;
  slider.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    hsx = e.touches[0].clientX;
    hsy = e.touches[0].clientY;
    htrack = true;
  }, { passive: true });
  slider.addEventListener("touchend", (e) => {
    if (!htrack || !e.changedTouches.length) return;
    htrack = false;
    const dx = e.changedTouches[0].clientX - hsx;
    const dy = e.changedTouches[0].clientY - hsy;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      stepHeroSlide(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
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
  const qnHdr = document.getElementById("btnQuickNoticeHdr");
  const qnHome = document.getElementById("btnQuickNoticeHome");
  if (qnHdr) qnHdr.style.display = state.isStaff ? "inline-flex" : "none";
  if (qnHome) qnHome.style.display = state.isStaff ? "inline-flex" : "none";
  const qBulHome = document.getElementById("btnQuickBulletinHome");
  if (qBulHome) qBulHome.style.display = state.isStaff ? "inline-flex" : "none";
  const admQuickBar = document.getElementById("homeAdminQuickBar");
  if (admQuickBar) admQuickBar.style.display = state.isStaff ? "flex" : "none";
  document.getElementById("prayerAuthorField").style.display = u ? "none" : "block";
  document.getElementById("chatGuestName").style.display = u ? "none" : "block";
  loadMyOfferings();
}

// ============================================================================
// [탭 전환 & 네비게이션]
// ============================================================================
let _swipeHintTimer = null;
function showSwipeHint(label) {
  const pill = document.getElementById("swipeHintPill");
  if (!pill) return;
  pill.textContent = label;
  pill.classList.add("show");
  clearTimeout(_swipeHintTimer);
  _swipeHintTimer = setTimeout(() => pill.classList.remove("show"), 950);
}

function switchTab(tab, sub = null, swipeDir = null) {
  state.activeTab = tab;
  document.querySelectorAll(".view-section").forEach((el) => {
    el.classList.remove("swipe-from-left", "swipe-from-right");
    const isTarget = el.id === `view-${tab}`;
    el.classList.toggle("active", isTarget);
    if (isTarget && swipeDir) {
      el.classList.add(swipeDir === "left" ? "swipe-from-right" : "swipe-from-left");
    }
  });
  document.querySelectorAll(".pc-nav-btn, .mob-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  window.scrollTo({ top: 0, behavior: swipeDir ? "auto" : "smooth" });
  if (swipeDir && TAB_LABELS[tab]) showSwipeHint(TAB_LABELS[tab]);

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
  if (sub === "offering") loadMyOfferings();
}

function switchIntroTab(tab) {
  state.introTab = tab;
  document.querySelectorAll("[data-intro-tab]").forEach((b) => b.classList.toggle("active", b.dataset.introTab === tab));
  ["greet", "people", "history", "vision"].forEach((k) => {
    const el = document.getElementById(`intro-tab-${k}`);
    if (el) el.style.display = k === tab ? "block" : "none";
  });
}

function initMobileSwipe() {
  const main = document.querySelector(".main-wrap");
  if (!main) return;
  let sx = 0, sy = 0, st = 0, tracking = false;

  main.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    if (document.querySelector(".modal-backdrop.open, .lightbox.open")) return;
    const t = e.target;
    if (t && t.closest("input, textarea, select, .hero-slider, .pill-bar, .inner-sub-tabs, .chat-quick-bar, .worship-table, .ym-picker, .editor-toolbar, iframe")) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    st = Date.now();
    tracking = true;
  }, { passive: true });

  main.addEventListener("touchend", (e) => {
    if (!tracking || !e.changedTouches.length) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    const dt = Date.now() - st;
    if (dt > 650 || Math.abs(dx) < 64 || Math.abs(dy) > Math.abs(dx) * 0.72) return;

    const idx = TAB_ORDER.indexOf(state.activeTab);
    if (idx < 0) return;
    if (dx < 0 && idx < TAB_ORDER.length - 1) {
      switchTab(TAB_ORDER[idx + 1], null, "left");
    } else if (dx > 0 && idx > 0) {
      switchTab(TAB_ORDER[idx - 1], null, "right");
    }
  }, { passive: true });
}

// ============================================================================
// [홈 / 말씀·주보 / 소식·선교 / 갤러리 렌더링]
// ============================================================================
function renderArticleCard(p, seqNo = null) {
  const ytId = extractYoutubeId(p.youtube_url);
  let thumbHtml = "";
  if (p.images && p.images.length > 0) {
    thumbHtml = `<img class="article-thumb" src="/api/images/${encodeURIComponent(p.images[0])}" alt="${esc(p.title)}" loading="lazy" />`;
  } else if (ytId) {
    thumbHtml = `<img class="article-thumb" src="https://img.youtube.com/vi/${ytId}/hqdefault.jpg" alt="${esc(p.title)}" loading="lazy" />`;
  }
  const dispCat = normalizeBoardCat(p.category);
  const catCls = dispCat === "해외선교" ? "cat-pill mission" : (p.is_pinned ? "cat-pill pin" : "cat-pill");
  const dateStr = (p.event_date || p.created_at || "").slice(0, 10);
  const excerpt = stripMd(p.content).slice(0, 110);
  return `
    <article class="article-card" onclick="openPostDetail(${p.id})">
      ${thumbHtml}
      <div class="article-body">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0;">
            <span class="${catCls}">${p.is_pinned ? "📌 " : ""}${esc(dispCat)}</span>
            ${p.scripture ? `<span style="font-size:12px; color:var(--gold-dark); font-weight:700;">${esc(p.scripture)}</span>` : ""}
          </div>
          ${seqNo !== null ? `<span style="font-size:11px; color:var(--text-muted); font-weight:600;">No.${seqNo}</span>` : ""}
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

function isRecentPost(dateStr) {
  if (!dateStr) return false;
  const t = new Date(dateStr.slice(0, 10)).getTime();
  return !isNaN(t) && (Date.now() - t) <= 7 * 86400 * 1000;
}

function copyNoticeForKakao(postId, ev) {
  if (ev) ev.stopPropagation();
  const p = state.posts.find((x) => x.id === postId);
  if (!p) return;
  const churchName = state.settings.church_name || "성령의 교회";
  const url = `${location.origin}/?post=${p.id}`;
  const snippet = stripMd(p.content).slice(0, 120);
  const text = `[${churchName} ${normalizeBoardCat(p.category)}] ${p.title}

${snippet}${snippet.length >= 120 ? "..." : ""}

자세히 보기: ${url}`;
  copyText(text, "카톡 공유용 공지 문구가 복사되었습니다!");
}

function buildCompactPagination(currentPage, totalPages, onClickExprFn) {
  if (totalPages <= 1) return "";
  let html = `<button type="button" class="page-num-btn" ${currentPage <= 1 ? "disabled" : ""} onclick="${onClickExprFn(currentPage - 1)}">‹</button>`;
  const maxShow = 5;
  let start = Math.max(1, currentPage - 2);
  let end = Math.min(totalPages, start + maxShow - 1);
  if (end - start < maxShow - 1) start = Math.max(1, end - maxShow + 1);
  for (let i = start; i <= end; i++) {
    html += `<button type="button" class="page-num-btn ${i === currentPage ? "active" : ""}" onclick="${onClickExprFn(i)}">${i}</button>`;
  }
  html += `<button type="button" class="page-num-btn" ${currentPage >= totalPages ? "disabled" : ""} onclick="${onClickExprFn(currentPage + 1)}">›</button>`;
  return html;
}

function goHomeNoticePage(p) {
  state.homeNoticePage = Math.max(1, Number(p) || 1);
  renderHomeNoticeBoard();
}

function renderHomeNoticeBoard() {
  const notices = state.posts.filter((p) => isNoticeCat(p.category) || p.is_pinned);
  const totalPages = Math.max(1, Math.ceil(notices.length / HOME_PAGE_SIZE));
  if (state.homeNoticePage > totalPages) state.homeNoticePage = totalPages;
  const start = (state.homeNoticePage - 1) * HOME_PAGE_SIZE;
  const pageItems = notices.slice(start, start + HOME_PAGE_SIZE);

  const noticeBoard = document.getElementById("homeNoticeBoard");
  if (noticeBoard) {
    noticeBoard.innerHTML = pageItems.map((p) => {
      const d = (p.event_date || p.created_at || "").slice(5, 10);
      const isNew = isRecentPost(p.created_at || p.event_date);
      return `
        <div class="notice-row" onclick="openPostDetail(${p.id})">
          <div class="notice-row-main">
            <span class="notice-badge ${p.is_pinned ? "pin" : ""}">${p.is_pinned ? "중요" : esc(getCatDisplayLabel(p.category))}</span>
            ${isNew ? `<span class="notice-new-dot">N</span>` : ""}
            <span class="notice-row-title">${esc(p.title)}</span>
          </div>
          <div class="notice-row-right">
            <span class="notice-row-date">${esc(d)}</span>
            <button type="button" class="notice-copy-btn" onclick="copyNoticeForKakao(${p.id}, event)" title="카톡 공유 문구 복사">공유</button>
          </div>
        </div>`;
    }).join("") || `<div style="padding:14px 6px; font-size:13.5px; color:var(--text-muted);">등록된 공지사항이 아직 없습니다.</div>`;
  }
  const pag = document.getElementById("homeNoticePagination");
  if (pag) pag.innerHTML = buildCompactPagination(state.homeNoticePage, totalPages, (i) => `goHomeNoticePage(${i})`);
}

function switchHomeBulletinImg(idx) {
  state.homeBulletinPage = Math.max(0, Number(idx) || 0);
  renderHomeBulletin();
}

function renderHomeBulletin() {
  const bulletins = state.posts.filter((p) => p.category === "주보");
  const bulWrap = document.getElementById("homeBulletinArea");
  const titleEl = document.getElementById("homeBulletinTitle");
  const dateEl = document.getElementById("homeBulletinDate");
  if (!bulWrap) return;

  if (bulletins.length > 0) {
    const b0 = bulletins[0];
    const bDate = (b0.event_date || b0.created_at || "").slice(0, 10);
    if (titleEl) titleEl.textContent = `📖 ${b0.title}`;
    if (dateEl) dateEl.textContent = bDate;

    if (b0.images && b0.images.length > 0) {
      const imgs = b0.images.map((k) => `/api/images/${encodeURIComponent(k)}`);
      if (state.homeBulletinPage >= imgs.length) state.homeBulletinPage = 0;
      const curUrl = imgs[state.homeBulletinPage];
      const pageTabsHtml = imgs.length > 1 ? `
        <div class="bulletin-page-pills">
          ${imgs.map((_, i) => `<button type="button" class="bulletin-page-pill ${i === state.homeBulletinPage ? "active" : ""}" onclick="switchHomeBulletinImg(${i})">${i === 0 ? "앞면 (1면)" : (i === 1 ? "뒷면 (2면)" : `${i + 1}면`)}</button>`).join("")}
        </div>` : `<span class="bulletin-ratio-badge">A4 가로 3단 주보</span>`;

      bulWrap.innerHTML = `
        <div class="bulletin-page-tabs">
          ${pageTabsHtml}
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-soft btn-sm" onclick="openLightbox(${JSON.stringify(imgs).replace(/"/g, '&quot;')}, ${state.homeBulletinPage})">🔍 크게 보기</button>
            <a class="btn btn-soft btn-sm" href="${curUrl}" download="bulletin_${esc(bDate)}_${state.homeBulletinPage + 1}.jpg">⬇ 저장</a>
          </div>
        </div>
        <div class="bulletin-stage" onclick="openLightbox(${JSON.stringify(imgs).replace(/"/g, '&quot;')}, ${state.homeBulletinPage})">
          <img src="${curUrl}" alt="${esc(b0.title)}" />
        </div>
        <div class="bulletin-meta-bar">
          <div style="font-size:13px; color:var(--text-muted); min-width:0;">
            ${b0.content ? esc(stripMd(b0.content).slice(0, 100)) : "주보 이미지를 누르시면 전체 화면으로 확대해서 보실 수 있습니다."}
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="btn btn-navy btn-sm" onclick="openPostDetail(${b0.id})">주보 상세·댓글 →</button>
          </div>
        </div>`;
    } else {
      bulWrap.innerHTML = `
        <div style="padding:18px; background:var(--bg); border:1px solid var(--border); border-radius:14px; cursor:pointer;" onclick="openPostDetail(${b0.id})">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
            <span class="bulletin-ratio-badge">이번 주 주보 안내</span>
            <span style="font-size:12px; color:var(--text-muted);">${esc(bDate)}</span>
          </div>
          <p style="font-size:14px; color:var(--text); margin:0 0 12px; line-height:1.75; white-space:pre-line;">${esc(stripMd(b0.content).slice(0, 260))}</p>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-size:12.5px; color:var(--text-muted);">주보 글에 가로형 주보 사진을 첨부하시면 이 자리에 크게 펼쳐집니다.</span>
            <span style="font-size:13px; color:var(--gold-dark); font-weight:700;">전체 주보 보기 →</span>
          </div>
        </div>`;
    }
  } else {
    if (titleEl) titleEl.textContent = "📖 이번 주 온라인 주보";
    if (dateEl) dateEl.textContent = "";
    bulWrap.innerHTML = `
      <div class="bulletin-empty">
        <div style="font-size:30px; margin-bottom:8px;">📖</div>
        <div style="font-weight:800; color:var(--text); margin-bottom:4px;">등록된 주보가 아직 없습니다</div>
        <div style="font-size:13px; margin-bottom:14px;">주보 게시판에 A4 가로 3단 주보 사진을 올리시면 이곳에 즉시 크게 표시됩니다.</div>
        <button type="button" class="btn btn-soft btn-sm" onclick="switchTab('worship','주보')">주보 게시판 이동</button>
      </div>`;
  }
}

function goHomeCatPage(catId, page) {
  state.homeCatPages[catId] = Math.max(1, Number(page) || 1);
  renderHomeCategoryBoards();
}

function renderHomeCategoryBoards() {
  const wrap = document.getElementById("homeCategoryBoards");
  if (!wrap) return;
  const cats = getBoardCategories().filter((c) => c.visible && c.showOnHome && !isNoticeCat(c.id));

  if (cats.length === 0) {
    wrap.innerHTML = `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">홈에 노출할 카테고리가 선택되지 않았습니다. 관리자 센터 → 카테고리 관리에서 설정해 주세요.</div>`;
    return;
  }

  wrap.innerHTML = cats.map((cat) => {
    const list = state.posts.filter((p) => matchCommCategory(p.category, cat.id));
    const totalPages = Math.max(1, Math.ceil(list.length / HOME_PAGE_SIZE));
    const curPage = Math.min(totalPages, Math.max(1, state.homeCatPages[cat.id] || 1));
    state.homeCatPages[cat.id] = curPage;
    const start = (curPage - 1) * HOME_PAGE_SIZE;
    const items = list.slice(start, start + HOME_PAGE_SIZE);
    const canWrite = state.isStaff || !cat.staffOnly;

    const rowsHtml = items.map((p) => {
      const d = (p.event_date || p.created_at || "").slice(5, 10);
      const isNew = isRecentPost(p.created_at || p.event_date);
      const thumb = (p.images && p.images.length > 0)
        ? `<img class="home-board-thumb" src="/api/images/${encodeURIComponent(p.images[0])}" alt="" loading="lazy" />`
        : "";
      return `
        <div class="home-board-row" onclick="openPostDetail(${p.id})">
          <div class="home-board-main">
            ${thumb}
            ${isNew ? `<span class="notice-new-dot">N</span>` : ""}
            <span class="home-board-title">${esc(p.title)}</span>
            ${p.comment_count ? `<span class="home-board-cmt">[${p.comment_count}]</span>` : ""}
          </div>
          <span class="home-board-meta">${esc(p.author)} · ${esc(d)}</span>
        </div>`;
    }).join("") || `<div style="padding:26px 8px; text-align:center; font-size:13px; color:var(--text-muted);">아직 등록된 글이 없습니다.</div>`;

    const safeCatArg = esc(cat.id).replace(/'/g, "\'");
    const pagHtml = buildCompactPagination(curPage, totalPages, (i) => `goHomeCatPage('${safeCatArg}', ${i})`);

    return `
      <div class="stately-card home-cat-card">
        <div class="stately-card-head">
          <span>${esc(cat.label)} <small style="font-family:var(--font-sans); font-size:11.5px; opacity:0.75; font-weight:600;">(${list.length})</small></span>
          <div style="display:flex; align-items:center; gap:10px;">
            ${canWrite ? `<button type="button" class="stately-head-link" onclick="openEditorModal('${safeCatArg}')">+ 글쓰기</button>` : ""}
            <button type="button" class="stately-head-link" onclick="switchTab('community','${safeCatArg}')">전체 →</button>
          </div>
        </div>
        <div class="stately-card-body">
          <div class="home-board-list">${rowsHtml}</div>
          ${pagHtml ? `<div class="pagination-bar compact">${pagHtml}</div>` : ""}
        </div>
      </div>`;
  }).join("");
}

function renderHome() {
  const noticeCat = getBoardCategories().find((c) => isNoticeCat(c.id));
  const noticeSec = document.getElementById("homeNoticeSection");
  if (noticeSec) noticeSec.style.display = (noticeCat && !noticeCat.visible) ? "none" : "block";
  renderHomeNoticeBoard();
  renderHomeBulletin();
  renderHomeCategoryBoards();

  const prayers = state.prayers.slice(0, 3);
  document.getElementById("homePrayerPreview").innerHTML = prayers.map(renderPrayerCard).join("") ||
    `<div class="card" style="text-align:center; color:var(--text-muted);">첫 번째 중보기도 제목을 나누어 주세요 🙏</div>`;
}

function openWorshipEditor() {
  openEditorModal(state.worshipCat === "설교" ? "설교" : "주보");
}

function renderCommCategoryBar() {
  const bar = document.getElementById("commCategoryBar");
  if (!bar) return;
  const visibleCats = getBoardCategories().filter((c) => c.visible);
  const pills = [
    { id: "전체", label: "전체보기" },
    ...visibleCats.map((c) => ({ id: c.id, label: c.label })),
    { id: "중보기도", label: "중보기도" },
    { id: "일정", label: "교회일정" },
  ];
  bar.innerHTML = pills.map((p) => {
    const safeId = esc(p.id).replace(/'/g, "\'");
    const active = state.commCat === p.id ? "active" : "";
    return `<button class="pill ${active}" data-comm-cat="${esc(p.id)}" onclick="filterCommunity('${safeId}')">${esc(p.label)}</button>`;
  }).join("");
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
  document.getElementById("worshipList").innerHTML = list.map((p) => renderArticleCard(p)).join("") ||
    `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">검색된 설교나 주보가 없습니다.</div>`;
}

function filterCommunity(cat) {
  state.commCat = cat;
  state.commPage = 1;
  document.querySelectorAll("[data-comm-cat]").forEach((b) => b.classList.toggle("active", b.dataset.commCat === cat));
  document.getElementById("commBoardWrap").style.display = (cat === "중보기도" || cat === "일정") ? "none" : "block";
  document.getElementById("commPrayerWrap").style.display = cat === "중보기도" ? "block" : "none";
  document.getElementById("commCalendarWrap").style.display = cat === "일정" ? "block" : "none";
  renderCommunity();
}

function getFilteredCommPosts() {
  const q = (document.getElementById("commSearch")?.value || "").trim().toLowerCase();
  return state.posts.filter((p) => {
    if (!matchCommCategory(p.category, state.commCat)) return false;
    if (q && !(`${p.title} ${p.content} ${p.author} ${normalizeBoardCat(p.category)}`).toLowerCase().includes(q)) return false;
    return true;
  });
}

function goCommPage(page) {
  state.commPage = Math.max(1, Number(page) || 1);
  renderCommunity();
  const wrap = document.getElementById("commBoardWrap");
  if (wrap) wrap.scrollIntoView({ behavior: "smooth", block: "start" });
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
  const list = getFilteredCommPosts();
  const totalPages = Math.max(1, Math.ceil(list.length / COMM_PAGE_SIZE));
  if (state.commPage > totalPages) state.commPage = totalPages;
  const startIdx = (state.commPage - 1) * COMM_PAGE_SIZE;
  const pageItems = list.slice(startIdx, startIdx + COMM_PAGE_SIZE);

  document.getElementById("commPostList").innerHTML = pageItems.map((p, idx) => {
    const seqNo = list.length - (startIdx + idx);
    return renderArticleCard(p, seqNo);
  }).join("") || `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">등록된 글이 없습니다. 첫 번째 소식을 나누어 보세요!</div>`;

  const pagEl = document.getElementById("commPagination");
  if (pagEl) {
    if (totalPages <= 1) {
      pagEl.innerHTML = "";
    } else {
      let pHtml = `<button type="button" class="page-num-btn" ${state.commPage <= 1 ? "disabled" : ""} onclick="goCommPage(${state.commPage - 1})">‹</button>`;
      for (let i = 1; i <= totalPages; i++) {
        pHtml += `<button type="button" class="page-num-btn ${i === state.commPage ? "active" : ""}" onclick="goCommPage(${i})">${i}</button>`;
      }
      pHtml += `<button type="button" class="page-num-btn" ${state.commPage >= totalPages ? "disabled" : ""} onclick="goCommPage(${state.commPage + 1})">›</button>`;
      pagEl.innerHTML = pHtml;
    }
  }
}

function renderPrayerCard(pr) {
  const canDel = state.isStaff || (state.currentUser && state.currentUser.id > 0 && pr.author_user_id === state.currentUser.id);
  return `
    <div class="prayer-card ${pr.is_private ? "private" : ""}">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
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
    if (p.images && p.images.length > 0 && isCommunityBoardCat(p.category)) {
      p.images.forEach((key) => items.push({ key, title: p.title, postId: p.id }));
    }
  }
  document.getElementById("galleryGrid").innerHTML = items.map((it, idx) => `
    <div class="gallery-item" onclick="openLightbox(${JSON.stringify(items.map(x => '/api/images/' + encodeURIComponent(x.key))).replace(/"/g, '&quot;')}, ${idx})">
      <img src="/api/images/${encodeURIComponent(it.key)}" alt="${esc(it.title)}" loading="lazy" />
      <div class="gallery-caption">${esc(it.title)}</div>
    </div>`).join("") || `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted);">아직 등록된 행사사진이 없습니다.</div>`;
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
    const res = await apiFetch("/api/offerings", {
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
    state.lastSubmittedOffering = res.offering || null;
    showToast("온라인 헌금 확인서가 안전하게 접수되었습니다. 감사합니다!", "success");
    const box = document.getElementById("lastOfferingReceiptBox");
    if (box && state.lastSubmittedOffering) {
      box.style.display = "flex";
      box.innerHTML = `
        <div style="font-size:13.5px;">
          <strong>✅ 방금 접수된 헌금 확인서</strong> (₩${Number(state.lastSubmittedOffering.total_amount || 0).toLocaleString()})
        </div>
        <button type="button" class="btn btn-navy btn-sm" onclick="openReceiptModal(state.lastSubmittedOffering)">🖨️ 기부금 영수증 보기·인쇄</button>
      `;
    }
    document.getElementById("offPrayer").value = "";
    document.getElementById("offeringItemsWrap").innerHTML = "";
    addOfferingRow("십일조");
    loadMyOfferings();
  } catch (err) { showToast(err.message, "error"); }
}

async function loadMyOfferings() {
  const wrap = document.getElementById("myOfferingsList");
  const annualBtn = document.getElementById("btnAnnualReceipt");
  if (!wrap) return;
  if (!state.currentUser) {
    state.myOfferings = [];
    if (annualBtn) annualBtn.style.display = "none";
    wrap.innerHTML = `<div style="font-size:13.5px; color:var(--text-muted); padding:8px 0;">로그인하시면 본인의 온라인 헌금 내역과 기부금 영수증을 확인·출력하실 수 있습니다.</div>`;
    return;
  }
  try {
    const d = await apiFetch("/api/offerings/my");
    state.myOfferings = d.offerings || [];
    if (annualBtn) annualBtn.style.display = state.myOfferings.length > 0 ? "inline-flex" : "none";
    wrap.innerHTML = state.myOfferings.map((o, idx) => `
      <div class="my-offering-row">
        <div>
          <div style="font-weight:700; font-size:14px;">${esc(o.transfer_date)} · ₩${Number(o.total_amount || 0).toLocaleString()}</div>
          <div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">${(o.items || []).map((it) => `${esc(it.type)} ₩${Number(it.amount).toLocaleString()}`).join(" / ")}</div>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <span class="status-badge ${o.status === "done" ? "status-approved" : "status-pending"}">${o.status === "done" ? "확인완료" : "접수됨"}</span>
          <button type="button" class="btn btn-soft btn-sm" onclick="openReceiptModal(state.myOfferings[${idx}])">🖨️ 영수증</button>
        </div>
      </div>
    `).join("") || `<div style="font-size:13.5px; color:var(--text-muted); padding:8px 0;">접수된 온라인 헌금 내역이 아직 없습니다.</div>`;
  } catch (_) {}
}

function numberToKoreanCurrency(num) {
  const n = Math.floor(Math.max(0, Number(num) || 0));
  if (n === 0) return "영";
  const digits = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
  const smallUnits = ["", "십", "백", "천"];
  const bigUnits = ["", "만", "억", "조"];
  let res = "";
  let unitIdx = 0;
  let temp = n;
  while (temp > 0) {
    const chunk = temp % 10000;
    if (chunk > 0) {
      let part = "";
      let c = chunk;
      for (let i = 0; i < 4 && c > 0; i++) {
        const d = c % 10;
        if (d > 0) part = digits[d] + smallUnits[i] + part;
        c = Math.floor(c / 10);
      }
      res = part + bigUnits[unitIdx] + res;
    }
    temp = Math.floor(temp / 10000);
    unitIdx++;
  }
  return res;
}

function openReceiptModal(offering, isAnnual = false) {
  if (!offering) return;
  state.currentReceiptData = { offering, isAnnual };
  const s = state.settings || {};
  const today = new Date().toISOString().slice(0, 10);
  const year = (offering.transfer_date || today).slice(0, 4);
  const serial = isAnnual
    ? `HSC-${year}-SUM`
    : `HSC-${year}-${String(offering.id || 1).padStart(4, "0")}`;
  const fullName = s.former_name ? `${s.church_name || "성령의교회"} (${s.former_name})` : (s.church_name || "성령의교회");
  const total = Number(offering.total_amount || 0);
  const krAmount = numberToKoreanCurrency(total);

  const rows = (offering.items || []).map((it) => `
    <tr>
      <td style="text-align:center;">${esc(it.date || offering.transfer_date || today)}</td>
      <td style="text-align:center;">종교단체 기부금 (코드 41)</td>
      <td>${esc(it.type)}</td>
      <td class="num">₩${Number(it.amount || 0).toLocaleString()}</td>
    </tr>
  `).join("");

  const paper = document.getElementById("receiptPaper");
  paper.innerHTML = `
    <div class="rcpt-top-meta">
      <span>일련번호: <strong>${esc(serial)}</strong></span>
      <span>[종교단체 지정기부금 확인서 · 출력용]</span>
    </div>
    <h2 class="rcpt-title">기 부 금 영 수 증</h2>
    <div class="rcpt-subtitle">${isAnnual ? `${esc(year)}년도 연간 합산 기부 내역` : "온라인 헌금 확인서 기반 기부금 영수증"}</div>

    <div class="rcpt-sec-label">1. 기부자</div>
    <table class="rcpt-table">
      <tr>
        <th>성 명</th>
        <td>${esc(offering.donor_name || "")}</td>
        <th>생년월일 / 주민번호</th>
        <td id="rcptRrnCell"></td>
      </tr>
      <tr>
        <th>연 락 처</th>
        <td>${esc(offering.phone || "-")}</td>
        <th>주 소</th>
        <td id="rcptAddrCell"></td>
      </tr>
    </table>

    <div class="rcpt-sec-label">2. 기부금 단체</div>
    <table class="rcpt-table">
      <tr>
        <th>단 체 명</th>
        <td>${esc(fullName)}</td>
        <th>고 유 번 호</th>
        <td>${esc(s.church_reg_no || "(교회 고유번호 기재)")}</td>
      </tr>
      <tr>
        <th>소 속 교 단</th>
        <td>${esc(s.church_denomination || "기독교대한하나님의성회")}</td>
        <th>대 표 자</th>
        <td>${esc(s.pastor_name || "담임목사")}</td>
      </tr>
      <tr>
        <th>소 재 지</th>
        <td colspan="3">${esc(s.address || "울산광역시 울주군 언양읍")} ${s.phone ? `(${esc(s.phone)})` : ""}</td>
      </tr>
    </table>

    <div class="rcpt-sec-label">3. 기부 내용</div>
    <table class="rcpt-table items">
      <thead>
        <tr>
          <th style="width:18%;">기부일자</th>
          <th style="width:28%;">기부금 유형</th>
          <th>헌금 구분 (적요)</th>
          <th style="width:22%;">금액 (원)</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
    </table>

    <div class="rcpt-total-bar">
      <span>합 계 금 액</span>
      <span>일금 ${esc(krAmount)}원정 (₩${total.toLocaleString()})</span>
    </div>

    <div class="rcpt-footer">
      <div style="font-size:13.5px; margin-bottom:10px;">
        「소득세법」 제34조 및 같은 법 시행규칙에 따라 위와 같이 기부금을 수령하였음을 확인합니다.
      </div>
      <div style="font-size:13px; color:#334155;">발급일자: ${esc(today)}</div>
      <div class="rcpt-sign-row">
        <span>${esc(fullName)} 대표자 ${esc((s.pastor_name || "담임목사").replace(/\(.*?\)/g, "").trim())}</span>
        <span class="rcpt-stamp-box">교회<br/>직인</span>
      </div>
    </div>
  `;
  updateReceiptOptionalFields();
  openModal("receiptModal");
}

function updateReceiptOptionalFields() {
  const rrn = document.getElementById("rcptOptRrn")?.value.trim() || "";
  const addr = document.getElementById("rcptOptAddr")?.value.trim() || "";
  const rrnCell = document.getElementById("rcptRrnCell");
  const addrCell = document.getElementById("rcptAddrCell");
  if (rrnCell) rrnCell.textContent = rrn;
  if (addrCell) addrCell.textContent = addr;
}

function openAnnualReceipt() {
  if (!state.myOfferings || state.myOfferings.length === 0) {
    return showToast("출력할 헌금 내역이 없습니다.", "error");
  }
  const thisYear = new Date().getFullYear().toString();
  const yearList = state.myOfferings.filter((o) => String(o.transfer_date || "").startsWith(thisYear));
  const targetList = yearList.length > 0 ? yearList : state.myOfferings;
  const flatItems = [];
  let total = 0;
  for (const o of targetList) {
    for (const it of (o.items || [])) {
      flatItems.push({ date: o.transfer_date, type: it.type, amount: it.amount });
      total += Number(it.amount || 0);
    }
  }
  const first = targetList[0];
  openReceiptModal({
    id: 0,
    transfer_date: first.transfer_date,
    donor_name: first.donor_name || state.currentUser?.name || "",
    phone: first.phone || state.currentUser?.phone || "",
    items: flatItems,
    total_amount: total,
  }, true);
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
  const dynCats = getBoardCategories();
  const catOptions = [];
  if (state.isStaff) {
    dynCats.forEach((c) => catOptions.push({ id: c.id, label: c.label }));
    ["주보", "설교", "일정"].forEach((sCat) => {
      if (!catOptions.some((x) => x.id === sCat)) catOptions.push({ id: sCat, label: sCat });
    });
  } else {
    dynCats.filter((c) => c.visible && !c.staffOnly).forEach((c) => catOptions.push({ id: c.id, label: c.label }));
    if (catOptions.length === 0) {
      catOptions.push({ id: "자유게시판", label: "자유게시판" }, { id: "일반나눔", label: "일반나눔" });
    }
  }
  const cats = catOptions.map((x) => x.id);
  sel.innerHTML = catOptions.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
  if (!defaultCat && state.activeTab === "community" && state.commCat !== "전체" && state.commCat !== "중보기도") {
    defaultCat = normalizeBoardCat(state.commCat);
  }

  state.pendingFiles = [];
  state.keepImages = editPost ? [...(editPost.images || [])] : [];
  document.getElementById("edFiles").value = "";
  document.getElementById("edPostId").value = editPost ? String(editPost.id) : "";
  document.getElementById("editorModalTitle").textContent = editPost ? "✏️ 게시글 수정" : "✍️ 새 글 쓰기";

  if (editPost) {
    const normCat = normalizeBoardCat(editPost.category);
    sel.value = cats.includes(normCat) ? normCat : cats[0];
    sel.disabled = !state.isStaff;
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
  const pushWrap = document.getElementById("edPushWrap");
  const pushChk = document.getElementById("edSendPush");
  if (pushWrap && pushChk) {
    pushWrap.style.display = (state.isStaff && !editPost) ? "flex" : "none";
    pushChk.checked = ["공지사항", "공지", "주보", "설교", "해외선교"].includes(sel.value);
  }
  setEditorPreview(false);
  updateEditorFields();
  onEditorInput();
  renderEditorPreviews();
  openModal("editorModal");
}

function openQuickNotice() {
  openEditorModal("공지사항", null);
  const pin = document.getElementById("edPinned");
  const push = document.getElementById("edSendPush");
  if (pin) pin.checked = true;
  if (push) push.checked = true;
  setTimeout(() => document.getElementById("edTitle")?.focus(), 120);
}

function updateEditorFields() {
  const cat = document.getElementById("edCategory").value;
  const pushChk = document.getElementById("edSendPush");
  if (pushChk && !document.getElementById("edPostId").value) {
    pushChk.checked = ["공지사항", "공지", "주보", "설교", "해외선교"].includes(cat);
  }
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
  if (!editId && document.getElementById("edSendPush")) {
    fd.append("send_push", document.getElementById("edSendPush").checked ? "1" : "0");
  }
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

  document.getElementById("detCatPill").textContent = normalizeBoardCat(post.category);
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

  updateDetailPrevNext(postId);
  openModal("detailModal");
  await loadComments(postId);
}

function getDetailContextList(postId) {
  const cur = state.posts.find((p) => p.id === postId);
  if (!cur) return state.posts;
  if (["설교", "주보"].includes(cur.category)) {
    return state.posts.filter((p) => p.category === cur.category);
  }
  if (state.activeTab === "community" && state.commCat !== "전체" && state.commCat !== "중보기도" && state.commCat !== "일정") {
    return state.posts.filter((p) => matchCommCategory(p.category, state.commCat));
  }
  return state.posts.filter((p) => isCommunityBoardCat(p.category));
}

function updateDetailPrevNext(postId) {
  const prevBtn = document.getElementById("btnDetPrev");
  const nextBtn = document.getElementById("btnDetNext");
  if (!prevBtn || !nextBtn) return;
  const list = getDetailContextList(postId);
  const idx = list.findIndex((p) => p.id === postId);
  prevBtn.disabled = idx <= 0;
  nextBtn.disabled = idx < 0 || idx >= list.length - 1;
}

function stepDetailPost(delta) {
  const list = getDetailContextList(state.currentPostId);
  const idx = list.findIndex((p) => p.id === state.currentPostId);
  const target = list[idx + delta];
  if (target) openPostDetail(target.id);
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
// [실시간 성도 교제 톡 (읽음 표시 · 사진 전송)]
// ============================================================================
function updateChatReadBadges(readCounts) {
  if (!readCounts) return;
  state.chatReadCounts = Object.assign(state.chatReadCounts || {}, readCounts);
  document.querySelectorAll("[data-read-id]").forEach((el) => {
    const id = el.dataset.readId;
    const cnt = Number(state.chatReadCounts[id] || 0);
    el.textContent = cnt > 0 ? `읽음 ${cnt}` : "";
  });
}

async function markChatRead(lastId) {
  if (!lastId || lastId <= state.chatLastMarkedId) return;
  state.chatLastMarkedId = lastId;
  const guestName = document.getElementById("chatGuestName")?.value.trim() || "방문자";
  try {
    await apiFetch("/api/chat/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        last_read_id: lastId,
        client_id: getChatClientId(),
        reader_name: guestName,
      }),
    });
  } catch (_) {}
}

async function loadChat(incremental = false) {
  try {
    const q = incremental && state.chatLastId > 0 ? `?after_id=${state.chatLastId}` : "";
    const data = await apiFetch(`/api/chat${q}`);
    const msgs = data.messages || [];
    const readCounts = data.read_counts || {};
    const box = document.getElementById("chatMessages");
    const subInfo = document.getElementById("chatSubInfo");
    if (subInfo && typeof data.active_readers === "number" && data.active_readers > 0) {
      subInfo.textContent = `따뜻한 안부·사진·기도 나눔 · 최근 참여 성도 ${data.active_readers}명`;
    }
    if (!incremental) {
      box.innerHTML = "";
      state.chatLastId = 0;
    }
    if (msgs.length === 0 && !incremental) {
      box.innerHTML = `<div style="text-align:center; color:var(--text-muted); margin:auto;">첫 인사나 사진을 남겨 성도들과 따뜻한 교제를 시작해 보세요 😊</div>`;
      return;
    }
    if (msgs.length > 0 && box.firstElementChild && !box.firstElementChild.classList.contains("chat-bubble-wrap")) {
      box.innerHTML = "";
    }
    for (const m of msgs) {
      state.chatLastId = Math.max(state.chatLastId, m.id);
      const isMine = state.currentUser && ((state.currentUser.isMaster && m.role === "admin") || (state.currentUser.id > 0 && m.author_user_id === state.currentUser.id));
      const canDel = state.isStaff || isMine;
      const imgUrl = m.image_key ? `/api/images/${encodeURIComponent(m.image_key)}` : "";
      const readCnt = Number(readCounts[m.id] || 0);
      const div = document.createElement("div");
      div.className = `chat-bubble-wrap ${isMine ? "mine" : ""}`;
      div.innerHTML = `
        <div class="chat-author">${esc(m.author)} ${m.role === "admin" ? "⭐" : ""}</div>
        <div class="chat-bubble">
          ${imgUrl ? `<div class="chat-img-wrap"><img class="chat-img" src="${imgUrl}" alt="첨부 사진" loading="lazy" onclick="openLightbox(['${imgUrl}'], 0)" /></div>` : ""}
          ${m.message ? `<div>${esc(m.message)}</div>` : ""}
        </div>
        <div class="chat-time">
          ${esc((m.created_at || "").slice(11, 16))}
          <span class="chat-read-badge" data-read-id="${m.id}">${readCnt > 0 ? `읽음 ${readCnt}` : ""}</span>
          ${canDel ? `<button type="button" style="color:var(--danger); margin-left:4px;" onclick="deleteChatMsg(${m.id})">삭제</button>` : ""}
        </div>`;
      box.appendChild(div);
    }
    updateChatReadBadges(readCounts);
    if (msgs.length > 0) box.scrollTop = box.scrollHeight;
    if (state.chatLastId > 0 && state.activeTab === "chat") {
      markChatRead(state.chatLastId);
    }
  } catch (_) {}
}

async function handleChatPhotoSelect(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const compressed = await compressImage(file, 1280, 0.82);
    state.chatPendingFile = compressed;
    const bar = document.getElementById("chatPhotoPreviewBar");
    const img = document.getElementById("chatPhotoPreviewImg");
    const nameEl = document.getElementById("chatPhotoPreviewName");
    if (img) img.src = URL.createObjectURL(compressed);
    if (nameEl) nameEl.textContent = `${compressed.name} (${Math.round(compressed.size / 1024)}KB)`;
    if (bar) bar.style.display = "flex";
  } catch (_) {
    showToast("사진을 불러오지 못했습니다.", "error");
  }
}

function clearChatPhoto() {
  state.chatPendingFile = null;
  const bar = document.getElementById("chatPhotoPreviewBar");
  if (bar) bar.style.display = "none";
}

async function submitChat(e) {
  e.preventDefault();
  const inp = document.getElementById("chatInput");
  const msg = inp.value.trim();
  if (!msg && !state.chatPendingFile) return;
  inp.value = "";
  await postChatMessage(msg, state.chatPendingFile);
}

async function sendQuickChat(msg) { await postChatMessage(msg, null); }

async function postChatMessage(message, photoFile = null) {
  const btn = document.getElementById("btnChatSend");
  if (btn) btn.disabled = true;
  try {
    const guestName = document.getElementById("chatGuestName").value.trim();
    if (photoFile) {
      const fd = new FormData();
      fd.append("message", message || "");
      fd.append("author", guestName || "성도");
      fd.append("image", photoFile, photoFile.name || "chat.jpg");
      await apiFetch("/api/chat", { method: "POST", body: fd });
      clearChatPhoto();
    } else {
      await apiFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, author: guestName || "성도" }),
      });
    }
    await loadChat(true);
  } catch (err) { showToast(err.message, "error"); }
  finally { if (btn) btn.disabled = false; }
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
  fillBannerSettingsForm();
  renderAdminPopups();
  renderAdminCategories();
  await loadAdminDashboard();
}

function switchAdminTab(tab) {
  document.querySelectorAll("[data-adm-tab]").forEach((b) => b.classList.toggle("active", b.dataset.admTab === tab));
  ["members", "banner", "categories", "offerings", "requests", "settings", "system"].forEach((k) => {
    const el = document.getElementById(`adm-tab-${k}`);
    if (el) el.style.display = k === tab ? "block" : "none";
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

    // 2. 온라인 헌금 확인서 (기부금 영수증 인쇄 버튼 포함)
    state.adminOfferings = d.offerings || [];
    document.getElementById("adm-tab-offerings").innerHTML = state.adminOfferings.map((o, idx) => `
      <div class="card" style="margin-bottom:10px; padding:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <strong>💝 ${esc(o.donor_name)} · ₩${Number(o.total_amount || 0).toLocaleString()}</strong>
          <span class="status-badge ${o.status === "new" ? "status-pending" : "status-approved"}">${o.status === "new" ? "미확인" : "확인완료"}</span>
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin:4px 0;">이체일: ${esc(o.transfer_date)} ${o.phone ? `· 📞 ${esc(o.phone)}` : ""}</div>
        <div style="font-size:13px; margin:6px 0;">${(o.items || []).map((it) => `${esc(it.type)} ₩${Number(it.amount).toLocaleString()}`).join(" / ")}</div>
        ${o.prayer ? `<div style="font-size:13px; background:var(--surface-2); padding:8px 10px; border-radius:8px; margin:6px 0;">🙏 ${esc(o.prayer)}</div>` : ""}
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">
          <button class="btn btn-gold btn-sm" type="button" onclick="openReceiptModal(state.adminOfferings[${idx}])">🖨️ 영수증 인쇄</button>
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
  if (document.getElementById("setChurchRegNo")) document.getElementById("setChurchRegNo").value = s.church_reg_no || "";
  if (document.getElementById("setChurchDenom")) document.getElementById("setChurchDenom").value = s.church_denomination || "기독교대한하나님의성회";
  if (document.getElementById("setLiturgicalSeason")) document.getElementById("setLiturgicalSeason").value = s.liturgical_season || "";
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
    church_reg_no: (document.getElementById("setChurchRegNo")?.value || "").trim(),
    church_denomination: (document.getElementById("setChurchDenom")?.value || "").trim(),
    liturgical_season: (document.getElementById("setLiturgicalSeason")?.value || "").trim(),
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

const ICON_SUN_SVG = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
const ICON_MOON_SVG = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

function toggleDarkMode() {
  const on = document.body.classList.toggle("dark-mode");
  localStorage.setItem("hs_dark_mode", on ? "1" : "0");
  const dm = document.getElementById("btnDarkMode");
  if (dm) dm.innerHTML = on ? ICON_SUN_SVG : ICON_MOON_SVG;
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
    if (dm) dm.innerHTML = ICON_SUN_SVG;
  }
  initBrowserCompat();
  initHeroSlider();
  initMobileSwipe();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  bootstrap();
});


// ============================================================================
// [v4.0 상세 본문 글자 크기 조절]
// ============================================================================
function adjustDetailFont(delta) {
  state.detailFontSize = Math.max(13, Math.min(23, (state.detailFontSize || 15.5) + delta * 1.5));
  const body = document.getElementById("detBody");
  if (body) body.style.fontSize = `${state.detailFontSize}px`;
}

// ============================================================================
// [v4.0 배너 설정 & 홈 공지 팝업 관리 ("오늘 하루 종일 보지 않기")]
// ============================================================================
function getPopupsList() {
  try {
    const arr = JSON.parse(state.settings?.popups_json || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function fillBannerSettingsForm() {
  const s = state.settings || {};
  const vis = document.getElementById("banHeroVisible");
  const auto = document.getElementById("banHeroAutoplay");
  const intv = document.getElementById("banHeroInterval");
  if (vis) vis.checked = s.hero_visible !== "false";
  if (auto) auto.checked = s.hero_autoplay !== "false";
  if (intv) intv.value = String(Math.round(Number(s.hero_interval || 5500) / 1000));
  if (document.getElementById("banSeasonTag")) document.getElementById("banSeasonTag").value = s.liturgical_season || "";
  if (document.getElementById("banSlide1Title")) document.getElementById("banSlide1Title").value = s.slogan || "";
  if (document.getElementById("banSlide1Sub")) document.getElementById("banSlide1Sub").value = s.slogan_verse || "";
  if (document.getElementById("banSlide2Title")) document.getElementById("banSlide2Title").value = s.slide2_title || "";
  if (document.getElementById("banSlide2Sub")) document.getElementById("banSlide2Sub").value = s.slide2_sub || "";
}

async function saveBannerSettings(e) {
  e.preventDefault();
  const sec = Math.max(3, Math.min(20, Number(document.getElementById("banHeroInterval").value) || 5));
  const payload = {
    hero_visible: document.getElementById("banHeroVisible").checked ? "true" : "false",
    hero_autoplay: document.getElementById("banHeroAutoplay").checked ? "true" : "false",
    hero_interval: String(sec * 1000),
    liturgical_season: document.getElementById("banSeasonTag").value.trim(),
    slogan: document.getElementById("banSlide1Title").value.trim(),
    slogan_verse: document.getElementById("banSlide1Sub").value.trim(),
    slide2_title: document.getElementById("banSlide2Title").value.trim(),
    slide2_sub: document.getElementById("banSlide2Sub").value.trim(),
  };
  try {
    await apiFetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: payload }),
    });
    showToast("배너 설정이 즉시 반영되었습니다!", "success");
    await bootstrap();
    fillBannerSettingsForm();
  } catch (err) { showToast(err.message, "error"); }
}

function renderAdminPopups() {
  const wrap = document.getElementById("admPopupList");
  if (!wrap) return;
  const list = getPopupsList();
  wrap.innerHTML = list.map((p) => `
    <div class="cat-mgr-row ${p.active ? "" : "is-hidden"}">
      <div style="min-width:0; flex:1;">
        <div style="font-weight:700; font-size:14px;">${p.active ? "🟢" : "⚪"} ${esc(p.title)}</div>
        <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
          ${p.start_date || p.end_date ? `기간: ${esc(p.start_date || "상시")} ~ ${esc(p.end_date || "상시")}` : "상시 노출"}
          ${p.image_key ? " · 🖼 사진 포함" : ""}
        </div>
      </div>
      <div class="cat-mgr-controls">
        <button type="button" class="mini-toggle ${p.active ? "on" : ""}" onclick="togglePopupActive('${esc(p.id)}')">${p.active ? "노출중" : "꺼짐"}</button>
        <button type="button" class="btn btn-soft btn-sm" onclick="editPopupItem('${esc(p.id)}')">수정</button>
        <button type="button" class="btn btn-danger btn-sm" onclick="deletePopupItem('${esc(p.id)}')">삭제</button>
      </div>
    </div>
  `).join("") || `<div style="font-size:13px; color:var(--text-muted); padding:6px 0;">등록된 공지 팝업이 없습니다. 아래에서 새 팝업을 만들어 보세요.</div>`;
}

async function handlePopupImageUpload(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    showToast("팝업 이미지를 업로드 중입니다...");
    const compressed = await compressImage(file, 1400, 0.84);
    const fd = new FormData();
    fd.append("image", compressed);
    const res = await apiFetch("/api/admin/upload-image", { method: "POST", body: fd });
    document.getElementById("popImageKey").value = res.key || "";
    renderPopupDraftPreview();
    showToast("팝업 이미지가 첨부되었습니다.", "success");
  } catch (err) { showToast(err.message, "error"); }
}

function renderPopupDraftPreview() {
  const key = document.getElementById("popImageKey")?.value || "";
  const prev = document.getElementById("popImagePreview");
  const clearBtn = document.getElementById("btnPopImgClear");
  if (clearBtn) clearBtn.style.display = key ? "inline-flex" : "none";
  if (prev) {
    prev.innerHTML = key ? `<img src="/api/images/${encodeURIComponent(key)}" alt="팝업 미리보기" style="max-height:130px; border-radius:10px; border:1px solid var(--border);" />` : "";
  }
}

function clearPopupImageDraft() {
  document.getElementById("popImageKey").value = "";
  renderPopupDraftPreview();
}

function resetPopupForm() {
  document.getElementById("popEditId").value = "";
  document.getElementById("popFormHeading").textContent = "+ 새 공지 팝업 만들기";
  document.getElementById("popTitle").value = "";
  document.getElementById("popBody").value = "";
  document.getElementById("popStartDate").value = "";
  document.getElementById("popEndDate").value = "";
  document.getElementById("popLinkLabel").value = "";
  document.getElementById("popLinkUrl").value = "";
  document.getElementById("popImageKey").value = "";
  document.getElementById("popActive").checked = true;
  document.getElementById("btnPopCancelEdit").style.display = "none";
  renderPopupDraftPreview();
}

function editPopupItem(id) {
  const item = getPopupsList().find((x) => x.id === id);
  if (!item) return;
  document.getElementById("popEditId").value = item.id;
  document.getElementById("popFormHeading").textContent = "✏️ 공지 팝업 수정";
  document.getElementById("popTitle").value = item.title || "";
  document.getElementById("popBody").value = item.body || "";
  document.getElementById("popStartDate").value = item.start_date || "";
  document.getElementById("popEndDate").value = item.end_date || "";
  document.getElementById("popLinkLabel").value = item.link_label || "";
  document.getElementById("popLinkUrl").value = item.link_url || "";
  document.getElementById("popImageKey").value = item.image_key || "";
  document.getElementById("popActive").checked = Boolean(item.active);
  document.getElementById("btnPopCancelEdit").style.display = "inline-flex";
  renderPopupDraftPreview();
}

async function persistPopups(list, msg = "팝업 설정이 저장되었습니다!") {
  await apiFetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings: { popups_json: JSON.stringify(list) } }),
  });
  state.settings.popups_json = JSON.stringify(list);
  renderAdminPopups();
  showToast(msg, "success");
}

async function savePopupItem(e) {
  e.preventDefault();
  const list = getPopupsList();
  const editId = document.getElementById("popEditId").value;
  const item = {
    id: editId || ("pop_" + Date.now().toString(36)),
    title: document.getElementById("popTitle").value.trim(),
    body: document.getElementById("popBody").value.trim(),
    start_date: document.getElementById("popStartDate").value,
    end_date: document.getElementById("popEndDate").value,
    link_label: document.getElementById("popLinkLabel").value.trim(),
    link_url: document.getElementById("popLinkUrl").value.trim(),
    image_key: document.getElementById("popImageKey").value.trim(),
    active: document.getElementById("popActive").checked,
    updated_at: Date.now(),
  };
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) list[idx] = item;
  else list.unshift(item);
  try {
    await persistPopups(list, editId ? "팝업이 수정되었습니다!" : "새 공지 팝업이 등록되었습니다!");
    resetPopupForm();
  } catch (err) { showToast(err.message, "error"); }
}

async function togglePopupActive(id) {
  const list = getPopupsList().map((x) => x.id === id ? { ...x, active: !x.active, updated_at: Date.now() } : x);
  try { await persistPopups(list, "팝업 노출 상태가 변경되었습니다."); }
  catch (err) { showToast(err.message, "error"); }
}

async function deletePopupItem(id) {
  if (!confirm("이 공지 팝업을 삭제할까요?")) return;
  const list = getPopupsList().filter((x) => x.id !== id);
  try { await persistPopups(list, "팝업이 삭제되었습니다."); }
  catch (err) { showToast(err.message, "error"); }
}

function checkAndShowHomePopup(forcePreview = false) {
  const today = getKstTodayStr();
  const all = getPopupsList();
  const active = all.filter((p) => {
    if (!p.active && !forcePreview) return false;
    if (!forcePreview) {
      if (p.start_date && today < p.start_date) return false;
      if (p.end_date && today > p.end_date) return false;
    }
    return true;
  });
  if (active.length === 0) {
    if (forcePreview) showToast("미리볼 팝업이 없습니다. 먼저 팝업을 등록해 주세요.", "info");
    return;
  }
  if (!forcePreview) {
    const dismissedDate = localStorage.getItem("hs_popup_dismiss_date");
    const dismissedTs = Number(localStorage.getItem("hs_popup_dismiss_ts") || 0);
    const latestUpdate = Math.max(...active.map((p) => Number(p.updated_at || 0)));
    if (dismissedDate === today && dismissedTs >= latestUpdate) return;
  }
  state.popupShownThisSession = true;
  state.homePopupList = active;
  state.homePopupIdx = 0;
  renderHomePopupContent();
  openModal("homePopupModal");
}

function previewHomePopup() {
  closeModal("adminModal");
  checkAndShowHomePopup(true);
}

function renderHomePopupContent() {
  const list = state.homePopupList || [];
  const p = list[state.homePopupIdx];
  if (!p) return;
  document.getElementById("homePopupTitle").textContent = p.title || "교회 안내";
  const imgWrap = document.getElementById("homePopupImgWrap");
  if (p.image_key) {
    imgWrap.style.display = "block";
    imgWrap.innerHTML = `<img src="/api/images/${encodeURIComponent(p.image_key)}" alt="${esc(p.title)}" onclick="openLightbox(['/api/images/${encodeURIComponent(p.image_key)}'], 0)" style="cursor:zoom-in;" />`;
  } else {
    imgWrap.style.display = "none";
    imgWrap.innerHTML = "";
  }
  document.getElementById("homePopupBody").innerHTML = p.body ? renderMarkdownLite(p.body) : "";
  const linkWrap = document.getElementById("homePopupLinkWrap");
  const linkBtn = document.getElementById("homePopupLinkBtn");
  if (p.link_url) {
    linkWrap.style.display = "block";
    linkBtn.href = p.link_url;
    linkBtn.textContent = p.link_label || "자세히 보기 →";
  } else {
    linkWrap.style.display = "none";
  }
  const counter = document.getElementById("homePopupCounter");
  const nav = document.getElementById("homePopupNav");
  if (list.length > 1) {
    counter.style.display = "inline";
    counter.textContent = `${state.homePopupIdx + 1} / ${list.length}`;
    nav.style.display = "flex";
  } else {
    counter.style.display = "none";
    nav.style.display = "none";
  }
}

function stepHomePopup(delta) {
  const n = state.homePopupList.length;
  if (n <= 1) return;
  state.homePopupIdx = (state.homePopupIdx + delta + n) % n;
  renderHomePopupContent();
}

function closeHomePopup(dismissToday = false) {
  if (dismissToday) {
    localStorage.setItem("hs_popup_dismiss_date", getKstTodayStr());
    localStorage.setItem("hs_popup_dismiss_ts", String(Date.now()));
    showToast("오늘 하루 동안 공지 팝업을 표시하지 않습니다.");
  }
  closeModal("homePopupModal");
}

// ============================================================================
// [v4.0 동적 게시판 카테고리 관리 (순서 이동 · 숨김/표시 · 홈 노출 · 추가/삭제)]
// ============================================================================
function renderAdminCategories() {
  const wrap = document.getElementById("admCategoryList");
  if (!wrap) return;
  const cats = getBoardCategories();
  wrap.innerHTML = cats.map((c, idx) => `
    <div class="cat-mgr-row ${c.visible ? "" : "is-hidden"}">
      <div style="min-width:0; flex:1;">
        <strong style="font-size:14px;">${idx + 1}. ${esc(c.label)}</strong>
        <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
          ${c.visible ? "메뉴 표시중" : "숨김 상태"} · ${c.showOnHome ? "홈 노출(5개/페이지)" : "홈 미노출"} · ${c.staffOnly ? "관리자 작성" : "성도 작성 가능"}
        </div>
      </div>
      <div class="cat-mgr-controls">
        <button type="button" class="btn btn-soft btn-sm" ${idx === 0 ? "disabled" : ""} onclick="moveCategory(${idx}, -1)" title="위로 이동">▲</button>
        <button type="button" class="btn btn-soft btn-sm" ${idx === cats.length - 1 ? "disabled" : ""} onclick="moveCategory(${idx}, 1)" title="아래로 이동">▼</button>
        <button type="button" class="mini-toggle ${c.visible ? "on" : ""}" onclick="toggleCategoryFlag(${idx}, 'visible')">${c.visible ? "표시" : "숨김"}</button>
        ${!isNoticeCat(c.id) ? `<button type="button" class="mini-toggle ${c.showOnHome ? "on" : ""}" onclick="toggleCategoryFlag(${idx}, 'showOnHome')">홈노출</button>` : ""}
        <button type="button" class="mini-toggle ${!c.staffOnly ? "on" : ""}" onclick="toggleCategoryFlag(${idx}, 'staffOnly')">${c.staffOnly ? "관리자" : "성도글"}</button>
        ${!c.system ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteCategory(${idx})">삭제</button>` : ""}
      </div>
    </div>
  `).join("");
}

async function saveBoardCategories(cats, msg = "카테고리 설정이 즉시 반영되었습니다!") {
  await apiFetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings: { board_categories: JSON.stringify(cats) } }),
  });
  state.settings.board_categories = JSON.stringify(cats);
  renderAdminCategories();
  renderCommCategoryBar();
  renderHome();
  renderCommunity();
  showToast(msg, "success");
}

async function moveCategory(idx, delta) {
  const cats = getBoardCategories();
  const target = idx + delta;
  if (target < 0 || target >= cats.length) return;
  const tmp = cats[idx];
  cats[idx] = cats[target];
  cats[target] = tmp;
  try { await saveBoardCategories(cats, "카테고리 순서가 변경되었습니다."); }
  catch (err) { showToast(err.message, "error"); }
}

async function toggleCategoryFlag(idx, field) {
  const cats = getBoardCategories();
  if (!cats[idx]) return;
  cats[idx][field] = !cats[idx][field];
  try { await saveBoardCategories(cats); }
  catch (err) { showToast(err.message, "error"); }
}

async function addNewCategory(e) {
  e.preventDefault();
  const name = document.getElementById("newCatName").value.trim();
  if (!name) return;
  const cats = getBoardCategories();
  if (cats.some((c) => c.id === name || c.label === name)) {
    return showToast("이미 같은 이름의 카테고리가 존재합니다.", "error");
  }
  cats.push({
    id: name,
    label: name,
    visible: true,
    showOnHome: document.getElementById("newCatShowHome").checked,
    staffOnly: !document.getElementById("newCatMemberWrite").checked,
    system: false,
  });
  try {
    await saveBoardCategories(cats, `'${name}' 카테고리가 추가되었습니다!`);
    e.target.reset();
    document.getElementById("newCatMemberWrite").checked = true;
    document.getElementById("newCatShowHome").checked = true;
  } catch (err) { showToast(err.message, "error"); }
}

async function deleteCategory(idx) {
  const cats = getBoardCategories();
  const target = cats[idx];
  if (!target || target.system) return;
  if (!confirm(`'${target.label}' 카테고리를 목록에서 삭제할까요? (기존 게시글 데이터는 보존됩니다)`)) return;
  cats.splice(idx, 1);
  try { await saveBoardCategories(cats, "카테고리가 삭제되었습니다."); }
  catch (err) { showToast(err.message, "error"); }
}
