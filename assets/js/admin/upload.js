// Envoi chez Amazon, encodage, import de bundles / stills, relier les films, réglages « extras »
// (Portée globale partagée avec les autres fichiers de assets/js/ ; ordre de chargement : voir index.html.)

  // ---------- Envoi chez Amazon et encodage (Gus 26/11) ----------
  // Envoi d'un fichier de l'ordinateur directement dans notre compartiment Amazon (dossier depot/), en morceaux de 16 Mo (3 à la
  // fois) : la fonction /api/depot du site signe les adresses d'envoi (clé de dépôt rangée dans Cloudflare, jamais ici). Coupure :
  // chaque morceau est réessayé ; page rechargée : le même fichier choisi de nouveau reprend où il en était (localStorage).
  var UP_PART = 16 * 1024 * 1024;
  function depot(body) {
    return fetch(SITE + "/api/depot", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok || d.error) throw new Error(d.error || "envoi refusé (" + r.status + ")"); return d; }, function () { throw new Error("envoi refusé (" + r.status + ")"); }); });
  }
  // Images (stills, vignettes importées ou capturées, suites d'images ; Gus 25/11) : envoyées chez Amazon (depot/<dossier>/<nom>,
  // en une fois, signé par /api/depot op « img ») au lieu du dépôt GitHub (raw.githubusercontent : cache 5 min, lent). imgPut rend tout
  // de suite l'adresse définitive sur notre CloudFront (copie locale affichée en attendant : imgLocal) ; commit() attend la fin des
  // envois en cours avant d'écrire les données qui les citent (imgWait). 3 essais, puis alerte.
  var NOUS_CDN = "https://d3toxii6rvamjf.cloudfront.net/", imgUps = [];
  function imgDir() { var a = new Uint8Array(20); crypto.getRandomValues(a); return [].map.call(a, function (x) { return "abcdefghijkmnpqrstuvwxyz23456789"[x % 32]; }).join(""); }
  // Image envoyée chez Amazon. orig (fichier de l'ordinateur, Gus 02/12) : l'original est gardé à côté de la version WebP, sous le même nom
  // + l'extension d'origine (001.jpg) ; le nom du WebP (001_o-jpg.webp) dit où est l'original, sans rien noter d'autre : la page des bandes
  // le retrouve toute seule pour les téléchargements.
  function imgPut(name, base64, preview, dir, orig) {
    var d = dir || imgDir(), ext = orig && ((/\.([a-z0-9]{2,5})$/i.exec(orig.name || "") || [])[1] || "").toLowerCase();
    if (orig && !ext) ext = /png/.test(orig.type) ? "png" : /gif/.test(orig.type) ? "gif" : /webp/.test(orig.type) ? "webp" : "jpg";
    var base = name.replace(/\.webp$/i, "");
    if (orig) name = base + "_o-" + ext + ".webp";
    var key = "depot/" + d + "/" + name, url = NOUS_CDN + key, type = /\.png$/i.test(name) ? "image/png" : /\.jpe?g$/i.test(name) ? "image/jpeg" : "image/webp";
    if (preview) imgLocal[url] = preview;
    var bin = atob(base64), bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var body = new Blob([bytes], { type: type });
    function put(k, bd, tp) {
      function once() {
        return depot({ op: "img", key: k }).then(function (r) {
          return fetch(r.url, { method: "PUT", body: bd, headers: { "Content-Type": tp, "Cache-Control": "public, max-age=31536000, immutable" } })
            .then(function (x) { if (!x.ok) throw new Error("Amazon " + x.status); });
        });
      }
      return once().catch(function () { return new Promise(function (r) { setTimeout(r, 1500); }).then(once); })
        .catch(function () { return new Promise(function (r) { setTimeout(r, 4000); }).then(once); });
    }
    var all = [put(key, body, type)];
    if (orig) all.push(put("depot/" + d + "/" + base + "." + ext, orig, orig.type || "application/octet-stream").catch(function () {})); // l'original manquant n'empêche pas l'image
    var p = track(Promise.all(all), true);
    imgUps.push(p);
    p.then(function () { imgUps = imgUps.filter(function (x) { return x !== p; }); }, function (e) { imgUps = imgUps.filter(function (x) { return x !== p; }); alert("Image pas envoyée chez Amazon (" + name + ") : " + e.message); });
    return url;
  }
  function imgWait() { return Promise.all(imgUps.map(function (p) { return p.catch(function () {}); })); }
  function upload(f, prog) {
    var sk = "kinou-up:" + f.name + ":" + f.size + ":" + f.lastModified, st = null, n = Math.max(1, Math.ceil(f.size / UP_PART)), etags = {}, urls = {}, live = {}, base = 0;
    function size(k) { return k < n ? UP_PART : f.size - (n - 1) * UP_PART; }
    function report() { var s = base; Object.keys(live).forEach(function (k) { s += live[k]; }); saves.up[sk] = Math.min(1, s / f.size); savesUI(); if (prog) prog(Math.min(1, s / f.size)); }
    try { st = JSON.parse(localStorage.getItem(sk) || "null"); } catch (e) {}
    var begin = st ? depot({ op: "list", key: st.key, uploadId: st.uploadId }).then(function (d) {
      (d.parts || []).forEach(function (p) { if (p.size === size(p.n)) { etags[p.n] = p.etag; base += p.size; } }); return st;
    }, function () { etags = {}; base = 0; return null; }) : Promise.resolve(null);
    var upEnd = function (ok) { delete saves.up[sk]; if (ok) saves.sent = 1; savesUI(); };
    saves.up[sk] = 0; savesUI();
    return track(begin.then(function (s) {
      return s || depot({ op: "start", name: f.name, size: f.size }).then(function (d) { var x = { key: d.key, uploadId: d.uploadId }; try { localStorage.setItem(sk, JSON.stringify(x)); } catch (e) {} return x; });
    }).then(function (s) {
      st = s; report();
      var todo = []; for (var k = 1; k <= n; k++) if (!etags[k]) todo.push(k);
      function url(k) { // adresses d'envoi demandées 20 par 20, au fur et à mesure
        if (urls[k]) return Promise.resolve(urls[k]);
        var ask = todo.filter(function (x) { return x >= k && !urls[x] && !etags[x]; }).slice(0, 20);
        return depot({ op: "parts", key: st.key, uploadId: st.uploadId, numbers: ask }).then(function (d) { Object.assign(urls, d.urls); return urls[k]; });
      }
      function send(k, tries) {
        return url(k).then(function (u) {
          return new Promise(function (ok, ko) {
            var x = new XMLHttpRequest(); x.open("PUT", u);
            x.upload.onprogress = function (e) { live[k] = e.loaded; report(); };
            x.onload = function () { delete live[k]; if (x.status === 200 && x.getResponseHeader("ETag")) { etags[k] = x.getResponseHeader("ETag"); base += size(k); report(); ok(); } else ko(new Error("Amazon a refusé un morceau (" + x.status + ")")); };
            x.onerror = function () { delete live[k]; report(); ko(new Error("connexion coupée")); };
            x.send(f.slice((k - 1) * UP_PART, (k - 1) * UP_PART + size(k)));
          });
        }).catch(function (e) {
          if (tries >= 6) throw e;
          if (/40[03]/.test(e.message)) delete urls[k]; // adresse expirée : une nouvelle
          return new Promise(function (r) { setTimeout(r, 2000 * (tries + 1)); }).then(function () { return send(k, tries + 1); });
        });
      }
      var i = 0;
      function worker() { if (i >= todo.length) return Promise.resolve(); var k = todo[i++]; return send(k, 0).then(worker); }
      return Promise.all([worker(), worker(), worker()]);
    }).then(function () {
      return depot({ op: "complete", key: st.key, uploadId: st.uploadId, parts: Object.keys(etags).map(function (k) { return { n: +k, etag: etags[k] }; }) });
    }).then(function (d) { try { localStorage.removeItem(sk); } catch (e) {} return d.key; }).then(function (k) { upEnd(true); return k; }, function (e) { upEnd(false); throw e; }), true);
  }
  // Demande au robot d'encodage (data/encode/<film|rapide>-….json, workflow encodage.yml) ; encWait relit le fichier jusqu'à la réponse.
  var encBusy = {}; // encodages déjà attendus dans cette page (par id)
  function encId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function encFile(kind, jobs) {
    var path = "data/encode/" + kind + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7) + ".json";
    return { path: path, text: json({ jobs: jobs, at: new Date().toISOString(), by: user && user.login || "" }) };
  }
  function encAsk(kind, jobs) {
    var f = encFile(kind, jobs);
    return commit([f], "Encodage : demande (admin, " + (user && user.login || "") + ")").then(function () { return f.path; });
  }
  function encWait(path, every, max, onPoll) { // onPoll(demande) à chaque lecture (avancement du robot)
    var t0 = Date.now();
    return new Promise(function (ok, ko) {
      (function poll() {
        setTimeout(function () {
          if (Date.now() - t0 > (max || 900000)) return ko(new Error("le robot d'encodage n'a pas répondu"));
          readFile(path).then(function (d) { if (d && d.doneAt) ok(d.jobs || []); else { if (d && onPoll) onPoll(d); poll(); } }, poll);
        }, every || 6000);
      })();
    });
  }
  function importBundle(link) {
    var id = bundleId(link);
    if (!id) return Promise.reject(new Error("Lien non reconnu : collez un lien shots.re/… ou kinou.slateapp.com/bundles/…"));
    return siteGet(SITE + "/api/bundle/" + id, "lecture du bundle impossible").catch(orRobot("bundle", /^[0-9a-f-]{36}$/.test(id) ? id : "https://shots.re/" + id));
  }
  // Demande une fois chaque vignette allégée au site : Netlify la prépare et la garde en cache,
  // le premier visiteur n'attend donc pas sa fabrication.
  function warmThumbs(clips) {
    if (siteDown) return; // Netlify hors service : rien à préparer
    var seen = {};
    (clips || []).forEach(function (c) {
      if (!c.img || seen[c.img] || !/^https:\/\/images\.slatecdn\.net\//.test(c.img)) return;
      seen[c.img] = true;
      WARM_SITES.forEach(function (site) { new Image().src = site + "/.netlify/images?url=" + encodeURIComponent(c.img) + "&w=800&q=75&fm=webp"; });
    });
  }
  // Galerie de stills d'un film : page Slate « work » lue par le site (/api/stills), URLs signées gardées telles quelles.
  // Page d'une vidéo : les fonctions Netlify sont figées (crédits épuisés) et /api/stills n'y lit que les images ;
  // on lit alors la page comme une bande (/api/reel, 1er film) : titre, extrait et vignette. Le film complet (`full`)
  // est ajouté juste après la publication par le robot GitHub (tools/fill-home.mjs).
  function importStills(link) {
    link = shortLink(link);
    function get(api) { return siteGet(SITE + api + encodeURIComponent(link.trim()), "lecture du lien impossible"); }
    return get("/api/stills?link=").catch(function (e) {
      if (e && e.down) throw e;
      return get("/api/reel?link=").then(function (d) {
        // Certaines vidéos Slate n'ont pas d'extrait (seulement le film complet) : on les garde quand même,
        // le robot GitHub ajoute leur film complet à la publication.
        var f = d.films && d.films[0];
        if (!f) throw e;
        return { link: d.link, title: f.title, full: f.full, video: f.video, img: f.img };
      }, function (e2) { throw e2 && e2.down ? e2 : e; });
    }).catch(orRobot("stills", link));
  }
  // Sous un film, dans le lecteur du site : galeries de stills et autres vidéos (liens Slate « work » ou shots.re),
  // dans l'ordre choisi ici. Une case vide en bas pour ajouter un lien de plus ; flèches pour réordonner.
  // get() -> { extras, stills, stillsLink } (ancien format : stills seuls) ; set(liste) enregistre `extras`.
  function extrasOf(o) {
    if (o.extras) return o.extras.slice();
    return o.stills ? [{ link: o.stillsLink || "", stills: o.stills }] : [];
  }
  function extraOf(d) {
    var n = d.stills ? { link: d.link, title: d.title, stills: d.stills } : { link: d.link, title: d.title, full: d.full, video: d.video, img: d.img };
    Object.keys(n).forEach(function (k) { if (n[k] === undefined || n[k] === "") delete n[k]; });
    return n;
  }
  // « Relire le bundle » / « Rafraîchir » : relit aussi sur Slate tous les liens ajoutés sous les films (stills, vidéos
  // complémentaires, extrait au survol) de ces overrides, en gardant l'ordre ; un lien qui ne répond plus garde l'ancienne
  // version. Le film complet déjà ajouté par le robot est gardé si la vidéo n'a pas changé. -> Promise { links, failed }
  function relinkAll(holders) {
    var jobs = [], failed = 0;
    holders.forEach(function (o) {
      if (!o) return;
      (o.extras || []).forEach(function (x, i) {
        if (!x.link) return;
        jobs.push(function () { return importStills(x.link).then(function (d) {
          var n = extraOf(d);
          if (!n.full && x.full && n.video && n.video === x.video) n.full = x.full;
          if (x.cols) n.cols = x.cols;
          o.extras[i] = n;
        }); });
      });
      if (!o.extras && o.stills && o.stillsLink) jobs.push(function () { return importStills(o.stillsLink).then(function (d) { if (d.stills) o.stills = d.stills; }); });
      if (o.hover && o.hover.link) jobs.push(function () { return importStills(o.hover.link).then(function (d) {
        if (!d.video) return;
        var h = { link: d.link, title: d.title, video: d.video }; if (d.img) h.img = d.img; o.hover = h;
      }); });
    });
    var next = 0;
    function worker() { // 4 lectures à la fois
      if (next >= jobs.length) return Promise.resolve();
      var job = jobs[next++];
      return job().catch(function () { failed++; }).then(worker);
    }
    // Robot GitHub (Netlify hors service) : toutes les lectures d'un coup, pour qu'elles partent dans une seule demande.
    var all = siteDown ? jobs.map(function (job) { return job().catch(function () { failed++; }); }) : [worker(), worker(), worker(), worker()];
    return Promise.all(all).then(function () { return { links: jobs.length, failed: failed }; });
  }
  function relinkMsg(r) {
    if (!r.links) return "";
    return " " + (r.links - r.failed) + " lien" + (r.links - r.failed > 1 ? "s" : "") + " sous les films relu" + (r.links - r.failed > 1 ? "s" : "") + (r.failed ? " (" + r.failed + " sans réponse, ancienne version gardée)" : "") + ".";
  }
  // Mise en page en vigueur pour la vidéo n° i (son réglage, sinon celui de la dernière vidéo réglée au-dessus sans stills entre deux).
  function layOf(list, i) {
    for (var j = i; j >= 0; j--) { var y = list[j]; if (!y || y.stills) return null; if (y.cols) return { d: y.cols.d || 1, m: y.cols.m || 1 }; if (y.main) return null; }
    return null;
  }
  // Réglage des colonnes d'une ligne « sous le film » (Gus 08/12 : dès la vidéo principale et pour les stills, plus seulement les vidéos). Renvoie { btn, box } :
  // le bouton (« + », « 2·1 » ; « ↳2·1 » = suit une ligne au-dessus) et le panneau de choix (ordinateur / téléphone). kind « video » : 1 à 3 colonnes des deux côtés, les vidéos
  // suivantes sans réglage s'y rangent ; « stills » : ordinateur 1 à 4 (3 par défaut), téléphone 1 à 3 (2 par défaut), jamais hérité ; la vidéo principale réglée ouvre une rangée.
  // o : { cols, eff (réglage suivi), kind, hint, cls (classe du bouton), open, toggle() → ouvert ?, set(cols | null) }
  function colsPanel(o) {
    var stills = o.kind === "stills", own = !!o.cols, cur = o.cols || o.eff || (stills ? { d: 3, m: 2 } : { d: 1, m: 1 });
    var btn = el("button", { type: "button", class: (o.cls || "xbtn") + " xlay" + (own ? " on" : o.eff ? " inh" : ""), title: "Affichage : colonnes sur ordinateur et sur téléphone",
      text: own ? o.cols.d + "·" + o.cols.m : o.eff ? "↳" + o.eff.d + "·" + o.eff.m : "+" });
    var box = el("div", { class: "xlaybox" }); box.hidden = !o.open;
    btn.addEventListener("click", function () {
      var opened = o.toggle(); box.hidden = !opened;
      if (opened) { var host = box.closest(".extras, .bexs"); if (host) host.querySelectorAll(".xlaybox").forEach(function (x) { if (x !== box) x.hidden = true; }); } // un seul panneau ouvert à la fois
    });
    [["d", "Colonnes ordi", stills ? 4 : 3], ["m", "Colonnes tél.", 3]].forEach(function (k) {
      var g = el("div", { class: "xlayg" }, [el("span", { class: "label", text: k[1] })]);
      for (var n = 1; n <= k[2]; n++) (function (n) {
        g.appendChild(el("button", { type: "button", class: "chip" + (own && cur[k[0]] === n ? " on" : ""), text: String(n), title: n + (n > 1 ? " colonnes" : " colonne"), on: { click: function () {
          var c = Object.assign({ d: cur.d, m: cur.m }, o.cols || {}); c[k[0]] = n; o.set(c);
        } } }));
      })(n);
      box.appendChild(g);
    });
    box.appendChild(el("p", { class: "hint", text: o.hint || "" }));
    if (own) box.appendChild(el("button", { type: "button", class: "btn ghost", text: "Retirer ce réglage", on: { click: function () { o.set(null); } } }));
    return { btn: btn, box: box };
  }
  // Film du video club (ou d'une bande) → ligne « sous le film » (Gus 26/11 : ajouter par recherche ou par lien de nos bandes).
  function extraFromFilm(f) {
    var vid = f.snipVideo || (f.snip && f.snip.v) || f.video || "";
    var n = (f.images && f.images.length && !f.full && !vid) ? { title: f.title, stills: f.images.slice(), crop: f.scrop ? JSON.parse(JSON.stringify(f.scrop)) : undefined, cols: f.scols ? Object.assign({}, f.scols) : undefined } : { title: f.title, full: f.full, video: vid, img: f.img }; // projet d'images : son recadrage et ses colonnes viennent avec (Gus 09/12)
    n.key = f.key; if (f.extras && !n.stills) { /* les lignes sous ce film ne suivent pas */ }
    Object.keys(n).forEach(function (k) { if (n[k] === undefined || n[k] === "" || n[k] === null) delete n[k]; });
    return n;
  }
  // Film ajouté sous un autre (Gus 09/12) : sa ligne vidéo, puis une ligne par galerie de stills qu'il a lui-même sous lui (copiées, ensuite libres : on les déplace, on les retire).
  function rowsFromFilm(f) {
    var r = [extraFromFilm(f)];
    if (r[0].stills) return r;
    (f.extras || []).forEach(function (x) { if (x && x.stills && x.stills.length && !x.hide) r.push({ title: x.title || (f.title ? f.title + " · stills" : "Stills"), stills: x.stills.slice(), cols: x.cols ? Object.assign({}, x.cols) : undefined, crop: x.crop ? JSON.parse(JSON.stringify(x.crop)) : undefined }); });
    r.forEach(function (n) { Object.keys(n).forEach(function (k) { if (n[k] === undefined) delete n[k]; }); });
    return r;
  }
  // Lien d'une de nos bandes ou d'un film partagé (…/b/<code>) → films. Un film seul est retrouvé par son code (notes/bandes/films.json),
  // une bande par son fichier (notes/bandes/<code>.json). Renvoie null si ce n'est pas un lien de chez nous.
  function ourCode(link) { var m = /\/b\/\??([a-z0-9]{9})(?![a-z0-9])/i.exec(String(link || "")); return m && !/shots\.re|slt\.re|slateapp/i.test(link) ? m[1].toLowerCase() : null; }
  function ourLinkFilms(link) {
    var code = ourCode(link); if (!code) return null;
    return nGet(BAND_NOTES + "films.json").then(function (t) {
      var m = t ? JSON.parse(t) : {}, key = Object.keys(m).filter(function (k) { return m[k].code === code; })[0];
      if (key) return bibLoad().then(function (d) { var f = d.films.filter(function (x) { return x.key === key; })[0]; if (!f) throw new Error("Ce film n'est plus dans le video club"); return [f]; });
      return nGet(BAND_NOTES + code + ".json").then(function (t2) {
        if (!t2) throw new Error("Lien inconnu : ni un film partagé ni une bande du video club");
        var b = JSON.parse(t2); return (b.items || []).filter(function (i) { return i.section === undefined; });
      });
    });
  }
  // Lien collé sous un film : Slate / shots.re, ou lien de nos bandes → liste de lignes.
  function extrasFromLink(link) {
    var o = ourLinkFilms(link);
    if (o) return o.then(function (l) { if (!l.length) throw new Error("Rien dans ce lien"); return l.map(function (f) { var n = extraFromFilm(f); n.link = link.trim(); return n; }); });
    return importStills(link).then(function (d) { return [extraOf(d)]; });
  }
  // Masquer au cas par cas (Gus 26/11) : `hide: [lieu, …]` sur une ligne ; lieux : « club » (video club et bandes), « fiction »,
  // « spotlight », ou l'adresse d'un chef op. Une ligne masquée ici reste visible ailleurs.
  function xHidden(x, ctx) { return !!(x && x.hide && x.hide.indexOf(ctx) > -1); }
  function xToggleHide(x, ctx) {
    var l = (x.hide || []).slice(), i = l.indexOf(ctx); if (i > -1) l.splice(i, 1); else l.push(ctx);
    if (l.length) x.hide = l; else delete x.hide;
  }
  // Glisser-déposer des lignes « sous le film » : poignée ⠿ (déplacer), et films déposés depuis la recherche. Les lignes portent data-xi.
  function xGrip(row, i) {
    var g = el("span", { class: "xgrip", draggable: "true", title: "Glisser pour changer l'ordre", text: "⠿" });
    g.addEventListener("dragstart", function (e) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/x-kinou-row", String(i)); try { e.dataTransfer.setDragImage(row, 12, 12); } catch (x) {} row.classList.add("xdrag"); });
    g.addEventListener("dragend", function () { row.classList.remove("xdrag"); });
    return g;
  }
  function xDropZone(box, onMove, onFilm) {
    function pos(e) { // numéro de la ligne avant laquelle on dépose (nombre de lignes = à la fin)
      var rows = [].filter.call(box.children, function (c) { return c.dataset && c.dataset.xi !== undefined; });
      box.querySelectorAll(".xover").forEach(function (r) { r.classList.remove("xover"); });
      for (var k = 0; k < rows.length; k++) { var r = rows[k].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { rows[k].classList.add("xover"); return +rows[k].dataset.xi; } }
      if (rows.length) rows[rows.length - 1].classList.add("xoverend");
      return rows.length;
    }
    function has(e, t) { return e.dataTransfer && [].indexOf.call(e.dataTransfer.types, t) > -1; }
    box.addEventListener("dragover", function (e) { if (has(e, "text/x-kinou-row") || (onFilm && has(e, "text/x-kinou-film"))) { e.preventDefault(); pos(e); } });
    box.addEventListener("dragleave", function (e) { if (!box.contains(e.relatedTarget)) box.querySelectorAll(".xover,.xoverend").forEach(function (r) { r.classList.remove("xover", "xoverend"); }); });
    box.addEventListener("drop", function (e) {
      var at = pos(e); box.querySelectorAll(".xover,.xoverend").forEach(function (r) { r.classList.remove("xover", "xoverend"); });
      if (has(e, "text/x-kinou-row")) { e.preventDefault(); var from = +e.dataTransfer.getData("text/x-kinou-row"); if (from !== at && from + 1 !== at) onMove(from, at > from ? at - 1 : at); }
      else if (onFilm && has(e, "text/x-kinou-film")) { e.preventDefault(); onFilm(e.dataTransfer.getData("text/x-kinou-film"), at); }
    });
  }
  // Réordonner en glissant, à l'horizontale (frise de blocs, Gus 26/11) : les enfants `.hb` de `bar` ; les autres se décalent pendant le geste ; onMove(de, vers).
  function hReorder(bar, onMove) {
    bar.addEventListener("pointerdown", function (e) {
      var el0 = e.target.closest && e.target.closest(".hb"); if (!el0 || el0.parentNode !== bar || e.target.closest("button") || e.button) return;
      var items = [].slice.call(bar.children).filter(function (x) { return x.classList.contains("hb"); }), from = items.indexOf(el0), sx = e.clientX, moved = false, to = from, rects = items.map(function (x) { return x.getBoundingClientRect(); });
      try { el0.setPointerCapture(e.pointerId); } catch (x) {}
      function mv(ev) {
        var dx = ev.clientX - sx; if (!moved && Math.abs(dx) < 5) return; moved = true; el0.classList.add("hbdrag"); el0.style.transform = "translateX(" + dx + "px)";
        var cx = rects[from].left + rects[from].width / 2 + dx; to = from;
        for (var k = 0; k < rects.length; k++) { var c = rects[k].left + rects[k].width / 2; if (k < from && cx < c) { to = k; break; } if (k > from && cx > c) to = k; }
        items.forEach(function (x, k) { if (k === from) return; var sh = 0; if (from < to && k > from && k <= to) sh = -rects[from].width; else if (from > to && k < from && k >= to) sh = rects[from].width; x.style.transform = sh ? "translateX(" + sh + "px)" : ""; });
      }
      function up() {
        el0.removeEventListener("pointermove", mv); el0.removeEventListener("pointerup", up); el0.removeEventListener("pointercancel", up);
        items.forEach(function (x) { x.style.transform = ""; x.classList.remove("hbdrag"); });
        if (moved) { bar._dragged = true; setTimeout(function () { bar._dragged = false; }, 60); if (to !== from) onMove(from, to); }
      }
      el0.addEventListener("pointermove", mv); el0.addEventListener("pointerup", up); el0.addEventListener("pointercancel", up);
    });
  }
  // Recherche dans le video club (Gus 26/11) : fenêtre au centre, mêmes suggestions et filtres que le video club (chef op, réal, prod, client,
  // type, catégorie) ; clic = ajouter (la fenêtre reste ouverte pour en ajouter plusieurs), ou glisser un film vers la liste derrière.
  // Se ferme avec « Fermer », Échap ou un clic sur le fond.
  // opt (facultatif) : { dop } = chef op déjà en filtre à l'ouverture ; { exclude(f) } = films à ne pas proposer (le film principal et ceux déjà dessous) — Gus 02/12.
  function bibPicker(title, pick, opt) {
    var old = document.querySelector(".bpickm"); if (old) old.remove();
    var chips = opt && opt.dop ? [{ type: "dop", value: opt.dop }] : [], inp = el("input", { type: "search", class: "find", placeholder: "Chef op, réal, prod, client, type, catégorie, titre…", autocomplete: "off" }), sugBox = el("div", { class: "bibsug", hidden: true }), chipsBox = el("div", { class: "bibchips" });
    var list = el("div", { class: "bpl" }), info = el("p", { class: "hint", text: "Chargement du video club…" }), data = null, si = -1;
    var ov = el("div", { class: "bmodal bpickm" }), box = el("div", { class: "bmbox" }, [el("span", { class: "label", text: title || "Rechercher dans le video club" }), el("div", { class: "bpwrap2" }, [inp, sugBox]), chipsBox, info, list,
      el("div", { class: "fwbtns" }, [el("button", { type: "button", class: "btn ghost", text: "Fermer", on: { click: close } })])]);
    function close() { document.removeEventListener("keydown", esc, true); ov.remove(); }
    // Échap : d'abord ferme les suggestions (si elles sont ouvertes), puis la fenêtre (Gus 08/12 : les suggestions ne disparaissaient jamais et cachaient les films du dessus).
    function esc(e) { if (e.key === "Escape") { e.stopPropagation(); if (!sugBox.hidden) { sugBox.hidden = true; return; } close(); } }
    document.addEventListener("keydown", esc, true);
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    ov.appendChild(box); document.body.appendChild(ov);
    function shown() { var words = bnrm(inp.value).split(/\s+/).filter(Boolean); return data.films.filter(function (f) { return !(opt && opt.exclude && opt.exclude(f)) && (typeof bibChipsOk === "function" ? bibChipsOk(f, chips) : chips.every(function (c) { return bibMatch(f, c); })) && words.every(function (w) { return f.hay.indexOf(w) > -1; }); }); }
    function suggest() {
      sugBox.textContent = ""; si = -1; var v = bnrm(inp.value); if (!data || !v) { sugBox.hidden = true; return; }
      var words = v.split(/\s+/), per = {};
      var hits = data.sug.filter(function (x) { var n = bnrm(x.value); return words.every(function (w) { return n.indexOf(w) > -1; }) && !chips.some(function (c) { return c.type === x.type && bnrm(c.value) === bnrm(x.value); }); })
        .sort(function (a, b) { return BIB_ORDER.indexOf(a.type) - BIB_ORDER.indexOf(b.type) || b.n - a.n; }).filter(function (x) { per[x.type] = (per[x.type] || 0) + 1; return per[x.type] <= 4; }).slice(0, 24);
      hits.forEach(function (x) { sugBox.appendChild(el("button", { type: "button", on: { mousedown: function (e) { e.preventDefault(); }, click: function () { chips.push({ type: x.type, value: x.value }); inp.value = ""; sugBox.hidden = true; draw(); inp.focus(); } } },
        [el("span", { class: "bst t-" + x.type, text: BIB_T[x.type] }), el("span", { text: x.value }), el("span", { class: "bsn", text: x.n + " film" + (x.n > 1 ? "s" : "") })])); });
      sugBox.hidden = !hits.length;
    }
    function draw() {
      chipsBox.textContent = ""; chips.forEach(function (c, i) { chipsBox.appendChild(el("button", { type: "button", class: "bchip", title: "Retirer ce filtre", on: { click: function () { chips.splice(i, 1); draw(); } } }, [el("span", { class: "bst t-" + c.type, text: BIB_T[c.type] }), c.value + " ×"])); });
      if (!data) return; var all = shown(), l = all.slice(0, 60);
      list.textContent = ""; info.textContent = all.length ? all.length + " film" + (all.length > 1 ? "s" : "") + " · clique pour ajouter, ou glisse vers la liste" : "Aucun film";
      l.forEach(function (f) {
        var th = el("i", { class: "bpth" }); if (f.img) th.style.backgroundImage = 'url("' + imgShow(f.img) + '")';
        var r = el("div", { class: "bpr", draggable: "true", title: "Cliquer pour ajouter · glisser pour placer" }, [th, el("span", { class: "bpt" }, [f.title || "(sans titre)", el("small", { text: [bibDirs(f).join(", "), f.dops.join(" & "), opt && opt.note ? opt.note(f) : ""].filter(Boolean).join(" · ") })])]);
        if (opt && opt.done && opt.done(f)) r.classList.add("bpdone");
        r.addEventListener("click", function () { pick(f); r.classList.add("bpdone"); });
        r.addEventListener("dragstart", function (e) { e.dataTransfer.effectAllowed = "copy"; e.dataTransfer.setData("text/x-kinou-film", f.key); });
        list.appendChild(r);
      });
    }
    inp.addEventListener("input", function () { suggest(); draw(); });
    inp.addEventListener("keydown", function (e) {
      var b = sugBox.querySelectorAll("button");
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && b.length) { e.preventDefault(); si = (si + (e.key === "ArrowDown" ? 1 : -1) + b.length) % b.length; b.forEach(function (x, k) { x.classList.toggle("on", k === si); }); }
      else if (e.key === "Enter" && si > -1 && b[si]) { e.preventDefault(); b[si].click(); }
      else if (e.key === "Enter") { e.preventDefault(); sugBox.hidden = true; } // Entrée sans suggestion choisie : on garde la recherche, les suggestions se ferment
      else if (e.key === "Backspace" && !inp.value && chips.length) { chips.pop(); draw(); }
    });
    sugBox.addEventListener("touchstart", function () { sugBox._touch = Date.now(); }, { passive: true }); // téléphone : le doigt sur une suggestion ne la fait plus disparaître avant le clic (le 1er clic tombait sur ce qu'il y a dessous, Gus 08/12)
    inp.addEventListener("blur", function () { setTimeout(function () { if (Date.now() - (sugBox._touch || 0) < 1500) return; sugBox.hidden = true; }, 150); }); // clic à côté : les suggestions se ferment (comme dans le video club)
    inp.addEventListener("focus", function () { suggest(); });
    bibLoad().then(function (d) {
      data = d; draw(); inp.focus();
      // Film ajouté pendant qu'on travaille (Gus 09/12) : si la copie en mémoire a plus de 15 s, le video club est relu en arrière-plan et la liste se met à jour toute seule.
      if (Date.now() - bibAt > 15000) bibLoad(true).then(function (d2) { if (!ov.isConnected || d2.partial) return; data = d2; draw(); }, function () {});
    }, function (e) { info.textContent = "Video club indisponible : " + e.message; });
    return ov;
  }
  function extrasCtl(get, set, label, ctx, opt) {
    var box = el("div", { class: "extras" }), openLay = -1; // réglage de colonnes ouvert (reste ouvert après un choix)
    // Vidéo principale dans la liste (Gus 30/11) : une ligne `{ main: true }` marque la place du film de la fiche parmi les stills et vidéos de dessous
    // (opt.main = la carte a une vidéo). Elle se déplace comme les autres lignes ; en 1re place (par défaut) elle n'est pas enregistrée.
    function save(list) { if (list[0] && list[0].main && !list[0].cols) list = list.slice(1); set(list); touch(); draw(); }
    function curList() { var l = extrasOf(get()).filter(function (x) { return opt && opt.main ? true : !x.main; }); if (opt && opt.main && !l.some(function (x) { return x.main; })) l.unshift({ main: true }); return l; }
    function kind(x) { return x.stills ? "Stills · " + x.stills.length : x.full || x.video ? "Vidéo" : "Vidéo · à publier"; }
    function row(x, i, list) {
      if (x && x.main) {
        var mup = el("button", { type: "button", class: "xbtn", title: "Monter", text: "↑", on: { click: function () { if (i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); save(list); } } } });
        var mdn = el("button", { type: "button", class: "xbtn", title: "Descendre", text: "↓", on: { click: function () { if (i < list.length - 1) { list.splice(i + 1, 0, list.splice(i, 1)[0]); save(list); } } } });
        mup.disabled = i === 0; mdn.disabled = i === list.length - 1;
        var mcp = colsPanel({ cols: x.cols, kind: "video", open: openLay === i, toggle: function () { openLay = openLay === i ? -1 : i; return openLay === i; },
          set: function (c) { if (c) x.cols = c; else delete x.cols; save(list); },
          hint: x.cols ? "La vidéo principale se range avec les vidéos qui la suivent, sur ces colonnes, jusqu'à des stills ou une vidéo qui a son propre réglage." : "Choisir ici : la vidéo principale et les vidéos qui la suivent s'affichent en colonnes (1 par défaut : en grand, seule)." });
        var mrow = el("div", { class: "xrow xmain", "data-xi": String(i) }, [el("div", { class: "xline" }, [xGrip(null, i), el("span", { class: "xkind", text: "▶ Vidéo" }), el("span", { class: "xmaintxt", text: "Vidéo principale du film : glisse-la ou utilise les flèches pour mettre des stills avant" }), mcp.btn, mup, mdn]), mcp.box]);
        mrow.querySelector(".xgrip").replaceWith(xGrip(mrow, i));
        return mrow;
      }
      var input = el("input", { type: "url", class: "stills nodirty", placeholder: label, value: x ? x.link || x.title || "" : "" });
      if (x && !x.link && x.key) { input.readOnly = true; input.title = "Vidéo du video club (pas de lien) : on peut la déplacer, la masquer ou la retirer"; }
      var st = el("p", { class: "hint" });
      function load(force) {
        var v = input.value.trim();
        if (!v) { if (x) { list.splice(i, 1); save(list); } return; }
        if (x && !force && v === x.link) return; // Entrée : relit toujours Slate
        if (input._busy === v) return; // Entrée déclenche aussi « change »
        input._busy = v; st.textContent = "Lecture du lien" + slateWait("…");
        extrasFromLink(v).then(function (ns) {
          var n = ns[0];
          if (x && x.cols) n.cols = x.cols; // mise en page gardée quand on relit le lien
          if (x) list.splice.apply(list, [i, 1].concat(ns.map(function (y, k) { return k ? y : n; }))); else ns.forEach(function (y) { list.push(y); });
          save(list);
        }, function (e) { input._busy = null; st.textContent = e.message; });
      }
      input.addEventListener("change", function () { load(false); });
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") load(true); });
      if (!x) {
        var find = el("button", { type: "button", class: "xbtn xfind", title: "Chercher un film dans le video club et l'ajouter", text: "🔍 Rechercher", on: { click: function () {
          bibPicker("Ajouter sous le film", function (f) { var l = curList().concat(rowsFromFilm(f)); save(l); }, opt && opt.picker ? { dop: opt.picker.dop, exclude: function (f) { return opt.picker.exclude(f) || curList().some(function (x) { return x.key && x.key === f.key; }); } } : undefined);
        } } });
        return el("div", { class: "xrow add" }, [el("div", { class: "xline" }, [input, find, opt && opt.sim && typeof simPill === "function" ? simPill(opt.sim, list, function (f) { var l = curList().concat(rowsFromFilm(f)); save(l); }) : ""]), st]);
      }
      function move(k) { var j = i + k; if (j < 0 || j >= list.length) return; list.splice(j, 0, list.splice(i, 1)[0]); save(list); }
      var up = el("button", { type: "button", class: "xbtn", title: "Monter", text: "↑", on: { click: function () { move(-1); } } });
      var down = el("button", { type: "button", class: "xbtn", title: "Descendre", text: "↓", on: { click: function () { move(1); } } });
      var del = el("button", { type: "button", class: "xbtn", title: "Retirer", text: "×", on: { click: function () { list.splice(i, 1); save(list); } } });
      up.disabled = i === 0; down.disabled = i === list.length - 1;
      // Mise en page (Gus 18/11 pour les vidéos, Gus 08/12 pour les stills) : « + » = nombre de colonnes sur ordinateur et sur téléphone → `cols: { d, m }`.
      // Les vidéos suivantes sans réglage suivent la même mise en page, jusqu'à des stills ou une vidéo qui a son propre réglage
      // (ex. 3 vidéos en ligne puis une grande : 3 colonnes sur la 1re, 1 colonne sur la 4e). Un groupe de stills a ses colonnes à lui (3 / 2 par défaut).
      var eff = x.stills ? null : layOf(list, i);
      var cp = colsPanel({ cols: x.cols, eff: eff, kind: x.stills ? "stills" : "video", open: openLay === i, toggle: function () { openLay = openLay === i ? -1 : i; return openLay === i; },
        set: function (c) { if (c) x.cols = c; else delete x.cols; save(list); },
        hint: x.stills ? (x.cols ? "Colonnes des images de ce groupe." : "Par défaut : 3 colonnes sur ordinateur, 2 sur téléphone. Choisir ici change ce groupe seulement.")
          : x.cols ? "Les vidéos suivantes suivent ce réglage, jusqu'à des stills ou une vidéo qui a le sien." : eff ? "Suit le réglage d'une vidéo au-dessus (" + eff.d + " col. ordinateur, " + eff.m + " col. téléphone). Choisir ici = nouveau réglage pour cette vidéo et les suivantes." : "Choisir ici : cette vidéo et les suivantes s'affichent en colonnes (1 par défaut : en grand)." });
      var lbtn = cp.btn, lay = cp.box;
      var eye = ctx ? el("button", { type: "button", class: "xbtn xeye" + (xHidden(x, ctx) ? " on" : ""), text: xHidden(x, ctx) ? "⊘" : "◉", title: xHidden(x, ctx) ? "Masquée sur cette page : cliquer pour la montrer de nouveau (visible ailleurs)" : "Masquer sur cette page seulement (visible ailleurs)", on: { click: function () { xToggleHide(x, ctx); save(list); } } }) : null;
      var tag = el("span", { class: "xkind", text: kind(x) });
      if (!x.stills && !x.full && !x.video) tag.title = "Pas d'extrait sur Slate : le film complet est ajouté par le robot GitHub environ 1 min après la publication.";
      if (x.img || (x.stills && x.stills[0])) tag.style.backgroundImage = 'url("' + (x.img || x.stills[0]) + '")';
      var rowEl = el("div", { class: "xrow" + (ctx && xHidden(x, ctx) ? " xhid" : ""), "data-xi": String(i) }, [el("div", { class: "xline" }, [xGrip(null, i), tag, input, lbtn || "", eye || "", up, down, del]), lay || "", st]);
      rowEl.querySelector(".xgrip").replaceWith(xGrip(rowEl, i));
      return rowEl;
    }
    function draw() {
      box.textContent = "";
      var list = curList();
      list.forEach(function (x, i) { box.appendChild(row(x, i, list)); });
      box.appendChild(row(null, list.length, list));
    }
    xDropZone(box, function (from, to) { var l = curList(); l.splice(to, 0, l.splice(from, 1)[0]); save(l); }, function (key, at) {
      bibLoad().then(function (d) { var f = d.films.filter(function (y) { return y.key === key; })[0]; if (!f) return; var l = curList(); l.splice.apply(l, [at, 0].concat(rowsFromFilm(f))); save(l); });
    });
    draw();
    box.redraw = draw; // la page du chef op redessine les lignes quand la fenêtre « edit » a changé les stills / vidéos dessous (Gus 09/12)
    return box;
  }
  function refreshSite(slug) {
    if (siteDown) return Promise.reject(new Error("fonctions du site hors service"));
    return fetch(SITE + "/api/refresh/" + slug, { method: "POST", headers: { Authorization: "Bearer " + token } })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "mise à jour refusée"); }); });
  }
