/* Edit mode for the party boards. Runs only when the link has an edit code. */
(function () {
  var P = window.__party; if (!P || !P.tok) return;
  var D = document, main = D.querySelector("main") || D.body;
  function el(t, a, x) { var e = D.createElement(t); for (var k in a) e.setAttribute(k, a[k]); if (x) e.textContent = x; return e; }
  function write(h) { D.open(); D.write(h); D.close(); }
  function withEd(h) { var i = h.lastIndexOf("</body>"), s = '<script data-ed src="/party/edit.js?v=2"><\/script>'; return i < 0 ? h + s : h.slice(0, i) + s + h.slice(i); }
  P.withEd = withEd;
  var css = el("style", { "data-ed": "" });
  css.textContent = "#edbar{position:fixed;left:0;right:0;bottom:0;z-index:99;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;align-items:center;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#1c4536;color:#fff;box-shadow:0 -4px 16px rgba(0,0,0,.3);font-size:15px}#edbar button{font:600 15px/1 inherit;font-family:inherit;min-height:44px;padding:0 16px;border-radius:99px;border:1px solid #e4d09a;background:none;color:#fff;cursor:pointer}#edbar button.go{background:#e4d09a;color:#1c4536}#edbar button:disabled{opacity:.45}#edbar span{flex-basis:100%;text-align:center}body{padding-bottom:130px!important}[contenteditable]{outline:1px dashed #b99a45;outline-offset:-2px;min-height:1.4em;cursor:text}[contenteditable]:focus{outline:2px solid #d8b24a;background:rgba(228,208,154,.18)}.edrow>td{background:rgba(228,208,154,.12)}";
  D.head.appendChild(css);
  var bar = el("div", { id: "edbar", "data-ed": "", role: "toolbar", "aria-label": "Edit" }), msg = el("span", { role: "status" });
  function btn(t, f, c) { var b = el("button", { type: "button" }, t); if (c) b.className = c; b.onclick = f; bar.appendChild(b); return b; }
  bar.appendChild(msg); D.body.appendChild(bar);

  if (P.mode !== "edit") {
    msg.textContent = P.note || ""; P.note = "";
    btn("Edit this page", function () { P.mode = "edit"; write(withEd(P.html.replace(/<script(?=[\s>])/g, '<script type="text/keep"'))); }, "go");
    return;
  }

  /* ---- edit mode ---- */
  var dirty = false, cur = null;
  msg.textContent = "Tap any text to change it, then Save.";
  function editable(root) {
    [].forEach.call(root.querySelectorAll("td,p,li,h3"), function (e) {
      if (e.closest(".maps,.taphint,dialog") || e.querySelector(".maps") || e.closest("[data-ed]")) return;
      if (e.tagName === "P" && e.closest("td,li")) return;
      e.setAttribute("contenteditable", "plaintext-only"); if (e.contentEditable !== "plaintext-only") e.setAttribute("contenteditable", "true");
    });
  }
  editable(main);
  function num(s) { var m = String(s).match(/₱\s*([\d,]+(?:\.\d+)?)/); return m ? parseFloat(m[1].replace(/,/g, "")) : null; }
  function peso(n) { return "₱" + (Math.round(n * 100) / 100).toLocaleString("en-US"); }
  function parts(t) {
    var tot = 0, g = null, groups = [], end = null;
    [].forEach.call(t.rows, function (r) {
      var c = r.querySelector(".n:last-child"), x = r.textContent.trim();
      if (r.classList.contains("grp")) { g = { r: r, v: num(x), s: 0 }; groups.push(g); return; }
      if (r.closest("thead")) return;
      if (/^(Total|Planned total)/.test(x)) { end = c && { c: c, v: num(c.textContent) }; return; }
      var v = c && num(c.textContent); if (v) { tot += v; if (g) g.s += v; }
    });
    return { tot: tot, groups: groups.filter(function (q) { return q.v !== null; }), end: end };
  }
  /* A table adds itself up again only if its amounts already matched before editing. */
  var auto = [].filter.call(main.querySelectorAll("table"), function (t) { var p = parts(t); return p.end && p.end.v === p.tot && p.groups.every(function (g) { return g.v === g.s; }); });
  function resum(t) {
    if (auto.indexOf(t) < 0) return; var p = parts(t);
    if (p.end.v !== p.tot) p.end.c.textContent = peso(p.tot);
    p.groups.forEach(function (g) {
      if (g.v === g.s) return; var w = D.createTreeWalker(g.r, 4), n, last = null;
      while ((n = w.nextNode())) if (/₱/.test(n.data)) last = n;
      if (last) last.data = last.data.replace(/₱\s*[\d,]+(?:\.\d+)?/, peso(g.s));
    });
  }
  D.addEventListener("input", function (e) { dirty = true; save.disabled = false; var t = e.target.closest && e.target.closest("table"); if (t) resum(t); });
  D.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.isContentEditable) { e.preventDefault(); e.target.blur(); } });
  D.addEventListener("paste", function (e) { if (!e.target.closest || !e.target.closest("[contenteditable]")) return; e.preventDefault(); D.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s+/g, " ")); });
  D.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a[href]"); if (a && a.closest("main")) e.preventDefault(); }, true);
  D.addEventListener("focusin", function (e) {
    if (!e.target.closest || e.target.closest("#edbar")) return;
    if (cur) cur.classList.remove("edrow");
    disarm();
    var r = e.target.closest("tbody tr,li"); cur = r && !r.classList.contains("grp") ? r : null;
    if (cur) cur.classList.add("edrow"); add.disabled = del.disabled = !cur;
  });
  window.addEventListener("beforeunload", window.__edbu = function (e) { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
  btn("Cancel", function () { if (dirty && !this.arm) { this.arm = true; this.textContent = "Tap again to cancel"; msg.textContent = "Your changes are not saved yet."; return; } done(""); });
  var add = btn("Add row", function () {
    var n = cur.cloneNode(true); n.classList.remove("edrow");
    if (n.tagName === "TR") [].forEach.call(n.cells, function (c, i) { c.innerHTML = i ? "" : "<b>New item</b>"; }); else n.textContent = "New item";
    cur.after(n); editable(n.parentNode); dirty = true; save.disabled = false; (n.cells ? n.cells[0] : n).focus();
  });
  var del = btn("Delete row", function () {
    if (del.arm !== cur) { del.arm = cur; del.textContent = "Tap again to delete"; msg.textContent = "Delete this row? " + cur.textContent.replace(/\s+/g, " ").trim().slice(0, 120); return; }
    disarm();
    var t = cur.closest("table"); cur.remove(); cur = null; add.disabled = del.disabled = true; dirty = true; save.disabled = false; if (t) resum(t);
  });
  function disarm() { if (del.arm) { del.arm = null; del.textContent = "Delete row"; msg.textContent = "Tap any text to change it, then Save."; } }
  var save = btn("Save", go, "go"); add.disabled = del.disabled = save.disabled = true;
  [add, del].forEach(function (b) { b.addEventListener("mousedown", function (e) { e.preventDefault(); }); });
  function done(note) { dirty = false; window.removeEventListener("beforeunload", window.__edbu); P.mode = ""; P.note = note; write(withEd(P.html)); }
  function b64(u) { var s = "", i = 0; for (; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
  async function go() {
    save.disabled = true; msg.textContent = "Saving...";
    try {
      var c = D.documentElement.cloneNode(true);
      [].forEach.call(c.querySelectorAll("[data-ed]"), function (e) { e.remove(); });
      [].forEach.call(c.querySelectorAll("[contenteditable]"), function (e) { e.removeAttribute("contenteditable"); });
      [].forEach.call(c.querySelectorAll(".edrow"), function (e) { e.classList.remove("edrow"); if (!e.className) e.removeAttribute("class"); });
      [].forEach.call(c.querySelectorAll('script[type="text/keep"]'), function (e) { e.removeAttribute("type"); });
      var h = "<!DOCTYPE html>" + c.outerHTML, iv = crypto.getRandomValues(new Uint8Array(12));
      var ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, P.key, new TextEncoder().encode(h)));
      var all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
      var r = await P.rpc("party_board_save", { p_id: P.id, p_code: P.tok, p_ver: P.ver, p_body: b64(all) });
      if (r && r.ver) { P.ver = r.ver; P.html = h; done("Saved. Everyone with the link sees it now."); return; }
      msg.textContent = r && r.error === "changed" ? "Someone else saved a newer version. Copy your change, reload the page, then edit again." : r && r.error === "denied" ? "This link cannot edit. Please ask K for the edit link." : "Not saved. Please try again.";
    } catch (e) { msg.textContent = "Not saved. Check your internet, then try again."; }
    save.disabled = false;
  }
})();
