(() => {
  "use strict";

  const API_BASE = String(window.FARM_CONFIG?.apiBaseUrl || "").replace(/\/+$/, "");
  const modules = [
    { id: "dashboard", label: "ড্যাশবোর্ড", icon: "▦", ready: true },
    { id: "chickens", label: "মুরগির রেজিস্ট্রি", icon: "♧", ready: true },
    { id: "profiles", label: "ব্যক্তিগত প্রোফাইল", icon: "◉" },
    { id: "qr", label: "QR কোড", icon: "▨" },
    { id: "health", label: "স্বাস্থ্য কেন্দ্র", icon: "✚", ready: true },
    { id: "calendar", label: "স্বাস্থ্য ক্যালেন্ডার", icon: "▣", ready: true },
    { id: "breeding", label: "প্রজনন ও ডিম", icon: "◌", ready: true },
    { id: "incubation", label: "ইনকিউবেশন", icon: "◷", ready: true },
    { id: "chicks", label: "বাচ্চা ব্যবস্থাপনা", icon: "♧" },
    { id: "accounts", label: "খামারের হিসাব", icon: "৳", ready: true },
    { id: "feed", label: "খাদ্য ইনভেন্টরি", icon: "▤", ready: true },
    { id: "medicine", label: "ওষুধ ইনভেন্টরি", icon: "✚", ready: true },
    { id: "activities", label: "দৈনিক কার্যক্রম", icon: "☷", ready: true },
    { id: "reports", label: "রিপোর্ট ও বিশ্লেষণ", icon: "▥" },
    { id: "backup", label: "ব্যাকআপ ও রিস্টোর", icon: "◫" },
    { id: "settings", label: "অ্যাডমিন সেটিংস", icon: "⚙" }
  ];

  let token = "";
  let currentUser = null;
  let setupMode = false;
  let searchTimer;
  let activeRecordModule = null;
  let activeRecordAction = "primary";
  let chickenItems = [];

  const recordModules = {
    health: {
      title: "স্বাস্থ্য কেন্দ্র", description: "ভ্যাকসিন, চিকিৎসা, কৃমিনাশক ও স্বাস্থ্য পরীক্ষার ইতিহাস।",
      endpoint: "/api/health-records", button: "＋ স্বাস্থ্য রেকর্ড",
      columns: [["administered_at", "তারিখ"], ["record_type", "ধরন"], ["chicken_id", "Chicken ID"], ["product_name", "ভ্যাকসিন / ওষুধ"], ["next_due_at", "পরবর্তী তারিখ"]],
      form: { title: "স্বাস্থ্য রেকর্ড", fields: [
        ["recordType", "রেকর্ডের ধরন", "select", [["vaccination", "ভ্যাকসিন"], ["treatment", "চিকিৎসা"], ["deworming", "কৃমিনাশক"], ["health_check", "স্বাস্থ্য পরীক্ষা"]], true],
        ["productName", "ভ্যাকসিন / ওষুধ / কার্যক্রমের নাম", "text", null, true],
        ["chickenId", "Chicken ID (ঐচ্ছিক)", "text"],
        ["groupName", "গ্রুপ (ঐচ্ছিক)", "text"],
        ["administeredAt", "তারিখ", "date", null, true],
        ["nextDueAt", "পরবর্তী তারিখ (ভেটেরিনারি পরামর্শ অনুযায়ী)", "date"],
        ["dose", "লেবেল/ভেটেরিনারি নির্দেশিত ডোজ", "text"],
        ["administrationMethod", "প্রয়োগ পদ্ধতি", "text"],
        ["reason", "কারণ", "text"],
        ["symptoms", "লক্ষণ", "text"],
        ["veterinarian", "ভেটেরিনারিয়ান / পরামর্শদাতা", "text"],
        ["notes", "নোট", "textarea"]
      ]}
    },
    calendar: {
      title: "স্বাস্থ্য ক্যালেন্ডার", description: "রেকর্ড করা স্বাস্থ্য কার্যক্রম ও নির্ধারিত পরবর্তী তারিখ।",
      endpoint: "/api/health-records", button: "＋ রিমাইন্ডার রেকর্ড",
      columns: [["next_due_at", "পরবর্তী তারিখ"], ["record_type", "ধরন"], ["chicken_id", "Chicken ID"], ["product_name", "কার্যক্রম"], ["veterinarian", "পরামর্শদাতা"]],
      form: null
    },
    breeding: {
      title: "প্রজনন ও ডিম", description: "বাস্তবে সংগৃহীত ডিমের তথ্য লিখুন; কোনো ফলাফল অনুমান করা হয় না।",
      endpoint: "/api/egg-collections", button: "＋ ডিম সংগ্রহ",
      columns: [["collected_at", "তারিখ"], ["chicken_id", "মা Chicken ID"], ["egg_count", "ডিমের সংখ্যা"], ["condition", "অবস্থা"], ["average_weight_grams", "গড় ওজন (গ্রাম)"]],
      form: { title: "ডিম সংগ্রহ রেকর্ড", fields: [
        ["motherId", "মা Chicken ID (ঐচ্ছিক)", "text"],
        ["eggCount", "ডিমের সংখ্যা", "number", null, true],
        ["collectedAt", "সংগ্রহের তারিখ", "date", null, true],
        ["condition", "ডিমের অবস্থা", "text"],
        ["averageWeightGrams", "গড় ডিমের ওজন (গ্রাম)", "number"],
        ["notes", "নোট", "textarea"]
      ]}
    },
    incubation: {
      title: "ইনকিউবেশন", description: "ইনকিউবেশন ব্যাচ ও প্রকৃত হ্যাচিং ফলাফল রেকর্ড করুন।",
      endpoint: "/api/incubation-batches", button: "＋ ইনকিউবেশন ব্যাচ",
      columns: [["batch_id", "ব্যাচ ID"], ["started_at", "শুরুর তারিখ"], ["total_eggs", "ডিম"], ["hatched_count", "ফুটেছে"], ["status", "অবস্থা"]],
      form: { title: "ইনকিউবেশন ব্যাচ", fields: [
        ["batchId", "ব্যাচ ID", "text", null, true],
        ["totalEggs", "ইনকিউবেশনের ডিম", "number", null, true],
        ["startedAt", "শুরুর তারিখ", "date", null, true],
        ["motherId", "মা Chicken ID (ঐচ্ছিক)", "text"],
        ["expectedHatchAt", "প্রত্যাশিত তারিখ (নিজের পরিকল্পনা)", "date"],
        ["status", "অবস্থা", "select", [["incubating", "ইনকিউবেশনে"], ["hatched", "ফুটেছে"], ["completed", "সম্পন্ন"], ["cancelled", "বাতিল"]], true],
        ["hatchedCount", "ফোটা বাচ্চা", "number"],
        ["unhatchedCount", "না ফোটা ডিম", "number"],
        ["chickDeaths", "বাচ্চার মৃত্যু", "number"],
        ["actualHatchAt", "প্রকৃত হ্যাচ তারিখ", "date"],
        ["notes", "নোট", "textarea"]
      ]}
    },
    feed: {
      title: "খাদ্য ইনভেন্টরি", description: "ফিডের মজুত ও ব্যবহার রেকর্ড করুন।",
      endpoint: "/api/inventory/items", button: "＋ ফিড পণ্য যোগ করুন", category: "feed",
      columns: [["item_id", "Item ID"], ["name", "পণ্যের নাম"], ["remaining_stock", "অবশিষ্ট"], ["unit", "একক"], ["purchased_at", "ক্রয়ের তারিখ"]],
      form: null, secondary: "＋ স্টক ব্যবহার", secondaryAction: "movement"
    },
    medicine: {
      title: "ওষুধ ও ভ্যাকসিন ইনভেন্টরি", description: "ব্যাচ, মেয়াদ ও মজুত ট্র্যাক করুন; মেয়াদোত্তীর্ণ পণ্য ব্যবহার করা যাবে না।",
      endpoint: "/api/inventory/items", button: "＋ ওষুধ / ভ্যাকসিন যোগ করুন", category: "medicine",
      columns: [["item_id", "Item ID"], ["name", "পণ্যের নাম"], ["batch_number", "ব্যাচ"], ["remaining_stock", "অবশিষ্ট"], ["expires_at", "মেয়াদ"], ["expired", "মেয়াদোত্তীর্ণ"]],
      form: null, secondary: "＋ স্টক ব্যবহার", secondaryAction: "movement"
    },
    activities: {
      title: "দৈনিক কার্যক্রম", description: "খামারের দৈনিক কার্যক্রম ও দায়িত্বশীল ব্যক্তির তথ্য রাখুন।",
      endpoint: "/api/activities", button: "＋ কার্যক্রম যোগ করুন",
      columns: [["occurred_at", "তারিখ"], ["activity_type", "ধরন"], ["chicken_id", "Chicken ID"], ["description", "বিবরণ"], ["responsible_person", "দায়িত্বে"]],
      form: { title: "খামারের কার্যক্রম", fields: [
        ["activityType", "কার্যক্রমের ধরন", "select", [["feeding", "খাওয়ানো"], ["water", "পানি ব্যবস্থাপনা"], ["cleaning", "পরিষ্কার"], ["inspection", "স্বাস্থ্য পরীক্ষা"], ["purchase", "ক্রয়"], ["sale", "বিক্রি"], ["other", "অন্যান্য"]], true],
        ["occurredAt", "তারিখ", "date", null, true],
        ["description", "বিবরণ", "text", null, true],
        ["chickenId", "Chicken ID (ঐচ্ছিক)", "text"],
        ["groupName", "গ্রুপ (ঐচ্ছিক)", "text"],
        ["responsiblePerson", "দায়িত্বশীল ব্যক্তি", "text"],
        ["notes", "নোট", "textarea"]
      ]}
    }
  };

  const inventoryForms = {
    feed: { title: "ফিড পণ্য ও প্রাথমিক মজুত", category: "feed" },
    medicine: { title: "ওষুধ / ভ্যাকসিন ও প্রাথমিক মজুত", category: null }
  };
  const inventoryItemFields = [
    ["name", "পণ্যের নাম", "text", null, true],
    ["category", "বিভাগ", "select", [["feed", "ফিড"], ["medicine", "ওষুধ"], ["vaccine", "ভ্যাকসিন"]], true],
    ["batchNumber", "ব্যাচ নম্বর", "text"],
    ["purchaseDate", "ক্রয়ের তারিখ", "date"],
    ["expiresAt", "মেয়াদ শেষের তারিখ", "date"],
    ["initialQuantity", "প্রাথমিক মজুত", "number"],
    ["unit", "একক (কেজি / প্যাকেট / বোতল)", "text", null, true],
    ["unitCost", "প্রতি এককের ক্রয়মূল্য (৳)", "number"],
    ["lowStockThreshold", "কম-স্টক সতর্কতা সীমা", "number"],
    ["supplier", "সরবরাহকারী", "text"],
    ["storageLocation", "সংরক্ষণের স্থান", "text"],
    ["storageInstructions", "সংরক্ষণ নির্দেশনা", "text"],
    ["notes", "নোট", "textarea"]
  ];
  const movementFields = [
    ["itemId", "Inventory Item ID", "text", null, true],
    ["movementType", "লেনদেন", "select", [["stock_in", "স্টক যোগ"], ["stock_out", "ব্যবহার / স্টক কমানো"]], true],
    ["quantity", "পরিমাণ", "number", null, true],
    ["unitCost", "প্রতি এককের মূল্য (৳)", "number"],
    ["occurredAt", "তারিখ", "date", null, true],
    ["reason", "কারণ", "text"]
  ];

  const $ = selector => document.querySelector(selector);
  const authView = $("#authView");
  const appView = $("#appView");
  const authForm = $("#authForm");
  const authMessage = $("#authMessage");
  const apiState = $("#apiState");
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const bnNumber = value => new Intl.NumberFormat("bn-BD").format(Number(value) || 0);
  const taka = paisa => `৳${new Intl.NumberFormat("bn-BD", { maximumFractionDigits: 2 }).format((Number(paisa) || 0) / 100)}`;
  const stockLabel = rows => (rows || []).map(row => `${bnNumber(row.quantity)} ${row.unit}`).join(" · ") || bnNumber(0);
  const localDate = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  };
  const genderLabel = value => ({ male: "পুরুষ", female: "মাদি", unknown: "অজানা" }[value] || value);
  const statusLabel = value => ({ active: "সক্রিয়", sold: "বিক্রি", deceased: "মৃত", transferred: "স্থানান্তর" }[value] || value);

  function setMessage(element, message, success = false) {
    element.textContent = message;
    element.classList.toggle("success", success);
  }

  function setNotice(message) {
    const notice = $("#notice");
    notice.textContent = message;
    notice.classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function api(path, options = {}) {
    if (!API_BASE) throw new Error("সার্ভার ঠিকানা সেট করা হয়নি।");
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: "omit"
      });
    } catch {
      throw new Error("সার্ভারের সাথে সংযোগ করা যাচ্ছে না।");
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "অনুরোধ সম্পন্ন হয়নি।");
    return payload;
  }

  async function checkApi() {
    if (!API_BASE) {
      apiState.textContent = "সার্ভার এখনো configure করা হয়নি।";
      return;
    }
    try {
      await api("/api/health");
      apiState.textContent = "নিরাপদ সার্ভার সংযুক্ত।";
    } catch (error) {
      apiState.textContent = error.message;
    }
  }

  function setSetupMode(enabled) {
    setupMode = enabled;
    $("#authEyebrow").textContent = enabled ? "INITIAL SETUP" : "WELCOME BACK";
    $("#authTitle").textContent = enabled ? "Owner account তৈরি করুন" : "অ্যাডমিন লগইন";
    $("#authDescription").textContent = enabled
      ? "শুধু প্রথম সেটআপে পাওয়া গোপন টোকেন দিয়ে Owner account তৈরি করুন।"
      : "খামারের সুরক্ষিত ড্যাশবোর্ডে প্রবেশ করুন।";
    $("#authSubmit").textContent = enabled ? "Owner account তৈরি করুন" : "নিরাপদে লগইন";
    $("#setupToggle").textContent = enabled ? "লগইনে ফিরে যান" : "প্রথমবার? Owner account তৈরি করুন";
    $(".setup-only").classList.toggle("hidden", !enabled);
    authForm.elements.password.autocomplete = enabled ? "new-password" : "current-password";
    authForm.elements.password.minLength = enabled ? 14 : 1;
    authForm.elements.setupToken.required = enabled;
    setMessage(authMessage, "");
  }

  async function submitAuth(event) {
    event.preventDefault();
    const submit = $("#authSubmit");
    submit.disabled = true;
    setMessage(authMessage, "");
    try {
      const body = Object.fromEntries(new FormData(authForm).entries());
      const path = setupMode ? "/api/setup" : "/api/login";
      const result = await api(path, { method: "POST", body: JSON.stringify(body) });
      if (setupMode) {
        setSetupMode(false);
        authForm.elements.username.value = body.username;
        authForm.elements.password.value = "";
        setMessage(authMessage, "Owner account তৈরি হয়েছে। এখন লগইন করুন।", true);
      } else {
        token = result.token;
        currentUser = result.user;
        showApp();
      }
    } catch (error) {
      setMessage(authMessage, error.message);
    } finally {
      submit.disabled = false;
    }
  }

  function showApp() {
    authView.classList.add("hidden");
    appView.classList.remove("hidden");
    $("#userName").textContent = currentUser?.username || "Owner";
    $("#userRole").textContent = currentUser?.role || "Owner";
    renderNavigation();
    openModule("dashboard");
  }

  function renderNavigation() {
    const visibleModules = currentUser?.role === "employee" ? modules.filter(module => module.id !== "accounts") : modules;
    $("#sideNav").innerHTML = visibleModules.map(module => `
      <button type="button" class="nav-item" data-module="${module.id}" aria-label="${escapeHtml(module.label)}">
        <span class="nav-icon" aria-hidden="true">${module.icon}</span><span>${escapeHtml(module.label)}</span>
        ${module.ready ? "" : '<small class="soon-dot">পরবর্তী</small>'}
      </button>`).join("");
  }

  function openModule(id) {
    const module = modules.find(item => item.id === id) || modules[0];
    document.querySelectorAll(".page-section").forEach(section => section.classList.add("hidden"));
    document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.module === module.id));
    $("#pageTitle").textContent = module.label;
    $("#sidebar").classList.remove("open");
    $("#notice").classList.add("hidden");
    if (module.id === "dashboard") {
      $("#dashboardPage").classList.remove("hidden");
      loadDashboard();
    } else if (module.id === "chickens") {
      $("#chickensPage").classList.remove("hidden");
      loadChickens();
    } else if (module.id === "accounts") {
      $("#accountsPage").classList.remove("hidden");
      loadTransactions();
    } else if (recordModules[module.id]) {
      $("#recordsPage").classList.remove("hidden");
      loadRecords(module.id);
    } else {
      $("#comingSoonPage").classList.remove("hidden");
      $("#comingTitle").textContent = module.label;
    }
  }

  function renderStats(data) {
    const chicken = data.chickens || {};
    const finances = data.finances || {};
    const stats = [
      ["মোট মুরগি", chicken.total, "♧", "সকল অবস্থার রেকর্ড"],
      ["সক্রিয়", chicken.active, "◉", "খামারে থাকা মুরগি"],
      ["পুরুষ", chicken.male, "♂", "সক্রিয় মুরগি"],
      ["মাদি", chicken.female, "♀", "সক্রিয় মুরগি"],
      ["অজানা লিঙ্গ", chicken.unknown_gender, "?", "সক্রিয় মুরগি"],
      ["সংগৃহীত ডিম", data.eggs_collected, "◌", "মোট ডিমের রেকর্ড"],
      ["ইনকিউবেশনে", data.eggs_incubating, "◷", "বর্তমান ব্যাচ"],
      ["ফুটেছে", data.chicks_hatched, "♧", "ইনকিউবেশন রেকর্ড"],
      ["বিক্রি হয়েছে", chicken.sold, "↗", "ঐতিহাসিক রেকর্ড"],
      ["মৃত", chicken.deceased, "−", "ঐতিহাসিক রেকর্ড"],
      ["মোট ফিড স্টক", stockLabel(data.inventory?.feed), "▤", "একক অনুযায়ী বর্তমান মজুত"],
      ["ওষুধ স্টক", stockLabel(data.inventory?.medicine), "✚", "মেয়াদোত্তীর্ণ বাদে"]
    ];
    if (data.finances) {
      stats.splice(10, 0,
        ["মাসিক আয়", taka(finances.monthly_income), "৳", "চলতি মাস"],
        ["মাসিক ব্যয়", taka(finances.monthly_expenses), "৳", "চলতি মাস"],
        ["বর্তমান ব্যালেন্স", taka(finances.balance), "=", "সর্বমোট আয় − ব্যয়"]);
    }
    $("#statGrid").innerHTML = stats.map(([label, value, icon, foot]) => `
      <article class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div>
      <div class="stat-value">${typeof value === "string" ? escapeHtml(value) : bnNumber(value)}</div><div class="stat-foot">${foot}</div></article>`).join("");

    $("#financeSummary").innerHTML = finances.balance === undefined ? '<div class="empty-state">এই আর্থিক তথ্য দেখার অনুমতি নেই।</div>' : `
      <div class="finance-box"><small>সর্বমোট আয়</small><b>${taka(finances.income)}</b></div>
      <div class="finance-box negative"><small>সর্বমোট ব্যয়</small><b>${taka(finances.expenses)}</b></div>
      <div class="finance-box"><small>মাসিক আয়</small><b>${taka(finances.monthly_income)}</b></div>
      <div class="finance-box"><small>বর্তমান ব্যালেন্স</small><b>${taka(finances.balance)}</b></div>`;

    const lowStock = data.low_stock || [];
    $("#stockAlerts").innerHTML = lowStock.length ? lowStock.map(item =>
      `<div class="alert-row">${escapeHtml(item.name)} · ${bnNumber(item.quantity)} ${escapeHtml(item.unit)}</div>`).join("")
      : '<div class="empty-state">কোনো কম-স্টক সতর্কতা নেই।</div>';
    const reminders = data.upcoming_health || [];
    $("#healthReminders").innerHTML = reminders.length ? reminders.map(item =>
      `<div class="alert-row">${escapeHtml(item.product_name)} · ${escapeHtml(item.next_due_at)}</div>`).join("")
      : '<div class="empty-state">কোনো আসন্ন স্বাস্থ্য কার্যক্রম রেকর্ড নেই।</div>';
  }

  function renderChickenRows(items) {
    if (!items.length) return '<div class="empty-state">কোনো মুরগির রেকর্ড পাওয়া যায়নি। প্রথম রেকর্ড যোগ করুন।</div>';
    return `<table><thead><tr><th>CHICKEN ID</th><th>নাম / ট্যাগ</th><th>জাত</th><th>লিঙ্গ</th><th>ওজন</th><th>অবস্থা</th><th>প্রবেশ</th><th>প্রোফাইল</th><th>পরিবর্তন</th></tr></thead><tbody>${items.map(item => `
      <tr><td class="cell-strong">${escapeHtml(item.chicken_id)}</td><td>${escapeHtml(item.name || "—")}<br><small>${escapeHtml(item.tag_number)}</small></td>
      <td>${escapeHtml(item.breed)}</td><td>${genderLabel(item.gender)}</td><td>${item.current_weight_grams ? `${bnNumber(item.current_weight_grams)} গ্রাম` : "—"}</td>
      <td><span class="status-pill">${statusLabel(item.status)}</span></td><td>${escapeHtml(item.entry_date)}</td>
      <td><button class="text-button" type="button" data-profile-id="${escapeHtml(item.chicken_id)}">দেখুন</button>${item.public_id ? `<br><a class="text-button" href="profile.html?id=${encodeURIComponent(item.public_id)}" target="_blank" rel="noopener">Public ↗</a>` : ""}</td>
      <td><button class="text-button" type="button" data-edit-id="${escapeHtml(item.chicken_id)}">Edit</button></td></tr>`).join("")}</tbody></table>`;
  }

  async function loadChickens() {
    $("#chickenTable").innerHTML = '<div class="empty-state">রেকর্ড লোড হচ্ছে…</div>';
    try {
      const params = new URLSearchParams();
      if ($("#chickenSearch").value.trim()) params.set("q", $("#chickenSearch").value.trim());
      if ($("#chickenStatus").value) params.set("status", $("#chickenStatus").value);
      if ($("#chickenGender").value) params.set("gender", $("#chickenGender").value);
      const data = await api(`/api/chickens?${params}`);
      chickenItems = data.items || [];
      $("#chickenTable").innerHTML = renderChickenRows(chickenItems);
    } catch (error) {
      $("#chickenTable").innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    }
  }

  async function loadDashboard() {
    $("#statGrid").innerHTML = '<div class="empty-state">ডাটাবেস থেকে তথ্য লোড হচ্ছে…</div>';
    try {
      const data = await api("/api/dashboard");
      renderStats(data);
      const recent = await api("/api/chickens?limit=5");
      $("#recentChickens").innerHTML = recent.items?.length
        ? `<table><thead><tr><th>ID</th><th>জাত</th><th>লিঙ্গ</th><th>অবস্থা</th></tr></thead><tbody>${recent.items.map(item => `<tr><td class="cell-strong">${escapeHtml(item.chicken_id)}</td><td>${escapeHtml(item.breed)}</td><td>${genderLabel(item.gender)}</td><td>${statusLabel(item.status)}</td></tr>`).join("")}</tbody></table>`
        : '<div class="empty-state">ডাটাবেসে এখনো মুরগির রেকর্ড নেই।</div>';
    } catch (error) {
      $("#statGrid").innerHTML = "";
      setNotice(error.message);
    }
  }

  async function loadTransactions() {
    $("#transactionTable").innerHTML = '<div class="empty-state">লেনদেন লোড হচ্ছে…</div>';
    try {
      const data = await api("/api/transactions");
      const rows = data.items || [];
      $("#transactionTable").innerHTML = rows.length ? `<table><thead><tr><th>তারিখ</th><th>লেনদেন ID</th><th>ধরন</th><th>বিভাগ</th><th>বিবরণ</th><th>পরিমাণ</th></tr></thead><tbody>${rows.map(item => `
        <tr><td>${escapeHtml(item.occurred_at)}</td><td class="cell-strong">${escapeHtml(item.transaction_id)}</td>
        <td>${item.direction === "income" ? "আয়" : "ব্যয়"}</td><td>${escapeHtml(item.category)}</td>
        <td>${escapeHtml(item.description)}</td><td>${taka(item.total_amount_paisa)}</td></tr>`).join("")}</tbody></table>`
        : '<div class="empty-state">কোনো লেনদেন রেকর্ড নেই।</div>';
    } catch (error) {
      $("#transactionTable").innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    }
  }

  function renderFields(fields) {
    return fields.map(([name, label, type, options, required]) => {
      const requiredAttr = required ? " required" : "";
      const wide = type === "textarea" ? " full-width" : "";
      let input;
      if (type === "select") {
        input = `<select name="${name}"${requiredAttr}><option value="">নির্বাচন করুন</option>${options.map(([value, title]) => `<option value="${value}">${escapeHtml(title)}</option>`).join("")}</select>`;
      } else if (type === "textarea") {
        input = `<textarea name="${name}" maxlength="2000" rows="3"${requiredAttr}></textarea>`;
      } else {
        const numeric = type === "number" ? ' min="0" step="any"' : "";
        input = `<input name="${name}" type="${type}" maxlength="${type === "text" ? 300 : ""}"${numeric}${requiredAttr}>`;
      }
      return `<label class="${wide.trim()}">${escapeHtml(label)}${input}</label>`;
    }).join("");
  }

  function renderRecordTable(items, columns) {
    if (!items.length) return '<div class="empty-state">এখনো কোনো রেকর্ড নেই। বাস্তব তথ্য যোগ করলে এখানে দেখা যাবে।</div>';
    return `<table><thead><tr>${columns.map(([, title]) => `<th>${escapeHtml(title)}</th>`).join("")}</tr></thead><tbody>${items.map(item => `
      <tr>${columns.map(([key]) => {
        let value = item[key];
        if (key === "record_type") value = ({ vaccination: "ভ্যাকসিন", treatment: "চিকিৎসা", deworming: "কৃমিনাশক", health_check: "স্বাস্থ্য পরীক্ষা" })[value] || value;
        if (key === "status") value = ({ incubating: "ইনকিউবেশনে", hatched: "ফুটেছে", completed: "সম্পন্ন", cancelled: "বাতিল" })[value] || value;
        if (key === "expired") value = value ? "হ্যাঁ" : "না";
        if (key === "average_weight_grams" && value) value = `${bnNumber(value)} g`;
        if (key === "egg_count" || key === "total_eggs" || key === "hatched_count") value = bnNumber(value);
        return `<td>${escapeHtml(value || "—")}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table>`;
  }

  async function loadRecords(moduleId) {
    activeRecordModule = moduleId;
    const config = recordModules[moduleId];
    $("#recordsTitle").textContent = config.title;
    $("#recordsDescription").textContent = config.description;
    $("#addRecordButton").textContent = config.button;
    const secondary = $("#secondaryRecordButton");
    secondary.classList.toggle("hidden", !config.secondary);
    if (config.secondary) secondary.textContent = config.secondary;
    $("#recordsTable").innerHTML = '<div class="empty-state">রেকর্ড লোড হচ্ছে…</div>';
    try {
      const data = await api(config.endpoint);
      let items = data.items || [];
      if (moduleId === "calendar") items = items.filter(item => item.next_due_at);
      if (moduleId === "feed") items = items.filter(item => item.category === "feed");
      if (moduleId === "medicine") items = items.filter(item => ["medicine", "vaccine"].includes(item.category));
      $("#recordsTable").innerHTML = renderRecordTable(items, config.columns);
    } catch (error) {
      $("#recordsTable").innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    }
  }

  function openRecordForm(action = "primary") {
    activeRecordAction = action;
    const config = recordModules[activeRecordModule];
    let title, fields;
    if (action === "movement") {
      title = "স্টক পরিবর্তন";
      fields = movementFields;
    } else if (activeRecordModule === "feed" || activeRecordModule === "medicine") {
      const inventory = inventoryForms[activeRecordModule];
      title = inventory.title;
      fields = inventoryItemFields;
    } else {
      const selectedForm = config.form || (activeRecordModule === "calendar" ? recordModules.health.form : null);
      title = selectedForm?.title || config.title;
      fields = selectedForm?.fields || [];
    }
    $("#recordFormEyebrow").textContent = config.title.toUpperCase();
    $("#recordFormTitle").textContent = title;
    $("#recordFormFields").innerHTML = renderFields(fields);
    $("#recordMessage").textContent = "";
    $("#recordSubmit").disabled = false;
    const form = $("#recordForm");
    form.dataset.requestId = "";
    const dateField = form.querySelector('[type="date"]');
    if (dateField) dateField.value = localDate();
    if (activeRecordModule === "feed" && action === "primary") form.elements.category.value = "feed";
    if (activeRecordModule === "medicine" && action === "primary") form.elements.category.value = "medicine";
    $("#recordDialog").showModal();
  }

  async function submitRecord(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $("#recordSubmit");
    const fields = Object.fromEntries(new FormData(form).entries());
    const config = recordModules[activeRecordModule];
    let endpoint = config.endpoint;
    if (activeRecordAction === "movement") {
      endpoint = "/api/inventory/movements";
      form.dataset.requestId ||= crypto.randomUUID();
      fields.requestId = form.dataset.requestId;
    } else if (activeRecordModule === "feed" || activeRecordModule === "medicine") {
      endpoint = "/api/inventory/items";
    }
    button.disabled = true;
    setMessage($("#recordMessage"), "");
    try {
      await api(endpoint, { method: "POST", body: JSON.stringify(fields) });
      form.reset();
      $("#recordDialog").close();
      loadRecords(activeRecordModule);
    } catch (error) {
      setMessage($("#recordMessage"), error.message);
    } finally {
      button.disabled = false;
    }
  }

  async function submitChicken(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $("#chickenSubmit");
    const fields = Object.fromEntries(new FormData(form).entries());
    button.disabled = true;
    setMessage($("#chickenMessage"), "");
    try {
      if (form.dataset.editId) {
        await api(`/api/chickens/${encodeURIComponent(form.dataset.editId)}`, { method: "PATCH", body: JSON.stringify(fields) });
      } else {
        await api("/api/chickens", { method: "POST", body: JSON.stringify(fields) });
      }
      form.reset();
      form.dataset.editId = "";
      $("#chickenDialog").close();
      openModule("chickens");
    } catch (error) {
      setMessage($("#chickenMessage"), error.message);
    } finally {
      button.disabled = false;
    }

    async function openChickenProfile(chickenId) {
      $("#profileDialog").dataset.chickenId = chickenId;
      $("#profileDialogTitle").textContent = `${chickenId} · প্রোফাইল`;
      $("#profileDialogContent").innerHTML = '<div class="empty-state">প্রোফাইল লোড হচ্ছে…</div>';
      $("#profileDialog").showModal();
      try {
        const data = await api(`/api/chickens/${encodeURIComponent(chickenId)}`);
        const chicken = data.chicken;
        const history = data.history || {};
        const info = [
          ["Chicken ID", chicken.chicken_id], ["ট্যাগ", chicken.tag_number], ["নাম", chicken.name],
          ["জাত", chicken.breed], ["লিঙ্গ", genderLabel(chicken.gender)], ["জন্ম", chicken.date_of_birth],
          ["ওজন", chicken.current_weight_grams ? `${bnNumber(chicken.current_weight_grams)} গ্রাম` : "—"],
          ["অবস্থা", statusLabel(chicken.status)], ["মায়ের ID", chicken.mother_chicken_id]
        ];
        const list = (items, render) => items?.length ? `<div class="table-wrap"><table><tbody>${items.map(render).join("")}</tbody></table></div>` : '<div class="empty-state">কোনো রেকর্ড নেই।</div>';
        $("#profileDialogContent").innerHTML = `
          <div class="profile-summary">${info.map(([label, value]) => `<div><small>${escapeHtml(label)}</small><b>${escapeHtml(value || "—")}</b></div>`).join("")}</div>
          <button class="button button-secondary" type="button" data-show-weight>＋ ওজন আপডেট</button>
          <form class="form-grid hidden" data-weight-form>
            <label>ওজন (গ্রাম)<input name="weightGrams" type="number" min="1" step="1" required></label>
            <label>মাপার তারিখ<input name="measuredAt" type="date" required></label>
            <label class="full-width">নোট<input name="notes" maxlength="1000"></label>
            <button class="button button-primary full-width" type="submit">ওজন সংরক্ষণ</button>
          </form>
          <div class="profile-history"><h3>ওজনের ইতিহাস</h3>${list(history.weights, item => `<tr><td>${escapeHtml(item.measured_at)}</td><td>${bnNumber(item.weight_grams)} g</td></tr>`)}
          <h3>স্বাস্থ্য ইতিহাস</h3>${list(history.health, item => `<tr><td>${escapeHtml(item.administered_at)}</td><td>${escapeHtml(item.record_type)}</td><td>${escapeHtml(item.product_name)}</td></tr>`)}
          <h3>ডিম সংগ্রহ</h3>${list(history.eggCollections, item => `<tr><td>${escapeHtml(item.collected_at)}</td><td>${bnNumber(item.egg_count)} ডিম</td></tr>`)}
          <h3>সন্তান / বাচ্চা</h3>${list(history.children, item => `<tr><td>${escapeHtml(item.chicken_id)}</td><td>${escapeHtml(item.name || "—")}</td><td>${escapeHtml(item.breed)}</td></tr>`)}
          <h3>কার্যক্রম</h3>${list(history.activities, item => `<tr><td>${escapeHtml(item.occurred_at)}</td><td>${escapeHtml(item.activity_type)}</td><td>${escapeHtml(item.description)}</td></tr>`)}</div>`;
      $("#profileDialogContent").querySelector('[name="measuredAt"]').value = localDate();
      } catch (error) {
        $("#profileDialogContent").innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
      }
    }

    function openChickenEditor(chickenId) {
      const chicken = chickenItems.find(item => item.chicken_id === chickenId);
      if (!chicken) return;
      const form = $("#chickenForm");
      form.reset();
      form.dataset.editId = chickenId;
      $("#chickenFormTitle").textContent = "মুরগির তথ্য পরিবর্তন";
      $("#chickenSubmit").textContent = "পরিবর্তন সংরক্ষণ";
      form.elements.chickenId.value = chicken.chicken_id;
      form.elements.chickenId.readOnly = true;
      form.elements.tagNumber.value = chicken.tag_number;
      form.elements.tagNumber.readOnly = true;
      form.elements.name.value = chicken.name || "";
      form.elements.breed.value = chicken.breed;
      form.elements.gender.value = chicken.gender;
      form.elements.status.value = chicken.status;
      form.elements.dateOfBirth.value = chicken.date_of_birth || "";
      form.elements.notes.value = chicken.notes || "";
      form.elements.weightGrams.closest("label").classList.add("hidden");
      form.elements.purchasePrice.closest("label").classList.add("hidden");
      form.elements.motherId.closest("label").classList.add("hidden");
      $("#chickenDialog").showModal();
    }
  }

  async function submitTransaction(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const fields = Object.fromEntries(new FormData(form).entries());
    form.dataset.requestId ||= crypto.randomUUID();
    fields.requestId = form.dataset.requestId;
    button.disabled = true;
    setMessage($("#transactionMessage"), "");
    try {
      await api("/api/transactions", { method: "POST", body: JSON.stringify(fields) });
      form.reset();
      form.dataset.requestId = "";
      $("#transactionDialog").close();
      openModule("accounts");
    } catch (error) {
      setMessage($("#transactionMessage"), error.message);
    } finally {
      button.disabled = false;
    }
  }

  async function logout() {
    let logoutFailed = false;
    try { await api("/api/logout", { method: "POST" }); } catch { logoutFailed = true; }
    token = "";
    currentUser = null;
    appView.classList.add("hidden");
    authView.classList.remove("hidden");
    authForm.reset();
    if (logoutFailed) setMessage(authMessage, "এই ডিভাইস থেকে লগআউট হয়েছে, তবে সার্ভারের সেশন বাতিল নিশ্চিত হয়নি।");
  }

  $("#setupToggle").addEventListener("click", () => setSetupMode(!setupMode));
  authForm.addEventListener("submit", submitAuth);
  $("#sideNav").addEventListener("click", event => {
    const button = event.target.closest("[data-module]");
    if (button) openModule(button.dataset.module);
  });
  document.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => openModule(button.dataset.open)));
  $("#refreshButton").addEventListener("click", loadDashboard);
  $("#addChickenButton").addEventListener("click", () => {
    const form = $("#chickenForm");
    form.reset();
    form.dataset.editId = "";
    form.elements.chickenId.readOnly = false;
    form.elements.tagNumber.readOnly = false;
    form.elements.weightGrams.closest("label").classList.remove("hidden");
    form.elements.purchasePrice.closest("label").classList.remove("hidden");
    form.elements.motherId.closest("label").classList.remove("hidden");
    $("#chickenFormTitle").textContent = "নতুন মুরগি যোগ করুন";
    $("#chickenSubmit").textContent = "রেকর্ড সংরক্ষণ";
    form.elements.entryDate.value = localDate();
    $("#chickenDialog").showModal();
  });
  $("#addTransactionButton").addEventListener("click", () => {
    $("#transactionForm").reset();
    $("#transactionForm").elements.date.value = localDate();
    $("#transactionDialog").showModal();
  });
  $("#addRecordButton").addEventListener("click", () => openRecordForm());
  $("#secondaryRecordButton").addEventListener("click", () => openRecordForm("movement"));
  $("#chickenForm").addEventListener("submit", submitChicken);
  $("#chickenTable").addEventListener("click", event => {
    const profileButton = event.target.closest("[data-profile-id]");
    const editButton = event.target.closest("[data-edit-id]");
    if (profileButton) openChickenProfile(profileButton.dataset.profileId);
    if (editButton) openChickenEditor(editButton.dataset.editId);
  });
  $("#profileDialogContent").addEventListener("click", event => {
    if (event.target.closest("[data-show-weight]")) {
      $("#profileDialogContent").querySelector("[data-weight-form]").classList.toggle("hidden");
    }
  });
  $("#profileDialogContent").addEventListener("submit", async event => {
    const form = event.target.closest("[data-weight-form]");
    if (!form) return;
    event.preventDefault();
    const chickenId = $("#profileDialog").dataset.chickenId;
    const fields = Object.fromEntries(new FormData(form).entries());
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      await api("/api/weight-records", { method: "POST", body: JSON.stringify({ ...fields, chickenId }) });
      await openChickenProfile(chickenId);
      loadChickens();
    } catch (error) {
      setNotice(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $("#transactionForm").addEventListener("submit", submitTransaction);
  $("#recordForm").addEventListener("submit", submitRecord);
  document.querySelectorAll(".close-dialog").forEach(button => button.addEventListener("click", () => button.closest("dialog").close()));
  $("#chickenSearch").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadChickens, 250);
  });
  $("#chickenStatus").addEventListener("change", loadChickens);
  $("#chickenGender").addEventListener("change", loadChickens);
  $("#logoutButton").addEventListener("click", logout);
  $("#menuButton").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  checkApi();
})();
