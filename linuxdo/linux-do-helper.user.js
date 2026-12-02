// ==UserScript==
// @name         LINUX DO 助手
// @namespace    http://tampermonkey.net/
// @version      1.4.11
// @description  论坛三模式 + 等级/积分 + 签到/邀请 + 私库账号/剪贴板登录 + hCaptcha 勾选与验证完成后自动提交
// @author       cler1818
// @homepageURL  https://github.com/cler1818/Note
// @downloadURL  https://github.com/cler1818/Note/raw/refs/heads/main/linuxdo/linux-do-helper.user.js
// @updateURL    https://github.com/cler1818/Note/raw/refs/heads/main/linuxdo/linux-do-helper.user.js
// @match        https://challenges.cloudflare.com/*
// @match        https://linux.do/*
// @match        https://connect.linux.do/*
// @match        https://credit.linux.do/*
// @match        https://agentrouter.org/*
// @match        https://anyrouter.top/*
// @match        https://newassets.hcaptcha.com/captcha/v1/*/static/hcaptcha.html*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_listValues
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      linux.do
// @connect      connect.linux.do
// @connect      credit.linux.do
// @connect      agentrouter.org
// @connect      api.github.com
// @connect      any.909724.xyz
// @run-at       document-start
// ==/UserScript==

(function linuxDoHelper() {
    "use strict";
    const ANY_MANUAL_HANDOFF="ldh_any_manual_handoff_until_v1";
    function manualAnyHandoffActive() { return Number(gmGet(ANY_MANUAL_HANDOFF,0))>Date.now(); }
    if (location.hostname === "challenges.cloudflare.com") {
        // Leave challenges on AnyRouter and in its explicit provider handoff for the user.
        const from=document.referrer;
        if (/^https:\/\/anyrouter\.top(?:\/|$)/.test(from) ||
            manualAnyHandoffActive() && (!from || /^https:\/\/connect\.linux\.do(?:\/|$)/.test(from))) return;
        cfCheckboxAssist(); return;
    }
    if (location.origin === "https://anyrouter.top" && window.top === window) {
        try {
            const q=new URLSearchParams(location.search), h=new URLSearchParams(location.hash.slice(1));
            const back=q.get("redirect")||q.get("redirectTo")||q.get("returnTo");
            const u=back?new URL(back,location.origin):null;
            const id=q.get("ldh_any_flow")||h.get("ldh_any_flow")||u?.searchParams.get("ldh_any_flow")||
                (u&&new URLSearchParams(u.hash.slice(1)).get("ldh_any_flow"));
            if (/^[a-f0-9]{32}$/.test(id||"")) sessionStorage.setItem("ldh_any_profile_tab",id);
            else if (h.get("ar_task")==="ldh-dashboard" || q.get("ar_task")==="ldh-dashboard" ||
                     u?.searchParams.get("ar_task")==="ldh-dashboard" || (u&&new URLSearchParams(u.hash.slice(1)).get("ar_task")==="ldh-dashboard"))
                sessionStorage.setItem("ldh_any_profile_tab","dashboard-view");
            else if (q.get("ar_task")==="01" || u?.searchParams.get("ar_task")==="01")
                sessionStorage.setItem("ldh_any_profile_tab","01");
        } catch (_) {}
    }
    if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", linuxDoHelper, { once: true }); return; }
    function cfCheckboxAssist() {
        // Run inside the genuine CF iframe; never click a guessed outer coordinate.
        const roots = new Set([document]), started = Date.now();
        let candidate = null, stableAt = 0, lastAttempt = 0, stopped = false;
        const page = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
        const proto = page.Element?.prototype, original = proto?.attachShadow;
        let capture = null;
        if (original) {
            try {
                capture = function (options) { const root = original.call(this, options); roots.add(root); return root; };
                proto.attachShadow = capture;
            } catch (_) {}
        }
        function get(key, fallback) { try { return GM_getValue(key, fallback); } catch (_) { return fallback; } }
        function set(key, value) { try { GM_setValue(key, value); } catch (_) {} }
        const flows = [get("ar_tab_flow", null), get("ldh_credit_flow_v2", null)]
            .filter(function (flow) { return flow?.id && Date.now() - (flow.ts || flow.startedAt) < 180000; })
            .sort(function (a, b) { return (b.ts || b.startedAt) - (a.ts || a.startedAt); });
        let referrer = "manual";
        try { referrer = new URL(document.referrer).hostname; } catch (_) {}
        const key = "ldh_cf_attempts_" + (flows[0]?.id || referrer);
        function state() {
            const row = get(key, null);
            return row && Date.now() - row.startedAt < 180000 ? row : { startedAt: started, clicks: 0 };
        }
        function visible(el) {
            const r = el.getBoundingClientRect(), style = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth &&
                style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
        }
        function controls() {
            const found = [];
            for (const root of roots) {
                for (const el of root.querySelectorAll("*")) if (el.shadowRoot) roots.add(el.shadowRoot);
                for (const el of root.querySelectorAll('input[type="checkbox"],[role="checkbox"]')) if (el.isConnected && visible(el)) found.push(el);
            }
            return found;
        }
        function stop() {
            stopped = true; clearInterval(timer);
            try { if (proto?.attachShadow === capture) proto.attachShadow = original; } catch (_) {}
        }
        function step() {
            if (stopped || Date.now() - started > 180000) { stop(); return; }
            const row = state(), items = controls();
            try { document.documentElement.setAttribute("data-ldh-cf-assist", JSON.stringify({ controls:items.length, clicks:row.clicks, elapsed:Date.now()-started, state:row.clicks>=2?"attempt_limit":items.length?"control_found":"waiting_control" })); } catch (_) {}
            if (items.some(function (el) { return el.checked === true || el.getAttribute("aria-checked") === "true"; })) { set(key, Object.assign(row, { checked: true })); stop(); return; }
            const el = items.find(function (item) { return !item.disabled && item.getAttribute("aria-disabled") !== "true"; });
            if (!el || el !== candidate) { candidate = el; stableAt = Date.now(); return; }
            if (row.clicks >= 2) { stop(); return; }
            if (Date.now() - stableAt < 1000 || Date.now() - Math.max(lastAttempt, row.lastAttempt || 0) < 15000) return;
            const fresh = state();
            if (fresh.clicks >= 2) { stop(); return; }
            lastAttempt = Date.now();
            const clicks = fresh.clicks + 1;
            set(key, Object.assign(fresh, { clicks: clicks, lastAttempt: lastAttempt }));
            try { el.click(); } catch (_) {}
            // A click is only an attempt. The parent must verify its real page/API response.
            console.info("[LDH] CF 真实控件点击尝试 " + clicks + "/2；等待网站验证结果");
        }
        const timer = setInterval(step, 1000);
        window.addEventListener("pagehide", stop, { once: true }); step();
    }


    // ===== 三个按钮的运行参数：点击直接开始，只需修改这里 =====
    // minutes：运行分钟数；likes：[最少次数, 最多次数]，每次启动抽取一次整数上限。
    // likes 抽到 0 时不读取点赞名单、不发点赞请求；[0, 0] 表示始终不点赞。
    // 两个 IntervalSec 均为 [最小秒数, 最大秒数]，每次提交后独立抽取下一间隔。
    // 跨主题同时满足主题和回复间隔；读取请求、排队和网络耗时可能使实际间隔更长。
    // repliesPerSubmit：每个首次阅读主题独立抽取整数上限（包含区间两端）。
    // 未读帖子不足时按实际数量提交；含首帖，不是发布回复。
    const MODE_SETTINGS = {
        daily: { minutes: 3,   topicIntervalSec: [6, 10], replyIntervalSec: [6, 10], repliesPerSubmit: [30, 60], likes: [0, 1] }, // 日常维护
        fast:  { minutes: 10,  topicIntervalSec: [6, 10], replyIntervalSec: [6, 10], repliesPerSubmit: [40, 100], likes: [0, 1] }, // 快速升级
        idle:  { minutes: 500, topicIntervalSec: [20, 80], replyIntervalSec: [20, 80], repliesPerSubmit: [15, 35], likes: [0, 0] } // 日常挂机
    };
    // 所有论坛请求（含登录、主题详情、点赞）的最小间隔；避免只限制上传、读取却过密。
    const REQUEST_INTERVAL_SEC = 3;
    // 所有主题入口只接受回复数严格大于此值的主题；posts_count 包含首帖。
    const MIN_TOPIC_REPLIES_EXCLUSIVE = 40;
    // ===== 参数区结束 =====

    const HC = { origin: "https://newassets.hcaptcha.com", message: "ldh-hcaptcha-v1" };
    if (location.origin === HC.origin) { hcaptchaFrame(); return; }
    if (window.top !== window.self) return;

    // 私库账号源：登录取整行账号密码，点赞只取用户名。
    const ACCOUNTS_API = "https://api.github.com/repos/cler1818/Personal-Backup/contents/linuxdo/username.txt?ref=main";
    const GITHUB_TOKEN_KEY = "ldh_github_token";

    // 面板尺寸（像素）。
    const UI = {
        WIDTH: 265,
        FORUM_WIDTH: 285,
        HEIGHT: 129,
        COLLAPSED_HEIGHT: 31,
        PAD_X: 8
    };
    UI.COMPOSER_SHIFT = UI.WIDTH * 2;

    function randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }

    let wakers = [];
    function sleep(ms) {
        return new Promise(function (resolve) {
            let done = false;
            const t = setTimeout(function () { if (done) return; done = true; drop(w); resolve(); }, ms);
            const w = function () { if (done) return; done = true; clearTimeout(t); resolve(); };
            wakers.push(w);
        });
    }
    function drop(w) { const i = wakers.indexOf(w); if (i >= 0) wakers.splice(i, 1); }
    function wakeAll() { const a = wakers; wakers = []; a.forEach(function (w) { try { w(); } catch (_) {} }); }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    function mmss(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
    function fmtNum(n) { n = Number(n) || 0; return n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, "") + "万" : String(n); }
    function stripAt(s) { return String(s || "").replace(/^@/, "").trim(); }
    function normUser(s) { return stripAt(s).toLowerCase(); }
    function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

    function todayStr(at) {
        // UTC midnight is Beijing 08:00, independent of the browser timezone.
        return new Date(at == null ? Date.now() : at).toISOString().slice(0, 10);
    }
    function gmGet(k, fb) { try { return GM_getValue(k, fb); } catch (_) { return fb; } }
    function gmSet(k, v) { try { GM_setValue(k, v); } catch (_) {} }
    function gmDel(k) { try { GM_deleteValue(k); } catch (_) {} }
    function watchSharedFlow(key, changed) {
        let listener = null, closed = false;
        try { if (typeof GM_addValueChangeListener === "function") listener = GM_addValueChangeListener(key, function () { if (!closed) changed(); }); } catch (_) {}
        return function () {
            closed = true;
            try { if (listener != null && typeof GM_removeValueChangeListener === "function") GM_removeValueChangeListener(listener); } catch (_) {}
        };
    }

    // 所有脚本发出的论坛请求共用节流；不调整指纹、代理或绕过验证。
    const FORUM_PACE = { gapMs: REQUEST_INTERVAL_SEC * 1000,
        nextKey: "ldh_forum_next_request", challengeKey: "ldh_forum_challenge", lock: "ldh-forum-request" };
    let forumQueue = Promise.resolve();
    function forumRecord(key) {
        try { const v = JSON.parse(localStorage.getItem(key) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
        catch (_) { return {}; }
    }
    function forumChallenge() {
        let pending = forumRecord(FORUM_PACE.challengeKey);
        const old = forumRecord("ldh_forum_cooldown");
        // 升级时仅保留真实 CF 待验证标记；旧冷却时间与 Retry-After 不再阻止启动。
        if (old.challenge === true && Number(old.at) > 0) {
            pending = { at: Math.max(Number(old.at), Number(pending.at) || 0), migrated: true };
            localStorage.setItem(FORUM_PACE.challengeKey, JSON.stringify(pending));
        }
        localStorage.removeItem("ldh_forum_cooldown");
        if (Object.prototype.hasOwnProperty.call(pending, "retryUntil")) {
            delete pending.retryUntil;
            localStorage.setItem(FORUM_PACE.challengeKey, JSON.stringify(pending));
        }
        return Number(pending.at) > 0 ? pending : null;
    }
    function forumChallengeError() {
        const error = new Error("需要完成 CF 验证；请在论坛网页验证后再次点击模式按钮，脚本会先检查是否恢复。");
        error.name = "ForumChallengeError";
        return error;
    }
    function isForumChallenge(response, body) {
        const type = response.headers.get("content-type") || "";
        return response.headers.get("cf-mitigated") === "challenge" ||
            /text\/html/i.test(type) && /(?:_cf_chl_opt|cf-chl-|Just a moment|challenge-platform|cf-browser-verification)/i.test(body || "");
    }
    function isForumSessionProbe(url, options) {
        const target = new URL(url, location.href);
        return target.origin === location.origin && target.pathname === "/session/current.json" &&
            String(options.method || "GET").toUpperCase() === "GET";
    }
    async function recordForumResponse(response, probe) {
        const type = response.headers.get("content-type") || "";
        if (response.status === 429 || /text\/html/i.test(type) || response.headers.get("cf-mitigated") === "challenge") {
            const body = await response.clone().text(), now = Date.now();
            if (isForumChallenge(response, body)) {
                localStorage.setItem(FORUM_PACE.challengeKey, JSON.stringify({at: now, status: response.status}));
            }
        } else if (probe && response.ok && /application\/json/i.test(type)) {
            // 正常登录接口响应才证明验证已解除；HTML、错误或无法解析的响应均不解除。
            try {
                const data = await response.clone().json();
                if (data && Object.prototype.hasOwnProperty.call(data, "current_user") &&
                    (data.current_user === null || data.current_user && typeof data.current_user.username === "string" && data.current_user.username)) {
                    localStorage.removeItem(FORUM_PACE.challengeKey);
                }
            } catch (_) {}
        }
    }
    function paceWait(ms, signal) {
        return new Promise(function (resolve, reject) {
            if (signal && signal.aborted) return reject(new DOMException("已停止", "AbortError"));
            let timer;
            function clean() { clearTimeout(timer); if (signal) signal.removeEventListener("abort", cancel); }
            function cancel() { clean(); reject(new DOMException("已停止", "AbortError")); }
            timer = setTimeout(function () { clean(); resolve(); }, ms);
            if (signal) signal.addEventListener("abort", cancel, { once: true });
        });
    }
    function deadlineError() { const e = new Error("已到设定运行时间"); e.name = "RunDeadlineError"; return e; }
    function submissionClock(key) {
        let v = {};
        try { v = JSON.parse(localStorage.getItem(key) || "{}"); } catch (_) {}
        return v && typeof v === "object" ? v : {};
    }
    function submissionDue(clock, timing) {
        const replyDue = Math.max((Number(clock.replyAt) || 0) + timing.replyRange[0] * 1000, Number(clock.replyNext) || 0);
        const topicDue = String(clock.topic || "") === timing.topic ? 0 :
            Math.max((Number(clock.topicAt) || 0) + timing.topicRange[0] * 1000, Number(clock.topicNext) || 0);
        return Math.max(replyDue, topicDue);
    }
    async function pacedForumFetch(url, options) {
        const opts = Object.assign({}, options || {}), signal = opts.signal, pace = opts.ldhPace || {};
        delete opts.ldhPace; // 内部调度信息不传给 fetch。
        const timing = pace.timing, probe = isForumSessionProbe(url, opts);
        function check() {
            if (signal && signal.aborted) throw new DOMException("已停止", "AbortError");
            if (pace.deadline && Date.now() >= pace.deadline) throw deadlineError();
            if (forumChallenge() && !probe) throw forumChallengeError();
        }
        async function send() {
            check();
            let next = Number(localStorage.getItem(FORUM_PACE.nextKey)) || 0;
            let clock = timing ? submissionClock(timing.key) : {};
            next = Math.max(next, timing ? submissionDue(clock, timing) : 0);
            const delay = Math.max(0, next - Date.now());
            if (delay) {
                if (timing && running) { runStage = "等待提交 · " + (delay / 1000).toFixed(1) + " 秒"; render(); }
                await paceWait(Math.min(delay, pace.deadline ? Math.max(0, pace.deadline - Date.now()) : delay), signal);
            }
            check();
            const at = Date.now();
            localStorage.setItem(FORUM_PACE.nextKey, String(at + (pace.gapMs || FORUM_PACE.gapMs)));
            if (timing) {
                const switched = String(clock.topic || "") !== timing.topic;
                clock = { topic: timing.topic, topicAt: switched ? at : clock.topicAt,
                    topicNext: switched ? at + intervalMs(timing.topicRange) : clock.topicNext,
                    replyAt: at, replyNext: at + intervalMs(timing.replyRange) };
                localStorage.setItem(timing.key, JSON.stringify(clock));
                if (pace.onDispatch) pace.onDispatch();
            }
            // 保存最近 600 次请求时间与状态，覆盖完整快速模式；不记录请求头、正文或凭据。
            const evidence = pace.deadline && running ? { at: at, method: String(opts.method || "GET").toUpperCase(),
                path: new URL(url, location.href).pathname, stage: runStage, status: null } : null;
            if (evidence) { requestEvidence.push(evidence); if (requestEvidence.length > 600) requestEvidence.shift(); }
            try {
                const response = await fetchRawTimed(url, opts);
                if (evidence) { evidence.status = response.status; evidence.durationMs = Date.now() - at; }
                await recordForumResponse(response, probe);
                return response;
            } catch (e) {
                if (evidence) { evidence.durationMs = Date.now() - at; evidence.error = e.name + ": " + (e.message || "请求失败"); }
                throw e;
            }
        }
        const queued = forumQueue.then(function () {
            // Web Locks 与 localStorage 在同一浏览器环境的标签页之间共享。
            if (!navigator.locks || !navigator.locks.request) throw new Error("浏览器不支持跨标签页请求排队，已停止自动请求。");
            const lockOptions = { mode: "exclusive" };
            if (signal) lockOptions.signal = signal;
            return navigator.locks.request(FORUM_PACE.lock, lockOptions, send);
        });
        forumQueue = queued.catch(function () {});
        if (!signal) return queued;
        // 前面还有其他请求时也立即响应停止；队列中的旧任务稍后只会取消，不会发送。
        return new Promise(function (resolve, reject) {
            function cancel() { reject(new DOMException("已停止", "AbortError")); }
            if (signal.aborted) cancel();
            else signal.addEventListener("abort", cancel, { once: true });
            queued.then(resolve, reject).finally(function () { signal.removeEventListener("abort", cancel); });
        });
    }
    async function fetchTimed(url, options) {
        const target = new URL(url, location.href);
        if (location.hostname === "linux.do" && target.origin === location.origin) return pacedForumFetch(url, options);
        return fetchRawTimed(url, options);
    }

    async function fetchRawTimed(url, options) {
        const opts = Object.assign({}, options || {}), parent = opts.signal;
        const ctrl = new AbortController();
        let timedOut = false;
        const cancel = function () { ctrl.abort(); };
        if (parent && parent.aborted) throw new DOMException("请求已取消", "AbortError");
        if (parent) parent.addEventListener("abort", cancel, { once: true });
        opts.signal = ctrl.signal;
        // 只缩短论坛读取；提交仍保留 20 秒，避免不确定是否写入时重复提交。
        const target = new URL(url, location.href);
        const method = String(opts.method || "GET").toUpperCase();
        const timeoutMs = target.origin === "https://linux.do" && (method === "GET" || method === "HEAD") ? 8000 : 20000;
        const timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs);
        try {
            const response = await fetch(url, opts);
            await response.clone().arrayBuffer();
            return response;
        } catch (e) {
            if (timedOut) throw new Error("请求超时，请稍后重试。");
            throw e;
        } finally {
            clearTimeout(timer);
            if (parent) parent.removeEventListener("abort", cancel);
        }
    }

    // 站点配置与跨站授权。
    const CONNECT_HOST = "https://connect.linux.do";
    const AUTO_LOGIN_COOLDOWN = 10 * 60 * 1000;
    const SYNC_THROTTLE_MS = 10 * 60 * 1000;

    const AR = {
        HOST: "https://agentrouter.org",
        CLIENT_ID: "KZUecGfhhDZMVnv8UtEdhOhf9sNOhqVX",
        FLOW: "ar_tab_flow",
        DAYKEY: "ar_last_ok_day_0800_v140",
        REWARDKEY: "ar_reward_confirmed_day_0800_v140",
        NOTEKEY: "ar_checkin_note_0800_v140",
        UIDKEY: "ar_user_id",
        BALKEY: "ar_balance",
        BALDAY: "ar_balance_day_0800_v140",

        AUTOKEY: "ar_auto_login_ts",
        SIDEKEY: "ar_side_login_v1",
        TAB_TIMEOUT: 180 * 1000
    };
    const ANY = {
        HOST: "https://anyrouter.top",
        CLIENT_ID: "8w2uZtoWH9AUXrZr1qeCEEmvXLafea3c",
        FLOW: "anyrouter_login_flow_v1",
        TTL: 3 * 60 * 1000,
        AUTOKEY: "any_auto_login_ts",
        BANPREFIX: "anyrouter_ban_"
    };
    const CREDIT = {
        HOST: "https://credit.linux.do",
        CLIENT_ID: "EQepJmrayDhYMykHHouVF9mgcBwdoXcy",
        REDIRECT: "https://credit.linux.do/login",
        SCOPE: "openid profile email",
        BALPREFIX: "credit_bal_",
        FLOW: "ldh_credit_flow_v2",
        API_TIMEOUT: 8000,
        TAB_TIMEOUT: 180 * 1000
    };

    const TABLOCK_KEY = "ldh_fg_tab_lock";
    const TABLOCK_TTL = 300 * 1000;
    let ownedTabLock = "";
    function acquireTabLock() {
        const now = Date.now(), saved = gmGet(TABLOCK_KEY, 0), at = Number(saved?.at || saved) || 0;
        const ttl = Math.max(TABLOCK_TTL, AR.TAB_TIMEOUT, CREDIT.TAB_TIMEOUT) + 5000;
        if (at && now - at < ttl) return false;
        ownedTabLock = now.toString(36) + Math.random().toString(36).slice(2);
        gmSet(TABLOCK_KEY, { id: ownedTabLock, at: now }); return true;
    }
    function releaseTabLock() {
        if (ownedTabLock && gmGet(TABLOCK_KEY, null)?.id === ownedTabLock) gmDel(TABLOCK_KEY);
        ownedTabLock = "";
    }

    // One browser profile shares this origin's Web Lock across all forum tabs.
    const SHARED_AUXILIARY_LOCK = "ldh-auxiliary-acquisition-v1";
    const SHARED_AUXILIARY_PREFIX = "ldh_auxiliary_result_v1:";
    let sharedCreditEvidence = null, sharedAgentEvidence = null;
    function captureSharedAuxiliary(name) {
        const user = normUser(me.username);
        if (name === "ldc") return { ldc:Object.assign({}, ldc), access:creditAccess(user), proof:sharedCreditEvidence };
        return { state:arState, text:arText, balance:arBal, at:agentObservedAt, proof:sharedAgentEvidence };
    }
    function applySharedAuxiliary(name, data) {
        const user = normUser(me.username);
        if (name === "ldc") {
            ldc = Object.assign({}, data.ldc);
            sharedCreditEvidence = data.proof || null;
            if (data.access?.username === user) gmSet(creditAccessKey(user), data.access);
            if (ldc.state === "ok" && data.proof?.username === user) {
                writeCreditCache(user, ldc.value, data.proof.at);
                rememberForumSuccess(user, { ldc:ldc.value, value_times:{ldc:data.proof.at}, ldc_status:"ok", ldc_status_at:data.proof.at, ldc_error:"" });
            }
        } else {
            arState = data.state; arText = data.text; arBal = data.balance; agentObservedAt = data.at;
            sharedAgentEvidence = data.proof || null;
            if (arState === "ok" && arBal && agentObservedAt > 0) {
                rememberForumSuccess(user, { agent:arBal, value_times:{agent:agentObservedAt} });
                gmSet(AR.BALKEY, arBal); gmSet(AR.BALDAY, todayStr(agentObservedAt));
                saveArNote(arState, arText, arBal);
            }
        }
        render();
    }
    function sharedAuxiliaryProof(name, data, user) {
        const proof = data?.proof;
        if (name === "ldc") return data?.ldc?.state !== "ok" || proof?.username === user && proof.id > 0 && proof.balance === data.ldc.value;
        return data?.state !== "ok" || proof?.expectedUser === user && proof.withLogout === true && proof.userId > 0 && proof.balance === data.balance;
    }
    async function runSharedAuxiliary(name, operation, options) {
        const opts = options || {}, user = normUser(me.username), requestedAt = Date.now();
        const key = SHARED_AUXILIARY_PREFIX + user + ":" + name;
        if (!user) return;
        if (!navigator.locks?.request) throw new Error("浏览器不支持跨标签取数队列，请升级浏览器后重试");
        const controller = new AbortController();
        let active = false;
        const valid = function () { return normUser(me.username) === user && (!opts.valid || opts.valid()); };
        const onHide = function () { controller.abort(); };
        window.addEventListener("pagehide", onHide, { once:true });
        const timer = setTimeout(function () { if (!active) controller.abort(); }, 2 * Math.max(AR.TAB_TIMEOUT, CREDIT.TAB_TIMEOUT) + 15000);
        try {
            return await navigator.locks.request(SHARED_AUXILIARY_LOCK, { signal:controller.signal }, async function () {
                active = true;
                if (!valid()) return { cancelled:true };
                let previous = null;
                try { previous = JSON.parse(localStorage.getItem(key) || "null"); } catch (_) {}
                const recent = previous && previous.user === user && previous.name === name && previous.day === todayStr() &&
                    previous.at <= Date.now() && (previous.at >= requestedAt || !opts.manual && Date.now() - previous.at <= 30000);
                const freshProof = previous?.error || sharedAuxiliaryProof(name, previous?.data, user) &&
                    (name === "ldc" ? previous?.data?.proof?.at : previous?.data?.at) >= requestedAt;
                if (recent && (!opts.requireProof || freshProof)) {
                    if (previous.error) throw new Error(previous.error);
                    (opts.apply || function (data) { applySharedAuxiliary(name, data); })(previous.data);
                    return previous.result;
                }
                try {
                    const result = await operation();
                    if (!valid() || result?.deferred || result?.cancelled) return result;
                    const data = (opts.capture || function () { return captureSharedAuxiliary(name); })();
                    const state = name === "ldc" ? data.ldc?.state : data.state;
                    if (["ok", "fail", "failed", "mismatch", "level_required", "group_denied", "nooauth", "pending"].includes(state)) {
                        localStorage.setItem(key, JSON.stringify({ user:user, name:name, day:todayStr(), at:Date.now(), data:data, result:result }));
                    }
                    return result;
                } catch (error) {
                    if (valid() && !error?.sideDeferred) localStorage.setItem(key, JSON.stringify({user:user,name:name,day:todayStr(),at:Date.now(),error:String(error?.message || error)}));
                    throw error;
                }
            });
        } finally {
            clearTimeout(timer); window.removeEventListener("pagehide", onHide);
        }
    }

    const OAUTH_ALLOW = [AR.CLIENT_ID, ANY.CLIENT_ID, CREDIT.CLIENT_ID];
    function clientAllowed(id) { return !!id && OAUTH_ALLOW.indexOf(id) >= 0; }

    function autoLoginAllowed(key) { return Date.now() - Number(gmGet(key, 0) || 0) > AUTO_LOGIN_COOLDOWN; }
    function markAutoLogin(key) { gmSet(key, Date.now()); }

    function waitAndClick(find, timeoutMs) {
        timeoutMs = Number(timeoutMs) || 10000;
        const started = Date.now();
        return new Promise(function (resolve) {
            let ob = null, timer = null, done = false;
            function stop(v) {
                if (done) return; done = true;
                if (ob) { try { ob.disconnect(); } catch (_) {} }
                if (timer) clearInterval(timer);
                resolve(v);
            }
            function tryClick() {
                let el = null;
                try { el = find(); } catch (_) { el = null; }

                const visible = (el && el.getClientRects().length > 0) || document.visibilityState === "hidden";
                if (el && visible && !el.disabled && el.getAttribute("aria-disabled") !== "true") {
                    try { el.click(); } catch (_) { stop(false); return true; }
                    stop(true); return true;
                }
                if (Date.now() - started >= timeoutMs) { stop(false); return true; }
                return false;
            }
            if (tryClick()) return;
            try {
                ob = new MutationObserver(function () { tryClick(); });
                ob.observe(document.documentElement, { childList: true, subtree: true });
            } catch (_) {}
            timer = setInterval(tryClick, 250);
        });
    }

    function normText(el) { return String((el && el.textContent) || "").replace(/\s+/g, " ").trim(); }
    function looksLikeLdLoginBtn(el) {
        const t = normText(el);
        if (!t || t.length > 40) return false;
        const s = t.toLowerCase().replace(/[\s_\-]+/g, "");
        if (s.indexOf("linux") < 0) return false;

        if (!/linuxdo/.test(s)) return false;
        return /继续|登录|登陆|login|continue|signin|sign in|授权/i.test(t);
    }
    function findLdLoginBtn() {

        const bg = document.visibilityState === "hidden";
        const seen = function (el) { return bg || el.getClientRects().length > 0; };
        const nodes = document.querySelectorAll('button, a[role="button"], div[role="button"], input[type="button"], input[type="submit"]');
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            if (el.tagName === "INPUT") {
                const v = String(el.value || "");
                if (/linux\s*do/i.test(v) && /继续|登录|登陆|login|continue|sign/i.test(v) && seen(el)) return el;
                continue;
            }
            if (looksLikeLdLoginBtn(el) && seen(el)) return el;
        }
        return null;
    }

    function arUid() { return Number(gmGet(AR.UIDKEY, 0)) || 0; }
    function setArUid(id) { id = Number(id) || 0; if (id > 0 && id !== arUid()) gmSet(AR.UIDKEY, id); }

    async function waitArUid(maxMs) {
        const t0 = Date.now();
        while (Date.now() - t0 < (maxMs || 3000)) {
            if (arUid() > 0) return arUid();
            await arWait(200);
        }
        return arUid();
    }
    function arWait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function arResponseHeader(r, name) {
        const m = String(r.responseHeaders || "").match(new RegExp("^" + name + ":\\s*(.+)$", "im"));
        return m ? m[1].trim() : "";
    }
    function arBodyPreview(t) {
        return String(t || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    }

    const CF_CHALLENGE_RE = /just a moment|cf[-_]chl|cf-browser-verification|attention required|verify you are human|checking if the site connection|challenges\.cloudflare\.com|cdn-cgi\/challenge/i;

    function arNonJsonError(r, url) {
        const text = String(r.responseText || ""), status = Number(r.status) || 0;
        const preview = arBodyPreview(text), finalUrl = String(r.finalUrl || url || "");
        if (CF_CHALLENGE_RE.test(text)) {
            const e = new Error("被验证页拦截"); e.cf = true; return e;
        }
        if (/bad gateway|service unavailable|gateway timeout|upstream/i.test(text) || [502, 503, 504].indexOf(status) >= 0) {
            return new Error("服务临时异常(HTTP " + (status || "未知") + ")");
        }
        if (/\/login(?:\?|$)/.test(finalUrl) || /登\s*录|sign\s*in/i.test(preview)) {
            return new Error("登录态失效，接口返回登录页");
        }
        return new Error("返回非JSON(HTTP " + (status || "未知") + "," + (arResponseHeader(r, "content-type") || "未知类型") + ")" + (preview ? ":" + preview : ""));
    }
    function gmFetch(url, opts) {
        opts = opts || {};
        return new Promise(function (resolve, reject) {
            if (typeof GM_xmlhttpRequest !== "function") { reject(new Error("缺少跨域权限")); return; }
            const h = { "Accept": "application/json, text/plain, */*" };

            let host = ""; try { host = new URL(url).hostname; } catch (_) {}
            if (host === "agentrouter.org" && opts.userHeader !== false) {
                const uid = arUid();
                if (uid > 0) h["New-API-User"] = String(uid);
            }
            const ex = opts.headers || {};
            Object.keys(ex).forEach(function (k) { h[k] = ex[k]; });
            const timeout = Number(opts.timeout) || 20000;
            let settled = false, request;
            function finish(error, response) {
                if (settled) return;
                settled = true; clearTimeout(watchdog);
                if (error) reject(error); else resolve(response);
            }
            const watchdog = setTimeout(function () {
                finish(new Error("请求超时"));
                try { request?.abort(); } catch (_) {}
            }, timeout + 1000);
            try {
                request = GM_xmlhttpRequest({
                    method: opts.method || "GET", url: url, headers: h,
                    data: opts.data,
                    withCredentials: true, timeout: timeout,
                    onload: function (r) { finish(null, r); },
                    onerror: function () { finish(new Error("网络错误")); },
                    ontimeout: function () { finish(new Error("请求超时")); },
                    onabort: function () { finish(new Error("请求已取消")); }
                });
            } catch (error) { finish(error); }
        });
    }
    async function gmJson(url, opts) {
        const r = await gmFetch(url, opts);
        const text = String(r.responseText || "").replace(/^﻿/, "").trim();
        let b; try { b = JSON.parse(text); } catch (_) { throw arNonJsonError(r, url); }
        if (!b || typeof b !== "object") throw new Error("接口返回的数据不完整");
        if (r.status < 200 || r.status >= 300 || b.success === false) throw new Error(b.message || ("HTTP " + r.status));
        return b;
    }

    async function gmJsonRetry(url, opts, retries) {
        let last; retries = Number(retries) || 0;
        for (let i = 0; i <= retries; i++) {
            try { return await gmJson(url, opts); }
            catch (e) {
                last = e;
                if (i >= retries || !/网络错误|请求超时|临时异常|HTTP 429|HTTP 5\d\d/.test((e && e.message) || "")) throw e;
                await arWait(500 * (i + 1));
            }
        }
        throw last;
    }

    function labelKey(s) {
        s = String(s || "");
        if (/访问/.test(s)) return "visit_days";
        if (/浏览话题|浏览主题/.test(s)) return "topics_viewed";
        if (/浏览帖子|浏览回复/.test(s)) return "posts_viewed";
        if (/回复话题|回复主题/.test(s)) return "topics_replied";
        if (/获赞天数/.test(s)) return "liked_days";
        if (/获赞用户/.test(s)) return "liked_by_users";
        if (/获赞/.test(s)) return "likes_received";
        if (/点赞/.test(s)) return "likes_given";
        if (/被举报/.test(s)) return "reported_posts";
        if (/举报用户|举报的用户/.test(s)) return "users_reported";
        if (/禁言/.test(s)) return "muted";
        if (/封禁|封号/.test(s)) return "banned";
        return null;
    }
    function parseConnectRoot(root) {
        const parseNumber = function (text) { const t = String(text == null ? "" : text).replace(/[^\d.\-]/g, ""); if (!t) return null; const n = Number(t); return successNumber(n) ? n : null; };
        const numOf = function (el) { return el ? parseNumber(el.textContent) : null; };
        const rings = root.querySelectorAll(".tl3-ring");
        const bars = root.querySelectorAll(".tl3-bar-item");
        const subEl = root.querySelector(".card-subtitle");
        const am = ((subEl && subEl.textContent) || "").match(/@([A-Za-z0-9_.\-]+)/);
        const account = am ? am[1] : "";
        if (!rings.length && !bars.length) {
            if (root.querySelector(".card.empty-state")) return { at: Date.now(), account: account, locked: true };
            return null;
        }
        const data = { at: Date.now(), account: account, locked: false, metrics: {}, compliance: {} };
        function pair(key, current, required) { if (key && current !== null && required !== null) data.metrics[key] = { c: current, r: required }; }
        rings.forEach(function (r) { const k = labelKey(r.querySelector(".tl3-ring-label")?.textContent); pair(k, numOf(r.querySelector(".tl3-ring-current")), numOf(r.querySelector(".tl3-ring-target"))); });
        bars.forEach(function (b) { const k = labelKey(b.querySelector(".tl3-bar-label")?.textContent); const parts = (b.querySelector(".tl3-bar-nums")?.textContent || "").split("/"); if (parts.length === 2) pair(k, parseNumber(parts[0]), parseNumber(parts[1])); });
        function compliance(selector, label, value) { root.querySelectorAll(selector).forEach(function (el) { const k = labelKey(el.querySelector(label)?.textContent), n = parseNumber((el.querySelector(value)?.textContent || "").split("/")[0]); if (k && n !== null) data.compliance[k] = n; }); }
        compliance(".tl3-quota-card", ".tl3-quota-label", ".tl3-quota-nums");
        compliance(".tl3-veto-item", ".tl3-veto-label", ".tl3-veto-value");
        return data;
    }
    function storeTL3(data, fallbackUser) {
        if (!data) return false;
        const u = normUser(data.account) || normUser(fallbackUser);
        if (!u) return false;
        if (fallbackUser && normUser(fallbackUser) !== u) return false;
        try { GM_setValue("ld_tl3_" + u, JSON.stringify(data)); } catch (_) { return false; }
        cacheGradeSuccess(data, fallbackUser);
        return true;
    }

    function saveArNote(state, text, bal) {
        try { gmSet(AR.NOTEKEY, JSON.stringify({ date: todayStr(), state: state, text: text, bal: bal || "" })); } catch (_) {}
    }
    function loadArNote() {
        try {
            const d = JSON.parse(gmGet(AR.NOTEKEY, "null"));
            if (d && d.date === todayStr()) return { state: d.state, text: d.text || "", bal: d.bal || "" };
        } catch (_) {}
        return null;
    }

    function anyBanKey(u) { return ANY.BANPREFIX + (normUser(u) || "unknown"); }
    let _banCache = { key: "", at: 0, v: null };
    function getAnyBan(u) {
        const key = anyBanKey(u);
        if (_banCache.key === key && Date.now() - _banCache.at < 3000) return _banCache.v;
        let v = null;
        try { const j = JSON.parse(gmGet(key, "null")); v = (j && j.banned) ? j : null; } catch (_) { v = null; }
        _banCache = { key: key, at: Date.now(), v: v };
        return v;
    }
    function saveAnyBan(u, msg) {
        gmSet(anyBanKey(u), JSON.stringify({ banned: true, message: msg || "用户已被封禁", at: Date.now() }));
        gmSet(ANY.FLOW, JSON.stringify({ step: "done", error: "用户已被封禁", banned: true, ts: Date.now() }));
        _banCache = { key: "", at: 0, v: null };
    }
    function clearAnyBan(u) { gmDel(anyBanKey(u)); _banCache = { key: "", at: 0, v: null }; }

    const LD_USER_KEY = "ldh_current_ld_user";
    function currentLdUser() { return normUser(gmGet(LD_USER_KEY, "")); }

    const NO_OAUTH_PREFIX = "ldh_no_oauth_";
    const WEBSITE_SYNC = { endpoint: "https://any.909724.xyz/api/userscript-account-sync", admin: "https://any.909724.xyz/lzhp529",
        key: "ldh_forum_sync_key", recovery: "ldh_agent_recovery_" };
    const FORUM_SUCCESS_PREFIX = "ldh_forum_success_v140_";
    const SUCCESS_METRICS = ["visit_days", "topics_viewed", "posts_viewed", "topics_replied", "likes_given", "likes_received", "liked_days", "liked_by_users"];
    const SUCCESS_COMPLIANCE = ["reported_posts", "users_reported", "muted", "banned"];
    const SUCCESS_SUMMARY = { visitDays: "visit_days", timeRead: "time_read", topicsEntered: "topics_entered", postsRead: "posts_read",
        topicsCreated: "topics_created", postsCreated: "posts_created", likesGiven: "likes_given", likesReceived: "likes_received" };
    function successNumber(value) { return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1e15; }
    function successTime(value, now) { return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= now; }
    function sameServiceDay(at, now) { return successTime(at, now) && todayStr(at) === todayStr(now); }
    function rememberForumSuccess(username, patch) {
        const user = normUser(username), now = Date.now();
        if (!user || !patch || typeof patch !== "object") return;
        const key = FORUM_SUCCESS_PREFIX + user, saved = gmGet(key, null);
        const row = saved?.username === user ? saved : { username: user, value_times: {}, metrics: {}, metric_times: {}, compliance: {}, compliance_times: {}, summary: {}, summary_times: {} };
        row.value_times = row.value_times || {};
        for (const name of ["trust_level", "agent", "ldc"]) {
            const value = patch[name], at = patch.value_times?.[name];
            const valid = name === "trust_level" ? Number.isInteger(value) && value >= 0 && value <= 3 :
                typeof value === "string" && (name === "agent" ? /^\$\d{1,18}(?:\.\d{1,8})?$/ : /^\d{1,18}(?:\.\d{1,8})?$/).test(value);
            if (valid && successTime(at, now) && at >= (row.value_times[name] || 0)) { row[name] = value; row.value_times[name] = at; }
        }
        if (patch.no_oauth === false && patch.agent_manual_recovered === true &&
                successTime(patch.oauth_at, now) && patch.oauth_at === patch.value_times?.agent &&
                typeof patch.agent === "string" && /^\$\d{1,18}(?:\.\d{1,8})?$/.test(patch.agent)) {
            row.agent_manual_recovery_at = Math.max(row.agent_manual_recovery_at || 0, patch.oauth_at);
        }
        for (const [name, times, allowed, stamp] of [["metrics", "metric_times", SUCCESS_METRICS, patch.grade_at],
            ["compliance", "compliance_times", SUCCESS_COMPLIANCE, patch.grade_at], ["summary", "summary_times", Object.values(SUCCESS_SUMMARY), patch.summary_at]]) {
            row[name] = row[name] || {}; row[times] = row[times] || {};
            if (!successTime(stamp, now)) continue;
            for (const field of allowed) {
                const value = patch[name]?.[field];
                const valid = name === "metrics" ? value && successNumber(value.c) && successNumber(value.r) : successNumber(value);
                if (valid && stamp >= (row[times][field] || 0)) { row[name][field] = value; row[times][field] = stamp; }
            }
        }
        gmSet(key, row);
    }
    function currentForumSuccess(username, now) {
        const user = normUser(username); now = now || Date.now();
        const saved = gmGet(FORUM_SUCCESS_PREFIX + user, null);
        const row = { version: "1.4.1", username: user, day: todayStr(now), value_times: {}, metrics: {}, metric_times: {}, compliance: {}, compliance_times: {}, summary: {}, summary_times: {} };
        if (!saved || saved.username !== user) return row;
        for (const name of ["trust_level", "agent", "ldc"]) {
            const at = saved.value_times?.[name];
            if (sameServiceDay(at, now) && saved[name] != null) { row[name] = saved[name]; row.value_times[name] = at; }
        }
        for (const [name, times] of [["metrics", "metric_times"], ["compliance", "compliance_times"], ["summary", "summary_times"]]) {
            for (const [field, at] of Object.entries(saved[times] || {})) {
                if (sameServiceDay(at, now) && saved[name]?.[field] != null) { row[name][field] = saved[name][field]; row[times][field] = at; }
            }
        }
        if (row.agent && successTime(saved.agent_manual_recovery_at, now) &&
                saved.agent_manual_recovery_at <= row.value_times.agent && !getNoOauth(user)) {
            row.no_oauth = false; row.oauth_at = row.value_times.agent; row.agent_manual_recovered = true;
        }
        return row;
    }
    function cacheGradeSuccess(data, fallbackUser) {
        const user = normUser(data?.account), expected = normUser(fallbackUser);
        if (!user || (expected && user !== expected) || data.locked || !successTime(data.at, Date.now())) return;
        const metrics = {}, compliance = {};
        for (const key of SUCCESS_METRICS) { const value = data.metrics?.[key]; if (value && successNumber(value.c) && successNumber(value.r)) metrics[key] = value; }
        for (const key of SUCCESS_COMPLIANCE) { if (successNumber(data.compliance?.[key])) compliance[key] = data.compliance[key]; }
        if (Object.keys(metrics).length || Object.keys(compliance).length) rememberForumSuccess(user, { metrics, compliance, grade_at: data.at, grade_status: "captured" });
    }
    function cacheSummarySuccess(username, data, at) {
        const values = {};
        for (const [key, name] of Object.entries(SUCCESS_SUMMARY)) if (successNumber(data?.[key])) values[name] = data[key];
        if (Object.keys(values).length && successTime(at, Date.now())) rememberForumSuccess(username, { summary: values, summary_at: at, grade_at: at, grade_status: "summary_only" });
    }

    async function websiteRequest(payload) {
        const key = String(gmGet(WEBSITE_SYNC.key, "") || gmGet("ldh_any_import_key", "") || "").trim();
        const headers = { "Content-Type": "application/json" };
        if (key) headers.Authorization = "Bearer " + key;
        else {
            const response = await gmFetch(WEBSITE_SYNC.admin, { timeout: 10000 });
            const doc = new DOMParser().parseFromString(response.responseText || "", "text/html");
            const csrf = doc.getElementById("arConfig")?.dataset.csrf;
            if (!csrf) throw new Error("请在油猴菜单设置查询网站同步密钥，或登录管理网站后重试");
            headers["X-CSRF-Token"] = csrf;
        }
        const response = await gmFetch(WEBSITE_SYNC.endpoint, { method: "POST", headers: headers, data: JSON.stringify(payload), timeout: 15000 });
        let result;
        try { result = JSON.parse(response.responseText || ""); } catch (_) { throw new Error("网站返回验证页面，完成验证后重试同步"); }
        if (response.status < 200 || response.status >= 300 || !result?.ok) throw new Error(result?.message || "网站同步失败");
        return result;
    }
    async function syncAgentPolicy(username) {
        const user = normUser(username);
        try {
            const state = await websiteRequest({ mode: "read", username: user });
            if (normUser(currentLdUser()) !== user) return;
            const local = getNoOauth(user), recovered = Number(gmGet(WEBSITE_SYNC.recovery + user, 0));
            if (!state.oauth_at || state.oauth_at <= Math.max(local?.at || 0, recovered)) return;
            if (state.no_oauth === true) saveNoOauth(user, "website", null, state.oauth_at, true);
            else if (state.no_oauth === false) clearNoOauth(user, state.oauth_at);
        } catch (_) {}
    }
    try { GM_registerMenuCommand("设置论坛资料同步密钥", function () {
        const key = prompt("输入 Python 的网站同步密钥，也可使用已有查询网站导入密钥：", "");
        if (key?.trim()) gmSet(WEBSITE_SYNC.key, key.trim());
    }); } catch (_) {}

    function creditAccessKey(user) { return "ldh_credit_access_" + normUser(user); }
    function creditAccess(user) { const row = gmGet(creditAccessKey(user), null); return row && row.username === normUser(user) ? row : null; }
    function saveCreditAccess(user, status, error, at, currentLevel) {
        const row = { username: normUser(user), status: status, error: error || "", at: at || Date.now(), currentLevel: currentLevel };
        gmSet(creditAccessKey(user), row);
        return row;
    }
    function creditFlow() { const flow = gmGet(CREDIT.FLOW, null); return flow && Date.now() - flow.startedAt < CREDIT.TAB_TIMEOUT + 2000 ? flow : null; }
    function updateCreditFlow(flow, values) {
        const current = creditFlow();
        if (!current || current.id !== flow.id) return false;
        gmSet(CREDIT.FLOW, Object.assign({}, current, values)); return true;
    }
    function levelRequired(text) {
        return String(text || "").replace(/\s+/g, " ").match(/你的信任等级\s*(\d+)\s*[，,]?\s*不满足该应用的要求/);
    }
    function auxiliaryChallenge() {
        return !!document.querySelector("#challenge-form,#cf-challenge-running,#challenge-stage") ||
            /Just a moment|Verifying you are human|正在验证|请稍[候后]/i.test(document.title || "");
    }
    function creditPageFlow() {
        // HTTP redirects may discard the query before this script runs.
        const queryId = new URLSearchParams(location.search).get("ldh_credit_flow") ||
            new URLSearchParams(location.hash.slice(1)).get("ldh_credit_flow");
        if (queryId) sessionStorage.setItem("ldh_credit_flow", queryId);
        const id = sessionStorage.getItem("ldh_credit_flow");
        const flow = creditFlow();
        if (!flow || flow.id !== id) return;
        let busy = false, stopped = false, failures = 0;
        function finish(values) {
            if (stopped) return;
            updateCreditFlow(flow, values);
            stopped = true; clearInterval(timer);
            sessionStorage.removeItem("ldh_credit_flow");
            // The owned page can close even while the forum tab is suspended.
            setTimeout(function () { try { window.close(); } catch (_) {} }, 250);
        }
        function failed(message) {
            if (++failures < 3) return;
            finish({ status:"failed", error:message, updatedAt:Date.now() });
        }
        async function step() {
            if (stopped) return;
            if (Date.now() - flow.startedAt >= CREDIT.TAB_TIMEOUT) {
                finish({ status:"failed", error:"Credit 获取超时，点击 LDC 重试", updatedAt:Date.now() }); return;
            }
            if (!creditFlow() || creditFlow().id !== id) {
                stopped = true; clearInterval(timer);sessionStorage.removeItem("ldh_credit_flow");
                try { window.close(); } catch (_) {} return;
            }
            if (auxiliaryChallenge()) { updateCreditFlow(flow, { status:"verifying", error:"Credit 等待网页验证，完成后继续获取", updatedAt:Date.now() }); return; }
            if (busy || document.readyState === "loading") return;
            busy = true;
            try {
                const response = await fetch("/api/v1/oauth/user-info", { credentials: "include", cache: "no-store",
                    headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(10000) });
                const text = await response.text();
                let body; try { body = JSON.parse(text); } catch (_) {
                    if (response.headers.get("cf-mitigated") === "challenge" || CF_CHALLENGE_RE.test(text)) {
                        updateCreditFlow(flow, { status:"verifying", error:"Credit 接口等待网页验证，完成后继续获取", updatedAt:Date.now() });
                    } else failed("Credit 接口未返回有效数据（HTTP " + response.status + "），点击 LDC 重试");
                    return;
                }
                if (response.status === 401 || body?.error_msg === "未登录") {
                    if (location.pathname !== "/login") location.replace(CREDIT.HOST + "/login?ldh_credit_auto=1&ldh_credit_flow=" + encodeURIComponent(id));
                    return;
                }
                const user = body?.data, balance = Number(user?.available_balance);
                if (!response.ok || body?.error_msg || !user?.id || !user?.username || user.available_balance == null || !Number.isFinite(balance) || balance < 0) {
                    failed(String(body?.error_msg || "Credit 账号或余额未确认")); return;
                }
                if (normUser(user.username) !== flow.username) {
                    finish({ status: "account_mismatch", error: "Credit 账号与当前论坛账号不一致", at: Date.now() });
                } else {
                    finish({ status: "ok", username: normUser(user.username), userId: Number(user.id),
                        balance: balance.toFixed(2).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""), at: Date.now() });
                }
            } catch (_) { failed("Credit 网络请求失败或超时，点击 LDC 重试"); } finally { busy = false; }
        }
        const timer = setInterval(step, 2000); step();
    }

    const NO_OAUTH_TEXT = "你所在的用户组无法使用";
    const NO_OAUTH_MSG = "青春版：用户组无法使用 Agent，已停止自动请求";
    function noOauthKey(u) { return NO_OAUTH_PREFIX + normUser(u); }
    let _noOauthCache = { key: "", at: 0, v: null };

    function getNoOauth(u) {
        const name = normUser(u);
        if (!name) return null;
        const key = noOauthKey(name);
        if (_noOauthCache.key === key && Date.now() - _noOauthCache.at < 3000) return _noOauthCache.v;
        let v = null;
        try { const j = JSON.parse(gmGet(key, "null")); v = (j && j.locked) ? j : null; } catch (_) { v = null; }
        _noOauthCache = { key: key, at: Date.now(), v: v };
        return v;
    }

    function saveNoOauth(u, from, tl, at, silent) {
        const name = normUser(u);
        if (!name) return;
        gmSet(noOauthKey(name), JSON.stringify({
            locked: true, agentOnly: true, from: from || "", tl: (typeof tl === "number" ? tl : null), at: at || Date.now()
        }));
        _noOauthCache = { key: "", at: 0, v: null };
        console.warn("[LDH] @" + name + " 已标青春版，停止自动 Agent，LDC 独立获取");
    }
    function clearNoOauth(u, at) {
        const name = normUser(u);
        if (!name) return;
        gmDel(noOauthKey(name));
        gmSet(WEBSITE_SYNC.recovery + name, at || Date.now());
        _noOauthCache = { key: "", at: 0, v: null };
    }
    function noOauthError() { const e = new Error(NO_OAUTH_MSG); e.noOauth = true; return e; }

    function deniedBoxText(root) {
        const boxes = (root || document).querySelectorAll(".alert-box.alert-danger");
        for (let i = 0; i < boxes.length; i++) {
            const t = String(boxes[i].textContent || "").replace(/\s+/g, "");
            if (t.indexOf(NO_OAUTH_TEXT) >= 0) return t;
        }
        return "";
    }

    function authorizedUserFromPage() {
        const el = document.body;
        if (!el) return "";
        const body = String(el.innerText || el.textContent || "").replace(/\s+/g, " ");
        const m = body.match(/以\s*@([A-Za-z0-9_.\-]+)\s*的身份授权/);
        return m ? normUser(m[1]) : "";
    }

    function detectNoOauth(html) {
        const s = String(html || "");
        if (s.indexOf(NO_OAUTH_TEXT) < 0) return false;
        let doc = null;
        try { doc = new DOMParser().parseFromString(s, "text/html"); } catch (_) { return false; }
        if (!doc || !doc.body) return false;

        const body = String(doc.body.textContent || "").replace(/\s+/g, " ");
        if (!/以\s*@[A-Za-z0-9_.\-]+\s*的身份授权/.test(body)) return false;

        if (doc.querySelector('a[href^="/oauth2/approve/"]')) return false;

        const boxes = doc.querySelectorAll(".alert-box.alert-danger");
        for (let i = 0; i < boxes.length; i++) {
            if (String(boxes[i].textContent || "").replace(/\s+/g, "").indexOf(NO_OAUTH_TEXT) >= 0) return true;
        }
        return false;
    }

    function paramsFrom(u) { try { const x = new URL(u); const c = x.searchParams.get("code"), s = x.searchParams.get("state"); if (c && s) return { code: c, state: s }; } catch (_) {} return null; }
    function paramsFromText(t) {
        const text = String(t || "").replace(/&amp;/g, "&");
        const c = text.match(/[?&]code=([^&"'\s]+)/), s = text.match(/[?&]state=([^&"'\s]+)/);
        try { return (c && s) ? { code: decodeURIComponent(c[1]), state: decodeURIComponent(s[1]) } : null; }
        catch (_) { return null; }
    }
    function parseApprove(html) {
        try {
            const doc = new DOMParser().parseFromString(html, "text/html");
            const links = Array.prototype.slice.call(doc.querySelectorAll('a[href^="/oauth2/approve/"]'));
            const yes = links.find(function (a) { return (a.textContent || "").replace(/\s+/g, "") === "允许"; });
            return yes ? yes.getAttribute("href") : null;
        } catch (_) { return null; }
    }
    // LDH_AGENT_SESSION_1110 BEGIN
    function arSessionExpired(message) {
        return /not logged in|login has expired|login expired|please log in again|未登录|尚未登录|登录.{0,5}(失效|过期)|重新登录/i.test(String(message || ""));
    }
    async function arPageJson(path, headers) {
        const until = Date.now() + AR.TAB_TIMEOUT;
        let attempts = 0;
        while (Date.now() < until) {
            if (auxiliaryChallenge() || document.readyState === "loading") { await arWait(1000); continue; }
            try { return await arPageJsonOnce(path, headers); }
            catch (error) {
                if (error.auth || error.status >= 400 && error.status < 500 && error.status !== 429 || ++attempts >= 3) throw error;
                await arWait(2000 * attempts);
            }
        }
        throw new Error("Agent 页面仍待验证，完成后重试");
    }
    async function arPageJsonOnce(path, headers) {
        const controller = new AbortController();
        const timer = setTimeout(function () { controller.abort(); }, 6000);
        let response, body;
        try {
            response = await fetchTimed(path, { credentials: "include", cache: "no-store", signal: controller.signal, headers: headers || {} });
            body = await response.json();
        } catch (cause) {
            const error = new Error(controller.signal.aborted ? "Agent 请求超时，请稍后重试" : "Agent 接口未返回有效数据，请确认页面验证和网络状态");
            error.status = response ? response.status : 0;
            throw error;
        } finally { clearTimeout(timer); }
        if (!response.ok || !body || body.success !== true) {
            const error = new Error(String(body && body.message || "Agent HTTP " + response.status));
            error.status = response.status;
            error.auth = response.status === 401 || (response.ok && body && body.success === false && arSessionExpired(error.message));
            throw error;
        }
        return body;
    }
    function arValidQuota(value) {
        return (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value));
    }
    async function arPageSession(stored) {
        const headers = stored && stored.id ? { "New-API-User": String(stored.id) } : {};
        try {
            const result = await arPageJson("/api/user/self", headers);
            const user = result.data;
            if (!user || !user.id || (stored && stored.id && String(user.id) !== String(stored.id))) throw new Error("Agent 会话账号尚未一致，请重新登录");
            return user;
        } catch (error) { if (error.auth) return null; throw error; }
    }
    async function arPageLogout(stored, stillCurrent) {
        const headers = stored && stored.id ? { "New-API-User": String(stored.id) } : {};
        try { await arPageJson("/api/user/logout", headers); }
        catch (error) { if (!error.auth) throw error; }
        if (!stillCurrent()) throw new Error("Agent 登录流程已取消");
        // Only a successful server acknowledgment (or explicit expired session) clears the cache.
        // Anonymous /self requests on this deployment can return an HTML interstitial.
        // The newly authorized session is verified through /self before any success is recorded.
        localStorage.removeItem("user");
        gmDel(AR.UIDKEY); gmDel(AR.SIDEKEY);
    }
    function arFlowCurrent(id) {
        const flow = gmGet(AR.FLOW, null);
        return flow && flow.id === id && (!flow.expectedUser || normUser(flow.expectedUser) === currentLdUser()) && Date.now() - flow.ts < 3 * 60 * 1000 ? flow : null;
    }
    function arPageFlow(flow) {
        if (!arFlowCurrent(flow.id)) return;
        const current = function () { return !!arFlowCurrent(flow.id); };
        function update(values) {
            const latest = arFlowCurrent(flow.id);
            if (!latest) return false;
            gmSet(AR.FLOW, Object.assign({}, latest, values, { ts: Date.now() }));
            return true;
        }
        function fail(error) { update({ step: "done", error: String(error && error.message || "Agent 登录未完成").slice(0,200) }); }
        async function done(user, stored) {
            if (!current()) return;
            if (!arValidQuota(user.quota)) throw new Error("Agent 会话已登录，但余额数据不完整");
            let perUnit = AR_QPD_FALLBACK;
            try {
                const status = await arPageJson("/api/status");
                const value = Number(status.data && status.data.quota_per_unit);
                if (value > 0 && Number.isFinite(value)) perUnit = value;
            } catch (_) {}
            if (!current()) return;
            setArUid(user.id);
            update({ step: "done", checkedIn: !!(stored && stored.checked_in === true),
                user: { id: user.id, quota: Number(user.quota), quota_per_unit: perUnit } });
        }
        if (flow.step === "start") {
            update({ step: "checking" });
            (async function () {
                const stored = getStoredUser();
                if (!flow.withLogout && stored) {
                    const user = await arPageSession(stored);
                    if (user) { await done(user, stored); return; }
                }
                if (!current()) return;
                update({ step: "logging_out" });
                await arPageLogout(stored, current);
                if (!current()) return;
                const state = await arPageJson("/api/oauth/state?mode=login");
                if (!state.data || typeof state.data !== "string") throw new Error("Agent 未返回新的登录 state");
                if (!update({ step: "authorizing" })) return;
                location.replace(CONNECT_HOST + "/oauth2/authorize?response_type=code&client_id=" + AR.CLIENT_ID + "&state=" + encodeURIComponent(state.data));
            })().catch(fail);
        } else if (flow.step === "authorizing") {
            let busy = false, timer = null, expiredChecks = 0;
            const started = Date.now();
            async function check() {
                if (!current() || Date.now() - started > AR.TAB_TIMEOUT) { clearInterval(timer); return; }
                if (busy || location.pathname.indexOf("/console") !== 0) return;
                const stored = getStoredUser();
                if (!stored) return;
                busy = true;
                try {
                    const user = await arPageSession(stored);
                    if (user) { clearInterval(timer); await done(user, stored); }
                    else if (++expiredChecks >= 3) { clearInterval(timer); fail(new Error("Agent 回调后的会话仍未生效，请稍后重新登录")); }
                } catch (error) { clearInterval(timer); fail(error); }
                finally { busy = false; }
            }
            timer = setInterval(check, 1200);
            check();
        }
    }
    function arFallbackTab(say, withLogout, manual) {
        return new Promise(function (resolve, reject) {
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2), user = currentLdUser();
            if (location.hostname === "linux.do" && !forumSideReady()) return reject(Object.assign(new Error("论坛未就绪，暂缓 Agent 授权"), { sideDeferred: true }));
            gmSet(AR.FLOW, { id: id, step: "start", ts: Date.now(), withLogout: !!withLogout, manual: manual === true, expectedUser: user });
            markAutoLogin(AR.AUTOKEY);
            let handle = null, timer = null, deadline = null, unwatch = function () {};
            let finished = false;
            function finish(error, value) {
                if (finished) return; finished = true;
                clearInterval(timer); clearTimeout(deadline); unwatch(); window.removeEventListener("pagehide", onHide);
                if (gmGet(AR.FLOW, null)?.id === id) gmDel(AR.FLOW);
                try { if (handle) handle.close(); } catch (_) {}
                if (!error && value) sharedAgentEvidence = {expectedUser:user,withLogout:!!withLogout,flowId:id,userId:value.user.id,
                    checkedIn:value.checkedIn === true,at:Date.now(),balance:"$" + (Number(value.user.quota) / (Number(value.user.quota_per_unit) || AR_QPD_FALLBACK)).toFixed(2)};
                if (error) reject(error); else resolve(value);
            }
            function onHide() { try { handle?.close(); } catch (_) {} finish(new Error("论坛页面已关闭，停止本次 Agent 获取")); }
            try { handle = GM_openInTab(AR.HOST + "/?ar_auto=1", { active: true, insert: true, setParent: true }); }
            catch (_) { finish(new Error("无法打开 Agent 登录标签")); return; }
            if (!handle) { finish(new Error("无法打开 Agent 登录标签")); return; }
            say(withLogout ? "正在 Agent 页面退出并重新登录…" : "正在 Agent 页面确认登录状态…");
            const started = Date.now();
            function check() {
                if (finished) return;
                if (currentLdUser() !== user || location.hostname === "linux.do" && normUser(me.username) !== user) { finish(new Error("论坛账号已变化，停止 Agent 授权")); return; }
                const flow = arFlowCurrent(id);
                if (flow && flow.step === "done") {
                    if (flow.noOauth) { finish(noOauthError()); return; }
                    if (flow.error) { finish(new Error(flow.error)); return; }
                    if (!flow.user || !flow.user.id || !arValidQuota(flow.user.quota)) { finish(new Error("Agent 未确认有效会话，未记录为登录成功")); return; }
                    finish(null, { checkedIn: flow.checkedIn === true, user: flow.user, source: "verified-tab" });
                } else if (!flow) finish(new Error("Agent 登录流程已取消或被替换"));
                else if (handle.closed) finish(new Error("Agent 授权标签已关闭，登录尚未确认"));
                else if (Date.now() - started > AR.TAB_TIMEOUT) finish(new Error("Agent 登录确认超时，请完成网页验证后重试"));
            }
            window.addEventListener("pagehide", onHide, { once:true });
            unwatch = watchSharedFlow(AR.FLOW, check);
            deadline = setTimeout(function () { finish(new Error("Agent 登录确认超时，请完成网页验证后重试")); }, AR.TAB_TIMEOUT);
            timer = setInterval(check, 400); check();
        });
    }
    const AR_QPD_FALLBACK = 500000;
    async function arWithPage(say, withLogout, manual) {
        if (!acquireTabLock()) throw new Error("另一个标签正在授权，请等待完成后重试 Agent");
        try { return await arFallbackTab(say || function () {}, withLogout, manual); }
        finally { releaseTabLock(); }
    }
    async function arBalance(userData) {
        let user = userData;
        if (!user || !arValidQuota(user.quota)) user = (await arWithPage(null, false)).user;
        let perUnit = Number(user.quota_per_unit) || AR_QPD_FALLBACK;
        if (!(perUnit > 0)) perUnit = AR_QPD_FALLBACK;
        return "$" + (Number(user.quota) / perUnit).toFixed(2);
    }
    function arCheckin(say, manual) { return arWithPage(say, true, manual); }
    // LDH_AGENT_SESSION_1110 END

    function anyGetFlow() {
        try {
            const f = JSON.parse(gmGet(ANY.FLOW, "null"));
            if (!f || !f.ts || Date.now() - f.ts > ANY.TTL) { gmDel(ANY.FLOW); return null; }
            return f;
        } catch (_) { return null; }
    }
    function anyOpenTab() {
        if(location.hostname === "linux.do" && !forumSideReady())return;
        gmSet(ANY.FLOW, JSON.stringify({ step: "start", ts: Date.now() }));
        try { GM_openInTab(ANY.HOST + "/console", { active: true, insert: true, setParent: true }); } catch (_) { window.open(ANY.HOST + "/console"); }
    }
    function getStoredUser() { try { const u = JSON.parse(localStorage.getItem("user") || "null"); return (u && u.id) ? u : null; } catch (_) { return null; } }
    async function siteLoggedIn() {
        const u = getStoredUser();
        if (!u) return false;
        try {
            const r = await fetchTimed("/api/user/self", { credentials: "include", cache: "no-store", headers: { "New-API-User": String(u.id) } });
            const b = await r.json();
            return !!(r.ok && b.success !== false && b.data && b.data.id);
        } catch (_) { return false; }
    }
    function isEntryPath() { const p = location.pathname; return p === "/" || p === "" || p === "/login"; }

    // AgentRouter 页面。
    if (location.hostname === "agentrouter.org") {

        (function selfHealBlankPage() {
            const KEY = "ldh_ar_healed";
            function rootEmpty() { const r = document.getElementById("root"); return !r || r.innerHTML.length === 0; }
            function deadAssets() {
                try {
                    return performance.getEntriesByType("resource")
                        .filter(function (e) { return /\/assets\/.*\.js(\?|$)/.test(e.name) && e.encodedBodySize === 0; })
                        .map(function (e) { return e.name; });
                } catch (_) { return []; }
            }
            function check() {
                if (!rootEmpty()) { try { sessionStorage.removeItem(KEY); } catch (_) {} return true; }
                if (sessionStorage.getItem(KEY) === "1") { console.warn("[LDH] AgentRouter 仍空白，已自动修复过一次，请手动 Ctrl+Shift+R"); return true; }
                const dead = deadAssets();
                if (!dead.length) return false;
                try { sessionStorage.setItem(KEY, "1"); } catch (_) {}
                console.warn("[LDH] 检测到 " + dead.length + " 个分包缓存损坏且页面空白，正在强制回源修复…");
                Promise.all(dead.map(function (u) { return fetch(u, { cache: "reload" }).catch(function () { return 0; }); }))
                    .then(function () { location.reload(); }).catch(function () { location.reload(); });
                return true;
            }
            let n = 0;
            const iv = setInterval(function () { n++; if (check() || n >= 10) clearInterval(iv); }, 1000);
        })();

        (function () { const u = getStoredUser(); if (u && u.id) setArUid(u.id); })();

        function arReportSideBalance() {
            const u = getStoredUser();
            if (!u || !u.id) return;
            fetchTimed("/api/status", { credentials: "include", cache: "no-store" })
                .then(function (r) { return r.json(); })
                .then(function (st) {
                    const qpd = (st && st.data && Number(st.data.quota_per_unit)) || AR_QPD_FALLBACK;
                    return fetchTimed("/api/user/self", { credentials: "include", cache: "no-store", headers: { "New-API-User": String(u.id) } })
                        .then(function (r) { return r.json(); })
                        .then(function (s) {
                            if (!s || !s.data || typeof s.data.quota === "undefined") return;
                            const bal = "$" + (Number(s.data.quota) / (qpd > 0 ? qpd : AR_QPD_FALLBACK)).toFixed(2);
                            gmSet(AR.SIDEKEY, JSON.stringify({ bal: bal, uid: u.id, at: Date.now() }));
                        });
                }).catch(function () {});
        }

        let flow = gmGet(AR.FLOW, null);
        if (flow && (!flow.ts || Date.now() - flow.ts > 3 * 60 * 1000)) { gmDel(AR.FLOW); flow = null; }
        if (flow) {
            if (flow.id) arPageFlow(flow);
            else gmDel(AR.FLOW);
        } else if (isEntryPath()) {

            (async function () {
                if (await siteLoggedIn()) { arReportSideBalance(); return; }
                if (getNoOauth(currentLdUser())) return;
                if (!autoLoginAllowed(AR.AUTOKEY)) return;
                markAutoLogin(AR.AUTOKEY);
                const clicked = await waitAndClick(findLdLoginBtn, 2000);
                if (clicked) return;
                try {
                    const b = await (await fetchTimed("/api/oauth/state?mode=login", { credentials: "include", cache: "no-store" })).json();
                    if (b && b.data) location.replace(CONNECT_HOST + "/oauth2/authorize?response_type=code&client_id=" + AR.CLIENT_ID + "&state=" + encodeURIComponent(b.data));
                } catch (_) {}
            })();
        } else {

            (function () {
                let n = 0;
                const iv = setInterval(function () {
                    n++;
                    siteLoggedIn().then(function (ok) {
                        if (ok) { clearInterval(iv); arReportSideBalance(); }
                        else if (n >= 6) clearInterval(iv);
                    });
                }, 2000);
            })();
        }
        return;
    }

    function anyPageReader() {
        'use strict';
        const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
        const txt = node => clean(node.innerText || node.textContent);
        const visible = node => node.getClientRects().length > 0 && !node.closest('[hidden],[aria-hidden="true"],[inert]');
        // Labels from the current AnyRouter i18n bundle (en, fr, ja, ru, vi, zhTW, zhCN).
        const labels = {
            login: ["Continue with LinuxDO", "Continuer avec LinuxDO", "LinuxDO で続行", "Продолжить с LinuxDO", "Tiếp tục với LinuxDO", "使用 LinuxDO 繼續", "使用 LinuxDO 继续", "Continue with Linux DO", "Sign in with Linux DO", "Sign in with LinuxDO", "Log in with Linux DO", "Log in with LinuxDO", "Continuer avec Linux DO", "Se connecter avec Linux DO", "使用 Linux DO 继续", "通过 Linux DO 登录", "使用 Linux DO 登录", "LINUX DO 登录", "LINUX DO 登入"],
            daily: ["Daily Check-in", "Connexion quotidienne", "毎日のチェックイン", "Ежедневный вход", "Điểm danh hàng ngày", "每日簽到", "每日签到", "Daily Checkin"],
            ready: ["Check in now", "Se connecter maintenant", "今すぐチェックイン", "Войдите сейчас", "Điểm danh ngay", "立即簽到", "立即签到", "Check-in now"],
            done: ["Checked in", "Vérifié", "チェックイン済み", "Зарегистрирован", "Đã check-in", "已簽到", "已签到", "Already checked in today", "本日はすでにチェックイン済みです", "Вы уже отметились сегодня", "Hôm nay bạn đã điểm danh", "今日已簽到", "今日已签到", "Already checked in", "Déjà connecté", "Déjà connecté aujourd’hui", "Déjà connecté aujourd'hui", "Connecté", "Connexion effectuée"],
            today: ["Today", "今日", "Сегодня", "Hôm nay", "今天", "Aujourd'hui", "Aujourd’hui"],
            uid: ["User ID", "ID utilisateur", "ユーザー ID", "ID пользователя", "ID người dùng", "用戶 ID", "用户 ID", "用戶ID", "用户ID", "使用者 ID"],
            balance: ["Current Balance", "Solde actuel", "現在の残高", "Текущий баланс", "Số Dư Hiện Tại", "目前餘額", "当前余额"],
            used: ["Total Usage", "Utilisation totale", "総使用量", "Общее использование", "Tổng Mức Sử dụng", "總用量", "总用量", "累计用量"],
            requests: ["API Requests", "Requêtes API", "APIリクエスト", "Запросы API", "Yêu cầu API", "API 請求", "API 请求"],
            keys: ["API Keys", "Clés API", "APIキー", "Ключи API", "Khóa API", "API 金鑰", "API 密钥", "API Key", "Clé API", "Ключ API", "API tokens"],
            logs: ["Common Logs", "Journaux courants", "一般的なログ", "Общие журналы", "Logarit thập phân", "通用日誌", "通用日志", "Usage log", "Usage logs", "使用日志", "使用日誌"],
            name: ["Name", "Nom", "名称", "Название", "Tên", "名稱"],
            status: ["Status", "Statut", "ステータス", "Статус", "Trạng thái", "狀態", "状态"],
            quota: ["Quota", "クォータ", "Квота", "Hạn ngạch", "額度", "额度"],
            time: ["Time", "Heure", "時間", "Время", "Thời gian", "时间", "Created", "Créé", "作成済み", "Создано", "Đã tạo", "建立時間", "创建时间", "Created at"],
            expiry: ["Expires", "Expire", "有効期限", "Истекает", "Hết hạn", "過期", "过期", "Expiration", "Expired at"],
            enabled: ["Enabled", "Activé", "有効", "Включено", "Đã bật", "已啟用", "已启用", "启用", "啟用", "Active", "Actif"],
            disabled: ["Disabled", "Désactivé", "無効", "Отключено", "Đã tắt", "已停用", "已禁用", "Expired", "Expiré", "有効期限切れ", "Просрочено", "Hết hạn", "已過期", "已过期", "Exhausted", "Épuisé", "使い切り", "Исчерпано", "Đã cạn kiệt", "已耗盡", "已耗尽", "禁用", "停用", "额度耗尽", "額度耗盡", "Quota exhausted"],
            unlimited: ["Unlimited", "Illimité", "無制限", "Без ограничений", "Không giới hạn", "無限制", "无限制", "无限", "無限"],
            usage: ["Usage", "Utilisation", "使用量", "Использование", "Sử dụng", "用量", "Cost"],
            total: ["Total", "合計", "Всего", "Tổng cộng", "總計", "总计", "Total:", "Total :", "合計:", "Всего:", "Tổng cộng:", "總計：", "总计：", "共", "rows"],
            next: ["Go to next page", "Aller à la page suivante", "次のページへ移動", "Перейти на следующую страницу", "Đi đến trang tiếp theo", "前往下一頁", "前往下一页", "下一页", "下一頁", "Next page"],
            remaining: ["Remaining", "Restant", "残り", "Остаток", "Còn lại", "剩餘", "剩余"],
            keyUsed: ["Used", "Utilisé", "使用済み", "Использовано", "Đã sử dụng", "已使用", "已用"],
            token: ["Token", "Jeton", "トークン", "Токен", "Mã thông báo", "令牌", "Token name"],
            tokens: ["Tokens", "Jeton", "トークン", "Токены", "Mã thông báo", "Token"],
            model: ["Model", "Modèle", "モデル", "Модель", "Mô hình", "模型"],
            fee: ["Cost", "Coût", "コスト", "Стоимость", "Chi phí", "費用", "费用", "Fee", "Frais", "手数料", "Сбор", "Phí", "扣費", "扣费"],
            duration: ["Duration", "Durée", "所要時間", "Длительность", "Thời lượng", "耗時", "耗时", "Latency", "Latence", "レイテンシ", "Задержка", "Độ trễ", "延遲", "延迟", "Timing"],
            ban: ["User has been banned", "L’utilisateur a été banni", "ユーザーは利用停止されています", "Пользователь заблокирован", "Người dùng đã bị cấm", "使用者已被封鎖", "用户已被封禁", "用户已封禁", "账号已被封禁", "User is banned", "Account has been banned", "Account is banned", "Compte banni"],
        };

        const folded = s => clean(s).normalize('NFKC').toLowerCase();
        const matches = (s, key) => labels[key].some(label => folded(label) === folded(s));
        const escapeRx = s => Array.from(s, c => "^$\.*+?()[]{}|".includes(c) ? String.fromCharCode(92) + c : c).join("");
        const labelRx = key => '(?:' + labels[key].map(x => escapeRx(x.normalize('NFKC'))).sort((a,b)=>b.length-a.length).join('|') + ')';
        const ACCOUNT = new RegExp(labelRx('uid') + '\\s*[:：]?\\s*(\\d{1,16})(?!\\d)', 'i');
        const TODAY_REWARD = new RegExp(labelRx('today') + '\\s*\\+\\s*[$＄]\\s*([0-9,]+(?:\\.\\d{1,2})?)\\b', 'i');
        const BANNED = new RegExp(labelRx('ban'), 'i');
        const ORIGIN = 'https://anyrouter.top';
        const isLogin = u => /^\/(?:sign-in|login)\/?$/.test(u.pathname);
        const isProfile = u => /^\/profile\/?$/.test(u.pathname);
        const blocked = d => /浏览器验证|安全验证|just a moment|verify (?:that )?you are human/i.test(d.title) ||
            [...d.querySelectorAll('iframe[src*="challenges.cloudflare.com"],iframe[src*="hcaptcha.com"]')].some(visible);

        function banned(w) {
            return w.location.origin === ORIGIN &&
                [...w.document.querySelectorAll('[role="alert"],[data-sonner-toast]')].some(e=>visible(e) && BANNED.test(txt(e).normalize('NFKC')));
        }

        function beginLogin(w, beforeClick) {
            const { location: u, document: d } = w;
            if (u.origin !== ORIGIN || !isLogin(u)) return 'wrong_page';
            if (blocked(d)) return 'needs_verification';
            if (banned(w)) return 'account_banned';
            const shown=e=>{
                if (!visible(e)) return false;
                if (!beforeClick) return true;
                const s=w.getComputedStyle(e);
                return s.visibility!=="hidden" && s.visibility!=="collapse" && s.opacity!=="0";
            };
            const providerLabel=name=>folded(name).replace(/\blinux\s*d[o0]\b/g,'linuxdo');
            const buttons = [...d.querySelectorAll('button,a[role="button"],a[href],[role="button"]')]
                .filter(e => shown(e) && [e.getAttribute('aria-label'), txt(e)].some(name => {
                    const label=providerLabel(name);
                    return labels.login.some(value=>providerLabel(value)===label) ||
                        label==='linuxdo' && !!e.closest('form,main,[role="main"]');
                }));
            if (buttons.length > 1) return 'ambiguous';
            if (!buttons.length || buttons[0].matches(':disabled,[aria-disabled="true"]')) return 'loading';
            if (beforeClick && beforeClick()!==true) return 'login_interaction_required';
            buttons[0].click();
            return 'login_started';
        }

        function inspect(w) {
            const { location: u, document: d } = w;
            if (u.origin !== ORIGIN) return { state: 'wrong_site' };
            if (blocked(d)) return { state: 'needs_verification' };
            if (banned(w)) return { state: 'account_banned' };
            if (isLogin(u)) return { state: 'needs_login' };
            if (!isProfile(u)) return { state: 'wrong_page' };
            const main = d.querySelector('main,[role="main"]');
            if (!main) return { state: 'loading' };
            const uid = txt(main).normalize('NFKC').match(ACCOUNT)?.[1];
            const headings = [...main.querySelectorAll('h1,h2,h3,h4,h5,[role="heading"]')]
                .filter(e => visible(e) && matches(txt(e), 'daily'));
            if (!uid || headings.length !== 1) return { state: 'loading' };
            let area = headings[0].parentElement;
            while (area && area !== main) {
                const buttons = [...area.querySelectorAll('button,[role="button"]')].filter(visible);
                const done = buttons.filter(e => matches(txt(e), 'done') || matches(e.getAttribute('aria-label'), 'done'));
                const ready = buttons.filter(e => matches(txt(e), 'ready') || matches(e.getAttribute('aria-label'), 'ready'));
                if (done.length || ready.length) {
                    if (done.length === 1 && ready.length === 0) {
                        const summary = txt(area.parentElement || area);
                        const reward = summary.normalize('NFKC').match(TODAY_REWARD)?.[1];
                        return { state: 'already_signed', uid, ...(reward ? { reward } : {}) };
                    }
                    if (ready.length !== 1 || done.length) return { state: 'ambiguous', uid };
                    const button = ready[0];
                    if (button.disabled || button.matches(':disabled,[aria-disabled="true"]')) return { state: 'loading' };
                    return { state: 'ready', uid, button };
                }
                area = area.parentElement;
            }
            return { state: 'loading' };
        }

        const wait = (w, ms) => new Promise(resolve => w.setTimeout(resolve, ms));
        const report = (state, uid, reward) => uid ? { state, uid, ...(reward ? { reward } : {}) } : { state };
        const day = () => new Date().toISOString().slice(0,10);

        async function run(w, execute, settings = {}) {
            const waitMs = settings.waitMs ?? 30000;
            const confirmMs = settings.confirmMs ?? 20000;
            const pollMs = settings.pollMs ?? 250;
            const end = Date.now() + waitMs;
            let seen = inspect(w);
            // A normal top-level page can finish loading on its own. This code never interacts with challenges.
            while ((seen.state === 'loading' || seen.state === 'needs_verification') && Date.now() < end) {
                await wait(w, pollMs);
                seen = inspect(w);
            }
            if (settings.expectedUid && seen.uid && settings.expectedUid !== seen.uid) return report('identity_changed');
            if (seen.state !== 'ready' || !execute) return report(seen.state === 'loading' ? 'page_not_ready' : seen.state, seen.uid, seen.reward);
            if (!w.navigator.locks || !w.localStorage) return report('could_not_lock', seen.uid);
            const uid = seen.uid;
            const key = 'local-anyrouter-checkin-attempt:' + uid;
            return w.navigator.locks.request('local-anyrouter-daily-checkin', { ifAvailable: true }, async lock => {
                if (!lock) return report('busy', uid);
                seen = inspect(w);
                if (seen.uid !== uid) return report('identity_changed', uid);
                if (seen.state !== 'ready') return report(seen.state, uid, seen.reward);
                const today = day();
                try {
                    if (w.localStorage.getItem(key) === today) return report('attempted_today', uid);
                    w.localStorage.setItem(key, today);
                } catch (_) { return report('could_not_lock', uid); }
                seen.button.click();
                const confirmEnd = Date.now() + confirmMs;
                do {
                    await wait(w, pollMs);
                    const current = inspect(w);
                    if (current.state === 'already_signed' && current.uid === uid) return report('signed_ok', uid, current.reward);
                    if (['needs_login','needs_verification','account_banned'].includes(current.state)) return report(current.state, uid);
                    if (current.uid && current.uid !== uid) return report('identity_changed', uid);
                } while (Date.now() < confirmEnd);
                return report('result_unconfirmed', uid);
            });
        }

        const lines = node => (node?.innerText || '').split('\n').map(clean).filter(Boolean);
        const amount = value => {
            const x=clean(value).replace(/^[$＄]\s*/,'').replaceAll(',','');
            return /^-?\d+(?:\.\d+)?$/.test(x) && Math.abs(Number(x))<=1e9 ? Number(x) : null;
        };
        const limited = value => clean(value).replace(/(?:sk-|nap_|bearer\s+)[A-Za-z0-9_-]{8,}/gi,'[已隐藏]')
            .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[已隐藏]').slice(0,120);
        const after = (l, label) => {
            const i=l.findIndex(x=>typeof label==='string'?matches(x,label):label.test(x));
            return i<0?null:l[i+1]??null;
        };
        const displayedTotal = l => {
            for (let i=0;i<l.length;i++) {
                const value=clean(l[i]).normalize('NFKC');
                if (value.endsWith(':') && matches(value.trimEnd(),'total')) return amount(l[i+1]);
                const same=value.match(/^(.*?)\s*:\s*([\d,]+)(?:\s*(?:条|rows?))?$/i);
                if(same&&matches(same[1],'total')) return amount(same[2]);
                const range=value.match(/^(?:showing\s+)?[\d,]+\s*(?:to|[-–])\s*[\d,]+\s*of\s+([\d,]+)(?:\s*(?:rows?|results?))?$/i);
                if(range) return amount(range[1]);
            }
            return null;
        };
        const toCents = n => Math.round(n*100);
        const displayedDay = day;
        const currentUid = w => w.location.origin===ORIGIN&&isProfile(w.location)?
            w.document.querySelector('main,[role="main"]')?.textContent.normalize('NFKC').match(ACCOUNT)?.[1]:null;

        function profileData(w, uid) {
            const main=w.document.querySelector('main,[role="main"]'), l=lines(main);
            const seen=inspect(w);
            if (!main || currentUid(w)!==uid) return null;
            const identity=l.findIndex(x=>ACCOUNT.test(x.normalize('NFKC')));
            const handle=l.find(x=>/^@[\w.-]{1,80}$/.test(x));
            const group=handle?l[l.indexOf(handle)+2]:null;
            const heading=[...main.querySelectorAll('h1,h2,h3,[role="heading"]')].find(x=>!matches(txt(x),'daily'));
            return {
                uid, username:handle?.slice(1)??null, display_name:limited(heading?txt(heading):l[identity-2])||null,
                role_display:limited(l[identity-1])||null,
                group:group&&/^[\w. -]{1,48}$/.test(group)?group:null,
                balance:amount(after(l,'balance')),
                used:amount(after(l,'used')),
                requests_display:limited(after(l,'requests'))||null,
                checkin:{date:displayedDay(),checked:seen.state==='already_signed'?true:seen.state==='ready'?false:null,
                         reward:amount(seen.reward)}
            };
        }

        function profileBalance(w, expectedUid) {
            const {location:u,document:d}=w;
            if (u.origin!==ORIGIN) return {state:"page_not_ready"};
            if (blocked(d)) return {state:"needs_verification"};
            if (banned(w)) return {state:"account_banned"};
            if (isLogin(u)) return {state:"login_interaction_required"};
            const uid=currentUid(w);
            if (!uid) return {state:"loading"};
            if (uid!==expectedUid) return {state:"identity_changed"};
            const balance=profileData(w,uid)?.balance;
            return Number.isFinite(balance) ? {state:"balance_ready",uid,balance} : {state:"loading"};
        }

        function grid(doc, kind) {
            const main=doc.querySelector('main,[role="main"]');
            if (!main) return null;
            const want=kind==='keys'?'keys':'logs';
            if (![...main.querySelectorAll('h1,h2,h3,[role="heading"]')].some(x=>matches(txt(x),want))) return null;
            const table=[...main.querySelectorAll('table')].find(t=>t.querySelector('thead th'));
            if (!table) return null;
            return {main, table, heads:[...table.querySelectorAll('thead tr:last-child th')].map(txt),
                    rows:[...table.querySelectorAll('tbody tr')].map(tr=>({element:tr,cells:[...tr.cells]}))};
        }

        function tokens(tab) {
            const {heads,rows}=tab;
            const by=(cells,key)=>cells[heads.findIndex(x=>matches(key==='quota'?x.replace(/\s*[（(]\s*\$\s*[)）]\s*$/,''):x,key))];
            const date=(cell,i=0)=>cell?.querySelectorAll('time[datetime]')?.[i]?.getAttribute('datetime')??null;
            const quotaField=(names, value)=>amount(value.match(new RegExp(labelRx(names)+'\\s*[:：]?\\s*[$＄]?\\s*([-\\d,.]+)','i'))?.[1]);
            return rows.flatMap(({cells})=>{
                const name=by(cells,'name'), status=by(cells,'status');
                const quota=by(cells,'quota'), time=by(cells,'time'), expire=by(cells,'expiry');
                if (!name || !status || !quota || !txt(name) || !txt(status)) return [];
                // The visible mask can be read without displaying or copying the credential.
                const masked=by(cells,'keys')?.innerText.match(/\bsk-[A-Za-z0-9_-]{1,12}\*{3,}[A-Za-z0-9_-]{0,12}\b/)?.[0]??null;
                const accessible=[...quota.querySelectorAll('[aria-label]')].map(e=>e.getAttribute('aria-label')).join(' ').normalize('NFKC');
                const values=lines(quota).map(amount).filter(n=>n!==null);
                const remaining=quotaField('remaining',accessible)??values[0]??null;
                const used=quotaField('keyUsed',accessible)??values[1]??null;
                const unlimited=lines(quota).some(x=>matches(x,'unlimited'));
                let enabled=null;
                if (matches(txt(status),'enabled')) enabled=true;
                if (matches(txt(status),'disabled')) enabled=false;
                return [{name:limited(txt(name)), key_mask:masked, status:limited(txt(status)), enabled, unlimited,
                    total:!unlimited&&remaining!==null&&used!==null?(toCents(remaining)+toCents(used))/100:null,
                    remaining:unlimited?null:remaining, used,
                    created_at:date(time), last_used_at:date(time,1), expires_at:date(expire),
                    expiration_display:limited(expire&&txt(expire))||null}];
            });
        }

        async function frame(w, path, fn) {
            const f=w.document.createElement('iframe');
            f.setAttribute('aria-hidden','true');
            f.tabIndex=-1;
            f.style.cssText='position:fixed;left:-2200px;top:0;width:1440px;height:900px;pointer-events:none;';
            f.src=ORIGIN+path;
            w.document.body.append(f);
            try {
                const started=Date.now(), deadline=started+14000;
                let prior='';
                let latest=null;
                do {
                    await wait(w,350);
                    const d=f.contentDocument;
                    if (!d||d.location.origin!==ORIGIN||d.location.pathname!==path||blocked(d)) continue;
                    const kind=path==='/keys'?'keys':'usage';
                    const table=grid(d,kind);
                    if (!table) continue;
                    latest={d,table};
                    const total=displayedTotal(lines(table.main));
                    const readyText=lines(table.table).join('|');
                    if (readyText===prior&&((total!==null&&total>0)||
                        (total===0&&Date.now()-started>4200)||table.table.querySelector('tbody time')||
                        (Date.now()-started>4200&&/没有结果|暂无|未找到|no (?:results|data|records)/i.test(readyText)))) break;
                    prior=readyText;
                } while(Date.now()<deadline);
                return latest?await fn(latest.d,latest.table):null;
            } finally {f.remove();}
        }

        async function collect(w,uid) {
            const account=profileData(w,uid);
            if (!account) return null;
            const [keyInfo,usage]=await Promise.all([
                frame(w,'/keys',async(d,first)=>{
                    let tab=first, all=[], count=displayedTotal(lines(first.main));
                    const pageDeadline=Date.now()+26000;
                    for (let page=0;page<20&&Date.now()<pageDeadline;page++) {
                        const rows=tokens(tab);
                        all.push(...rows);
                        if (!rows.length||all.length>=count&&count!==null) break;
                        const button=[...tab.main.querySelectorAll('button')].find(x=>matches(x.getAttribute('aria-label')||x.getAttribute('title')||txt(x),'next') &&
                            !x.matches(':disabled,[aria-disabled="true"]'));
                        if (!button) break;
                        const before=tab.rows[0]?.element, fingerprint=JSON.stringify(rows);
                        button.click();
                        const until=Math.min(pageDeadline,Date.now()+4500);
                        let moved=false;
                        while(Date.now()<until) {
                            await wait(w,250);
                            const candidate=grid(d,'keys'), next=candidate&&tokens(candidate);
                            if (next?.length&&(candidate.rows[0]?.element!==before||JSON.stringify(next)!==fingerprint)&&
                                JSON.stringify(next)!==fingerprint) {tab=candidate;moved=true;break;}
                        }
                        if (!moved) break;
                    }
                    return {count,complete:count!==null&&count===all.length,items:all.slice(0,400)};
                }).catch(()=>null),
                frame(w,'/usage-logs/common',(_d,tab)=>{
                    const l=lines(tab.main);
                    const cols=tab.heads, by=(cells,key,last=false)=>{
                        const indices=cols.flatMap((label,i)=>matches(label,key)?[i]:[]);
                        return limited(cells[last?indices.at(-1):indices[0]]?.innerText)||null;
                    };
                    const recent=tab.rows.slice(0,25).flatMap(({cells})=>{
                        const stamp=by(cells,'time')?.match(/^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})(?:\s+(.+))?$/);
                        if (!stamp) return [];
                        return [{time:stamp[1],type:stamp[2]??null,token_name:by(cells,'token'),model:by(cells,'model'),
                            tokens:by(cells,'tokens',true),fee:by(cells,'fee'),duration:by(cells,'duration')}];
                    });
                    return {window:limited(l.find(x=>/\d{4}-\d{2}-\d{2}.*(?:~|–| to )/i.test(x)))||null,
                            timezone:w.Intl.DateTimeFormat().resolvedOptions().timeZone,
                            count:displayedTotal(l),cost:amount(after(l,'usage')),
                            rpm:amount(after(l,/^rpm$/i)),tpm:amount(after(l,/^tpm$/i)),recent};
                }).catch(()=>null)
            ]);
            if (currentUid(w)!==uid) return null;
            let reserved=null, available=null;
            if (keyInfo?.complete&&keyInfo.items.every(k=>k.enabled!==null&&(k.enabled!==true||k.unlimited||k.remaining!==null))) {
                reserved=keyInfo.items.reduce((sum,k)=>sum+(k.enabled&&!k.unlimited&&(!k.expires_at||Date.parse(k.expires_at)>Date.now())?
                    Math.max(0,toCents(k.remaining)):0),0)/100;
                if (account.balance!==null) available=Math.max(0,toCents(account.balance)-toCents(reserved))/100;
            }
            return {account,keys:keyInfo,usage,reserved,available,source:'official_browser',fetched_at:new Date().toISOString()};
        }

        return {inspect,run,beginLogin,collect,profileBalance};
    }

    const ANY_DAILY = { flow:"ldh_any_profile_flow_v1", result:"ldh_any_profile_result_v1",
        session:"ldh_any_profile_tab", pending:"ldh_any_pending_v1:", dashboard:"ldh_any_dashboard_flow_v1",
        entry:"ldh_any_entry_consent_v1",
        ttl:165000, balanceTtl:35000, dashboardStartTtl:25000 };
    const ANY_CONSENT_TAB = "ldhAnyRouterBasicConsent";
    const anyBalanceUid = value=>typeof value==="string" && /^\d{1,16}$/.test(value);
    const anyTabId = ()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
    const anyManualPath = (path,id)=>ANY.HOST+path+"?ar_task=ldh&ldh_any_flow="+id+"#ldh_any_flow="+id;

    function holdAnyManualHandoff(ms) {
        const until=Math.max(Number(gmGet(ANY_MANUAL_HANDOFF,0))||0,Date.now()+ms);
        gmSet(ANY_MANUAL_HANDOFF,until);
        return Number(gmGet(ANY_MANUAL_HANDOFF,0))>=until;
    }

    function anyManualBlocked(user) {
        return getAnyBan(user) ? "account_banned" : getNoOauth(user) ? "excluded" : "";
    }

    const anyManualProviderKey = id=>ANY_DAILY.session+":"+id+":provider";
    const anyManualProviderStarted = id=>sessionStorage.getItem(anyManualProviderKey(id))==="1";
    const anyDashboardPath = path=>/^\/dashboard(?:\/|$)/.test(path);

    function anyFlowForConsent({id,user,day,kind}) {
        const key=kind==="dashboard" ? ANY_DAILY.dashboard : kind==="entry" ? ANY_DAILY.entry :
            kind==="balance" || kind==="daily" ? ANY_DAILY.flow : null;
        if (!key) return null;
        const ttl=kind==="balance" ? ANY_DAILY.balanceTtl : kind==="daily" ? ANY_DAILY.ttl : ANY.TTL;
        const flow=gmGet(key,null), elapsed=Date.now()-flow?.at;
        if (!flow || flow.id!==id || !/^[a-f0-9]{32}$/.test(id) || !user || flow.user!==user ||
                user!==currentLdUser() || flow.day!==day || day!==todayStr() || anyManualBlocked(user) ||
                !(elapsed>=0 && elapsed<ttl) || (kind==="daily" && flow.balanceOnly===true) ||
                (kind==="balance" && (flow.balanceOnly!==true || !anyBalanceUid(flow.uid)))) return null;
        return {key,flow};
    }

    function anyConnectRequest(url) {
        let target;
        try { target=new URL(String(url)); } catch (_) { return null; }
        const q=target.searchParams, state=q.get("state");
        if (target.origin!==CONNECT_HOST || target.pathname!=="/oauth2/authorize" ||
                target.username || target.password || target.hash || [...q].length!==3 ||
                q.getAll("client_id").length!==1 || q.get("client_id")!==ANY.CLIENT_ID ||
                q.getAll("response_type").length!==1 || q.get("response_type")!=="code" ||
                q.getAll("state").length!==1 || !/^[A-Za-z0-9._~-]{8,512}$/.test(state||"")) return null;
        return {href:target.href,state};
    }

    function anyTabCall(start) {
        return new Promise(resolve=>{
            const timer=setTimeout(()=>resolve(null),800);
            const finish=value=>{ clearTimeout(timer); resolve(value); };
            try { start(finish); } catch (_) { finish(null); }
        });
    }
    function readAnyConsentTab() { return anyTabCall(done=>GM_getTab(done)); }
    async function armAnyConsent(flow,kind,state) {
        const proof={id:flow.id,user:flow.user,day:flow.day,kind,state,nonce:anyTabId()};
        const tab=await readAnyConsentTab();
        const initial=anyFlowForConsent(proof);
        if (!tab || typeof tab!=="object" || !initial || initial.flow.consentReady) return;
        // The acknowledgement has no result; confirm the tab record before leaving AnyRouter.
        const saved=await anyTabCall(done=>GM_saveTab({...tab,[ANY_CONSENT_TAB]:proof},()=>done(true)));
        if (!saved) return;
        const recorded=(await readAnyConsentTab())?.[ANY_CONSENT_TAB];
        const current=anyFlowForConsent(proof);
        if (recorded?.nonce===proof.nonce && recorded.state===state && current && !current.flow.consentReady) {
            gmSet(current.key,{...current.flow,consentReady:proof.nonce});
        }
    }

    async function forwardAnyEntryConsent(href,user,replace=false) {
        const from=location.href, request=anyConnectRequest(href);
        if (request && user && user===currentLdUser()) {
            const flow={id:anyTabId(),user,day:todayStr(),at:Date.now()};
            gmSet(ANY_DAILY.entry,flow);
            await armAnyConsent(flow,"entry",request.state).catch(()=>{});
        }
        if (location.href===from) location[replace?"replace":"assign"](href);
    }

    function forwardAnyPanelLogin(flow,kind) {
        const page=typeof unsafeWindow!=="undefined"?unsafeWindow:window;
        const original=page.open, from=location.href;
        if (typeof original!=="function") return;
        let timer;
        const restore=()=>{
            if (timer!==undefined) clearTimeout(timer);
            if (page.open===openConnect) page.open=original;
        };
        function openConnect(url) {
            const target=anyConnectRequest(url);
            if (!target || location.href!==from) return original.apply(page,arguments);
            restore();
            armAnyConsent(flow,kind,target.state).catch(()=>{}).finally(()=>{
                if (location.href===from && anyFlowForConsent({...flow,kind})) location.assign(target.href);
            });
            return null;
        }
        page.open=openConnect;
        if (page.open===openConnect) timer=setTimeout(restore,15000);
    }

    function basicAnyApproval(user) {
        if (auxiliaryChallenge() || authorizedUserFromPage()!==user) return null;
        const compact=s=>String(s||"").normalize("NFKC").replace(/\s+/g,"");
        const body=compact(document.body?.innerText);
        const [head,tail,...more]=body.split("将获取以下权限");
        const app=head.split("应用信息");
        if (app.length!==2 || !/^https:\/\/anyrouter\.top\/?AnyRouter最低2级$/i.test(app[1]) ||
                more.length || !/^获取你的用户基本信息允许拒绝(?:PoweredbyLINUXDO)?$/i.test(tail||"")) return null;
        const links=Array.from(document.querySelectorAll("a[href]")).filter(a=>{
            if (!a.getClientRects().length || a.closest('[hidden],[inert],[aria-hidden="true"]') ||
                    a.matches('[disabled],[aria-disabled="true"]')) return false;
            const style=window.getComputedStyle(a);
            return style.visibility==="visible" && style.opacity!=="0";
        }).map(a=>{
            try { return {a,url:new URL(a.getAttribute("href"),CONNECT_HOST),text:compact(a.innerText)}; }
            catch (_) { return null; }
        }).filter(Boolean);
        if (!links.some(({url})=>url.href===ANY.HOST+"/")) return null;
        const choices=(action,label)=>links.filter(({url,text})=>url.origin===CONNECT_HOST && !url.username &&
            !url.password && !url.search && !url.hash && text===label &&
            new RegExp("^/oauth2/"+action+"/[A-Za-z0-9_-]+$").test(url.pathname));
        const allow=choices("approve","允许"), decline=choices("decline","拒绝");
        if (allow.length!==1 || decline.length!==1 ||
                allow[0].url.pathname.split("/").pop()!==decline[0].url.pathname.split("/").pop()) return null;
        return allow[0].a;
    }

    async function connectAnyConsent() {
        if (window.top!==window || location.origin!==CONNECT_HOST) return;
        const request=anyConnectRequest(location.href);
        const proof=request && (await readAnyConsentTab())?.[ANY_CONSENT_TAB];
        if (!proof || request.state!==proof.state || !/^[a-f0-9]{32}$/.test(proof.nonce||"")) return;
        const key=anyManualProviderKey(proof.id)+":allowed";
        if (sessionStorage.getItem(key)==="1") return;
        await waitAndClick(()=>{
            if (location.href!==request.href || sessionStorage.getItem(key)==="1" ||
                    anyFlowForConsent(proof)?.flow.consentReady!==proof.nonce) return null;
            const allow=basicAnyApproval(proof.user);
            if (allow) sessionStorage.setItem(key,"1");
            return allow;
        },5000);
    }

    function returnAnyManualTab(id,target) {
        const {pathname,search}=location;
        if (target==="/dashboard" ? anyDashboardPath(pathname) : /^\/profile\/?$/.test(pathname)) return false;
        if (!/^\/(?:profile\/?|console\/?|dashboard(?:\/overview)?\/?)?$/.test(pathname)) return false;
        const query=new URLSearchParams(search);
        if (query.has("code") || query.has("error") || !anyManualProviderStarted(id)) return false;
        const key=anyManualProviderKey(id)+":return";
        if (sessionStorage.getItem(key)==="1") return false;
        sessionStorage.setItem(key,"1");
        location.replace(anyManualPath(target,id));
        return true;
    }

    async function anyManagedProvider(api,flow,kind) {
        const key=anyManualProviderKey(flow.id);
        try {
            if (sessionStorage.getItem(key)==="1") return "login_started";
            return await navigator.locks.request("ldh-any-provider:"+flow.id,{ifAvailable:true},lock=>{
                if (!lock) return "loading";
                const live=anyFlowForConsent({...flow,kind}), claim="ldh_any_provider_claim_v1:"+kind;
                if (!live) return "login_interaction_required";
                if (live.flow.consentReady || localStorage.getItem(claim)===flow.id) return "login_started";
                return api.beginLogin(window,()=>{
                    if (kind!=="daily" && !holdAnyManualHandoff(ANY.TTL)) return false;
                    localStorage.setItem(claim,flow.id);
                    sessionStorage.setItem(key,"1");
                    try { forwardAnyPanelLogin(flow,kind); } catch (_) {}
                    return true;
                });
            });
        } catch (_) { return "login_interaction_required"; }
    }

    function openAnyDashboardTab(user) {
        if (!user || user!==currentLdUser() || anyManualBlocked(user) || anyTrustDeferred()) return false;
        const id=anyTabId(), route=anyManualPath("/dashboard",id);
        gmSet(ANY_DAILY.dashboard,{id,user,day:todayStr(),at:Date.now()});
        if (gmGet(ANY_DAILY.dashboard,null)?.id!==id) return false;
        try { GM_openInTab(route,{active:true,insert:true,setParent:true}); }
        catch (_) { window.open(route,"_blank","noopener"); }
        return true;
    }

    async function anyDashboardLogin(flow) {
        const api=anyPageReader();
        while (gmGet(ANY_DAILY.dashboard,null)?.id===flow.id && currentLdUser()===flow.user &&
               todayStr()===flow.day && Date.now()-flow.at<ANY.TTL && !anyManualBlocked(flow.user)) {
            const started=anyManualProviderStarted(flow.id);
            if (!started && Date.now()-flow.at>=ANY_DAILY.dashboardStartTtl) return;
            const state=api.inspect(window).state;
            if (["needs_verification","account_banned","wrong_site"].includes(state)) return;
            if (state==="needs_login") {
                if (!started && !["loading","login_started"].includes(await anyManagedProvider(api,flow,"dashboard"))) return;
            } else if (started && (anyDashboardPath(location.pathname) || returnAnyManualTab(flow.id,"/dashboard"))) return;
            await new Promise(resolve=>setTimeout(resolve,300));
        }
    }

    function anyOwnsFlow(flow) {
        return !!flow && /^[a-f0-9]{32}$/.test(flow.id) &&
            gmGet(ANY_DAILY.flow,null)?.id === flow.id && currentLdUser() === flow.user &&
            flow.day === todayStr() && Date.now() - flow.at < (flow.balanceOnly===true ? ANY_DAILY.balanceTtl : ANY_DAILY.ttl);
    }

    async function anyProfileTab(id) {
        const flow=gmGet(ANY_DAILY.flow,null);
        if (!id || id !== flow?.id || !anyOwnsFlow(flow) || window.top !== window) return;
        const api=anyPageReader();
        const fail=state=>{ if (anyOwnsFlow(flow)) gmSet(ANY_DAILY.result,{id,user:flow.user,day:flow.day,state}); };
        const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        if (flow.balanceOnly===true) {
            if (!anyBalanceUid(flow.uid)) { fail("identity_unconfirmed"); return; }
            let waitingForLogin=false;
            while (anyOwnsFlow(flow) && Date.now()<flow.at+ANY_DAILY.balanceTtl-1500) {
                const excluded=anyManualBlocked(flow.user);
                if (excluded) { fail(excluded); return; }
                const view=api.profileBalance(window,flow.uid);
                if (view.state==="balance_ready") {
                    if (anyOwnsFlow(flow)) gmSet(ANY_DAILY.result,{id,user:flow.user,day:flow.day,
                        state:view.state,uid:view.uid,balance:view.balance,observed_at:new Date().toISOString()});
                    return;
                }
                if (view.state==="login_interaction_required") {
                    waitingForLogin=true;
                    const outcome=await anyManagedProvider(api,flow,"balance");
                    if (outcome==="ambiguous" || outcome==="login_interaction_required") { fail("login_interaction_required"); return; }
                    if (outcome!=="loading" && outcome!=="login_started") { fail(outcome); return; }
                } else if (view.state!=="loading") { fail(view.state); return; }
                else if (returnAnyManualTab(id,"/profile")) return;
                if (!waitingForLogin && !anyManualProviderStarted(id) && Date.now()-flow.at>=13500) break;
                await wait(300);
            }
            fail(waitingForLogin || anyManualProviderStarted(id) ? "login_interaction_required" : "page_not_ready");
            return;
        }
        const marker=(field,write)=> {
            const key=ANY_DAILY.session+":"+id+":"+field;
            if (write) sessionStorage.setItem(key,"1");
            return sessionStorage.getItem(key)==="1";
        };
        const stopAt=Math.min(flow.at+ANY_DAILY.ttl-52000,Date.now()+55000);
        while (anyOwnsFlow(flow) && Date.now()<stopAt) {
            const view=api.inspect(window);
            if (view.state==="needs_verification" || view.state==="account_banned") { fail(view.state); return; }
            if (view.state==="needs_login" && !marker("login")) {
                // Keep this across OAuth redirects; do not submit a second login.
                marker("login",true);
                const outcome=await anyManagedProvider(api,flow,"daily");
                if (outcome==="loading") sessionStorage.removeItem(ANY_DAILY.session+":"+id+":login");
                else if (outcome!=="login_started") { fail(outcome); return; }
            } else if (view.state==="wrong_page" && returnAnyManualTab(id,"/profile")) {
                return;
            } else if (view.state==="wrong_page" && !marker("return") &&
                       ["/dashboard/overview","/console"].includes(location.pathname)) {
                marker("return",true);
                location.replace(ANY.HOST+"/profile?ar_task=ldh#ldh_any_flow="+id);
                return;
            } else if (["ready","already_signed","ambiguous"].includes(view.state)) {
                const checked=await api.run(window,!flow.observeOnly,{expectedUid:flow.uid,waitMs:2000});
                if (!anyOwnsFlow(flow)) return;
                if (!["signed_ok","already_signed"].includes(checked.state)) { fail(checked.state); return; }
                const snapshot=await api.collect(window,checked.uid);
                if (!anyOwnsFlow(flow)) return;
                const a=snapshot?.account;
                if (a?.uid!==checked.uid || a.checkin?.date!==flow.day || a.checkin.checked!==true ||
                    !Number.isFinite(a.balance) || !Number.isFinite(a.used) ||
                    !snapshot.keys?.complete || !Number.isInteger(snapshot.usage?.count) ||
                    !Number.isFinite(snapshot.usage?.cost) || !Number.isFinite(snapshot.available)) {
                    fail("incomplete_snapshot"); return;
                }
                const {account,keys,usage,reserved,available}=snapshot;
                gmSet(ANY_DAILY.result,{id,user:flow.user,day:flow.day,state:checked.state,uid:a.uid,
                    observed_at:snapshot.fetched_at,snapshot:{account,keys,usage,reserved,available}});
                return;
            }
            await wait(550);
        }
        fail(marker("login")?"login_interaction_required":"page_not_ready");
    }

    async function openAnyDailyTab(user,status,{balanceOnly=false}={}) {
        if (balanceOnly && !anyBalanceUid(status?.uid)) return {state:"identity_unconfirmed"};
        if (balanceOnly && (user!==currentLdUser() || status.day!==todayStr())) return null;
        if (balanceOnly) {
            const excluded=anyManualBlocked(user) || (anyTrustDeferred() ? "excluded" : "");
            if (excluded) return {state:excluded};
        }
        const old=gmGet(ANY_DAILY.flow,null);
        if (anyOwnsFlow(old)) return null;
        const id=anyTabId();
        const flow={id,user,day:status.day,uid:status.uid,observeOnly:status.state==="observe_only",at:Date.now()};
        if (balanceOnly) flow.balanceOnly=true;
        gmSet(ANY_DAILY.flow,flow);
        let handle;
        try {
            const route=balanceOnly ? anyManualPath("/profile",id) : ANY.HOST+"/profile?ar_task=ldh#ldh_any_flow="+id;
            handle=GM_openInTab(route,{active:false,insert:true,setParent:true});
            return await new Promise(resolve=>{
                let done=false, off=()=>{}, timer, interval;
                const finish=result=>{
                    if (done) return;
                    done=true; clearTimeout(timer); clearInterval(interval); off(); resolve(result);
                };
                const check=()=>{
                    const value=gmGet(ANY_DAILY.result,null);
                    if (value?.id===id && value.user===user && value.day===flow.day) finish(value);
                    else if (!anyOwnsFlow(flow) || handle?.closed) finish(null);
                };
                off=watchSharedFlow(ANY_DAILY.result,check);
                interval=setInterval(check,1100);
                timer=setTimeout(()=>finish(null),balanceOnly ? ANY_DAILY.balanceTtl : ANY_DAILY.ttl);
                check();
            });
        } finally {
            if (gmGet(ANY_DAILY.flow,null)?.id===id) gmDel(ANY_DAILY.flow);
            if (gmGet(ANY_DAILY.result,null)?.id===id) gmDel(ANY_DAILY.result);
            try { handle?.close(); } catch (_) {}
        }
    }

    // AnyRouter 页面。
    if (location.hostname === "anyrouter.top") {
        const marker=sessionStorage.getItem(ANY_DAILY.session);
        if (marker) {
            const dashboard=gmGet(ANY_DAILY.dashboard,null);
            if (dashboard?.id===marker) anyDashboardLogin(dashboard).catch(()=>{});
            else if (marker!=="01" && marker!=="dashboard-view") anyProfileTab(marker).catch(()=>{});
            return;
        }
        const LD_U = currentLdUser();
        try { anyInitTokenTools(); } catch (_) { console.warn("[LDH] 令牌工具初始化失败"); }

        (function watchAnyBan() {
            let finished = false;
            function scan() {
                if (finished) return;
                const alerts = Array.prototype.slice.call(document.querySelectorAll('[role="alert"]'));
                const hit = alerts.find(function (el) { return String(el.textContent || "").replace(/\s+/g, "").indexOf("用户已被封禁") >= 0; });
                if (!hit) return;
                finished = true;
                try { ob.disconnect(); } catch (_) {}
                clearTimeout(timer);
                saveAnyBan(LD_U, (hit.textContent || "用户已被封禁").trim());
                console.error("[LDH] AnyRouter 用户已被封禁");
            }
            const ob = new MutationObserver(scan);
            try { ob.observe(document.documentElement, { childList: true, subtree: true, characterData: true }); } catch (_) {}
            const timer = setTimeout(function () { finished = true; try { ob.disconnect(); } catch (_) {} }, 60000);
            scan();
        })();

        const f = anyGetFlow();
        if (f) {
            (function () {
                const timer = setInterval(function () {
                    const cur = anyGetFlow();
                    if (!cur) { clearInterval(timer); return; }
                    if (cur.step === "callback" && location.pathname.indexOf("/console") === 0 && getStoredUser()) { gmDel(ANY.FLOW); clearInterval(timer); }
                }, 300);
                setTimeout(function () { clearInterval(timer); }, ANY.TTL);
            })();
            (async function () {
                if (location.pathname === "/oauth/linuxdo") { gmSet(ANY.FLOW, JSON.stringify({ step: "callback", ts: Date.now() })); return; }
                if (await siteLoggedIn()) {
                    gmDel(ANY.FLOW); clearAnyBan(LD_U);
                    if (location.pathname.indexOf("/console") !== 0) location.replace(ANY.HOST + "/console");
                    return;
                }
                if (getNoOauth(LD_U)) { console.warn("[LDH] 无 OAuth 权限，跳过 AnyRouter 自动登录"); gmDel(ANY.FLOW); return; }
                if (getAnyBan(LD_U)) { console.warn("[LDH] AnyRouter 已封禁，跳过自动登录"); gmDel(ANY.FLOW); return; }
                gmSet(ANY.FLOW, JSON.stringify({ step: "authorizing", ts: Date.now() }));
                await anyStartOAuth();
            })();
        } else if (anyIsEntryPath() || anyIsConsolePath()) {
            anyWatchLoginEntry(LD_U);
        }
        return;
    }


    // LDH_ANY_TOKEN_119_20260920 BEGIN
    function anyTokenAmountBody(text, perUnit) {
        const value = String(text || "").trim();
        if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || value.length > 30) throw new Error("请输入大于 0 的数字额度");
        const parts = value.split(".");
        const whole = (parts[0] || "0").replace(/^0+(?=\d)/, "");
        const fraction = (parts[1] || "").replace(/0+$/, "");
        const name = whole + (fraction ? "." + fraction : "");
        if (!Number.isSafeInteger(perUnit) || perUnit <= 0) throw new Error("无法读取额度换算比例，请刷新页面");
        const denominator = 10n ** BigInt(fraction.length);
        const units = BigInt(whole + fraction) * BigInt(perUnit);
        if (units <= 0n || units % denominator !== 0n || units / denominator > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw new Error("额度过大或小数精度过高，请调整数字");
        }
        return { name: name, remain_quota: Number(units / denominator), expired_time: -1,
            unlimited_quota: false, model_limits_enabled: false, model_limits: "", allow_ips: "", group: "" };
    }

    function anyTokenNewRows(rows, before, spec) {
        const known = new Set(before.map(String));
        return rows.filter(function (row) {
            return row && row.id != null && !known.has(String(row.id)) && String(row.name || "") === String(spec.name || "");
        });
    }

    function anyTokenBalance(quota, rows, perUnit) {
        function units(value) {
            if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === "" || !Number.isSafeInteger(Number(value))) {
                throw new Error("余额数据不完整，请刷新余额重试");
            }
            return Number(value);
        }
        if (!Number.isSafeInteger(perUnit) || perUnit <= 0 || !Array.isArray(rows)) throw new Error("无法读取余额换算比例或令牌列表");
        const current = units(quota);
        let allocated = 0, included = 0;
        rows.forEach(function (row) {
            if (!row || typeof row !== "object") throw new Error("令牌余额数据不完整");
            if (row.unlimited_quota === true || row.unlimited_quota === 1 || row.unlimited_quota === "true" || row.unlimited_quota === "1") return;
            const remaining = units(row.remain_quota);
            if (remaining <= 0) return;
            allocated += remaining; included++;
            if (!Number.isSafeInteger(allocated)) throw new Error("令牌额度合计超出精确计算范围");
        });
        const available = current - allocated;
        if (!Number.isSafeInteger(available)) throw new Error("实际可用余额超出精确计算范围");
        return { current: current, allocated: allocated, available: available, perUnit: perUnit, included: included, total: rows.length };
    }

    function anyTokenMoney(units, perUnit) {
        return "$" + (units / perUnit).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.max(6, Math.min(12, Math.ceil(Math.log10(perUnit)))) });
    }

    function anyInitTokenTools() {
        const pageWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
        if (pageWindow.__ldhAnyToken119) return;
        pageWindow.__ldhAnyToken119 = true;
        const ENDPOINT = "https://any.909724.xyz/api/import-token";
        const REMOVE_ENDPOINT = "https://any.909724.xyz/api/remove-token";
        const KEY = "ldh_any_import_key";
        const PENDING = "ldh_any_import_pending:";
        const JOURNAL = "ldh_any_create_pending:";
        const NOTICE = "ldh_any_token_notice:";
        const DELETIONS = "ldh_any_delete_pending:";
        const rawFetch = pageWindow.fetch.bind(pageWindow);
        let box = null, busy = false, pumping = false, removing = false, reconciling = false, lastAccount = "", mountScheduled = false;
        let message = "新建令牌成功后会自动导入查询网站", tone = "info";
        let balance = { account: "", value: null, at: 0, error: "" }, balanceJob = null, balanceDirty = true, balanceTimer = null;
        function account() { const u = getStoredUser(); return u && u.id ? String(u.id) : ""; }
        function onTokenPage() { return /^\/console\/token\/?$/.test(location.pathname); }
        function read(store, key, fallback) { try { return JSON.parse(store.getItem(key) || "null") || fallback; } catch (_) { return fallback; } }
        function records(store, prefix, who) {
            const result = [];
            for (let i = 0; i < store.length; i++) {
                const key = store.key(i);
                if (!key || key.indexOf(prefix + who + ":") !== 0) continue;
                const value = read(store, key, null);
                if (value && value.account === who) result.push({ key: key, value: value });
            }
            return result;
        }
        function pending(who) { return records(localStorage, PENDING, who); }
        function journals(who) { return records(sessionStorage, JOURNAL, who); }
        function deletions(who) { return records(localStorage, DELETIONS, who); }
        function deleting(who, id) { return deletions(who).some(function (item) { return item.value.id === id; }); }
        function say(text, kind) {
            message = text; tone = kind || "info";
            const who = account();
            if (who) sessionStorage.setItem(NOTICE + who, JSON.stringify({ text: text, tone: tone, at: Date.now() }));
            paint();
        }
        function paint() {
            if (!box || !box.isConnected) return;
            const count = pending(account()).length + journals(account()).length + deletions(account()).length;
            box.querySelector('[data-part="status"]').textContent = message + (count ? "（待同步 " + count + " 项）" : "");
            box.querySelector('[data-part="status"]').style.color = tone === "error" ? "var(--semi-color-danger, #c93535)" : "var(--semi-color-text-1, #4b5563)";
            box.querySelector('[data-part="create"]').disabled = busy || journals(account()).length > 0;
            box.querySelector('[data-part="retry"]').hidden = !count;
            box.querySelector('[data-part="retry"]').disabled = pumping || removing || reconciling;
            paintBalance();
        }
        function paintBalance() {
            if (!box || !box.isConnected) return;
            const main = box.querySelector('[data-part="available"]'), detail = box.querySelector('[data-part="balance-detail"]');
            if (!main || !detail) return;
            const sameAccount = balance.account === account(), value = sameAccount && balance.value;
            const title = value ? "实际可用余额：" + anyTokenMoney(value.available, value.perUnit) : sameAccount && balance.error ? "实际可用余额：暂时无法读取" : "实际可用余额：读取中…";
            const text = value ? "当前余额 " + anyTokenMoney(value.current, value.perUnit) + " − 已有令牌剩余额度 " + anyTokenMoney(value.allocated, value.perUnit) + "（负数和无限额度不计入）" : sameAccount && balance.error ? balance.error : "正在读取账户余额及全部令牌";
            if (main.textContent !== title) main.textContent = title;
            if (detail.textContent !== text) detail.textContent = text;
            main.style.color = value && value.available < 0 ? "var(--semi-color-danger,#c93535)" : "var(--semi-color-text-0,#1f2937)";
            box.querySelector('[data-part="refresh-balance"]').disabled = !!balanceJob;
        }
        async function refreshBalance(force) {
            const who = account();
            if (!who || !onTokenPage()) return null;
            if (balanceJob) { if (force) balanceDirty = true; return balanceJob; }
            if (!force && !balanceDirty && balance.account === who && Date.now() - balance.at < 30000) return balance.value;
            balanceDirty = false;
            balance = { account: who, value: null, at: Date.now(), error: "" };
            balanceJob = (async function () {
                try {
                    let perUnit = Number(read(localStorage, "status", {}).quota_per_unit);
                    if (!Number.isSafeInteger(perUnit) || perUnit <= 0) perUnit = Number((await api("/api/status", who)).quota_per_unit);
                    const values = await Promise.all([api("/api/user/self", who), listTokens(who)]);
                    if (account() !== who) return null;
                    const value = anyTokenBalance(values[0] && values[0].quota, values[1], perUnit);
                    balance = { account: who, value: value, at: Date.now(), error: "" };
                    return value;
                } catch (_) {
                    if (account() === who) balance = { account: who, value: null, at: Date.now(), error: "请点“刷新余额”重试；未读取完整数据时不估算可用余额。" };
                    return null;
                } finally {
                    balanceJob = null;
                    paintBalance();
                    if (balanceDirty) queueBalanceRefresh();
                }
            })();
            paintBalance();
            return balanceJob;
        }
        function queueBalanceRefresh() {
            balanceDirty = true;
            if (!box || !box.isConnected || !onTokenPage()) return;
            if (balanceTimer) clearTimeout(balanceTimer);
            balanceTimer = setTimeout(function () { balanceTimer = null; refreshBalance(true); }, 200);
        }
        function isCreate(method, url) {
            try { const u = new URL(url, location.href); return String(method || "GET").toUpperCase() === "POST" && u.origin === location.origin && /^\/api\/token\/?$/.test(u.pathname); }
            catch (_) { return false; }
        }
        function deleteId(method, url) {
            try {
                const u = new URL(url, location.href), match = u.pathname.match(/^\/api\/token\/([1-9]\d*)\/?$/);
                return String(method || "GET").toUpperCase() === "DELETE" && u.origin === location.origin && match ? match[1] : "";
            } catch (_) { return ""; }
        }
        function balanceMutation(method, url) {
            try {
                const u = new URL(url, location.href);
                return /^(POST|PUT|PATCH|DELETE)$/.test(String(method || "GET").toUpperCase()) && u.origin === location.origin && /^\/api\/token(?:\/[1-9]\d*)?\/?$/.test(u.pathname);
            } catch (_) { return false; }
        }
        function fullToken(row) {
            const key = row && row.key;
            if (typeof key !== "string") throw new Error("无法读取完整令牌，请刷新后重试");
            const token = key.indexOf("sk-") === 0 ? key : "sk-" + key;
            if (!/^sk-[A-Za-z0-9_-]{20,256}$/.test(token)) throw new Error("无法读取完整令牌，请刷新后重试");
            return token;
        }
        async function fingerprint(row) {
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fullToken(row)));
            return Array.from(new Uint8Array(digest), function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");
        }
        function bodySpec(body) {
            try { const value = typeof body === "string" ? JSON.parse(body) : null; return value && typeof value.name === "string" ? value : null; }
            catch (_) { return null; }
        }
        async function api(path, who, options) {
            if (!who || account() !== who) throw new Error("登录账号已变化，请回到原账号重试同步");
            const controller = new AbortController(), timer = setTimeout(function () { controller.abort(); }, 12000);
            try {
                const response = await rawFetch(path, Object.assign({}, options || {}, { credentials: "same-origin", cache: "no-store", signal: controller.signal,
                    headers: Object.assign({ "New-Api-User": who }, (options || {}).headers || {}) }));
                const data = await response.json();
                if (!response.ok || !data || data.success !== true) throw new Error("AnyRouter 请求未成功，请稍后重试同步");
                return data.data;
            } finally { clearTimeout(timer); }
        }
        async function listTokens(who) {
            let rows = [], seen = new Set();
            for (let p = 0; p < 100; p++) {
                const value = await api("/api/token/?p=" + p + "&size=100", who);
                const data = Array.isArray(value) ? value : value && value.items;
                if (!Array.isArray(data)) throw new Error("令牌列表格式变化，请稍后重试同步");
                if (!data.length) {
                    if (value.total && rows.length < Number(value.total)) throw new Error("令牌列表尚未读取完整，请刷新余额重试");
                    return rows;
                }
                const fresh = data.filter(function (item) { return item.id != null && !seen.has(String(item.id)); });
                if (!fresh.length) throw new Error("令牌分页读取异常，请刷新后重试");
                fresh.forEach(function (item) { seen.add(String(item.id)); rows.push(item); });
                if (data.length < 100 && (!value.total || rows.length >= value.total)) return rows;
            }
            throw new Error("令牌数量超出单次同步范围");
        }
        async function begin(spec) {
            const who = account();
            if (!who || !spec) return null;
            const rows = await listTokens(who);
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
            const op = { account: who, before: rows.map(function (r) { return String(r.id); }), spec: { name: spec.name }, at: Date.now(), state: "prepared" };
            const key = JOURNAL + who + ":" + id;
            sessionStorage.setItem(key, JSON.stringify(op));
            return { key: key, value: op };
        }
        function markSent(op) {
            if (!op) return;
            op.value.state = "sent";
            sessionStorage.setItem(op.key, JSON.stringify(op.value));
            paint();
        }
        function forget(op) { if (op) sessionStorage.removeItem(op.key); paint(); }
        async function discover(op) {
            const data = op.value;
            const rows = await listTokens(data.account);
            const fresh = anyTokenNewRows(rows, data.before, data.spec);
            if (!fresh.length) return false;
            fresh.forEach(function (row) {
                const key = PENDING + data.account + ":" + row.id;
                if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ account: data.account, id: String(row.id), name: String(row.name || ""), attempts: 0, next: 0 }));
            });
            if (op.copyRequested) {
                op.copyRequested = false;
                if (fresh.length === 1) {
                    try { await inviteCopy(fullToken(fresh[0])); op.copyNotice = "令牌已复制到剪贴板"; }
                    catch (_) { op.copyNotice = "自动复制未完成，请使用列表中的复制按钮"; }
                } else { op.copyNotice = "存在多个同名新令牌，请在列表选择需要复制的令牌"; }
                say(op.copyNotice + "；正在导入查询网站…");
            }
            forget(op);
            return true;
        }
        async function finish(op, response) {
            queueBalanceRefresh();
            if (!op) return;
            if (response && response.success === false) { forget(op); say("AnyRouter 未创建成功，请检查原页面的提示", "error"); return; }
            op.value.state = response && response.success === true ? "confirmed" : "uncertain";
            sessionStorage.setItem(op.key, JSON.stringify(op.value));
            say("正在识别新令牌并导入查询网站…");
            try {
                let found = false;
                for (let n = 0; n < 3 && !found; n++) {
                    if (n) await new Promise(function (resolve) { setTimeout(resolve, n * 600); });
                    found = await discover(op);
                }
                if (!found) { say("尚未确认新令牌，请点“重试同步”核对；不会重复创建", "error"); return; }
                await pump();
                if (op.copyNotice) say(message + "；" + op.copyNotice, tone);
            } catch (_) { say("创建结果待同步，请点“重试同步”；不会重复创建", "error"); }
        }
        function websiteRequest(url, payload, accept) {
            return new Promise(function (resolve, reject) {
                const secret = String(gmGet(KEY, "") || "").trim();
                if (!secret) { reject(new Error("请先在油猴菜单设置查询网站同步密钥")); return; }
                let done = false;
                const timer = setTimeout(function () { end(new Error("网站同步超时，请稍后重试")); }, 15000);
                function end(error, data) { if (done) return; done = true; clearTimeout(timer); error ? reject(error) : resolve(data); }
                try {
                    GM_xmlhttpRequest({ method: "POST", url: url, anonymous: true, timeout: 12000,
                        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + secret },
                        data: JSON.stringify(payload),
                        onload: function (response) {
                            let data; try { data = JSON.parse(response.responseText); } catch (_) {}
                            if (data && data.error === "token_deleted") { const error = new Error("令牌已删除，已停止自动导入"); error.code = "token_deleted"; end(error); }
                            else if (response.status >= 200 && response.status < 300 && data && data.ok === true && accept(data)) end(null, data);
                            else end(new Error(response.status === 401 ? "网站同步密钥无效，请在油猴菜单更新" : "网站暂未确认同步，请稍后重试"));
                        },
                        onerror: function () { end(new Error("无法连接查询网站，请稍后重试")); },
                        ontimeout: function () { end(new Error("网站同步超时，请稍后重试")); }
                    });
                } catch (_) { end(new Error("无法发起同步，请检查油猴的跨域授权")); }
            });
        }
        function sendImport(token, note) {
            return websiteRequest(ENDPOINT, { token: token, note: note.replace(/[\x00-\x1f]/g, " ").slice(0, 128) }, function (data) { return data.added + data.duplicate === 1; });
        }
        function sendRemoval(fp) {
            return websiteRequest(REMOVE_ENDPOINT, { fingerprints: [fp] }, function (data) { return Number.isInteger(data.removed) && data.removed >= 0 && Number.isInteger(data.missing) && data.missing >= 0; });
        }
        async function tokenRecord(who, id) {
            const data = await api("/api/token/" + encodeURIComponent(id), who);
            if (data && String(data.id) === id && typeof data.key === "string" && !data.key.includes("*")) return data;
            return (await listTokens(who)).find(function (row) { return String(row.id) === id; });
        }
        async function beginDelete(id) {
            const who = account();
            if (!who || !id) return null;
            const row = await tokenRecord(who, id);
            if (!row || String(row.id) !== id) throw new Error("未读取到待删除令牌");
            const op = { key: DELETIONS + who + ":" + id + ":" + Date.now().toString(36) + Math.random().toString(36).slice(2),
                value: { account: who, id: id, fp: await fingerprint(row), name: String(row.name || ""), state: "prepared", at: Date.now(), attempts: 0, next: 0 } };
            localStorage.setItem(op.key, JSON.stringify(op.value));
            return op;
        }
        function forgetDelete(op) { if (op) localStorage.removeItem(op.key); paint(); }
        function markDeleteSent(op) {
            if (!op) return;
            op.value.state = "sent"; op.value.at = Date.now();
            localStorage.setItem(op.key, JSON.stringify(op.value)); paint();
        }
        async function finishDelete(op, response) {
            queueBalanceRefresh();
            if (!op) return;
            if (response && response.success === false) { forgetDelete(op); say("AnyRouter 删除未成功，网站白名单已保留", "error"); return; }
            op.value.state = response && response.success === true ? "verify" : "uncertain";
            localStorage.setItem(op.key, JSON.stringify(op.value));
            await pumpDeletes(true);
        }
        async function pumpDeletes(force) {
            if (removing || !account()) return;
            removing = true; paint();
            const who = account();
            let removed = 0, missing = 0, finished = 0, error = "";
            try {
                const entries = deletions(who).filter(function (item) {
                    const value = item.value;
                    return value.state !== "prepared" && (value.state !== "sent" || Date.now() - value.at > 30000) && (force || (value.attempts < 3 && value.next <= Date.now()));
                });
                if (!entries.length) return;
                let existing = null, verificationFailed = false;
                if (entries.some(function (item) { return item.value.state !== "confirmed"; })) {
                    try { existing = new Set((await listTokens(who)).map(function (row) { return String(row.id); })); }
                    catch (_) { verificationFailed = true; }
                }
                for (const item of entries) {
                    const record = item.value;
                    if (account() !== who) break;
                    try {
                        if (record.state !== "confirmed") {
                            if (verificationFailed) throw new Error("暂时无法确认 AnyRouter 删除结果，白名单已保留");
                            if (existing.has(record.id)) throw new Error("AnyRouter 中仍有待删除令牌，白名单已保留");
                            record.state = "confirmed";
                            localStorage.setItem(item.key, JSON.stringify(record));
                        }
                        localStorage.removeItem(PENDING + who + ":" + record.id);
                        const result = await sendRemoval(record.fp);
                        removed += result.removed; missing += result.missing; finished++;
                        localStorage.removeItem(item.key);
                    } catch (e) {
                        record.attempts = (record.attempts || 0) + 1;
                        record.next = Date.now() + (record.attempts === 1 ? 15000 : 60000);
                        localStorage.setItem(item.key, JSON.stringify(record));
                        error = e && e.message || "网站删除同步暂未完成";
                    }
                }
            } finally {
                removing = false;
                if (error) say(error + "；请点“重试同步”", "error");
                else if (finished) say("已同步删除网站白名单 " + removed + " 项" + (missing ? "；另有 " + missing + " 项原本不在白名单中" : ""), "success");
                paint();
            }
        }
        async function pump(force) {
            if (pumping || !account()) return;
            pumping = true; paint();
            let successes = 0, error = "";
            const who = account();
            try {
                const entries = pending(who);
                for (const item of entries) {
                    const record = item.value;
                    if (!localStorage.getItem(item.key) || deleting(who, record.id)) continue;
                    if (!force && (record.attempts >= 3 || record.next > Date.now())) continue;
                    if (account() !== who) break;
                    try {
                        const row = await tokenRecord(who, record.id);
                        if (!row || String(row.name || "") !== record.name || typeof row.key !== "string") throw new Error("令牌已删除或改名，请先核对原账号的令牌");
                        const token = fullToken(row);
                        if (!localStorage.getItem(item.key) || deleting(who, record.id)) continue;
                        await sendImport(token, record.name);
                        localStorage.removeItem(item.key); successes++;
                    } catch (e) {
                        if (e && e.code === "token_deleted" || !localStorage.getItem(item.key)) { localStorage.removeItem(item.key); continue; }
                        record.attempts = (record.attempts || 0) + 1;
                        record.next = Date.now() + (record.attempts === 1 ? 15000 : 60000);
                        localStorage.setItem(item.key, JSON.stringify(record));
                        error = e && e.message || "导入暂未完成，请重试";
                    }
                }
            } finally {
                pumping = false;
                if (error) say("令牌已创建；" + error + "。重试同步不会重复生成", "error");
                else if (successes) say("已自动导入 " + successes + " 个令牌，可在查询网站查询额度", "success");
                paint();
            }
        }
        async function retry(force) {
            if (reconciling) return;
            reconciling = true; paint();
            try {
                for (const op of journals(account())) {
                    if (op.value.state === "prepared") { forget(op); continue; }
                    if (!(await discover(op))) say("未找到可确认的新令牌，请先核对原页面；不会自动再次创建", "error");
                }
                await pump(force);
                await pumpDeletes(force);
            } catch (_) { say("暂时无法同步令牌，请确认登录状态后重试", "error"); }
            finally { reconciling = false; paint(); }
        }
        async function quickCreate() {
            if (busy) return;
            let spec;
            try {
                if (!String(gmGet(KEY, "") || "").trim()) throw new Error("请先在油猴菜单设置查询网站同步密钥");
                const status = read(localStorage, "status", {});
                spec = anyTokenAmountBody(box.querySelector("input").value, Number(status.quota_per_unit));
                if (journals(account()).length) throw new Error("上次创建结果待确认，请先点“重试同步”");
            } catch (e) { say(e.message, "error"); return; }
            busy = true; paint();
            let op = null, sent = false, created = false;
            try {
                say("正在创建名称和额度均为 " + spec.name + " 的令牌…");
                op = await begin(spec);
                if (!op) throw new Error("请先登录 AnyRouter");
                op.copyRequested = true;
                if (account() !== op.value.account) throw new Error("登录账号已变化");
                markSent(op); sent = true;
                let body;
                const controller = new AbortController(), timer = setTimeout(function () { controller.abort(); }, 15000);
                try {
                    const response = await rawFetch("/api/token/", { method: "POST", credentials: "same-origin", signal: controller.signal,
                        headers: { "Content-Type": "application/json", "New-Api-User": op.value.account }, body: JSON.stringify(spec) });
                    body = await response.json();
                    created = response.ok && body && body.success === true;
                    if (body && body.success === false) { forget(op); say("创建失败：" + String(body.message || "请检查额度和账号状态").replace(/sk-[A-Za-z0-9_-]+/g, "[令牌]").slice(0, 160), "error"); return; }
                } finally { clearTimeout(timer); }
                await finish(op, body);
            } catch (_) {
                if (op && sent) await finish(op, null);
                else { forget(op); say("创建前检查失败，请确认登录和网络后重试", "error"); }
            } finally {
                busy = false; paint();
                if (created) { busy = true; paint(); setTimeout(function () { if (onTokenPage()) location.reload(); else { busy = false; paint(); } }, 900); }
            }
        }
        function observeRequests() {
            const xhr = pageWindow.XMLHttpRequest && pageWindow.XMLHttpRequest.prototype;
            if (xhr) {
                const originalOpen = xhr.open, originalSend = xhr.send, originalAbort = xhr.abort;
                const requests = new WeakMap();
                xhr.open = function (method, url, async) {
                    const previous = requests.get(this); if (previous) previous.cancelled = true;
                    const result = originalOpen.apply(this, arguments);
                    requests.set(this, { create: async !== false && isCreate(method, url), deleteId: async !== false ? deleteId(method, url) : "", balance: balanceMutation(method, url), cancelled: false });
                    return result;
                };
                xhr.abort = function () {
                    const record = requests.get(this); if (record) { record.cancelled = true; if (!record.sent) { if (record.deleteId) forgetDelete(record.op); else forget(record.op); } }
                    return originalAbort.apply(this, arguments);
                };
                xhr.send = function (body) {
                    const record = requests.get(this), spec = bodySpec(body), self = this, args = arguments;
                    if (record && record.balance) self.addEventListener("loadend", queueBalanceRefresh, { once: true });
                    if (!record || !(record.deleteId || record.create && spec) || !account()) return originalSend.apply(this, args);
                    (async function () {
                        const done = record.deleteId ? finishDelete : finish;
                        try { record.op = record.deleteId ? await beginDelete(record.deleteId) : await begin(spec); }
                        catch (_) { say("暂时无法读取操作前的令牌，本次请核对网站白名单", "error"); }
                        if (record.cancelled || self.readyState !== 1) { if (record.deleteId) forgetDelete(record.op); else forget(record.op); return; }
                        self.addEventListener("loadend", function completed() {
                            self.removeEventListener("loadend", completed);
                            let response;
                            try { response = self.responseType === "json" ? self.response : JSON.parse(self.responseText); } catch (_) {}
                            done(record.op, response).catch(function () { say("令牌同步暂未完成，请重试同步", "error"); });
                        });
                        if (record.deleteId) markDeleteSent(record.op); else markSent(record.op); record.sent = true;
                        try { originalSend.apply(self, args); }
                        catch (_) { done(record.op, null).catch(function () {}); }
                    })().catch(function () { say("令牌同步暂未完成，请刷新核对", "error"); });
                };
            }
            pageWindow.fetch = function (input, options) {
                const method = options && options.method || input && input.method || "GET";
                const url = typeof input === "string" || input instanceof URL ? String(input) : input && input.url;
                const deletingId = deleteId(method, url);
                if (!(isCreate(method, url) || deletingId) || !account()) {
                    const request = rawFetch(input, options);
                    if (account() && balanceMutation(method, url)) return request.then(function (response) { queueBalanceRefresh(); return response; });
                    return request;
                }
                return (async function () {
                    let spec = bodySpec(options && options.body), op = null;
                    const done = deletingId ? finishDelete : finish;
                    if (!deletingId && !spec && input && typeof input.clone === "function") { try { spec = bodySpec(await input.clone().text()); } catch (_) {} }
                    if (deletingId || spec) { try { op = deletingId ? await beginDelete(deletingId) : await begin(spec); } catch (_) { say("操作前令牌读取失败，请核对白名单同步结果", "error"); } }
                    const signal = options && options.signal || input && input.signal;
                    if (signal && signal.aborted) { if (deletingId) forgetDelete(op); else forget(op); return rawFetch(input, options); }
                    if (deletingId) markDeleteSent(op); else markSent(op);
                    try {
                        const response = await rawFetch(input, options);
                        response.clone().json().then(function (body) { return done(op, body); }, function () { return done(op, null); }).catch(function () {});
                        return response;
                    } catch (e) { done(op, null).catch(function () {}); throw e; }
                })();
            };
        }
        function mount() {
            mountScheduled = false;
            if (!onTokenPage() || !account()) { if (box) box.remove(); box = null; return; }
            const who = account();
            if (who !== lastAccount) {
                lastAccount = who;
                balance = { account: who, value: null, at: 0, error: "" }; balanceDirty = true;
                const saved = read(sessionStorage, NOTICE + who, null);
                if (saved && Date.now() - saved.at < 180000) { message = saved.text; tone = saved.tone; }
                else { message = "新建令牌成功后会自动导入查询网站"; tone = "info"; }
                retry(false);
            }
            if (box && box.isConnected) return;
            const main = document.querySelector("main.semi-layout-content") || document.querySelector("main");
            if (!main) return;
            box = document.createElement("section"); box.id = "ldh-any-token-tools";
            box.style.cssText = "box-sizing:border-box;width:100%;min-width:0;margin:0 0 12px;padding:14px;border:1px solid var(--semi-color-border,#dbe1ea);border-radius:12px;background:var(--semi-color-bg-1,#fff);color:var(--semi-color-text-0,#1f2937);font-size:13px;";
            box.innerHTML = '<form style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0"><label for="ldh-any-token-amount" style="font-weight:600">快速创建令牌 · 额度（美元）</label><input id="ldh-any-token-amount" inputmode="decimal" type="text" autocomplete="off" placeholder="例如 100" aria-label="令牌额度（美元）" style="box-sizing:border-box;width:145px;max-width:100%;padding:7px 9px;border:1px solid var(--semi-color-border,#ccd3df);border-radius:6px;background:var(--semi-color-bg-2,#fff);color:inherit"><button type="submit" data-part="create" style="padding:7px 12px;border:0;border-radius:6px;background:#3370ff;color:white;cursor:pointer">创建并导入</button><button type="button" data-part="retry" hidden style="padding:6px 10px;border:1px solid #b4bdcc;border-radius:6px;background:transparent;color:inherit;cursor:pointer">重试同步</button><a href="https://any.909724.xyz/" target="_blank" rel="noopener noreferrer" style="color:#3370ff">查询网站</a></form><div style="margin-top:7px;font-size:12px;opacity:.8">名称使用输入的数字；有效期、分组、模型和 IP 限制沿用新建默认值。快速创建后自动复制。原有“添加令牌”也会自动导入；删除成功后同步移除网站白名单。</div><div role="status" aria-live="polite" data-part="status" style="margin-top:7px;overflow-wrap:anywhere"></div>';
            const funds = document.createElement("div");
            funds.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-top:10px;overflow-wrap:anywhere";
            funds.innerHTML = '<strong data-part="available" role="status" aria-live="polite">实际可用余额：读取中…</strong><button type="button" data-part="refresh-balance" style="padding:3px 8px;border:1px solid var(--semi-color-border,#ccd3df);border-radius:5px;background:transparent;color:inherit;cursor:pointer;font-size:12px">刷新余额</button><span data-part="balance-detail" style="flex-basis:100%;font-size:12px;opacity:.8">正在读取账户余额及全部令牌</span>';
            box.querySelector("form").after(funds);
            const style = document.createElement("style");
            style.textContent = '#ldh-any-token-tools input,#ldh-any-token-tools button{scroll-margin-top:76px}#ldh-any-token-tools button:disabled{opacity:.55;cursor:not-allowed!important}@media(max-width:700px){#ldh-any-token-tools label{flex-basis:100%}}';
            box.prepend(style);
            box.querySelector("form").addEventListener("submit", function (event) { event.preventDefault(); quickCreate(); });
            box.querySelector('[data-part="retry"]').addEventListener("click", function () { retry(true); });
            box.querySelector('[data-part="refresh-balance"]').addEventListener("click", function () { refreshBalance(true); });
            main.prepend(box); paint();
            refreshBalance(true);
        }
        function scheduleMount() { if (!mountScheduled) { mountScheduled = true; setTimeout(mount, 120); } }
        // Network observation is restricted to token mutations; existing login helpers stay unchanged.
        observeRequests();
        try { GM_registerMenuCommand("设置查询网站同步密钥", function () {
            const value = prompt("输入查询网站的专用同步密钥（留空不修改）", "");
            if (value && value.trim()) { gmSet(KEY, value.trim()); say("导入密钥已保存在当前浏览器"); retry(true); }
        }); } catch (_) {}
        const observer = new MutationObserver(scheduleMount);
        observer.observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener("popstate", scheduleMount);
        window.addEventListener("online", function () { if (onTokenPage()) retry(false); });
        window.addEventListener("focus", function () { if (onTokenPage()) refreshBalance(false); });
        document.addEventListener("visibilitychange", function () { if (document.visibilityState !== "hidden" && onTokenPage()) refreshBalance(false); });
        setInterval(function () { mount(); if (onTokenPage() && !busy && !reconciling) { pump(false); pumpDeletes(false); if (document.visibilityState !== "hidden") refreshBalance(false); } }, 2000);
        mount();
    }
    // LDH_ANY_TOKEN_119_20260920 END


    // LDH_ANY_ENTRY_20260915: direct login and bounded authorization attempts.
    // LDH_ANY_116_20260915: bookmark/SPA entry, delayed controls and translated notices.
    function anyIsEntryPath() { return isEntryPath() || location.pathname === "/login/"; }
    function anyIsConsolePath() { return /^\/console(?:\/|$)/.test(location.pathname); }
    function anyEntryAttemptAllowed() {
        try {
            const key = "ldh_any_entry_attempts", now = Date.now();
            let record = JSON.parse(sessionStorage.getItem(key) || "null");
            if (!record || now - Number(record.start || 0) >= 60000) record = { start: now, count: 0 };
            if (Number(record.count || 0) >= 3) {
                console.warn("[LDH] AnyRouter 连续授权未成功，暂停自动重试一分钟");
                return false;
            }
            record.count = Number(record.count || 0) + 1;
            sessionStorage.setItem(key, JSON.stringify(record));
        } catch (_) {}
        return true;
    }
    function anyNormalText(value) {
        return String(value || "").normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
    }
    function anyElementVisible(el, allowTransparent) {
        if (!el || !el.getClientRects().length) return false;
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden" && (allowTransparent || style.opacity !== "0");
    }
    function anyFindLoginButton() {
        const nodes = document.querySelectorAll('button, a[role="button"], div[role="button"], input[type="button"], input[type="submit"]');
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            if (!anyElementVisible(el)) continue;
            const text = anyNormalText(el.value || el.textContent || el.getAttribute("aria-label"));
            if (!text || text.length > 120 || !/linux[\s_-]*do/i.test(text)) continue;
            if (/继续|繼續|登录|登陆|登入|授权|授權|continue|log\s*in|sign\s*in|계속|로그인|연결|続行|続ける|ログイン|連携|terus(?:kan)?|lanjut(?:kan)?|log\s*masuk|sambung|தொடர|உள்நுழை/i.test(text)) return el;
        }
        return null;
    }
    function anyIsNotice(dialog) {
        const heading = dialog.querySelector('.semi-modal-title, [id="semi-modal-title"], h1, h2, h3, [role="heading"]');
        const title = anyNormalText(heading ? heading.textContent : normText(dialog).slice(0,150));
        return /系统公告|系統公告|system\s*(?:notice|announcement)|시스템\s*(?:공지(?:사항)?|알림|안내)|システム(?:の)?(?:お知らせ|通知|公告|アナウンス)|(?:notis|pengumuman)\s*sistem|சிஸ்டம்\s*அறிவிப்பு|கணினி\s*அறிவிப்பு/i.test(title);
    }
    function anyNoticeCloseButton(dialog) {
        const buttons = Array.prototype.slice.call(dialog.querySelectorAll("button"));
        const enabled = function (b) { return anyElementVisible(b) && !b.disabled && b.getAttribute("aria-disabled") !== "true"; };
        const close = buttons.find(function (b) {
            return enabled(b) && /^(?:关闭公告|關閉公告|关闭|關閉|close\s+(?:notice|announcement)|(?:공지(?:사항)?|알림)\s*닫기|닫기|(?:お知らせ|通知|公告)(?:を)?閉じる|閉じる|tutup(?:\s+(?:notis|pengumuman|pemberitahuan))?|(?:அறிவிப்பை\s*)?மூடு)$/i.test(anyNormalText(b.textContent));
        });
        if (close) return close;
        // The notice's own X button survives browser translation of its contents.
        return buttons.find(function (b) {
            return enabled(b) && b.classList.contains("semi-modal-close") && /^(?:close|关闭|關閉|닫기|閉じる|tutup|மூடு)$/i.test(anyNormalText(b.getAttribute("aria-label")));
        }) || null;
    }
    function anyWatchLoginEntry(ldUser) {
        return new Promise(function (resolve) {
            let busy = false, stopped = false, attempts = 0, retry = null;
            let checkedPath = null, authenticated = false, observer = null, mountTimer = null;
            function stop(result) {
                if (stopped) return;
                stopped = true;
                if (observer) observer.disconnect();
                if (retry) clearTimeout(retry);
                if (mountTimer) clearTimeout(mountTimer);
                window.removeEventListener("resize", step);
                window.removeEventListener("popstate", step);
                window.removeEventListener("hashchange", step);
                window.removeEventListener("pagehide", onHide);
                resolve(result);
            }
            function onHide() { stop(false); }
            async function step() {
                if (stopped || busy) return;
                if (!anyIsEntryPath()) {
                    // The home page reloads /console before the app routes signed-out users to /login.
                    if (!anyIsConsolePath() || attempts) stop(false);
                    return;
                }
                const path = location.pathname;
                busy = true;
                try {
                    if (checkedPath !== path) {
                        authenticated = await siteLoggedIn();
                        if (stopped || path !== location.pathname) return;
                        checkedPath = path;
                    }
                    if (authenticated) {
                        clearAnyBan(ldUser);
                        if (/^\/login\/?$/.test(path)) location.replace(ANY.HOST + "/console");
                        stop(true); return;
                    }
                    if (getNoOauth(ldUser)) { console.warn("[LDH] 无 OAuth 权限，跳过 AnyRouter 自动登录"); stop(false); return; }
                    if (getAnyBan(ldUser)) { console.warn("[LDH] AnyRouter 已封禁，跳过自动登录"); stop(false); return; }
                    // Wait for the app to mount its login controls before using a click attempt.
                    if (!anyFindLoginButton()) return;
                    if (attempts >= 3 || !anyEntryAttemptAllowed()) { stop(false); return; }
                    if (mountTimer) { clearTimeout(mountTimer); mountTimer = null; }
                    attempts++;
                    markAutoLogin(ANY.AUTOKEY);
                    const clicked = await anyClickLoginButton(ldUser);
                    if (stopped) return;
                    if (clicked) { stop(true); return; }
                    if (attempts >= 3) { stop(false); return; }
                    retry = setTimeout(step, 500);
                } finally {
                    busy = false;
                    if (!stopped && path !== location.pathname) {
                        if (retry) clearTimeout(retry);
                        retry = setTimeout(step, 0);
                    }
                }
            }
            observer = new MutationObserver(step);
            observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "hidden", "disabled", "aria-hidden", "aria-disabled"] });
            window.addEventListener("resize", step);
            window.addEventListener("popstate", step);
            window.addEventListener("hashchange", step);
            window.addEventListener("pagehide", onHide, { once: true });
            mountTimer = setTimeout(function () { stop(false); }, 60000);
            step();
        });
    }
    async function anyClickLoginButton(ldUser) {
        if (location.hostname !== "anyrouter.top" || !anyIsEntryPath()) return false;
        const page = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
        const originalOpen = page.open, dismissed = new WeakSet();
        let installedOpen = null, forwarded = false, leaving = false, readySince = 0;
        let lastScrollButton = null, lastScrollAt = 0;
        function restore() {
            leaving = true;
            if (installedOpen && page.open === installedOpen) page.open = originalOpen;
        }
        function openForLogin(url) {
            const target=anyConnectRequest(url);
            if (target && !forwarded) {
                forwarded = true;
                forwardAnyEntryConsent(target.href,ldUser).catch(()=>{});
                return null;
            }
            return originalOpen.apply(page, arguments);
        }
        function findReadyButton() {
            let announcement = false;
            const dialogs = document.querySelectorAll('[role="dialog"]');
            for (let i = 0; i < dialogs.length; i++) {
                const dialog = dialogs[i];
                // A paused opening animation can leave opacity at zero while its mask still blocks input.
                if (!anyElementVisible(dialog, true) || dialog.getAttribute("aria-hidden") === "true" || !anyIsNotice(dialog)) continue;
                announcement = true;
                const close = anyNoticeCloseButton(dialog);
                if (close && !dismissed.has(close)) { dismissed.add(close); close.click(); }
            }
            if (announcement) { readySince = 0; return null; }
            const button = anyFindLoginButton();
            if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") { readySince = 0; return null; }
            const r = button.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!hit || !button.contains(hit)) {
                readySince = 0;
                const now = Date.now();
                if (lastScrollButton !== button || now - lastScrollAt >= 1000) {
                    lastScrollButton = button; lastScrollAt = now;
                    try { button.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }); } catch (_) {}
                }
                return null;
            }
            if (!readySince) readySince = Date.now();
            return Date.now() - readySince >= 600 ? button : null;
        }
        try {
            page.open = openForLogin;
            installedOpen = page.open;
            if (installedOpen === originalOpen) { await anyStartOAuth(); return true; }
            window.addEventListener("pagehide", restore, { once: true });
            const clicked = await waitAndClick(findReadyButton, 12000);
            if (!clicked) {
                console.warn("[LDH] AnyRouter 登录按钮仍被遮挡或不可用，本次停止自动点击");
                return false;
            }
            const deadline = Date.now() + 20000;
            while (!forwarded && !leaving && anyIsEntryPath() && Date.now() < deadline) await arWait(100);
            return true;
        } finally {
            restore();
            window.removeEventListener("pagehide", restore);
        }
    }
    async function anyStartOAuth() {
        try {
            const sres = await fetchTimed("/api/status", { credentials: "include", cache: "no-store" }).then(function (r) { return r.json(); }).catch(function () { return null; });
            const cid = (sres && sres.data && sres.data.linuxdo_client_id) || ANY.CLIENT_ID;
            const st = await fetchTimed("/api/oauth/state", { credentials: "include", cache: "no-store" }).then(function (r) { return r.json(); }).catch(function () { return null; });
            const state = st && st.data;
            if (!state) return;
            const target=CONNECT_HOST+"/oauth2/authorize?response_type=code&client_id="+encodeURIComponent(cid)+"&state="+encodeURIComponent(state);
            await forwardAnyEntryConsent(target,currentLdUser(),true);
        } catch (_) {}
    }

    // Credit 页面。
    if (location.hostname === "credit.linux.do") {

        creditPageFlow();
        (function creditAutoLogin() {
            const started = Date.now();
            let termsDone = false, loginClicked = false, stopped = false, loginAttempts = 0, loginAt = 0;
            const bg = document.visibilityState === "hidden";
            const seen = function (el) { return bg || el.getClientRects().length > 0; };

            function stop() { if (stopped) return; stopped = true; try { ob.disconnect(); } catch (_) {} clearInterval(iv); }
            function step() {
                if (stopped || auxiliaryChallenge() || document.readyState === "loading") return;
                if (Date.now() - started > CREDIT.TAB_TIMEOUT) { stop(); return; }

                if (new URLSearchParams(location.search).has("code")) { stop(); return; }

                if (location.pathname.indexOf("/home") === 0 && !document.querySelector("#terms")) return;

                if (!termsDone) {
                    const t = document.querySelector('#terms[role="checkbox"], #terms');
                    if (t) {
                        if (t.checked === true || t.getAttribute("aria-checked") === "true" || t.getAttribute("data-state") === "checked") {
                            termsDone = true;
                        } else if (seen(t)) {
                            try { t.click(); } catch (_) {}
                            return;
                        }
                    }
                }

                if ((!document.querySelector("#terms") || termsDone) && loginAttempts < 2 && Date.now() - loginAt >= 8000) {
                    const b = findLdLoginBtn();
                    if (b && seen(b) && !b.disabled && b.getAttribute("aria-disabled") !== "true") { try { b.click(); loginClicked = true; loginAttempts++; loginAt = Date.now(); } catch (_) {} }
                }
            }
            const ob = new MutationObserver(step);
            try { ob.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked", "data-state"] }); } catch (_) {}
            const iv = setInterval(step, 400);
            step();
        })();
        return;
    }

    // Connect 授权和等级同步。
    if (location.hostname === "connect.linux.do") {
        function runLegacyConnectAuthorization(cid) {
            const expectedUser = function () { const f = gmGet(AR.FLOW, null); return cid === AR.CLIENT_ID ? normUser(f?.expectedUser || currentLdUser()) : currentLdUser(); };
            const correctUser = function () { return !!expectedUser() && authorizedUserFromPage() === expectedUser(); };
            const markLevelHere = function () {
                const level = levelRequired(document.body?.innerText || "");
                if (cid !== CREDIT.CLIENT_ID || !level || !correctUser()) return false;
                const error = "你的信任等级 " + level[1] + "，不满足该应用的要求；等待 TL3 后自动重试";
                const flow = creditFlow();
                if (flow && flow.username === authorizedUserFromPage()) updateCreditFlow(flow, { status: "level_required", error: error, at: Date.now(), currentLevel: Number(level[1]) });
                saveCreditAccess(authorizedUserFromPage(), "level_required", error, Date.now(), Number(level[1]));
                return true;
            };

            const markDeniedHere = function () {
                if (!deniedBoxText() || !correctUser()) return false;
                if (document.querySelector('a[href^="/oauth2/approve/"]')) return false;
                const who = authorizedUserFromPage();
                if (!who) {

                    console.warn("[LDH] 授权页显示无权限，但读不到账号名，未落标志");
                    return true;
                }
                if (cid === AR.CLIENT_ID) saveNoOauth(who, "connect-page");
                const credit = creditFlow();
                if (cid === CREDIT.CLIENT_ID) {
                    const at = Date.now(); saveCreditAccess(who, "group_denied", NO_OAUTH_TEXT, at);
                    if (credit?.username === who) updateCreditFlow(credit, { status: "group_denied", error: NO_OAUTH_TEXT, at: at });
                }
                const arFlow = gmGet(AR.FLOW, null);
                if (cid === AR.CLIENT_ID && arFlow && arFlow.step === "authorizing" && Date.now() - arFlow.ts < 180000) {
                    gmSet(AR.FLOW, Object.assign({}, arFlow, { step: "done", ts: Date.now(), noOauth: true, error: NO_OAUTH_MSG }));
                }
                return true;
            };
            if (markDeniedHere() || markLevelHere()) return;

            let denyDone = false;
            const denyOb = new MutationObserver(function () {
                if (denyDone) return;
                if (markDeniedHere() || markLevelHere()) { denyDone = true; try { denyOb.disconnect(); } catch (_) {} }
            });
            try { denyOb.observe(document.documentElement, { childList: true, subtree: true, characterData: true }); } catch (_) {}
            setTimeout(function () { denyDone = true; try { denyOb.disconnect(); } catch (_) {} }, 180000);

            const agentFlow = gmGet(AR.FLOW, null);
            if (clientAllowed(cid) && (cid === CREDIT.CLIENT_ID || !getNoOauth(expectedUser()) || cid === AR.CLIENT_ID && agentFlow?.manual === true)) {

                const bg = document.visibilityState === "hidden";
                waitAndClick(function () {
                    if (!correctUser() || auxiliaryChallenge()) return null;
                    const links = Array.prototype.slice.call(document.querySelectorAll('a[href^="/oauth2/approve/"]'));
                    return links.find(function (a) {
                        return (a.textContent || "").replace(/\s+/g, "") === "允许" && (bg || a.getClientRects().length > 0);
                    }) || null;
                }, 180000);
            }
        }
        if (location.pathname === "/oauth2/authorize") {
            const clientIds=new URLSearchParams(location.search).getAll("client_id");
            const cid=clientIds[0]||"";
            if (clientIds.includes(ANY.CLIENT_ID)) connectAnyConsent().catch(()=>{});
            else runLegacyConnectAuthorization(cid);
            return;
        }

        const hm = location.hash.match(/ldhsync=([^&]*)/);
        const passedUser = hm ? decodeURIComponent(hm[1] || "") : "";
        const autoClose = /ldhsync/.test(location.hash);
        function toast(msg) {
            let t = document.getElementById("ldh_connect_toast");
            if (!t) { t = document.createElement("div"); t.id = "ldh_connect_toast"; t.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;background:rgba(20,20,20,0.92);color:#8fe0b0;padding:8px 12px;border-radius:8px;font-size:12px;box-shadow:0 4px 12px rgba(0,0,0,0.4)"; document.body.appendChild(t); }
            t.textContent = msg;
        }
        let tries = 0;
        const iv = setInterval(function () {
            tries++;
            const rings = document.querySelectorAll(".tl3-ring").length, bars = document.querySelectorAll(".tl3-bar-item").length;
            const emptyHome = (location.pathname === "/" || location.pathname === "") && document.querySelector(".card.empty-state");
            if (auxiliaryChallenge()) return;
            if ((rings >= 3 && bars >= 5) || emptyHome) {
                clearInterval(iv);
                const d = parseConnectRoot(document);
                const okStore = d && storeTL3(d, passedUser);
                toast(okStore ? (d.locked ? "等级0/1：未到2级，已记录 ✔" : "✅ 等级3进度已同步") : "没读到账号，回 linux.do 点 ⟳ 重试");
                if (autoClose && okStore) setTimeout(function () { try { window.close(); } catch (_) {} }, 1000);
            } else if (tries > 225) { clearInterval(iv); toast("取数未完成，请完成验证后重试；本页保留"); }
        }, 800);
        return;
    }

    if (location.hostname !== "linux.do") return;
    // 论坛：三种模式、等级/积分、点赞与邀请。
    const COMMON = {
        MSECS_MIN: 800, MSECS_MAX: 1400,
        MAX_BATCH: 100, // 仅补齐本批缺少的帖子；40–100 篇通常只需一次补齐请求。
        HARD_BLOCK_RETRY_THRESHOLD: 600,
        LIKE_REACTION: "heart"
    };
    const MODES = {
        daily: { key: "daily", name: "日常维护", color: "#2f6f3e" },
        fast:  { key: "fast",  name: "快速升级", color: "#33507a" },
        idle:  { key: "idle",  name: "日常挂机", color: "#6a4b8a" }
    };
    const MODE_KEYS = ["daily", "fast", "idle"];
    function totalMs() { return runSettings ? runSettings.minutes * 60 * 1000 : 0; }

    let running = false, abort = false, activeMode = "", startedAt = 0, csrf = "", uiTimer = null;
    let engineController = null, deadlineTimer = null, consecutiveErrors = 0, stopReason = "", stopKind = "";
    function forumRateNotice(response, url, method, body) {
        let path = "";
        try { path = new URL(url, location.origin).pathname; } catch (_) {}
        const label = /^\/t\//.test(path) ? "主题读取" : /^\/user_actions/.test(path) ? "用户动态读取" : /^\/posts\//.test(path) ? "回复读取" : /^\/(unseen|new|hot|top|latest)\./.test(path) ? "主题列表读取" : path === "/topics/timings" ? "阅读记录提交" : "论坛读取";
        const waitMs = retryDelay(response.headers.get("Retry-After") || "", body);
        let errorType = "";
        try { errorType = String(JSON.parse(body).error_type || "").slice(0,80); } catch (_) {}
        const detail = { at: Date.now(), status: 429, method: method, path: path.replace(/\/\d+(?=\.|\/|$)/g,"/:id"), kind: label, waitMs: waitMs, errorType: errorType };
        try { localStorage.setItem("ldh_last_rate_limit", JSON.stringify(detail)); } catch (_) {}
        const wait = waitMs > 0 ? "服务器要求等待约 " + Math.ceil(waitMs / 1000) + " 秒后再试。" : "服务器未提供等待时间，请稍后再试。";
        return label + "被限流（HTTP 429），已停止。" + wait;
    }

    function anyActionDone() { return sent.topics > 0 || sent.replies > 0 || sent.likes > 0; }
    function runWarning(stage, message) {
        runWarnings.push({ at: Date.now(), stage: stage, message: String(message || "请求失败").slice(0, 240) });
        if (runWarnings.length > 50) runWarnings.shift();
        render();
    }
    function terminalRunError(e) {
        return abort || ["AbortError", "RunDeadlineError", "ForumChallengeError"].indexOf(e && e.name) >= 0;
    }
    let forumReadChecks = 0;
    function forumClientHeaders(extra) {
        const headers = Object.assign({}, extra || {}, {
            "Accept": "application/json, text/javascript, */*; q=0.01",
            "X-Requested-With": "XMLHttpRequest"
        });
        // 与论坛实际 XHR 的登录请求头保持一致；不在只读复核中附加访问登记头。
        if (me.username) {
            headers["Discourse-Logged-In"] = "true";
            headers["Discourse-Present"] = "true";
        }
        const token = csrf || csrfMeta();
        if (token) headers["X-CSRF-Token"] = token;
        return headers;
    }
    async function engineFetch(url, options) {
        if (abort) throw new DOMException("已停止", "AbortError");
        if (running && elapsed() >= totalMs()) { stopEngine("已到设定运行时间", "timeout"); throw deadlineError(); }
        const opts = Object.assign({}, options || {}, { signal: engineController ? engineController.signal : undefined });
        opts.headers = forumClientHeaders(opts.headers);
        opts.ldhPace = Object.assign({}, opts.ldhPace || {}, { gapMs: FORUM_PACE.gapMs, deadline: startedAt + totalMs() });
        const target = new URL(url, location.href);
        const readOnly = String(opts.method || "GET").toUpperCase() === "GET" && target.searchParams.get("track_visit") !== "true";
        const canCheckChallenge = String(opts.method || "GET").toUpperCase() === "GET" && !isForumSessionProbe(url, opts);
        if (canCheckChallenge) forumReadChecks++;
        try {
        // 只有读取能在原截止时间内重试一次；访问登记、阅读 POST、点赞 PUT 均不自动重发。
        for (let attempt = 0; ; attempt++) {
            let response;
            try { response = await fetchTimed(url, opts); }
            catch (e) {
                if (terminalRunError(e) || !readOnly || attempt >= 1 || totalMs() - elapsed() <= 2500) throw e;
                runWarning(target.pathname, "读取暂时失败，稍后重试一次：" + (e.message || e.name));
                await sleep(2000); continue;
            }
            if ([401, 403, 429].indexOf(response.status) >= 0 || /text\/html/i.test(response.headers.get("content-type") || "") || response.headers.get("cf-mitigated") === "challenge") {
                const body = await response.clone().text();
                if (isForumChallenge(response, body)) {
                    if (canCheckChallenge && !abort && totalMs() - elapsed() > FORUM_PACE.gapMs) {
                        // 单个主题可能被挑战，但会话仍正常。只复核会话，不重发被拦截的资源。
                        runStage = "部分接口需验证，正在复核登录"; render();
                        const confirmed = await getUser(opts.signal);
                        if (!abort && confirmed.username && normUser(confirmed.username) === normUser(me.username) && !forumChallenge()) {
                            const error = new Error("此资源需要 CF 验证；会话复核正常，已跳过并继续其他主题");
                            error.name = "ResourceChallengeError";
                            throw error;
                        }
                        if (!abort && confirmed.username && normUser(confirmed.username) !== normUser(me.username)) {
                            stopEngine("当前账号已变化，已停止本轮", "account_changed");
                        } else if (!abort && accountState === "anonymous") {
                            stopEngine("登录已失效，已停止请求。", "unauthenticated");
                        } else if (!abort && accountState === "rate_limited") {
                            stopEngine(accountError || "会话接口限流，已停止请求。", "rate_limited");
                        }
                    }
                    if (!abort) stopEngine(forumChallengeError().message, "challenge");
                }
                else if (response.status === 429) stopEngine(forumRateNotice(response, url, (opts.method || "GET").toUpperCase(), body), "rate_limited");
                else if (response.status === 401) stopEngine("登录已失效，已停止请求。", "unauthenticated");
                // 普通 403 只代表本接口被拒绝，由主题或点赞流程跳过；CF 403 已在上面处理。
            }
            if (!abort && readOnly && response.status >= 500 && attempt < 1 && totalMs() - elapsed() > 2500) {
                runWarning(target.pathname, "HTTP " + response.status + "，稍后重试读取一次");
                await sleep(2000); continue;
            }
            return response;
        }
        } finally {
            if (canCheckChallenge) forumReadChecks--;
        }
    }
    function stopEngine(reason, kind) {
        if (abort) return;
        stopReason = reason || "已停止"; stopKind = kind || "stopped";
        abort = true;
        if (engineController) engineController.abort();
        wakeAll();
    }
    let finishedOnce = false, frozenTimer = "", endNote = "";
    let syncState = "idle", syncAt = 0;
    let forumIdentityAt = 0, agentObservedAt = 0, infoUploadJob = null;
    let arState = "idle", arText = "", arBal = "";
    let me = { username: "", trustLevel: null };
    let summary = null, summaryState = "idle";
    let ldc = { state: "idle", value: "", msg: "" };

    let batchEvidence = [], requestEvidence = [], runWarnings = [];
    const sent = { topics: 0, replies: 0, likes: 0, timingReq: 0, processed: 0 };
    let runSettings = null, runStage = "", accountState = "unknown", accountError = "";
    let readLedger = {};
    const processedTopics = new Set();
    let forumStableAt = 0, forumAuthAt = 0, sideAllowed = false;
    let forumRecoveryAt = 0, forumSideTask = null;
    function managedByPython() {
        return sessionStorage.getItem("ldh_python_managed") === "1" &&
            sessionStorage.getItem("ldh_python_managed_document") === String(performance.timeOrigin);
    }
    function forumOnly() { return managedByPython() && sessionStorage.getItem("ldh_forum_only") === "1"; }
    function forumSurfaceReady() {
        const app = !!document.querySelector("#main-outlet,.topic-list,.topic-body");
        const blocking = /Just a moment|Checking your browser|正在验证|请稍候/i.test(document.title) ||
            !!document.querySelector("#challenge-form,#cf-challenge-running,#challenge-stage");
        return app && !blocking && !forumChallenge() && accountState === "authenticated";
    }
    function forumSideReady() {
        return !forumOnly() && location.hostname === "linux.do" && forumSurfaceReady() && forumStableAt > 0 &&
            Date.now() - forumStableAt >= 8000 && forumAuthAt > 0 && (!managedByPython() || sideAllowed);
    }
    function manualForumSideReady() {
        if (!forumOnly() && location.hostname === "linux.do" && forumSurfaceReady() && forumAuthAt > 0 &&
            forumStableAt > 0 && Date.now() - forumStableAt >= 8000) sideAllowed = true;
        return forumSideReady();
    }
    function publishHealth() {
        const ready = forumSurfaceReady();
        if (!ready) { forumStableAt = 0; sideAllowed = false; }
        else if (!forumStableAt) forumStableAt = Date.now();
        if (running && !ready && ((!forumReadChecks && forumChallenge()) || document.querySelector("#challenge-form,#cf-challenge-running"))) stopEngine(forumChallengeError().message,"challenge");
        const last = readJson("ld_helper_last",null);
        document.documentElement.setAttribute("data-ldh-health",JSON.stringify({version:"1.4.1",user:me.username,
            account:accountState,trustLevel:accountState==="authenticated"?me.trustLevel:null,ready:ready && Date.now()-forumStableAt>=8000,challenge:!!forumChallenge(),
            holdUntil:0,running:running,startedAt:startedAt,deadline:startedAt+totalMs(),
            sent:Object.assign({},sent),settings:runSettings ? Object.assign({},runSettings) : null,
            success:anyActionDone(),warningCount:runWarnings.length,stage:runStage,error:accountError,sideReady:forumSideReady(),forumOnly:forumOnly(),last:last}));
        recoverForumIdentity();
        continueForumSide();
    }
    function recoverForumIdentity() {
        // 恢复后的论坛需用实时会话解除旧 CF 标记；请求仍遵守论坛公共节流。
        if (location.hostname !== "linux.do" || managedByPython() || running || forumUserJob ||
            accountState === "anonymous" || accountState === "authenticated" && !forumChallenge() ||
            !document.querySelector("#main-outlet,.topic-list,.topic-body") || auxiliaryChallenge() || isLoginView() ||
            Date.now() - forumRecoveryAt < 30000) return;
        forumRecoveryAt = Date.now();
        refreshForumUser(false).catch(function () {});
    }
    const ANY_PANEL_CACHE = { receipt:"ldh_any_panel_receipt_v1:", balance:"ldh_any_panel_balance_v1:" };
    let anyPanel={user:"",day:""}, anyPanelRead=null, anyPanelReadAt=0, anyPanelReadKey="", anyBalanceJob=null;
    function anyPanelOwner(user) {
        return !!user && accountState==="authenticated" && normUser(me.username)===user && currentLdUser()===user;
    }
    function readAnyPanelCache(kind,user) {
        const row=gmGet(ANY_PANEL_CACHE[kind]+user,null);
        return row?.user===user && row.day===todayStr() ? row : null;
    }
    function rememberAnyPanelBalance(user,value) {
        const now=Date.now(), day=todayStr(now), at=Date.parse(value.observed_at);
        if (!anyPanelOwner(user) || value.day!==day || !anyBalanceUid(value.uid) ||
                !Number.isFinite(value.balance) || !sameServiceDay(at,now)) return false;
        const previous=readAnyPanelCache("balance",user);
        if (previous?.uid===value.uid && (previous.at>at || previous.at===at &&
                previous.source==="official" && value.source==="website")) return true;
        gmSet(ANY_PANEL_CACHE.balance+user,{user,day,uid:value.uid,balance:value.balance,at,source:value.source});
        return true;
    }
    function setAnyPanel(user,value) {
        if (!anyPanelOwner(user)) return;
        anyPanel={...value,user,day:todayStr()};
        if (value.day===anyPanel.day && ["confirmed","excluded"].includes(value.state)) {
            gmSet(ANY_PANEL_CACHE.receipt+user,anyPanel);
            if (value.state==="confirmed") rememberAnyPanelBalance(user,{...value,source:"website"});
        }
        render();
    }
    async function readAnyPanel(user, force) {
        const day=todayStr(), key=user+"/"+day;
        if (!anyPanelOwner(user) || getAnyBan(user)) return null;
        const saved=readAnyPanelCache("receipt",user);
        if (!force && saved) return saved;
        if (anyPanelReadKey===key && anyPanelRead) return anyPanelRead;
        if (!force && anyPanelReadKey===key && Date.now()-anyPanelReadAt<25000) return null;
        anyPanelReadKey=key; anyPanelReadAt=Date.now();
        const request=websiteRequest({mode:"any_read",username:user}).then(result=>{
            const status=result?.any;
            if (result?.username!==user || status?.day!==day || day!==todayStr()) return null;
            setAnyPanel(user,status); return status;
        }).catch(()=>null);
        anyPanelRead=request;
        try { return await request; }
        finally { if (anyPanelRead===request) anyPanelRead=null; }
    }

    function refreshAnyBalance() {
        const user=normUser(me.username), day=todayStr();
        if (anyBalanceJob?.user===user) return anyBalanceJob.promise;
        if (!anyPanelOwner(user)) { ldhToast("论坛账号未确认，请先登录。","info"); return; }
        if (getAnyBan(user) || getNoOauth(user) || anyTrustDeferred() || forumOnly()) return;
        const job={user,promise:null};
        anyBalanceJob=job;
        job.promise=Promise.resolve().then(async ()=>{
            render();
            const status=await readAnyPanel(user,true) || readAnyPanelCache("receipt",user);
            if (!anyPanelOwner(user) || todayStr()!==day) return;
            if (!status || status.state==="excluded" || !anyBalanceUid(status.uid)) {
                ldhToast("查询站未确认关联的 AnyRouter 账号，无法核验余额。","info"); return;
            }
            const result=await openAnyDailyTab(user,{day,uid:status.uid},{balanceOnly:true});
            if (!anyPanelOwner(user) || todayStr()!==day) return;
            if (result?.state==="balance_ready" && result.user===user && result.uid===status.uid && result.day===day &&
                    rememberAnyPanelBalance(user,{...result,source:"official"})) {
                ldhToast("Any 当前余额已刷新。","success"); return;
            }
            if (result?.state==="account_banned") saveAnyBan(user,"用户已被封禁");
            const message={account_banned:"AnyRouter 账号已封禁",needs_verification:"官网要求手动验证，请从顶部 Any 打开官网",
                login_interaction_required:"请在官网完成登录后再刷新",identity_changed:"官网登录账号与查询站绑定不一致",
                identity_unconfirmed:"查询站未确认关联的 AnyRouter 账号",page_not_ready:"AnyRouter 个人页未就绪"};
            ldhToast(message[result?.state]||"本次未读到 Any 当前余额，请稍后重试。","info");
        }).catch(()=>ldhToast("Any 当前余额读取失败，请稍后重试。","error")).finally(()=>{
            if (anyBalanceJob===job) { anyBalanceJob=null; render(); }
        });
        return job.promise;
    }

    function anyTrustDeferred(level=me.trustLevel) {
        return accountState==="authenticated" && Number.isInteger(level) && level>=0 && level<2;
    }
    async function collectForumAny(task, current) {
        if (!current() || !anyPanelOwner(task.user) || getAnyBan(task.user)) return;
        const user=task.user, day=todayStr();
        if (readAnyPanelCache("receipt",user) ||
                anyPanel.user===user && anyPanel.day===day && ["confirmed","excluded"].includes(anyPanel.state)) return;
        const status=await readAnyPanel(user,true);
        if (!current() || managedByPython() || status?.state==="confirmed" || status?.state==="excluded" || getNoOauth(user)) return;
        if (anyTrustDeferred()) { setAnyPanel(user,{state:"trust_level_required"}); return; }
        if (!status || !["needed","observe_only"].includes(status.state)) return;
        const key=ANY_DAILY.pending+user;
        let pending=gmGet(key,null);
        if (pending?.day!==status.day) { gmDel(key); pending=null; }
        if (!pending) {
            setAnyPanel(user,{state:"collecting"});
            pending=await openAnyDailyTab(user,status);
            if (!pending?.snapshot) {
                if (current()) {
                    if (pending?.state==="account_banned") saveAnyBan(user,"用户已被封禁");
                    setAnyPanel(user,{state:pending?.state||"unfinished"});
                }
                return;
            }
            gmSet(key,pending);
        }
        if (!current() || pending.day!==todayStr()) return;
        try {
            const result=await websiteRequest({mode:"any_write",username:user,uid:pending.uid,
                day:pending.day,observed_at:pending.observed_at,snapshot:pending.snapshot});
            if (result?.username!==user || result?.any?.state!=="confirmed" ||
                result.any.uid!==pending.uid || result.any.day!==todayStr()) throw new Error("AnyRouter 回执未确认");
            gmDel(key); setAnyPanel(user,result.any);
        } catch (_) {
            rememberAnyPanelBalance(user,{...pending,balance:pending.snapshot?.account?.balance,source:"official"});
            setAnyPanel(user,{state:"upload_pending"});
        }
    }
    function anyBalanceSpan(onlyBan=false) {
        const user=normUser(me.username);
        const owned=anyPanelOwner(user), receipt=owned && readAnyPanelCache("receipt",user);
        const row=owned && anyPanel.user===user && anyPanel.day===todayStr()?anyPanel:(receipt||{});
        const cached=owned && readAnyPanelCache("balance",user);
        const banned=owned && (getAnyBan(user) || row.state==="account_banned"), excluded=owned && (row.state==="excluded" || getNoOauth(user));
        if (onlyBan && !banned) return "";
        const balance=!banned && !excluded && !forumOnly() && cached && (!receipt?.uid || receipt.uid===cached.uid)
            ? cached.balance : null;
        const descriptions={confirmed:"已同步查询站 · 当前余额", collecting:"正在读取官网",
            account_banned:"AnyRouter 账号已封禁",excluded:"该账号不参与 AnyRouter 自动签到",
            needs_verification:"官网要求手动验证", observe_only:"上一笔签到未确认",
            upload_pending:"已读到当前余额，待上传", login_interaction_required:"需要完成官网登录",
            attempted_today:"已经提交，等待官网确认", result_unconfirmed:"已经提交，等待官网确认",
            page_not_ready:"官网个人页未就绪", incomplete_snapshot:"官网资料未读全",trust_level_required:"AnyRouter 要求 TL2，达到后自动尝试"};
        const verified=Number.isFinite(balance);
        const text=banned?"已封禁":verified?"$"+balance.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}):"?";
        const hint=banned?descriptions.account_banned:excluded?descriptions.excluded:
            anyBalanceJob?.user===user?"正在读取官网":forumOnly()?"本次仅处理论坛":
            cached?.source==="official" && verified && row.state==="confirmed"?"已从官网读取 · 当前余额":
            descriptions[row.state]||(anyTrustDeferred()?descriptions.trust_level_required:"AnyRouter 当前余额");
        return '<span id="ldh_any_balance" style="cursor:pointer;color:'+(banned?"#ff8a8a":verified?"#8fe0b0":"#888")+
            ';" title="'+esc(hint+(owned&&!banned&&!excluded&&!anyTrustDeferred()&&!forumOnly()?"；点击刷新":""))+'">'+SP3+"Any："+esc(text)+"</span>";
    }

    function queueForumSide(user, force) {
        const key = user + "/" + todayStr();
        if (forumSideTask && forumSideTask.key === key && (!force || forumSideTask.busy)) return;
        forumSideTask = { key:key, user:user, sync:false, credit:false, agent:false, any:false, busy:false };
    }
    function continueForumSide() {
        // 等待不限于打开后的前 60 秒；只继续尚未启动的阶段，不重复成功或失败的请求。
        const task = forumSideTask;
        if (!task || task.busy || task.credit && task.agent && task.any || managedByPython() || !forumSideReady()) return;
        if (normUser(me.username) !== task.user) { forumSideTask = null; return; }
        const current = function () { return forumSideTask === task && accountState==="authenticated" && normUser(me.username) === task.user; };
        task.busy = true;
        Promise.resolve().then(async function () {
            if (!current() || !forumSideReady()) return;
            if (!task.sync) { task.sync = true; sync(); }
            if (!task.credit) {
                task.credit = true;
                if (!todayLdcBalance(task.user)) {
                    try { const result = await refreshCredit(false); if (result?.deferred) task.credit = false; }
                    catch (error) { if (error?.sideDeferred) task.credit = false; }
                }
            }
            if (!current() || managedByPython() || !forumSideReady()) return;
            if (!task.agent) {
                task.agent = true;
                try { const result = await runArCheckin(false); if (result?.deferred) task.agent = false; }
                catch (error) { if (error?.sideDeferred) task.agent = false; }
            }
            if (current() && !managedByPython() && !task.any) {
                task.any = true;
                collectForumAny(task,current).catch(()=>{});
            }
        }).catch(function () {}).finally(function () { task.busy = false; });
    }
    function initPythonBridge() {
        document.addEventListener("ldh-command",function(e){
            let cmd;try{cmd=JSON.parse(e.detail);}catch(_){return;}
            if(cmd.action==="start")startMode(cmd.mode||"daily");
            else if(cmd.action==="stop")stopEngine("Python 请求停止","stopped");
            else if(cmd.action==="probe"&&!running)refreshForumUser(true);
            else if(cmd.action==="invite"&&!running) {
                const id = String(cmd.id || ""), expected = normUser(cmd.username);
                if (!id || inviteBusy) return;
                inviteBusy = true;
                document.documentElement.setAttribute("data-ldh-invite-result", JSON.stringify({ id, status: "running" }));
                getInviteLink(expected).then(function (item) {
                    document.documentElement.setAttribute("data-ldh-invite-result", JSON.stringify(Object.assign({ id, status: "ok" }, item)));
                }).catch(function (error) {
                    document.documentElement.setAttribute("data-ldh-invite-result", JSON.stringify({ id, status: "failed", error: error.message,
                        trust_level: error.inviteTrustLevel, fresh_tab_retried: error.inviteFreshTabRetried === true, retryable: error.inviteRetryable }));
                }).finally(function () { inviteBusy = false; });
            }
            else if(cmd.action==="daily_data") {
                const user = normUser(me.username);
                const valid = accountState === "authenticated" && user && user === normUser(currentLdUser());
                const row = valid ? currentForumSuccess(user) : { error: "当前账号未确认" };
                if (valid) {
                    const denied = getNoOauth(user), access = creditAccess(user);
                    if (denied) { row.no_oauth = true; row.oauth_at = denied.at; }
                    if (access) row.ldc_access = { status: access.status, error: access.error || "", at: access.at,
                        currentLevel: access.currentLevel, requiredLevel: access.requiredLevel };
                }
                document.documentElement.setAttribute("data-ldh-daily-success-v140", JSON.stringify(row));
            }
            else if(cmd.action==="side"&&!forumOnly()&&forumSurfaceReady()){
                sideAllowed=true;
                if(forumSideReady()){sync();refreshCredit(false).then(function(){if(forumSideReady())return runArCheckin(false);}).catch(function(){});}
            }
            publishHealth();
        });
        let collectionDay = todayStr(), panelDay = collectionDay;
        setInterval(function () {
            const day = todayStr();
            if (day !== panelDay) { panelDay = day; render(); }
            if (day !== collectionDay && !managedByPython() && !running && forumSideReady()) {
                collectionDay = day; refreshForumUser(true).catch(function () {});
            }
        }, 60000);
        setInterval(publishHealth,1000);publishHealth();
    }
    function ledgerKey() { return "ldh_read_120_" + normUser(me.username); }
    function saveRead(id, lastRead) {
        readLedger[id] = { lastRead: lastRead, at: Date.now() };
        const ids = Object.keys(readLedger);
        if (ids.length > 50000) ids.sort(function (a, b) { return readLedger[a].at - readLedger[b].at; })
            .slice(0, ids.length - 50000).forEach(function (id) { delete readLedger[id]; });
        writeJson(ledgerKey(), readLedger);
    }
    const handledLikeTopics = new Set();

    function elapsed() { return startedAt ? Date.now() - startedAt : 0; }
    function readJson(k, fb) { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v === null ? fb : v; } catch (_) { return fb; } }
    function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
    function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

    let _tl3Cache = { key: "", at: 0, v: null };
    function readTL3() {
        if (!me.username) return null;
        const key = me.username.toLowerCase();
        if (_tl3Cache.key === key && Date.now() - _tl3Cache.at < 3000) return _tl3Cache.v;
        let v = null;
        try { const s = GM_getValue("ld_tl3_" + key, ""); v = s ? JSON.parse(s) : null; } catch (_) { v = null; }
        _tl3Cache = { key: key, at: Date.now(), v: v };
        return v;
    }

    function isLowTL() { return me.trustLevel !== null && me.trustLevel <= 1; }

    function creditBalKey(u) { return CREDIT.BALPREFIX + (normUser(u) || "unknown"); }
    function readCreditCache(u) {
        try {
            const v = JSON.parse(gmGet(creditBalKey(u), "null"));
            if (v && sameServiceDay(v.at, Date.now()) && v.v) return v;
        } catch (_) {}
        return null;
    }
    function todayLdcBalance(user, saved=currentForumSuccess(user)) {
        const value=saved.ldc ?? readCreditCache(user)?.v;
        return typeof value==="string" && /^\d{1,18}(?:\.\d{1,8})?$/.test(value) ? value : "";
    }
    function writeCreditCache(u, val, at) { at = at || Date.now(); gmSet(creditBalKey(u), JSON.stringify({ v: val, at: at, day: todayStr(at) })); }

    function fmtLdc(n) {
        const v = Number(n);
        if (!isFinite(v)) return "";
        return v.toFixed(2).replace(/\.?0+$/, "");
    }
    async function creditUserInfo(timeout) {
        const r = await gmFetch(CREDIT.HOST + "/api/v1/oauth/user-info", {
            headers: { "X-Requested-With": "XMLHttpRequest" }, timeout: timeout || CREDIT.API_TIMEOUT
        });
        const finalUrl = String(r.finalUrl || "");
        if (r.status === 401 || r.status === 403 || /\/login(?:\?|$)/.test(finalUrl)) {
            const e = new Error("Credit 未登录"); e.needLogin = true; throw e;
        }
        let b; try { b = JSON.parse(String(r.responseText || "").replace(/^﻿/, "")); }
        catch (_) { const e = new Error("Credit 返回非JSON"); e.needLogin = true; throw e; }
        if (b?.error_msg === "未登录") { const e = new Error("Credit 未登录"); e.needLogin = true; throw e; }
        if (!b || r.status < 200 || r.status >= 300 || b.error_msg) throw new Error((b && b.error_msg) || ("HTTP " + r.status));
        const d = b && b.data;
        if (!d || !d.username || !d.id || d.available_balance == null || !Number.isFinite(Number(d.available_balance)) || Number(d.available_balance) < 0) throw new Error("Credit 账号或余额未确认");
        return { username: normUser(d.username), id: Number(d.id) || 0, balance: fmtLdc(d.available_balance) };
    }

    function uuid4() {

        try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (_) {}
        const b = new Uint8Array(16);
        try { crypto.getRandomValues(b); } catch (_) { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
        b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
        const h = Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
        return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
    }
    async function creditCodeLogin() {
        const st = uuid4();
        const authUrl = CONNECT_HOST + "/oauth2/authorize?client_id=" + encodeURIComponent(CREDIT.CLIENT_ID) +
            "&nonce=" + encodeURIComponent(st) +
            "&redirect_uri=" + encodeURIComponent(CREDIT.REDIRECT) +
            "&response_type=code&scope=" + encodeURIComponent(CREDIT.SCOPE) +
            "&state=" + encodeURIComponent(st);
        const a = await gmFetch(authUrl, { headers: { "Accept": "text/html,application/xhtml+xml" }, timeout: 15000 });
        if (a.status >= 400 || CF_CHALLENGE_RE.test(a.responseText || "")) {
            throw arNonJsonError(a, a.finalUrl);
        }

        let cs = paramsFrom(a.finalUrl) || paramsFromText(a.responseText);
        if (!cs) {

            if (detectNoOauth(a.responseText)) throw Object.assign(new Error(NO_OAUTH_TEXT), { creditStatus: "group_denied" });
            const ap = parseApprove(a.responseText);
            if (!ap) throw new Error("授权页无允许链接(Linux DO登录态可能失效)");
            const approved = await gmFetch(new URL(ap, CONNECT_HOST).href, {
                headers: { "Accept": "text/html,application/xhtml+xml" }, timeout: 15000
            });
            cs = paramsFrom(approved.finalUrl) || paramsFromText(approved.responseText);
        }
        if (!cs) throw new Error("授权完成但没返回code");
        if (String(cs.state) !== String(st)) throw new Error("授权 state 不匹配，请重新登录。");

        await gmFetch(CREDIT.REDIRECT + "?code=" + encodeURIComponent(cs.code) + "&state=" + encodeURIComponent(cs.state), {
            headers: { "Accept": "text/html,application/xhtml+xml" }, timeout: 15000
        }).catch(function () {});
        return await creditUserInfo(CREDIT.API_TIMEOUT);
    }

    function creditForegroundLogin() {
        if (!forumSideReady()) return Promise.reject(Object.assign(new Error("论坛未就绪，暂缓 Credit 授权"), { sideDeferred: true }));
        if (!acquireTabLock()) return Promise.reject(new Error("另一个标签正在授权，稍后重试"));
        const user = normUser(me.username), id = uuid4(), startedAt = Date.now();
        gmSet(CREDIT.FLOW, { id: id, username: user, startedAt: startedAt, status: "opening" });
        return new Promise(function (resolve, reject) {
            let handle, settled = false, timer, deadline, closedAt = 0, unwatch = function () {};
            function done(error, info) {
                if (settled) return; settled = true; clearInterval(timer); clearTimeout(deadline);
                unwatch(); window.removeEventListener("pagehide", onHide);
                if (gmGet(CREDIT.FLOW, null)?.id === id) gmDel(CREDIT.FLOW);
                try { handle?.close(); } catch (_) {}
                releaseTabLock(); if (error) reject(error); else resolve(info);
            }
            function onHide() { try { handle?.close(); } catch (_) {} done(new Error("论坛页面已关闭，停止本次 Credit 获取")); }
            try { handle = GM_openInTab(CREDIT.HOST + "/home?ldh_credit_auto=1&ldh_credit_flow=" + encodeURIComponent(id) + "#ldh_credit_flow=" + encodeURIComponent(id), { active: true, insert: true, setParent: true }); }
            catch (_) { done(new Error("无法打开 Credit 标签")); return; }
            if (!handle) { done(new Error("无法打开 Credit 标签")); return; }
            deadline = setTimeout(function () { done(new Error("Credit 等待超时，请完成网页验证后点击 LDC 重试")); }, CREDIT.TAB_TIMEOUT);
            function check() {
                if (settled) return;
                if (Date.now()-startedAt>=CREDIT.TAB_TIMEOUT) { done(new Error("Credit 获取超时，点击 LDC 重试")); return; }
                if (normUser(me.username) !== user) { done(new Error("论坛账号已变化")); return; }
                const flow = creditFlow();
                if (!flow || flow.id !== id) { done(new Error("Credit 流程已被替换")); return; }
                if (flow.status === "ok" && flow.username === user && flow.userId > 0 && flow.at >= startedAt) {
                    done(null, { username: user, id: flow.userId, balance: flow.balance, at: flow.at });
                } else if (["level_required", "group_denied", "account_mismatch"].includes(flow.status)) {
                    const error = new Error(flow.error); error.creditStatus = flow.status; error.currentLevel = flow.currentLevel;
                    done(error);
                } else if (flow.status === "failed") done(new Error(flow.error || "Credit 本次获取失败，点击重试"));
                else if (ldc.state === "loading") {
                    const message = flow.status === "verifying" ? flow.error : "在 Credit 标签获取当前余额…";
                    if (message !== ldc.msg) { ldc.msg = message; render(); }
                }
                if (!settled && handle?.closed) {
                    closedAt ||= Date.now();
                    if (Date.now()-closedAt>=2000) done(new Error("Credit 获取标签已关闭，点击 LDC 重试"));
                }
            }
            window.addEventListener("pagehide", onHide, { once:true });
            unwatch = watchSharedFlow(CREDIT.FLOW, check);
            timer = setInterval(check, 400); check();
        });
    }

    let creditJob = null;
    function refreshCredit(manual) {
        const user = normUser(me.username);
        if (creditJob) return creditJob.user === user ? creditJob.promise : creditJob.promise.catch(function () {}).then(function () {
            if (normUser(me.username) !== user) return { cancelled: true };
            return refreshCredit(manual);
        });
        if (!(manual ? manualForumSideReady() : forumSideReady())) {
            if (manual) ldhToast(forumOnly() ? "本次仅处理论坛，LDC 已跳过" : "论坛页面尚未就绪，完成验证后点击 LDC 重试", "info");
            return Promise.resolve({ deferred: true });
        }
        const job = { user: user, promise: null };
        creditJob = job;
        job.promise = runSharedAuxiliary('ldc', function () { return refreshCreditOnce(manual); }, {manual:!!manual}).finally(function () { if (creditJob === job) creditJob = null; });
        return job.promise;
    }
    async function refreshCreditOnce(manual) {
        const user = normUser(me.username);
        if (!user) return;
        const previous = creditAccess(user);
        if (!manual && previous?.status === "level_required" && me.trustLevel != null && me.trustLevel < 3) {
            ldc = { state: "level_required", value: "", msg: previous.error };
            render(); return;
        }
        ldc = { state: "loading", value: "", msg: manual ? "打开新标签获取 Credit…" : "读取 Credit…" }; render();
        try {
            let info;
            if (manual) info = await creditForegroundLogin();
            else {
                try { info = await creditUserInfo(CREDIT.API_TIMEOUT); }
                catch (_) {
                    if (normUser(me.username) !== user) return { cancelled: true };
                    info = await creditForegroundLogin();
                }
            }
            if (normUser(me.username) !== user || !info.id || normUser(info.username) !== user) throw Object.assign(new Error("论坛账号与 Credit 账号不一致"), { creditStatus: "account_mismatch" });
            const at = info.at || Date.now();
            sharedCreditEvidence = {username:user,id:info.id,balance:info.balance,at:at};
            writeCreditCache(user, info.balance, at);
            ldc = { state: "ok", value: info.balance, msg: "已核验 Credit 当前账号和最新余额" };
            gmSet(creditAccessKey(user), { username: user, status: "ok", error: "", at: at });
            rememberForumSuccess(user, { ldc: info.balance, value_times: { ldc: at }, ldc_status: "ok", ldc_status_at: at, ldc_error: "" });
        } catch (error) {
            if (normUser(me.username) !== user) return;
            if (error.sideDeferred) {
                ldc = { state: "idle", value: "", msg: error.message }; render();
                return { deferred: true };
            }
            const status = error.creditStatus || "failed";
            ldc = { state: status === "level_required" ? status : status === "account_mismatch" ? "mismatch" : "fail", value: "", msg: error.message || "Credit 本次取数失败" };
            if (status !== "account_mismatch") saveCreditAccess(user, status, ldc.msg, Date.now(), error.currentLevel);
        }
        render();
    }

    async function fetchSummary(username) {
        const r = await fetchTimed("/u/" + encodeURIComponent(username) + "/summary.json", {
            credentials: "same-origin", cache: "no-store", headers: forumClientHeaders()
        });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const b = await r.json();
        const s = b && b.user_summary;
        if (!s || s.can_see_summary_stats === false) throw new Error("无权限查看摘要");
        const fields = {visitDays:"days_visited",timeRead:"time_read",topicsEntered:"topics_entered",postsRead:"posts_read_count",topicsCreated:"topic_count",postsCreated:"post_count",likesGiven:"likes_given",likesReceived:"likes_received"};
        const values = {};
        for (const [key, source] of Object.entries(fields)) if (successNumber(s[source])) values[key] = s[source];
        if (!Object.keys(values).length) throw new Error("摘要字段缺失");
        return values;
    }
    function fmtK(v) { if (v == null) return "？"; v = Number(v) || 0; return v < 1000 ? String(v) : (v / 1000).toFixed(1).replace(/\.0$/, "") + "k"; }

    function fmtDur(sec) {
        if (sec == null) return "？";
        sec = Math.max(0, Number(sec) || 0);
        const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600),
              m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
        if (d > 0) return h > 0 ? d + "天" + h + "小时" : d + "天";
        if (h > 0) return m > 0 ? h + "小时" + m + "分" : h + "小时";
        if (m > 0) return m + "分钟";
        return s + "秒";
    }
    let summaryJob = null;
    function loadSummary(force) {
        const user = me.username;
        if (!user) return Promise.resolve();
        if (summaryJob?.user === user) return summaryJob.promise;
        const key = "ldh_summary_" + normUser(user), cached = readJson(key, null);
        if (!force && cached && cached.data && Date.now() - cached.at >= 0 && Date.now() - cached.at < SYNC_THROTTLE_MS && sameServiceDay(cached.at, Date.now())) {
            summary = cached.data; summaryState = "ok"; render(); return Promise.resolve();
        }
        summaryState = "loading"; render();
        const job = { user: user, promise: null };
        summaryJob = job;
        job.promise = fetchSummary(user).then(function (s) {
            if (me.username !== user) return;
            const at = Date.now(); writeJson(key, { at: at, data: s });
            summary = s; summaryState = "ok"; render();
            cacheSummarySuccess(user, s, at);
        }).catch(function () {
            if (me.username !== user) return;
            summary = null; summaryState = "fail"; render();
        }).finally(function () { if (summaryJob === job) summaryJob = null; });
        return job.promise;
    }

    function syncViaXhr(onFail) {
        if (typeof GM_xmlhttpRequest !== "function") { onFail("nogrant"); return; }
        const user = normUser(me.username);
        syncState = "syncing"; render();
        return gmFetch("https://connect.linux.do/", {
            timeout: 15000,
            headers: { "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Referer": "https://connect.linux.do/", "User-Agent": navigator.userAgent }
        }).then(function (resp) {
                if (normUser(me.username) !== user) return;
                const html = resp.responseText || "";
                if (CF_CHALLENGE_RE.test(html) && !/tl3-ring|empty-state/.test(html)) { onFail("cf"); return; }
                let doc; try { doc = new DOMParser().parseFromString(html, "text/html"); } catch (_) { onFail("err"); return; }
                const data = parseConnectRoot(doc);
                if (resp.status < 200 || resp.status >= 300) { onFail("err"); return; }
                if (data && data.account && normUser(data.account) !== user) { onFail("otheruser"); return; }
                if (data && normUser(data.account) === user && storeTL3(data, user)) { _tl3Cache = { key: "", at: 0, v: null }; syncAt = Date.now(); syncState = readTL3() ? "ok" : "otheruser"; render(); }
                else { onFail("empty"); }
        }).catch(function () { if (normUser(me.username) === user) onFail("err"); });
    }
    function openConnectTab() {
        if(!forumSideReady())return;
        const user = normUser(me.username);

        syncState = "opening"; render();

        const rawTL3 = function () {
            if (!user) return null;
            try { const s = GM_getValue("ld_tl3_" + user, ""); return s ? JSON.parse(s) : null; } catch (_) { return null; }
        };
        const before = (function () { const r = rawTL3(); return (r && r.at) || 0; })();
        const url = "https://connect.linux.do/#ldhsync=" + encodeURIComponent(me.username || "");
        let handle = null;
        try { if (typeof GM_openInTab === "function") handle = GM_openInTab(url, { active: false, insert: true, setParent: true }); } catch (_) {}
        if (!handle) { syncState = "popupblock"; render(); return; }
        let n = 0;
        const iv = setInterval(function () {
            if (normUser(me.username) !== user) { clearInterval(iv); try { handle.close(); } catch (_) {} return; }
            n++;
            const r = rawTL3();
            if (r && normUser(r.account) === user && (r.at || 0) !== before) {
                clearInterval(iv); _tl3Cache = { key: "", at: 0, v: null };
                syncAt = Date.now(); syncState = "ok"; render();
                try { if (handle.close) handle.close(); } catch (_) {}
            }
            else if (n > 120) { clearInterval(iv); syncState = "empty"; render(); }
        }, 1500);
    }

    let oauthRetrying = false;
    async function retryOauth() {
        if (oauthRetrying) return;
        oauthRetrying = true;
        try { await runArCheckin(true, true); }
        finally { oauthRetrying = false; render(); }
    }
    function sync() {
        if(!forumSideReady())return;

        if (!me.username) return;
        if (isLowTL()) { loadSummary(true); return; }
        if (syncState === "syncing" || syncState === "opening") return;
        syncViaXhr(function (reason) {
            syncState = reason; render();
            if (reason !== "otheruser") openConnectTab();
        });
    }

    function csrfMeta() { const m = document.querySelector('meta[name="csrf-token"]'); return m ? m.getAttribute("content") : ""; }
    async function getCsrf(signal, force) { let t = force ? "" : csrfMeta(); if (t) return t; try { const r = await fetchTimed("/session/csrf.json", { signal: signal, credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } }); if (r.ok) t = (await r.json()).csrf || ""; } catch (_) {} return t; }

    function initialDocumentUser() {
        if (auxiliaryChallenge() || isLoginView()) return null;
        try {
            const el = document.querySelector("#data-preloaded");
            const pre = JSON.parse(el?.getAttribute("data-preloaded") || el?.textContent || "{}");
            const raw = typeof pre.currentUser === "string" ? JSON.parse(pre.currentUser) : pre.currentUser;
            if (!raw || !/^[A-Za-z0-9_.-]{1,64}$/.test(raw.username || "")) return null;
            const level = Number(raw.trust_level);
            return { username: raw.username, trustLevel: raw.trust_level != null && Number.isInteger(level) && level >= 0 && level <= 3 ? level : null };
        } catch (_) { return null; }
    }
    async function getUser(signal, initialDocument) {
        accountError = "";
        forumRecoveryAt = Date.now();
        // 页面预载身份不能解除另一轮请求留下的 CF 标记，存在标记时必须检查实时会话。
        const documentUser = initialDocument && !forumChallenge() ? initialDocumentUser() : null;
        if (documentUser) { accountState = "authenticated"; forumAuthAt = Date.now(); return documentUser; }
        // 登录查询的上限包含跨标签排队，避免等待锁时一直占用 forumUserJob；引擎仍使用自己的停止信号。
        const lookup = signal ? null : new AbortController();
        let lookupExpired = false;
        const lookupTimer = lookup ? setTimeout(function () { lookupExpired = true; lookup.abort(); }, 20000) : null;
        try {
            const r = await fetchTimed("/session/current.json", { signal: signal || lookup.signal,
                ldhPace: running ? { deadline: startedAt + totalMs() } : {},
                credentials: "same-origin", cache: "no-store", headers: running ? forumClientHeaders() :
                    { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } });
            const body = await r.text();
            if (!r.ok) {
                let detail = "";
                try { const data = JSON.parse(body); detail = (data.errors || []).join("；"); } catch (_) {}
                accountError = "登录查询 HTTP " + r.status + (detail ? "：" + detail : "");
                writeJson("ldh_session_diagnostic", {at:Date.now(),status:r.status,retryAfter:r.headers.get("Retry-After"),message:accountError});
            }
            const challenge = isForumChallenge(r, body);
            if (challenge) {
                accountError = forumChallengeError().message;
                writeJson("ldh_session_diagnostic", {at:Date.now(),kind:"challenge",status:r.status,
                    retryAfter:r.headers.get("Retry-After"),message:accountError});
            }
            accountState = challenge ? "challenge" : r.status === 429 ? "rate_limited" : r.status === 401 ? "anonymous" : "unknown";
            if (r.ok && !challenge) {
                const u = JSON.parse(body).current_user;
                accountState = u && u.username ? "authenticated" : "anonymous";
                if(accountState === "authenticated") forumAuthAt = Date.now();
                if (u && u.username) {
                    const tl = u.trust_level == null ? null : Number(u.trust_level);
                    return { username: String(u.username), trustLevel: tl === null || isNaN(tl) ? null : tl };
                }
            }
        } catch (e) {
            if (!signal || !signal.aborted) {
                accountState = e && e.name === "ForumChallengeError" ? "challenge" : "unknown";
                accountError = lookupExpired ? "登录查询排队或请求超时，请稍后重试" : (e && e.name || "Error") + "：" + (e && e.message || "登录查询失败");
                writeJson("ldh_session_diagnostic", {at:Date.now(),message:accountError});
            }
        } finally { clearTimeout(lookupTimer); }
        return { username: "", trustLevel: null };
    }
    function accountLabel() {
        return { anonymous: "未登录", rate_limited: "接口限流", challenge: "接口待验证", unknown: "登录待确认" }[accountState] || "未登录";
    }
    // 缺失字段不等于从未读过；有明确未读证据且无历史访问证据才进入首次阅读队列。
    function topicReadState(t) {
        const u = t.topic_user || {};
        const values = [t, u].filter(function (v) { return Object.prototype.hasOwnProperty.call(v, "last_read_post_number"); })
            .map(function (v) { return v.last_read_post_number; });
        const hasRead = values.length > 0 && values.every(function (v) { return v === null || v === 0 || v === "0"; });
        const malformed = values.some(function (v) { return v !== null && (!Number.isInteger(Number(v)) || Number(v) < 0 || typeof v === "boolean"); });
        const lastRead = Math.max(0, Number(t.last_read_post_number) || 0, Number(u.last_read_post_number) || 0);
        const visited = t.visited === true || t.seen === true || !!t.last_visited_at || !!t.first_visited_at || !!u.last_visited_at || !!u.first_visited_at;
        return { lastRead: lastRead, fresh: !malformed && !visited && lastRead === 0 && (hasRead || t.unseen === true),
            visited: visited, malformed: malformed, historyKnown: values.length > 0 };
    }
    function topicReplyCount(topic) {
        const count = topic && topic.posts_count;
        // 不使用最高楼层号估算：删帖会造成楼层号空洞。缺失或异常计数也不进入队列。
        if ((typeof count !== "number" && typeof count !== "string") || !String(count).trim()) return null;
        const posts = Number(count);
        return Number.isSafeInteger(posts) && posts >= 1 ? posts - 1 : null;
    }
    function enoughTopicReplies(topic) {
        const replies = topicReplyCount(topic);
        return replies !== null && replies > MIN_TOPIC_REPLIES_EXCLUSIVE;
    }
    async function enterTopic(candidate) {
        const id = candidate.id;
        runStage = "读取主题 " + id; render();
        // 检查本身不登记访问，避免候选复核污染主题统计。
        const r = await engineFetch("/t/" + id + ".json", { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } });
        if (r.status === 404 || r.status === 410) return { ok: false };
        if (!r.ok) throw new Error("主题读取失败 HTTP " + r.status);
        const d = await r.json(), state = topicReadState(d);
        if (d.archetype && d.archetype !== "regular" || !enoughTopicReplies(d)) return { ok: false };
        const local = readLedger[id];
        const posts = (d.post_stream || {}).posts || [];
        const postCache = candidate.postCache || new Map();
        posts.forEach(function (p) { postCache.set(String(p.id), p); });
        // Discourse 仅在已有 topic_user 时返回详情的 last_read_post_number。
        // 列表的 unseen=false 只表示没有“新主题”徽标，不能据此判为读过。
        // 历史字段缺失的候选必须在详情再次确认无历史，且首帖和返回的帖子明确未读。
        const verifiedMissingHistory = candidate.verifyHistory && !state.historyKnown &&
            posts.some(function (p) { return p.post_number === 1 && p.read === false; }) &&
            posts.length > 0 && posts.every(function (p) { return p.read === false; });
        return { ok: true, fresh: (candidate.fresh || verifiedMissingHistory) && !state.malformed && !state.visited && state.lastRead === 0 && !local && !posts.some(function (p) { return p.read === true; }),
            lastRead: Math.max(candidate.lastRead, state.lastRead, Number(local && local.lastRead) || 0),
            highest: Number(d.highest_post_number || d.posts_count || 0),
            posts: posts, postCache: postCache, stream: (d.post_stream || {}).stream || [] };
    }
    async function trackTopicVisit(id) {
        // 复核通过且确有可读帖子后，才保留原脚本的访问登记。
        runStage = "登记主题 " + id; render();
        const r = await engineFetch("/t/" + id + ".json?track_visit=true", { credentials: "same-origin", cache: "no-store", headers: {
            "Accept": "application/json", "X-Requested-With": "XMLHttpRequest", "Discourse-Logged-In": "true",
            "Discourse-Present": "true", "Discourse-Track-View": "true", "Discourse-Track-View-Topic-Id": String(id), "X-CSRF-Token": csrf
        } });
        if (!r.ok) throw new Error("主题访问登记失败 HTTP " + r.status);
    }
    async function unreadPostNumbers(id, meta, limit) {
        // 按真实 stream 顺序补齐；避免初始窗口里包含尾帖时跳过中间的未读帖。
        if (!meta.postCache) meta.postCache = new Map(meta.posts.map(function (p) { return [String(p.id), p]; }));
        const ids = meta.stream.length ? meta.stream.map(String) : meta.posts.slice().sort(function (a, b) { return a.post_number - b.post_number; }).map(function (p) { return String(p.id); });
        const numbers = new Set();
        for (let i = 0; i < ids.length && numbers.size < limit && !abort; i++) {
            if (!meta.postCache.has(ids[i])) {
                const missing = ids.slice(i).filter(function (pid) { return !meta.postCache.has(pid); })
                    .slice(0, Math.min(COMMON.MAX_BATCH, limit - numbers.size));
                runStage = "读取未读帖子 · " + numbers.size + "/" + limit; render();
                const query = new URLSearchParams();
                missing.forEach(function (pid) { query.append("post_ids[]", pid); });
                const r = await engineFetch("/t/" + id + "/posts.json?" + query.toString(), { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } });
                if (!r.ok) throw new Error("未读帖子读取失败 HTTP " + r.status);
                const posts = ((await r.json()).post_stream || {}).posts || [];
                missing.forEach(function (pid) { meta.postCache.set(pid, null); });
                posts.forEach(function (p) { meta.postCache.set(String(p.id), p); });
            }
            const p = meta.postCache.get(ids[i]);
            if (!p) continue;
            const n = Number(p.post_number);
            if (Number.isInteger(n) && n > meta.lastRead && n >= 1 && p.read === false && !p.deleted_at && !p.hidden &&
                (p.post_type == null || p.post_type === 1)) numbers.add(n);
        }
        return Array.from(numbers).sort(function (a, b) { return a - b; });
    }
    function timingSettings(id) {
        return { key: "ldh_submission_clock_" + normUser(me.username), topic: String(id),
            topicRange: runSettings.topicIntervalSec, replyRange: runSettings.replyIntervalSec };
    }
    function intervalMs(range) { return randInt(Math.round(range[0] * 1000), Math.round(range[1] * 1000)); }

    async function postTimings(id, nums) {
        const p = new URLSearchParams(); p.set("topic_id", String(id)); let total = 0;
        nums.forEach(function (n) { const ms = randInt(COMMON.MSECS_MIN, COMMON.MSECS_MAX); total += ms; p.set("timings[" + n + "]", String(ms)); });
        p.set("topic_time", String(total));
        let resp, body = "", ra = "", ct = "";
        try { resp = await engineFetch("/topics/timings", { ldhPace: { timing: timingSettings(id), onDispatch: function () { sent.timingReq++; } }, method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest", "Discourse-Present": "true" }, body: p.toString() }); }
        catch (e) { if (e.name === "AbortError" || e.name === "RunDeadlineError" || e.name === "ForumChallengeError") throw e; return { kind: "neterr", message: e.message || "网络错误" }; }
        try { ra = resp.headers.get("Retry-After") || ""; } catch (_) {}
        try { ct = resp.headers.get("Content-Type") || ""; } catch (_) {}
        try { body = await resp.text(); } catch (_) {}
        return { kind: classify(resp.status, body, ra, ct), status: resp.status, retryMs: retryDelay(ra, body) };
    }
    function retryDelay(ra, body) {
        const value = String(ra || "").trim();
        const header = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Math.max(0, Date.parse(value) - Date.now()) || 0;
        let seconds = 0;
        try { seconds = Math.max(0, Number(JSON.parse(body).extras.wait_seconds) || 0); } catch (_) {}
        return Math.max(header, seconds * 1000);
    }
    function classify(status, body, ra, ct) {
        if (CF_CHALLENGE_RE.test(body || "")) return "cloudflare";
        if (status >= 200 && status < 300) return /text\/html/i.test(ct || "") ? "other" : "ok";
        if (status === 401 || status === 403) return "auth_error";
        if (status === 429) { const delay = retryDelay(ra, body); return (delay >= COMMON.HARD_BLOCK_RETRY_THRESHOLD * 1000 || /slow down/i.test(body || "") || (delay === 0 && /text\/plain/i.test(ct || ""))) ? "discourse_hard" : "discourse_soft"; }
        if (status >= 500) return "server_error";
        return "other";
    }
    function reactionState(data) {
        if (!data || typeof data !== "object") return null;
        const actions = Array.isArray(data.actions_summary) ? data.actions_summary : null;
        if (data.current_user_reaction || data.current_user_used_main_reaction === true ||
            (actions && actions.some(function (a) { return a.id === 2 && a.acted === true; }))) return true;
        return ("current_user_reaction" in data || "current_user_used_main_reaction" in data || actions) ? false : null;
    }
    async function getReacted(postId) {
        try {
            const r = await engineFetch("/posts/" + postId + ".json", { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } });
            return r.ok ? reactionState(await r.json()) : null;
        } catch (_) { return null; }
    }
    async function likeToggle(postId) {
        try {
            const r = await engineFetch("/discourse-reactions/posts/" + postId + "/custom-reactions/" + COMMON.LIKE_REACTION + "/toggle.json", { method: "PUT", credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest", "Discourse-Logged-In": "true", "Discourse-Present": "true" } });
            let reacted = null;
            try { reacted = reactionState(await r.json()); } catch (_) {}
            return { status: r.status, reacted: reacted };
        } catch (_) { return { status: 0, reacted: null }; }
    }
    function parseNames(text) {
        const seen = new Set(), names = [];
        accountFileLines(text).forEach(function (line, i) {
            if (!line.trim() || /^\s*(?:#|\/\/)/.test(line)) return;
            let name;
            try { name = loginCredentials(line).username; }
            catch (_) { throw new Error("账号文件第 " + (i + 1) + " 行格式不正确。"); }
            if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name)) throw new Error("第 " + (i + 1) + " 行需填写论坛用户名，点赞不能使用邮箱。");
            const key = normUser(name);
            if (!seen.has(key)) { seen.add(key); names.push(name); }
        });
        return names;
    }
    async function loadNames() {
        try {
            const names = parseNames(await loginReadAccounts(engineController ? engineController.signal : undefined));
            if (!names.length) throw new Error("账号文件没有可用用户名。");
            return names;
        } catch (e) {
            if (!abort) { endNote = "已跳过点赞：" + (e.message || "私库读取失败"); render(); }
            return [];
        }
    }
    async function fetchUserPosts(u) {
        async function one(f) { try { const r = await engineFetch("/user_actions.json?username=" + encodeURIComponent(u) + "&filter=" + f + "&limit=30&offset=0", { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } }); if (!r.ok) return []; const d = await r.json(); return Array.isArray(d.user_actions) ? d.user_actions : []; } catch (_) { return []; } }
        const items = (await one(4)).concat(await one(5)), out = [], seen = new Set();
        items.forEach(function (it) { if (!it || it.deleted || it.hidden || !it.topic_id || !it.post_id) return; if (!it.username || String(it.username).toLowerCase() !== u.toLowerCase()) return; const k = it.topic_id + ":" + it.post_id; if (seen.has(k)) return; seen.add(k); out.push({ topicId: String(it.topic_id), postId: String(it.post_id) }); });
        return shuffle(out);
    }

    const TOPIC_SOURCES = [
        { name: "unseen", path: "/unseen.json" },
        { name: "new", path: "/new.json" },
        { name: "latest", path: "/latest.json" },
        { name: "hot", path: "/hot.json" },
        { name: "top", path: "/top.json?period=all" }
    ];
    const pool = {
        fresh: [], seen: new Set(), sources: [], cursor: 0, exhausted: false,
        pages: 0, skipped: 0, unknown: 0, filteredReplies: 0, disabled: [],
        reset: function (keepSeen) {
            this.fresh = [];
            if (!keepSeen) { this.seen = new Set(); this.pages = 0; this.skipped = 0; this.unknown = 0; this.filteredReplies = 0; this.disabled = []; }
            this.sources = (activeMode === "fast" ? TOPIC_SOURCES : TOPIC_SOURCES.slice(0, 3)).map(function (s) {
                return { name: s.name, path: s.path, page: 0, fetched: 0, revision: sent.replies, done: false, signature: "" };
            });
            this.cursor = 0; this.exhausted = false;
        }
    };
    async function listTopics(url) {
        const r = await engineFetch(url, { credentials: "same-origin", cache: "no-store", headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" } });
        if ([404, 410, 422].indexOf(r.status) >= 0) return { unavailable: true, topics: [] };
        if (!r.ok) throw new Error("主题列表读取失败 HTTP " + r.status);
        const d = await r.json();
        if (!d.topic_list || !Array.isArray(d.topic_list.topics)) throw new Error("主题列表格式不完整，已停止");
        return { topics: d.topic_list.topics };
    }
    async function refillPool() {
        while (!pool.fresh.length && !pool.exhausted && !abort && elapsed() < totalMs()) {
            const available = pool.sources.filter(function (s) { return !s.done; });
            if (!available.length) { pool.exhausted = true; break; }
            const source = pool.sources[pool.cursor++ % pool.sources.length];
            if (source.done) continue;
            // unseen/new 会随阅读删除条目；重新从第 0 页扫描并沿用 seen 去重，防止偏移分页漏题。
            if ((source.name === "unseen" || source.name === "new") && source.revision !== sent.replies) {
                source.page = 0; source.signature = ""; source.revision = sent.replies;
            }
            runStage = "查找未读主题 · " + source.name + " 第" + (source.page + 1) + "页";
            render();
            // 服务端先过滤；仍在列表和详情复核，防止本站配置变化或删帖造成误入。
            const url = source.path + (source.path.indexOf("?") >= 0 ? "&" : "?") +
                "per_page=50&min_posts=" + (MIN_TOPIC_REPLIES_EXCLUSIVE + 2) + "&page=" + source.page;
            let result;
            try { result = await listTopics(url); }
            catch (e) {
                if (terminalRunError(e)) throw e;
                source.done = true; pool.disabled.push(source.name);
                runWarning("主题列表", source.name + " 暂不可用，尝试下一入口：" + e.message);
                continue;
            }
            if (abort) return;
            pool.pages++;
            if (result.unavailable) { source.done = true; pool.disabled.push(source.name); continue; }
            const raw = result.topics;
            const signature = raw.map(function (t) { return t.id; }).join(",");
            if (!raw.length || signature === source.signature) { source.done = true; continue; }
            source.signature = signature;
            source.page++; source.fetched++;
            // 有限扫描；资源不足时报告，不回到热门第一页反复提交。
            if (source.fetched >= 100) source.done = true;
            shuffle(raw).forEach(function (t) {
                const id = t && t.id ? String(t.id) : "";
                if (!id || pool.seen.has(id)) return;
                if (t.archetype && t.archetype !== "regular") return;
                pool.seen.add(id);
                if (!enoughTopicReplies(t)) { pool.filteredReplies++; return; }
                const state = topicReadState(t), local = readLedger[id];
                const lastRead = Math.max(state.lastRead, Number(local && local.lastRead) || 0);
                const highest = Number(t.highest_post_number || t.posts_count || 0);
                const fresh = state.fresh && !local;
                const verifyHistory = !fresh && !local && !state.historyKnown && !state.malformed && !state.visited && lastRead === 0;
                if (!fresh && !verifyHistory && lastRead === 0) { pool.unknown++; return; }
                if (highest <= lastRead) { pool.skipped++; return; }
                const candidate = { id: id, fresh: fresh, verifyHistory: verifyHistory, lastRead: lastRead, source: source.name };
                if (fresh || verifyHistory) pool.fresh.push(candidate);
                else { pool.skipped++; }
            });
        }
    }
    async function nextTopic() {
        // 只允许首次阅读主题；不足时结束，不回退到历史主题。
        if (!pool.fresh.length && !pool.exhausted) await refillPool();
        return pool.fresh.shift() || null;
    }

    let likeSlots = [], likeNames = [], likeNameIdx = 0, likeCands = [], likeDead = false;
    function buildLikeSlots(T, n) {
        const a = [];
        for (let i = 0; i < n; i++) a.push(randInt(Math.round(T * 0.02), Math.round(T * 0.95)));
        a.sort(function (x, y) { return x - y; });
        return a;
    }
    async function doOneLike() {
        for (let guard = 0; guard < 10 && !abort && !likeDead; guard++) {
            if (!likeCands.length) {
                if (likeNameIdx >= likeNames.length) { likeDead = true; return false; }
                likeCands = await fetchUserPosts(likeNames[likeNameIdx++]);
                await sleep(randInt(400, 800));
                continue;
            }
            const c = likeCands.shift();
            if (handledLikeTopics.has(c.topicId)) continue;
            const reacted = await getReacted(c.postId);
            if (abort) return false;
            if (reacted !== false) { handledLikeTopics.add(c.topicId); await sleep(250); continue; }
            // PUT 是切换操作，结果不明时不能再次点击同一候选，否则可能取消已成功的点赞。
            handledLikeTopics.add(c.topicId);
            const result = await likeToggle(c.postId);
            if (abort) return false;
            const code = result.status;
            if (code >= 200 && code < 300) {
                handledLikeTopics.add(c.topicId);
                const confirmed = result.reacted === null ? await getReacted(c.postId) : result.reacted;
                if (confirmed === true) { sent.likes++; render(); return true; }
            }
            await sleep(randInt(600, 1100));
            if (code === 429) { likeDead = true; likeSlots = []; endNote = "点赞被限流"; return false; }
            if (code === 401 || code === 403) { likeDead = true; likeSlots = []; runWarning("点赞", "HTTP " + code + "，停用本轮点赞，继续阅读"); return false; }
            runWarning("点赞", "本条点赞未确认（" + (code ? "HTTP " + code : "网络错误") + "），跳过且不重复点击");
            return false;
        }
        return false;
    }
    async function maybeLike() {
        while (likeSlots.length && !likeDead && !abort && elapsed() >= likeSlots[0]) {
            likeSlots.shift();
            await doOneLike();
        }
    }

    async function engine(mode) {
        const T = totalMs(), signal = engineController.signal, expectedUser = normUser(me.username);
        let confirmedUser = await getUser(signal);
        if (!abort && !confirmedUser.username && accountState === "unknown" && T - elapsed() > 2500) {
            runWarning("登录复核", "临时故障，稍后重试一次：" + accountError);
            await sleep(2000);
            if (!abort) confirmedUser = await getUser(signal);
        }
        if (abort) return finish("stopped", stopReason);
        if (!confirmedUser.username) {
            // 接口故障不等于退出登录：停止运行，但保留已取得的账号与等级条件。
            if (accountState === "anonymous") me = confirmedUser;
            return finish(accountState === "anonymous" ? "未登录" : "登录复核失败", accountError || accountLabel());
        }
        me = confirmedUser;
        if (expectedUser && normUser(me.username) !== expectedUser) return finish("账号变化", "当前账号已变化，请重新选择模式。");
        gmSet(LD_USER_KEY, normUser(me.username));
        csrf = await getCsrf(signal);
        if (!abort && !csrf && !forumChallenge() && T - elapsed() > 2500) {
            runWarning("CSRF", "未取得令牌，稍后重新获取一次");
            await sleep(2000);
            if (!abort) csrf = await getCsrf(signal, true);
        }
        if (abort) return finish("stopped", stopReason);
        if (!csrf) return finish("无CSRF", "未能取得 CSRF，无法提交");
        readLedger = readJson(ledgerKey(), {});
        if (!readLedger || typeof readLedger !== "object" || Array.isArray(readLedger)) readLedger = {};
        likeSlots = []; likeNames = []; likeNameIdx = 0; likeCands = []; likeDead = false;
        if (runSettings.likes > 0) {
            likeSlots = buildLikeSlots(Math.min(T, 10 * 60 * 1000), runSettings.likes);
            likeNames = shuffle((await loadNames()).filter(function (n) { return n && n.toLowerCase() !== me.username.toLowerCase(); }));
            if (!likeNames.length) likeDead = true;
        }
        pool.reset(); render();
        let readingAvailable = true, csrfRefreshed = false;
        while (!abort && elapsed() < T) {
            await maybeLike();
            if (abort || elapsed() >= T) break;
            if (!readingAvailable) {
                runStage = "阅读暂不可用，等待其他动作或计时结束"; render();
                await sleep(Math.min(1000, T - elapsed())); continue;
            }
            let candidate;
            try {
                candidate = await nextTopic();
                if (abort || elapsed() >= T) break;
                if (!candidate) {
                    readingAvailable = false;
                    runWarning("阅读", "暂无可读资源或入口不可用，保留点赞和原运行计时");
                    continue;
                }
                const meta = await enterTopic(candidate);
                if (abort || elapsed() >= T) break;
                if (!meta.ok || !meta.fresh) continue;
                const quota = randInt(runSettings.repliesPerSubmit[0], runSettings.repliesPerSubmit[1]);
                const nums = await unreadPostNumbers(candidate.id, meta, quota);
                if (!nums.length) continue;
                await trackTopicVisit(candidate.id);
                runStage = "首次阅读 · 主题 " + candidate.id + " · 本批 " + nums.length + " 篇";
                render();
                const res = await postTimings(candidate.id, nums);
                if (abort) break;
                if (res.kind !== "ok") {
                    if (res.kind === "discourse_hard" || res.kind === "discourse_soft") return finish("限流", "阅读提交被限流，停止请求并保留已完成动作。");
                    if (res.kind === "cloudflare") return finish("验证", "遇到验证页面，停止请求并保留已完成动作。");
                    if (res.status === 401) return finish("登录失效", "登录已失效，停止请求并保留已完成动作。");
                    if (res.status === 403 && !csrfRefreshed) {
                        csrfRefreshed = true;
                        const token = await getCsrf(signal, true);
                        if (token) csrf = token;
                    }
                    // 不确定的 POST 不计成功、不重发，并跨运行隔离该主题；仍可处理其他主题/点赞。
                    if (res.kind === "neterr" || res.kind === "server_error" || res.kind === "other") {
                        readLedger[candidate.id] = { lastRead: 0, at: Date.now(), uncertain: true };
                        writeJson(ledgerKey(), readLedger);
                    }
                    runWarning("阅读提交", "主题 " + candidate.id + " 已跳过：" +
                        (res.status ? "HTTP " + res.status + "，" : "") + (res.message || res.kind));
                    await sleep(Math.min(2000, Math.max(0, T - elapsed()))); continue;
                }
                batchEvidence.push({topic:candidate.id,quota:quota,actual:nums.length,at:Date.now()});
                sent.replies += nums.length;
                processedTopics.add(candidate.id); sent.processed++; sent.topics++;
                meta.lastRead = Math.max(meta.lastRead, nums[nums.length - 1]);
                saveRead(candidate.id, meta.lastRead); render();
            } catch (e) {
                if (terminalRunError(e)) throw e;
                runWarning("主题读取", (candidate ? "主题 " + candidate.id + "：" : "") + (e.message || String(e)));
                await sleep(Math.min(2000, Math.max(0, T - elapsed())));
            }
        }
        finish(abort ? "stopped" : "timeout", abort ? stopReason : "已到设定运行时间");
    }

    function finish(reason, note) {
        if (!running) return;
        if (stopKind) { reason = stopKind; note = stopReason; }
        const used = Math.min(elapsed(), totalMs());
        const mode = activeMode;
        running = false; abort = true; finishedOnce = true;
        if (uiTimer) { clearInterval(uiTimer); uiTimer = null; }
        if (deadlineTimer) { clearTimeout(deadlineTimer); deadlineTimer = null; }
        if (engineController) { engineController.abort(); engineController = null; }
        wakeAll(); frozenTimer = "⏱ " + mmss(used); endNote = note || ""; activeMode = "";
        document.documentElement.removeAttribute("data-ldh-run-until");
        writeJson("ld_helper_last", { version: "1.4.1", user: normUser(me.username), at: Date.now(), startedAt: startedAt, mode: mode, reason: reason, success: anyActionDone(),
            warnings: runWarnings.slice(), settings: Object.assign({}, runSettings), sent: Object.assign({}, sent), batches:batchEvidence.slice(), requests:requestEvidence.slice(),
            scan: { pages: pool.pages, skipped: pool.skipped, unknown: pool.unknown, filteredReplies: pool.filteredReplies, minRepliesExclusive: MIN_TOPIC_REPLIES_EXCLUSIVE }, frozen: frozenTimer, endNote: endNote });
        restoreButtons(); resumeIdleWork(); render();
    }
    function validSettings(values) {
        if (!values || typeof values !== "object") return null;
        const result = {};
        for (const key of ["topicIntervalSec", "replyIntervalSec", "repliesPerSubmit"]) {
            const range = values[key];
            if (!Array.isArray(range) || range.length !== 2 || !range.every(function (n) {
                return typeof n === "number" && Number.isFinite(n) && n >= 1 && n <= 86400;
            }) || range[0] > range[1]) return null;
            result[key] = range.slice();
        }
        if (typeof values.minutes !== "number" || !Number.isFinite(values.minutes)) return null;
        result.minutes = values.minutes;
        // 兼容已有自动化传入的固定点赞次数；顶部按钮配置统一使用区间。
        const likes = typeof values.likes === "number" ? [values.likes, values.likes] : values.likes;
        if (!Array.isArray(likes) || likes.length !== 2 || !likes.every(function (n) {
            return Number.isInteger(n) && n >= 0 && n <= 1000;
        }) || likes[0] > likes[1]) return null;
        result.likes = likes.slice();
        if (!result.repliesPerSubmit.every(function(n){return Number.isInteger(n) && n >= 1 && n <= 500;}) ||
            result.minutes < 0.1 || result.minutes > 10080) return null;
        return result;
    }
    function sampleRunSettings(values) {
        const settings = validSettings(values);
        if (!settings) return null;
        settings.likesRange = settings.likes.slice();
        settings.likes = randInt(settings.likesRange[0], settings.likesRange[1]);
        return settings;
    }
    function startMode(mode, settings) {
        if (running) { if (mode === activeMode) stopEngine(); return; }
        if (!MODES[mode]) return;
        if (!me.username && !forumChallenge()) { endNote = accountLabel() + "，请先登录或点同步重试。"; finishedOnce = true; render(); return; }
        runSettings = sampleRunSettings(settings || MODE_SETTINGS[mode]);
        if (!runSettings) { endNote = "顶部运行参数无效，请检查区间、数量和时间。"; finishedOnce = true; render(); return; }
        endNote = ""; runStage = "正在确认登录"; frozenTimer = ""; running = true; abort = false; activeMode = mode; startedAt = Date.now();
        engineController = new AbortController(); consecutiveErrors = 0; stopReason = ""; stopKind = "";
        batchEvidence = []; requestEvidence = []; runWarnings = []; sent.topics = 0; sent.replies = 0; sent.likes = 0; sent.timingReq = 0; sent.processed = 0; handledLikeTopics.clear(); processedTopics.clear();
        document.documentElement.setAttribute("data-ldh-run-until", String(startedAt + totalMs()));
        deadlineTimer = setTimeout(function () { stopEngine("已到设定运行时间", "timeout"); }, totalMs());
        suspendIdleWork(); markButtons(mode);
        if (uiTimer) clearInterval(uiTimer);
        uiTimer = setInterval(render, 1000); render();
        // 同一账号的标签页不能同时挑选首次主题，避免两边复核后重复提交。
        const job = navigator.locks && navigator.locks.request ? navigator.locks.request(
            "ldh-run", { ifAvailable: true }, function (lock) {
                if (!lock) return finish("其他标签运行中", "当前账号已有标签运行，请等待结束。");
                return engine(mode);
            }) : Promise.reject(new Error("浏览器不支持跨标签页运行锁。"));
        job.catch(function (e) {
            const reason = e.name === "RunDeadlineError" ? "timeout" : e.name === "AbortError" ? "stopped" : "异常";
            finish(reason, stopReason || (reason === "timeout" ? "已到设定运行时间" : e.message || String(e)));
        });
    }

    function arSuccessText() {
        return gmGet(AR.REWARDKEY, "") === todayStr() ? "签到成功" : "今日登录签到已处理，接口未确认新增签到奖励";
    }
    let agentJob = null;
    function runArCheckin(force, manual) {
        const user = normUser(me.username);
        if (agentJob) return agentJob.user === user ? agentJob.promise : agentJob.promise.catch(function () {}).then(function () {
            if (normUser(me.username) !== user) return { cancelled: true };
            return runArCheckin(force, manual);
        });
        const job = { user: user, promise: null };
        agentJob = job;
        let pending;
        try { pending = runSharedAuxiliary('agent', function () { return runArCheckinOnce(force, manual); }, {manual:!!force}); } catch (error) { pending = Promise.reject(error); }
        job.promise = Promise.resolve(pending).catch(function (error) {
            if (normUser(me.username) !== user) return;
            arState = error?.sideDeferred ? "idle" : "fail"; arText = error?.message || String(error); arBal = "";
            if (!error?.sideDeferred) saveArNote("fail", arText, "");
            render();
            if (error?.sideDeferred) return { deferred: true };
        }).finally(function () { if (agentJob === job) agentJob = null; });
        return job.promise;
    }
    function runArCheckinOnce(force, manual) {
        manual = manual === undefined ? !!force : manual === true;
        const expectedUser = normUser(me.username);
        if(!forumSideReady())return Promise.resolve({ deferred: true });
        if (!me.username) return Promise.resolve();
        if (arState === "running") return Promise.resolve();
        if (!manual && getNoOauth(me.username)) {
            arState = "nooauth"; arText = NO_OAUTH_MSG; arBal = "";
            return Promise.resolve();
        }
        const today = todayStr();
        const signedToday = gmGet(AR.DAYKEY, "") === today;
        const balToday = gmGet(AR.BALDAY, "") === today;

        if (!force && signedToday && balToday) {

            const saved = loadArNote();
            if (saved && saved.bal) { arState = saved.state; arText = saved.text; arBal = saved.bal; }
            else { arState = "ok"; arText = arSuccessText(); arBal = gmGet(AR.BALKEY, "") || ""; }
            render(); return Promise.resolve();
        }

        if (!force && signedToday) {

            arState = "running"; arText = "读取余额中…"; arBal = ""; render();
            return arBalance(null, { retries: 3 }).then(function (bal) {
                if (normUser(me.username) !== expectedUser) return;
                agentObservedAt = Date.now();
                rememberForumSuccess(expectedUser, { agent: bal, value_times: { agent: agentObservedAt } });
                arState = "ok"; arText = arSuccessText(); arBal = bal;
                gmSet(AR.BALKEY, bal); gmSet(AR.BALDAY, today);
                saveArNote(arState, arText, arBal);
                render();
            }).catch(function (e) {

                if (normUser(me.username) !== expectedUser) return;
                arState = "pending"; arBal = "";
                arText = "今日登录签到已处理，余额读取失败：" + ((e && e.message) || e) + "，点击重试";
                saveArNote("pending", arText, "");
                render();
            });
        }

        arState = "running"; arText = "签到中…"; arBal = ""; render();

        return arCheckin(function (s) { if (normUser(me.username) === expectedUser) arText = s; }, manual).then(function (r) {
            if (normUser(me.username) !== expectedUser) throw new Error("论坛账号已变化");
            if (r && r.checkedIn) gmSet(AR.REWARDKEY, today);
            const checkinText = arSuccessText();

            gmSet(AR.DAYKEY, today);

            return arBalance(r && r.user, { waitFirst: 800, retries: 3 }).then(function (bal) {
                if (normUser(me.username) !== expectedUser) throw new Error("论坛账号已变化");
                arState = "ok"; arText = checkinText; arBal = bal;
                agentObservedAt = Date.now();
                const patch = { agent: bal, value_times: { agent: agentObservedAt } };
                if (manual) { clearNoOauth(expectedUser, agentObservedAt); patch.no_oauth = false; patch.oauth_at = agentObservedAt; patch.agent_manual_recovered = true; }
                rememberForumSuccess(expectedUser, patch);
                gmSet(AR.BALKEY, bal); gmSet(AR.BALDAY, today);
                saveArNote(arState, arText, arBal);
                render();
            }).catch(function (e) {
                if (normUser(me.username) !== expectedUser) return;
                arState = "pending"; arBal = "";
                arText = "今日登录签到已处理，余额读取失败：" + ((e && e.message) || e) + "，点击重试";
                saveArNote("pending", arText, "");
                render();
            });
        }).catch(function (e) {
            if (normUser(me.username) !== expectedUser) return;
            if (e?.sideDeferred) { arState = "idle"; arText = e.message; arBal = ""; render(); return { deferred: true }; }
            if (e && e.noOauth) {
                saveNoOauth(me.username, "agentrouter", me.trustLevel);
                arState = "nooauth"; arText = NO_OAUTH_MSG; arBal = "";
                render(); return;
            }
            arState = "fail"; arText = (e && e.message) || String(e); arBal = "";
            saveArNote("fail", arText, "");
            render();
        });
    }

    function pullSideBalance() {
        if (idleSuspended) return;
        if (getNoOauth(me.username)) return;

        try {
            const v = JSON.parse(gmGet(AR.SIDEKEY, "null"));
            if (!v || !v.bal || !arUid() || !v.uid || Number(v.uid) !== arUid()) return;
            if (Date.now() - Number(v.at || 0) > 30 * 60 * 1000) return;
            if (!sameServiceDay(Number(v.at || 0), Date.now()) || !/^\$\d+(?:\.\d+)?$/.test(String(v.bal))) return;
            if (v.at <= agentObservedAt) return;
            agentObservedAt = v.at;
            rememberForumSuccess(me.username, { agent: v.bal, value_times: { agent: v.at } });
            if (v.bal === arBal) return;
            arBal = v.bal;
            gmSet(AR.BALKEY, v.bal); gmSet(AR.BALDAY, todayStr());

            if (arState === "pending") { arState = "ok"; arText = arSuccessText(); }
            if (arState === "ok") saveArNote(arState, arText, arBal);
            render();
        } catch (_) {}
    }

    function mSpan(label, m) { if (!m) return ""; const ok = (m.c || 0) >= (m.r || 0); return '<span style="color:' + (ok ? "#8fe0b0" : "#ff8a8a") + ';">' + label + fmtNum(m.c) + "/" + fmtNum(m.r) + "</span>"; }

    function complianceFor(row) {
        const raw = readTL3();
        if (!raw || raw.locked || !raw.compliance) return "";
        const c = raw.compliance, v = [];
        if (row === 2) {
            if (c.reported_posts > 0) v.push("被举报" + c.reported_posts);
        } else {
            if (c.users_reported > 0) v.push("举报" + c.users_reported);
            if (c.muted > 0) v.push("禁言" + c.muted);
            if (c.banned > 0) v.push("封禁" + c.banned);
        }
        return v.length ? ' <span style="color:#ff8a8a;">⚠' + v.join(" ") + "</span>" : "";
    }
    function rowsForPanel() {
        if (!me.username) return ["登录后显示等级与阅读进度", "三个模式均可设置间隔、上传量和时间"];
        if (forumOnly()) return ["仅论坛模式 · 等级/摘要已跳过", ""];
        if (isLowTL()) {
            if (summary) {
                return [
                    "访问" + (summary.visitDays ?? "？") + "天 阅读时间" + fmtDur(summary.timeRead) + " 浏览话题" + fmtK(summary.topicsEntered),
                    "已读帖子" + fmtK(summary.postsRead) + " 创建话题" + (summary.topicsCreated ?? "？") + " 创建帖子" + (summary.postsCreated ?? "？")
                ];
            }
            if (summaryState === "loading") return ["摘要读取中…", ""];
            return ["摘要读取失败，点⟳重试", ""];
        }

        const raw = readTL3();
        if (!raw) {
            const s = syncState === "syncing" ? "（后台同步中…）" : syncState === "opening" ? "（正在打开 connect 同步…）" : syncState === "popupblock" ? "（弹窗被拦，允许本站弹窗后再点⟳）" : syncState === "otheruser" ? "（connect 登录的是别的账号，用本号登录）" : syncState === "nogrant" ? "（缺跨域权限，去油猴放行 connect）" : "（点右上 ⟳ 同步，会自动开一次 connect）";
            return ["等级3 未同步", s];
        }
        if (raw.locked) return ["等级0/1 未到2级，暂时看不到进度", "达到2级后 connect 才显示明细"];
        const m = raw.metrics || {};
        const c2 = complianceFor(2), c3 = complianceFor(3);

        const A = c2
            ? [mSpan("访", m.visit_days), mSpan("题", m.topics_viewed), mSpan("帖", m.posts_viewed), mSpan("复", m.topics_replied)].filter(Boolean).join(" ")
            : [mSpan("访问", m.visit_days), mSpan("话题", m.topics_viewed), mSpan("帖子", m.posts_viewed), mSpan("回复", m.topics_replied)].filter(Boolean).join(" ");
        const B = c3
            ? [mSpan("赞", m.likes_given), mSpan("获", m.likes_received), mSpan("赞天", m.liked_days), mSpan("赞人", m.liked_by_users)].filter(Boolean).join(" ")
            : [mSpan("点赞", m.likes_given), mSpan("获赞", m.likes_received), mSpan("获赞天数", m.liked_days), mSpan("获赞用户", m.liked_by_users)].filter(Boolean).join(" ");
        return [(A || "等级3 数据不全，去 connect 刷新") + c2, (B || "—") + c3];
    }

    const SP3 = "&nbsp;&nbsp; ";

    function tlBadge() {
        if (!me.username) return "";
        const tl = me.trustLevel;
        if (tl === null) return '<span style="color:#aaa;">' + SP3 + 'TL?</span>';
        return '<span style="color:#8fe0b0;">' + SP3 + "TL" + tl + "</span>";
    }

    function ldcSpan(user, saved) {
        const only=forumOnly(), value=!only && user ? todayLdcBalance(user,saved) : "";
        let state=ldc.state;
        if (only) state="idle";
        else if (state==="idle" || state==="ok") state=value?"ok":"idle";
        const pending = !forumSurfaceReady() || !forumStableAt || Date.now() - forumStableAt < 8000 || !forumAuthAt;
        const hint=only?"本次仅处理论坛":ldc.msg && ldc.state!=="ok"?ldc.msg:
            value?"当天已核验的 Credit 积分":pending?"论坛就绪后读取 Credit 积分":
            managedByPython()&&!sideAllowed?"等待 Python 调用":"可用 LINUX DO Credits";
        return '<span id="ldh_ldc" data-ldc-state="'+esc(state)+'" style="cursor:pointer;color:'+(value?"#8fe0b0":"#888")+
            ';" title="'+esc(hint+(only?"":"；点击刷新"))+'">'+SP3+"LDC："+esc(value||"?")+"</span>";
    }

    function arSpan(user, saved) {
        const only=forumOnly(), denied=user && !oauthRetrying && getNoOauth(user);
        const value=!only && !denied ? saved.agent : "";
        const pending = !forumSurfaceReady() || !forumStableAt || Date.now() - forumStableAt < 8000 || !forumAuthAt;
        const hint=only?"本次仅处理论坛":denied?NO_OAUTH_MSG:
            arState!=="idle" && arState!=="ok" && arText?arText:value?"当天已核验的 Agent 余额":
            pending?"论坛就绪后自动读取 Agent":managedByPython()&&!sideAllowed?"等待 Python 调用":
            forumSideTask?.user===user&&!forumSideTask.agent?"等待 LDC 完成后自动读取 Agent":"Agent 余额";
        return '<span id="ldh_arbal" style="cursor:pointer;color:'+(value?"#8fe0b0":"#888")+
            ';" title="'+esc(hint+(only?"":"；点击刷新"))+'">'+SP3+"Agent："+esc(value||"?")+"</span>";
    }

    const START_FAIL = ["未登录", "无CSRF"];
    function progressText() {
        // 数量保持单行；详细结束原因保留在悬浮提示和本地运行记录中。
        return (running ? "脚本开始：" : "脚本结束：") + "主题 " + sent.topics +
            " · 回复 " + sent.replies + " · 点赞 " + sent.likes;
    }



    const ERR_MAXLEN = 22;
    function collectErrors() {
        if (forumOnly()) return [];
        const list = [];

        if (arState === "fail") list.push({ t: "Agent：" + (arText || "签到失败"), full: arText || "签到失败" });
        if (ldc.state === "fail" || ldc.state === "level_required") list.push({ t: "LDC：" + (ldc.msg || "读取失败"), full: ldc.msg || "读取失败" });
        else if (ldc.state === "mismatch") list.push({ t: "LDC：账号不符", full: ldc.msg || "论坛账号与 Credit 账号不同" });
        if (getAnyBan(me.username)) list.push({ t: "any：已被封禁", full: "AnyRouter 账号已被封禁" });
        if (!isLowTL() && !readTL3() && (syncState === "cf" || syncState === "err" || syncState === "empty" || syncState === "nogrant" || syncState === "otheruser" || syncState === "popupblock")) {
            list.push({ t: "等级同步失败", full: "connect 等级进度同步失败（syncState=" + syncState + "）" });
        }
        if (isLowTL() && summaryState === "fail") list.push({ t: "摘要读取失败", full: "summary.json 读取失败" });
        return list;
    }
    function errorLine() {
        const list = collectErrors();
        if (!list.length) return "";
        const joined = list.map(function (x) { return x.t; }).join(" / ");

        const full = list.map(function (x) {
            return (x.full && x.t.indexOf(x.full) < 0) ? x.t + "（" + x.full + "）" : x.t;
        }).join("\n");
        const shown = joined.length > ERR_MAXLEN ? joined.slice(0, ERR_MAXLEN) + "…" : joined;
        return '<span style="color:#ff8a8a;" title="' + esc(full) + '">' + esc(shown) + "</span>";
    }
    function fitAccountRow(row) {
        const width = row?.clientWidth;
        if (!width) return;
        row.style.display = "";
        row.style.flexWrap = "";
        row.style.height = "14px";
        row.style.fontSize = "9px";
        const fullWidth = row.scrollWidth;
        if (fullWidth <= width) return;
        row.style.fontSize = Math.max(8, Math.floor((width - 2) * 900 / fullWidth) / 100) + "px";
        if (row.scrollWidth <= width) return;
        const name = document.getElementById("ldh_username");
        if (!name) return;
        row.style.display = "flex";
        name.style.minWidth = "0";
        name.style.overflow = "hidden";
        name.style.textOverflow = "ellipsis";
        for (const node of row.children) if (node !== name) node.style.flex = "none";
        if (row.scrollWidth > width) {
            row.style.flexWrap = "wrap";
            row.style.height = "auto";
        }
    }
    function render() {
        const r1 = document.getElementById("ldh_r1"); if (!r1) return;
        document.documentElement.setAttribute("data-ldh-account-state", accountState);
        ["ldh_r2", "ldh_r3", "ldh_r4"].forEach(function (id) { const row = document.getElementById(id); if (row && row.hidden) row.hidden = false; });
        const M = MODES[activeMode];
        const timer = running && M ? "⏱ " + mmss(Math.min(elapsed(), totalMs())) : frozenTimer;

        const nameHtml = me.username ? '<span id="ldh_username" style="cursor:pointer;color:inherit;" title="点击更新全部账号信息并同步网站">' + esc(me.username) + "</span>" : '<span style="color:#ff8a8a;">' + esc(accountLabel()) + "</span>";
        const user = accountState==="authenticated" ? normUser(me.username) : "";
        const saved = user ? currentForumSuccess(user) : {};
        const youth = user && getNoOauth(user);
        const sideHtml = youth
            ? '<span style="color:#eac879;" title="'+esc(NO_OAUTH_MSG)+'">'+SP3+'青春版</span>' + anyBalanceSpan(true)
            : arSpan(user,saved) + anyBalanceSpan();
        const accountHtml = nameHtml + tlBadge() + ldcSpan(user,saved) + sideHtml;
        if (r1._ldhAccountHtml !== accountHtml) {
            r1.innerHTML = accountHtml;
            fitAccountRow(r1);
            r1._ldhAccountHtml = accountHtml;
            const bindUser = document.getElementById("ldh_username");
            if (bindUser) bindUser.addEventListener("click", refreshAllAndUpload);
            const bindLdc = document.getElementById("ldh_ldc");
            if (bindLdc && !forumOnly()) bindLdc.addEventListener("click", function () { refreshCredit(true); });
            const bindAr = document.getElementById("ldh_arbal");
            if (bindAr && !forumOnly()) bindAr.addEventListener("click", function () {

                runArCheckin(true, true);
            });
            const bindAny = document.getElementById("ldh_any_balance");
            if (bindAny) bindAny.addEventListener("click", function () { refreshAnyBalance(); });
        }
        if (getNoOauth(me.username)) r1.setAttribute("data-nooauth", "1");
        else r1.removeAttribute("data-nooauth");

        const rows = rowsForPanel();
        document.getElementById("ldh_r2").innerHTML = rows[0];
        document.getElementById("ldh_r3").innerHTML = rows[1];

        const r4 = document.getElementById("ldh_r4");
        r4.title = (runSettings ? "本次：主题间隔 " + runSettings.topicIntervalSec.join("–") + " 秒，回复间隔 " + runSettings.replyIntervalSec.join("–") + " 秒，每个主题随机抽取 " + runSettings.repliesPerSubmit.join("–") + " 篇上限（不足按实际），点赞上限 " + runSettings.likes + " 次（配置 " + runSettings.likesRange.join("–") + "），运行 " + runSettings.minutes + " 分钟。\n" : "") + "首读＝没有历史阅读记录的候选首次提交成功；帖＝实际返回的未读帖子提交成功（含首帖）。处理主题 " + sent.processed + "；实际升级增量以论坛同步为准。" + (endNote ? "\n" + endNote : "");
        if (running) r4.title += "\n当前：" + (runStage || "正在准备");
        if (runWarnings.length) r4.title += "\n最近提示：" + runWarnings[runWarnings.length - 1].message;
        const notice = document.getElementById("ldh_notice");
        if (notice) { notice.textContent = ""; notice.hidden = true; }
        if (running || finishedOnce) {

            const showNote = !running && endNote && START_FAIL.indexOf(endNote) >= 0;
            const note = showNote ? ' <span style="color:#ff8a8a;">·' + esc(endNote) + "</span>" : "";
            const timerHtml = timer?'<span id="ldh_timer" style="flex:none;color:#8fe0b0;margin-left:8px;">'+esc(timer)+"</span>":"";
            r4.innerHTML = '<span style="display:flex;justify-content:space-between;align-items:center;"><span style="overflow:hidden;text-overflow:ellipsis;">'+progressText()+note+"</span>"+timerHtml+"</span>";
        } else {

            r4.innerHTML = "";
        }

        if (running) return;

        const sy = document.getElementById("ldh_sync");
        if (sy) {
            if (isLowTL()) {
                sy.textContent = summaryState === "loading" ? "读取中…" : summary ? "✓摘要" : "⟳摘要";
                sy.style.color = summaryState === "fail" ? "#ff8a8a" : "#8fe0b0";
            } else {
                const failed = (syncState === "cf" || syncState === "err" || syncState === "empty" || syncState === "login" || syncState === "nogrant" || syncState === "otheruser" || syncState === "popupblock");
                const hasData = !!readTL3();
                sy.textContent = (syncState === "syncing" || syncState === "opening") ? "同步中…" : (failed && !hasData) ? "⟳重试" : (syncState === "ok" || hasData) ? "✓已同步" : "⟳同步";
                sy.style.color = (failed && !hasData) ? "#ff8a8a" : "#8fe0b0";
            }
        }

    }
    function markButtons(mode) {
        MODE_KEYS.forEach(function (m) {
            const b = document.getElementById("ldh_" + m); if (!b) return;
            if (m === mode) { b.textContent = "停止"; b.style.background = "#8a3a3a"; b.disabled = false; b.style.opacity = "1"; }
            else { b.disabled = true; b.style.opacity = "0.5"; }
        });
    }
    function restoreButtons() {
        MODE_KEYS.forEach(function (m) {
            const b = document.getElementById("ldh_" + m); if (!b) return;
            b.textContent = MODES[m].name; b.disabled = false; b.style.opacity = "1"; b.style.background = MODES[m].color;
        });
    }

    let manualMin = false, composerMin = false;
    const PANEL_DEF = { left: "16px", bottom: "18px" };
    function resetPos(p) {
        if (!p) return;
        try { sessionStorage.removeItem("ldh_pos"); } catch (_) {}
        p.style.left = PANEL_DEF.left;
        p.style.top = "auto";
        p.style.bottom = PANEL_DEF.bottom;
    }

    function applyMin() {
        const body = document.getElementById("ldh_body"), ic = document.getElementById("ldh_min"), p = document.getElementById("ldh_panel");
        const collapsed = manualMin || composerMin;
        if (body) body.style.display = collapsed ? "none" : "block";
        if (body && !collapsed) fitAccountRow(document.getElementById("ldh_r1"));
        if (ic) ic.textContent = collapsed ? "＋" : "－";
        if (p) {
            p.style.height = collapsed ? UI.COLLAPSED_HEIGHT + "px" : "auto";
            if (composerMin) {
                p.style.transform = "none";
                const r = p.getBoundingClientRect();
                const shift = Math.max(0, Math.min(UI.COMPOSER_SHIFT, window.innerWidth - r.right - 4));
                p.style.transform = "translateX(" + shift + "px)";
            } else { p.style.transform = "none"; }
        }
    }
    function toggleMin() { manualMin = !manualMin; try { sessionStorage.setItem("ldh_min", manualMin ? "1" : "0"); } catch (_) {} applyMin(); }
    function savePos(p) { try { sessionStorage.setItem("ldh_pos", JSON.stringify({ left: p.style.left, bottom: p.style.bottom })); } catch (_) {} }
    function restorePos(p) {
        try {
            const q = JSON.parse(sessionStorage.getItem("ldh_pos") || "null");
            if (!q || !q.left || !q.bottom) return;
            const L = parseFloat(q.left), B = parseFloat(q.bottom);
            if (!isFinite(L) || !isFinite(B) || L < 0 || B < 0 ||
                L > window.innerWidth - 60 || B > window.innerHeight - 24) { resetPos(p); return; }
            p.style.left = q.left; p.style.bottom = q.bottom; p.style.top = "auto";
        } catch (_) { resetPos(p); }
    }
    function enableDrag(p, handle) {
        let armed = false, dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
        const THRESH = 3;
        handle.addEventListener("mousedown", function (e) {
            if (e.target.closest("button") || e.target.closest("a")) return;
            if (e.target.closest("#ldh_sync") || e.target.closest("#ldh_min")) return;
            if (e.button !== 0) return;
            const r = p.getBoundingClientRect();
            ox = r.left;
            oy = window.innerHeight - r.bottom;
            sx = e.clientX; sy = e.clientY;
            armed = true; dragging = false;
        });
        document.addEventListener("mousemove", function (e) {
            if (!armed) return;
            const dx = e.clientX - sx, dy = e.clientY - sy;
            if (!dragging) { if (Math.abs(dx) < THRESH && Math.abs(dy) < THRESH) return; dragging = true; }
            let nx = ox + dx, nb = oy - dy;
            nx = Math.max(0, Math.min(window.innerWidth - 60, nx));
            nb = Math.max(0, Math.min(window.innerHeight - 24, nb));
            p.style.left = nx + "px";
            p.style.bottom = nb + "px";
        });
        document.addEventListener("mouseup", function () {
            if (armed && dragging) savePos(p);
            armed = false; dragging = false;
        });
    }
    function composerOpen() {
        const root = document.querySelector("#reply-control");
        return !!root && root.classList.contains("open") && (root.classList.contains("composer-action-create-topic") || root.classList.contains("composer-action-reply"));
    }

    let composerMo = null, composerTimer = null;
    function watchComposer() {
        if (composerMo) return;
        function syncC() { const open = composerOpen(); if (open !== composerMin) { composerMin = open; applyMin(); } }
        composerMo = new MutationObserver(function () {
            if (composerTimer) return;
            composerTimer = setTimeout(function () { composerTimer = null; syncC(); }, 150);
        });
        try { composerMo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] }); } catch (_) {}
        syncC();
    }
    function stopWatchComposer() {
        if (composerMo) { try { composerMo.disconnect(); } catch (_) {} composerMo = null; }
        if (composerTimer) { clearTimeout(composerTimer); composerTimer = null; }
    }

    let idleSuspended = false;
    function suspendIdleWork() {
        idleSuspended = true;
        stopWatchComposer();
        if (composerMin) { composerMin = false; applyMin(); }
    }
    function resumeIdleWork() {
        idleSuspended = false;
        watchComposer();
    }

    const INVITE = {
        TIMEOUT_MS: 20000,
        URL_RE: /^https:\/\/linux\.do\/invites\/[A-Za-z0-9_-]+(?:[/?#].*)?$/i,
        NOT_LOGIN: "尚未登录 Linux.do，请登录后再试。",
        NO_PERM: "无邀请权限，当前账号不能获取邀请链接。",
        RETRY_FLOW: "ldh_invite_retry_flow_",
        RETRY_TIMEOUT: 70000
    };

    const LDH_TOAST_ID = "ldh_toast";
    let inviteBusy = false, ldhToastTimer = null;

    function ldhToast(msg, type, sticky) {
        let box = document.getElementById(LDH_TOAST_ID);
        if (!box) {
            box = document.createElement("div");
            box.id = LDH_TOAST_ID;
            box.addEventListener("click", function () { ldhToastHide(); });
            document.body.appendChild(box);
        }
        const bg = type === "error" ? "#c62828" : type === "info" ? "#4a5568" : "#16883d";
        box.style.cssText = "position:fixed;left:50%;bottom:76px;z-index:2147483647;transform:translateX(-50%);" +
            "box-sizing:border-box;width:max-content;max-width:min(780px,calc(100vw - 32px));" +
            "padding:11px 16px;border-radius:8px;color:#fff;background:" + bg + ";" +
            "box-shadow:0 4px 18px rgba(0,0,0,.28);font-size:14px;line-height:1.55;" +
            "text-align:center;overflow-wrap:anywhere;cursor:pointer;";
        box.textContent = msg;
        box.hidden = false;
        if (ldhToastTimer) { clearTimeout(ldhToastTimer); ldhToastTimer = null; }
        if (!sticky) ldhToastTimer = setTimeout(ldhToastHide, type === "error" ? 15000 : 9000);
    }
    function ldhToastHide() {
        if (ldhToastTimer) { clearTimeout(ldhToastTimer); ldhToastTimer = null; }
        const box = document.getElementById(LDH_TOAST_ID);
        if (box) box.hidden = true;
    }

    function inviteFetch(url, options) {
        return fetchTimed(url, Object.assign({ credentials: "same-origin", cache: "no-store" }, options || {}))
            .catch(function (e) { throw new Error(/超时/.test(e.message || "") ? "请求超时，请检查网络后重试。" : "网络错误，请检查网络后重试。"); });
    }
    async function inviteRead(resp) {
        let text = "";
        try { text = await resp.text(); } catch (_) {}
        let data = null;
        try { data = JSON.parse(text); } catch (_) {}
        return { data: data, text: text };
    }

    function inviteErrMsg(data, text, status) {
        const cands = (Array.isArray(data && data.errors) ? data.errors : [])
            .concat([data && data.error, data && data.message, data && data.failed, data && data.exception]);
        for (let i = 0; i < cands.length; i++) {
            const s = String(cands[i] == null ? "" : cands[i]).replace(/\s+/g, " ").trim();
            if (s) return s;
        }
        const plain = String(text || "").replace(/\s+/g, " ").trim();
        if (plain && plain.charAt(0) !== "<") return plain.slice(0, 300);
        if (status === 401) return INVITE.NOT_LOGIN;
        if (status === 403 || status === 404) return INVITE.NO_PERM;
        return "Linux.do 请求失败（HTTP " + status + "）。";
    }
    function inviteUrlOf(v) {
        const s = String(v == null ? "" : v).replace(/\s+/g, " ").trim();
        return INVITE.URL_RE.test(s) ? s : "";
    }

    async function inviteCurrentUser() {
        const r = await inviteFetch("/session/current.json", {
            headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" }
        });
        if (r.status === 401 || r.status === 404) throw new Error(INVITE.NOT_LOGIN);
        const rd = await inviteRead(r);
        if (!r.ok) throw new Error(inviteErrMsg(rd.data, rd.text, r.status));
        const u = (rd.data && (rd.data.current_user || rd.data.currentUser)) || null;
        const name = String((u && (u.username_lower || u.username)) || "").trim().toLowerCase();
        if (!name) throw new Error(INVITE.NOT_LOGIN);
        return { username: name, staff: !!(u && u.staff), trustLevel: Number.isInteger(u.trust_level) ? u.trust_level : null };
    }

    function invitePickPending(list) {
        if (!Array.isArray(list)) return "";
        for (let i = 0; i < list.length; i++) {
            const it = list[i], link = inviteUrlOf(it && it.link);
            if (!link) continue;
            if (it.expired || it.revoked || it.invalidated_at || it.revoked_at) continue;
            const expires = it.expires_at ? Date.parse(it.expires_at) : null;
            if (expires !== null && (!Number.isFinite(expires) || expires <= Date.now())) continue;
            const used = Number(it.redemption_count == null ? 0 : it.redemption_count);
            const max = Number(it.max_redemptions_allowed == null ? 1 : it.max_redemptions_allowed);
            if (Number.isFinite(used) && Number.isFinite(max) && used >= 0 && used < max) return link;
        }
        return "";
    }
    async function invitePending(username) {
        const url = "/u/" + encodeURIComponent(username) + "/invited.json?filter=pending&offset=0";
        const r = await inviteFetch(url, {
            headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" }
        });

        const rd = await inviteRead(r);
        if (!r.ok) throw new Error(inviteErrMsg(rd.data, rd.text, r.status));
        return Array.isArray(rd.data && rd.data.invites) ? rd.data.invites : [];
    }

    function invitePad2(n) { return String(n).padStart(2, "0"); }

    function inviteExpiresAt(days) {
        const d = new Date(Date.now() + days * 24 * 3600 * 1000);
        const off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-", abs = Math.abs(off);
        return d.getFullYear() + "-" + invitePad2(d.getMonth() + 1) + "-" + invitePad2(d.getDate()) + " " +
            invitePad2(d.getHours()) + ":" + invitePad2(d.getMinutes()) +
            sign + invitePad2(Math.floor(abs / 60)) + ":" + invitePad2(abs % 60);
    }

    function inviteSiteSettings() {
        try {
            const el = document.querySelector("#data-preloaded");
            const pre = el ? JSON.parse(el.getAttribute("data-preloaded") || el.textContent || "") : null;
            const s = pre && pre.siteSettings;
            return (typeof s === "string" ? JSON.parse(s) : s) || {};
        } catch (_) { return {}; }
    }
    async function inviteCreate(user) {

        const token = await getCsrf();
        if (!token) throw new Error("没有读取到 CSRF Token，请刷新页面后重试。");

        const s = inviteSiteSettings();
        const days = Math.max(1, Number(s.invite_expiry_days) || 1);
        const limit = Number(user.staff ? s.invite_link_max_redemptions_limit : s.invite_link_max_redemptions_limit_users);
        const maxRedemptions = (isFinite(limit) && limit > 0) ? Math.min(limit, user.staff ? 100 : 10) : 1;

        const body = new URLSearchParams();
        body.set("max_redemptions_allowed", String(maxRedemptions));
        body.set("expires_at", inviteExpiresAt(days));
        body.set("skip_email", "true");
        body.set("domain", "");

        const r = await inviteFetch("/invites", {
            method: "POST",
            headers: {
                "Accept": "application/json",
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "X-CSRF-Token": token,
                "X-Requested-With": "XMLHttpRequest"
            },
            body: body.toString()
        });
        const rd = await inviteRead(r);

        if (!r.ok) throw new Error(inviteErrMsg(rd.data, rd.text, r.status));

        const direct = inviteUrlOf(rd.data && rd.data.link);
        if (direct) return direct;

        const back = invitePickPending(await invitePending(user.username));
        if (back) return back;
        throw new Error("邀请已提交，但响应里没有完整邀请链接。");
    }

    async function inviteCopy(text) {
        if (typeof GM_setClipboard === "function") {
            try { GM_setClipboard(text, "text"); return; } catch (_) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(text); return; } catch (_) {}
        }
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;";
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
        ta.remove();
        if (!ok) throw new Error("浏览器拒绝写入剪贴板");
    }

    function invitePermissionDenied(error) {
        const text = String(error?.message || error || "");
        return !/请(?:再)?等待\s*\d+(?:\.\d+)?\s*(?:小时|分钟|秒|天)\s*后再试/.test(text) &&
            /无邀请权限|没有邀请权限|没有权限|权限不足|等级不够|等级不足|not permitted|forbidden/i.test(text);
    }
    function inviteRetryError(error, trustLevel, freshTab) {
        error.inviteTrustLevel = trustLevel;
        if (freshTab) error.inviteFreshTabRetried = true;
        if (trustLevel === 3 && invitePermissionDenied(error)) {
            error.inviteRetryable = true;
            if (!error.message.startsWith("TL3 ")) error.message = "TL3 邀请接口异常，请完成论坛验证后重试：" + error.message;
        }
        return error;
    }
    async function inviteInFreshTab(username) {
        const id = uuid4(), key = INVITE.RETRY_FLOW + id;
        const flow = { id, username, startedAt: Date.now(), status: "running" };
        gmSet(key, flow);
        let handle = null;
        try {
            handle = GM_openInTab("https://linux.do/?ldh_invite_retry=" + encodeURIComponent(id), { active: true, insert: true, setParent: true });
            if (!handle) throw new Error("无法打开邀请复核标签页");
            while (Date.now() - flow.startedAt < INVITE.RETRY_TIMEOUT) {
                if (normUser(me.username) !== username) throw new Error("论坛账号已变化，停止获取邀请链接");
                const reply = gmGet(key, null);
                if (reply?.status === "ok") return Object.assign({}, reply.result, { fresh_tab_retried: true });
                if (reply?.status === "failed") throw inviteRetryError(new Error(reply.error || "邀请复核失败"), reply.trust_level ?? 3, true);
                if (handle.closed) throw new Error("邀请复核标签页已关闭，请重试");
                await arWait(500);
            }
            throw new Error("TL3 邀请复核超时，请完成论坛验证后重试");
        } finally {
            gmDel(key);
            try { handle?.close(); } catch (_) {}
        }
    }
    function initInviteRetryTab() {
        const id = new URLSearchParams(location.search).get("ldh_invite_retry");
        if (!id) return;
        const key = INVITE.RETRY_FLOW + id, flow = gmGet(key, null);
        if (!flow || flow.id !== id || Date.now() - flow.startedAt >= INVITE.RETRY_TIMEOUT) return;
        sessionStorage.setItem("ldh_python_managed", "1");
        sessionStorage.setItem("ldh_python_managed_document", String(performance.timeOrigin));
        sessionStorage.setItem("ldh_forum_only", "1");
        (async function () {
            while (Date.now() - flow.startedAt < INVITE.RETRY_TIMEOUT) {
                if (!gmGet(key, null)) return;
                if (accountState === "authenticated" && forumSurfaceReady()) break;
                await arWait(500);
            }
            if (!gmGet(key, null)) return;
            try {
                if (accountState !== "authenticated" || !forumSurfaceReady()) throw new Error("TL3 邀请复核页面未就绪，请完成验证后重试");
                const result = await getInviteLink(flow.username, true);
                if (gmGet(key, null)) gmSet(key, Object.assign({}, flow, { status: "ok", result }));
            } catch (error) {
                if (gmGet(key, null)) gmSet(key, Object.assign({}, flow, { status: "failed", error: error.message, trust_level: error.inviteTrustLevel }));
            }
        })();
    }
    async function getInviteLink(expectedUser, freshTab) {
        const user = await inviteCurrentUser();
        if (expectedUser && user.username !== normUser(expectedUser)) throw new Error("论坛账号已变化，停止获取邀请链接");
        try {
            let link = invitePickPending(await invitePending(user.username)), created = false;
            if (!link) { link = await inviteCreate(user); created = true; }
            return { username: user.username, link, created, acquired_at: Date.now(), trust_level: user.trustLevel };
        } catch (error) {
            if (!freshTab && user.trustLevel === 3 && invitePermissionDenied(error)) return await inviteInFreshTab(user.username);
            throw inviteRetryError(error, user.trustLevel, freshTab);
        }
    }
    async function runInvite(btn) {
        if (inviteBusy) return;
        inviteBusy = true;
        if (btn) { btn.disabled = true; btn.style.opacity = "0.5"; btn.style.cursor = "wait"; }
        ldhToast("正在获取邀请链接…", "info");
        try {
            const { link, created } = await getInviteLink();

            try {
                await inviteCopy(link);
                const head = created ? "已生成新的邀请链接" : "已提取未使用的待处理邀请";
                ldhToast(head + "，并已复制到剪贴板：" + link, "success");
            } catch (ce) {
                ldhToast("复制到剪贴板失败，请手动复制：" + link + "（点击关闭）", "error", true);
                console.error("[LDH] 邀请：复制失败", ce);
            }
        } catch (e) {
            const msg = String((e && e.message) || e || "").replace(/\s+/g, " ").trim();
            ldhToast(msg || "获取邀请链接失败。", "error");
            console.error("[LDH] 邀请", e);
        } finally {
            inviteBusy = false;
            if (btn) { btn.disabled = false; btn.style.opacity = "1"; btn.style.cursor = "pointer"; }
        }
    }

    async function freshGrade(since, username) {
        if (isLowTL()) {
            for (let attempt = 0; attempt < 2; attempt++) {
                await loadSummary(true);
                const cached = readJson("ldh_summary_" + username, null);
                if (cached?.at >= since && Object.keys(cached.data || {}).length === 8) return;
                await arWait(1500);
            }
            throw new Error("账号摘要本次未取全，保留网站已有数据");
        }
        sync();
        const until = Date.now() + 185000;
        let retried = false;
        while (Date.now() < until) {
            if (normUser(me.username) !== username) throw new Error("论坛账号已变化，停止本次同步");
            const grade = readTL3();
            if (grade && grade.at >= since && normUser(grade.account) === username &&
                    (grade.locked || Object.keys(grade.metrics || {}).length === 8 && Object.keys(grade.compliance || {}).length === 4)) return;
            if (["otheruser", "popupblock", "nogrant"].includes(syncState)) throw new Error("等级同步失败，请检查 Connect 登录状态和跨域权限");
            if (!retried && ["ok", "empty", "err"].includes(syncState) && Date.now() - since > 15000) { retried = true; sync(); }
            await arWait(500);
        }
        throw new Error("等级条件本次未取全，保留网站已有数据");
    }
    function currentForumPatch(since, username) {
        const fresh = function (at) { return at >= since && at <= Date.now() && Date.now() - at <= 600000 && sameServiceDay(at, Date.now()); };
        const patch = { trust_level: me.trustLevel, value_times: { trust_level: forumIdentityAt } };
        const grade = readTL3();
        if (grade && fresh(grade.at) && normUser(grade.account) === username) {
            patch.grade_at = grade.at; patch.grade_status = grade.locked ? "not_open" : "captured";
            if (!grade.locked) { patch.metrics = grade.metrics; patch.compliance = grade.compliance; }
        }
        const cachedSummary = readJson("ldh_summary_" + username, null);
        if (isLowTL() && cachedSummary && fresh(cachedSummary.at)) {
            const names = { visitDays: "visit_days", timeRead: "time_read", topicsEntered: "topics_entered", postsRead: "posts_read",
                topicsCreated: "topics_created", postsCreated: "posts_created", likesGiven: "likes_given", likesReceived: "likes_received" };
            patch.summary = {};
            Object.keys(names).forEach(function (key) { if (Number.isFinite(cachedSummary.data[key])) patch.summary[names[key]] = cachedSummary.data[key]; });
            patch.summary_at = patch.grade_at = cachedSummary.at; patch.grade_status = "summary_only";
        }
        const credit = readCreditCache(username), access = creditAccess(username);
        if (access && ["ok", "level_required", "group_denied", "failed"].includes(access.status) && fresh(access.at)) {
            patch.ldc_status = access.status; patch.ldc_status_at = access.at; patch.ldc_error = access.error;
            if (access.status === "level_required") patch.ldc_required_level = 3;
        }
        if (ldc.state === "ok" && credit && fresh(credit.at)) { patch.ldc = credit.v; patch.value_times.ldc = credit.at; }
        if (!getNoOauth(username) && arState === "ok" && arBal && fresh(agentObservedAt)) { patch.agent = arBal; patch.value_times.agent = agentObservedAt; }
        const denied = getNoOauth(username);
        if (denied) { patch.no_oauth = true; patch.oauth_at = denied.at; patch.agent_denied_reason = NO_OAUTH_TEXT; }
        return patch;
    }
    function refreshAllAndUpload() {
        if (infoUploadJob) return infoUploadJob;
        infoUploadJob = (async function () {
            const since = Date.now(), errors = [];
            ldhToast("正在刷新账号信息并同步网站…", "info");
            const readyDeadline = Date.now() + 180000;
            do {
                if (!auxiliaryChallenge()) await refreshForumUser(true, true);
                if (accountState === "authenticated" && forumIdentityAt >= since && manualForumSideReady()) break;
                if (accountState === "anonymous") throw new Error("论坛未登录，请先登录");
                await arWait(5000);
            } while (Date.now() < readyDeadline);
            const username = normUser(me.username);
            if (!username || accountState !== "authenticated" || forumIdentityAt < since) throw new Error("论坛登录身份未确认，完成验证后重试");
            const confirmUser = function () {
                if (normUser(me.username) !== username || accountState !== "authenticated") throw new Error("论坛账号已变化或登录未确认，停止本次上传");
            };
            const deadline = Date.now() + 30000;
            while (!forumSideReady() && Date.now() < deadline) await arWait(500);
            if (!forumSideReady()) throw new Error("论坛页面仍待验证，完成后再点击用户名");
            await syncAgentPolicy(username);
            confirmUser();
            try { await freshGrade(since, username); } catch (error) { errors.push(error.message); }
            confirmUser();
            try { await refreshCredit(true); } catch (error) { errors.push(error.message); }
            confirmUser();
            if (!getNoOauth(username)) { try { await runArCheckin(true, false); } catch (error) { errors.push(error.message); } }
            confirmUser();
            const refreshed = currentForumPatch(since, username);
            rememberForumSuccess(username, refreshed);
            const patch = Object.assign(currentForumSuccess(username), refreshed, {
                username: username, login_status: "authenticated", observed_at: Date.now(), cache_source: "userscript"
            });
            const cached = currentForumSuccess(username);
            patch.value_times = Object.assign({}, cached.value_times, refreshed.value_times);
            if (cached.agent_manual_recovered === true && cached.oauth_at === patch.value_times.agent && !getNoOauth(username)) {
                patch.no_oauth = false; patch.oauth_at = cached.oauth_at; patch.agent_manual_recovered = true;
            }
            for (const name of ["metrics", "compliance", "summary"]) if (Object.keys(cached[name]).length) patch[name] = cached[name];
            if (Object.keys(cached.summary).length) patch.summary_at = Math.max(...Object.values(cached.summary_times));
            if (Object.keys(cached.metrics).length || Object.keys(cached.compliance).length) {
                patch.grade_at = Math.max(0, ...Object.values(cached.metric_times), ...Object.values(cached.compliance_times));
                patch.grade_status = "captured";
            } else if (Object.keys(cached.summary).length) {
                patch.grade_at = patch.summary_at; patch.grade_status = "summary_only";
            }
            const { version, day, ...accountInfo } = patch;
            const result = await websiteRequest({ account_info: accountInfo });
            if (result.skipped?.includes("account_info")) throw new Error("网站账号身份已变更，请重新采集后点击用户名上传");
            if (ldc.state !== "ok") errors.push(ldc.msg || "LDC 本次未取到");
            if (!getNoOauth(username) && arState !== "ok") errors.push(arText || "Agent 本次未取到");
            ldhToast((result?.message || "账号资料已同步网站") + (errors.length ? "；" + errors.join("；") : ""), errors.length ? "info" : "success");
        })().catch(function (error) { ldhToast(error.message + "；已取得资料保留待重试", "error"); })
            .finally(function () { infoUploadJob = null; });
        return infoUploadJob;
    }

    let forumUserJob = null;
    function refreshForumUser(force, onlyIdentity) {
        if (forumUserJob) return force ? forumUserJob.then(function () { return refreshForumUser(false, onlyIdentity); }) : forumUserJob;
        forumUserJob = getUser(undefined, !force && !forumIdentityAt).then(async function (u) {
            if (!u.username && accountState !== "anonymous") { render(); return; }
            const oldUser = currentLdUser(), user = normUser(u.username);
            const priorLevel=me.trustLevel;
            if (normUser(me.username) === user && Number.isInteger(priorLevel) && priorLevel<2 &&
                    Number.isInteger(u.trustLevel) && u.trustLevel>=2 && forumSideTask?.user===user) forumSideTask.any=false;
            if (normUser(me.username) !== user) {
                summary = null; summaryState = "idle"; syncState = "idle";
                _tl3Cache = { key: "", at: 0, v: null };
                ldc = { state: "idle", value: "", msg: "" };
                arState = "idle"; arText = ""; arBal = "";
            }
            me = u;
            forumIdentityAt = Date.now();
            if (!user) { render(); return; }
            if (accountState === "authenticated" && Number.isInteger(me.trustLevel) && me.trustLevel >= 0 && me.trustLevel <= 3) {
                rememberForumSuccess(user, { trust_level: me.trustLevel, value_times: { trust_level: forumIdentityAt } });
            }
            if (oldUser && oldUser !== user) {
                [AR.DAYKEY, AR.REWARDKEY, AR.NOTEKEY, AR.UIDKEY, AR.BALKEY, AR.BALDAY, AR.SIDEKEY, AR.FLOW, AR.AUTOKEY].forEach(gmDel);
            }
            gmSet(LD_USER_KEY, user);
            render(); publishHealth();
            const saved = loadArNote();
            if (saved && arState !== "running") { arState = saved.state; arText = saved.text; arBal = saved.bal; }
            render();
            if (forumOnly() || onlyIdentity || managedByPython()) {
                if (!forumOnly()) readAnyPanel(user,false).catch(()=>{});
                return;
            }
            readAnyPanel(user,false).catch(()=>{});
            queueForumSide(user, !!force);
            if (isLowTL()) loadSummary(false);
            else {
                const cached = readTL3();
                if (!cached || !sameServiceDay(Number(cached.at || 0), Date.now()) || Date.now() - Number(cached.at || 0) > SYNC_THROTTLE_MS) sync();
            }
            continueForumSide();
        }).finally(function () { forumUserJob = null; });
        return forumUserJob;
    }

    function createUI() {
        if (document.getElementById("ldh_panel")) return;
        const p = document.createElement("div"); p.id = "ldh_panel";

        p.style.cssText = "position:fixed;bottom:18px;left:16px;z-index:999999;background:rgba(18,18,18,0.86);color:#fff;" +
            "padding:2px " + UI.PAD_X + "px 9px " + UI.PAD_X + "px;border-radius:9px;width:" + UI.FORUM_WIDTH + "px;box-sizing:border-box;" +
            "max-width:calc(100vw - 32px);" +
            "font-size:10px;line-height:14px;box-shadow:0 6px 16px rgba(0,0,0,0.4);overflow:visible;";
        const rowCss = "white-space:nowrap;text-overflow:ellipsis;overflow:hidden;height:14px;min-height:14px;line-height:14px;";
        const btnCss = "flex:1;padding:8px 2px;border:none;border-radius:6px;color:#fff;cursor:pointer;font-size:11px;line-height:14px;box-sizing:border-box;white-space:nowrap;";
        const smallBtnCss = "display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:28px;height:16px;" +
            "padding:0;border:none;border-radius:4px;cursor:pointer;font-family:inherit;font-size:9px;line-height:12px;margin-left:4px;white-space:nowrap;flex:none;";
        const linkCss = smallBtnCss + "background:#666;color:#fff;text-decoration:none;";
        p.innerHTML =
            '<div id="ldh_title" style="display:flex;flex-wrap:nowrap;gap:2px 4px;justify-content:space-between;align-items:center;cursor:move;height:20px;min-height:20px;flex:none;box-sizing:border-box;padding:4px 0 0 0;line-height:1.6;overflow:visible;">' +
            '<span style="font-weight:bold;font-size:9px;white-space:nowrap;flex-shrink:0;" title="LINUX DO 助手">⚡ 助手</span>' +
            '<span style="display:flex;align-items:center;white-space:nowrap;flex-shrink:0;">' +

            '<button id="ldh_invite" style="' + smallBtnCss + 'background:#1677ff;color:#fff;" title="查询未使用的待处理邀请；没有就直接创建，并复制完整链接">邀请</button>' +
            '<a id="ldh_agent_link" href="' + AR.HOST + '/console" target="_blank" rel="noopener noreferrer" style="' + linkCss + '" title="AgentRouter 控制台">agent</a>' +
            '<a id="ldh_ldc_link" href="' + CREDIT.HOST + '/home" target="_blank" rel="noopener noreferrer" style="' + linkCss + '" title="LINUX DO Credits 首页">LDC</a>' +
            '<a id="ldh_any" href="' + ANY.HOST + '/dashboard?ar_task=ldh-dashboard" target="_blank" rel="noopener noreferrer" style="' + linkCss + '" title="AnyRouter 控制台">Any</a>' +
            '<span id="ldh_sync" style="cursor:pointer;font-size:9px;color:#8fe0b0;margin-left:6px;" title="同步等级进度">⟳同步</span>' +
            '<span id="ldh_min" style="cursor:pointer;margin-left:6px;font-size:12px;color:#ccc;">－</span>' +
            '</span>' +
            '</div>' +
            '<div id="ldh_body">' +
            '<div style="display:flex;gap:5px;margin:3px 0 7px 0;">' +
            '<button id="ldh_daily" style="' + btnCss + 'background:' + MODES.daily.color + ';">日常维护</button>' +
            '<button id="ldh_fast"  style="' + btnCss + 'background:' + MODES.fast.color + ';">快速升级</button>' +
            '<button id="ldh_idle"  style="' + btnCss + 'background:' + MODES.idle.color + ';">日常挂机</button>' +
            '</div>' +

            '<div id="ldh_r1" style="' + rowCss + 'font-size:9px;"></div>' +
            '<div id="ldh_r2" style="' + rowCss + 'font-size:9px;"></div>' +
            '<div id="ldh_r3" style="' + rowCss + 'font-size:9px;"></div>' +
            '<div id="ldh_r4" style="' + rowCss + 'margin-top:2px;font-size:9px;"></div>' +
            '<div id="ldh_notice" role="status" hidden style="font-size:10px;line-height:1.4;color:#ffb4ab;overflow-wrap:anywhere;margin-top:3px;"></div>' +
            '</div>';
        document.body.appendChild(p);
        let anyLevelRecheckAt=0;
        window.addEventListener("focus",()=>{
            const user=normUser(me.username);
            if (!user || forumOnly()) return;
            if (!managedByPython() && anyTrustDeferred() && Date.now()-anyLevelRecheckAt>300000) {
                anyLevelRecheckAt=Date.now(); refreshForumUser(true).catch(()=>{});
            } else readAnyPanel(user,false).catch(()=>{});
        });
        MODE_KEYS.forEach(function (m) { document.getElementById("ldh_" + m).addEventListener("click", function () { startMode(m); }); });
        document.getElementById("ldh_sync").addEventListener("click", function () {

            if (!me.username) { refreshForumUser(true); return; }
            sync();
        });
        document.getElementById("ldh_min").addEventListener("click", function () { toggleMin(); });
        document.getElementById("ldh_invite").addEventListener("click", function () { runInvite(this); });
        document.getElementById("ldh_any").addEventListener("click", function (e) {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            const user=normUser(me.username);
            if (anyPanelOwner(user) && openAnyDashboardTab(user)) e.preventDefault();
        });
        enableDrag(p, document.getElementById("ldh_title"));
        restorePos(p);
        let rzTimer = null;
        window.addEventListener("resize", function () {
            if (rzTimer) clearTimeout(rzTimer);
            rzTimer = setTimeout(function () { rzTimer = null; resetPos(p); applyMin(); }, 200);
        });
        try { manualMin = sessionStorage.getItem("ldh_min") === "1"; } catch (_) {}
        applyMin();
        watchComposer();

        render();
        window.addEventListener("beforeunload", function (e) { if (running) { e.preventDefault(); e.returnValue = ""; return ""; } });
        refreshForumUser();

        window.addEventListener("focus", pullSideBalance);
        document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") pullSideBalance(); });
    }

    // 登录助手：保持文件实际行号，空行不重排。
    function loginLineNumber(value) {
        const text = String(value == null ? "" : value).trim();
        const n = Number(text);
        if (!/^\d+$/.test(text) || !Number.isSafeInteger(n) || n < 1) {
            throw new Error("请输入大于 0 的整数行号，例如 1。");
        }
        return n;
    }

    function loginCredentials(line) {
        const value = String(line || "").replace(/^\uFEFF/, "").trim();

        const match = value.match(/^([^\s+]+)(?:[ \t]+([^\r\n]+)|\+([^\r\n]+))$/);
        if (!match || /[\r\n\u0000]/.test(value) || /^(?:#|\/\/)/.test(value)) {
            throw new Error("格式应为：用户名 密码，或用户名+密码；一次只能填写一行。");
        }
        const username = stripAt(match[1]), password = (match[2] || match[3] || "").trim();
        if (!/^[A-Za-z0-9_.@-]+$/.test(username) || !password) throw new Error("账号或密码格式不正确。");
        return { username: username, password: password };
    }

    function accountFileLines(text) {
        text = String(text || "").replace(/^\uFEFF/, "");
        if (!text.trim()) throw new Error("账号文件为空。");
        if (/^\s*[<{\[]/.test(text)) throw new Error("获取到的不是账号文本，请检查私库文件内容。");
        if (text.length > 2 * 1024 * 1024) throw new Error("账号文件过大，请使用小于 2 MB 的文本文件。");
        const lines = text.split(/\r\n|\n|\r/);

        if (lines[lines.length - 1] === "") lines.pop();
        return lines;
    }

    function loginAccountAt(text, number) {
        number = loginLineNumber(number);
        const lines = accountFileLines(text);
        if (number > lines.length) throw new Error("行号超出范围，文件共有 " + lines.length + " 行。");
        if (!lines[number - 1].trim()) throw new Error("第 " + number + " 行为空，请换一个行号。");
        try { return loginCredentials(lines[number - 1]); }
        catch (_) { throw new Error("第 " + number + " 行格式不正确，应为：用户名 密码，或用户名+密码。"); }
    }

    function githubToken(edit) {
        const saved = String(gmGet(GITHUB_TOKEN_KEY, "") || "").trim();
        if (saved && !edit && !/\s/.test(saved)) return saved;
        const input = window.prompt("请输入 GitHub 个人访问令牌（只需填写一次）。\n令牌保存在当前浏览器的油猴存储中，不写入脚本。\n请授予 Personal-Backup 仓库的 Contents 读取权限。", "");
        if (input === null) return "";
        const token = input.trim();
        if (!token || /\s/.test(token)) throw new Error("令牌不能为空，也不能包含空格或换行，请粘贴完整令牌。");
        try {
            GM_setValue(GITHUB_TOKEN_KEY, token);
            if (gmGet(GITHUB_TOKEN_KEY, "") !== token) throw new Error();
        } catch (_) { throw new Error("令牌保存失败，请检查油猴的存储权限后重试。"); }
        return token;
    }

    function initGithubTokenMenu() {
        if (typeof GM_registerMenuCommand !== "function") return;
        GM_registerMenuCommand("设置 / 更换 GitHub 令牌", function () {
            try {
                if (githubToken(true)) window.alert("令牌已保存。下次读取账号或点赞名单时自动使用，无需修改脚本。");
            } catch (e) { window.alert(e.message); }
        });
    }

    function loginReadAccounts(signal) {
        return new Promise(function (resolve, reject) {
            if (signal && signal.aborted) { reject(new DOMException("请求已取消", "AbortError")); return; }
            if (typeof GM_xmlhttpRequest !== "function") {
                reject(new Error("缺少跨域请求权限，请在脚本管理器中更新完整脚本。")); return;
            }
            let token;
            try { token = githubToken(false); }
            catch (e) { reject(e); return; }
            if (!token) { reject(new Error("未设置 GitHub 令牌，已取消读取。再次执行操作时可重新输入。")); return; }
            let handle = null, done = false;
            function settle(error, value) {
                if (done) return;
                done = true;
                if (signal) signal.removeEventListener("abort", cancel);
                if (error) reject(error); else resolve(value);
            }
            function cancel() {
                if (done) return;
                settle(new DOMException("请求已取消", "AbortError"));
                try { if (handle) handle.abort(); } catch (_) {}
            }
            if (signal && signal.aborted) { cancel(); return; }
            if (signal) signal.addEventListener("abort", cancel, { once: true });
            try { handle = GM_xmlhttpRequest({
                method: "GET",
                url: ACCOUNTS_API + "&_ldh=" + Date.now(),
                headers: { "Accept": "application/vnd.github.raw+json", "Authorization": "Bearer " + token, "X-GitHub-Api-Version": "2022-11-28" },
                anonymous: true,
                redirect: "error",
                timeout: 20000,
                onload: function (r) {
                    if (done) return;
                    let error = "";
                    if (r.status === 401) {
                        if (String(gmGet(GITHUB_TOKEN_KEY, "") || "").trim() === token) gmDel(GITHUB_TOKEN_KEY);
                        error = "GitHub 令牌无效、已过期或已撤销。请再次执行操作以重新输入，或通过油猴菜单更换令牌。";
                    }
                    else if (r.status === 429 || (r.status === 403 && /^x-ratelimit-remaining:\s*0\s*$/im.test(r.responseHeaders || ""))) error = "GitHub 请求频率受限，请稍后重试。";
                    else if (r.status === 403) error = "令牌没有读取权限，请授予 Personal-Backup 仓库的 Contents 读取权限。";
                    else if (r.status === 404) error = "找不到私库文件，请检查仓库、main 分支、文件路径及令牌授权范围。";
                    if (r.status < 200 || r.status >= 300) {
                        settle(new Error(error || "获取账号文件失败（HTTP " + r.status + "）。")); return;
                    }
                    try {
                        const final = new URL(r.finalUrl || ACCOUNTS_API), expected = new URL(ACCOUNTS_API);
                        if (final.origin !== expected.origin || final.pathname !== expected.pathname) throw new Error("账号请求发生了意外跳转，请检查网络。");
                        if (/^content-type:\s*text\/html\b/im.test(r.responseHeaders || "")) throw new Error("获取到的是网页，请稍后重试。");
                        const text = String(r.responseText || "");
                        accountFileLines(text);
                        settle(null, text);
                    } catch (e) {
                        settle(new Error(e.message || "账号文件读取失败。"));
                    }
                },
                onerror: function () { settle(new Error("读取私库失败，请检查网络及 api.github.com 跨域权限。")); },
                ontimeout: function () { settle(new Error("获取账号文件超时，请重试。")); },
                onabort: cancel
            }); } catch (_) { settle(new Error("无法发起私库请求，请检查脚本管理器的跨域权限。")); }
        });
    }

    function hcaptchaFrame() {
        const params = new URLSearchParams(location.hash.slice(1));
        if (window.parent === window || params.get("host") !== "linux.do" || params.get("frame") !== "checkbox") return;
        let activeId = "", handledId = "", automatic = false;
        function report(state) {
            try { window.parent.postMessage({ type: HC.message, id: activeId, state: state }, "https://linux.do"); } catch (_) {}
        }
        function handled(state) { handledId = activeId; report(state); }
        document.addEventListener("click", function (e) {
            if (!activeId || activeId === handledId || automatic || !(e.target instanceof Element)) return;
            if (e.target.closest("#anchor") && !e.target.closest('a,[class*="logo"],[class*="link"]')) handled("manual");
        }, true);
        window.addEventListener("message", function (e) {
            const data = e.data;
            if (e.source !== window.parent || e.origin !== "https://linux.do" || !data || data.type !== HC.message ||
                typeof data.id !== "string" || !data.id || data.id.length > 100) return;
            if (data.action === "cancel") { if (activeId === data.id) activeId = ""; return; }
            if (data.action !== "click") return;
            activeId = data.id;
            if (handledId === activeId) { report("handled"); return; }
            const box = document.querySelector('#checkbox[role="checkbox"]');
            if (!box) return;
            if (box.getAttribute("aria-checked") === "true") { handled("checked"); return; }
            if (box.tabIndex < 0 && !box.hasAttribute("disabled")) { handled("busy"); return; }
            const style = window.getComputedStyle(box);
            if (document.visibilityState === "hidden" || !box.getClientRects().length || box.tabIndex !== 0 ||
                box.getAttribute("aria-checked") !== "false" || box.matches('[disabled],[aria-disabled="true"]') ||
                style.visibility !== "visible" || style.opacity === "0") return;
            automatic = true;
            try { box.click(); handled("clicked"); } finally { automatic = false; }
        });
    }

    function loginFields() {
        const username = document.querySelector("#login-account-name");
        const password = document.querySelector("#login-account-password");
        return username && password ? { username: username, password: password } : null;
    }

    function isLoginView() {
        if (/^\/login(?:\/|$)/.test(location.pathname)) return true;

        const fields = loginFields();
        return !!(fields && fields.username.getClientRects().length && fields.password.getClientRects().length);
    }

    function waitForLoginFields(isCurrent) {
        return new Promise(function (resolve, reject) {
            const started = Date.now();
            function check() {
                if (!isCurrent()) { resolve(null); return; }
                const fields = loginFields();
                if (fields && !fields.username.matches(":disabled") && !fields.password.matches(":disabled") &&
                    !fields.username.readOnly && !fields.password.readOnly) { resolve(fields); return; }
                if (Date.now() - started >= 10000) {
                    reject(new Error("没有找到可填写的账号/密码输入框，请等登录表单加载后重试。")); return;
                }
                setTimeout(check, 100);
            }
            check();
        });
    }

    function fillLoginFields(fields, account) {

        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        [[fields.username, account.username], [fields.password, account.password]].forEach(function (pair) {
            setter.call(pair[0], pair[1]);
            pair[0].dispatchEvent(new Event("input", { bubbles: true }));
            pair[0].dispatchEvent(new Event("change", { bubbles: true }));
        });
        fields.password.focus({ preventScroll: true });
    }

    async function submitLogin(fields, account, isCurrent) {
        const started = Date.now();
        // 留时间让页面接收 input/change，随后等待登录按钮可用。
        await sleep(150);
        while (isCurrent()) {
            if (!fields.username.isConnected || !fields.password.isConnected ||
                fields.username.value !== account.username || fields.password.value !== account.password) {
                throw new Error("登录表单已变化，已取消自动提交，请确认账号后重试。");
            }
            const button = document.querySelector("#login-button");
            if (button && button.getClientRects().length &&
                !button.matches(':disabled,[aria-disabled="true"],[aria-busy="true"]')) {
                button.click();
                return "submitted";
            }
            if (Date.now() - started >= 10000) return "blocked";
            await sleep(100);
        }
        return "cancelled";
    }

    function initLoginPage() {
        let panel = null, root = null, busy = false, generation = 0, active = false, request = null;
        let mainCreated = false, hiddenMain = null, mainDisplay = "", scheduled = null;
        let captchaJob = null, captchaLoginId = 0, captchaNote = "";
        let focusCleanup = null;
        const captchaDialogSelector = '.d-modal__container,.modal-inner-container,[role="dialog"],dialog,.modal';

        function focusLoginLine() {
            if (focusCleanup) focusCleanup();
            if (!/^\/login\/?$/.test(location.pathname)) return;
            const field = root.getElementById("ldh_login_line");
            let pending = null, restores = 0;
            function release() {
                clearTimeout(pending); clearTimeout(expiry);
                document.removeEventListener("focusin", regain, true);
                document.removeEventListener("pointerdown", choose, true);
                document.removeEventListener("keydown", choose, true);
                if (focusCleanup === release) focusCleanup = null;
            }
            function focus() {
                pending = null;
                if (!panel.isConnected || busy || !isLoginView() || field.disabled || root.getElementById("ldh_login_body").hidden) { release(); return; }
                field.focus({ preventScroll: true });
            }
            function regain(e) {
                if (e.target.id !== "login-account-name" || pending !== null) return;
                if (++restores > 3) { release(); return; }
                pending = setTimeout(focus, 0);
            }
            function choose(e) {
                if (!e.composedPath().includes(field) || e.key === "Tab" || e.key === "Escape") release();
            }
            const expiry = setTimeout(release, 5000);
            focusCleanup = release;
            document.addEventListener("focusin", regain, true);
            document.addEventListener("pointerdown", choose, true);
            document.addEventListener("keydown", choose, true);
            focus();
        }

        function sendCaptcha(frame, action, id) {
            try { if (frame && frame.contentWindow) frame.contentWindow.postMessage({ type: HC.message, action: action, id: id }, HC.origin); } catch (_) {}
        }
        function stopCaptcha() {
            if (captchaJob) sendCaptcha(captchaJob.frame, "cancel", captchaJob.id);
            captchaJob = null;
        }
        function stopCaptchaCheckbox() {
            captchaJob.checkboxDone = true;
            sendCaptcha(captchaJob.frame, "cancel", captchaJob.id);
        }
        function captchaVisible(el) {
            if (!el || !el.isConnected || !el.getClientRects().length || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
            for (let node = el; node; node = node.parentElement) {
                const style = window.getComputedStyle(node);
                if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") return false;
            }
            return true;
        }
        function findCaptchaFrame() {
            return Array.from(document.querySelectorAll("iframe[src]")).find(function (el) {
                try {
                    const url = new URL(el.src), params = new URLSearchParams(url.hash.slice(1));
                    return url.origin === HC.origin && /\/static\/hcaptcha\.html$/.test(url.pathname) &&
                        params.get("host") === "linux.do" && params.get("frame") === "checkbox" &&
                        captchaVisible(el);
                } catch (_) { return false; }
            });
        }
        function captchaDialog(frame) { return frame && frame.closest(captchaDialogSelector); }
        function isVerifyButton(el) { return /^(?:验证|驗證|verify)$/i.test(String(el.textContent || el.value || el.getAttribute("aria-label") || "").trim()); }
        function pollCaptcha() {
            if (!captchaJob) return;
            const job = captchaJob, fields = loginFields();
            if (!isLoginView() || job.generation !== generation || (job.modal && !captchaVisible(job.modal)) ||
                (job.fields && fields && (fields.username !== job.fields.username || fields.password !== job.fields.password ||
                    fields.username.value !== job.values[0] || fields.password.value !== job.values[1]))) {
                stopCaptcha(); return;
            }
            if (Date.now() >= job.until) {
                stopCaptcha();
                if (job.modal && panel.isConnected) status("自动等待验证已结束，请手动点击网页的「验证」按钮。");
                return;
            }
            if (document.visibilityState === "hidden") return;
            const frame = findCaptchaFrame(), modal = captchaDialog(frame);
            if (modal && modal !== job.initialModal) {
                if (job.modal && job.modal !== modal) { stopCaptcha(); return; }
                job.modal = modal;
            }
            if (frame && frame.contentWindow) {
                if (job.frame && job.frame !== frame) sendCaptcha(job.frame, "cancel", job.id);
                job.frame = frame;
            }
            if (job.modal) {
                const buttons = Array.from(job.modal.querySelectorAll('button,input[type="submit"],input[type="button"],[role="button"]'))
                    .filter(function (el) { return isVerifyButton(el) && captchaVisible(el); });
                const button = buttons.length === 1 ? buttons[0] : null;
                if (button) {
                    const blocked = button.matches(':disabled,[disabled],[aria-disabled="true"],[aria-busy="true"],.is-loading,.btn-loading') ||
                        window.getComputedStyle(button).pointerEvents === "none";
                    if (blocked) job.sawDisabled = true;
                    const response = job.modal.querySelector('[name="h-captcha-response"]');
                    // 由网站解除禁用，或已有验证通过状态，才提交；不处理图片题里的按钮。
                    if (!blocked && (job.sawDisabled || job.verified || (response && String(response.value || "").trim()))) {
                        stopCaptcha();
                        captchaNote = "已点击网页「验证」，等待登录结果…";
                        status(captchaNote);
                        button.click(); return;
                    }
                }
            }
            if (!job.checkboxDone && Date.now() >= job.checkboxUntil) {
                stopCaptchaCheckbox();
                if (job.frame && panel.isConnected) {
                    captchaNote = "验证码自动点击未确认，请手动勾选「我是真实访客」；完成后自动点击网页「验证」。";
                    status(captchaNote);
                }
            }
            if (!job.checkboxDone && frame && frame.contentWindow) sendCaptcha(frame, "click", job.id);
        }
        function armCaptcha(id) {
            if (captchaLoginId === id) return;
            stopCaptcha(); captchaLoginId = id; captchaNote = "";
            const fields = loginFields(), now = Date.now();
            captchaJob = {
                id: now.toString(36) + Math.random().toString(36).slice(2), generation: id,
                until: now + 300000, checkboxUntil: now + 90000, frame: null, checkboxDone: false,
                modal: null, initialModal: captchaDialog(findCaptchaFrame()), sawDisabled: false, verified: false,
                fields: fields, values: fields && [fields.username.value, fields.password.value]
            };
            setTimeout(pollCaptcha, 0);
        }
        window.addEventListener("message", function (e) {
            const data = e.data;
            if (!captchaJob || captchaJob.checkboxDone || e.origin !== HC.origin || !captchaJob.frame || e.source !== captchaJob.frame.contentWindow ||
                !data || data.type !== HC.message || data.id !== captchaJob.id ||
                ["clicked", "manual", "checked", "handled", "busy"].indexOf(data.state) < 0) return;
            captchaJob.verified = data.state === "checked";
            stopCaptchaCheckbox();
            captchaNote = data.state === "checked" ? "验证框已勾选，等待网页「验证」按钮可用后自动提交。" :
                data.state === "busy" ? "验证码正在处理，请完成可能出现的图片题，完成后自动点击网页「验证」。" :
                "已点击「我是真实访客」。图片题请手动完成，完成后自动点击网页「验证」。";
            if (panel.isConnected && isLoginView()) status(captchaNote);
            schedule();
        });
        function manualCaptchaAction(e) {
            if (!captchaJob || !(e.target instanceof Element)) return;
            const modal = captchaJob.modal || captchaDialog(findCaptchaFrame());
            if (!modal || modal === captchaJob.initialModal || !modal.contains(e.target)) return;
            const button = e.target.closest('button,input[type="submit"],input[type="button"],[role="button"]');
            if (e.type !== "submit" && !button) return;
            stopCaptcha();
            captchaNote = e.type === "submit" || isVerifyButton(button) ? "已手动提交验证，等待登录结果…" : "已停止自动提交验证。";
            if (panel.isConnected && isLoginView()) status(captchaNote);
        }
        document.addEventListener("click", manualCaptchaAction, true);
        document.addEventListener("submit", manualCaptchaAction, true);
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && captchaJob) stopCaptcha(); }, true);

        function status(message, error) {
            const el = root.getElementById("ldh_login_status");
            el.textContent = message;
            el.title = message;
            el.style.color = error ? "#ffb4ab" : "#b7e6c5";
        }
        function setBusy(value) {
            if (value && focusCleanup) focusCleanup();
            busy = value;
            ["ldh_login_line", "ldh_login_fetch", "ldh_login_btn"].forEach(function (id) {
                root.getElementById(id).disabled = value;
            });
            root.getElementById("ldh_login_body").setAttribute("aria-busy", String(value));
        }
        function isCurrent(id) { return id === generation && panel.isConnected && isLoginView(); }

        async function run(source) {
            if (busy) return;
            let number;
            if (source === "file") {
                try { number = loginLineNumber(root.getElementById("ldh_login_line").value); }
                catch (e) { status(e.message, true); return; }
            }
            const id = ++generation, initial = loginFields();
            const original = initial && [initial.username.value, initial.password.value];
            let submitted = false;
            stopCaptcha();
            function onSubmit(e) {
                if (!isCurrent(id) || !(e.target instanceof Element)) return;
                const button = e.type === "click" && e.target.closest("#login-button");
                if ((button && !button.matches(':disabled,[aria-disabled="true"]')) ||
                    (e.type === "submit" && e.target.contains(document.querySelector("#login-account-name")))) {
                    submitted = true;
                    armCaptcha(id);
                    if (request) request.abort();
                }
            }
            document.addEventListener("click", onSubmit, true);
            document.addEventListener("submit", onSubmit, true);
            setBusy(true);
            status(source === "file" ? "正在获取第 " + number + " 行…" : "正在读取剪贴板…");
            try {
                let account;
                if (source === "file") {
                    request = new AbortController();
                    account = loginAccountAt(await loginReadAccounts(request.signal), number);
                    request = null;
                } else {
                    let text;
                    try { text = await navigator.clipboard.readText(); }
                    catch (_) { throw new Error("读取剪贴板失败，可改用行号获取，或检查剪贴板权限。"); }
                    account = loginCredentials(text);
                }
                if (!isCurrent(id) || submitted) return;
                status("正在等待登录表单…");
                const fields = await waitForLoginFields(function () { return isCurrent(id) && !submitted; });
                if (!fields || !isCurrent(id) || submitted) return;
                if (initial && (fields.username !== initial.username || fields.password !== initial.password ||
                    fields.username.value !== original[0] || fields.password.value !== original[1])) {
                    throw new Error("等待期间登录表单已变化，已取消填写和提交，请确认账号后重试。");
                }
                fillLoginFields(fields, account);
                armCaptcha(id);
                status("已填写" + (source === "file" ? "第 " + number + " 行，" : "，") + "正在等待登录按钮…");
                const result = await submitLogin(fields, account, function () { return isCurrent(id) && !submitted; });
                if (result === "submitted") submitted = true;
                if (isCurrent(id) && result === "blocked") status("已填写，但登录按钮暂不可用。请完成页面验证后点击网页的登录按钮。");
            } catch (e) {
                if (isCurrent(id) && !submitted) status(e.message || "操作失败，请重试。", true);
            } finally {
                document.removeEventListener("click", onSubmit, true);
                document.removeEventListener("submit", onSubmit, true);
                if (id === generation) {
                    request = null; setBusy(false);
                    if (!submitted) stopCaptcha();
                    if (submitted && isCurrent(id)) status(captchaNote || "已提交登录，等待验证码出现后自动勾选；图片题请手动完成，完成后自动点击网页「验证」。");
                }
            }
        }

        function createPanel() {
            panel = document.createElement("div");
            panel.id = "ldh_login_panel";

            panel.style.cssText = "all:initial;position:fixed!important;left:16px!important;bottom:18px!important;" +
                "z-index:2147483647!important;display:block!important;width:" + UI.WIDTH + "px!important;" +
                "max-width:calc(100vw - 32px)!important;margin:0!important;padding:0!important;";
            root = panel.attachShadow({ mode: "open" });
            root.innerHTML = '<style>' +
                ':host{color-scheme:dark}*{box-sizing:border-box}[hidden]{display:none!important}' +
                'section{font:10px/14px system-ui,sans-serif;color:#fff;background:#202923;border:1px solid #51705b;' +
                'height:' + UI.HEIGHT + 'px;display:flex;flex-direction:column;' +
                'border-radius:9px;box-shadow:0 4px 18px #0005;overflow:hidden;overflow-wrap:anywhere}' +
                'section[data-collapsed="true"]{height:' + UI.COLLAPSED_HEIGHT + 'px}' +
                'header{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px;height:27px;padding:2px ' + UI.PAD_X + 'px}' +
                'strong{font-size:10px;min-width:0}button,input{font:inherit;border-radius:4px;min-width:0}' +
                'button{background:#347b48;color:#fff;border:1px solid #6b9977;padding:3px 5px;cursor:pointer}' +
                'button:disabled,input:disabled{opacity:.55;cursor:wait}button:focus-visible,input:focus-visible{outline:2px solid #b7e6c5;outline-offset:1px}' +
                '#ldh_login_toggle{flex:none;padding:1px 5px;background:transparent}' +
                '#ldh_login_body{flex:1;min-height:0;padding:0 ' + UI.PAD_X + 'px 7px}.row{display:flex;gap:5px;align-items:center}' +
                'input{flex:1 1 52px;width:64px;background:#fff;color:#17241b;border:1px solid #b6c6bb;padding:3px 5px}' +
                '#ldh_login_fetch{flex:none;white-space:nowrap}' +
                '#ldh_login_btn{width:100%;margin-top:5px;background:#384c3e}' +
                '#ldh_login_status{margin:5px 0 0;font-size:10px;line-height:14px;color:#b7e6c5;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}' +
                '</style><section aria-label="LINUX DO 登录助手">' +
                '<header><strong>LINUX DO 登录助手</strong><button id="ldh_login_toggle" type="button" aria-controls="ldh_login_body" aria-expanded="true">收起</button></header>' +
                '<div id="ldh_login_body"><div class="row">' +
                '<label for="ldh_login_line">行号</label><input id="ldh_login_line" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="例如 1" autocomplete="off" aria-label="账号文件行号">' +
                '<button id="ldh_login_fetch" type="button">获取并登录</button></div>' +
                '<button id="ldh_login_btn" type="button">剪贴板登录</button>' +
                '<p id="ldh_login_status" role="status" aria-live="polite">输入行号后按 Enter 或空格，或点「获取并登录」，自动填写并提交。</p>' +
                '</div></section>';
            root.getElementById("ldh_login_fetch").addEventListener("click", function () { run("file"); });
            root.getElementById("ldh_login_btn").addEventListener("click", function () { run("clipboard"); });
            root.getElementById("ldh_login_line").addEventListener("keydown", function (e) {
                if ((e.key === "Enter" || e.key === " " || e.key === "Spacebar") && !e.isComposing && e.keyCode !== 229) {
                    e.preventDefault(); e.stopPropagation();
                    if (!e.repeat) run("file");
                }
            });
            root.getElementById("ldh_login_toggle").addEventListener("click", function () {
                const body = root.getElementById("ldh_login_body");
                body.hidden = !body.hidden;
                root.querySelector("section").dataset.collapsed = String(body.hidden);
                this.textContent = body.hidden ? "展开" : "收起";
                this.setAttribute("aria-expanded", String(!body.hidden));
            });
        }

        function reconcile() {
            scheduled = null;
            if (!document.body) return;
            const nextActive = isLoginView();
            if (nextActive) {
                if (!active && running) stopEngine();
                if (!panel) createPanel();
                const mounted = !panel.isConnected;
                if (mounted) document.body.appendChild(panel);
                if (!active || mounted) focusLoginLine();
                const main = document.getElementById("ldh_panel");
                if (main && hiddenMain !== main) {
                    hiddenMain = main; mainDisplay = main.style.display; main.style.display = "none";
                }
            } else {
                if (focusCleanup) focusCleanup();
                if (active) {
                    ++generation;
                    if (request) { request.abort(); request = null; }
                    setBusy(false);
                    status("输入行号后按 Enter 或空格，或点「获取并登录」，自动填写并提交。");
                }
                if (panel && panel.isConnected) panel.remove();
                if (hiddenMain) { hiddenMain.style.display = mainDisplay; hiddenMain = null; }
                if (!mainCreated) { mainCreated = true; createUI(); }
                else if (active) refreshForumUser(true);
            }
            active = nextActive;
            pollCaptcha();
        }
        function schedule() {
            if (scheduled === null) scheduled = setTimeout(reconcile, 80);
        }
        const observer = new MutationObserver(schedule);
        observer.observe(document.documentElement, {
            childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden", "aria-hidden", "disabled", "aria-disabled", "aria-busy"]
        });
        window.addEventListener("resize", schedule);
        window.addEventListener("popstate", schedule);
        window.addEventListener("pageshow", schedule);
        window.addEventListener("focus", schedule);
        document.addEventListener("visibilitychange", schedule);

        setInterval(function () {
            if (active !== isLoginView() || (active && !panel.isConnected)) schedule();
            pollCaptcha();
        }, 1000);
        reconcile();
    }
    function boot() { initInviteRetryTab(); initPythonBridge(); initGithubTokenMenu(); initLoginPage(); }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
