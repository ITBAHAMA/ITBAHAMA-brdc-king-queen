// Organizer page: PIN gate, nominees with camera photos, voting status, live count, reveal, projector view.
(() => {
  const { h, crown, camera, photo, toast, rpc, errText, winners, store, CATS, STATUSES, STATUS_LABEL, status, eventName, byCat, nomById, photoToDataUrl, C } = window.KQ;
  const $ = s => document.querySelector(s);

  const S = {
    pin: null, busy: false, tally: null, draft: { src: null, working: false },
    rowWorking: null, pendingRemove: null, cm: null, cmDel: null, cmClear: false, confirmReset: false, confirmRemoveAll: false, removeProgress: null, lastStatus: null, animate: false
  };
  const savePin = p => { try { p ? sessionStorage.setItem("kq_pin", p) : sessionStorage.removeItem("kq_pin"); } catch (e) {} };
  const loadPin = () => { try { return sessionStorage.getItem("kq_pin"); } catch (e) { return null; } };

  // ---------- auth ----------
  async function unlock(pin) {
    const res = await rpc("kq_admin_login", { p_pin: pin });
    if (!res || !res.ok) throw res || {};
    S.pin = pin; savePin(pin);
    showDesk();
  }
  function lock(msg) {
    S.pin = null; savePin(null); S.tally = null; S.cm = null;
    $("#desk").hidden = true; $("#login").hidden = false; $("#lock-btn").hidden = true;
    closeStage(true);
    if (msg) { $("#login-err").textContent = msg; $("#login-err").hidden = false; }
    $("#pin").value = ""; $("#pin").focus();
  }
  function showDesk() {
    $("#login").hidden = true; $("#desk").hidden = false; $("#lock-btn").hidden = false;
    $("#login-err").hidden = true;
    pollTally(); pollComments(); render();
  }
  // Every admin call: PIN attached, wrong/locked PIN signs out.
  async function admin(name, args) {
    const res = await rpc(name, Object.assign({ p_pin: S.pin }, args || {}));
    if (res && !res.ok && (res.error === "bad_pin" || res.error === "locked")) { lock(errText(res)); throw { handled: true }; }
    if (!res || !res.ok) throw res || {};
    return res;
  }
  async function act(fn, okMsg) {
    if (S.busy) return;
    S.busy = true; render();
    try { await fn(); if (okMsg) toast(okMsg); }
    catch (e) { if (!e || !e.handled) toast(errText(e)); }
    finally { S.busy = false; render(); }
  }

  // ---------- live count ----------
  let tallyTimer = null;
  async function pollTally() {
    clearTimeout(tallyTimer);
    if (!S.pin) return;
    if (!document.hidden) {
      try { S.tally = await admin("kq_admin_tally"); render(); } catch (e) { /* retry next tick */ }
    }
    tallyTimer = setTimeout(pollTally, 4000);
  }

  // ---------- guest comments ----------
  let cmTimer = null;
  async function pollComments() {
    clearTimeout(cmTimer);
    if (!S.pin) return;
    if (!document.hidden) {
      try { S.cm = await admin("kq_admin_comments"); renderComments(); }
      catch (e) {
        const missing = e && (e.code === "PGRST202" || /could not find the function/i.test(String(e.message || "")));
        if (missing) { S.cm = { missing: true }; renderComments(); }
      }
    }
    cmTimer = setTimeout(pollComments, 12000);
  }
  const cmAct = (fn, okMsg) => act(async () => { await fn(); await pollComments(); }, okMsg);
  function renderComments() {
    const box = $("#cm-box"); if (!box) return;
    box.replaceChildren(h("h2", { text: "Guest comments" }));
    const d = S.cm;
    if (!d) { box.append(h("p", { class: "sub", text: "Loading…" })); return; }
    if (d.missing) { box.append(h("p", { class: "sub", text: "Comments aren't set up in the database yet. Run supabase/04_kq_comments.sql once in the Supabase SQL editor." })); return; }
    const total = Number(d.total) || 0, items = Array.isArray(d.items) ? d.items : [];
    box.append(h("p", { class: "sub", text: `${total} ${total === 1 ? "comment" : "comments"} from guests. Each phone can leave one comment per nominee. Delete anything that shouldn't be there.` }));
    const acts = h("div", { class: "actions" },
      h("button", { type: "button", class: "btn btn-sm", disabled: S.busy || null,
        onclick: () => cmAct(() => admin("kq_admin_set_comments", { p_on: !d.on }), d.on ? "Comments turned off." : "Comments turned on.") },
        d.on ? "Turn comments off" : "Turn comments on"));
    if (total) {
      if (!S.cmClear) acts.append(h("button", { type: "button", class: "btn btn-sm btn-danger", disabled: S.busy || null, onclick: () => { S.cmClear = true; renderComments(); } }, "Delete all comments"));
      else acts.append(
        h("button", { type: "button", class: "btn btn-sm btn-danger", disabled: S.busy || null,
          onclick: () => cmAct(async () => { const r = await admin("kq_admin_clear_comments"); S.cmClear = false; toast(`Deleted ${r.deleted} ${r.deleted === 1 ? "comment" : "comments"}.`); }) },
          `Delete ${total} ${total === 1 ? "comment" : "comments"}`),
        h("button", { type: "button", class: "btn btn-sm", onclick: () => { S.cmClear = false; renderComments(); } }, "Cancel"));
    }
    box.append(h("p", { class: "muted", style: "margin:0;font-size:.88rem", text: d.on ? "Comments are on: guests can post." : "Comments are off: guests can read but not post." }), acts);
    if (!items.length) return;
    const ul = h("ul", { class: "cm-admin" });
    for (const x of items) {
      const c = CATS.find(k => k.key === x.category);
      const confirm = S.cmDel === x.id;
      ul.append(h("li", { class: "cm-item" },
        h("div", null,
          h("small", { text: `On ${x.nominee}${c ? " (" + c.label + ")" : ""} · ${x.author || "Guest"} · ${new Date(x.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` }),
          h("p", { text: x.body })),
        h("div", { class: "actions" },
          confirm
            ? h("button", { type: "button", class: "btn btn-sm btn-danger", disabled: S.busy || null,
                onclick: () => cmAct(async () => { await admin("kq_admin_delete_comment", { p_id: x.id }); S.cmDel = null; }, "Comment deleted.") }, "Delete")
            : h("button", { type: "button", class: "btn btn-sm", "aria-label": `Remove comment by ${x.author || "Guest"} on ${x.nominee}`, onclick: () => { S.cmDel = x.id; renderComments(); } }, "Remove"),
          confirm ? h("button", { type: "button", class: "btn btn-sm", onclick: () => { S.cmDel = null; renderComments(); } }, "Keep") : null)));
    }
    box.append(ul);
  }

  // ---------- render ----------
  function render() {
    const st = status();
    if (S.lastStatus && S.lastStatus !== "revealed" && st === "revealed" && !STG.playing) S.animate = true;
    S.lastStatus = st;
    $("#pill").dataset.s = st;
    $("#pill-t").textContent = store.loaded ? STATUS_LABEL[st] : "Loading";
    $("#ev-eyebrow").textContent = eventName();
    if (S.pin) renderDesk();
    renderStage();
  }

  function renderDesk() {
    const st = status();
    const steps = $("#steps"); steps.replaceChildren();
    const idx = STATUSES.indexOf(st);
    ["Set up", "Voting open", "Voting closed", "Revealed"].forEach((label, i) =>
      steps.append(h("li", { class: i < idx ? "done" : i === idx ? "now" : "" }, label)));

    const a = $("#st-actions"); a.replaceChildren();
    const ready = byCat("king").length > 0 && byCat("queen").length > 0;
    const B = (label, cls, fn, msg, dis) => h("button", { type: "button", class: "btn " + cls, disabled: S.busy || dis ? true : null, onclick: () => act(fn, msg) }, label);
    const setStatus = s => () => admin("kq_admin_set_status", { p_status: s }).then(() => window.KQ.queue("kq_settings"));
    if (st === "setup") a.append(B("Open voting", "btn-green", setStatus("open"), "Voting is open.", !ready));
    if (st === "open") a.append(B("Close voting", "btn-gold", setStatus("closed"), "Voting closed."));
    if (st === "closed") {
      a.append(B("Reveal winners", "btn-gold", () => admin("kq_admin_reveal").then(() => { window.KQ.queue("kq_settings"); window.KQ.queue("kq_results"); }), "Winners revealed to everyone."));
      a.append(B("Reopen voting", "", setStatus("open"), "Voting is open again."));
    }
    if (st === "revealed") a.append(B("Hide results", "", setStatus("closed"), "Results hidden."));
    a.append(h("button", { type: "button", class: "btn", onclick: openStage }, "Present on screen"));
    if (st === "setup" && !ready) a.append(h("p", { class: "muted", style: "margin:0;font-size:.88rem;flex-basis:100%", text: "Add at least one King and one Queen nominee to open voting." }));

    // live count
    const t = S.tally;
    $("#turnout").textContent = t ? t.total : "–";
    const tbox = $("#tally"); tbox.replaceChildren();
    for (const c of CATS) {
      const rows = t && Array.isArray(t[c.key]) ? t[c.key] : [];
      const max = Math.max(1, ...rows.map(r => r.votes));
      const grp = h("div", null, h("h3", { text: c.label }));
      if (!rows.length) grp.append(h("p", { class: "muted", style: "margin:0;font-size:.88rem", text: t ? "No nominees yet." : "Loading…" }));
      rows.forEach((r, i) => grp.append(h("div", { class: "bar-row" + (i === 0 && r.votes > 0 ? " lead" : "") },
        h("span", { text: r.name, title: r.name }),
        h("div", { class: "bar" }, h("i", { style: `width:${(r.votes / max * 100).toFixed(1)}%` })),
        h("span", { text: r.votes }))));
      tbox.append(grp);
    }

    // nominees list
    renderNomTools();
    const nl = $("#nom-list"); nl.replaceChildren();
    for (const c of CATS) for (const n of byCat(c.key)) {
      const ph = photo(n);
      if (S.rowWorking === n.id) ph.classList.add("busy");
      const acts = h("div", { class: "row-act" });
      const inputId = "re-" + n.id;
      const inp = h("input", { type: "file", id: inputId, class: "vh", accept: "image/*", capture: "environment" });
      inp.addEventListener("change", () => retake(n, inp));
      acts.append(inp, h("label", { class: "btn btn-sm", for: inputId, "aria-disabled": S.rowWorking ? "true" : null },
        S.rowWorking === n.id ? "Uploading…" : n.photo ? "Retake" : "Add photo"));
      const confirming = S.pendingRemove === n.id;
      acts.append(h("button", {
        type: "button", class: "btn btn-sm " + (confirming ? "btn-danger" : ""), disabled: S.busy || null,
        onclick: () => {
          if (!confirming) {
            S.pendingRemove = n.id; render();
            setTimeout(() => { if (S.pendingRemove === n.id) { S.pendingRemove = null; render(); } }, 4000);
          } else act(() => admin("kq_admin_remove_nominee", { p_id: n.id }).then(() => { S.pendingRemove = null; window.KQ.queue("kq_nominees"); }), `Removed ${n.name}.`);
        }
      }, confirming ? "Confirm remove" : "Remove"));
      nl.append(h("li", null, ph,
        h("div", { class: "meta" }, h("b", { text: n.name }), h("small", { text: `${c.label}${n.unit ? " · " + n.unit : ""}` })),
        acts));
    }
    if (!store.nominees.length) nl.append(h("li", { style: "grid-template-columns:1fr", class: "muted" }, "No nominees yet. Add the first one above."));

    renderDraft();
    renderBulk();
    renderComments();
    const ev = $("#ev-name"); if (document.activeElement !== ev) ev.value = eventName();

    // reset
    const rb = $("#reset-box"); rb.replaceChildren();
    rb.append(h("h2", { text: "Reset ballots" }),
      h("p", { class: "sub", text: "Deletes every ballot and the results, and moves voting back to set up. Use it to clear test votes before the party. Nominees stay." }));
    const count = S.tally ? S.tally.total : 0;
    if (!S.confirmReset) rb.append(h("div", { class: "actions" }, h("button", { type: "button", class: "btn btn-danger btn-sm", disabled: S.busy || null, onclick: () => { S.confirmReset = true; render(); } }, "Reset all ballots")));
    else rb.append(h("div", { class: "actions" },
      h("button", { type: "button", class: "btn btn-danger btn-sm", disabled: S.busy || null, onclick: () => act(async () => {
        const r = await admin("kq_admin_reset"); S.confirmReset = false; window.KQ.refreshAll(); pollTally();
        toast(`Deleted ${r.deleted} ${r.deleted === 1 ? "ballot" : "ballots"}.`);
      }) }, `Delete ${count} ${count === 1 ? "ballot" : "ballots"}`),
      h("button", { type: "button", class: "btn btn-sm", onclick: () => { S.confirmReset = false; render(); } }, "Cancel")));
  }

  // ---------- remove all nominees ----------
  function renderNomTools() {
    const box = $("#nom-tools"); box.replaceChildren();
    const all = store.nominees, k = byCat("king").length, q = byCat("queen").length;
    if (!all.length && !S.removeProgress) return;
    if (S.removeProgress) { box.append(h("span", { class: "count", role: "status", text: S.removeProgress })); return; }
    box.append(h("span", { class: "count", text: `${all.length} ${all.length === 1 ? "nominee" : "nominees"} · ${k} King, ${q} Queen` }));
    if (!S.confirmRemoveAll) {
      box.append(h("button", { type: "button", class: "btn btn-sm btn-danger", disabled: S.busy || null,
        onclick: () => { S.confirmRemoveAll = true; render(); } }, "Remove all nominees"));
      return;
    }
    const ballots = S.tally ? S.tally.total : 0;
    const warn = status() === "setup" && !ballots ? "" : ` Voting has already started${ballots ? ` (${ballots} ${ballots === 1 ? "ballot" : "ballots"} cast)` : ""}; votes for removed nominees will no longer count.`;
    box.append(h("div", { class: "confirm", role: "alert" },
      h("p", { text: `Remove all ${all.length} nominees and their photos? This can't be undone.${warn}` }),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "btn btn-sm btn-danger", disabled: S.busy || null, onclick: removeAllNominees }, `Yes, remove all ${all.length}`),
        h("button", { type: "button", class: "btn btn-sm", onclick: () => { S.confirmRemoveAll = false; render(); } }, "Cancel"))));
  }
  async function removeAllNominees() {
    if (S.busy) return;
    const list = store.nominees.slice();
    S.busy = true; S.confirmRemoveAll = false;
    let done = 0, failed = 0;
    try {
      for (const n of list) {
        S.removeProgress = `Removing ${done + failed + 1} of ${list.length}…`; renderNomTools();
        try { await admin("kq_admin_remove_nominee", { p_id: n.id }); done++; }
        catch (e) { if (e && e.handled) throw e; failed++; }               // wrong PIN: signed out, stop
      }
      toast(failed ? `Removed ${done}. ${failed} couldn't be removed; try again.` : `Removed all ${done} nominees.`);
    } catch (e) { if (!e || !e.handled) toast(errText(e)); }
    finally { S.busy = false; S.removeProgress = null; window.KQ.refreshAll(); pollTally(); render(); }
  }

  function renderDraft() {
    const d = S.draft, prev = $("#nm-prev");
    prev.replaceChildren(d.src ? h("img", { src: d.src, alt: "Nominee photo preview" }) : camera());
    prev.classList.toggle("has", !!d.src && !d.working);
    prev.classList.toggle("busy", !!d.working);
    $("#nm-photo-st").textContent = d.working ? "Preparing photo…" : d.src ? "Photo ready. It's saved when you add the nominee." : "On a phone, Take photo opens the camera.";
    $("#nm-clear").hidden = !d.src || d.working;
    $("#nm-add").disabled = S.busy || d.working;
  }

  // ---------- photos ----------
  async function onDraftFile(input) {
    const f = input.files && input.files[0]; input.value = "";
    if (!f || S.draft.working) return;
    S.draft = { src: S.draft.src, working: true }; renderDraft();
    try { S.draft = { src: await photoToDataUrl(f), working: false }; }
    catch (e) { S.draft.working = false; toast("That photo couldn't be read. Try a JPG or PNG."); }
    renderDraft();
  }
  async function retake(n, input) {
    const f = input.files && input.files[0]; input.value = "";
    if (!f || S.rowWorking) return;
    S.rowWorking = n.id; render();
    try {
      const data = await photoToDataUrl(f);
      await admin("kq_admin_set_photo", { p_id: n.id, p_photo: data });
      window.KQ.queue("kq_nominees");
      toast(`Photo updated for ${n.name}.`);
    } catch (e) { if (!e || !e.handled) toast(e && e.message === "unreadable" ? "That photo couldn't be read. Try a JPG or PNG." : errText(e)); }
    finally { S.rowWorking = null; render(); }
  }

  // ---------- projector view ----------
  function openStage() {
    location.hash = "stage";
    try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); } catch (e) {}
  }
  function closeStage(silent) {
    if (location.hash === "#stage") history.replaceState(null, "", location.pathname + location.search);
    try { document.fullscreenElement && document.exitFullscreen().catch(() => {}); } catch (e) {}
    if (!silent) render();
  }
  // Projector view: persistent layers (particles, flash, content, control bar) so the 3-second
  // refresh never restarts an animation. Content is redrawn only when what it shows changes.
  const STG = { built: false, key: "", confirm: null, confirmTimer: null, playing: false, idleTimer: null };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const REDUCED_FX = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FX = () => window.KQFX || null;
  const setStatusFn = st => () => admin("kq_admin_set_status", { p_status: st }).then(() => window.KQ.queue());
  const revealFn = () => admin("kq_admin_reveal").then(() => { window.KQ.queue(); playReveal(); });

  function buildStage() {
    const stg = $("#stage");
    stg.replaceChildren(
      h("canvas", { class: "stage-fx", id: "stage-fx", "aria-hidden": "true" }),
      h("div", { class: "stage-flash", id: "stage-flash", "aria-hidden": "true" }),
      h("div", { class: "stage-content", id: "stage-content", "aria-live": "polite" }),
      h("div", { class: "stage-cmts", id: "stage-cmts", "aria-hidden": "true" }),
      h("div", { class: "stage-bar", id: "stage-bar", role: "toolbar", "aria-label": "Voting controls" }),
      h("button", { type: "button", class: "btn btn-sm stage-x", onclick: () => closeStage() }, "Exit")
    );
    if (FX()) FX().attach($("#stage-fx"));
    // Controls show when the mouse moves and fade out after a few quiet seconds, so the projector looks clean.
    const wake = () => {
      stg.classList.remove("idle"); clearTimeout(STG.idleTimer);
      STG.idleTimer = setTimeout(() => { if (!STG.confirm) stg.classList.add("idle"); }, 3500);
    };
    for (const ev of ["mousemove", "pointerdown", "keydown", "touchstart"]) stg.addEventListener(ev, wake, { passive: true });
    STG.wake = wake; STG.built = true;
  }

  function stageHead() {
    return [h("img", { class: "logo", src: "assets/logo.jpg", alt: "Bahama Realty and Development Corporation" }),
            h("div", { class: "eyebrow", text: eventName() })];
  }
  function stageKey(st) {
    let k = st + "|" + eventName();
    if (st === "revealed" && store.results) {
      k += "|" + CATS.map(c => winners(store.results[c.key]).map(w => w.id + ":" + w.votes + ":" + (nomById(w.id) && nomById(w.id).photo ? "p" : "")).join(",")).join("/");
    }
    return k;
  }
  function plural(n, one, many) { return n === 1 ? one : many; }

  function winnerCard(c, pending) {
    const ws = winners(store.results && store.results[c.key]);
    const card = h("div", { class: "wc" + (pending ? " pending" : "") + (ws.length ? "" : " none"), "data-cat": c.key });
    const pic = ws.length ? photo(nomById(ws[0].id) || ws[0]) : h("div", { class: "ph" }, h("span", { class: "mono", text: "–" }));
    const frame = h("div", { class: "wc-frame" }, h("div", { class: "wc-rays", "aria-hidden": "true" }), pic, h("div", { class: "wc-crown", "aria-hidden": "true" }, crown()));
    const name = h("div", { class: "wc-name" });
    let i = 0;
    const full = ws.length ? ws.map(x => x.name).join(" & ") : "No votes";
    full.split(" ").forEach((word, wi) => {
      if (wi) name.append(" ");
      const wEl = h("span", { class: "word" });
      for (const ch of word) wEl.append(h("span", { class: "ch", style: `--i:${i++}`, text: ch }));
      name.append(wEl);
    });
    card.append(frame, h("div", { class: "wc-title" }, crown(), c.title), name);
    if (ws.length > 1) card.append(h("div", { class: "wc-tie", text: `${ws.length}-way tie` }));
    if (ws.length) card.append(h("div", { class: "wc-votes", text: `${ws[0].votes} ${plural(ws[0].votes, "vote", "votes")}` }));
    return card;
  }

  function drawStageContent(st) {
    const box = $("#stage-content");
    box.className = "stage-content st-" + st;
    const n = S.tally ? S.tally.total : null;
    if (st === "revealed" && store.results) {
      box.replaceChildren(...stageHead(), h("h2", { class: "final-h", text: "Your King & Queen" }),
        h("div", { class: "stage-w" }, CATS.map(c => winnerCard(c, false))));
    } else if (st === "open") {
      box.replaceChildren(...stageHead(), h("h2", { text: "Voting is open" }),
        h("div", { class: "big", id: "stage-count", text: n == null ? "–" : n }),
        h("p", { class: "lede", id: "stage-count-label", text: `${plural(n, "ballot", "ballots")} cast so far` }),
        h("p", { class: "lede", text: "Scan the QR code or open the voter link on your phone to vote." }));
    } else if (st === "closed") {
      box.replaceChildren(...stageHead(), h("h2", { text: "The ballots are in" }),
        h("div", { class: "big", id: "stage-count", text: n == null ? "–" : n }),
        h("p", { class: "lede", id: "stage-count-label", text: `${plural(n, "ballot", "ballots")} counted. Who will wear the crowns?` }));
    } else {
      box.replaceChildren(...stageHead(), h("h2", { text: "Who wears the crown?" }),
        h("p", { class: "lede", text: "Voting for King and Queen of the Night opens soon." }));
    }
  }

  function renderStageBar() {
    const bar = $("#stage-bar"); if (!bar) return;
    const st = status(), ready = byCat("king").length > 0 && byCat("queen").length > 0;
    const busy = S.busy || STG.playing;
    // Two taps for anything that changes the vote, so a stray click on the projector laptop can't.
    const step = (id, label, confirmText, cls, fn, disabled) => {
      const armed = STG.confirm === id;
      return h("button", {
        type: "button", class: "btn " + (armed ? "btn-gold armed" : cls), disabled: busy || disabled ? true : null,
        onclick: () => {
          if (!armed) {
            STG.confirm = id; clearTimeout(STG.confirmTimer);
            STG.confirmTimer = setTimeout(() => { STG.confirm = null; renderStageBar(); STG.wake && STG.wake(); }, 4000);
            renderStageBar(); return;
          }
          STG.confirm = null; clearTimeout(STG.confirmTimer); act(fn);
        }
      }, armed ? confirmText : label);
    };
    const n = S.tally ? S.tally.total : 0;
    // Rebuild only when something on the bar changes, so a click never lands on a button being replaced.
    const sig = [st, ready, busy, STG.confirm, STG.playing, n].join("|");
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    const chip = h("span", { class: "stage-chip", "data-s": st }, h("i"), STATUS_LABEL[st] + (st === "open" || st === "closed" ? ` · ${n} ${plural(n, "ballot", "ballots")}` : ""));
    const kids = [chip];
    if (st === "setup") {
      kids.push(step("open", "Open voting", "Tap again to open voting", "btn-green", setStatusFn("open"), !ready));
      if (!ready) kids.push(h("span", { class: "stage-hint", text: "Add a King and a Queen first" }));
    } else if (st === "open") {
      kids.push(step("close", "Close voting", "Tap again to close voting", "btn-gold", setStatusFn("closed")));
    } else if (st === "closed") {
      kids.push(step("reveal", "Reveal winners", "Tap again to reveal", "btn-reveal", revealFn));
      kids.push(step("reopen", "Reopen voting", "Tap again to reopen", "", setStatusFn("open")));
    } else if (st === "revealed") {
      kids.push(h("button", { type: "button", class: "btn btn-reveal", disabled: busy || null, onclick: () => playReveal() }, "Replay reveal"));
      kids.push(step("hide", "Hide results", "Tap again to hide results", "", setStatusFn("closed")));
    }
    if (STG.playing) kids.push(h("span", { class: "stage-hint", text: "Revealing…" }));
    bar.replaceChildren(...kids);
  }

  function renderStage() {
    const stg = $("#stage");
    const on = location.hash === "#stage" && !!S.pin;
    stg.hidden = !on;
    document.body.classList.toggle("staging", on);
    if (!on) { if (FX()) FX().stop(); STG.key = ""; CW.stop(); return; }
    if (!STG.built) buildStage();
    if (FX()) FX().start();
    renderStageBar();
    const st = status();
    if (S.animate && st === "revealed" && !STG.playing) { S.animate = false; playReveal(); return; }
    if (STG.playing) return;                               // the reveal sequence owns the screen while it plays
    const key = stageKey(st);
    if (key !== STG.key) { STG.key = key; drawStageContent(st); STG.wake && STG.wake(); }
    if (st === "revealed" && store.results) CW.start(); else CW.stop();
    const big = $("#stage-count"), n = S.tally ? S.tally.total : null;
    if (big && n != null && big.textContent !== String(n)) {
      big.textContent = n; big.classList.remove("bump"); void big.offsetWidth; big.classList.add("bump");
      const lbl = $("#stage-count-label");
      if (lbl) lbl.textContent = st === "open" ? `${plural(n, "ballot", "ballots")} cast so far` : `${plural(n, "ballot", "ballots")} counted. Who will wear the crowns?`;
    }
    if (FX()) FX().celebrate(st === "revealed");
  }

  // The reveal: build-up line, then King and Queen unveiled one after the other, then gold glitter.
  async function playReveal() {
    if (STG.playing || location.hash !== "#stage") return;
    STG.playing = true; S.animate = false; renderStageBar(); CW.stop();
    $("#stage").classList.add("playing");
    const box = $("#stage-content"), fx = FX();
    if (fx) { fx.celebrate(false); fx.intensity(2.8); }
    box.className = "stage-content st-reveal";
    box.replaceChildren(...stageHead(), h("h2", { class: "intro", text: "And the crowns go to…" }));
    await wait(REDUCED_FX ? 700 : 2700);
    for (let i = 0; i < 40 && !store.results; i++) await wait(200);   // results may still be on their way
    if (!store.results || location.hash !== "#stage") { STG.playing = false; STG.key = ""; $("#stage").classList.remove("playing"); if (fx) fx.intensity(1); render(); return; }
    if (fx) fx.intensity(1.1);
    const row = h("div", { class: "stage-w" }, CATS.map(c => winnerCard(c, true)));
    const head = h("h2", { class: "final-h pending", text: "Your King & Queen" });
    box.className = "stage-content st-revealed";
    box.replaceChildren(...stageHead(), head, row);
    for (const c of CATS) {
      await wait(REDUCED_FX ? 150 : 450);
      unveil(row.querySelector(`[data-cat="${c.key}"]`));
      await wait(REDUCED_FX ? 450 : 2700);
    }
    head.classList.remove("pending");
    if (fx) fx.celebrate(true);
    STG.playing = false; STG.key = stageKey(status());
    $("#stage").classList.remove("playing");
    renderStageBar(); STG.wake && STG.wake();
    if (status() === "revealed") setTimeout(() => { if (!STG.playing) CW.start(); }, REDUCED_FX ? 200 : 1600);
  }
  function unveil(card) {
    if (!card) return;
    card.classList.remove("pending"); card.classList.add("unveil");
    if (REDUCED_FX || card.classList.contains("none")) return;
    const fx = FX(), r = card.querySelector(".wc-frame").getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const fl = $("#stage-flash");
    fl.style.setProperty("--fx", x + "px"); fl.style.setProperty("--fy", y + "px");
    fl.classList.remove("go"); void fl.offsetWidth; fl.classList.add("go");
    if (fx) {
      fx.shockwave(x, y);
      fx.burst(x, y, { count: 170 });
      setTimeout(() => fx.burst(x, r.top + r.height * 0.06, { count: 80, power: 0.6 }), 850);   // as the crown lands
    }
  }

  // ---------- comment wall: guests' comments pop up beside the winners ----------
  // King comments on the left, Queen comments on the right, one at a time, in the empty space next to each card.
  const CW = {
    on: false, key: "", pool: {}, order: {}, spawnTimer: null, fetchTimer: null, side: 0,
    start() {
      const key = CATS.map(c => winners(store.results && store.results[c.key]).map(w => w.id).join(",")).join("/");
      if (this.on && key === this.key) return;
      this.stop(); this.on = true; this.key = key;
      this.fetch().then(() => { if (this.on) this.spawn(); });
    },
    stop() {
      this.on = false; this.key = "";
      clearTimeout(this.spawnTimer); clearTimeout(this.fetchTimer);
      const layer = $("#stage-cmts"); if (layer) layer.replaceChildren();
    },
    async fetch() {
      clearTimeout(this.fetchTimer);
      for (const c of CATS) {
        const ws = winners(store.results && store.results[c.key]);
        const list = [];
        for (const w of ws) {
          try {
            const r = await rpc("kq_comments_for", { p_nominee: w.id, p_device: null });
            for (const x of (r && r.items) || []) list.push({ id: x.id, author: x.author || "Guest", body: x.body, who: ws.length > 1 ? w.name : "" });
          } catch (e) { /* comments not installed or offline */ }
        }
        const old = this.pool[c.key] || [];
        this.pool[c.key] = list;
        // keep the running order; new comments jump to the front of the queue
        const seen = new Set(old.map(x => x.id));
        const fresh = list.filter(x => !seen.has(x.id));
        const keep = (this.order[c.key] || []).filter(x => list.some(y => y.id === x.id));
        this.order[c.key] = [...fresh, ...keep];
      }
      if (this.on) this.fetchTimer = setTimeout(() => this.fetch(), 20000);
    },
    next(cat) {
      if (!(this.pool[cat] || []).length) return null;
      if (!(this.order[cat] || []).length) this.order[cat] = [...this.pool[cat]].sort(() => Math.random() - 0.5);
      return this.order[cat].shift();
    },
    // Everything the bubbles must stay clear of on that side: the photo frame and the title/name/votes text.
    blocks(cat) {
      const card = document.querySelector(`#stage-content .wc[data-cat="${cat}"]`);
      if (!card) return null;
      return [card.querySelector(".wc-frame"), ...card.querySelectorAll(".wc-title,.wc-name,.wc-tie,.wc-votes")]
        .filter(Boolean).map(el => el.getBoundingClientRect()).filter(r => r.width);
    },
    spawn() {
      clearTimeout(this.spawnTimer);
      if (!this.on) return;
      const layer = $("#stage-cmts");
      const cats = CATS.map(c => c.key).filter(k => (this.pool[k] || []).length);
      if (layer && cats.length && !document.hidden) {
        const cat = cats[this.side++ % cats.length];
        const x = this.next(cat), blocks = this.blocks(cat);
        if (x && blocks && blocks.length) this.place(layer, cat, x, blocks);
      }
      const busy = cats.length ? 2600 / cats.length + 600 : 6000;
      this.spawnTimer = setTimeout(() => this.spawn(), busy);
    },
    place(layer, cat, x, blocks) {
      const W = innerWidth, H = innerHeight, edge = 16, frame = blocks[0];
      const gap = Math.max(24, frame.width * 0.16);
      // widest the bubble can be beside the photo frame
      const room = cat === "king" ? frame.left - gap - edge : W - edge - (frame.right + gap);
      if (room < 150) return;                 // screen too narrow for side bubbles
      const width = Math.min(320, room);
      const b = h("div", { class: "cw-bubble cw-" + cat, style: `width:${width}px` },
        h("p", { text: x.body }),
        h("div", { class: "cw-by" }, h("b", { text: x.author }), x.who ? h("span", { text: " for " + x.who }) : null));
      b.style.visibility = "hidden";
      layer.append(b);
      const bh = b.offsetHeight;
      const others = [...layer.querySelectorAll(".cw-" + cat)].filter(o => o !== b && !o.classList.contains("out"))
        .map(o => ({ t: parseFloat(o.style.top), b: parseFloat(o.style.top) + o.offsetHeight }));
      let spot = null;
      for (let tries = 0; tries < 20 && !spot; tries++) {
        const t = H * 0.12 + Math.random() * Math.max(0, H * 0.74 - bh);
        if (!others.every(o => t + bh + 14 < o.t || t > o.b + 14)) continue;
        // the inner limit at this height: the nearest block edge that shares these rows
        const rows = blocks.filter(r => r.bottom > t - 8 && r.top < t + bh + 8);
        const inner = cat === "king"
          ? Math.min(frame.left - gap, ...rows.map(r => r.left - gap))
          : Math.max(frame.right + gap, ...rows.map(r => r.right + gap));
        const free = cat === "king" ? inner - edge : W - edge - inner;
        if (free < width) continue;
        const slack = free - width;
        const left = cat === "king" ? edge + slack * (0.3 + Math.random() * 0.7) : inner + slack * Math.random() * 0.7;
        spot = { t, left };
      }
      if (!spot) {                            // side is full: retire the oldest bubble there and try again next turn
        b.remove();
        const old = layer.querySelector(".cw-" + cat + ":not(.out)");
        if (old) this.retire(old);
        this.order[cat].unshift(x);
        return;
      }
      b.style.top = spot.t + "px"; b.style.left = spot.left + "px";
      b.style.setProperty("--tilt", ((Math.random() * 5 - 2.5).toFixed(2)) + "deg");
      b.style.visibility = "";
      b.classList.add("in");
      setTimeout(() => this.retire(b), 8500 + Math.min(4000, x.body.length * 35));
    },
    retire(b) {
      if (!b.isConnected || b.classList.contains("out")) return;
      b.classList.add("out");
      setTimeout(() => b.remove(), REDUCED_FX ? 300 : 900);
    }
  };

  // ---------- wiring ----------
  const voterUrl = new URL("./", location.href).href;
  $("#voter-url").textContent = voterUrl;
  $("#copy-url").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(voterUrl); toast("Voter link copied."); }
    catch (e) { const r = document.createRange(); r.selectNodeContents($("#voter-url")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast("Press Ctrl+C to copy."); }
  });

  $("#login-form").addEventListener("submit", async e => {
    e.preventDefault();
    const pin = $("#pin").value.trim();
    if (!pin) return;
    $("#login-btn").disabled = true; $("#login-err").hidden = true;
    try { await unlock(pin); }
    catch (err) { $("#login-err").textContent = errText(err); $("#login-err").hidden = false; }
    finally { $("#login-btn").disabled = false; }
  });
  $("#lock-btn").addEventListener("click", () => lock());

  $("#nm-cam").addEventListener("change", e => onDraftFile(e.target));
  $("#nm-pick").addEventListener("change", e => onDraftFile(e.target));
  $("#nm-clear").addEventListener("click", () => { S.draft = { src: null, working: false }; renderDraft(); });

  $("#add-form").addEventListener("submit", e => {
    e.preventDefault();
    const name = $("#nm-name").value.trim().replace(/\s+/g, " ").slice(0, 60);
    const category = $("#nm-cat").value === "queen" ? "queen" : "king";
    if (!name) { $("#nm-name").focus(); return; }
    if (S.draft.working) return;
    act(async () => {
      await admin("kq_admin_add_nominee", { p_name: name, p_category: category, p_unit: "", p_photo: S.draft.src || "" });
      $("#nm-name").value = ""; S.draft = { src: null, working: false };
      window.KQ.queue("kq_nominees"); pollTally();
      toast(`Added ${name} as a ${category === "king" ? "King" : "Queen"} nominee.`);
      $("#nm-name").focus();
    });
  });
  // ---------- bulk add ----------
  const cleanName = s => s.trim().replace(/\s+/g, " ").slice(0, 60);
  function bulkPlan() {
    const have = new Set(store.nominees.map(n => n.category + ":" + n.name.toLowerCase()));
    const plan = [], seen = new Set();
    let skipped = 0;
    for (const [cat, id] of [["king", "#bulk-king"], ["queen", "#bulk-queen"]]) {
      for (const line of $(id).value.split(/\r?\n/)) {
        const name = cleanName(line);
        if (!name) continue;
        const key = cat + ":" + name.toLowerCase();
        if (have.has(key) || seen.has(key)) { skipped++; continue; }
        seen.add(key); plan.push({ cat, name });
      }
    }
    return { plan, skipped };
  }
  let bulkRunning = false, bulkMsg = "";   // bulkMsg: result of the last run, shown until the boxes are edited
  function renderBulk() {
    if (bulkRunning) return;
    const { plan, skipped } = bulkPlan();
    const k = plan.filter(x => x.cat === "king").length, q = plan.length - k;
    $("#bulk-add").disabled = !plan.length || S.busy;
    $("#bulk-add").textContent = plan.length ? `Add ${plan.length} nominee${plan.length === 1 ? "" : "s"}` : "Add nominees";
    $("#bulk-st").textContent = plan.length || skipped
      ? `${k} King, ${q} Queen${skipped ? ` · ${skipped} already on the list, skipped` : ""}` : bulkMsg;
  }
  $("#bulk-king").addEventListener("input", () => { bulkMsg = ""; renderBulk(); });
  $("#bulk-queen").addEventListener("input", () => { bulkMsg = ""; renderBulk(); });

  // Notepad files: read as UTF-8, or UTF-16 when Notepad saved them as "Unicode" (has a byte-order mark).
  async function readTextFile(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    let enc = "utf-8";
    if (buf[0] === 0xFF && buf[1] === 0xFE) enc = "utf-16le";
    else if (buf[0] === 0xFE && buf[1] === 0xFF) enc = "utf-16be";
    let text = new TextDecoder(enc).decode(buf).replace(/^\uFEFF/, "");
    if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(buf);  // older ANSI files (e.g. ñ)
    return text;
  }
  async function loadFileInto(file, box) {
    if (!file || bulkRunning) return;
    if (file.size > 512 * 1024) { toast("That file is too big for a name list. Use a .txt file with one name per line."); return; }
    try {
      const text = await readTextFile(file);
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (!lines.length) { toast(`${file.name} is empty.`); return; }
      $(box).value = lines.join("\n");
      bulkMsg = ""; renderBulk();
      toast(`Loaded ${lines.length} name${lines.length === 1 ? "" : "s"} from ${file.name}.`);
    } catch (e) { toast("That file couldn't be read. Save it from Notepad as a .txt file and try again."); }
  }
  for (const [input, box] of [["#bulk-king-file", "#bulk-king"], ["#bulk-queen-file", "#bulk-queen"]]) {
    $(input).addEventListener("change", e => { loadFileInto(e.target.files && e.target.files[0], box); e.target.value = ""; });
    const ta = $(box);
    ta.addEventListener("dragover", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); ta.classList.add("drop"); } });
    ta.addEventListener("dragleave", () => ta.classList.remove("drop"));
    ta.addEventListener("drop", e => {
      ta.classList.remove("drop");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { e.preventDefault(); loadFileInto(f, box); }
    });
  }
  $("#bulk-add").addEventListener("click", async () => {
    const { plan } = bulkPlan();
    if (!plan.length || bulkRunning || S.busy) return;
    bulkRunning = true; S.busy = true;
    $("#bulk-add").disabled = true; $("#bulk-king").readOnly = $("#bulk-queen").readOnly = true;
    const failed = { king: [], queen: [] };
    let added = 0, stopped = false;
    for (let i = 0; i < plan.length; i++) {
      const { cat, name } = plan[i];
      $("#bulk-st").textContent = `Adding ${i + 1} of ${plan.length}: ${name}`;
      try { await admin("kq_admin_add_nominee", { p_name: name, p_category: cat, p_unit: "", p_photo: "" }); added++; }
      catch (e) {
        if (e && e.handled) { stopped = true; for (const r of plan.slice(i)) failed[r.cat].push(r.name); break; }  // PIN rejected: signed out
        failed[cat].push(name);
      }
    }
    // Leave only the names that didn't go in, so they can be retried.
    $("#bulk-king").value = failed.king.join("\n"); $("#bulk-queen").value = failed.queen.join("\n");
    $("#bulk-king").readOnly = $("#bulk-queen").readOnly = false;
    bulkRunning = false; S.busy = false;
    window.KQ.refreshAll(); pollTally(); render();
    const nFail = failed.king.length + failed.queen.length;
    const msg = nFail ? `Added ${added}. ${nFail} didn't go in${stopped ? " (signed out)" : ""}; they're left in the boxes to try again.` : `Added ${added} nominees.`;
    bulkMsg = nFail ? "" : msg;
    $("#bulk-st").textContent = msg; toast(msg);

  });

  $("#ev-form").addEventListener("submit", e => {
    e.preventDefault();
    const v = $("#ev-name").value.trim().slice(0, 70) || C.defaultEvent;
    act(() => admin("kq_admin_set_event", { p_name: v }).then(() => { $("#ev-name").blur(); window.KQ.queue("kq_settings"); }), "Event name saved.");
  });
  $("#pin-form").addEventListener("submit", e => {
    e.preventDefault();
    const np = $("#new-pin").value;
    act(async () => {
      await admin("kq_admin_change_pin", { p_new: np });
      S.pin = np; savePin(np); $("#new-pin").value = "";
    }, "PIN changed. Share the new PIN with your organizers.");
  });

  document.addEventListener("keydown", e => { if (e.key === "Escape" && location.hash === "#stage") closeStage(); });
  window.addEventListener("hashchange", render);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.pin) { pollTally(); pollComments(); } });

  window.KQ.onChange(render);
  render();
  window.KQ.start({ fast: true });
  const saved = loadPin();
  if (saved) unlock(saved).catch(() => lock()); else $("#pin").focus();
})();
