/**
 * 성령의교회 (구 순복음한사랑교회 · 울산 언양) 공식 홈페이지 & 커뮤니티 백엔드
 * Cloudflare Workers + D1 + R2 + RFC 8291/8292 Web Push + 회원가입/승인/권한 관리
 */

let _dbInitialized = false;

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function getKstTimestamp() {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${kst.getUTCFullYear()}-${p(kst.getUTCMonth() + 1)}-${p(kst.getUTCDate())} ${p(kst.getUTCHours())}:${p(kst.getUTCMinutes())}:${p(kst.getUTCSeconds())}`;
}

function base64UrlEncode(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str) {
  const padded = String(str || "").replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(str || "").length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatUint8(...arrays) {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}

async function hkdfExpand(prk, info, len) {
  const t1 = await hmacSha256(prk, concatUint8(info, new Uint8Array([1])));
  return t1.slice(0, len);
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// PBKDF2-SHA256 비밀번호 해시 (회원 계정 보안)
async function hashPassword(password, saltHex = null) {
  const saltBytes = saltHex
    ? new Uint8Array(saltHex.match(/.{1,2}/g).map((b) => parseInt(b, 16)))
    : crypto.getRandomValues(new Uint8Array(16));
  const usedSaltHex = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  const keyMat = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" }, keyMat, 256);
  const hashHex = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${usedSaltHex}:${hashHex}`;
}

async function verifyPasswordHash(password, stored) {
  const parts = String(stored || "").split(":");
  if (parts.length !== 2) return false;
  const computed = await hashPassword(password, parts[0]);
  return computed === stored;
}

// ============================================================================
// [1. D1 자동 초기화 및 기본 교회 설정 시드]
// ============================================================================
const DEFAULT_SETTINGS = {
  church_name: "성령의 교회",
  former_name: "구 울산순복음한사랑교회",
  slogan: "오순절 성령의 강력한 역사,\n말씀이 살아 숨 쉬는 교회",
  slogan_verse: "오직 성령이 너희에게 임하시면 너희가 권능을 받고 땅 끝까지 이르러 내 증인이 되리라 (행 1:8)",
  slide2_title: "상처받은 영혼을 치유하고\n세상의 빛과 소금이 되는 공동체",
  slide2_sub: "기독교대한하나님의성회 소속 · 열방을 품는 건강한 성령 공동체",
  pastor_name: "김경희 담임목사",
  pastor_greeting: "할렐루야! 주님의 이름으로 사랑하고 축복합니다.\n\n언양 땅에 세워진 성령의 교회(구 울산순복음한사랑교회)는 오순절 성령의 강력한 역사와 말씀이 살아 숨 쉬는 생명 공동체입니다.\n\n예수 그리스도의 십자가 사랑으로 상처받은 영혼을 치유하고, 성령 충만함을 입어 세상의 빛과 소금의 역할을 다하며, 열방을 향한 해외선교 사역에 마음을 모아 헌신하는 건강한 교회로 나아가고자 합니다.\n\n이곳에서 참된 평안을 누리며, 하나님이 예비하신 놀라운 축복을 함께 나누시길 간절히 기도합니다.",
  mission_vision: "1. 성령 충만한 예배와 말씀 양육을 통해 영적 군사를 세우는 교회\n2. 열방과 해외선교지(선교사님·현지 교회)를 위한 중보와 후원\n3. 다음 세대와 지역 사회를 품고 이웃 사랑을 실천하는 따뜻한 공동체",
  address: "울산광역시 울주군 언양읍",
  parking_info: "교회 내 전용 주차장 및 인근 공영 주차장 이용 가능",
  phone: "052-000-0000",
  worship_times: JSON.stringify([
    { name: "주일 예배", time: "주일 오전 11:00", place: "본당 대예배실" },
    { name: "주일 오후 예배", time: "주일 오후 2:00", place: "본당 대예배실" },
    { name: "수요 기도회", time: "수요일 오후 7:30", place: "비전홀" },
    { name: "매일 저녁 기도회", time: "매일 오후 8:00", place: "소예배실" },
    { name: "새벽 기도회", time: "매일 오전 5:00", place: "소예배실" }
  ]),
  bank_name: "은행명 (관리자 설정에서 입력)",
  bank_account: "계좌번호 (관리자 설정에서 입력)",
  bank_holder: "성령의교회",
  offering_info: "입금자란에 성함과 헌금종류를 함께 기재해 주세요. (예: 홍길동십일, 홍길동선교, 홍길동감사)",
  youtube_channel_url: "",
  weekly_banner: "주일 예배 오전 11:00 · 오후 2:00 | 수요 기도회 오후 7:30 · 매일 저녁 기도회 오후 8:00",
  hero_image_key: "",
  hero_image_key_2: "",
  pastor_image_key: "",
  church_reg_no: "",
  church_denomination: "기독교대한하나님의성회",
  liturgical_season: "기독교대한하나님의성회 · 울산 언양",
  allow_guest_grace_post: "false", // true면 비회원도 일반나눔/자유게시판 작성 가능, false면 승인된 회원만 작성
  hero_visible: "true",
  hero_autoplay: "true",
  hero_interval: "5500",
  board_categories: "[{\"id\": \"공지사항\", \"label\": \"공지사항\", \"visible\": true, \"showOnHome\": true, \"staffOnly\": true, \"system\": true}, {\"id\": \"자유게시판\", \"label\": \"자유게시판\", \"visible\": true, \"showOnHome\": true, \"staffOnly\": false, \"system\": true}, {\"id\": \"일반나눔\", \"label\": \"일반나눔\", \"visible\": true, \"showOnHome\": true, \"staffOnly\": false, \"system\": true}, {\"id\": \"해외선교\", \"label\": \"해외선교\", \"visible\": true, \"showOnHome\": true, \"staffOnly\": true, \"system\": true}, {\"id\": \"행사사진\", \"label\": \"행사사진\", \"visible\": true, \"showOnHome\": true, \"staffOnly\": true, \"system\": true}, {\"id\": \"새가족·환영\", \"label\": \"새가족·환영\", \"visible\": true, \"showOnHome\": false, \"staffOnly\": false, \"system\": false}, {\"id\": \"찬양·경배\", \"label\": \"찬양·경배\", \"visible\": true, \"showOnHome\": false, \"staffOnly\": true, \"system\": false}, {\"id\": \"다음세대\", \"label\": \"다음세대(교육부)\", \"visible\": true, \"showOnHome\": false, \"staffOnly\": true, \"system\": false}, {\"id\": \"구역·소그룹\", \"label\": \"구역·소그룹\", \"visible\": true, \"showOnHome\": false, \"staffOnly\": false, \"system\": false}, {\"id\": \"선교후원·구제\", \"label\": \"선교후원·구제\", \"visible\": false, \"showOnHome\": false, \"staffOnly\": true, \"system\": false}]",
  popups_json: "[]",
};

async function initDatabase(env) {
  if (_dbInitialized) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_settings (key TEXT PRIMARY KEY, value TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      duty TEXT DEFAULT '성도',
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'pending',
      memo TEXT DEFAULT '',
      created_at TEXT,
      approved_at TEXT DEFAULT '',
      last_login_at TEXT DEFAULT ''
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT '공지',
      title TEXT NOT NULL,
      content TEXT DEFAULT '',
      author TEXT DEFAULT '관리자',
      author_user_id INTEGER DEFAULT 0,
      event_date TEXT DEFAULT '',
      event_end_date TEXT DEFAULT '',
      youtube_url TEXT DEFAULT '',
      scripture TEXT DEFAULT '',
      image_keys TEXT DEFAULT '[]',
      is_pinned INTEGER DEFAULT 0,
      view_count INTEGER DEFAULT 0,
      created_at TEXT,
      updated_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      author TEXT NOT NULL,
      author_user_id INTEGER DEFAULT 0,
      content TEXT NOT NULL,
      created_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_prayers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author TEXT NOT NULL,
      author_user_id INTEGER DEFAULT 0,
      content TEXT NOT NULL,
      is_private INTEGER DEFAULT 0,
      amen_count INTEGER DEFAULT 0,
      created_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      req_type TEXT NOT NULL DEFAULT '새가족',
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      message TEXT DEFAULT '',
      status TEXT DEFAULT 'new',
      created_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_push_subs (
      endpoint TEXT PRIMARY KEY,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      user_id INTEGER DEFAULT 0,
      device_info TEXT DEFAULT '',
      updated_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_offerings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER DEFAULT 0,
      transfer_date TEXT NOT NULL,
      donor_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      items_json TEXT DEFAULT '[]',
      total_amount INTEGER DEFAULT 0,
      prayer TEXT DEFAULT '',
      status TEXT DEFAULT 'new',
      created_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_chat (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author TEXT NOT NULL,
      author_user_id INTEGER DEFAULT 0,
      role TEXT DEFAULT 'member',
      message TEXT NOT NULL,
      image_key TEXT DEFAULT '',
      created_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_chat_reads (
      reader_key TEXT PRIMARY KEY,
      reader_name TEXT DEFAULT '',
      last_read_id INTEGER DEFAULT 0,
      updated_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS church_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT DEFAULT '방문자',
      action TEXT NOT NULL,
      detail TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      created_at TEXT
    )`),
  ]);

  // 기존 DB 업그레이드 시 누락 컬럼 안전 추가
  const migrations = [
    "ALTER TABLE church_posts ADD COLUMN author_user_id INTEGER DEFAULT 0",
    "ALTER TABLE church_posts ADD COLUMN view_count INTEGER DEFAULT 0",
    "ALTER TABLE church_comments ADD COLUMN author_user_id INTEGER DEFAULT 0",
    "ALTER TABLE church_prayers ADD COLUMN author_user_id INTEGER DEFAULT 0",
    "ALTER TABLE church_prayers ADD COLUMN is_private INTEGER DEFAULT 0",
    "ALTER TABLE church_push_subs ADD COLUMN user_id INTEGER DEFAULT 0",
    "ALTER TABLE church_offerings ADD COLUMN user_id INTEGER DEFAULT 0",
    "ALTER TABLE church_chat ADD COLUMN image_key TEXT DEFAULT ''",
  ];
  for (const sql of migrations) {
    await env.DB.prepare(sql).run().catch(() => {});
  }

  // 기본 설정 시드 (없는 키만 삽입)
  const existing = await env.DB.prepare("SELECT key FROM church_settings").all();
  const existingKeys = new Set((existing.results || []).map((r) => r.key));
  const seedStmts = [];
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!existingKeys.has(k)) {
      seedStmts.push(env.DB.prepare("INSERT OR IGNORE INTO church_settings (key, value) VALUES (?, ?)").bind(k, v));
    }
  }
  if (seedStmts.length > 0) await env.DB.batch(seedStmts);

  // 첫 방문 시 환영 공지·게시판·주보·설교 초기 시드 (글이 0개일 때만)
  const postCnt = await env.DB.prepare("SELECT COUNT(*) AS c FROM church_posts").first();
  if (!postCnt || Number(postCnt.c) === 0) {
    const now = getKstTimestamp();
    const today = now.slice(0, 10);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO church_posts (category, title, content, author, event_date, is_pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`)
        .bind(
          "공지사항",
          "성령의 교회(구 울산순복음한사랑교회) 새 홈페이지가 열렸습니다",
          "할렐루야! 울산 언양 성령의 교회 공식 홈페이지 및 모바일 커뮤니티에 오신 것을 환영합니다.\n\n## 주요 이용 안내\n- 매주 주일 예배(오전 11:00 / 오후 2:00), 수요 기도회(오후 7:30), 매일 저녁·새벽 기도회 안내를 확인하실 수 있습니다.\n- 온라인 주보, 설교 말씀, 공지사항, 해외선교 소식을 스마트폰 앱처럼 편리하게 받아보실 수 있습니다.\n- 우측 상단 [로그인 / 가입]에서 회원가입을 신청하시면 관리자 승인 후 **자유게시판**과 **일반나눔**에서 성도들과 자유롭게 소통하실 수 있습니다.",
          "김경희 담임목사",
          today,
          now,
          now
        ),
      env.DB.prepare(`INSERT INTO church_posts (category, title, content, author, event_date, is_pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`)
        .bind(
          "자유게시판",
          "성도님들과 따뜻한 인사와 은혜를 나누는 자유게시판입니다",
          "성령의 교회 성도님들, 반갑습니다!\n\n이곳 자유게시판과 일반나눔 게시판은 성도님들께서 주일 예배 은혜, 일상 감사, 소그룹 소식, 기도 부탁을 편하게 나누실 수 있는 소통 공간입니다.\n\n우측 상단 로그인 후 글쓰기 버튼을 눌러 첫 인사를 남겨 보세요.",
          "관리자",
          today,
          now,
          now
        ),
      env.DB.prepare(`INSERT INTO church_posts (category, title, content, author, event_date, is_pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`)
        .bind(
          "해외선교",
          "열방을 품는 해외선교 사역 및 중보기도 안내",
          "성령의 교회는 땅 끝까지 증인이 되라는 주님의 지상명령을 품고 해외선교 사역에 마음을 모으고 있습니다.\n\n선교지 소식과 현지 교회 기도제목, 사역 사진들이 이 게시판과 행사사진 갤러리에 지속적으로 올라올 예정입니다. 선교사님들과 현지 성도들을 위해 매일 함께 기도해 주세요.",
          "해외선교팀",
          today,
          now,
          now
        ),
      env.DB.prepare(`INSERT INTO church_posts (category, title, content, author, event_date, is_pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`)
        .bind(
          "주보",
          "이번 주 주일 예배 주보 안내",
          "## 주일 예배 안내\n- 주일 예배: 주일 오전 11:00 (본당 대예배실)\n- 주일 오후 예배: 주일 오후 2:00 (본당 대예배실)\n- 수요 기도회: 수요일 오후 7:30 (비전홀)\n- 매일 저녁 기도회: 매일 오후 8:00 (소예배실)\n- 새벽 기도회: 매일 오전 5:00 (소예배실)\n\n관리자 로그인 후 주보 이미지를 첨부하시면 홈 화면 '이번 주 온라인 주보' 카드에 즉시 크게 표시됩니다.",
          "관리자",
          today,
          now,
          now
        ),
      env.DB.prepare(`INSERT INTO church_posts (category, title, content, author, event_date, scripture, is_pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`)
        .bind(
          "설교",
          "오직 성령이 너희에게 임하시면",
          "> 오직 성령이 너희에게 임하시면 너희가 권능을 받고 예루살렘과 온 유대와 사마리아와 땅 끝까지 이르러 내 증인이 되리라 (사도행전 1:8)\n\n관리자 로그인 후 유튜브 설교 링크를 붙여넣으시면 썸네일과 영상 플레이어가 자동으로 표시됩니다. 이 예시 글은 관리자 화면에서 언제든 수정하거나 삭제하실 수 있습니다.",
          "김경희 담임목사",
          today,
          "사도행전 1:8",
          now,
          now
        ),
    ]);
  }
  _dbInitialized = true;
}

// ============================================================================
// [2. 통합 세션 인증 (관리자 마스터 로그인 + 일반 회원가입/승인 로그인)]
// ============================================================================
async function getSessionSecret(env) {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim()) return env.SESSION_SECRET.trim();
  if (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.trim()) return `hs_secret_${env.ADMIN_PASSWORD.trim()}`;
  const row = await env.DB.prepare("SELECT value FROM church_settings WHERE key = 'session_secret'").first().catch(() => null);
  if (row?.value) return row.value;
  const generated = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT OR REPLACE INTO church_settings (key, value) VALUES ('session_secret', ?)").bind(generated).run().catch(() => {});
  return generated;
}

async function getAdminMasterPassword(env) {
  return (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.trim()) || "church2026!";
}

async function verifyAdminPassword(env, inputPw) {
  const row = await env.DB.prepare("SELECT value FROM church_settings WHERE key = 'admin_password_hash'").first().catch(() => null);
  if (row?.value) {
    const h = await sha256Hex(`hs_church_salt_${inputPw}`);
    return h === row.value;
  }
  return inputPw === (await getAdminMasterPassword(env));
}

function buildCookieHeader(name, value, request, maxAge = 2592000) {
  const isHttps = new URL(request.url).protocol === "https:";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps ? "; Secure" : ""}`;
}

async function createSessionToken(env, payloadObj) {
  const secret = await getSessionSecret(env);
  const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ ...payloadObj, iat: Date.now() })));
  const sig = base64UrlEncode(await hmacSha256(new TextEncoder().encode(secret), new TextEncoder().encode(payload)));
  return `${payload}.${sig}`;
}

async function getCurrentUser(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const m = cookie.match(/(?:^|;\s*)hs_session=([^;]+)/);
  if (!m) return null;
  const parts = m[1].split(".");
  if (parts.length !== 2) return null;
  try {
    const secret = await getSessionSecret(env);
    const expected = base64UrlEncode(await hmacSha256(new TextEncoder().encode(secret), new TextEncoder().encode(parts[0])));
    if (expected !== parts[1]) return null;
    const data = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    if (!data || !data.iat || Date.now() - data.iat > 30 * 24 * 3600 * 1000) return null;

    // 마스터 관리자 세션
    if (data.kind === "master_admin") {
      return { id: 0, username: "admin", name: "관리자", duty: "관리자", role: "admin", status: "approved", isMaster: true };
    }
    // 일반 회원 세션 (실시간 DB 상태 검증: 정지/삭제 시 즉시 차단)
    if (data.kind === "member" && data.uid) {
      const u = await env.DB.prepare("SELECT id, username, name, phone, duty, role, status FROM church_users WHERE id = ?").bind(data.uid).first();
      if (!u || u.status !== "approved") return null;
      return { ...u, isMaster: false };
    }
    return null;
  } catch (_) {
    return null;
  }
}

function isAdminUser(user) {
  return Boolean(user && user.role === "admin");
}

function isStaffOrAdmin(user) {
  return Boolean(user && (user.role === "admin" || user.role === "staff"));
}

function logEvent(env, ctx, actor, action, detail, request) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const task = env.DB.prepare("INSERT INTO church_logs (actor, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(actor || "방문자", action, String(detail || "").slice(0, 240), ip, getKstTimestamp())
    .run()
    .catch(() => {});
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
}

// ============================================================================
// [3. Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)]
// ============================================================================
async function getOrCreateVapid(env) {
  const row = await env.DB.prepare("SELECT value FROM church_settings WHERE key = 'vapid_keys'").first().catch(() => null);
  if (row?.value) {
    try { const p = JSON.parse(row.value); if (p.publicKey && p.privateJwk) return p; } catch (_) {}
  }
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const rec = { publicKey: base64UrlEncode(rawPub), privateJwk };
  const s = JSON.stringify(rec);
  await env.DB.prepare("INSERT INTO church_settings (key, value) VALUES ('vapid_keys', ?) ON CONFLICT(key) DO UPDATE SET value = ?").bind(s, s).run();
  return rec;
}

async function sendWebPushToRole(env, ctx, targetRole, payloadObj) {
  const run = async () => {
    try {
      const q = targetRole === "all"
        ? await env.DB.prepare("SELECT * FROM church_push_subs").all()
        : await env.DB.prepare("SELECT * FROM church_push_subs WHERE role = ?").bind(targetRole).all();
      const subs = q.results || [];
      if (subs.length === 0) return [];
      const vapid = await getOrCreateVapid(env);
      const te = new TextEncoder();
      const payloadStr = JSON.stringify(payloadObj);

      return await Promise.all(subs.map(async (sub) => {
        try {
          const origin = new URL(sub.endpoint).origin;
          const hdr = base64UrlEncode(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
          const pay = base64UrlEncode(te.encode(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: "mailto:admin@church.local" })));
          const priv = await crypto.subtle.importKey("jwk", vapid.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
          const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, te.encode(`${hdr}.${pay}`)));
          const authHeader = `vapid t=${hdr}.${pay}.${base64UrlEncode(sig)}, k=${vapid.publicKey}`;

          const uaPub = base64UrlToBytes(sub.p256dh);
          const authSec = base64UrlToBytes(sub.auth);
          const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
          const asKp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
          const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", asKp.publicKey));
          const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asKp.privateKey, 256));
          const salt = crypto.getRandomValues(new Uint8Array(16));
          const prkKey = await hmacSha256(authSec, shared);
          const ikm = await hkdfExpand(prkKey, concatUint8(te.encode("WebPush: info\0"), uaPub, asPub), 32);
          const prk = await hmacSha256(salt, ikm);
          const cek = await hkdfExpand(prk, te.encode("Content-Encoding: aes128gcm\0"), 16);
          const nonce = await hkdfExpand(prk, te.encode("Content-Encoding: nonce\0"), 12);
          const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
          const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, concatUint8(te.encode(payloadStr), new Uint8Array([2]))));
          const bodyBytes = concatUint8(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPub.length]), asPub, ct);

          const res = await fetch(sub.endpoint, {
            method: "POST",
            headers: { "Authorization": authHeader, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": "86400", "Urgency": "high" },
            body: bodyBytes,
          });
          if (res.status === 404 || res.status === 410) {
            await env.DB.prepare("DELETE FROM church_push_subs WHERE endpoint = ?").bind(sub.endpoint).run().catch(() => {});
          }
          return { ok: res.ok, status: res.status };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      }));
    } catch (_) { return []; }
  };
  if (ctx && typeof ctx.waitUntil === "function") { ctx.waitUntil(run()); return true; }
  return await run();
}

// ============================================================================
// [4. Main Request Router]
// ============================================================================
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // R2 이미지 서빙
    if (url.pathname.startsWith("/api/images/")) {
      const key = decodeURIComponent(url.pathname.replace("/api/images/", ""));
      if (!key || key.includes("..")) return new Response("Invalid key", { status: 400 });
      const obj = await env.BUCKET.get(key);
      if (!obj) return new Response("Not Found", { status: 404 });
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("etag", obj.httpEtag);
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      return new Response(obj.body, { headers });
    }

    if (url.pathname.startsWith("/api/")) {
      try {
        await initDatabase(env);
        const user = await getCurrentUser(request, env);
        const isAdmin = isAdminUser(user);
        const isStaff = isStaffOrAdmin(user);

        // 1) 초기 데이터 일괄 로드 (공개 데이터 + 로그인 세션 + 대기 건수)
        if (url.pathname === "/api/bootstrap" && request.method === "GET") {
          const [settingsRes, postsRes, prayersRes, pendingUsersRes, newReqRes, newOffRes] = await Promise.all([
            env.DB.prepare("SELECT key, value FROM church_settings WHERE key NOT IN ('vapid_keys', 'admin_password_hash', 'session_secret')").all(),
            env.DB.prepare(`SELECT p.*, (SELECT COUNT(*) FROM church_comments c WHERE c.post_id = p.id) AS comment_count
                            FROM church_posts p ORDER BY p.is_pinned DESC, p.id DESC LIMIT 200`).all(),
            env.DB.prepare("SELECT * FROM church_prayers ORDER BY id DESC LIMIT 120").all(),
            isAdmin ? env.DB.prepare("SELECT COUNT(*) AS c FROM church_users WHERE status = 'pending'").first() : Promise.resolve({ c: 0 }),
            isAdmin ? env.DB.prepare("SELECT COUNT(*) AS c FROM church_requests WHERE status = 'new'").first() : Promise.resolve({ c: 0 }),
            isAdmin ? env.DB.prepare("SELECT COUNT(*) AS c FROM church_offerings WHERE status = 'new'").first() : Promise.resolve({ c: 0 }),
          ]);

          const settings = { ...DEFAULT_SETTINGS };
          for (const r of (settingsRes.results || [])) settings[r.key] = r.value;

          const posts = (postsRes.results || []).map((p) => {
            let images = [];
            try { images = JSON.parse(p.image_keys || "[]"); } catch (_) {}
            return { ...p, images };
          });

          // 비공개 기도제목은 관리자/교역자 또는 작성자 본인에게만 노출
          const prayers = (prayersRes.results || []).filter((pr) => {
            if (!pr.is_private) return true;
            if (isStaff) return true;
            if (user && user.id > 0 && pr.author_user_id === user.id) return true;
            return false;
          });

          return jsonResponse({
            isAdmin,
            isStaff,
            currentUser: user,
            pendingMemberCount: Number(pendingUsersRes?.c || 0),
            newRequestCount: Number(newReqRes?.c || 0),
            newOfferingCount: Number(newOffRes?.c || 0),
            settings,
            posts,
            prayers,
          });
        }

        // 2) 회원가입 신청 (관리자 승인 대기 상태로 생성)
        if (url.pathname === "/api/auth/register" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const username = String(body.username || "").trim().toLowerCase();
          const password = String(body.password || "");
          const name = String(body.name || "").trim();
          const phone = String(body.phone || "").trim();
          const duty = String(body.duty || "성도").trim();
          const memo = String(body.memo || "").trim();

          if (!/^[a-z0-9_]{3,24}$/.test(username) || username === "admin") {
            return jsonResponse({ error: "아이디는 영문 소문자·숫자·밑줄(_) 3~24자로 입력해 주세요." }, 400);
          }
          if (password.length < 6) {
            return jsonResponse({ error: "비밀번호는 6자 이상으로 설정해 주세요." }, 400);
          }
          if (!name || name.length < 2) {
            return jsonResponse({ error: "성함(실명)을 2자 이상 입력해 주세요." }, 400);
          }

          const exists = await env.DB.prepare("SELECT id FROM church_users WHERE username = ?").bind(username).first();
          if (exists) return jsonResponse({ error: "이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요." }, 409);

          const pwHash = await hashPassword(password);
          await env.DB.prepare(
            "INSERT INTO church_users (username, password_hash, name, phone, duty, role, status, memo, created_at) VALUES (?, ?, ?, ?, ?, 'member', 'pending', ?, ?)"
          ).bind(username, pwHash, name, phone, duty, memo, getKstTimestamp()).run();

          logEvent(env, ctx, name, "회원가입 신청", `${name}(${username}, ${duty})`, request);
          sendWebPushToRole(env, ctx, "admin", {
            title: "성령의교회 새 회원가입 신청",
            body: `${name} (${duty})님이 회원가입 승인을 기다리고 있습니다.`,
            url: "/?admin=members",
          });
          return jsonResponse({ ok: true, message: "회원가입 신청이 접수되었습니다. 관리자 승인 후 로그인하실 수 있습니다." });
        }

        // 3) 일반 회원 로그인
        if (url.pathname === "/api/auth/login" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const username = String(body.username || "").trim().toLowerCase();
          const password = String(body.password || "");
          if (!username || !password) return jsonResponse({ error: "아이디와 비밀번호를 입력해 주세요." }, 400);

          // 아이디에 admin을 입력하면 마스터 관리자 비밀번호 로그인도 허용
          if (username === "admin") {
            const ok = await verifyAdminPassword(env, password);
            if (!ok) {
              logEvent(env, ctx, "비회원", "관리자 로그인 실패", "비밀번호 불일치", request);
              return jsonResponse({ error: "관리자 비밀번호가 올바르지 않습니다." }, 401);
            }
            const token = await createSessionToken(env, { kind: "master_admin" });
            logEvent(env, ctx, "관리자", "관리자 로그인", "마스터 계정", request);
            return jsonResponse({ ok: true, isAdmin: true }, 200, {
              "Set-Cookie": buildCookieHeader("hs_session", token, request),
            });
          }

          const u = await env.DB.prepare("SELECT * FROM church_users WHERE username = ?").bind(username).first();
          if (!u) return jsonResponse({ error: "존재하지 않는 아이디이거나 비밀번호가 일치하지 않습니다." }, 401);
          const valid = await verifyPasswordHash(password, u.password_hash);
          if (!valid) return jsonResponse({ error: "존재하지 않는 아이디이거나 비밀번호가 일치하지 않습니다." }, 401);

          if (u.status === "pending") {
            return jsonResponse({ error: "현재 관리자 승인 대기 중입니다. 승인 완료 후 로그인하실 수 있습니다." }, 403);
          }
          if (u.status === "rejected") {
            return jsonResponse({ error: "가입 신청이 반려되었습니다. 교회 관리자에게 문의해 주세요." }, 403);
          }
          if (u.status === "suspended") {
            return jsonResponse({ error: "이용이 일시 정지된 계정입니다. 교회 관리자에게 문의해 주세요." }, 403);
          }

          await env.DB.prepare("UPDATE church_users SET last_login_at = ? WHERE id = ?").bind(getKstTimestamp(), u.id).run();
          const token = await createSessionToken(env, { kind: "member", uid: u.id });
          logEvent(env, ctx, `${u.name}(${u.username})`, "회원 로그인", u.role, request);
          return jsonResponse({ ok: true, user: { id: u.id, username: u.username, name: u.name, duty: u.duty, role: u.role } }, 200, {
            "Set-Cookie": buildCookieHeader("hs_session", token, request),
          });
        }

        // 4) 관리자 비밀번호 간편 로그인 (하위 호환)
        if (url.pathname === "/api/admin/login" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const ok = await verifyAdminPassword(env, String(body.password || ""));
          if (!ok) {
            logEvent(env, ctx, "방문자", "관리자 로그인 실패", "비밀번호 불일치", request);
            return jsonResponse({ error: "관리자 비밀번호가 올바르지 않습니다." }, 401);
          }
          const token = await createSessionToken(env, { kind: "master_admin" });
          logEvent(env, ctx, "관리자", "관리자 로그인", "성공", request);
          return jsonResponse({ ok: true, isAdmin: true }, 200, {
            "Set-Cookie": buildCookieHeader("hs_session", token, request),
          });
        }

        // 5) 통합 로그아웃
        if ((url.pathname === "/api/auth/logout" || url.pathname === "/api/admin/logout") && request.method === "POST") {
          return jsonResponse({ ok: true }, 200, {
            "Set-Cookie": buildCookieHeader("hs_session", "", request, 0),
          });
        }

        // 6) 내 비밀번호 변경 (로그인 회원)
        if (url.pathname === "/api/auth/password" && request.method === "POST") {
          if (!user || user.isMaster) return jsonResponse({ error: "일반 회원 로그인 상태에서만 이용 가능합니다." }, 400);
          const body = await request.json().catch(() => ({}));
          const currentPw = String(body.currentPassword || "");
          const newPw = String(body.newPassword || "");
          if (newPw.length < 6) return jsonResponse({ error: "새 비밀번호는 6자 이상이어야 합니다." }, 400);

          const u = await env.DB.prepare("SELECT password_hash FROM church_users WHERE id = ?").bind(user.id).first();
          if (!u || !(await verifyPasswordHash(currentPw, u.password_hash))) {
            return jsonResponse({ error: "현재 비밀번호가 일치하지 않습니다." }, 401);
          }
          const newHash = await hashPassword(newPw);
          await env.DB.prepare("UPDATE church_users SET password_hash = ? WHERE id = ?").bind(newHash, user.id).run();
          logEvent(env, ctx, `${user.name}(${user.username})`, "비밀번호 변경", "", request);
          return jsonResponse({ ok: true });
        }

        // 7) 교회 기본 정보 및 관리자 비밀번호 수정 (관리자 전용)
        if (url.pathname === "/api/settings" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const body = await request.json().catch(() => ({}));
          const allowedKeys = Object.keys(DEFAULT_SETTINGS);
          const stmts = [];
          for (const k of allowedKeys) {
            if (body.settings && typeof body.settings[k] === "string") {
              stmts.push(env.DB.prepare("INSERT OR REPLACE INTO church_settings (key, value) VALUES (?, ?)").bind(k, body.settings[k]));
            }
          }
          if (body.newPassword && String(body.newPassword).trim().length >= 4) {
            const hash = await sha256Hex(`hs_church_salt_${String(body.newPassword).trim()}`);
            stmts.push(env.DB.prepare("INSERT OR REPLACE INTO church_settings (key, value) VALUES ('admin_password_hash', ?)").bind(hash));
          }
          if (stmts.length > 0) await env.DB.batch(stmts);
          logEvent(env, ctx, user.name, "교회 설정 변경", body.newPassword ? "정보 및 관리자 비밀번호 변경" : "교회 정보 수정", request);
          return jsonResponse({ ok: true });
        }
        // 7-B) 관리자 히어로/교회소개 사진 즉시 교체 또는 삭제 (인라인 바로 수정)
        if (url.pathname === "/api/settings/image" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const fd = await request.formData();
          const slot = String(fd.get("slot") || "");
          if (!["hero_image_key", "hero_image_key_2", "pastor_image_key"].includes(slot)) {
            return jsonResponse({ error: "올바르지 않은 이미지 슬롯입니다." }, 400);
          }
          const clear = fd.get("clear") === "1";
          const prev = await env.DB.prepare("SELECT value FROM church_settings WHERE key = ?").bind(slot).first().catch(() => null);
          if (clear) {
            if (prev?.value) await env.BUCKET.delete(prev.value).catch(() => {});
            await env.DB.prepare("INSERT OR REPLACE INTO church_settings (key, value) VALUES (?, '')").bind(slot).run();
            logEvent(env, ctx, user.name, "대표 사진 초기화", slot, request);
            return jsonResponse({ ok: true, key: "" });
          }
          const file = fd.get("image");
          if (!file || typeof file !== "object" || file.size === 0) {
            return jsonResponse({ error: "이미지 파일을 선택해 주세요." }, 400);
          }
          const ext = (file.name && file.name.split(".").pop()?.toLowerCase()) || "webp";
          const safeExt = ["webp", "jpg", "jpeg", "png"].includes(ext) ? ext : "webp";
          const key = `church/site_${slot}_${Date.now()}.${safeExt}`;
          await env.BUCKET.put(key, file.stream(), { httpMetadata: { contentType: file.type || `image/${safeExt}` } });
          if (prev?.value) await env.BUCKET.delete(prev.value).catch(() => {});
          await env.DB.prepare("INSERT OR REPLACE INTO church_settings (key, value) VALUES (?, ?)").bind(slot, key).run();
          logEvent(env, ctx, user.name, "대표 사진 교체", slot, request);
          return jsonResponse({ ok: true, key });
        }

        // 7-C) 관리자 범용 이미지 업로드 (팝업 이미지 등)
        if (url.pathname === "/api/admin/upload-image" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const fd = await request.formData();
          const file = fd.get("image");
          if (!file || typeof file !== "object" || file.size === 0) {
            return jsonResponse({ error: "이미지 파일을 선택해 주세요." }, 400);
          }
          const ext = (file.name && file.name.split(".").pop()?.toLowerCase()) || "webp";
          const safeExt = ["webp", "jpg", "jpeg", "png", "gif"].includes(ext) ? ext : "webp";
          const key = `church/popup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${safeExt}`;
          await env.BUCKET.put(key, file.stream(), { httpMetadata: { contentType: file.type || `image/${safeExt}` } });
          logEvent(env, ctx, user.name, "팝업/배너 이미지 업로드", key, request);
          return jsonResponse({ ok: true, key });
        }


        // 8) 게시글 작성 (공지/주보/설교/해외선교/일정/갤러리 = 교역자·관리자, 은혜나눔 = 승인회원 또는 설정에 따라 비회원)
        if (url.pathname === "/api/posts" && request.method === "POST") {
          const fd = await request.formData();
          const category = String(fd.get("category") || "공지").trim();
          const title = String(fd.get("title") || "").trim();
          const content = String(fd.get("content") || "").trim();
          let author = String(fd.get("author") || "").trim();
          const eventDate = String(fd.get("event_date") || "").trim();
          const eventEndDate = String(fd.get("event_end_date") || "").trim();
          const youtubeUrl = String(fd.get("youtube_url") || "").trim();
          const scripture = String(fd.get("scripture") || "").trim();
          const isPinned = isStaff && fd.get("is_pinned") === "1" ? 1 : 0;

          if (!title) return jsonResponse({ error: "제목을 입력해 주세요." }, 400);

          // 동적 카테고리 권한 확인
          let dynCats = [];
          try {
            const catRow = await env.DB.prepare("SELECT value FROM church_settings WHERE key = 'board_categories'").first().catch(() => null);
            dynCats = JSON.parse(catRow?.value || DEFAULT_SETTINGS.board_categories || "[]");
          } catch (_) { dynCats = []; }
          const matchedCat = dynCats.find((c) => c.id === category || c.label === category);
          const fixedStaffCats = new Set(["주보", "설교", "일정", "공지", "갤러리"]);
          const isStaffOnlyCat = fixedStaffCats.has(category) || (matchedCat ? Boolean(matchedCat.staffOnly) : !["자유게시판", "일반나눔", "은혜나눔"].includes(category));

          if (isStaffOnlyCat && !isStaff) {
            return jsonResponse({ error: "이 게시판은 관리자 또는 교역자만 작성할 수 있습니다." }, 403);
          }

          if (!isStaffOnlyCat && !user) {
            const allowGuestRow = await env.DB.prepare("SELECT value FROM church_settings WHERE key = 'allow_guest_grace_post'").first().catch(() => null);
            if (allowGuestRow?.value !== "true") {
              return jsonResponse({ error: "성도 소통 게시판 글쓰기는 승인된 회원 로그인 후 이용하실 수 있습니다." }, 403);
            }
          }

          if (user) {
            author = author || (user.isMaster ? "관리자" : `${user.name}${user.duty ? " " + user.duty : ""}`);
          } else {
            author = author || "성도";
          }

          const files = fd.getAll("images");
          const imageKeys = [];
          for (const f of files) {
            if (f && typeof f === "object" && f.size > 0) {
              const ext = (f.name && f.name.split(".").pop()?.toLowerCase()) || "webp";
              const safeExt = ["webp", "jpg", "jpeg", "png", "gif"].includes(ext) ? ext : "webp";
              const key = `church/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
              await env.BUCKET.put(key, f.stream(), { httpMetadata: { contentType: f.type || `image/${safeExt}` } });
              imageKeys.push(key);
            }
          }

          const now = getKstTimestamp();
          const res = await env.DB.prepare(
            `INSERT INTO church_posts (category, title, content, author, author_user_id, event_date, event_end_date, youtube_url, scripture, image_keys, is_pinned, view_count, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          ).bind(category, title, content, author, user ? user.id : 0, eventDate, eventEndDate, youtubeUrl, scripture, JSON.stringify(imageKeys), isPinned, now, now).run();

          logEvent(env, ctx, author, `글 작성(${category})`, title, request);

          const newPostId = res.meta?.last_row_id;
          const sendPushRaw = fd.get("send_push");
          const shouldPush = sendPushRaw === "1" || (sendPushRaw === null && ["공지사항", "공지", "주보", "설교", "해외선교"].includes(category));
          if (isStaff && shouldPush) {
            const cleanBody = content.replace(/[#*>`_-]/g, "").trim().slice(0, 80);
            sendWebPushToRole(env, ctx, "all", {
              title: `[성령의교회 ${category}] ${title}`,
              body: cleanBody || "새 소식이 등록되었습니다.",
              url: `/?post=${newPostId}`,
            });
          }
          return jsonResponse({ ok: true, id: newPostId, pushed: Boolean(isStaff && shouldPush) });
        }

        // 9) 게시글 수정 (작성자 본인 또는 관리자/교역자 — 글·사진 모두 즉시 수정)
        if (url.pathname === "/api/posts" && request.method === "PUT") {
          if (!user) return jsonResponse({ error: "로그인이 필요합니다." }, 401);
          const ct = request.headers.get("Content-Type") || "";
          let id, newCategory, title, content, eventDate, eventEndDate, youtubeUrl, scripture, isPinnedRaw, keepKeys = null, newFiles = [];
          if (ct.includes("multipart/form-data")) {
            const fd = await request.formData();
            id = Number(fd.get("id"));
            newCategory = String(fd.get("category") || "").trim();
            title = String(fd.get("title") || "").trim();
            content = String(fd.get("content") || "").trim();
            eventDate = fd.get("event_date");
            eventEndDate = fd.get("event_end_date");
            youtubeUrl = fd.get("youtube_url");
            scripture = fd.get("scripture");
            isPinnedRaw = fd.get("is_pinned") === "1";
            const keepStr = fd.get("keep_images");
            if (keepStr !== null) {
              try { keepKeys = JSON.parse(String(keepStr)); } catch (_) { keepKeys = null; }
            }
            newFiles = fd.getAll("images");
          } else {
            const body = await request.json().catch(() => ({}));
            id = Number(body.id);
            newCategory = String(body.category || "").trim();
            title = String(body.title || "").trim();
            content = String(body.content || "").trim();
            eventDate = body.event_date;
            eventEndDate = body.event_end_date;
            youtubeUrl = body.youtube_url;
            scripture = body.scripture;
            isPinnedRaw = Boolean(body.is_pinned);
          }
          if (!id || !title) return jsonResponse({ error: "제목과 글 번호가 필요합니다." }, 400);

          const post = await env.DB.prepare("SELECT * FROM church_posts WHERE id = ?").bind(id).first();
          if (!post) return jsonResponse({ error: "게시글을 찾을 수 없습니다." }, 404);
          if (!isStaff && (user.id <= 0 || post.author_user_id !== user.id)) {
            return jsonResponse({ error: "본인이 작성한 글만 수정할 수 있습니다." }, 403);
          }

          let existingKeys = [];
          try { existingKeys = JSON.parse(post.image_keys || "[]"); } catch (_) {}
          let finalKeys = Array.isArray(keepKeys) ? existingKeys.filter((k) => keepKeys.includes(k)) : [...existingKeys];
          // 제거된 기존 사진 R2에서 정리
          if (Array.isArray(keepKeys)) {
            for (const oldK of existingKeys) {
              if (!keepKeys.includes(oldK)) await env.BUCKET.delete(oldK).catch(() => {});
            }
          }
          // 새로 추가된 사진 R2 업로드
          for (const f of newFiles) {
            if (f && typeof f === "object" && f.size > 0) {
              const ext = (f.name && f.name.split(".").pop()?.toLowerCase()) || "webp";
              const safeExt = ["webp", "jpg", "jpeg", "png", "gif"].includes(ext) ? ext : "webp";
              const key = `church/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
              await env.BUCKET.put(key, f.stream(), { httpMetadata: { contentType: f.type || `image/${safeExt}` } });
              finalKeys.push(key);
            }
          }

          const isPinned = isStaff ? (isPinnedRaw ? 1 : 0) : post.is_pinned;
          const finalCategory = (isStaff && newCategory) ? newCategory : post.category;
          await env.DB.prepare(
            `UPDATE church_posts SET category = ?, title = ?, content = ?, event_date = ?, event_end_date = ?, youtube_url = ?, scripture = ?, image_keys = ?, is_pinned = ?, updated_at = ? WHERE id = ?`
          ).bind(
            finalCategory, title, content,
            eventDate !== null && eventDate !== undefined ? String(eventDate) : post.event_date,
            eventEndDate !== null && eventEndDate !== undefined ? String(eventEndDate) : post.event_end_date,
            youtubeUrl !== null && youtubeUrl !== undefined ? String(youtubeUrl) : post.youtube_url,
            scripture !== null && scripture !== undefined ? String(scripture) : post.scripture,
            JSON.stringify(finalKeys), isPinned, getKstTimestamp(), id
          ).run();

          logEvent(env, ctx, user.name, "글/사진 수정", `${post.category}: ${title}`, request);
          return jsonResponse({ ok: true });
        }

        // 10) 게시글 삭제 (작성자 본인 또는 관리자/교역자)
        if (url.pathname === "/api/posts" && request.method === "DELETE") {
          if (!user) return jsonResponse({ error: "로그인이 필요합니다." }, 401);
          const body = await request.json().catch(() => ({}));
          const id = Number(body.id);
          const post = await env.DB.prepare("SELECT * FROM church_posts WHERE id = ?").bind(id).first();
          if (!post) return jsonResponse({ error: "게시글을 찾을 수 없습니다." }, 404);
          if (!isStaff && (user.id <= 0 || post.author_user_id !== user.id)) {
            return jsonResponse({ error: "본인이 작성한 글만 삭제할 수 있습니다." }, 403);
          }
          try {
            const keys = JSON.parse(post.image_keys || "[]");
            for (const k of keys) await env.BUCKET.delete(k).catch(() => {});
          } catch (_) {}
          await env.DB.batch([
            env.DB.prepare("DELETE FROM church_posts WHERE id = ?").bind(id),
            env.DB.prepare("DELETE FROM church_comments WHERE post_id = ?").bind(id),
          ]);
          logEvent(env, ctx, user.name, "글 삭제", `${post.category}: ${post.title}`, request);
          return jsonResponse({ ok: true });
        }

        // 11) 조회수 증가
        if (url.pathname === "/api/posts/view" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const id = Number(body.id);
          if (id) await env.DB.prepare("UPDATE church_posts SET view_count = COALESCE(view_count, 0) + 1 WHERE id = ?").bind(id).run();
          return jsonResponse({ ok: true });
        }

        // 12) 댓글 조회 / 작성 / 삭제
        if (url.pathname === "/api/comments" && request.method === "GET") {
          const postId = Number(url.searchParams.get("post_id"));
          const res = await env.DB.prepare("SELECT * FROM church_comments WHERE post_id = ? ORDER BY id ASC").bind(postId).all();
          return jsonResponse({ comments: res.results || [] });
        }
        if (url.pathname === "/api/comments" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const postId = Number(body.post_id);
          const content = String(body.content || "").trim();
          if (!postId || !content) return jsonResponse({ error: "댓글 내용을 입력해 주세요." }, 400);
          const author = user
            ? (user.isMaster ? "관리자" : `${user.name}${user.duty ? " " + user.duty : ""}`)
            : (String(body.author || "성도").trim() || "성도");
          await env.DB.prepare("INSERT INTO church_comments (post_id, author, author_user_id, content, created_at) VALUES (?, ?, ?, ?, ?)")
            .bind(postId, author, user ? user.id : 0, content, getKstTimestamp()).run();
          logEvent(env, ctx, author, "댓글 작성", `글#${postId}: ${content.slice(0, 40)}`, request);
          return jsonResponse({ ok: true });
        }
        if (url.pathname === "/api/comments" && request.method === "DELETE") {
          if (!user) return jsonResponse({ error: "로그인이 필요합니다." }, 401);
          const body = await request.json().catch(() => ({}));
          const c = await env.DB.prepare("SELECT * FROM church_comments WHERE id = ?").bind(Number(body.id)).first();
          if (!c) return jsonResponse({ error: "댓글을 찾을 수 없습니다." }, 404);
          if (!isStaff && (user.id <= 0 || c.author_user_id !== user.id)) {
            return jsonResponse({ error: "본인 댓글만 삭제할 수 있습니다." }, 403);
          }
          await env.DB.prepare("DELETE FROM church_comments WHERE id = ?").bind(Number(body.id)).run();
          return jsonResponse({ ok: true });
        }

        // 13) 중보기도 게시판 (공개 / 비공개 목회자 전용 옵션 + 아멘 카운터)
        if (url.pathname === "/api/prayers" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const content = String(body.content || "").trim();
          const isPrivate = body.is_private ? 1 : 0;
          if (!content) return jsonResponse({ error: "기도제목을 입력해 주세요." }, 400);
          const author = user
            ? (user.isMaster ? "관리자" : `${user.name}${user.duty ? " " + user.duty : ""}`)
            : (String(body.author || "익명 성도").trim() || "익명 성도");
          await env.DB.prepare("INSERT INTO church_prayers (author, author_user_id, content, is_private, amen_count, created_at) VALUES (?, ?, ?, ?, 0, ?)")
            .bind(author, user ? user.id : 0, content, isPrivate, getKstTimestamp()).run();
          logEvent(env, ctx, author, isPrivate ? "비공개 중보기도 등록" : "중보기도 등록", content.slice(0, 40), request);
          if (isPrivate) {
            sendWebPushToRole(env, ctx, "admin", {
              title: "성령의교회 비공개 기도요청",
              body: `${author}님이 비공개 기도제목을 올렸습니다.`,
              url: "/",
            });
          }
          return jsonResponse({ ok: true });
        }
        if (url.pathname === "/api/prayers/amen" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          await env.DB.prepare("UPDATE church_prayers SET amen_count = amen_count + 1 WHERE id = ?").bind(Number(body.id)).run();
          return jsonResponse({ ok: true });
        }
        if (url.pathname === "/api/prayers" && request.method === "DELETE") {
          if (!user) return jsonResponse({ error: "로그인이 필요합니다." }, 401);
          const body = await request.json().catch(() => ({}));
          const pr = await env.DB.prepare("SELECT * FROM church_prayers WHERE id = ?").bind(Number(body.id)).first();
          if (!pr) return jsonResponse({ error: "기도제목을 찾을 수 없습니다." }, 404);
          if (!isStaff && (user.id <= 0 || pr.author_user_id !== user.id)) {
            return jsonResponse({ error: "본인이 등록한 기도제목만 삭제할 수 있습니다." }, 403);
          }
          await env.DB.prepare("DELETE FROM church_prayers WHERE id = ?").bind(Number(body.id)).run();
          return jsonResponse({ ok: true });
        }

        // 14) 새가족 등록 · 기도요청 · 선교후원 문의 폼
        if (url.pathname === "/api/requests" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const reqType = String(body.req_type || "새가족").trim();
          const name = String(body.name || "").trim();
          const phone = String(body.phone || "").trim();
          const message = String(body.message || "").trim();
          if (!name) return jsonResponse({ error: "성함을 입력해 주세요." }, 400);
          await env.DB.prepare("INSERT INTO church_requests (req_type, name, phone, message, status, created_at) VALUES (?, ?, ?, ?, 'new', ?)")
            .bind(reqType, name, phone, message, getKstTimestamp()).run();
          logEvent(env, ctx, name, `온라인 신청(${reqType})`, message.slice(0, 40), request);
          sendWebPushToRole(env, ctx, "admin", {
            title: `[${reqType}] ${name}님의 신청이 도착했습니다`,
            body: message.slice(0, 70) || "관리자 화면에서 확인해 주세요.",
            url: "/",
          });
          return jsonResponse({ ok: true });
        }

        // 15) 관리자 대시보드 (회원 목록 + 신청서 + 활동 로그 + 푸시 통계)
        if (url.pathname === "/api/admin/dashboard" && request.method === "GET") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const [members, reqs, offerings, logs, pushStats] = await Promise.all([
            env.DB.prepare("SELECT id, username, name, phone, duty, role, status, memo, created_at, approved_at, last_login_at FROM church_users ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, id DESC").all(),
            env.DB.prepare("SELECT * FROM church_requests ORDER BY CASE status WHEN 'new' THEN 0 ELSE 1 END, id DESC LIMIT 100").all(),
            env.DB.prepare("SELECT * FROM church_offerings ORDER BY CASE status WHEN 'new' THEN 0 ELSE 1 END, id DESC LIMIT 100").all(),
            env.DB.prepare("SELECT * FROM church_logs ORDER BY id DESC LIMIT 150").all(),
            env.DB.prepare("SELECT role, COUNT(*) AS cnt FROM church_push_subs GROUP BY role").all(),
          ]);
          return jsonResponse({
            members: members.results || [],
            requests: reqs.results || [],
            offerings: (offerings.results || []).map((o) => ({ ...o, items: (() => { try { return JSON.parse(o.items_json || "[]"); } catch(_) { return []; } })() })),
            logs: logs.results || [],
            pushStats: pushStats.results || [],
          });
        }

        // 16) 관리자 회원 승인/반려/정지/등급변경/비밀번호초기화/삭제
        if (url.pathname === "/api/admin/members" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const body = await request.json().catch(() => ({}));
          const memberId = Number(body.id);
          const action = String(body.action || "");
          const target = await env.DB.prepare("SELECT * FROM church_users WHERE id = ?").bind(memberId).first();
          if (!target) return jsonResponse({ error: "회원을 찾을 수 없습니다." }, 404);

          if (action === "approve") {
            await env.DB.prepare("UPDATE church_users SET status = 'approved', approved_at = ? WHERE id = ?").bind(getKstTimestamp(), memberId).run();
            logEvent(env, ctx, user.name, "회원 승인", `${target.name}(${target.username})`, request);
          } else if (action === "reject") {
            await env.DB.prepare("UPDATE church_users SET status = 'rejected' WHERE id = ?").bind(memberId).run();
            logEvent(env, ctx, user.name, "회원 반려", `${target.name}(${target.username})`, request);
          } else if (action === "suspend") {
            await env.DB.prepare("UPDATE church_users SET status = 'suspended' WHERE id = ?").bind(memberId).run();
            logEvent(env, ctx, user.name, "회원 정지", `${target.name}(${target.username})`, request);
          } else if (action === "set_role") {
            const newRole = ["member", "staff", "admin"].includes(body.role) ? body.role : "member";
            await env.DB.prepare("UPDATE church_users SET role = ? WHERE id = ?").bind(newRole, memberId).run();
            logEvent(env, ctx, user.name, "회원 등급 변경", `${target.name} → ${newRole}`, request);
          } else if (action === "reset_password") {
            const tempPw = String(body.newPassword || "").trim() || `church${Math.floor(1000 + Math.random() * 9000)}`;
            const newHash = await hashPassword(tempPw);
            await env.DB.prepare("UPDATE church_users SET password_hash = ? WHERE id = ?").bind(newHash, memberId).run();
            logEvent(env, ctx, user.name, "회원 비밀번호 초기화", `${target.name}(${target.username})`, request);
            return jsonResponse({ ok: true, tempPassword: tempPw });
          } else if (action === "delete") {
            await env.DB.prepare("DELETE FROM church_users WHERE id = ?").bind(memberId).run();
            logEvent(env, ctx, user.name, "회원 삭제", `${target.name}(${target.username})`, request);
          } else {
            return jsonResponse({ error: "알 수 없는 작업입니다." }, 400);
          }
          return jsonResponse({ ok: true });
        }

        // 17) 관리자 새가족/기도 신청 처리 완료 또는 삭제
        if (url.pathname === "/api/admin/requests" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const body = await request.json().catch(() => ({}));
          const id = Number(body.id);
          if (body.action === "done") {
            await env.DB.prepare("UPDATE church_requests SET status = 'done' WHERE id = ?").bind(id).run();
          } else if (body.action === "delete") {
            await env.DB.prepare("DELETE FROM church_requests WHERE id = ?").bind(id).run();
          }
          return jsonResponse({ ok: true });
        }

        // 18) 관리자 전체 데이터 JSON 백업 다운로드
        if (url.pathname === "/api/admin/export" && request.method === "GET") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const [settings, posts, comments, prayers, members, requests] = await Promise.all([
            env.DB.prepare("SELECT key, value FROM church_settings WHERE key NOT IN ('vapid_keys', 'admin_password_hash', 'session_secret')").all(),
            env.DB.prepare("SELECT * FROM church_posts ORDER BY id DESC").all(),
            env.DB.prepare("SELECT * FROM church_comments ORDER BY id DESC").all(),
            env.DB.prepare("SELECT * FROM church_prayers ORDER BY id DESC").all(),
            env.DB.prepare("SELECT id, username, name, phone, duty, role, status, memo, created_at, approved_at FROM church_users ORDER BY id DESC").all(),
            env.DB.prepare("SELECT * FROM church_requests ORDER BY id DESC").all(),
          ]);
          const payload = {
            exported_at: getKstTimestamp(),
            church: "성령의교회",
            settings: settings.results || [],
            posts: posts.results || [],
            comments: comments.results || [],
            prayers: prayers.results || [],
            members: members.results || [],
            requests: requests.results || [],
          };
          return new Response(JSON.stringify(payload, null, 2), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Content-Disposition": `attachment; filename="holy-spirit-church-backup-${getKstTimestamp().slice(0, 10)}.json"`,
              "Cache-Control": "no-store",
            },
          });
        }

        // 19) 관리자 전체 푸시 알림 테스트 / 공지 발송
        if (url.pathname === "/api/admin/push-broadcast" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const body = await request.json().catch(() => ({}));
          const title = String(body.title || "성령의교회 알림").trim();
          const msg = String(body.body || "교회 새 소식을 확인해 주세요.").trim();
          const target = body.target === "admin" ? "admin" : "all";
          const results = await sendWebPushToRole(env, null, target, { title, body: msg, url: "/" });
          logEvent(env, ctx, user.name, "푸시 발송", `[${target}] ${title}`, request);
          return jsonResponse({ ok: true, sent: Array.isArray(results) ? results.filter((r) => r.ok).length : 0, total: Array.isArray(results) ? results.length : 0 });
        }

        // 19-A) 온라인 헌금 확인서 제출 · 본인 내역 조회 · 관리자 처리
        if (url.pathname === "/api/offerings/my" && request.method === "GET") {
          if (!user) return jsonResponse({ offerings: [] });
          const q = user.isMaster
            ? await env.DB.prepare("SELECT * FROM church_offerings ORDER BY transfer_date DESC, id DESC LIMIT 100").all()
            : await env.DB.prepare("SELECT * FROM church_offerings WHERE user_id = ? OR (donor_name = ? AND phone = ? AND phone != '') ORDER BY transfer_date DESC, id DESC LIMIT 100")
                .bind(user.id, user.name || "", user.phone || "").all();
          const list = (q.results || []).map((o) => ({
            ...o,
            items: (() => { try { return JSON.parse(o.items_json || "[]"); } catch (_) { return []; } })(),
          }));
          return jsonResponse({ offerings: list });
        }
        if (url.pathname === "/api/offerings" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const transferDate = String(body.transfer_date || getKstTimestamp().slice(0, 10)).trim();
          const donorName = String(body.donor_name || "").trim();
          const phone = String(body.phone || "").trim();
          const prayer = String(body.prayer || "").trim();
          const items = Array.isArray(body.items) ? body.items.filter((it) => it && it.type && Number(it.amount) > 0) : [];
          if (!donorName) return jsonResponse({ error: "헌금자 성함을 입력해 주세요." }, 400);
          if (items.length === 0) return jsonResponse({ error: "헌금 내역과 금액을 1개 이상 입력해 주세요." }, 400);
          const totalAmount = items.reduce((s, it) => s + Math.max(0, Math.round(Number(it.amount) || 0)), 0);
          const now = getKstTimestamp();
          const userId = user && user.id > 0 ? user.id : 0;
          const res = await env.DB.prepare(
            "INSERT INTO church_offerings (user_id, transfer_date, donor_name, phone, items_json, total_amount, prayer, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)"
          ).bind(userId, transferDate, donorName, phone, JSON.stringify(items), totalAmount, prayer, now).run();
          const newId = res.meta?.last_row_id || 0;
          logEvent(env, ctx, donorName, "온라인 헌금 확인서 제출", `${items.map((i) => i.type).join(", ")} (총 ${totalAmount.toLocaleString()}원)`, request);
          sendWebPushToRole(env, ctx, "admin", {
            title: "[온라인 헌금 확인서] 새 접수",
            body: `${donorName}님 · ${items.map((i) => i.type).join(", ")}`,
            url: "/",
          });
          return jsonResponse({
            ok: true,
            id: newId,
            offering: {
              id: newId,
              transfer_date: transferDate,
              donor_name: donorName,
              phone,
              items,
              total_amount: totalAmount,
              prayer,
              status: "new",
              created_at: now,
            },
          });
        }
        if (url.pathname === "/api/admin/offerings" && request.method === "POST") {
          if (!isAdmin) return jsonResponse({ error: "관리자 권한이 필요합니다." }, 403);
          const body = await request.json().catch(() => ({}));
          const id = Number(body.id);
          if (body.action === "done") {
            await env.DB.prepare("UPDATE church_offerings SET status = 'done' WHERE id = ?").bind(id).run();
          } else if (body.action === "delete") {
            await env.DB.prepare("DELETE FROM church_offerings WHERE id = ?").bind(id).run();
          }
          return jsonResponse({ ok: true });
        }

        // 19-B) 성도 교제 톡 (실시간 커뮤니티 채팅 · 읽음 표시 · 사진 전송)
        if (url.pathname === "/api/chat" && request.method === "GET") {
          const afterId = Number(url.searchParams.get("after_id") || 0);
          const [q, recentIdsQ, readsQ] = await Promise.all([
            afterId > 0
              ? env.DB.prepare("SELECT * FROM church_chat WHERE id > ? ORDER BY id ASC LIMIT 60").bind(afterId).all()
              : env.DB.prepare("SELECT * FROM (SELECT * FROM church_chat ORDER BY id DESC LIMIT 60) ORDER BY id ASC").all(),
            env.DB.prepare("SELECT id, author_user_id, role FROM church_chat ORDER BY id DESC LIMIT 60").all(),
            env.DB.prepare("SELECT reader_key, reader_name, last_read_id FROM church_chat_reads ORDER BY updated_at DESC LIMIT 120").all().catch(() => ({ results: [] })),
          ]);
          const readers = readsQ.results || [];
          const readCounts = {};
          for (const row of (recentIdsQ.results || [])) {
            const senderKey = row.role === "admin" && Number(row.author_user_id) === 0
              ? "admin"
              : (Number(row.author_user_id) > 0 ? `u:${row.author_user_id}` : "");
            let cnt = 0;
            for (const r of readers) {
              if (Number(r.last_read_id) >= Number(row.id) && (!senderKey || r.reader_key !== senderKey)) {
                cnt += 1;
              }
            }
            readCounts[row.id] = cnt;
          }
          return jsonResponse({
            messages: q.results || [],
            read_counts: readCounts,
            active_readers: readers.length,
          });
        }
        if (url.pathname === "/api/chat/read" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const lastReadId = Math.max(0, Number(body.last_read_id || 0));
          if (lastReadId <= 0) return jsonResponse({ ok: true });
          const clientKey = String(body.client_id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
          const readerKey = user
            ? (user.isMaster ? "admin" : `u:${user.id}`)
            : (clientKey ? `g:${clientKey}` : "");
          if (!readerKey) return jsonResponse({ ok: true });
          const readerName = user
            ? (user.isMaster ? "관리자" : user.name)
            : (String(body.reader_name || "방문자").trim().slice(0, 20) || "방문자");
          await env.DB.prepare(
            `INSERT INTO church_chat_reads (reader_key, reader_name, last_read_id, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(reader_key) DO UPDATE SET
               reader_name = excluded.reader_name,
               last_read_id = MAX(church_chat_reads.last_read_id, excluded.last_read_id),
               updated_at = excluded.updated_at`
          ).bind(readerKey, readerName, lastReadId, getKstTimestamp()).run();
          return jsonResponse({ ok: true });
        }
        if (url.pathname === "/api/chat" && request.method === "POST") {
          const ct = request.headers.get("content-type") || "";
          let message = "";
          let guestAuthor = "";
          let imageKey = "";
          if (ct.includes("multipart/form-data")) {
            const fd = await request.formData();
            message = String(fd.get("message") || "").trim();
            guestAuthor = String(fd.get("author") || "").trim();
            const file = fd.get("image");
            if (file && typeof file === "object" && file.size > 0) {
              if (file.size > 8 * 1024 * 1024) {
                return jsonResponse({ error: "사진 크기는 8MB 이하만 전송할 수 있습니다." }, 400);
              }
              const ext = (file.name && file.name.split(".").pop()?.toLowerCase()) || "webp";
              const safeExt = ["webp", "jpg", "jpeg", "png", "gif"].includes(ext) ? ext : "webp";
              imageKey = `church/chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
              await env.BUCKET.put(imageKey, file.stream(), { httpMetadata: { contentType: file.type || `image/${safeExt}` } });
            }
          } else {
            const body = await request.json().catch(() => ({}));
            message = String(body.message || "").trim();
            guestAuthor = String(body.author || "").trim();
          }
          if (!message && !imageKey) return jsonResponse({ error: "메시지나 사진을 입력해 주세요." }, 400);
          if (message.length > 500) return jsonResponse({ error: "메시지는 500자 이내로 입력해 주세요." }, 400);
          const author = user
            ? (user.isMaster ? "관리자" : `${user.name}${user.duty ? " " + user.duty : ""}`)
            : (guestAuthor || "방문자");
          const role = user ? user.role : "guest";
          const now = getKstTimestamp();
          const res = await env.DB.prepare("INSERT INTO church_chat (author, author_user_id, role, message, image_key, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(author, user ? user.id : 0, role, message, imageKey, now).run();
          const newId = res.meta?.last_row_id || 0;
          if (user && newId > 0) {
            const rKey = user.isMaster ? "admin" : `u:${user.id}`;
            await env.DB.prepare(
              `INSERT INTO church_chat_reads (reader_key, reader_name, last_read_id, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(reader_key) DO UPDATE SET last_read_id = MAX(church_chat_reads.last_read_id, excluded.last_read_id), updated_at = excluded.updated_at`
            ).bind(rKey, user.isMaster ? "관리자" : user.name, newId, now).run().catch(() => {});
          }
          return jsonResponse({ ok: true, id: newId, image_key: imageKey });
        }
        if (url.pathname === "/api/chat" && request.method === "DELETE") {
          if (!user) return jsonResponse({ error: "로그인이 필요합니다." }, 401);
          const body = await request.json().catch(() => ({}));
          const msg = await env.DB.prepare("SELECT * FROM church_chat WHERE id = ?").bind(Number(body.id)).first();
          if (!msg) return jsonResponse({ error: "메시지를 찾을 수 없습니다." }, 404);
          if (!isStaff && (user.id <= 0 || msg.author_user_id !== user.id)) {
            return jsonResponse({ error: "본인 메시지만 삭제할 수 있습니다." }, 403);
          }
          if (msg.image_key) {
            await env.BUCKET.delete(msg.image_key).catch(() => {});
          }
          await env.DB.prepare("DELETE FROM church_chat WHERE id = ?").bind(Number(body.id)).run();
          return jsonResponse({ ok: true });
        }

        // 20) Web Push VAPID 공개키 & 구독 등록
        if (url.pathname === "/api/push/vapid-public-key" && request.method === "GET") {
          const vapid = await getOrCreateVapid(env);
          return jsonResponse({ publicKey: vapid.publicKey });
        }
        if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const sub = body.subscription;
          if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
            return jsonResponse({ error: "유효하지 않은 구독 정보입니다." }, 400);
          }
          const role = isAdmin ? "admin" : "member";
          await env.DB.prepare(
            `INSERT INTO church_push_subs (endpoint, p256dh, auth, role, user_id, device_info, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, role=excluded.role, user_id=excluded.user_id, device_info=excluded.device_info, updated_at=excluded.updated_at`
          ).bind(sub.endpoint, sub.keys.p256dh, sub.keys.auth, role, user ? user.id : 0, String(body.deviceInfo || "").slice(0, 120), getKstTimestamp()).run();
          return jsonResponse({ ok: true, role });
        }

        return jsonResponse({ error: "Not Found" }, 404);
      } catch (e) {
        return jsonResponse({ error: e.message || "서버 오류가 발생했습니다." }, 500);
      }
    }

    // 정적 파일 서빙
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("ASSETS binding not configured", { status: 500 });
  },
};
