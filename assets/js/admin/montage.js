// Montage / bout à bout (Gus 26/11) : fenêtre pour assembler des morceaux de vidéos du video club (les vidéos liées d'un même import, ou une seule vidéo pour « edit moi si tu peux »).
// Même principe que les extraits : on règle une SÉLECTION sur la vidéo source (poignées début / fin, touches I / O), « + Ajouter ce bloc » (ou Entrée) la range dans le montage ; on peut
// prendre plusieurs parties de la même vidéo ; les blocs du montage se réordonnent en glissant, se modifient en cliquant dessus (un 2e clic les désélectionne), se retirent avec ×.
// - On travaille sur les versions web (« Encodage 1 ») : légères, pas de lag ; à l'export le robot (job `edit` de tools/encodage.mjs) recoupe dans les ORIGINAUX (gardés chez Amazon)
//   ou, au choix, dans les versions web, et fabrique un film 1080p avec le son = un nouveau projet du video club (ou, en mode « version », une nouvelle version « Edit n » de la vidéo).
// - Curseur : un trait suit la souris sur la frise de la source et sur la règle du montage (avec l'heure) ; cliquer-glisser dessus balade la vidéo.
// - Limite de 10 Go d'originaux (facture Amazon) : au-delà, message « utiliser la version compressée ».
// opt.mode === "version" : montage d'UNE vidéo → une nouvelle version « Edit n » (opt.onVersion(version)) ; opt.parts = morceaux de départ ; opt.name ; opt.onCreated(item) (projet).
// films : [{ key, title, full (version web), dur, size (octets de l'original), mkey (clé du master), dir, prod, dops, types, client }].
var MONT_MAX = 10e9;
// Navigation d'une frise zoomée (partagée avec la fenêtre d'edit) : petite barre sous la frise dont la poignée montre la partie affichée ; on la tire pour se déplacer.
// get() -> [début, fin] ou null (pas de zoom), set([début, fin] ou null), dur() -> durée totale.
function tlNav(get, set, dur) {
  var eL = el("b", { class: "tlge l", title: "Tire le bord pour zoomer" }), eR = el("b", { class: "tlge r", title: "Tire le bord pour zoomer" });
  var th = el("i", { title: "Partie affichée : tire pour te déplacer, tire les bords pour zoomer" }, [eL, eR]), nv = el("div", { class: "tlnav" }, [th]);
  function draw() { var w = get(), D = dur(); if (!D) return; nv.classList.toggle("full", !w); w = w || [0, D]; th.style.left = w[0] / D * 100 + "%"; th.style.width = (w[1] - w[0]) / D * 100 + "%"; } // toujours visible : poignée pleine largeur tant qu'on n'est pas zoomé (rien ne bouge à l'écran)
  function move(a) { var w = get(), D = dur(); if (!w) return; var sp = w[1] - w[0]; a = Math.max(0, Math.min(D - sp, a)); set([a, a + sp]); }
  nv.addEventListener("pointerdown", function (e) {
    var w0 = get(), D = dur(); if (e.button || !D) return; e.preventDefault(); e.stopPropagation(); var r = nv.getBoundingClientRect(), x0 = e.clientX, w = w0 || [0, D], a0 = w[0], edge = e.target === eL ? "l" : e.target === eR ? "r" : "";
    if (!edge && !w0) return; // pas zoomé : rien à déplacer (seuls les bords zooment)
    if (!edge && e.target !== th) { a0 = (e.clientX - r.left) / r.width * D - (w[1] - w[0]) / 2; move(a0); }
    try { nv.setPointerCapture(e.pointerId); } catch (x) {}
    function mv(ev) {
      if (ev.pointerType === "mouse" && ev.buttons === 0) { up(); return; }
      var t = Math.max(0, Math.min(D, (ev.clientX - r.left) / r.width * D)), mn = Math.min(1, D);
      if (edge === "l") { var a = Math.min(t, w[1] - mn); set(a <= .001 && w[1] >= D - .001 ? null : [Math.max(0, a), w[1]]); }
      else if (edge === "r") { var b = Math.max(t, w[0] + mn); set(w[0] <= .001 && b >= D - .001 ? null : [w[0], Math.min(D, b)]); }
      else move(a0 + (ev.clientX - x0) / r.width * D);
    }
    function up() { nv.removeEventListener("pointermove", mv); nv.removeEventListener("pointerup", up); }
    nv.addEventListener("pointermove", mv); nv.addEventListener("pointerup", up);
  });
  return { el: nv, draw: draw, pan: function (e) { var w = get(); if (!w) return false; var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; move(w[0] + d / 600 * (w[1] - w[0])); return true; } };
}
var TL_RATES = [1, 2, 4]; // vitesses des touches E (avant) et Z / J (arrière) : 1 appui = normal, 2 = ×2, 3 = ×4 (pas plus)
// opt.mode === "home" (Gus 27/11) : extrait de l'accueil = montage de DURÉE EXACTE opt.exact (10 s) : les poignées ne peuvent pas dépasser le temps restant, « Enregistrer » ne s'ouvre que
// quand le total est pile la durée, et chaque bloc a son cadrage téléphone (bande rouge sur la vidéo, `x` en %, opt.phoneX par défaut) ; opt.onSave([{ s, d, x }]).
function hueFor(n) { return (n * 83 + 15) % 360; } // couleur propre à chaque bloc (même teinte dans la frise des blocs et sur la frise de la source)
function montageWin(films, opt) {
  opt = opt || {}; var EX = opt.mode === "home" ? (+opt.exact || 10) : 0;
  var SNIP = opt.mode === "snip", MAXT = SNIP ? (+opt.max || 30) : 0, PH = !!(EX || (SNIP && opt.phone)); // extrait d'une vidéo du video club : jusqu'à MAXT secondes (pas de durée exacte), sans le son
  var pool = films.filter(function (f) { return f.full && f.dur; }), uid = 0;
  if (!pool.length) { alert("Aucune vidéo encodée à assembler pour l'instant."); return; }
  var blocks = SNIP && !(opt.parts && opt.parts.length) ? [] : opt.parts && opt.parts.length ? opt.parts.map(function (p) { return { id: ++uid, f: pool[0], s: p.s, d: p.d, x: p.x, c: p.c ? { z: p.c.z, x: p.c.x, y: p.c.y } : undefined, hue: hueFor(uid) }; }) : pool.map(function (f) { return { id: ++uid, f: f, s: 0, d: f.dur }; });
  var sel = PH ? 0 : -1, src = (blocks[0] && blocks[0].f) || pool[0], selMem = {}, mode = "src", playing = false, cur = 0, loaded = "", quality = "original";
  var MIND = .2, zw = null, revOn = false, revRaf = 0; // zw : partie visible de la frise de la source (zoom Option + molette) ; revOn : lecture à l'envers
  function zwin() { return zw || [0, src.dur]; }
  function pcz(t) { var w = zwin(); return (t - w[0]) / (w[1] - w[0]) * 100; }
  var r3 = function (x) { return Math.round(x * 1000) / 1000; }, clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  var fmt = function (t) { t = Math.max(0, t || 0); var m = Math.floor(t / 60), s = t - m * 60; return m + ":" + (s < 10 ? "0" : "") + s.toFixed(2).replace(".", ","); };
  var ov = el("div", { class: "bmodal bmont bmfit" + (PH ? " bmhome" : "") }), box = el("div", { class: "bmbox bmontbox" });
  var vid = el("video", { playsinline: true, preload: "auto" }), nameI = el("input", { type: "text", value: opt.name || "Bout à bout — " + (pool[0].title || "").slice(0, 40), placeholder: "Nom du montage" });
  var zm = EX ? Math.max(1, +opt.zoom || 1) : 1, zph = EX && opt.phoneZoom !== undefined ? Math.max(1, +opt.phoneZoom) : zm, split = EX && opt.phoneZoom !== undefined && Math.abs(zph - zm) > .001;
  if (SNIP && opt.phone) { zm = 1; zph = Math.max(1, +(opt.phoneZoom !== undefined ? opt.phoneZoom : opt.zoom) || 1); } // cadrage téléphone seul : l'image du téléphone suit son zoom
  var zpos = (/^([\d.]+)% ([\d.]+)%$/.exec(opt.zoomPos || "") || [0, 50, 50]).slice(1).map(function (v) { return +v / 100; }); // point de cadrage (zoomPos), 0..1
  var phoneCv = el("canvas", { class: "hmphone", width: 180, height: Math.round(180 / PHONE_A) }), zbox = el("div", { class: "hzoomrow" });
  function drawZoom() { // « Recadrage » : un curseur pour les deux écrans, ou un par écran une fois séparés
    if (!EX) return; zbox.textContent = "";
    function slider(label, get, set) { var r = el("input", { type: "range", min: "1", max: "2.5", step: "0.01", value: String(get()) }), v = el("span", { class: "zval", text: "× " + get().toFixed(2).replace(".", ",") });
      r.addEventListener("input", function () { set(+r.value); v.textContent = "× " + (+r.value).toFixed(2).replace(".", ","); applyZoom(); }); return el("label", { class: "hzl" }, [el("span", { text: label }), r, v]); }
    if (split) { zbox.appendChild(slider("Ordinateur", function () { return zm; }, function (v) { zm = v; })); zbox.appendChild(slider("Téléphone", function () { return zph; }, function (v) { zph = v; })); }
    else zbox.appendChild(slider("Recadrage", function () { return zm; }, function (v) { zm = zph = v; }));
    zbox.appendChild(el("button", { type: "button", class: "btn ghost", text: split ? "Rassembler" : "Séparer", title: split ? "Le même recadrage sur ordinateur et sur téléphone" : "Un recadrage différent sur ordinateur et sur téléphone", on: { click: function () { split = !split; if (!split) zph = zm; drawZoom(); applyZoom(); } } }));
  }
  // Recadrage d'un bloc (b.c) : { bw, ox, oy } = partie gardée, en fractions de l'image entière (null = pas de recadrage).
  function cropOf(b) { return b && b.c && b.c.z > 1 ? { bw: 1 / b.c.z, ox: (1 - 1 / b.c.z) * b.c.x / 100, oy: (1 - 1 / b.c.z) * b.c.y / 100 } : null; }
  var shownT = -1, shownB = null, lastMode = "src";
  // Lecture du montage : l'image est dessinée sur un canvas, image par image, avec le recadrage DE SON bloc (Gus 30/11 : jamais d'image mal cadrée ni d'image de trop).
  // Le navigateur donne le temps exact de chaque image présentée (rappel image par image) : si elle appartient au bloc en cours, on la dessine (cadrage compris, dans le même geste) ;
  // sinon (image d'un autre plan, image après la fin du bloc, saut en cours) on ne dessine RIEN : l'image précédente reste, figée. La vidéo elle-même est cachée dans ce mode.
  var frz = el("canvas", { class: "hfreeze", hidden: true });
  // Les images d'un bloc = celles qu'on voit en avançant image par image de son début (s) à sa fin (s + d) exclue, même si les images de la vidéo sont décalées de la grille :
  // s - 1 image < temps de l'image <= s + d - 1 image (à une petite tolérance près).
  function inBlock(b, t) { var e = FR * .2; return !!b && loaded === b.f.full && t > b.s - FR + e && t <= b.s + b.d - FR + e; }
  function viewBlock() { return mode === "seq" ? (shownB || blocks[cur]) : null; } // bloc dont l'image est à l'écran (écran de téléphone)
  function paintFrame(t, m) {
    if (mode !== "seq" || !vid.videoWidth) return;
    if (m && !vid.paused && vid.currentTime > t + FR * 1.6) return; // rappel en retard : la vidéo a déjà avancé, l'image qu'on dessinerait ne serait plus celle annoncée : on garde la précédente
    var b = blocks[cur]; if (!inBlock(b, t)) return;
    var dpr = window.devicePixelRatio || 1, W = Math.round(vid.clientWidth * dpr), H = Math.round(vid.clientHeight * dpr); if (!W || !H) return;
    if (frz.width !== W || frz.height !== H) { frz.width = W; frz.height = H; }
    var cb = cropOf(b) || { bw: 1, ox: 0, oy: 0 }, vw = vid.videoWidth, vh = vid.videoHeight, f = cb.bw / zm; // partie de l'image entière qui remplit l'écran : recadrage du bloc, puis zoom global
    var sx = cb.ox + cb.bw * zpos[0] * (1 - 1 / zm), sy = cb.oy + cb.bw * zpos[1] * (1 - 1 / zm), pw = f * vw, ph = f * vh, r = Math.min(W / pw, H / ph), dw = pw * r, dh = ph * r, cx = frz.getContext("2d");
    cx.fillStyle = "#000"; cx.fillRect(0, 0, W, H);
    try { cx.drawImage(vid, sx * vw, sy * vh, pw, ph, (W - dw) / 2, (H - dh) / 2, dw, dh); } catch (e) { return; }
    shownB = b; frz.hidden = false; vid.style.opacity = "0";
  }
  // À l'arrêt, on ne dessine JAMAIS « l'image courante » de la vidéo (elle peut déjà être une image plus loin que celle annoncée) : on redemande la même image (déplacement de 1/4 d'image),
  // et c'est le rappel image par image, avec son temps exact, qui la dessine.
  function repaint() { if (vid.paused && !vid.seeking && shownT >= 0 && loaded) try { vid.currentTime = shownT + FR * .25; } catch (e) {} }
  function syncMode() { if ((mode === "seq") === (lastMode === "seq")) return; lastMode = mode; if (mode === "seq") repaint(); else { shownB = null; frz.hidden = true; vid.style.opacity = ""; } }
  // Cadence : aussi recalée pendant toute lecture (écart entre deux images CONSÉCUTIVES, médiane de 30) : si la mesure d'ouverture a échoué (lecture muette refusée), la grille image par image se corrige seule.
  var cadP = -1, cadF = -1, cadD = [];
  function cadence(m) {
    if (cadP >= 0 && m.presentedFrames === cadF + 1 && !vid.paused) {
      var d = m.mediaTime - cadP;
      if (d > .008 && d < .06) { cadD.push(d); if (cadD.length >= 30) { cadD.sort(function (a, b) { return a - b; }); var f = 1 / cadD[15], best = FPS.reduce(function (a, c) { return Math.abs(c - f) < Math.abs(a - f) ? c : a; }, FPS[0]); cadD = [];
        if (Math.abs(best - f) / best < .08 && Math.abs(best * FR - 1) > .004) { FR = 1 / best; frMeasured = true; drawBar(); } } }
    } else cadD = [];
    cadP = m.mediaTime; cadF = m.presentedFrames;
  }
  if (vid.requestVideoFrameCallback) (function vf() { vid.requestVideoFrameCallback(function (now, m) { shownT = m.mediaTime; cadence(m); syncMode(); paintFrame(shownT, m); vf(); }); })();
  function applyZoom() { // zoom global de l'extrait (hors lecture du montage : en lecture, le canvas le contient)
    vid.style.transform = zm > 1 ? "scale(" + zm + ")" : ""; vid.style.transformOrigin = zpos[0] * 100 + "% " + zpos[1] * 100 + "%";
    if (mode === "seq") repaint();
    drawPhone();
  }
  function phoneX(b) { return !b ? (opt.phoneX === undefined ? 50 : opt.phoneX) : b.x === undefined ? (opt.phoneX === undefined ? 50 : opt.phoneX) : b.x; }
  function drawPhoneScreen() { // écran de téléphone : ce que verra le téléphone (bloc en lecture ou choisi), avec son cadrage et son zoom
    if (!PH || !vid.videoWidth) return; var b = mode === "seq" && playing ? viewBlock() : sel >= 0 ? blocks[sel] : mode === "seq" ? blocks[cur] : null, cx = phoneCv.getContext("2d"), cb = cropOf(b), vw = vid.videoWidth * (cb ? cb.bw : 1), vh = vid.videoHeight * (cb ? cb.bw : 1), z = zph;
    var ox = cb ? cb.ox * vid.videoWidth : 0, oy = cb ? cb.oy * vid.videoHeight : 0; // le bloc recadré : le téléphone voit cette partie de l'image
    var w0 = vh * PHONE_A, x0 = Math.max(0, (vw - w0)) * phoneX(b) / 100, sw = w0 / z, sh = vh / z, sx = x0 + w0 * (zpos[0] - zpos[0] / z), sy = vh * (zpos[1] - zpos[1] / z);
    try { cx.drawImage(vid, ox + sx, oy + sy, sw, sh, 0, 0, phoneCv.width, phoneCv.height); } catch (e) {}
  }
  vid.addEventListener("pointerdown", function (e) { // vidéo agrandie : on la fait glisser pour choisir la partie gardée (point de cadrage)
    if (!EX || zm <= 1 || e.button) return; e.preventDefault(); var r = vid.parentNode.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, p0 = zpos.slice(); try { vid.setPointerCapture(e.pointerId); } catch (x) {}
    function mv(ev) { if (ev.pointerType === "mouse" && ev.buttons === 0) { up(); return; } zpos = [clamp(p0[0] - (ev.clientX - x0) / r.width / (zm - 1), 0, 1), clamp(p0[1] - (ev.clientY - y0) / r.height / (zm - 1), 0, 1)]; applyZoom(); }
    function up() { vid.removeEventListener("pointermove", mv); vid.removeEventListener("pointerup", up); }
    vid.addEventListener("pointermove", mv); vid.addEventListener("pointerup", up);
  });
  var pband = el("i", { class: "hphone", title: "Cadrage téléphone de ce bloc : glisse" }); pband.hidden = true;
  if (EX || SNIP) vid.muted = true; // extrait de l'accueil : sans le son (comme sur le site) ; bout à bout et edit gardent le son
  var bar = el("div", { class: "hbar" }), ruler = el("div", { class: "hruler" }), ph = el("i", { class: "hbph" }), wrap = el("div", { class: "hbwrap" }, [ruler, bar, ph]);
  var det = el("div", { class: "hdet" }), info = el("p", { class: "hint" }), exp = el("div", { class: "hexp hxhome" }), srcTabs = el("div", { class: "hsrc" });
  // Annuler / rétablir (Cmd / Ctrl + Z, Maj + Cmd / Ctrl + Z ou Y, boutons ↶ ↷) : photo des blocs avant chaque changement.
  // Image par image (Gus 27/11) : poignées, curseurs, I / O et coupes tombent toujours sur une image. Cadence mesurée sur la vidéo (24, 25, 30, 50, 60…), 25 par défaut.
  var FR = 1 / 25, FPS = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60];
  function sn(t) { return r3(Math.round(t / FR) * FR); }
  // Cadence mesurée dès l'ouverture (lecture muette d'une fraction de seconde, puis retour) : sans elle, tant qu'on n'a pas lu la vidéo, tout est calé sur 25 images / s,
  // ce qui décale les blocs d'une image sur un film en 24, 30 ou 29,97 (image en trop à la fin d'un bloc, y compris à l'export).
  var frMeasured = false;
  function measureFR() {
    if (frMeasured || !vid.requestVideoFrameCallback) return; frMeasured = true;
    var ts = [], t0 = vid.currentTime, was = vid.muted, guard = 0;
    vid.muted = true;
    function done() {
      vid.pause(); vid.muted = was; var d = []; for (var i = 1; i < ts.length; i++) { var x = ts[i] - ts[i - 1]; if (x > .008 && x < .06) d.push(x); }
      if (d.length >= 4) { d.sort(function (a, b) { return a - b; }); var f = 1 / d[Math.floor(d.length / 2)], best = FPS.reduce(function (a, c) { return Math.abs(c - f) < Math.abs(a - f) ? c : a; }, FPS[0]); if (Math.abs(best - f) / best < .12) FR = 1 / best; }
      try { vid.currentTime = t0; } catch (e) {} drawBar();
    }
    function cb(now, m) { ts.push(m.mediaTime); if (ts.length < 12 && guard++ < 60) vid.requestVideoFrameCallback(cb); else done(); }
    vid.requestVideoFrameCallback(cb);
    var pr = vid.play(); if (pr && pr.catch) pr.catch(function () { frMeasured = false; });
  }

  if (vid.requestVideoFrameCallback) { var lastMT = null, fcb = function (now, m) { if (lastMT !== null) { var d = Math.abs(m.mediaTime - lastMT); if (d > .008 && d < .06) { var f = 1 / d, best = FPS.reduce(function (a, c) { return Math.abs(c - f) < Math.abs(a - f) ? c : a; }, FPS[0]); if (Math.abs(best - f) / best < .12) FR = 1 / best; } } lastMT = m.mediaTime; if (ov.isConnected) vid.requestVideoFrameCallback(fcb); }; vid.requestVideoFrameCallback(fcb); }
  var hist = [], redoS = [];
  function cap() { return { sel: sel, blocks: blocks.map(function (b) { return { id: b.id, f: b.f, s: b.s, d: b.d, x: b.x, c: b.c ? { z: b.c.z, x: b.c.x, y: b.c.y } : undefined, hue: b.hue }; }) }; }
  function snap() { hist.push(cap()); if (hist.length > 100) hist.shift(); redoS = []; undoBtns(); }
  function restore(st) { blocks = st.blocks.map(function (b) { return { id: b.id, f: b.f, s: b.s, d: b.d, x: b.x, c: b.c ? { z: b.c.z, x: b.c.x, y: b.c.y } : undefined, hue: b.hue }; }); sel = st.sel < blocks.length ? st.sel : -1; loopI = -1; cur = clamp(cur, 0, Math.max(0, blocks.length - 1)); if (sel >= 0) { src = blocks[sel].f; load(src, blocks[sel].s, false); } drawBar(); undoBtns(); }
  function undo() { if (!hist.length) return; pause(); redoS.push(cap()); restore(hist.pop()); }
  function redo() { if (!redoS.length) return; pause(); hist.push(cap()); restore(redoS.pop()); }
  var undoB = el("button", { type: "button", class: "btn ghost hundo", text: "↶", title: "Annuler (Cmd / Ctrl + Z)", on: { click: undo } }), redoB = el("button", { type: "button", class: "btn ghost hundo", text: "↷", title: "Rétablir (Maj + Cmd / Ctrl + Z)", on: { click: redo } });
  function undoBtns() { undoB.disabled = !hist.length; redoB.disabled = !redoS.length; }
  var loopI = -1; // bloc lu en boucle (▶ d'un bloc de la frise du bas)
  function total() { return blocks.reduce(function (a, b) { return a + b.d; }, 0); }
  function before(i) { var t = 0; for (var k = 0; k < i; k++) t += blocks[k].d; return t; }
  // Sélection : celle du bloc en modification, sinon la sélection libre de la vidéo source.
  // Accueil : plus de limite de durée pendant le montage (Gus 02/12 : on monte plus long, puis on raccourcit) ; seul l'export exige la durée exacte (message + boutons grisés).
  function room() { return 1e9; } // pas de limite en réglant (Gus 03/12) : seul « Exporter » se grise au-delà de MAXT // durée que la sélection active peut encore prendre
  function selFree() { return selMem[src.key] || (selMem[src.key] = { s: 0, d: r3(Math.min(5, src.dur)) }); }
  function act() { return sel >= 0 && blocks[sel] ? blocks[sel] : selFree(); }
  // ---------- lecture ----------
  function load(f, t, andPlay) { // affiche la vidéo f à l'instant t
    function go() { if (!frMeasured && !andPlay) vid.addEventListener("seeked", function w() { vid.removeEventListener("seeked", w); measureFR(); }); vid.currentTime = clamp(t + FR * .25, 0, f.dur - .04); /* + un quart d'image : on tombe à coup sûr sur l'image qui commence à t */ if (andPlay) { var p = vid.play(); if (p && p.catch) p.catch(function () {}); } }
    if (loaded !== f.full) { loaded = f.full; vid.src = f.full; vid.addEventListener("loadedmetadata", function w() { vid.removeEventListener("loadedmetadata", w); go(); }); } else go();
  }
  var lvl = 0; // vitesse de lecture : 0 = normale, 1..3 = TL_RATES
  function setSpd(n) { lvl = n; vid.defaultPlaybackRate = vid.playbackRate = TL_RATES[n - 1] || 1; }
  function stopRev() { revOn = false; cancelAnimationFrame(revRaf); }
  function pause() { stopRev(); setSpd(0); playing = false; vid.pause(); }
  // Lecture à l'envers (Z / J) : le navigateur ne sait pas, on recule l'image à chaque rafraîchissement.
  function startRev(n) {
    if (loaded !== src.full && !(blocks[cur] && loaded === blocks[cur].f.full)) return; pause(); setSpd(n || 1); revOn = true; var t0 = performance.now(), from = vid.currentTime;
    (function step() { if (!revOn || !ov.isConnected) return; var t = from - (performance.now() - t0) / 1000 * TL_RATES[lvl - 1]; if (t <= 0) { vid.currentTime = 0; stopRev(); return; } if (!vid.seeking) vid.currentTime = t; revRaf = requestAnimationFrame(step); })();
  }
  function playSrc() { stopRev(); loopI = -1; mode = "src"; playing = true; var t = loaded === src.full ? vid.currentTime : act().s; load(src, t, true); ph.hidden = true; }
  function playSeq(from) {
    if (!blocks.length) return; stopRev(); mode = "seq"; playing = true; cur = from === undefined ? (mode === "seq" && loaded ? cur : 0) : from; cur = clamp(cur, 0, blocks.length - 1);
    var b = blocks[cur]; if (loaded === b.f.full && vid.currentTime >= b.s && vid.currentTime < b.s + b.d - .05) { var p = vid.play(); if (p && p.catch) p.catch(function () {}); } else load(b.f, b.s, true);
  }
  function seekSeq(t) { // un instant du montage (règle) : on se place dans le bon bloc
    if (!blocks.length) return; pause(); mode = "seq"; t = clamp(t, 0, total() - .01); var i = 0; while (i < blocks.length - 1 && before(i + 1) <= t) i++;
    cur = i; load(blocks[i].f, blocks[i].s + (t - before(i)), false); drawCursor();
  }
  // Fin d'un bloc en lecture : rattrapée dès que la DERNIÈRE image du bloc est affichée (rappel image par image du navigateur), pour ne jamais laisser passer l'image du plan d'après ;
  // le minuteur de secours (tick) ne sert que si le navigateur saute cette image (lecture ×2 / ×4).
  function hop(f, t) { // saut dans la même vidéo sans laisser passer d'image : arrêt net sur la dernière image, déplacement, puis reprise
    if (loaded !== f.full) { load(f, t, true); return; }
    vid.pause(); vid.addEventListener("seeked", function w() { vid.removeEventListener("seeked", w); if (playing) { var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); } });
    vid.currentTime = clamp(t + FR * .25, 0, f.dur - .04);
  }
  function advance() {
    var b = blocks[cur]; if (!b) return;
    if (loopI === cur) { hop(b.f, b.s); return; }
    if (cur + 1 < blocks.length) { cur++; hop(blocks[cur].f, blocks[cur].s); }
    else if (EX || SNIP) { cur = 0; hop(blocks[0].f, blocks[0].s); } /* extrait : le montage tourne en boucle */
    else { pause(); cur = 0; load(blocks[0].f, blocks[0].s, false); }
  }
  // Fin de bloc sans image en trop : quand l'avant-dernière (ou la dernière) image est affichée, on arrête la vidéo, on affiche explicitement la dernière image du bloc (déplacement
  // à l'arrêt = image exacte), on la garde une image, puis on saute au bloc suivant. Rien n'est laissé au hasard de la lecture en continu.
  var holdB = false;
  function finishBlock(b, e, mt) {
    holdB = true; vid.pause();
    var go = function () { setTimeout(function () { holdB = false; if (playing && ov.isConnected) advance(); }, FR * 1000); };
    if (mt < e - FR * .99) { vid.addEventListener("seeked", function w() { vid.removeEventListener("seeked", w); go(); }); vid.currentTime = Math.max(b.s, e - .001); } else go();
  }
  // Deuxième filet : au démarrage de la lecture d'un bloc, un minuteur arrête la vidéo une image et demi avant la fin (précision de la milliseconde, sans dépendre du rythme des rappels).
  var endT = 0;
  function armEnd() {
    clearTimeout(endT); var b = blocks[cur]; if (!playing || mode !== "seq" || !b || loaded !== b.f.full || holdB || vid.paused) return;
    var e = b.s + b.d, rate = vid.playbackRate || 1, dt = (e - FR * 1.5 - vid.currentTime) / rate; if (!(dt > 0)) return;
    endT = setTimeout(function () { var b2 = blocks[cur]; if (b2 === b && playing && mode === "seq" && !holdB && loaded === b.f.full && !vid.paused && vid.currentTime < e) finishBlock(b, e, vid.currentTime); }, dt * 1000);
  }
  ["playing", "seeked", "ratechange"].forEach(function (n) { vid.addEventListener(n, armEnd); });
  if (vid.requestVideoFrameCallback) (function () {
    function onFrame(now, m) {
      if (ov.isConnected) vid.requestVideoFrameCallback(onFrame);
      var b = blocks[cur]; if (!playing || mode !== "seq" || !b || loaded !== b.f.full || holdB) return;
      var e = b.s + b.d; if (m.mediaTime >= e - FR * 2.05 && m.mediaTime < e + 1) finishBlock(b, e, m.mediaTime);
    }
    vid.requestVideoFrameCallback(onFrame);
  })();
  function tick() {
    if (!ov.isConnected) return;
    if (playing && mode === "seq" && blocks[cur]) { var b = blocks[cur]; if (loaded === b.f.full && !holdB && vid.currentTime >= b.s + b.d + .02) advance(); }
    drawCursor(); requestAnimationFrame(tick);
  }
  function phoneBlock() { return !PH ? null : sel >= 0 && !(mode === "seq" && playing) ? blocks[sel] : null; } // bande rouge : seulement pour régler un bloc (pas pendant le montage)
  function drawPhone() {
    var b = phoneBlock(); pband.hidden = !b; if (!b) return;
    var x = phoneX(b), a = PHONE_A, z = zph, left0 = x / 100 * (1 - a / VID_A), w0 = a / VID_A;
    // zone vue par le téléphone dans la vidéo (fractions de l'image) puis, comme l'image est agrandie par le zoom ordinateur, son emplacement à l'écran
    var L = left0 + w0 * (zpos[0] - zpos[0] / z), W = w0 / z, T = zpos[1] * (1 - 1 / z), H = 1 / z, m = zm, cb = cropOf(b);
    if (cb) { L = cb.ox + L * cb.bw; W *= cb.bw; T = cb.oy + T * cb.bw; H *= cb.bw; } // bloc recadré : la bande est placée dans la partie gardée
    pband.style.left = (zpos[0] + (L - zpos[0]) * m) * 100 + "%"; pband.style.width = W * m * 100 + "%";
    pband.style.top = (zpos[1] + (T - zpos[1]) * m) * 100 + "%"; pband.style.height = H * m * 100 + "%"; pband.style.bottom = "auto";
  }
  pband.addEventListener("pointerdown", function (e) {
    var b = phoneBlock(); if (!b) return; e.preventDefault(); pband.setPointerCapture(e.pointerId);
    var x0 = e.clientX, p0 = phoneX(b), w = pband.parentNode.getBoundingClientRect().width * zm;
    function mv(ev) { if (ev.pointerType === "mouse" && ev.buttons === 0) { up(); return; } var cbw = cropOf(b) ? cropOf(b).bw : 1; b.x = Math.round(clamp(p0 + (ev.clientX - x0) / w / cbw * VID_A / (VID_A - PHONE_A) * 100, 0, 100) * 10) / 10; drawPhone(); }
    function up() { pband.removeEventListener("pointermove", mv); pband.removeEventListener("pointerup", up); }
    pband.addEventListener("pointermove", mv); pband.addEventListener("pointerup", up);
  });
  function drawCursor() {
    syncMode();
    drawPhone(); drawPhoneScreen(); // repères de lecture : sur la frise de la source, et sur la règle du montage (mode montage)
    var pp = pcz(vid.paused ? sn(vid.currentTime) : vid.currentTime); dPh.hidden = loaded !== src.full || mode === "seq" && blocks[cur] && blocks[cur].f !== src || pp < 0 || pp > 100; if (!dPh.hidden) dPh.style.left = pp + "%";
    var b = blocks[cur]; ph.hidden = !(mode === "seq" && b && loaded === b.f.full); if (!ph.hidden) ph.style.left = (before(cur) + clamp(vid.currentTime - b.s, 0, b.d)) / total() * 100 + "%";
    tcur.textContent = (lvl ? (revOn ? "◀◀ ×" : "▶▶ ×") + TL_RATES[lvl - 1] + " · " : "") + (loaded === src.full ? fmt(vid.paused ? sn(vid.currentTime) : vid.currentTime) : "") + (mode === "seq" && b ? " · montage " + fmt(before(cur) + clamp(vid.currentTime - b.s, 0, b.d)) + " / " + fmt(total()) : "");
  }
  // ---------- recadrage d'un bloc (Gus 30/11 : cacher des sous-titres) ----------
  // b.c = { z, x, y } : agrandissement (1,01 à 2,5) et position du cadre (% comme le recadrage des fiches) ; exporté dans les parts (`c`), appliqué par le robot.
  function cropIcon() { var x = document.createElementNS("http://www.w3.org/2000/svg", "svg"); x.setAttribute("viewBox", "0 0 24 24"); x.setAttribute("width", "12"); x.setAttribute("height", "12"); x.setAttribute("fill", "none"); x.setAttribute("stroke", "currentColor"); x.setAttribute("stroke-width", "2.2"); var r = document.createElementNS("http://www.w3.org/2000/svg", "rect"); r.setAttribute("x", "4"); r.setAttribute("y", "4"); r.setAttribute("width", "16"); r.setAttribute("height", "16"); r.setAttribute("rx", "1"); x.appendChild(r); return x; }
  function withCrop(p, b) { if (b.c && b.c.z > 1) p.c = { z: Math.round(b.c.z * 100) / 100, x: Math.round(b.c.x * 10) / 10, y: Math.round(b.c.y * 10) / 10 }; return p; }
  function cropBlock(i) {
    var b = blocks[i]; if (!b) return; pause();
    var c = b.c ? { z: b.c.z, x: b.c.x, y: b.c.y } : { z: 1, x: 50, y: 50 }, res = false;
    var win = el("div", { class: "bmodal bcropblk" }), bx = el("div", { class: "bmbox" }), stage = el("div", { class: "bcbstage" }), cv = el("video", { playsinline: true, muted: true, preload: "auto" }), fr = el("i", { class: "bcbframe" });
    cv.muted = true; cv.src = b.f.full; stage.appendChild(cv); stage.appendChild(fr);
    var zr = el("input", { type: "range", min: "100", max: "250", step: "1", value: String(Math.round(c.z * 100)) }), zl = el("span", { class: "zval" });
    var resCk = el("input", { type: "checkbox" });
    function paint() {
      var w = 100 / c.z, tr = res && c.z > 1;
      cv.style.transform = tr ? "scale(" + c.z + ")" : ""; cv.style.transformOrigin = c.x + "% " + c.y + "%";
      fr.hidden = res || c.z <= 1; fr.style.width = fr.style.height = w + "%"; fr.style.left = c.x * (100 - w) / 100 + "%"; fr.style.top = c.y * (100 - w) / 100 + "%";
      zl.textContent = c.z > 1 ? "× " + c.z.toFixed(2).replace(".", ",") : "aucun recadrage";
    }
    zr.addEventListener("input", function () { var z0 = c.z, z1 = +zr.value / 100; // le cadre grandit / rétrécit autour de son centre
      if (z0 > 1 && z1 > 1) { var w0 = 1 / z0, w1 = 1 / z1, k = function (n) { return Math.round(clamp(n, 0, 100) * 10) / 10; }; c.x = k(((c.x / 100 * (1 - w0) + w0 / 2) - w1 / 2) / (1 - w1) * 100); c.y = k(((c.y / 100 * (1 - w0) + w0 / 2) - w1 / 2) / (1 - w1) * 100); }
      c.z = z1; paint(); });
    resCk.addEventListener("change", function () { res = resCk.checked; paint(); });
    var dr = null;
    fr.addEventListener("pointerdown", function (e) { e.preventDefault(); fr.setPointerCapture(e.pointerId); var r = stage.getBoundingClientRect(); dr = { x: e.clientX, y: e.clientY, p: [c.x, c.y], sx: r.width * (1 - 1 / c.z) / 100, sy: r.height * (1 - 1 / c.z) / 100 }; });
    fr.addEventListener("pointermove", function (e) { if (!dr) return; if (e.pointerType === "mouse" && e.buttons === 0) { dr = null; return; } var k = function (n) { return Math.round(clamp(n, 0, 100) * 10) / 10; }; c.x = k(dr.p[0] + (e.clientX - dr.x) / dr.sx); c.y = k(dr.p[1] + (e.clientY - dr.y) / dr.sy); paint(); });
    fr.addEventListener("pointerup", function () { dr = null; });
    // lecture du bloc en boucle
    cv.addEventListener("loadedmetadata", function () { cv.currentTime = b.s; var pr = cv.play(); if (pr && pr.catch) pr.catch(function () {}); });
    // Fin de bloc sans image en trop (même règle que la lecture du montage) : dès que l'avant-dernière image est affichée (rappel image par image), on arrête, on affiche
    // explicitement la dernière image du bloc, on la garde une image, puis on repart au début.
    var hold = false, e0 = b.s + b.d;
    function wrap() { hold = true; cv.pause(); var go = function () { setTimeout(function () { if (!win.isConnected) return; cv.addEventListener("seeked", function w() { cv.removeEventListener("seeked", w); hold = false; var pr = cv.play(); if (pr && pr.catch) pr.catch(function () {}); }); cv.currentTime = b.s + FR * .25; }, FR * 1000); };
      cv.addEventListener("seeked", function w() { cv.removeEventListener("seeked", w); go(); }); cv.currentTime = Math.max(b.s, e0 - .001); }
    if (cv.requestVideoFrameCallback) (function cvf() { cv.requestVideoFrameCallback(function (now, m) { if (!win.isConnected) return; if (!hold && m.mediaTime >= e0 - FR * 1.5) wrap(); cvf(); }); })();
    else cv.addEventListener("timeupdate", function () { if (!hold && cv.currentTime >= e0 - FR * 1.5) wrap(); });
    var endC = 0; // deuxième filet : un minuteur arrête la vidéo une image et demi avant la fin (précision de la milliseconde)
    function armC() { clearTimeout(endC); if (hold || cv.paused || !win.isConnected) return; var dt = (e0 - FR * 1.5 - cv.currentTime) / (cv.playbackRate || 1); if (!(dt > 0)) { if (cv.currentTime < e0 + .5) wrap(); return; } endC = setTimeout(function () { if (!hold && !cv.paused && win.isConnected) wrap(); }, dt * 1000); }
    ["playing", "seeked"].forEach(function (n) { cv.addEventListener(n, armC); });
    function close2() { clearTimeout(endC); cv.pause(); cv.removeAttribute("src"); cv.load(); win.remove(); window.removeEventListener("keydown", esc2, true); }
    function esc2(e) { if (e.key === "Escape") { e.stopPropagation(); close2(); } }
    window.addEventListener("keydown", esc2, true);
    bx.appendChild(el("span", { class: "label", text: "Recadrer le bloc " + (i + 1) + " (" + fmt(b.s) + " → " + fmt(b.s + b.d) + ")" }));
    bx.appendChild(el("p", { class: "hint", text: "Le bloc joue en boucle. Choisis l'agrandissement et glisse le cadre rouge pour sortir ce qui gêne (sous-titres…) : seul ce bloc est recadré." }));
    bx.appendChild(stage);
    bx.appendChild(el("div", { class: "bcbrow" }, [el("label", { class: "hzl" }, [el("span", { text: "Recadrage" }), zr, zl]), el("label", { class: "bcck" }, [resCk, " Voir le résultat"])]));
    bx.appendChild(el("div", { class: "fwbtns" }, [
      el("button", { type: "button", class: "btn primary", text: "Appliquer", on: { click: function () { snap(); if (c.z > 1) b.c = { z: Math.round(c.z * 100) / 100, x: c.x, y: c.y }; else delete b.c; close2(); drawBar(); applyZoom(); } } }),
      b.c ? el("button", { type: "button", class: "btn ghost", text: "Retirer le recadrage de ce bloc", on: { click: function () { snap(); delete b.c; close2(); drawBar(); applyZoom(); } } }) : null,
      el("button", { type: "button", class: "btn ghost", text: "Annuler", on: { click: close2 } })]));
    win.appendChild(bx); win.addEventListener("click", function (e) { if (e.target === win) close2(); }); document.body.appendChild(win); paint();
  }
  // ---------- frise des blocs du montage ----------
  function drawBar() {
    bar.textContent = ""; var tot = total() || 1;
    blocks.forEach(function (b, i) {
      var w = el("div", { class: "hb" + (i === sel ? " on" : "") + (b.c && b.c.z > 1 ? " cr" : ""), style: "flex:0 0 " + b.d / tot * 100 + "%", title: (b.f.title || "") + " · " + fmt(b.s) + " → " + fmt(b.s + b.d) + " · clique pour le modifier" }, [
        el("b", { text: String(i + 1) }), el("span", { text: (b.f.title || "").replace(/^.*? - /, "") }), el("small", { text: b.d.toFixed(1).replace(".", ",") + " s" }),
        el("button", { type: "button", class: "hbc" + (b.c && b.c.z > 1 ? " on" : ""), title: b.c && b.c.z > 1 ? "Ce bloc est recadré (× " + b.c.z.toFixed(2).replace(".", ",") + ") : modifier" : "Recadrer ce bloc (ex. pour cacher des sous-titres)", on: { click: function (e) { e.stopPropagation(); cropBlock(i); } } }, [cropIcon()]),
        el("button", { type: "button", class: "hbp", text: "▶", title: "Voir ce bloc en boucle", on: { click: function (e) { e.stopPropagation(); loopI = i; showAt(blocks[i].s); drawDet(); playSeq(i); } } }),
        el("button", { type: "button", class: "hbx", text: "×", title: "Retirer ce bloc", on: { click: function (e) { e.stopPropagation(); removeAt(i); } } })]);
      w.style.setProperty("--hue", b.hue);
      w.addEventListener("click", function () {
        if (bar._dragged) return; loopI = -1;
        // Curseur déjà sur ce bloc (lecture du montage ou source) : il reste où il est (Gus 30/11) ; clic sur le bloc choisi = désélection. Curseur ailleurs : retour au début du bloc.
        var onIt = mode === "seq" ? cur === i && !!blocks[cur] && loaded === b.f.full : loaded === b.f.full && vid.currentTime >= b.s - .001 && vid.currentTime < b.s + b.d;
        if (onIt) { if (i === sel) selectBlock(-1, true); else { sel = i; src = b.f; showAt(b.s); drawBar(); } return; }
        if (i === sel) { pause(); mode = "src"; showAt(b.s); drawDet(); load(b.f, b.s, false); return; }
        selectBlock(i);
      });
      bar.appendChild(w);
    });
    if (!blocks.length) bar.appendChild(el("span", { class: "hint hbempty", text: "Aucun bloc : règle une sélection sur la vidéo ci-dessus puis « + Ajouter ce bloc »." }));
    drawRuler(); info.textContent = blocks.length + " bloc" + (blocks.length > 1 ? "s" : "") + " · durée du montage " + fmt(total()) + " · I / O : début / fin de la sélection · Entrée : ajouter le bloc · C : couper le bloc choisi · Suppr : retirer · espace : lecture · E : avant (1 à 3 appuis = plus vite) · Z ou J : arrière (idem) · K : pause · L : lecture";
    drawDet(); drawExp(); drawAdd();
  }
  hReorder(bar, function (from, to) { snap(); var cb = sel >= 0 ? blocks[sel] : null, x = blocks.splice(from, 1)[0]; blocks.splice(to, 0, x); sel = cb ? blocks.indexOf(cb) : -1; drawBar(); });
  function drawRuler() { // règle du montage : graduations toutes les 5 s (ou 10 / 30 / 60 s si long) ; le curseur de la souris y est affiché, cliquer-glisser balade le montage
    ruler.textContent = ""; var tot = total(); if (!tot) return; var step = tot > 600 ? 60 : tot > 240 ? 30 : tot > 90 ? 10 : 5;
    for (var t = step; t < tot; t += step) ruler.appendChild(el("i", { class: "hrt", style: "left:" + t / tot * 100 + "%" }, [el("span", { text: fmt(t).replace(/,\d+$/, "") })]));
  }
  function showAt(t) { if (!zw) return; var sp = zw[1] - zw[0]; if (t < zw[0] || t > zw[1] - sp * .05) { var a = clamp(t - sp * .12, 0, src.dur - sp); zw = [a, a + sp]; } } // frise zoomée : on l'amène sur t
  function selectBlock(i, stay) { sel = i; if (stay) { drawBar(); return; } mode = "src"; if (i >= 0) { src = blocks[i].f; showAt(blocks[i].s); drawBar(); load(src, blocks[i].s, false); } else { drawBar(); load(src, selFree().s, false); } }
  function removeAt(i) { snap(); loopI = -1; blocks.splice(i, 1); if (sel === i) sel = -1; else if (sel > i) sel--; cur = clamp(cur, 0, Math.max(0, blocks.length - 1)); drawBar(); }
  function addBlock() { // « + Ajouter ce bloc » : la sélection devient un bloc du montage ; la suivante démarre juste après
    if (sel >= 0) { selectBlock(-1); return; }
    snap(); var s = selFree();
    blocks.push({ id: ++uid, f: src, s: r3(s.s), d: r3(s.d), x: opt.phoneX, hue: hueFor(uid + 1) });
    var ns = Math.min(s.s + s.d, Math.max(0, src.dur - MIND)); selMem[src.key] = { s: r3(ns), d: r3(Math.max(MIND, Math.min(5, src.dur - ns))) };
    drawBar(); load(src, selMem[src.key].s, false);
  }
  function splitHere() { // coupe en deux, à l'image affichée, le bloc qui contient le curseur (choisi ou non ; en lecture du montage : celui qui joue)
    var t = sn(vid.currentTime), m = FR * .9, i = -1;
    function inside(k) { var b = blocks[k]; return b && loaded === b.f.full && t > b.s + m && t < b.s + b.d - m; }
    if (sel >= 0 && inside(sel)) i = sel; else if (mode === "seq" && inside(cur)) i = cur; else for (var k = 0; k < blocks.length; k++) if (inside(k)) { i = k; break; }
    if (i < 0) return; snap(); var b = blocks[i];
    var n = { id: ++uid, f: b.f, s: r3(t), d: r3(b.s + b.d - t), x: b.x, c: b.c ? { z: b.c.z, x: b.c.x, y: b.c.y } : undefined, hue: hueFor(uid + 1) }; b.d = r3(t - b.s); blocks.splice(i + 1, 0, n);
    if (sel > i) sel++; if (cur > i) cur++; loopI = -1; drawBar();
  }
  // ---------- vidéo source : frise entière, sélection (début / fin glissables), curseur ----------
  var dTrack = el("div", { class: "hdtrack" }), dReg = el("i", { class: "hdreg" }), dIn = el("b", { class: "hdh in", title: "Début" }), dOut = el("b", { class: "hdh out", title: "Fin" }), dPh = el("i", { class: "hdph" }), dLab = el("div", { class: "hdlab" });
  var dBlk = el("div", { class: "hdblks" }), tcur = el("span", { class: "hdtime" }), endL = el("i", { class: "tlend l", title: "Début de la vidéo" }), endR = el("i", { class: "tlend r", title: "Fin de la vidéo" });
  dTrack.appendChild(dBlk); dTrack.appendChild(endL); dTrack.appendChild(endR); dTrack.appendChild(dReg); dTrack.appendChild(dPh); dTrack.appendChild(dIn); dTrack.appendChild(dOut);
  var nav = tlNav(function () { return zw; }, function (w) { zw = w; drawDet(); }, function () { return src.dur; });
  det.appendChild(srcTabs); det.appendChild(dTrack); det.appendChild(nav.el); det.appendChild(dLab);
  function seg(el0, s0, d0) { var l = clamp(pcz(s0), 0, 100), r = clamp(pcz(s0 + d0), 0, 100); el0.hidden = r <= l; el0.style.left = l + "%"; el0.style.width = Math.max(0, r - l) + "%"; }
  // Règle de la frise source (Gus 27/11) : traits = images ; en zoomant, ils s'écartent ; en dézoomant on n'affiche pas toutes les images : un trait toutes les 2, 5, 10 images, puis chaque seconde, etc.
  function drawTicks() {
    var W = dTrack.clientWidth, w = zwin(), span = w[1] - w[0]; if (!W || span <= 0) return;
    var fps = Math.round(1 / FR), steps = [FR, FR * 2, FR * 5, FR * 10, 1, 2, 5, 10, 30, 60, 120, 300, 600];
    var i = 0; while (i < steps.length - 2 && steps[i] / span * W < 13) i++;
    var minor = steps[i], major = steps[Math.min(i + 1, steps.length - 1)]; if (major <= minor * 1.01) major = steps[Math.min(i + 2, steps.length - 1)];
    var px = function (st) { return st / span * W; }, off = function (st) { return -((w[0] % st) / span * W); };
    dTrack.style.backgroundImage = "linear-gradient(90deg, rgba(255,252,235,.34) 0 1px, transparent 1px), linear-gradient(90deg, rgba(255,252,235,.14) 0 1px, transparent 1px)";
    dTrack.style.backgroundSize = px(major) + "px 100%, " + px(minor) + "px 100%";
    dTrack.style.backgroundPosition = off(major) + "px 0, " + off(minor) + "px 0";
  }
  var zsrc = null;
  function drawDet() {
    drawTicks();
    if (zsrc !== src) { zsrc = src; zw = null; }
    var D = src.dur, a = act(), w = zwin(); dBlk.textContent = ""; // les parties déjà prises dans cette vidéo, en repères clairs
    blocks.forEach(function (b, i) { if (b.f === src && i !== sel) { var m = el("i", { class: "tlblk", title: "Bloc " + (i + 1) }); m.style.background = "hsla(" + b.hue + ",65%,55%,.38)"; m.style.borderColor = "hsl(" + b.hue + ",70%,62%)"; seg(m, b.s, b.d); dBlk.appendChild(m); } });
    dReg.className = "hdreg" + (sel >= 0 ? " blk" : ""); seg(dReg, a.s, a.d);
    dReg.style.background = sel >= 0 ? "hsla(" + blocks[sel].hue + ",70%,55%,.5)" : ""; dReg.style.outline = sel >= 0 ? "1px solid hsl(" + blocks[sel].hue + ",75%,65%)" : "";
    dIn.style.left = pcz(a.s) + "%"; dOut.style.left = pcz(a.s + a.d) + "%"; dIn.hidden = a.s < w[0] || a.s > w[1]; dOut.hidden = a.s + a.d < w[0] || a.s + a.d > w[1];
    endL.hidden = w[0] > 0; endR.hidden = w[1] < D - .001; // traits vifs : le début / la fin de la vidéo sont visibles (pas zoomé au maximum de ce côté)
    dLab.textContent = (src.title || "") + " · " + (sel >= 0 ? "bloc " + (sel + 1) + " (en modification)" : "sélection") + " : " + fmt(a.s) + " → " + fmt(a.s + a.d) + " (" + a.d.toFixed(1).replace(".", ",") + " s) sur " + fmt(D) + (zw ? " · zoom × " + (D / (w[1] - w[0])).toFixed(1).replace(".", ",") : "") + " · Option / Alt + molette = zoom";
    dLab.appendChild(tcur); nav.draw();
  }
  function drawAdd() {
    srcTabs.textContent = "";
    if (pool.length > 1) pool.forEach(function (f) { srcTabs.appendChild(el("button", { type: "button", class: "btn ghost" + (f === src ? " on" : ""), text: (f.title || f.key).replace(/^.*? - /, "").slice(0, 36), title: f.title, on: { click: function () { sel = -1; src = f; drawBar(); load(f, selFree().s, false); } } })); });
    srcTabs.appendChild(el("button", { type: "button", class: sel >= 0 ? "btn orange" : "btn primary", text: sel >= 0 ? "+ Nouvelle sélection" : "+ Ajouter ce bloc", title: sel >= 0 ? "Quitte la modification du bloc (ou clique à nouveau le bloc)" : "Range la sélection dans le montage (Entrée)", on: { click: addBlock } }));
  }
  function tOf(e, track, a, b) { var r = track.getBoundingClientRect(); return sn(a + clamp((e.clientX - r.left) / r.width, 0, 1) * (b - a)); }
  function dragH(h, which) {
    h.addEventListener("pointerdown", function (e) {
      e.preventDefault(); e.stopPropagation(); try { h.setPointerCapture(e.pointerId); } catch (x) {} pause(); mode = "src"; if (sel >= 0) snap();
      function mv(ev) { if (ev.pointerType === "mouse" && ev.buttons === 0) { up(); return; }
        if (EX && sel < 0 && room() < MIND) return; // montage plein : raccourcir un bloc d'abord
        var a = act(), t = tOf(ev, dTrack, zwin()[0], zwin()[1]), end = a.s + a.d;
        if (which === "in") { t = Math.min(t, end - MIND); a.s = r3(Math.max(0, t)); a.d = r3(end - a.s); if (a.d > room()) { a.d = room(); a.s = r3(end - a.d); } } else { t = Math.max(t, a.s + MIND); a.d = r3(Math.min(src.dur, t) - a.s); if (a.d > room()) a.d = room(); }
        load(src, which === "in" ? a.s : a.s + a.d - FR, false); /* sortie : on montre la dernière image du bloc */ drawDet(); if (sel >= 0) drawBarSoft();
      }
      function up() { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); drawBar(); }
      h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up);
    });
  }
  dragH(dIn, "in"); dragH(dOut, "out");
  function drawBarSoft() { var tot = total() || 1; [].forEach.call(bar.querySelectorAll(".hb"), function (w, i) { if (blocks[i]) w.style.flex = "0 0 " + blocks[i].d / tot * 100 + "%"; }); }
  // Curseur qui suit la souris (trait + heure) et balade : cliquer-glisser sur la frise = la vidéo suit.
  function hoverCursor(track, timeAt) {
    var line = el("i", { class: "hcur", hidden: true }), tip = el("span", { class: "hcurt" }); line.appendChild(tip); track.appendChild(line);
    track.addEventListener("pointermove", function (e) { var r = track.getBoundingClientRect(), x = clamp(e.clientX - r.left, 0, r.width); line.hidden = false; line.style.left = x + "px"; tip.textContent = fmt(timeAt(e)); });
    track.addEventListener("pointerleave", function () { line.hidden = true; });
  }
  function scrubber(track, onSeek, skip) {
    track.addEventListener("pointerdown", function (e) {
      if (skip && skip(e)) return; if (e.button) return; pause(); onSeek(e); try { track.setPointerCapture(e.pointerId); } catch (x) {}
      function mv(ev) { if (ev.pointerType === "mouse" && ev.buttons === 0) { up(); return; } onSeek(ev); } function up() { track.removeEventListener("pointermove", mv); track.removeEventListener("pointerup", up); track.removeEventListener("pointercancel", up); track.removeEventListener("lostpointercapture", up); }
      track.addEventListener("pointermove", mv); track.addEventListener("pointerup", up); track.addEventListener("pointercancel", up); track.addEventListener("lostpointercapture", up);
    });
  }
  hoverCursor(dTrack, function (e) { return tOf(e, dTrack, zwin()[0], zwin()[1]); });
  scrubber(dTrack, function (e) { mode = "src"; load(src, tOf(e, dTrack, zwin()[0], zwin()[1]), false); }, function (e) { return e.target.closest(".hdh"); });
  det.addEventListener("wheel", function (e) { // Option / Alt + molette : zoom autour de la souris ; Cmd / Ctrl + molette : déplacement dans la frise zoomée
    if ((e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); e.stopPropagation(); nav.pan(e); return; }
    if (!e.altKey) return; e.preventDefault(); e.stopPropagation(); var D = src.dur, w = zwin(), r = dTrack.getBoundingClientRect(), t = w[0] + clamp((e.clientX - r.left) / r.width, 0, 1) * (w[1] - w[0]);
    var span = clamp((w[1] - w[0]) * Math.exp((e.deltaY || e.deltaX) * .002), Math.min(1, D), D), f = (t - w[0]) / (w[1] - w[0]), a = clamp(t - f * span, 0, D - span);
    zw = span >= D - .001 ? null : [a, a + span]; drawDet();
  }, { passive: false });
  // Pincer à deux doigts sur la frise de la source (téléphone) : zoom autour des doigts ; ensuite la barre de navigation (poignée) sert à se déplacer.
  (function () {
    var pts = {}, pinch = null, ids = function () { return Object.keys(pts); };
    det.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch" || !e.target.closest(".hdtrack, .tlnav") || e.target.closest(".tlnav")) return; pts[e.pointerId] = e.clientX;
      if (ids().length === 2) {
        var k = ids(), r = dTrack.getBoundingClientRect(), w = zwin().slice(), mid = (pts[k[0]] + pts[k[1]]) / 2, fr = clamp((mid - r.left) / r.width, 0, 1);
        pinch = { d0: Math.max(8, Math.abs(pts[k[0]] - pts[k[1]])), w0: w, t0: w[0] + fr * (w[1] - w[0]) }; pause(); e.stopImmediatePropagation(); e.preventDefault();
      }
    }, true);
    det.addEventListener("pointermove", function (e) {
      if (pts[e.pointerId] === undefined) return; pts[e.pointerId] = e.clientX; if (!pinch || ids().length < 2) return;
      var k = ids(), r = dTrack.getBoundingClientRect(), d = Math.max(8, Math.abs(pts[k[0]] - pts[k[1]])), mid = (pts[k[0]] + pts[k[1]]) / 2, fr = clamp((mid - r.left) / r.width, 0, 1), D = src.dur;
      var span = clamp((pinch.w0[1] - pinch.w0[0]) * pinch.d0 / d, Math.min(1, D), D), a = clamp(pinch.t0 - fr * span, 0, D - span);
      zw = span >= D - .001 ? null : [a, a + span]; drawDet(); e.stopImmediatePropagation(); e.preventDefault();
    }, true);
    var end = function (e) { delete pts[e.pointerId]; if (ids().length < 2) pinch = null; };
    det.addEventListener("pointerup", end, true); det.addEventListener("pointercancel", end, true);
  })();
  hoverCursor(wrap, function (e) { return tOf(e, wrap, 0, total()); }); // le curseur traverse la règle et la frise des blocs
  scrubber(ruler, function (e) { seekSeq(tOf(e, ruler, 0, total())); });
  // ---------- export ----------
  function sources() { var seen = {}, l = []; blocks.forEach(function (b) { if (!seen[b.f.key]) { seen[b.f.key] = 1; l.push(b.f); } }); return l; }
  function gb(n) { return (n / 1e9).toFixed(1).replace(".", ",") + " Go"; }
  function drawExpHome() {
    exp.textContent = ""; var tot = total(), ok = Math.abs(tot - EX) < .06, diff = r3(EX - tot), fr = function (x) { return x.toFixed(1).replace(".", ","); };
    exp.appendChild(nameI); nameI.classList.add("hxtitle"); exp.appendChild(zbox); // le curseur de recadrage juste sous le titre
    var nf = Math.round(Math.abs(diff) / FR), imgs = function (n) { return n + " image" + (n > 1 ? "s" : ""); };
    exp.appendChild(el("p", { class: ok ? "hint bok" : "hint berr", text: ok ? "✔ " + fr(tot) + " s : pile la durée d'un projet de l'accueil." : (diff > 0 ? "Il manque " + imgs(nf) : "Il y a " + imgs(nf) + " de trop") + " (" + fr(Math.abs(diff)) + " s ; durée voulue : " + fr(EX) + " s)." }));
    var fill = el("button", { type: "button", class: "btn ghost", text: "Compléter avec le dernier bloc", title: "Rallonge (ou raccourcit) le dernier bloc pour tomber pile sur " + fr(EX) + " s", disabled: ok || !blocks.length ? true : null, on: { click: function () {
      var b = blocks[blocks.length - 1], d = r3(sn(b.s + b.d + diff) - b.s); if (d < MIND || b.s + d > b.f.dur + .001) { alert(diff > 0 ? "Le dernier bloc va déjà jusqu'à la fin de la vidéo : prends plutôt une sélection de plus." : "Le dernier bloc deviendrait trop court."); return; } snap(); b.d = d; drawBar(); } } });
    function saveNow(doExport) {
      var parts = blocks.map(function (b) { return withCrop({ s: r3(b.s), d: r3(b.d), x: b.x === undefined ? (opt.phoneX === undefined ? 50 : opt.phoneX) : b.x }, b); });
      if (opt.onSave) opt.onSave(parts, { zoom: zm, phoneZoom: split ? zph : undefined, zoomPos: [Math.round(zpos[0] * 1000) / 10, Math.round(zpos[1] * 1000) / 10] }, !!doExport); close();
    }
    var save = el("button", { type: "button", class: "btn primary", text: "Exporter", title: "Enregistre le montage et demande au robot un petit fichier (fluide même en connexion faible) : la pastille de la carte devient verte quand il est prêt", disabled: ok ? null : true, on: { click: function () { saveNow(true); } } });
    var save2 = el("button", { type: "button", class: "btn ghost", text: "Enregistrer sans exporter", title: "Le site lit alors le film complet (peut saccader en connexion faible) tant que tu n'as pas exporté", disabled: ok ? null : true, on: { click: function () { saveNow(false); } } });
    exp.appendChild(fill); exp.appendChild(save); exp.appendChild(save2);
    exp.appendChild(el("p", { class: "hint", text: "Cadrage téléphone : clique un bloc, puis glisse la bande rouge sur la vidéo. Chaque bloc a le sien." }));
    if (opt.hist && opt.hist.length) { // montages précédents : on les reprend en un clic (puis « Enregistrer » pour les appliquer)
      exp.appendChild(el("span", { class: "label hhlab", text: "Montages précédents" }));
      var lst = el("div", { class: "hhist" });
      opt.hist.forEach(function (h) {
        var d = new Date(h.at), dt = isNaN(d) ? "" : d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        lst.appendChild(el("div", { class: "hhrow" }, [el("span", { text: [dt, h.by, h.parts.length + " bloc" + (h.parts.length > 1 ? "s" : ""), h.zoom > 1 ? "zoom ×" + (+h.zoom).toFixed(2).replace(".", ",") : "", h.exp ? "exporté" : ""].filter(Boolean).join(" · ") }),
          el("button", { type: "button", class: "btn ghost", text: "Reprendre", on: { click: function () { restoreH(h); } } })]));
      });
      exp.appendChild(lst);
    }
  }
  function restoreH(h) {
    snap(); blocks = h.parts.map(function (p) { uid++; return { id: uid, f: pool[0], s: p.s, d: p.d, x: p.x, c: p.c ? { z: p.c.z, x: p.c.x, y: p.c.y } : undefined, hue: hueFor(uid) }; });
    zm = h.zoom > 1 ? +h.zoom : 1; split = h.phoneZoom !== undefined && Math.abs(+h.phoneZoom - zm) > .001; zph = h.phoneZoom !== undefined ? Math.max(1, +h.phoneZoom) : zm;
    zpos = (/^([\d.]+)% ([\d.]+)%$/.exec(h.zoomPos || "") || [0, 50, 50]).slice(1).map(function (v) { return +v / 100; });
    sel = 0; loopI = -1; cur = 0; src = blocks[0].f; drawZoom(); applyZoom(); drawBar(); load(src, blocks[0].s, false);
  }
  function drawExpSnip() {
    if (opt.phone) { // cadrage téléphone seul (Gus 28/12) : les plans de l'extrait ne bougent pas ; on règle la bande rouge par plan (C coupe un plan en deux pour changer de position)
      exp.textContent = ""; exp.appendChild(nameI); nameI.classList.add("hxtitle"); exp.appendChild(el("span", { class: "label", text: "Cadrage téléphone" }));
      exp.appendChild(el("p", { class: "hint", text: "Chaque plan a sa position : choisis un plan, glisse la bande rouge sur la vidéo. Pour changer de position au milieu d'un plan, place-toi sur l'image voulue (flèches ← →) et coupe avec C. Les durées de l'extrait ne sont pas modifiées." }));
      exp.appendChild(el("button", { type: "button", class: "btn primary", text: "Enregistrer le cadrage", on: { click: function () {
        if (opt.onSave) opt.onSave(blocks.map(function (b) { return { s: r3(b.s), d: r3(b.d), x: b.x === undefined ? (opt.phoneX === undefined ? 50 : opt.phoneX) : b.x }; })); close(); } } }));
      return;
    }
    exp.textContent = ""; var tot = total(), ok = tot > 0 && tot <= MAXT + .01, fr = function (x) { return x.toFixed(1).replace(".", ","); };
    exp.appendChild(nameI); nameI.classList.add("hxtitle"); exp.appendChild(el("span", { class: "label", text: "Extrait de la vidéo" }));
    exp.appendChild(el("p", { class: ok ? "hint bok" : "hint berr", text: tot ? fr(tot) + " s sur " + MAXT + " s au plus" + (ok ? "" : " : trop long") : "Aucun bloc." }));
    exp.appendChild(el("button", { type: "button", class: "btn primary", text: "Exporter", title: "Enregistre l'extrait et demande au robot de le fabriquer (≈ 1 minute) : rien d'autre à faire", disabled: ok ? null : true, on: { click: function () {
      var parts = blocks.map(function (b) { return withCrop({ s: r3(b.s), d: r3(b.d) }, b); }); if (opt.onSave) opt.onSave(parts); close(); } } }));
    exp.appendChild(el("p", { class: "hint", text: "L'extrait est lu en boucle sur le site et dans les bandes, sans le son." }));
  }
  function drawExp() {
    if (EX) { drawExpHome(); return; } if (SNIP) { drawExpSnip(); return; }
    exp.textContent = ""; var sr = sources(), sum = sr.reduce(function (a, f) { return a + (f.size || 0); }, 0), hasM = sr.every(function (f) { return (f.mkey || f.sending) && f.size; }), over = sum > MONT_MAX, loc = sr.some(function (f) { return f.local; });
    var canOrig = hasM && !over; if (!canOrig) quality = "web"; if (loc) quality = "original"; // vidéo de l'ordinateur (Gus 14/12) : pas de version web, le robot coupe dans l'original envoyé en arrière-plan
    var rO = el("input", { type: "radio", name: "mq", disabled: canOrig ? null : true }), rW = el("input", { type: "radio", name: "mq" });
    rO.checked = quality === "original"; rW.checked = quality === "web";
    rO.addEventListener("change", function () { quality = "original"; }); rW.addEventListener("change", function () { quality = "web"; });
    exp.appendChild(nameI); nameI.classList.add("hxtitle"); exp.appendChild(el("span", { class: "label", text: "Export" }));
    exp.appendChild(el("label", { class: "bck" + (canOrig ? "" : " off") }, [rO, " Depuis les originaux (meilleure qualité) · " + (hasM ? gb(sum) + " d'originaux" : "originaux pas retrouvés")]));
    if (!loc) exp.appendChild(el("label", { class: "bck" }, [rW, " Depuis les versions compressées (plus rapide, qualité des versions web)"]));
    var ups = sr.filter(function (f) { return f.local && f.sending; });
    if (ups.length) { var upl = el("p", { class: "hint" }); exp.appendChild(upl); var upi = setInterval(function () { if (!upl.isConnected) { clearInterval(upi); return; } upl.textContent = ups.map(function (f) { return f.upErr ? "Envoi interrompu : " + f.upErr : f.mkey ? "✓ Vidéo envoyée chez Amazon" : "Envoi de la vidéo chez Amazon : " + Math.floor((f.up || 0) * 100) + " % · garde la page ouverte"; }).join(" · "); }, 400); }
    if (over) exp.appendChild(el("p", { class: "hint berr", text: "Plus de 10 Go d'originaux (" + gb(sum) + ") : utiliser la version compressée (la limite évite une facture Amazon plus élevée)." }));
    exp.appendChild(el("p", { class: "hint", text: "Sortie : 1080p avec le son. Le robot met environ autant de temps que la durée du montage." + (opt.mode === "version" ? " La nouvelle version « Edit n » apparaît sous la vidéo (encodage en cours)." : " Le nouveau projet apparaît dans le video club (« encodage en cours ») et se renomme comme les autres.") }));
    var go = el("button", { type: "button", class: "btn primary", text: opt.mode === "version" ? "Exporter comme nouvelle version" : "Exporter le montage", disabled: blocks.length ? null : true, on: { click: function () { doExport(go); } } }); exp.appendChild(go);
  }
  function doExport(btn) {
    var name = nameI.value.trim() || "Montage", lab0 = btn.textContent; btn.disabled = true; btn.textContent = "Envoi au robot…";
    var ups = sources().filter(function (f) { return f.local && f.sending && !f.mkey; }); // vidéo de l'ordinateur pas encore envoyée : on attend la fin de l'envoi
    if (ups.length) {
      var wi = setInterval(function () { btn.textContent = "Envoi de la vidéo… " + Math.floor(Math.min.apply(null, ups.map(function (f) { return f.up || 0; })) * 100) + " %"; }, 400);
      Promise.all(ups.map(function (f) { return f.sending; })).then(function () { clearInterval(wi); btn.textContent = "Envoi au robot…"; doExport2(btn, name, lab0); }, function (e) { clearInterval(wi); btn.disabled = false; btn.textContent = lab0; alert("Vidéo pas envoyée : " + e.message); });
      return;
    }
    doExport2(btn, name, lab0);
  }
  function doExport2(btn, name, lab0) {
    var q = quality, id = encId(), by = user && user.login || "", parts = blocks.map(function (b) { var p = withCrop({ s: r3(b.s), d: r3(b.d) }, b); if (q === "original") p.key = b.f.mkey; else p.src = b.f.full; return p; });
    var fail = function (e) { btn.disabled = false; btn.textContent = lab0; alert("Pas envoyé : " + e.message); };
    if (opt.mode === "version") { // nouvelle version de la même vidéo : le robot ne refait que le fichier (pas d'extrait ni de vignette), la demande est suivie dans la fiche
      var reqV = encFile("film", [{ id: id, kind: "edit", quality: q, web: true, parts: parts }]);
      commit([reqV], "Edit : export (admin, " + by + ")").then(function () {
        ov.remove(); window.removeEventListener("keydown", onKey, true);
        if (opt.onVersion) opt.onVersion({ id: "v" + id, name: name, parts: blocks.map(function (b) { return { s: r3(b.s), d: r3(b.d) }; }), quality: q, enc: { path: reqV.path, id: id }, at: new Date().toISOString(), by: by });
      }, fail);
      return;
    }
    var f0 = blocks[0].f, req = encFile("film", [{ id: id, kind: "edit", quality: q, parts: parts }]);
    var item = { key: "e" + id, kind: "video", title: name, dir: f0.dir || "", prod: f0.prod || "", dops: (f0.dops || []).slice(), types: (f0.types || []).slice(), cats: [], src: "montage", at: new Date().toISOString(), by: by,
      enc: { path: req.path, id: id }, montage: { from: sources().map(function (f) { return f.key; }), quality: q, parts: blocks.map(function (b) { return { from: b.f.key, s: r3(b.s), d: r3(b.d) }; }) } };
    if (f0.client) item.client = f0.client;
    commit([req, { path: BIB_LIB, edit: function (t) { var L = t ? JSON.parse(t) : { items: [] }; L.items = (L.items || []).filter(function (x) { return x.key !== item.key; }); L.items.push(item); return json(L); } }], "Montage : export (admin, " + by + ")")
      .then(function () { ov.remove(); window.removeEventListener("keydown", onKey, true); if (opt.onCreated) opt.onCreated(item); alert("Montage « " + name + " » envoyé au robot. Il apparaîtra dans le video club (⟳ encodage en cours) dans quelques minutes."); }, fail);
  }
  // ---------- clavier ----------
  // Entrée / sortie du bloc à l'image affichée (touches I / O, et boutons « In » / « Out » du téléphone, Gus 07/12).
  function setInOut(k) {
    if (loaded !== src.full || (EX && sel < 0 && room() < MIND)) return; var t = sn(vid.currentTime), a = act(), end = a.s + a.d; if (sel >= 0) snap();
    if (/i/i.test(k)) { a.s = r3(clamp(t, 0, src.dur - MIND)); a.d = r3(Math.max(MIND, (t > end - MIND ? Math.min(src.dur, t + 1) : end) - a.s)); }
    else { var e1 = Math.min(src.dur, t + FR); a.d = r3(Math.max(MIND, e1 - a.s)); if (e1 < a.s + MIND) { a.s = r3(Math.max(0, e1 - MIND)); a.d = MIND; } } // sortie : l'image sous le curseur est comprise (le bloc va jusqu'au trait de l'image d'après, comme dans un logiciel de montage)
    if (a.d > room()) { var rm = r3(Math.max(MIND, room())); if (/o/i.test(k)) a.s = r3(Math.max(0, a.s + a.d - rm)); a.d = rm; } // sortie au-delà de la durée permise : c'est l'ENTRÉE qui avance, la sortie reste sur l'image voulue (Gus 02/12)
    drawBar();
  }
  function onKey(e) {
    if (!ov.isConnected) { window.removeEventListener("keydown", onKey, true); return; }
    var k = e.key;
    if (e.target && e.target.matches && e.target.matches("input:not([type=radio]):not([type=checkbox]), textarea") && !box.contains(e.target) && !e.target.closest(".bmodal")) e.target.blur(); // champ de recherche du dessous (pas ceux des autres fenêtres)
    if (e.target && e.target.closest && e.target.closest(".bmodal") && !box.contains(e.target) && e.target.matches("input:not([type=radio]):not([type=checkbox]), textarea")) return; // champ d'une autre fenêtre : on laisse taper
    if (e.target && e.target.matches && e.target.matches("input:not([type=radio]):not([type=checkbox]), textarea") && box.contains(e.target)) { if (k === "Enter" || k === "Escape") { e.stopImmediatePropagation(); e.target.blur(); } else e.stopImmediatePropagation(); return; }
    if ((e.ctrlKey || e.metaKey) && /^[zZyY]$/.test(k)) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); if (/^[yY]$/.test(k) || e.shiftKey) redo(); else undo(); return; } // annuler / rétablir ici (et pas dans la fenêtre du dessous)
    if (/^[zZjJ]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); if (!e.repeat) revGo(); return; }
    if (/^[eE]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); if (e.repeat) return; fwdGo(); return; }
    if (/^[kK]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); pause(); return; }
    if (/^[lL]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); setSpd(0); if (!playing || revOn) { if (mode === "seq") playSeq(); else playSrc(); } return; }
    if (k === "Escape") { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); close(); return; }
    if (k === " ") { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); if (revOn) { pause(); return; } if (playing) pause(); else if (mode === "seq") playSeq(); else playSrc(); return; }
    if (k === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); if (!e.repeat) addBlock(); return; }
    if ((k === "Delete" || k === "Backspace") && sel >= 0) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); removeAt(sel); return; }
    if (/^[cC]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); splitHere(); return; }
    if (/^[iIoO]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); setInOut(k); return; }
    if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); stepF(k === "ArrowLeft" ? -1 : 1, e.shiftKey); }
  }
  window.addEventListener("keydown", onKey, true);
  function close() { pause(); window.removeEventListener("keydown", onKey, true); ov.remove(); if (opt.onClose) { var f = opt.onClose; opt.onClose = null; f(); } }
  ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
  box.addEventListener("click", function (e) { // clic dans le vide de la fenêtre : le bloc choisi est désélectionné
    if (sel < 0 || e.target.closest("button, input, select, label, .hb, .hdtrack, .hdh, .hphone, video, canvas, .tlnav, .hbwrap, .hmphone")) return; selectBlock(-1);
  });
  // ---------- assemblage de la fenêtre ----------
  // Image par image : boutons ◀| et |▶ de chaque côté de la lecture (comme les flèches ← →).
  function iconBtn(path, title, fn) { var b = el("button", { type: "button", class: "btn ghost hicon", title: title, on: { click: fn } }); b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="' + path + '"/></svg>'; return b; }
  function revGo() { startRev(revOn ? Math.min(3, lvl + 1) : 1); } // Z / J : à l'envers, appuis répétés = plus vite
  function fwdGo() { if (playing && !revOn) setSpd(Math.min(3, lvl + 1)); else { stopRev(); setSpd(0); if (mode === "seq") playSeq(); else playSrc(); setSpd(1); } } // E : avant, idem
  // Pas à pas (flèches, boutons) : sur la frise du BAS (montage) il suit le montage, d'un bloc à l'autre ; sur la frise du haut il suit la vidéo source (Gus 30/11).
  // Toujours un quart d'image après l'image visée (jamais pile sur la limite : le navigateur afficherait parfois l'image d'avant = la même image deux fois), puis garde-fou :
  // si l'image affichée n'a pas changé (cadence mal estimée), on saute un peu plus loin.
  function curIdx() { var b = blocks[cur], n = Math.max(1, Math.round(b.d / FR)), t = shownT >= 0 && loaded === b.f.full ? shownT : vid.currentTime; return clamp(Math.round((t - b.s) / FR), 0, n - 1); }
  function guardDup(from, dir, retry) {
    vid.addEventListener("seeked", function w() { vid.removeEventListener("seeked", w);
      setTimeout(function () { if (vid.paused && !playing && shownT >= 0 && Math.abs(shownT - from) < FR * .3) try { vid.currentTime = retry; } catch (e) {} }, 120); });
  }
  function stepSeq(dir, big) {
    var b = blocks[cur]; if (!b) return;
    if (big) { seekSeq(clamp(before(cur) + curIdx() * FR + dir, 0, Math.max(0, total() - .001))); return; }
    var n = Math.max(1, Math.round(b.d / FR)), nk = curIdx() + dir, from = shownT;
    if (nk >= n) { if (cur + 1 >= blocks.length) return; cur++; b = blocks[cur]; nk = 0; from = -9; }
    else if (nk < 0) { if (cur === 0) return; cur--; b = blocks[cur]; nk = Math.max(1, Math.round(b.d / FR)) - 1; from = -9; }
    var t = b.s + nk * FR; load(b.f, t, false); if (from > -9 && loaded === b.f.full) guardDup(from, dir, from + (dir > 0 ? 1.3 : -.35) * FR); drawCursor();
  }
  function stepF(dir, big) {
    pause(); if (mode === "seq" && blocks.length) { stepSeq(dir, big); return; }
    mode = "src"; if (loaded !== src.full) return;
    var from = shownT >= 0 ? shownT : vid.currentTime; vid.currentTime = clamp(sn(vid.currentTime + dir * (big ? 1 : FR)) + FR * .25, 0, src.dur - .04);
    if (!big) guardDup(from, dir, from + (dir > 0 ? 1.3 : -.35) * FR);
  }
  var hctlEl = null, rcSlot = el("div", { class: "hslot" });
  // Accueil : pas d'en-tête, seulement « Fermer » en haut à droite (↶ ↷ avec les boutons de lecture) ; autres montages : en-tête avec le nom.
  var closeB = el("button", { type: "button", class: "btn ghost hmclose", text: "Fermer", on: { click: close } });
  box.appendChild(closeB); // pas d'en-tête : « Fermer » en haut à droite, le nom du montage en haut de la colonne de droite
  box.appendChild(el("div", { class: "hmain" + (PH ? " hmhome" : "") }, [el("div", { class: "hvid" + (PH ? " hvhome" : "") }, [el("div", { class: "hvrow" }, [PH ? phoneCv : "", el("div", { class: "hvw" }, [vid, frz, pband])]), (hctlEl = el("div", { class: "hctl" }, [
    iconBtn("M5 5h2v14H5zM20 5v14L9 12z", "Image précédente (←)", function () { stepF(-1); }),
    el("button", { type: "button", class: "btn ghost hplay", text: "▶ / ❚❚", title: "Lire la vidéo source (espace)", on: { click: function () { if (revOn || (playing && mode === "src")) pause(); else playSrc(); } } }), // à l'envers = en lecture : ce bouton met en pause (Gus 08/12)
    iconBtn("M17 5h2v14h-2zM4 5v14l11-7z", "Image suivante (→)", function () { stepF(1); }),
    iconBtn("M11 6v12L2 12zM22 6v12l-9-6z", "À l'envers (Z ou J) : appuis répétés = plus vite", revGo),
    iconBtn("M13 6v12l9-6zM2 6v12l9-6z", "En avant plus vite (E) : appuis répétés = plus vite", fwdGo),
    el("button", { type: "button", class: "btn ghost", text: "▶ Montage", title: "Lire le montage, blocs bout à bout", on: { click: function () { if (revOn || (playing && mode === "seq")) pause(); else { loopI = -1; playSeq(0); } } } }),
    el("button", { type: "button", class: "btn ghost hio", text: "In", title: "Début du bloc ici (I)", on: { click: function () { setInOut("i"); } } }),
    el("button", { type: "button", class: "btn ghost hio", text: "Out", title: "Fin du bloc ici (O)", on: { click: function () { setInOut("o"); } } }),
    el("button", { type: "button", class: "btn ghost", text: "✂", title: "Couper le bloc ici (C)", on: { click: splitHere } }), undoB, redoB]))]), el("div", { class: "hrcol" }, [exp, rcSlot])]));
  box.appendChild(det); box.appendChild(el("span", { class: "label hmlab", text: "Montage · glisse un bloc pour changer l'ordre, clique-glisse sur la règle pour balader la lecture" })); box.appendChild(wrap); box.appendChild(info);
  ov.appendChild(box); document.body.appendChild(ov);
  // Téléphone en paysage : boutons de lecture et « Nouvelle sélection » à droite (colonne des réglages), l'image à gauche, les frises dessous.
  if (window.matchMedia) {
    var lq = matchMedia("(orientation: landscape) and (max-height: 560px)"), hv = box.querySelector(".hvid");
    var place = function () {
      if (lq.matches) { rcSlot.appendChild(hctlEl); rcSlot.appendChild(srcTabs); }
      else { hv.appendChild(hctlEl); det.insertBefore(srcTabs, det.firstChild); }
    };
    place(); if (lq.addEventListener) lq.addEventListener("change", place); else if (lq.addListener) lq.addListener(place);
  }
  undoBtns(); drawZoom(); applyZoom(); drawBar(); load(src, act().s, false); tick();
}
