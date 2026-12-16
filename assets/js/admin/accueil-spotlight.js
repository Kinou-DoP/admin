// Pages du site : accueil (home.json) et spotlight
// (Portée globale partagée avec les autres fichiers de assets/js/ ; ordre de chargement : voir index.html.)

  // ---------- Accueil (data/home.json) ----------
  // Les 10 premiers films d'une bande Slate ; les chefs op crédités sont reliés à leur page par leur nom.
  // overrides (par id Slate) : textes et chefs op corrigés, réappliqués quand on rafraîchit la bande.
  var home = null;
  function importReel(link) {
    link = shortLink(link);
    return siteGet(SITE + "/api/reel?link=" + encodeURIComponent(link.trim()), "lecture de la bande impossible").catch(orRobot("reel", link.trim()));
  }
  function dpOf(name) {
    var k = slugify(name), e = index.dps.filter(function (d) { return slugify(d.name) === k; })[0];
    return e ? { name: e.name, slug: e.slug } : { name: name, slug: "" };
  }
  // Film du video club → film de spotlight / fiction (même forme que ce qu'écrivait le robot depuis la bande Slate).
  function pageFilm(f) {
    var o = { slate: f.slate || f.key, title: f.title || "" }, sub = [f.dir, f.prod].filter(Boolean).join("\n");
    if (sub) o.sub = sub; if (f.video) o.video = f.video; if (f.full) o.full = f.full; if (f.img) o.img = f.img;
    o.cats = (f.types || []).slice(); o.artists = (f.dops || []).slice();
    if (f.images && f.images.length && !f.video && !f.full) o.images = f.images.slice();
    return o;
  }
  // Film du video club ajouté à spotlight / fiction : film de page (pageFilm) + ce que la page range à part, dans `overrides` (Gus 16/12 : crédits et prix des films importés n'arrivaient pas) :
  // prix du film (info.awards, lignes du video club) et, pour la fiction, le genre déduit des types (Short film → SHORT FILM…).
  function ficGenreOf(types) {
    var t = (types || []).map(function (x) { return String(x).toLowerCase(); }).join(" | ");
    return /short|court/.test(t) ? "SHORT FILM" : /series|série|serie/.test(t) ? "SERIES" : /documentary|documentaire/.test(t) ? "DOCUMENTARY" : /feature|long m/.test(t) ? "FEATURE FILM" : "";
  }
  function pageFilmAdd(f, ov, withGenre) {
    var o = pageFilm(f), id = String(o.slate), x = ov[id] || {}, aw = Array.isArray(f.awards) ? f.awards.join("\n") : String(f.awards || "").trim();
    if (aw && !(x.info && x.info.awards)) x.info = Object.assign({}, x.info, { awards: aw });
    if (withGenre && !x.genre) { var g = ficGenreOf(f.types); if (g) x.genre = g; }
    if (Object.keys(x).length) ov[id] = x;
    return o;
  }
  function pageSel(title, list, set, publishFn, renderFn, top) { // « Modifier la sélection » d'une page à liste unique (Gus 26/11)
    selEditor(null, { title: title, tab: title.toUpperCase(), items: list, top: !!top, apply: function (ids, film) {
      set(ids.map(function (id) { var o = list.filter(function (x) { return x.slate === id; })[0]; return o || film(id); }));
      dirty = true; renderFn(); publishFn();
    } });
  }
  function slideOf(f) {
    var src = { film: f.film, song: f.song, legend: f.legend, dps: f.artists.map(dpOf) };
    var sl = { slate: f.slate, video: f.video, img: f.img, src: src };
    // Film complet (lecteur de l'accueil) ; s'il manque à la lecture de la bande, on garde celui déjà enregistré.
    var prev = (home.slides || []).filter(function (x) { return x.slate === f.slate; })[0];
    if (f.full) sl.full = f.full; else if (prev && prev.full) sl.full = prev.full;
    var o = home.overrides[f.slate] || {};
    ["film", "song", "legend", "dps", "zoom", "zoomPos", "phoneX", "phoneZoom", "start", "parts", "exp", "expReq", "hist", "stills", "stillsLink", "extras"].forEach(function (k) { sl[k] = o[k] !== undefined ? o[k] : src[k]; });
    if (o.legend !== undefined) sl.legendOwn = true; // légende écrite à la main sur l'accueil : gardée (sinon le site prend les crédits du film sur les fiches / le video club)
    return sl;
  }
  function showHome() {
    bar.hidden = true; editing = false; view.textContent = "";
    view.appendChild(el("p", { class: "status", text: "Chargement…" }));
    Promise.all([index ? index : loadIndex(), readFile("data/home.json")]).then(function (r) {
      home = r[1] || { duration: 7000, slides: [] };
      home.overrides = home.overrides || {}; dirty = false; histReset();
      renderHome();
    }).catch(function (e) { view.textContent = ""; view.appendChild(el("p", { class: "status err", text: e.message })); });
  }
  function renderHome() {
    view.textContent = ""; editing = true; pagePublish = publishHome;
    histInit({ get: function () { return { data: home }; }, set: function (h) { home = JSON.parse(h.data); renderHome(); } });
    view.appendChild(el("h1", { text: "Page d'accueil" }));
    // Films retirés parce que la page d'un chef op a été supprimée (fiche-corbeille.js) : il manque un film sur l'accueil.
    if ((home.gone || []).length) {
      var gl = home.gone, okB = el("button", { type: "button", class: "btn ghost", text: "C'est noté" });
      okB.addEventListener("click", function () {
        okB.disabled = true;
        commit([{ path: "data/home.json", edit: function (t) { if (!t) return null; var h = JSON.parse(t); if (!h.gone) return null; delete h.gone; return json(h); } }], "Accueil : avertissement lu (admin, " + user.login + ")")
          .then(function () { delete home.gone; renderHome(); }, function (e) { okB.disabled = false; alert("Pas enregistré : " + e.message); });
      });
      view.appendChild(el("div", { class: "homegone" }, [el("b", { text: "⚠ " + gl.length + " film" + (gl.length > 1 ? "s" : "") + " retiré" + (gl.length > 1 ? "s" : "") + " de l'accueil" }),
        el("p", { class: "hint", text: gl.map(function (g) { return (g.film || "film") + " (page de " + g.dp + " supprimée)"; }).join(" · ") + ". L'accueil a maintenant " + (home.slides || []).length + " film" + ((home.slides || []).length > 1 ? "s" : "") + " : ajoute-en un autre dans « Modifier la sélection », ou restaure la page (corbeille de la liste des chefs op)." }), okB]));
    }
    view.appendChild(el("button", { type: "button", class: "btn primary selbtn", text: "Modifier la sélection", on: { click: function () {
      pageSel("Accueil", (home.slides || []).map(function (sl) { return Object.assign({ title: sl.film }, sl); }), function (l) {
        home.slides = l.map(function (x) {
          // Une slide déjà sur l'accueil a `src` = objet ; un film du video club a `src` = texte (« upload », « slate »…) : c'est un film neuf (Gus 16/12 : « Boss » était recopié tel quel, sans chef op ni crédits).
          if (x.src && typeof x.src === "object") { var y = Object.assign({}, x); delete y.title; delete y.cat; return y; }
          var id = x.slate || x.key; // import sans Slate (« e… », « i… ») : sa clé du video club sert d'identifiant
          var dps = (x.dops || []).map(dpOf), lg = [x.dir, x.prod].filter(Boolean).join("\n"), src = { film: x.title || "", song: "", legend: lg, dps: dps };
          var sl = { slate: id, video: x.snipVideo || x.video, img: x.img, src: src, film: src.film, song: "", legend: lg, dps: dps }; if (x.full) sl.full = x.full; return sl;
        });
        delete home.reel;
      }, publishHome, renderHome);
    } } }));
    var input = el("input", { type: "url", class: "nodirty", placeholder: "Lien de la bande Slate (kinou.slateapp.com/… ou shots.re/…)", value: home.reel || "" });
    var imp = el("button", { class: "btn primary", text: home.reel ? "Rafraîchir" : "Importer" }), st = el("p", { class: "hint" });
    function load() {
      if (!input.value.trim()) return;
      imp.disabled = true; st.textContent = "Lecture de la bande" + slateWait("…");
      importReel(input.value).then(function (d) {
        st.textContent = "Lecture des liens ajoutés sous les films" + slateWait("…");
        return relinkAll(Object.keys(home.overrides).map(function (k) { return home.overrides[k]; })).then(function (rl) { return [d, rl]; });
      }).then(function (r) {
        var d = r[0];
        home.reel = d.link; home.slides = d.films.map(slideOf);
        var lost = []; home.slides.forEach(function (sl) { sl.dps.forEach(function (x) { if (!x.slug) lost.push(x.name); }); });
        dirty = true; renderHome(); histCommit();
        status(d.films.length + " films importés." + relinkMsg(r[1]) + (lost.length ? " Pas de page pour : " + lost.join(", ") + " (nom sans lien)." : "") + " Publiez pour mettre l'accueil à jour.", "warn");
      }, function (e) { imp.disabled = false; st.textContent = e.message; });
    }
    imp.addEventListener("click", load);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") load(); });
    input.addEventListener("input", function () { imp.textContent = input.value.trim() === home.reel ? "Rafraîchir" : "Importer"; });
    // Bande Slate (import / « Rafraîchir ») retirée de l'accueil (Gus 16/12) : on ne s'en sert plus, la sélection se fait avec « Modifier la sélection ».
    var sec = el("section", {}, [el("h2", { text: "Films de l'accueil" })]), grid = el("div", { class: "films" });
    if (!home.slides.length) sec.appendChild(el("p", { class: "empty", text: "Ajoute des films avec « Modifier la sélection »." }));
    home.slides.forEach(function (sl) { grid.appendChild(slideCard(sl)); });
    sec.appendChild(grid); view.appendChild(sec);
    bar.hidden = false; seeLink.href = SITE_VIEW + "/"; seeLink.hidden = false;
    if (dirty) touch(); else status(flash || "", flash ? "ok" : ""); flash = "";
  }
  // ---------- Export de l'extrait de l'accueil (Gus 27/11) ----------
  // Le montage est coupé par le robot (job « home » de tools/encodage.mjs) en UN petit fichier (1080p, sans son, à l'image près) que le site lit tel quel : fluide même en connexion faible.
  // sl.exp = { v: adresse du fichier, k: clé du montage exporté, at, mo } ; sl.expReq = demande en cours { path, k, at } (ou { err }) ; sl.hist = anciens montages (les 15 derniers).
  var slideCards = {}, expTimers = {};
  function expKey(parts) { return parts.map(function (p) { return Math.round(p.s * 1000) + "-" + Math.round(p.d * 1000) + (p.c && p.c.z > 1 ? "c" + [p.c.z, p.c.x, p.c.y].map(function (v) { return Math.round(v * 10); }).join(".") : ""); }).join("_"); } // c = recadrage du bloc (montage, 30/11)
  function partsOf(sl, D) { return sl.parts && (sl.parts.length > 1 || (sl.parts[0] && sl.parts[0].c)) ? sl.parts : [{ s: sl.start || 0, d: D }]; }
  function expState(sl, D) { // « ok » : le site lit le fichier exporté ; « old » : montage changé depuis ; « wait » : en cours ; « err » ; « none » : jamais exporté ; « » : pas de film complet
    if (sl.expReq && sl.expReq.err) return "err"; if (sl.expReq) return "wait"; if (!sl.full || sl.start === undefined) return "";
    return sl.exp && sl.exp.k === expKey(partsOf(sl, D)) ? "ok" : sl.exp ? "old" : "none";
  }
  function refreshCard(sl) { var c = slideCards[sl.slate]; if (c && c.isConnected) c.replaceWith(slideCard(sl)); }
  function watchExport(sl, setO, D) { // attend la réponse du robot (relue toutes les 8 s, 15 min au plus)
    if (!sl.expReq || sl.expReq.err || expTimers[sl.slate]) return; var t0 = Date.now(), path = sl.expReq.path, k = sl.expReq.k;
    (function poll() {
      readFile(path).then(function (d) {
        var j = d && d.doneAt && (d.jobs || [])[0];
        if (j && j.answer && j.answer.video) { setO("exp", { v: j.answer.video, k: k, at: new Date().toISOString(), mo: j.answer.mo }); setO("expReq", undefined); delete expTimers[sl.slate]; touch(); refreshCard(sl); return; }
        if (j && j.error) { setO("expReq", { path: path, k: k, err: String(j.error).slice(0, 160) }); delete expTimers[sl.slate]; touch(); refreshCard(sl); return; }
        if (Date.now() - t0 > 900000) { delete expTimers[sl.slate]; return; }
        expTimers[sl.slate] = setTimeout(poll, 8000);
      }).catch(function () { expTimers[sl.slate] = setTimeout(poll, 12000); });
    })();
    expTimers[sl.slate] = expTimers[sl.slate] || 1;
  }
  function requestExport(sl, setO, D) {
    var parts = partsOf(sl, D).map(function (p) { var o = { s: p.s, d: p.d }; if (p.c && p.c.z > 1) o.c = p.c; return o; }), id = encId(), req = encFile("rapide", [{ id: id, kind: "home", src: sl.full, parts: parts }]);
    return commit([req], "Accueil : export de l'extrait (admin, " + (user && user.login || "") + ")").then(function () {
      setO("expReq", { path: req.path, k: expKey(parts), at: new Date().toISOString() }); touch(); delete expTimers[sl.slate]; watchExport(sl, setO, D);
    });
  }
  function pushHist(sl, setO, D) { // le montage actuel part dans l'historique avant d'être remplacé
    if (!sl.full || sl.start === undefined) return;
    var parts = partsOf(sl, D).map(function (p) { return { s: p.s, d: p.d, x: p.x !== undefined ? p.x : (sl.phoneX === undefined ? 50 : sl.phoneX) }; });
    var h = { at: new Date().toISOString(), by: user && user.login || "", parts: parts, zoom: sl.zoom, phoneZoom: sl.phoneZoom, zoomPos: sl.zoomPos };
    if (sl.exp && sl.exp.k === expKey(parts)) h.exp = { v: sl.exp.v, k: sl.exp.k };
    Object.keys(h).forEach(function (k) { if (h[k] === undefined) delete h[k]; });
    var l = (sl.hist || []).filter(function (x) { return JSON.stringify([x.parts, x.zoom, x.phoneZoom, x.zoomPos]) !== JSON.stringify([h.parts, h.zoom, h.phoneZoom, h.zoomPos]); });
    l.unshift(h); setO("hist", l.slice(0, 15));
  }
  // Montage de l'extrait de l'accueil (Gus 27/11) : fenêtre `montageWin` en mode « home » ; ouverte directement par « Éditer la vidéo » (le recadrage et le cadrage
  // téléphone se règlent dedans). done() : à la fermeture (enregistré ou non) ; before() : juste avant l'ouverture.
  function homeMontage(sl, setO, D, done, before) {
    var tv = el("video", { preload: "metadata", muted: true });
    tv.addEventListener("loadedmetadata", function () {
      var dur = tv.duration || 0; tv.removeAttribute("src"); if (!dur) { alert("Durée de la vidéo illisible."); done(); return; }
      if (before) before();
      var parts0 = sl.parts && sl.parts.length ? sl.parts : [{ s: Math.min(sl.start || 0, Math.max(0, dur - D)), d: Math.min(D, dur), x: sl.phoneX }];
      montageWin([{ key: "home" + sl.slate, title: sl.film || "Film", full: sl.full, dur: dur }], { mode: "home", exact: D, parts: parts0, phoneX: sl.phoneX, zoom: sl.zoom, phoneZoom: sl.phoneZoom, zoomPos: sl.zoomPos, name: sl.film, onClose: done, hist: sl.hist, exported: sl.exp && sl.exp.k,
        onSave: function (parts, zz, doExport) {
          var nk = expKey(parts), changed = nk !== expKey(partsOf(sl, D)) || (zz && (Math.round((zz.zoom > 1 ? zz.zoom : 1) * 100) !== Math.round((sl.zoom > 1 ? sl.zoom : 1) * 100) || (zz.phoneZoom === undefined) !== (sl.phoneZoom === undefined)));
          if (changed) pushHist(sl, setO, D);
          if (zz) { setO("zoom", zz.zoom > 1 ? Math.round(zz.zoom * 100) / 100 : undefined); setO("phoneZoom", zz.phoneZoom === undefined ? undefined : Math.round(zz.phoneZoom * 100) / 100);
            if (zz.zoomPos) setO("zoomPos", zz.zoomPos[0] === 50 && zz.zoomPos[1] === 50 ? undefined : zz.zoomPos[0] + "% " + zz.zoomPos[1] + "%"); }
          setO("parts", parts.length > 1 || parts[0].c ? parts : undefined); setO("start", parts[0].s); if (parts.length === 1) setO("phoneX", parts[0].x === 50 ? undefined : parts[0].x); touch();
          if (doExport) requestExport(sl, setO, D).then(function () { refreshCard(sl); }, function (e) { alert("Export pas envoyé : " + e.message); }); } });
    });
    tv.addEventListener("error", function () { alert("La vidéo ne se lit pas : montage impossible."); done(); });
    tv.src = sl.full;
  }
  function fmtT(x) { var m = Math.floor(x / 60), s = (x - m * 60).toFixed(1); return m + ":" + (s < 10 ? "0" : "") + s.replace(".", ","); }

  function slideCard(sl) {
    var card = el("div", { class: "film" }), thumb = el("div", { class: "thumb" });
    if (sl.img) thumb.style.backgroundImage = 'url("' + sl.img + '")';
    var editable = !!sl.src; // anciennes slides (saisies à la main) : lecture seule
    function setO(k, v) {
      var o = home.overrides[sl.slate] || {};
      sl[k] = v;
      if (JSON.stringify(v) === JSON.stringify(sl.src[k])) delete o[k]; else o[k] = v;
      if (Object.keys(o).length) home.overrides[sl.slate] = o; else delete home.overrides[sl.slate];
      if (k === "legend") { if (o.legend !== undefined) sl.legendOwn = true; else delete sl.legendOwn; } // légende écrite à la main : le site ne la remplace plus par les crédits de la fiche
      reset.hidden = !home.overrides[sl.slate];
    }
    var film = el("input", { type: "text", value: sl.film || "", placeholder: "Titre" });
    var song = el("input", { type: "text", class: "song", value: sl.song || "", placeholder: "Sous-titre (morceau, campagne…)" });
    var legend = el("textarea", { rows: 2, placeholder: "Réalisateur\nProduction" }); legend.value = sl.legend || "";
    var dps = el("div", { class: "dpsel" });
    var reset = el("button", { text: "Rétablir" });
    function drawDps() {
      dps.textContent = "";
      (sl.dps || [{ name: sl.dp, slug: sl.slug }]).forEach(function (d, k) {
        var sel = el("select", { disabled: !editable });
        sel.appendChild(el("option", { value: "", text: d.slug ? "— sans lien —" : d.name + " (pas de page)" }));
        index.dps.forEach(function (e) { var o = el("option", { value: e.slug, text: e.name }); if (e.slug === d.slug) o.selected = true; sel.appendChild(o); });
        if (!d.slug) sel.value = "";
        sel.addEventListener("change", function () {
          var list = sl.dps.slice(), e = index.dps.filter(function (x) { return x.slug === sel.value; })[0];
          list[k] = e ? { name: e.name, slug: e.slug } : { name: (sl.src.dps[k] || d).name, slug: "" };
          setO("dps", list); drawDps();
        });
        dps.appendChild(sel);
      });
    }
    drawDps();
    [film, song, legend].forEach(function (f) { f.disabled = !editable; });
    film.addEventListener("input", function () { setO("film", film.value); });
    song.addEventListener("input", function () { setO("song", song.value); });
    legend.addEventListener("input", function () { setO("legend", legend.value); });
    reset.hidden = !home.overrides[sl.slate];
    reset.addEventListener("click", function () {
      delete home.overrides[sl.slate];
      ["film", "song", "legend", "dps", "zoom", "zoomPos", "phoneX", "phoneZoom", "start", "parts", "exp", "expReq", "hist", "stills", "stillsLink", "extras"].forEach(function (k) { sl[k] = sl.src[k]; }); delete sl.legendOwn;
      card.replaceWith(slideCard(sl)); touch();
    });
    card.appendChild(thumb);
    // Ce qui est lu sur l'accueil : le passage HD choisi (film complet, à partir de « start »), sinon l'extrait Slate.
    var D = (home.duration || 7000) / 1000;
    function media() { return sl.full && sl.start !== undefined ? { src: sl.full, start: sl.start, end: sl.start + D, parts: sl.parts && sl.parts.length > 1 ? sl.parts : undefined } : sl.video; }
    if (editable) {
      // Aperçu au survol : ce qui sera lu sur l'accueil (passage HD ou extrait Slate, recadré).
      var hv = null;
      var hstop = function () { if (hv) { hv.remove(); hv = null; } };
      thumb.addEventListener("mouseenter", function () {
        var m = media(); if (hv || !m) return;
        if (zoomStopOther && zoomStopOther !== hstop) zoomStopOther();
        zoomStopOther = hstop;
        hv = mkVid(m, sl.img);
        if (sl.zoom > 1) { hv.style.transform = "scale(" + sl.zoom + ")"; hv.style.transformOrigin = sl.zoomPos || "50% 50%"; }
        thumb.appendChild(hv);
      });
      thumb.addEventListener("mouseleave", hstop);
      var sum = [sl.start !== undefined ? "Extrait HD " + fmtT(sl.start) + " → " + fmtT(sl.start + D) : "Extrait video club"];
      if (sl.zoom > 1) sum.push("recadrage " + Math.round(sl.zoom * 100) + " %");
      if (sl.phoneX !== undefined) sum.push("cadrage téléphone");
      var edit = el("button", { type: "button", class: "btn", text: "Éditer la vidéo" });
      edit.addEventListener("click", function () { hstop(); var again = function () { card.replaceWith(slideCard(sl)); }; if (sl.full) homeMontage(sl, setO, D, again); else alert("Le film complet est en cours de récupération (environ une minute après la publication). Réessaie dans un instant, après avoir rechargé la page."); }); // film complet connu : on arrive directement dans le montage
      var xs = expState(sl, D), xt = { ok: "Export prêt : le site lit un petit fichier, fluide", old: "Montage modifié depuis l'export : le site lit encore le film complet. Exporte à nouveau", wait: "Export en cours (le robot travaille, ~1 minute)…", err: "Export en échec : " + (sl.expReq && sl.expReq.err || ""), none: "Pas encore exporté : le site lit le film complet (peut saccader en connexion faible)" }[xs];
      if (xs) thumb.appendChild(el("span", { class: "snipmark" + ({ ok: " on", old: " old", wait: " wait", err: " err" }[xs] || ""), title: xt })); // même pastille que sur les fiches des chefs op
      card.appendChild(el("div", { class: "vsum" }, [edit, el("span", { class: "zval", text: sum.join(" · ") })]));
      if (sl.expReq && !sl.expReq.err) watchExport(sl, setO, D);
    }
    slideCards[sl.slate] = card;
    card.appendChild(film); card.appendChild(song); card.appendChild(legend); card.appendChild(dps);
    if (editable) card.appendChild(el("div", { class: "acts" }, [reset]));
    // Sous la vidéo dans le lecteur de l'accueil : stills et autres vidéos (sans rien ici : ceux de la fiche du chef op, s'il y en a).
    if (editable) card.appendChild(extrasCtl(function () { return sl; }, function (list) {
      setO("extras", list.length ? list : undefined); setO("stills"); setO("stillsLink");
    }, "Lien Slate de stills ou d'une vidéo, à afficher sous le film"));
    return card;
  }
  function publishHome() {
    publishBtn.disabled = true; status("Publication…");
    var out = { duration: home.duration || 7000 };
    if (home.reel) out.reel = home.reel;
    out.overrides = home.overrides;
    out.slides = home.slides;
    if (home.gone && home.gone.length) out.gone = home.gone; // avertissement pas encore lu : gardé
    commit([{ path: "data/home.json", text: json(out) }], "Mise à jour de l'accueil (admin, " + user.login + ")").then(function (ref) {
      home = out; dirty = false; histReset(); flash = "Publié. L'accueil est à jour sur le site.";
      if (needsRobot(extrasLists(out.overrides, out.slides))) afterRobot("data/home.json", ref, "home", function (d) {
        if (home !== out) return;
        fullsFrom(out, d); if (!dirty && pagePublish === publishHome) renderHome();
        status("Le robot a ajouté les films complets : le site est à jour.", "ok");
      });
      renderHome();
      refreshSite("home").catch(function () {}); // vide le cache des données du site
    }).catch(function (e) { status("Échec de la publication : " + e.message, "err"); })
      .then(function () { publishBtn.disabled = false; });
  }

  // ---------- Spotlight (data/spotlight.json) ----------
  // Une bande Slate de films de tous les chefs op. Les fonctions Netlify (figées) n'en lisent que 10 films, sans catégories :
  // c'est le robot GitHub qui lit toute la bande (films, catégories = types de contenu Slate, film complet, photos) à chaque
  // publication de spotlight.json. Ici : le lien de la bande, les onglets, et les mêmes réglages par film que sur une fiche
  // (la page réutilise filmsSection / filmCard : `state` = le spotlight, `slate` = ses films rangés par catégorie).
  var spot = null, SPOT_CATS = ["COMMERCIAL", "MUSIC VIDEO", "ART VIDEO"];
  function showSpot() {
    bar.hidden = true; editing = false; view.textContent = "";
    view.appendChild(el("p", { class: "status", text: "Chargement…" }));
    readFile("data/spotlight.json").then(function (s) {
      spot = s || { reel: "", categories: SPOT_CATS.slice(), overrides: {}, films: [] };
      spot.overrides = spot.overrides || {}; spot.categories = spot.categories || SPOT_CATS.slice();
      dirty = false; histReset(); ovBase = sharedSnap(spot.overrides); curCat = null; renderSpot();
    }).catch(function (e) { view.textContent = ""; view.appendChild(el("p", { class: "status err", text: e.message })); });
  }
  function spotSlate() {
    var cats = spot.categories.map(function (c) { return String(c).trim().toUpperCase(); }).filter(Boolean), clips = [];
    (spot.films || []).forEach(function (f, i) {
      var fc = (f.cats || []).map(function (c) { c = String(c).trim().toUpperCase(); return c === "ART FILM" ? "ART VIDEO" : c; }); // « Art Film » sur Slate = ART VIDEO (comme sur le site)
      var mine = cats.filter(function (c) { return fc.indexOf(c) > -1; });
      (mine.length ? mine : [""]).forEach(function (c, k) {
        var e = Object.assign({}, f, { cat: c }); if (!k) { e.featured = true; e.featuredOrder = i + 1; }
        clips.push(e);
      });
    });
    return { name: "Spotlight", categories: cats, clips: clips };
  }
  function renderSpot() {
    view.textContent = ""; editing = true; pagePublish = publishSpot;
    state = spot; slate = spotSlate(); isNew = false; listed = true; // filmCard et setOverride travaillent sur state.overrides
    histInit({ get: function () { return { data: spot }; }, set: function (h) { spot = JSON.parse(h.data); renderSpot(); } });
    view.appendChild(el("h1", { text: "Spotlight" }));
    view.appendChild(el("button", { type: "button", class: "btn primary selbtn", text: "Modifier la sélection", on: { click: function () {
      pageSel("Spotlight", spot.films || [], function (l) { spot.films = l.map(function (f) { return f.artists ? f : pageFilmAdd(f, spot.overrides = spot.overrides || {}, false); }); delete spot.reel; delete spot.readError; }, publishSpot, renderSpot, true); // films ajoutés en haut (Gus 26/11)
    } } }));
    view.appendChild(el("p", { class: "lead", text: "Les films de tous les chefs op, sur la page Spotlight du site : onglet ALL (tous les films, dans l'ordre de la sélection) puis un onglet par catégorie." }));
    // Bande Slate
    var input = el("input", { type: "url", class: "nodirty", placeholder: "Lien de la bande Slate (shots.re/… ou kinou.slateapp.com/…)", value: spot.reel || "https://shots.re/206850" });
    var st = el("p", { class: "hint" });
    var info = spot.readError ? "Dernière lecture impossible : " + spot.readError
      : spot.readAt ? (spot.films || []).length + " films, lus sur Slate le " + new Date(spot.readAt).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + "."
      : "Pas encore lue : cliquez sur « Relire la bande ».";
    st.textContent = info;
    var imp = el("button", { class: "btn", text: "Relire la bande" });
    imp.addEventListener("click", function () {
      var v = shortLink(input.value);
      if (!v) { st.textContent = "Collez le lien de la bande."; return; }
      spot.reel = v; imp.disabled = true;
      var before = spot.readAt || "";
      st.textContent = "Publication du lien…";
      publishSpot(true).then(function () {
        st.textContent = "Le robot GitHub lit toute la bande sur Slate (environ 1 minute)…";
        var t0 = Date.now();
        (function poll() {
          readFile("data/spotlight.json").then(function (s) {
            if (s && s.readAt && s.readAt !== before) {
              if (dirty) { st.textContent = "Bande relue : publiez vos changements puis rechargez la page pour la voir."; imp.disabled = false; return; }
              spot = s; spot.overrides = spot.overrides || {}; histReset(); ovBase = sharedSnap(spot.overrides); renderSpot();
              status(s.readError ? "Lecture impossible : " + s.readError : (s.films || []).length + " films lus sur la bande.", s.readError ? "err" : "ok");
              return;
            }
            if (Date.now() - t0 > 240000) { st.textContent = "Le robot n'a pas encore fini : rechargez la page dans quelques minutes."; imp.disabled = false; return; }
            setTimeout(poll, 10000);
          }).catch(function () { setTimeout(poll, 10000); });
        })();
      }, function (e) { st.textContent = e.message; imp.disabled = false; });
    });
    // Section « Bande Slate » (lien + « Relire la bande ») retirée (Gus 16/12) : la sélection se fait avec « Modifier la sélection ».
    // Onglets
    var catsIn = el("input", { type: "text", value: spot.categories.join(", ") });
    catsIn.addEventListener("input", function () {
      spot.categories = catsIn.value.split(",").map(function (c) { return c.trim().toUpperCase(); }).filter(Boolean);
    });
    catsIn.addEventListener("change", function () { curCat = null; slate = spotSlate(); var f = view.querySelector(".spotfilms"); if (f) f.replaceWith(spotFilms()); });
    view.appendChild(el("section", {}, [el("h2", { text: "Onglets" }), el("label", { class: "label", text: "Catégories, dans l'ordre (ALL est toujours le premier)" }), catsIn,
      el("p", { class: "hint", text: "Chaque film va dans les onglets dont le nom figure dans ses types de contenu sur Slate (ex. Commercial, Music Video, Art Video). Un film sans catégorie reconnue n'apparaît que dans ALL." })]));
    view.appendChild(spotFilms());
    bar.hidden = false;
    seeLink.href = SITE_VIEW + "/#spotlight"; seeLink.hidden = false;
    if (flash) status(flash, "ok"); else if (dirty) touch(); else status("");
    flash = "";
  }
  function spotFilms() {
    if (!(spot.films || []).length) return el("div", { class: "spotfilms" }, [el("section", {}, [el("h2", { text: "Films" }), el("p", { class: "empty", text: "Pas encore de films : ajoute-en avec « Modifier la sélection »." })])]);
    return el("div", { class: "spotfilms" }, [filmsSection()]);
  }
  // Publication : on repart du fichier en ligne (films lus par le robot entre-temps) et on n'y écrit que le lien, les onglets
  // et les corrections. justLink : publication lancée par « Relire la bande ».
  function publishSpot(justLink) {
    publishBtn.disabled = true; status("Publication…");
    return readFile("data/spotlight.json").then(function (remote) {
      var out = remote || {};
      sharedMerge(spot.overrides, out.overrides); awMerge(spot.overrides, out.overrides); // films reliés / prix changés ailleurs entre-temps
      out.reel = spot.reel; out.categories = spot.categories; out.overrides = spot.overrides;
      if (!spot.reel) { delete out.reel; delete out.readError; out.films = spot.films || []; } // sélection faite dans l'admin (sans Slate)
      // « Relire la bande » avec le même lien : sans ce changement le fichier serait identique, le commit vide
      // et le robot GitHub (lancé seulement quand data/spotlight.json change) ne relirait pas la bande.
      if (justLink === true) out.readAsk = new Date().toISOString();
      return commit([{ path: "data/spotlight.json", text: json(out) }], "Mise à jour du Spotlight (admin, " + user.login + ")").then(function (ref) { out._ref = ref; return out; });
    }).then(function (out) {
      var ref = out._ref; delete out._ref;
      out.overrides = spot.overrides; spot = out; dirty = false; histReset(); ovBase = sharedSnap(out.overrides);
      if (justLink !== true && needsRobot(extrasLists(out.overrides))) afterRobot("data/spotlight.json", ref, "spotlight", function (d) {
        if (spot !== out) return;
        fullsFrom(out, d); if (!dirty && pagePublish === publishSpot) renderSpot();
        status("Le robot a ajouté les films complets : le site est à jour.", "ok");
      });
      refreshSite("spotlight").catch(function () {});
      if (justLink !== true) { flash = spot.reel ? "Publié. Le robot relit la bande sur Slate (environ 1 minute)." : "Publié. Le site est à jour."; renderSpot(); }
      else status("Lien publié.", "ok");
    }).catch(function (e) { status("Échec de la publication : " + e.message, "err"); throw e; })
      .then(function (r) { publishBtn.disabled = false; return r; }, function (e) { publishBtn.disabled = false; throw e; });
  }
