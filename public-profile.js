(() => {
  "use strict";
  const title = document.getElementById("profileTitle");
  const content = document.getElementById("profileContent");
  const message = document.getElementById("profileMessage");
  const publicId = new URLSearchParams(location.search).get("id") || "";
  const apiBase = String(window.FARM_CONFIG?.apiBaseUrl || "").replace(/\/+$/, "");
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const gender = value => ({ male: "পুরুষ", female: "মাদি", unknown: "অজানা" }[value] || "—");
  const status = value => ({ active: "সক্রিয়", sold: "বিক্রি", deceased: "মৃত", transferred: "স্থানান্তর" }[value] || "—");

  async function load() {
    if (!/^[a-f0-9]{64}$/.test(publicId)) {
      title.textContent = "প্রোফাইল পাওয়া যায়নি";
      message.textContent = "QR বা profile link-টি সঠিক নয়।";
      message.classList.add("public-error");
      return;
    }
    if (!apiBase) {
      title.textContent = "সার্ভার প্রস্তুত নয়";
      message.textContent = "এই profile দেখার জন্য farm API configure করা প্রয়োজন।";
      message.classList.add("public-error");
      return;
    }
    try {
      const response = await fetch(`${apiBase}/api/public/chickens/${publicId}`, { credentials: "omit" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Profile পাওয়া যায়নি।");
      const chicken = result.chicken;
      title.textContent = chicken.name || chicken.chicken_id;
      const fields = [
        ["Chicken ID", chicken.chicken_id],
        ["Ring / Tag", chicken.tag_number],
        ["জাত", chicken.breed],
        ["লিঙ্গ", gender(chicken.gender)],
        ["জন্ম তারিখ", chicken.date_of_birth],
        ["বর্তমান ওজন", chicken.current_weight_grams ? `${chicken.current_weight_grams} গ্রাম` : ""],
        ["অবস্থা", status(chicken.status)]
      ];
      content.innerHTML = fields.map(([label, value]) => `<div><small>${escapeHtml(label)}</small><b>${escapeHtml(value || "—")}</b></div>`).join("");
    } catch (error) {
      title.textContent = "প্রোফাইল লোড হয়নি";
      message.textContent = error.message;
      message.classList.add("public-error");
    }
  }
  load();
})();
