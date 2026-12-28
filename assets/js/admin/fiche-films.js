// Fiche d'un chef op (2/3) : films, sélection, recadrage, portée, téléphone, filmCard
// (Portée globale partagée avec les autres fichiers de assets/js/ ; ordre de chargement : voir index.html.)

  var ficGenre = ""; // filtre de genre de la page fiction
  function filmsSection() {
    var sec = el("section", {}, [el("h2", { text: "Films" })]);
    if (!slate) {
      sec.appendChild(el("p", { class: "empty", text: "Pas encore de films sur cette page." }));
      if (pagePublish === publish) sec.appendChild(el("button", { type: "button", class: "btn primary selbtn", text: "Créer une sélection", on: { click: function () { selEditor(); } } }));
      return sec;
    }
    // ALL (admin seulement) : tous les films de toutes les catégories, chacun une seule fois.
    var cats = ["ALL"].concat(slate.categories);
    if (!curCat || cats.indexOf(curCat) < 0) curCat = "ALL";
    var tabs = el("div", { class: "tabs" });
    cats.forEach(function (cat) {
      var b = el("button", { text: cat === "FEATURED" && state.featuredName ? state.featuredName : cat, class: cat === curCat ? "on" : "" });
      b.addEventListener("click", function () { curCat = cat; sec.replaceWith(filmsSection()); });
      tabs.appendChild(b);
    });
    sec.appendChild(tabs);
    if (pagePublish === publish) sec.insertBefore(el("button", { type: "button", class: "btn primary selbtn", text: "Modifier la sélection", on: { click: selEditor } }), tabs);
    if (pagePublish === publish && state.slug) sec.insertBefore(infoRobotCtl(), tabs);
    // Fiche d'un chef op : interrupteur de l'onglet ouvert → présentation « vidéo + stills » sur le site (`showcase`) : par projet la
    // vidéo en grand, titre et crédits à côté, les 6 premiers stills (liens de stills ajoutés sous le film) autour.
    if (pagePublish === publish && curCat !== "ALL") {
      var on = (state.showcase || []).indexOf(curCat) > -1;
      var sw = el("input", { type: "checkbox", class: "nodirty" }); sw.checked = on;
      sw.addEventListener("change", function () {
        var l = (state.showcase || []).filter(function (c) { return c !== curCat; });
        if (sw.checked) l.push(curCat);
        if (l.length) state.showcase = l; else delete state.showcase;
        touch(); sec.replaceWith(filmsSection());
      });
      sec.appendChild(el("label", { class: "showsw" }, [sw, el("i"), el("span", { text: "Présentation vidéo + stills" }),
        el("small", { text: on ? "Sur le site, chaque projet de « " + curCat + " » : la vidéo en grand, ses 6 premiers stills autour (ajoutez un lien de stills sous chaque film)." : "" })]));
    }
    // Page fiction : filtre par genre (Gus 16/12) : Feature film / Series / Short film / Documentary / pas encore classé.
    var gOf = function (c) { var o = state === fic && state.overrides && state.overrides[c.slate]; return (o && o.genre) || ""; };
    if (state === fic) {
      var gl = [["", "Tous"], ["FEATURE FILM", "Feature"], ["SERIES", "Series"], ["SHORT FILM", "Short"], ["DOCUMENTARY", "Documentary"], ["-", "Sans genre"]], gn = {};
      slate.clips.forEach(function (c) { var g = gOf(c) || "-"; gn[g] = (gn[g] || 0) + 1; });
      var gr = el("div", { class: "tabs ficgenres" });
      gl.forEach(function (x) { if (x[0] && !gn[x[0]]) return; var b = el("button", { text: x[1] + (x[0] ? " (" + gn[x[0]] + ")" : ""), class: x[0] === ficGenre ? "on" : "" }); b.addEventListener("click", function () { ficGenre = x[0]; sec.replaceWith(filmsSection()); }); gr.appendChild(b); });
      sec.appendChild(gr);
    }
    var seen = {};
    var list = slate.clips.filter(function (c) {
      if (state === fic && ficGenre && (gOf(c) || "-") !== ficGenre) return false;
      if (curCat === "ALL") { if (seen[c.slate]) return false; seen[c.slate] = true; return true; }
      if (curCat === "FEATURED") { if (!c.featured || seen[c.slate]) return false; seen[c.slate] = true; return true; } // un film n'apparaît qu'une fois dans FEATURED, même s'il est dans plusieurs onglets (Gus 03/12)
      return c.cat === curCat;
    });
    if (curCat === "FEATURED") list.sort(function (a, b) { return a.featuredOrder - b.featuredOrder; });
    var grid = el("div", { class: "films" });
    list.forEach(function (c) { grid.appendChild(filmCard(c)); });
    sec.appendChild(grid);
    sec.appendChild(el("p", { class: "hint", text: pagePublish === publish ? "Onglets, films et ordre : « Modifier la sélection » (la page ne lit plus Slate). Les corrections de titre et de crédits restent attachées au film." : "L'ordre et les catégories viennent de Slate. Les corrections de titre et de crédits restent attachées au film même s'il change de place sur Slate." }));
    return sec;
  }

  // « Modifier la sélection » (Gus 25/11) : onglets de la page et films de chaque onglet, sans Slate. Films ajoutés depuis la
  // filmothèque (bibLoad : tous nos films, Slate compris) ; glisser ou ↑ ↓ pour l'ordre ; FEATURED = ordre du showreel (un film
  // de FEATURED peut n'être dans aucun autre onglet). « Valider et publier » réécrit `categories` et `clips` de la fiche (les
  // corrections `overrides` restent attachées à chaque film par son id) puis publie : la page du site change tout de suite.
  var selOpen = null; // { slug, tab } : sélection à ouvrir en arrivant sur la fiche (clic dans les bundles / bandes de la filmothèque)
  // cfg (accueil, spotlight, fiction, Gus 26/11) : { title, tab, items (films de la page), apply(ids, film) } : une seule liste, sans
  // onglets ni filtre de chef op ; apply reçoit l'ordre (ids Slate) et film(id) = le film de la page ou du video club.
  function selEditor(startTab, cfg) {
    if (typeof startTab !== "string") startTab = null;
    var base = cfg ? { name: cfg.title, categories: [cfg.tab], clips: cfg.items.map(function (c) { return Object.assign({}, c, { cat: cfg.tab }); }) }
      : slate || { name: state.name, categories: ["FEATURED"], clips: [] }; // fiche sans films : « Créer une sélection »
    var byId = {}, extra = {};
    // Id d'un film : son id Slate, ou sa clé du video club pour les imports sans Slate (stills « i… », vidéos de l'ordinateur « e… »),
    // qui peuvent ainsi entrer dans une page (Gus 25/11 : un projet de stills importé était introuvable ici).
    function sid(f) { return f.slate || f.key; }
    base.clips.forEach(function (c) { if (!byId[c.slate]) byId[c.slate] = c; });
    function uniq(l) { var seen = {}; return l.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }); }
    var tabs = base.categories.map(function (name) {
      var l = name === "FEATURED" ? base.clips.filter(function (c) { return c.featured; }).sort(function (a, b) { return a.featuredOrder - b.featuredOrder; })
        : base.clips.filter(function (c) { return c.cat === name; });
      return { name: name, ids: uniq(l.map(function (c) { return c.slate; })) };
    });
    var featName = cfg ? "" : state.featuredName || ""; // nom affiché de l'onglet FEATURED (le code interne reste FEATURED), appliqué à la publication
    var cur = Math.max(0, startTab ? tabs.map(function (t) { return t.name; }).indexOf(startTab) : 0), q = "", lib = null, changedSel = false;
    // Vignette la plus récente : celle du video club (retouches comprises), sinon celle de la page (copie faite à l'ajout du film).
    function latestImg(id, c) { var L = lib && lib.byS[id]; return (L && L.img) || (vcFilms[vcKey(id)] || {}).img || c.img; }
    // Lecture d'un film de l'onglet (clic sur sa vignette) : lecteur du video club, ‹ › d'un film à l'autre.
    function playTab(t, i) {
      var l = t.ids.map(function (id) { var L = lib && lib.byS[id], c = byId[id] || extra[id] || {}; return L || Object.assign({}, c, { title: info(id).title, img: info(id).img }); });
      navPlayer(l, i, {});
    }
    function info(id) { var c = byId[id] || extra[id] || {}; return { title: (!cfg && val(c, "title")) || c.title || c.film || "", sub: ((!cfg && val(c, "sub")) || c.sub || [c.dir, c.prod].filter(Boolean).join("\n") || (c.dps || []).map(function (d) { return d.name || d; }).join(", ")).split("\n").filter(Boolean).join(" · "), img: latestImg(id, c) }; }
    var ov = el("div", { class: "bmodal" }), box = el("div", { class: "bmbox selbox" });
    function close(force) {
      if (!force && changedSel && !window.confirm("Fermer sans enregistrer les changements de la sélection ?")) return;
      ov.classList.add("out"); setTimeout(function () { ov.remove(); }, 160); document.removeEventListener("keydown", esc);
    }
    function esc(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", esc);
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    var tabRow = el("div", { class: "seltabs" }), left = el("div", { class: "selleft" }), right = el("div", { class: "selright" });
    var search = el("input", { type: "text", placeholder: "Chercher dans le video club : titre, chef op, réal, prod, client…" }), results = el("div", { class: "selres" });
    // Brouillon de sécurité (Gus 27/11 : une sélection non publiée a été perdue) : chaque changement est gardé dans ce navigateur (localStorage) ; à la réouverture, s'il diffère de ce qui est
    // publié, un bandeau propose de le reprendre. Ce qui est publié et identique au brouillon l'efface tout seul.
    var DK = "kinou-seldraft:" + (cfg ? cfg.title : state.slug || state.name || "?");
    function snapTabs() { return tabs.map(function (t) { return { name: t.name, ids: t.ids.slice() }; }); }
    function saveDraft() {
      try {
        var ex = {}; Object.keys(extra).forEach(function (k) { var f = extra[k], o = {}; ["slate", "key", "title", "dir", "prod", "dops", "img", "video", "full", "images", "client", "cats", "types", "sub", "film"].forEach(function (a) { if (f[a] !== undefined) o[a] = f[a]; }); ex[k] = o; });
        localStorage.setItem(DK, JSON.stringify({ at: Date.now(), by: user && user.login || "", tabs: snapTabs(), extra: ex }));
      } catch (e) {}
    }
    function ch() { changedSel = true; saveDraft(); }
    // Renommer un onglet : crayon dans l'onglet (Gus 27/11).
    function tabLabel(t) { return t.name === "FEATURED" && featName ? featName : t.name; }
    function renameTab(t) {
      var n = (window.prompt("Nouveau nom de l'onglet :", tabLabel(t)) || "").trim().toUpperCase(); if (!n || n === tabLabel(t)) return;
      if (tabs.some(function (x) { return x !== t && tabLabel(x) === n; }) || (t.name !== "FEATURED" && n === "FEATURED") || (t.name !== "FEATURED" && featName === n)) return window.alert("L'onglet « " + n + " » existe déjà.");
      if (t.name === "FEATURED") { featName = n === "FEATURED" ? "" : n; ch(); drawAll(); return; } // FEATURED : seul le nom affiché change
      if (state.showcase) state.showcase = state.showcase.map(function (c) { return c === t.name ? n : c; });
      t.name = n; ch(); drawAll();
    }
    function drawTabs() {
      tabRow.textContent = "";
      tabs.forEach(function (t, i) {
        var chipT = el("button", { type: "button", class: "chip seltab" + (i === cur ? " on" : "") + (popTab === i ? " pop" : ""), "data-i": String(i), title: cfg ? "" : "Cliquer pour ouvrir, glisser pour changer l'ordre (on peut aussi y déposer un film)", text: tabLabel(t) + " (" + t.ids.length + ")", on: { click: function () { if (Date.now() - dragAt < 300) return; cur = i; drawAll(); } } });
        if (!cfg) chipT.addEventListener("pointerdown", function (e) { tabDrag(e, i, chipT); });
        if (!cfg) {
          var pen = el("span", { class: "selpen", title: "Renommer l'onglet", text: "✎" });
          ["pointerdown", "mousedown"].forEach(function (n) { pen.addEventListener(n, function (e) { e.stopPropagation(); }); });
          pen.addEventListener("click", function (e) { e.stopPropagation(); renameTab(t); });
          chipT.appendChild(pen);
        }
        tabRow.appendChild(chipT);
      });
      if (cfg) return; // une seule liste
      tabRow.appendChild(el("button", { type: "button", class: "btn ghost", text: "+ Onglet", on: { click: function () {
        var n = (window.prompt("Nom du nouvel onglet (ex. COMMERCIAL, MUSIC VIDEO) :") || "").trim().toUpperCase(); if (!n) return;
        if (tabs.some(function (t) { return t.name === n; })) return window.alert("L'onglet « " + n + " » existe déjà.");
        tabs.push({ name: n, ids: [] }); cur = tabs.length - 1; ch(); drawAll();
      } } }));
      var t = tabs[cur]; if (!t) return;
      var tools = el("div", { class: "seltools" }, [el("span", { class: "label", text: "Onglet « " + tabLabel(t) + " »" })]);
      if (cur > 0) tools.appendChild(el("button", { type: "button", class: "btn ghost", text: "← Avancer", on: { click: function () { tabs.splice(cur - 1, 0, tabs.splice(cur, 1)[0]); cur--; ch(); drawAll(); } } }));
      if (cur < tabs.length - 1) tools.appendChild(el("button", { type: "button", class: "btn ghost", text: "Reculer →", on: { click: function () { tabs.splice(cur + 1, 0, tabs.splice(cur, 1)[0]); cur++; ch(); drawAll(); } } }));
      tools.appendChild(el("button", { type: "button", class: "btn ghost", text: "Supprimer l'onglet", on: { click: function () {
        if (t.ids.length && !window.confirm("Supprimer l'onglet « " + t.name + " » et ses " + t.ids.length + " films de la page ?")) return;
        tabs.splice(cur, 1); cur = Math.max(0, cur - 1); ch(); drawAll();
      } } }));
      tabRow.appendChild(tools);
    }
    // Glisser comme dans les bandes du video club (Gus 26/11) : le film suit la souris avec l'effet ressort (bibFly), un trait montre
    // la place ; déposé sur un autre onglet, il y passe (FEATURED : il y est ajouté sans quitter son onglet, et inversement).
    var dragAt = 0, popTab = -1, popRow = -1;
    // Pendant un glisser (téléphone surtout) : la liste défile quand le doigt approche de son bord haut ou bas.
    function autoScroll(ev) {
      [left, results].forEach(function (b) { var r = b.getBoundingClientRect(); if (ev.clientX < r.left || ev.clientX > r.right) return; if (ev.clientY < r.top + 40 && ev.clientY > r.top - 20) b.scrollTop -= 14; else if (ev.clientY > r.bottom - 40 && ev.clientY < r.bottom + 20) b.scrollTop += 14; });
    }
    function filmDrag(e, i, row, img) {
      if (e.button !== 0 || (e.pointerType === "touch" && !e.target.closest(".selgrip")) || e.target.closest("button")) return;
      if (e.target.closest(".selgrip")) e.preventDefault();
      var t = tabs[cur], sx = e.clientX, sy = e.clientY, fly = null, ph = null, at = i, over = null;
      function rows() { return [].filter.call(left.children, function (x) { return x.classList.contains("selitem") && x !== row; }); }
      function mv(ev) {
        if (!fly) { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return; fly = bibFly(ev, [img], 1); row.classList.add("dragged"); document.body.classList.add("bdragging"); }
        ev.preventDefault(); fly.move(ev); autoScroll(ev);
        var hit = document.elementFromPoint(ev.clientX, ev.clientY), chip = hit && hit.closest(".seltab");
        if (over && over !== chip) over.classList.remove("drop");
        over = chip && +chip.dataset.i !== cur ? chip : null;
        if (over) { over.classList.add("drop"); if (ph) { ph.remove(); ph = null; } return; }
        var rs = rows(); at = rs.length;
        for (var k = 0; k < rs.length; k++) { var r = rs[k].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { at = k; break; } }
        if (!ph) ph = el("div", { class: "bph" });
        var ref = rs[at] || (rs.length ? rs[rs.length - 1].nextSibling : row.nextSibling);
        if (ph.nextSibling !== ref) left.insertBefore(ph, ref);
      }
      function up() {
        removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        if (!fly) return;
        dragAt = Date.now(); document.body.classList.remove("bdragging"); row.classList.remove("dragged");
        if (over) {
          var j = +over.dataset.i, dest = tabs[j], id = t.ids[i]; fly.end(over.getBoundingClientRect()); over.classList.remove("drop");
          if (dest.ids.indexOf(id) < 0) dest.ids.push(id);
          if (t.name !== "FEATURED" && dest.name !== "FEATURED") t.ids.splice(i, 1);
          popTab = j; ch(); drawAll(); popTab = -1; return;
        }
        fly.end(ph ? ph.getBoundingClientRect() : null); if (ph) ph.remove();
        if (at === i) return;
        t.ids.splice(at, 0, t.ids.splice(i, 1)[0]); popRow = at; ch(); drawLeft(); popRow = -1;
      }
      addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    }
    // Glisser un film de la liste de droite (video club) vers la sélection (Gus 27/11, comme dans les bandes) : il suit la souris (bibFly), un trait montre la place dans l'onglet ouvert ;
    // déposé sur un onglet, il y est ajouté. Le « + » reste possible.
    function resDrag(e, f, row, img) {
      if (e.button !== 0 || (e.pointerType === "touch" && !e.target.closest(".selgrip")) || e.target.closest("button")) return;
      if (e.target.closest(".selgrip")) e.preventDefault();
      var t = tabs[cur], id = sid(f); if (!t || !id || t.ids.indexOf(id) > -1) return;
      var sx = e.clientX, sy = e.clientY, fly = null, ph = null, at = t.ids.length, over = null, inLeft = false;
      function rowsL() { return [].filter.call(left.children, function (x) { return x.classList.contains("selitem"); }); }
      function mv(ev) {
        if (!fly) { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return; fly = bibFly(ev, [img], 1); row.classList.add("dragged"); document.body.classList.add("bdragging"); }
        ev.preventDefault(); fly.move(ev); autoScroll(ev);
        var hit = document.elementFromPoint(ev.clientX, ev.clientY), chip = hit && hit.closest(".seltab");
        if (over && over !== chip) over.classList.remove("drop");
        over = chip && +chip.dataset.i !== cur ? chip : null;
        if (over) { over.classList.add("drop"); if (ph) { ph.remove(); ph = null; } inLeft = false; return; }
        var lr = left.getBoundingClientRect(); inLeft = ev.clientX >= lr.left && ev.clientX <= lr.right && ev.clientY >= lr.top && ev.clientY <= lr.bottom;
        if (!inLeft) { if (ph) { ph.remove(); ph = null; } return; }
        var rs = rowsL(); at = rs.length;
        for (var k = 0; k < rs.length; k++) { var r = rs[k].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { at = k; break; } }
        if (!ph) ph = el("div", { class: "bph" });
        var ref = rs[at] || (rs.length ? rs[rs.length - 1].nextSibling : null);
        if (ph.nextSibling !== ref || ph.parentNode !== left) left.insertBefore(ph, ref);
      }
      function up() {
        removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        if (!fly) return;
        dragAt = Date.now(); document.body.classList.remove("bdragging"); row.classList.remove("dragged");
        if (over) {
          var j = +over.dataset.i, dest = tabs[j]; fly.end(over.getBoundingClientRect()); over.classList.remove("drop");
          if (dest && dest.ids.indexOf(id) < 0) { if (!byId[id] && !extra[id]) extra[id] = f; dest.ids.push(id); popTab = j; ch(); drawAll(); popTab = -1; }
          return;
        }
        fly.end(inLeft && ph ? ph.getBoundingClientRect() : null); if (ph) ph.remove();
        if (!inLeft) return;
        if (!byId[id] && !extra[id]) extra[id] = f; t.ids.splice(at, 0, id); popRow = at; ch(); drawAll(); popRow = -1;
      }
      addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    }
    function tabDrag(e, i, chip) {
      if (e.button !== 0 || e.pointerType === "touch") return;
      var sx = e.clientX, sy = e.clientY, fly = null, ph = null, at = i, t = tabs[i], f0 = t.ids[0] ? info(t.ids[0]) : {};
      function chips() { return [].filter.call(tabRow.querySelectorAll(".seltab"), function (x) { return x !== chip; }); }
      function mv(ev) {
        if (!fly) { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return; fly = { move: function () {}, end: function () {} }; /* onglets : pas d'image qui suit la souris (Gus 26/11) */ chip.classList.add("dragged"); document.body.classList.add("bdragging"); }
        ev.preventDefault(); fly.move(ev);
        var cs = chips(); at = cs.length;
        for (var k = 0; k < cs.length; k++) { var r = cs[k].getBoundingClientRect(); if (ev.clientY < r.bottom && ev.clientX < r.left + r.width / 2) { at = k; break; } }
        if (!ph) ph = el("span", { class: "bphv" });
        var ref = cs[at] || (cs.length ? cs[cs.length - 1].nextSibling : chip.nextSibling);
        if (ph.nextSibling !== ref) tabRow.insertBefore(ph, ref);
      }
      function up() {
        removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        if (!fly) return;
        dragAt = Date.now(); document.body.classList.remove("bdragging"); chip.classList.remove("dragged");
        fly.end(ph ? ph.getBoundingClientRect() : null); if (ph) ph.remove();
        if (at === i) return;
        var curT = tabs[cur]; tabs.splice(at, 0, tabs.splice(i, 1)[0]); cur = tabs.indexOf(curT); popTab = at; ch(); drawAll(); popTab = -1;
      }
      addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    }
    function drawLeft() {
      left.textContent = ""; var t = tabs[cur];
      if (!t) { left.appendChild(el("p", { class: "empty", text: "Aucun onglet : « + Onglet » pour commencer." })); return; }
      if (!t.ids.length) left.appendChild(el("p", { class: "empty", text: "Onglet vide : ajoutez des films avec « + » à droite." }));
      t.ids.forEach(function (id, i) {
        var f = info(id), th = el("div", { class: "selth", title: "Voir le film" }); if (f.img) th.style.backgroundImage = 'url("' + imgShow(f.img) + '")';
        th.addEventListener("click", function () { if (Date.now() - dragAt < 300) return; playTab(t, i); });
        var row = el("div", { class: "selitem selmove" + (popRow === i ? " pop" : ""), title: "Glisser pour changer l'ordre, ou sur un onglet pour l'y mettre" }, [el("span", { class: "selgrip", title: "Prendre ici pour déplacer (téléphone)", text: "⠿" }), el("span", { class: "selnum", text: String(i + 1) }), th,
          el("div", { class: "seltxt" }, [el("b", { text: f.title || "(sans titre)" }), el("small", { text: f.sub })]),
          el("button", { type: "button", class: "btn ghost", text: "↑", title: "Monter", on: { click: function () { if (i) { t.ids.splice(i - 1, 0, t.ids.splice(i, 1)[0]); ch(); drawLeft(); } } } }),
          el("button", { type: "button", class: "btn ghost", text: "↓", title: "Descendre", on: { click: function () { if (i < t.ids.length - 1) { t.ids.splice(i + 1, 0, t.ids.splice(i, 1)[0]); ch(); drawLeft(); } } } }),
          el("button", { type: "button", class: "btn ghost", text: "×", title: "Retirer de l'onglet", on: { click: function () { t.ids.splice(i, 1); ch(); drawAll(); } } })]);
        row.addEventListener("pointerdown", function (e) { filmDrag(e, i, row, f.img || ""); });
        left.appendChild(row);
      });
    }
    // Liste de droite = le video club en petit (Gus 25/11) : filtres en étiquettes (chef op, réal, prod, client, type, catégorie ;
    // à l'ouverture : le chef op de la fiche), suggestions en tapant, mots libres, plus récents en haut ; clic sur l'image = aperçu.
    var chips = !cfg && rcBase(state.name || "") ? [{ type: "dop", value: rcBase(state.name || "") }] : [], chipsBox = el("div", { class: "bibchips selchips" }), sugBox = el("div", { class: "bibsug selsug", hidden: true });
    function isDefault() { if (cfg) return !chips.length; return chips.length === 1 && chips[0].type === "dop" && bnrm(chips[0].value) === bnrm(rcBase(state.name || "")); }
    function drawSug() {
      sugBox.textContent = ""; var words = bnrm(q).split(" ").filter(Boolean), per = {};
      if (!lib || !words.length) { sugBox.hidden = true; return; }
      var hits = lib.sug.filter(function (s) { var n = bnrm(s.value); return words.every(function (w) { return n.indexOf(w) > -1; }) && !chips.some(function (c) { return c.type === s.type && bnrm(c.value) === bnrm(s.value); }); })
        .sort(function (x, y) { var px = bnrm(x.value).indexOf(words[0]) === 0 ? 0 : 1, py = bnrm(y.value).indexOf(words[0]) === 0 ? 0 : 1; return BIB_ORDER.indexOf(x.type) - BIB_ORDER.indexOf(y.type) || px - py || y.n - x.n; })
        .filter(function (s) { per[s.type] = (per[s.type] || 0) + 1; return per[s.type] <= 3; }).slice(0, 18);
      hits.forEach(function (s) {
        sugBox.appendChild(el("button", { type: "button", on: { mousedown: function (e) { e.preventDefault(); }, click: function () { chips.push({ type: s.type, value: s.value }); search.value = q = ""; sugBox.hidden = true; drawRight(); search.focus(); } } },
          [el("span", { class: "bst t-" + s.type, text: BIB_T[s.type] }), el("span", { text: s.value }), el("span", { class: "bsn", text: s.n + " film" + (s.n > 1 ? "s" : "") })]));
      });
      sugBox.hidden = !hits.length;
    }
    var shownR = [], maxR = 150, lastKey = "";
    function addFilm(f) {
      var id = sid(f), t = tabs[cur]; if (!id || !t || t.ids.indexOf(id) > -1) return;
      if (!byId[id] && !extra[id]) extra[id] = f;
      if (cfg && cfg.top) t.ids.unshift(id); else t.ids.push(id); ch(); drawAll();
    }
    function drawRight() {
      results.textContent = ""; chipsBox.textContent = ""; var t = tabs[cur];
      chips.forEach(function (c, i) { chipsBox.appendChild(el("button", { type: "button", class: "bchip", title: "Retirer ce filtre", on: { click: function () { chips.splice(i, 1); drawRight(); } } }, [el("span", { class: "bst t-" + c.type, text: BIB_T[c.type] }), c.value + " ×"])); });
      if (!lib) { results.appendChild(el("p", { class: "empty", text: "Chargement du video club…" })); return; }
      var words = bnrm(q).split(" ").filter(Boolean), onPage = {};
      base.clips.forEach(function (c) { onPage[c.slate] = 1; }); Object.keys(extra).forEach(function (k) { onPage[k] = 1; });
      var withPage = isDefault() && !words.length; // à l'ouverture : les films du chef op + ceux de la page
      var list = lib.films.filter(function (f) { return sid(f) && ((withPage && onPage[sid(f)]) || ((typeof bibChipsOkOrUncredited === "function" ? bibChipsOkOrUncredited(f, chips) : typeof bibChipsOk === "function" ? bibChipsOk(f, chips) : chips.every(function (c) { return bibMatch(f, c); })) && words.every(function (w) { return f.hay.indexOf(w) > -1; }))); });
      if (withPage) Object.keys(onPage).forEach(function (id) { if (/^\d+$/.test(id)) id = +id; if (!lib.byS[id]) list.push({ slate: id, title: info(id).title, img: info(id).img, dops: [] }); });
      var key = JSON.stringify([q, chips]); if (key !== lastKey) { lastKey = key; maxR = 150; } // nouvelle recherche : 150 d'abord
      results.appendChild(el("p", { class: "hint", text: list.length + " film" + (list.length > 1 ? "s" : "") + (withPage && !cfg ? " (ceux du chef op et de la page)" : "") + " · les plus récents en haut" }));
      shownR = list.slice(0, maxR);
      shownR.forEach(function (f) {
        var inTab = t && t.ids.indexOf(sid(f)) > -1, th = el("div", { class: "selth", title: "Voir le film" }); if (f.img) th.style.backgroundImage = 'url("' + imgShow(f.img) + '")';
        th.addEventListener("click", function () { if (Date.now() - dragAt < 300) return; selPreview(f); });
        var rrow = el("div", { class: "selitem" + (inTab ? "" : " selmove"), title: inTab ? "" : "Glisser vers la sélection à gauche (ou sur un onglet)" }, [inTab ? null : el("span", { class: "selgrip", title: "Prendre ici pour déplacer (téléphone)", text: "⠿" }), th, el("div", { class: "seltxt" }, [el("b", { text: f.title || "(sans titre)" }),
          el("small", { text: [(f.dops || []).join(", ") || (typeof bibUncredited === "function" && bibUncredited(f) ? "chef op non indiqué" : ""), f.dir, f.prod, f.client].filter(Boolean).join(" · ") })]),
          el("button", { type: "button", class: "btn" + (inTab ? " ghost" : ""), text: inTab ? "✓" : "+", title: inTab ? "Déjà dans l'onglet" : cfg && cfg.top ? "Ajouter en haut" : "Ajouter à la fin de l'onglet", on: { click: function () {
            if (!t || inTab) return; addFilm(f);
          } } })]);
        rrow.addEventListener("pointerdown", function (e) { resDrag(e, f, rrow, f.img || ""); });
        results.appendChild(rrow);
      });
      if (list.length > maxR) results.appendChild(el("button", { type: "button", class: "btn ghost rcmore", text: "Afficher plus (" + (list.length - maxR) + ")", on: { click: function () { var y = results.scrollTop; maxR += 150; drawRight(); results.scrollTop = y; } } })); // Gus 26/11
      if (!list.length) results.appendChild(el("p", { class: "empty", text: "Aucun film trouvé" + (chips.length ? " avec ces filtres (× pour en retirer)." : ".") }));
    }
    function drawAll() { drawTabs(); drawLeft(); drawRight(); }
    search.addEventListener("input", function () { q = search.value; drawRight(); drawSug(); });
    sugBox.addEventListener("touchstart", function () { sugBox._touch = Date.now(); }, { passive: true }); // téléphone : le doigt sur une suggestion ne la fait plus disparaître avant le clic (le 1er clic tombait sur ce qu'il y a dessous, Gus 08/12)
    search.addEventListener("blur", function () { setTimeout(function () { if (Date.now() - (sugBox._touch || 0) < 1500) return; sugBox.hidden = true; }, 150); });
    function selPreview(f) { // aperçu avec ‹ › dans la liste de droite et « + » = ajouter à l'onglet ouvert (Gus 26/11)
      var l = shownR.indexOf(f) > -1 ? shownR : [f];
      navPlayer(l, l.indexOf(f), { addLabel: "Ajouter à « " + (tabs[cur] ? tabs[cur].name : "") + " »", inLabel: "Dans l'onglet", has: function (x) { var t = tabs[cur]; return t && t.ids.indexOf(sid(x)) > -1; }, add: function (x) { addFilm(x); },
        removeLabel: "Retirer de l'onglet", remove: function (x) { togTab(cur, x); },
        // Discret, au-dessus des boutons (Gus 26/11) : un bouton par onglet de ce chef op pour y ajouter / retirer le film sans changer l'onglet ouvert, et « + » pour créer un onglet d'ici.
        tabs: cfg ? null : {
          list: function (x) { return tabs.map(function (t) { return { name: t.name, on: t.ids.indexOf(sid(x)) > -1 }; }); },
          toggle: function (i, x) { togTab(i, x); },
          create: function (x) {
            var n = (window.prompt("Nom du nouvel onglet (ex. COMMERCIAL, MUSIC VIDEO) :") || "").trim().toUpperCase(); if (!n) return false;
            if (tabs.some(function (t) { return t.name === n; })) { window.alert("L'onglet « " + n + " » existe déjà."); return false; }
            var id = sid(x); if (!byId[id] && !extra[id]) extra[id] = x; tabs.push({ name: n, ids: id ? [id] : [] }); ch(); drawAll(); return true; // l'onglet ouvert ne change pas
          } } });
    }
    // Ajouter ce film à l'onglet i, ou l'en retirer (sans changer l'onglet ouvert).
    function togTab(i, f) {
      var t = tabs[i], id = sid(f); if (!t || !id) return; var k = t.ids.indexOf(id);
      if (k > -1) t.ids.splice(k, 1); else { if (!byId[id] && !extra[id]) extra[id] = f; if (cfg && cfg.top) t.ids.unshift(id); else t.ids.push(id); }
      ch(); drawAll();
    }
    var ok = el("button", { type: "button", class: "btn primary", text: "Valider et publier" });
    ok.addEventListener("click", function () {
      if (cfg) { changedSel = false; close(true); cfg.apply(tabs[0].ids.slice(), function (id) { return byId[id] || extra[id]; }); return; }
      var feat = (tabs.filter(function (t) { return t.name === "FEATURED"; })[0] || { ids: [] }).ids, clips = [];
      function clipFor(id) {
        var o = byId[id], c;
        if (o) { c = JSON.parse(JSON.stringify(o)); delete c.featured; delete c.featuredOrder; return c; }
        var f = extra[id], me = bnrm(rcBase(state.name || "")), co = (f.dops || []).filter(function (d) { return bnrm(rcBase(d)) !== me; });
        c = { title: f.title || "" }; var sub = [f.dir, f.prod].filter(Boolean); if (co.length) sub.push("co-DoP " + co.join(", "));
        if (sub.length) c.sub = sub.join("\n"); if (f.video) c.video = f.video; if (f.full) c.full = f.full; if (f.img) c.img = f.img;
        if (f.images && f.images.length && !f.video && !f.full) c.stills = f.images.slice();
        c.slate = id; return c;
      }
      tabs.forEach(function (t) { if (t.name !== "FEATURED") t.ids.forEach(function (id) { var c = clipFor(id); c.cat = t.name; clips.push(c); }); });
      feat.forEach(function (id) { if (!clips.some(function (c) { return c.slate === id; })) { var c = clipFor(id); c.cat = ""; clips.push(c); } });
      var featDone = {}; // un film dans plusieurs onglets : seule sa 1re copie est « featured » (une seule fois dans FEATURED, Gus 03/12)
      clips.forEach(function (c) { var k = feat.indexOf(c.slate); if (k > -1 && !featDone[c.slate]) { featDone[c.slate] = 1; c.featured = true; c.featuredOrder = k + 1; } });
      slate = { name: base.name || state.name, categories: tabs.map(function (t) { return t.name; }), clips: clips };
      if (state.showcase) { state.showcase = state.showcase.filter(function (c) { return slate.categories.indexOf(c) > -1; }); if (!state.showcase.length) delete state.showcase; }
      if (state.open && !clips.some(function (c) { return c.slate === state.open; })) state.open = feat[0] || (clips[0] && clips[0].slate);
      if (!cfg) { if (featName) state.featuredName = featName; else delete state.featuredName; }
      curCat = null; touch(); close(true); render(); publish();
    });
    box.appendChild(el("span", { class: "label", text: "Sélection de la page · " + (cfg ? cfg.title : state.name || "") }));
    box.appendChild(tabRow);
    box.appendChild(el("div", { class: "selgrid" }, [left, el("div", { class: "selsearch" }, [search, sugBox, chipsBox, results])]));
    box.appendChild(el("div", { class: "selfoot" }, [el("button", { type: "button", class: "btn ghost", text: "Annuler", on: { click: function () { close(); } } }), ok]));
    ov.appendChild(box); document.body.appendChild(ov); drawAll(); search.focus();
    (function offerDraft() { // brouillon trouvé et différent de la sélection ouverte : on propose de le reprendre
      var dr = null; try { dr = JSON.parse(localStorage.getItem(DK) || "null"); } catch (e) {} if (!dr || !dr.tabs) return;
      if (JSON.stringify(dr.tabs) === JSON.stringify(snapTabs()) || !dr.tabs.some(function (t) { return t.ids.length; })) { try { localStorage.removeItem(DK); } catch (e) {} return; }
      var n = dr.tabs.reduce(function (a, t) { return a + t.ids.length; }, 0), when = new Date(dr.at).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
      var bar = el("div", { class: "seldraft" }, [el("span", { text: "Sélection non publiée retrouvée (" + n + " film" + (n > 1 ? "s" : "") + ", " + when + (dr.by ? ", " + dr.by : "") + ")" }),
        el("button", { type: "button", class: "btn primary", text: "Reprendre", on: { click: function () {
          tabs = dr.tabs.map(function (t) { return { name: t.name, ids: t.ids.slice() }; }); Object.keys(dr.extra || {}).forEach(function (k) { if (!byId[k] && !extra[k]) extra[k] = dr.extra[k]; }); cur = 0; changedSel = true; bar.remove(); drawAll();
        } } }), el("button", { type: "button", class: "btn ghost", text: "Oublier", on: { click: function () { try { localStorage.removeItem(DK); } catch (e) {} bar.remove(); } } })]);
      box.insertBefore(bar, box.firstChild);
    })();
    bibLoad().then(function (d) {
      var byS = {}; d.films.forEach(function (f) { var id = sid(f); if (id && !byS[id]) byS[id] = f; });
      lib = { films: d.films, byS: byS, sug: d.sug }; drawLeft(); drawRight();
      // Film ajouté au video club pendant qu'on travaille (Gus 09/12) : copie en mémoire de plus de 15 s → relue en arrière-plan, la liste se met à jour toute seule.
      if (Date.now() - bibAt > 15000) bibLoad(true).then(function (d2) {
        if (d2.partial || !box.isConnected) return;
        var byS2 = {}; d2.films.forEach(function (f) { var id = sid(f); if (id && !byS2[id]) byS2[id] = f; });
        lib = { films: d2.films, byS: byS2, sug: d2.sug }; drawLeft(); drawRight();
      }, function () {});
    }, function (e) { results.textContent = ""; results.appendChild(el("p", { class: "empty", text: "Video club illisible : " + e.message })); });
  }

  // Recadrage d'un extrait (zoom 100 à 250 % ; 4:3 et bandes noires épaisses) pour enlever les bandes noires, avec aperçu :
  // l'extrait joue dans la vignette au survol et pendant le réglage. get() : zoom actuel ; set(z) : enregistre (1 = aucun).
  // getP / setP : position du cadre, "X% Y%" (absent = centre) ; le site s'en sert comme transform-origin / background-position.
  // getT / setT (optionnels) : case « aussi sur la vignette » (sinon seul l'extrait est recadré).
  var zoomStopOther = null; // un seul extrait joue à la fois : lancer un aperçu arrête le précédent
  // tch (facultatif) : appelé à chaque changement à la place de tch() (fenêtre d'un film du video club).
  function zoomCtl(thumb, video, get, set, getP, setP, getT, setT, tch) {
    tch = tch || touch;
    var range = el("input", { type: "range", min: "100", max: "250", step: "1", class: "nodirty", value: String(Math.round((get() || 1) * 100)) });
    var lab = el("span", { class: "zval" }), v = null, adjusting = false, drag = null, rootEl = null, armed = false;
    var center = el("button", { class: "zcenter", text: "Recentrer" });
    // Le cadre rouge reste affiché tant qu'on ne clique pas ailleurs (Gus 26/11) : cliquer sur la vidéo, le curseur ou le cadre ne le ferme pas ; un clic
    // en dehors (hors vidéo, hors commandes) le ferme. (Avant, il dépendait du focus du curseur : un clic sur la vidéo hors du cadre le fermait.)
    function outside(e) {
      if (!adjusting) { document.removeEventListener("pointerdown", outside, true); armed = false; return; }
      var t = e.target; if (drag || (rootEl && rootEl.contains(t)) || thumb.contains(t) || frame.contains(t)) return;
      document.removeEventListener("pointerdown", outside, true); armed = false; adjusting = false; apply(); stop();
    }
    function arm() { if (armed) return; armed = true; document.addEventListener("pointerdown", outside, true); }
    // Pendant le réglage : l'extrait entier, et un cadre rouge fin = la partie gardée (taille de la vignette),
    // qu'on déplace en cliquant-glissant (ou au doigt).
    var frame = el("i", { class: "zframe" });
    function pos() { var m = /^([\d.]+)% ([\d.]+)%$/.exec(getP() || ""); return m ? [+m[1], +m[2]] : [50, 50]; }
    function apply() {
      var z = get() || 1, w = 100 / z, p = pos(), o = p[0] + "% " + p[1] + "%";
      lab.textContent = z > 1 ? "Recadrage " + Math.round(z * 100) + " %" : "Recadrage : aucun";
      var onThumb = z > 1 && getT && getT() && !adjusting;
      thumb.style.backgroundSize = onThumb ? z * 100 + "% auto" : "";
      thumb.style.backgroundPosition = onThumb ? o : "";
      if (v) { v.style.transform = adjusting ? "none" : "scale(" + z + ")"; v.style.transformOrigin = o; }
      frame.style.width = frame.style.height = w + "%";
      frame.style.left = p[0] * (100 - w) / 100 + "%";
      frame.style.top = p[1] * (100 - w) / 100 + "%";
      frame.hidden = !adjusting;
      center.hidden = !getP();
      if (adjusting && !frame.parentNode) thumb.appendChild(frame);
    }
    function halt() { adjusting = false; drag = null; if (v) { v.remove(); v = null; } apply(); }
    function play() {
      if (zoomStopOther && zoomStopOther !== halt) zoomStopOther();
      zoomStopOther = halt;
      var m = typeof video === "function" ? video() : video;
      if (v || !m) return;
      v = mkVid(m);
      thumb.appendChild(v); apply();
      var pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
    }
    function stop() { if (v && !adjusting) { v.remove(); v = null; } }
    range.addEventListener("pointerdown", function () { adjusting = true; arm(); play(); apply(); });
    range.addEventListener("input", function () {
      adjusting = true; arm();
      var z0 = get() || 1, z = parseInt(range.value, 10) / 100, p = pos();
      set(z > 1 ? z : undefined);
      // Le cadre grandit ou rétrécit autour de son centre (pas autour de sa position enregistrée).
      if (getP() && z0 > 1 && z > 1) {
        var w0 = 1 / z0, w = 1 / z, c = function (n) { return Math.round(Math.max(0, Math.min(100, n)) * 10) / 10; };
        var x = c(((p[0] / 100 * (1 - w0) + w0 / 2) - w / 2) / (1 - w) * 100), y = c(((p[1] / 100 * (1 - w0) + w0 / 2) - w / 2) / (1 - w) * 100);
        setP(x === 50 && y === 50 ? undefined : x + "% " + y + "%");
      }
      play(); apply(); tch();
    });
    // Déplacement du cadre : le décalage en pixels devient une position de 0 à 100 % (bords compris).
    frame.addEventListener("pointerdown", function (e) {
      var z = get() || 1; if (z <= 1) return;
      e.preventDefault(); frame.setPointerCapture(e.pointerId);
      var r = thumb.getBoundingClientRect(), p = pos();
      drag = { x: e.clientX, y: e.clientY, p: p, sx: r.width * (1 - 1 / z) / 100, sy: r.height * (1 - 1 / z) / 100 };
    });
    frame.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var c = function (n) { return Math.round(Math.max(0, Math.min(100, n)) * 10) / 10; };
      var x = c(drag.p[0] + (e.clientX - drag.x) / drag.sx), y = c(drag.p[1] + (e.clientY - drag.y) / drag.sy);
      setP(x === 50 && y === 50 ? undefined : x + "% " + y + "%"); apply(); tch();
    });
    function endDrag() { if (!drag) return; drag = null; range.focus({ preventScroll: true }); } // le réglage continue
    frame.addEventListener("pointerup", endDrag);
    frame.addEventListener("pointercancel", endDrag);
    center.addEventListener("click", function () { setP(undefined); apply(); tch(); });
    thumb.addEventListener("mouseenter", play);
    thumb.addEventListener("mouseleave", stop);
    // Clic sur l'image : réglage (extrait entier + cadre rouge), comme en touchant le curseur.
    function startAdjust() { if (adjusting) return; adjusting = true; arm(); play(); apply(); setTimeout(function () { range.focus({ preventScroll: true }); }); }
    // Au doigt : seulement un vrai toucher (« click » : pas après un défilement), sinon faire défiler la page sur les vignettes recadrait les films sans le vouloir (Gus 07/12).
    thumb.addEventListener("pointerdown", function (e) { if (e.pointerType === "touch") return; startAdjust(); });
    thumb.addEventListener("click", startAdjust);
    apply();
    var box = el("div", { class: "zoom" }, [lab, range, center]);
    box._show = function () { adjusting = true; arm(); play(); apply(); range.focus({ preventScroll: true }); };
    box._apply = function () { if (!adjusting) range.value = String(Math.round((get() || 1) * 100)); apply(); }; // relit le réglage (fenêtre « edit » fermée) sans recréer les commandes
    rootEl = box;
    if (!setT) return box;
    var cb = el("input", { type: "checkbox", class: "nodirty" }); cb.checked = !!getT();
    // Case cochée ou décochée : extrait arrêté, la vignette (recadrée ou non) se voit tout de suite.
    cb.addEventListener("change", function () { setT(cb.checked || undefined); halt(); tch(); });
    var wrap = el("div", {}, [box, el("label", { class: "zthumb" }, [cb, "Aussi sur la vignette"])]); wrap._apply = box._apply; rootEl = wrap; return wrap;
  }

  // Fiction : cadrage cinémascope (2,39:1) d'un film en 16:9, réglé à part pour la vignette (thumbCrop) et pour l'extrait
  // (snipCrop) = { z, x, y }. Comme le recadrage des fiches : l'image entière, et un cadre rouge = la partie gardée (au format
  // 2,39:1), qu'on fait glisser ; le curseur 100–250 % le rétrécit (agrandissement sur le site). Même calcul que scopeCrop (site).
  var SCOPE = 2.39, SCOPE_H = (16 / 9) / SCOPE; // hauteur du cadre (sans agrandissement), en part de la hauteur de l'image
  function scopeCtl(c, thumb, video) {
    var mode = "thumbCrop", v = null, drag = null;
    var frame = el("i", { class: "zframe" }); thumb.appendChild(frame);
    function stopMine() { if (v) { v.remove(); v = null; } if (mode !== "thumbCrop") { mode = "thumbCrop"; apply(); } }
    function cur(k) { var o = (state.overrides[c.slate] || {})[k || mode] || {}; return { z: o.z || 1, x: o.x === undefined ? 50 : o.x, y: o.y === undefined ? 50 : o.y }; }
    function save(o) {
      var r = function (n) { return Math.round(n * 10) / 10; }, out = {};
      if (o.z > 1) out.z = Math.round(o.z * 100) / 100;
      if (r(o.x) !== 50) out.x = r(o.x);
      if (r(o.y) !== 50) out.y = r(o.y);
      setOverride(c, mode, Object.keys(out).length ? out : undefined); touch();
    }
    var range = el("input", { type: "range", min: "100", max: "250", step: "1", class: "nodirty" });
    var lab = el("span", { class: "zval" }), center = el("button", { class: "zcenter", type: "button", text: "Recentrer" });
    var tabs = el("div", { class: "stabs" });
    [["thumbCrop", "Vignette"], ["snipCrop", "Extrait"]].forEach(function (m) {
      var b = el("button", { type: "button", text: m[1] }); b.dataset.m = m[0];
      b.addEventListener("click", function () { mode = m[0]; apply(); });
      tabs.appendChild(b);
    });
    function apply() {
      var o = cur(), w = 1 / o.z, h = SCOPE_H / o.z;
      var m = typeof video === "function" ? video() : video;
      if (mode === "snipCrop" && m && !v) {
        if (zoomStopOther && zoomStopOther !== stopMine) zoomStopOther(); // un seul extrait joue à la fois
        zoomStopOther = stopMine;
        v = mkVid(m); thumb.insertBefore(v, frame); var pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
      }
      if (mode !== "snipCrop" && v) { v.remove(); v = null; }
      frame.style.width = w * 100 + "%"; frame.style.height = h * 100 + "%";
      frame.style.left = o.x * (1 - w) + "%"; frame.style.top = o.y * (1 - h) + "%";
      [].forEach.call(tabs.children, function (b) { b.classList.toggle("on", b.dataset.m === mode); });
      range.value = String(Math.round(o.z * 100));
      lab.textContent = (mode === "snipCrop" ? "Extrait" : "Vignette") + " · cadre cinémascope" + (o.z > 1 ? " · " + Math.round(o.z * 100) + " %" : "");
      center.hidden = o.z === 1 && o.x === 50 && o.y === 50;
    }
    // Curseur : le cadre rétrécit ou grandit autour de son centre.
    range.addEventListener("input", function () {
      var o = cur(), z = parseInt(range.value, 10) / 100, w0 = 1 / o.z, h0 = SCOPE_H / o.z, w = 1 / z, h = SCOPE_H / z;
      var cx = o.x / 100 * (1 - w0) + w0 / 2, cy = o.y / 100 * (1 - h0) + h0 / 2, cl = function (n) { return Math.max(0, Math.min(100, n)); };
      save({ z: z, x: w < 1 ? cl((cx - w / 2) / (1 - w) * 100) : 50, y: cl((cy - h / 2) / (1 - h) * 100) }); apply();
    });
    center.addEventListener("click", function () { save({ z: 1, x: 50, y: 50 }); apply(); });
    // Déplacement du cadre : le décalage en pixels devient une position de 0 à 100 % (bords compris).
    frame.addEventListener("pointerdown", function (e) {
      e.preventDefault(); frame.setPointerCapture(e.pointerId);
      var r = thumb.getBoundingClientRect(), o = cur();
      drag = { x: e.clientX, y: e.clientY, o: o, sx: r.width * (1 - 1 / o.z), sy: r.height * (1 - SCOPE_H / o.z) };
    });
    frame.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var cl = function (n) { return Math.max(0, Math.min(100, n)); }, o = { z: drag.o.z, x: drag.o.x, y: drag.o.y };
      if (drag.sx > 0) o.x = cl(drag.o.x + (e.clientX - drag.x) / drag.sx * 100);
      if (drag.sy > 0) o.y = cl(drag.o.y + (e.clientY - drag.y) / drag.sy * 100);
      save(o); apply();
    });
    function end() { drag = null; }
    frame.addEventListener("pointerup", end); frame.addEventListener("pointercancel", end);
    apply();
    return el("div", { class: "zoom scopectl" }, [tabs, lab, range, center]);
  }

  // Fond de la liste des chefs op sur téléphone (écran en hauteur) : extrait du 1er film FEATURED, recadré en largeur.
  // On fait glisser la bande rouge (partie visible sur un téléphone) → overrides[<id>].phoneX (0–100, absent = centre),
  // object-position horizontale de #bgvid sur le site. Le recadrage (zoom / zoomPos) du film s'applique aussi.
  var PHONE_A = 9 / 17, VID_A = 16 / 9; // écran de téléphone, extrait
  // Gus 28/12 : le film dont l'extrait joue au survol du nom dans la liste (et en fond de la roulette) se choisit (`state.listFilm`, id du film) dans la section « Film de la liste » ;
  // sans choix = le 1er FEATURED qui a un extrait (comportement d'avant). Un film choisi peut être n'importe quel film de la fiche qui a un extrait.
  function listCands() {
    return slate.clips.filter(function (c) { return c.featured && (vcSnipOf(c) || vcOf(c).snip) && !(state.overrides[c.slate] || {}).hidden; })
      .sort(function (a, b) { return a.featuredOrder - b.featuredOrder; });
  }
  function bgFilm() {
    var w = state.listFilm !== undefined && String(state.listFilm);
    var ch = w && slate.clips.filter(function (c) { return String(c.slate) === w && (vcSnipOf(c) || vcOf(c).snip) && !(state.overrides[c.slate] || {}).hidden; })[0];
    return ch || listCands()[0];
  }
  // Petit onglet déroulant (fermé de base) entre « Identité » et « Films » : film de la liste + son cadrage téléphone.
  function listSection(open) {
    var det = el("details", { class: "listfilm" }); det.open = !!open;
    var cur = bgFilm(), auto = state.listFilm === undefined || !cur || String(cur.slate) !== String(state.listFilm);
    function ttl(c) { return (state.overrides[c.slate] || {}).title || c.title || String(c.slate); }
    det.appendChild(el("summary", { text: "Film de la liste des chefs op" + (cur ? " : " + ttl(cur) + (auto ? " (automatique)" : "") : "") }));
    det.appendChild(el("p", { class: "hint", text: "Son extrait joue au survol du nom dans la liste du site (et en fond de la roulette sur téléphone). Automatique = le 1er film de FEATURED qui a un extrait." }));
    var q = el("input", { type: "search", class: "nodirty", placeholder: "Chercher un film de la fiche…" }), res = el("div", { class: "selres" });
    function find() {
      res.textContent = ""; var w = bnrm(q.value).split(/\s+/).filter(Boolean); if (!w.length) return; var seen = {};
      slate.clips.filter(function (c) { if (seen[c.slate]) return false; seen[c.slate] = 1; return w.every(function (x) { return bnrm(ttl(c) + " " + (c.sub || "")).indexOf(x) > -1; }); }).slice(0, 8).forEach(function (c) {
        var ok = (vcSnipOf(c) || vcOf(c).snip) && !(state.overrides[c.slate] || {}).hidden;
        var b = el("button", { type: "button", class: "selpick", disabled: !ok, on: { click: function () {
          var first = (listCands()[0] || {}).slate; if (c.slate === first) delete state.listFilm; else state.listFilm = c.slate;
          touch(); det.replaceWith(listSection(true)); } } }, [el("strong", { text: ttl(c) }), el("small", { text: ok ? "" : "pas d'extrait" })]);
        res.appendChild(b);
      });
      if (!res.childNodes.length) res.appendChild(el("p", { class: "hint", text: "Aucun film ne correspond." }));
    }
    q.addEventListener("input", find);
    det.appendChild(el("div", { class: "row" }, [q]));
    det.appendChild(res);
    if (!auto) det.appendChild(el("button", { type: "button", class: "btn ghost", text: "Revenir à l'automatique", on: { click: function () { delete state.listFilm; touch(); det.replaceWith(listSection(true)); } } }));
    if (cur && state !== spot && state !== fic) {
      // Recadrage ordinateur (même réglage que sur la carte du film : video club) puis recadrage téléphone (zoom à part)
      var lw = el("div", { class: "film listzoom" }), th = el("div", { class: "thumb" }); th.style.backgroundImage = vcImg(cur) ? 'url("' + imgShow(vcImg(cur)) + '")' : "";
      lw.appendChild(th);
      lw.appendChild(zoomCtl(th, function () { var h = (state.overrides[cur.slate] || {}).hover; return vcSnipOf(cur) || (h && h.video); }, function () { var cr = vcCrop(cur); return cr ? cr.z : undefined; }, function (z) { vcSetCrop(cur, "z", z); },
        function () { var cr = vcCrop(cur); return cr ? cr.x + "% " + cr.y + "%" : undefined; }, function (p) { vcSetCrop(cur, "pos", p); },
        function () { var cr = vcCrop(cur); return cr ? cr.t : undefined; }, function (t) { vcSetCrop(cur, "t", t); }, function () {}));
      det.appendChild(el("span", { class: "label", text: "Recadrage ordinateur" })); det.appendChild(lw);
      det.appendChild(el("span", { class: "label", text: "Recadrage téléphone" })); det.appendChild(filmPhoneCtl(cur));
    }
    else det.appendChild(el("p", { class: "hint", text: "Aucun film de la fiche n'a encore d'extrait." }));
    return det;
  }
  // Vidéo d'aperçu : un extrait (adresse) ou un passage d'un film complet ({ src, start, end }) lu en boucle, sans le son.
  function mkVid(m, poster) {
    var seg = typeof m === "object" && m;
    var v = el("video", { muted: true, loop: !seg, playsinline: true, autoplay: true, poster: poster, src: seg ? m.src + "#t=" + m.start : m });
    v.muted = true;
    if (seg && m.parts && m.parts.length > 1) { // montage (accueil) : les blocs l'un après l'autre, en boucle, sans image en trop (même principe que la fenêtre de montage)
      var pi = 0, P = m.parts, FRm = 1 / 25, hold = false, FPSm = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60], lastM = null;
      var jump = function () { pi = (pi + 1) % P.length; v.addEventListener("seeked", function w() { v.removeEventListener("seeked", w); hold = false; var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }); v.currentTime = P[pi].s + FRm * .25; };
      var fin = function (e, mt) { hold = true; v.pause(); var go = function () { setTimeout(function () { if (v.isConnected) jump(); else hold = false; }, FRm * 1000); };
        if (mt < e - FRm * .99) { v.addEventListener("seeked", function w() { v.removeEventListener("seeked", w); go(); }); v.currentTime = Math.max(P[pi].s, e - .001); } else go(); };
      var cbm = function (now, mm) {
        if (lastM !== null) { var d = Math.abs(mm.mediaTime - lastM); if (d > .008 && d < .06) { var f = 1 / d, best = FPSm.reduce(function (x, c) { return Math.abs(c - f) < Math.abs(x - f) ? c : x; }, FPSm[0]); if (Math.abs(best - f) / best < .12) FRm = 1 / best; } } lastM = mm.mediaTime;
        if (v.isConnected || !v._seen) { if (v.isConnected) v._seen = true; v.requestVideoFrameCallback(cbm); }
        if (hold || v.paused) return; var q = P[pi], e = q.s + q.d; if (mm.mediaTime >= e - FRm * 2.05 && mm.mediaTime < e + 1) fin(e, mm.mediaTime);
      };
      var endTm = 0, armM = function () { clearTimeout(endTm); if (hold || v.paused || !v.isConnected) return; var q = P[pi], e = q.s + q.d, dt = (e - FRm * 1.5 - v.currentTime) / (v.playbackRate || 1); if (!(dt > 0)) return;
        endTm = setTimeout(function () { if (!hold && !v.paused && P[pi] === q && v.currentTime < e) fin(e, v.currentTime); }, dt * 1000); }; // minuteur de précision (comme dans la fenêtre de montage)
      ["playing", "seeked"].forEach(function (n) { v.addEventListener(n, armM); });
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(cbm);
      v.addEventListener("timeupdate", function () { if (hold) return; var q = P[pi]; if (!v.paused && v.currentTime >= q.s + q.d + .03) { pi = (pi + 1) % P.length; v.currentTime = P[pi].s; } }); // secours
      v.addEventListener("loadedmetadata", function () { pi = 0; v.currentTime = P[0].s; });
    } else if (seg) v.addEventListener("timeupdate", function () { if (v.currentTime >= m.end || v.currentTime < m.start - .5) v.currentTime = m.start; });
    return v;
  }
  // Cadrage sur téléphone (écran en hauteur) d'un extrait affiché en plein écran : on fait glisser la bande rouge
  // (partie visible sur un téléphone) → phoneX (0–100, absent = centre) = object-position horizontale sur le site.
  // Le recadrage (zoom / zoomPos) s'applique aussi. o : { label, hint, poster, get(k), setX(v), media() }.
  function phoneCtl(o) {
    var btn = el("button", { type: "button", class: "pbtn", text: o.label });
    var box = el("div", { class: "pframe" }); box.hidden = true;
    var stage = el("div", { class: "pstage" }), band = el("i", { class: "pband" }), phone = el("div", { class: "pphone" });
    var center = el("button", { type: "button", class: "zcenter", text: "Recentrer" });
    var v1 = null, v2 = null, drag = null;
    function zp() { var m = /^([\d.]+)% ([\d.]+)%$/.exec(o.get("zoomPos") || ""); return m ? [m[1] / 100, m[2] / 100] : [.5, .5]; }
    // Points de cadrage (Gus 28/12) : `phoneXs` = [{ t, x }] (t en secondes depuis le début de l'extrait) ; avant le 1er point, c'est `phoneX`.
    var seg0 = typeof o.media() === "object" && o.media(), canPts = !!o.setPts && !(seg0 && seg0.parts && seg0.parts.length > 1);
    function pts() { return (o.get("phoneXs") || []).slice().sort(function (a, b) { return a.t - b.t; }); }
    function tnow() { var v = v2 || v1; return v ? Math.max(0, v.currentTime - (seg0 ? seg0.start : 0)) : 0; }
    function act() { var r = null; pts().forEach(function (q) { if (tnow() >= q.t - .02) r = q; }); return r; }
    function px() { var a = canPts && act(); if (a) return a.x / 100; return o.get("phoneX") !== undefined ? o.get("phoneX") / 100 : .5; }
    function apply() {
      var z = o.get("phoneZoom") !== undefined ? Math.max(1, o.get("phoneZoom")) : o.get("zoom") > 1 ? o.get("zoom") : 1, q = zp(), p = px(), a = PHONE_A; // zoom téléphone séparé (montage de l'accueil), sinon le même qu'ordinateur
      var x0 = q[0] * a * (1 - 1 / z), u0 = (x0 + (VID_A - a) * p) / VID_A;
      band.style.left = u0 * 100 + "%"; band.style.width = a / z / VID_A * 100 + "%";
      band.style.top = q[1] * (1 - 1 / z) * 100 + "%"; band.style.height = 100 / z + "%";
      if (v2) { v2.style.objectPosition = p * 100 + "% 50%"; v2.style.transform = "scale(" + z + ")"; v2.style.transformOrigin = q[0] * 100 + "% " + q[1] * 100 + "%"; }
      center.hidden = o.get("phoneX") === undefined;
    }
    // Liste des points + bouton « Ajouter un point ici »
    var pbox = el("div", { class: "ppts" }), padd = el("button", { type: "button", class: "zcenter padd", text: "Ajouter un point ici (touche I)" });
    function plist() {
      pbox.textContent = ""; if (!canPts) { pbox.appendChild(el("p", { class: "hint", text: "Points de cadrage indisponibles pour un extrait en plusieurs passages." })); padd.hidden = true; return; }
      pts().forEach(function (q, i) {
        var go = el("button", { type: "button", class: "zcenter", text: q.t.toFixed(1) + " s : " + Math.round(q.x) + " %", on: { click: function () { var v = v2 || v1; if (v) { v.currentTime = (seg0 ? seg0.start : 0) + q.t + .01; v.pause(); } apply(); } } });
        var del = el("button", { type: "button", class: "zcenter pdel", text: "Supprimer", title: "Supprimer ce point", on: { click: function () { o.setPts(pts().filter(function (z) { return z !== q && z.t !== q.t; })); plist(); apply(); touch(); } } });
        pbox.appendChild(el("span", { class: "ppt" }, [go, del]));
      });
    }
    function onKey(e) { // touche I = ajouter un point à l'instant de l'extrait (hors saisie de texte)
      if (box.hidden || e.metaKey || e.ctrlKey || e.altKey || !/^[iI]$/.test(e.key) || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || "")) return;
      if (!box.isConnected) { document.removeEventListener("keydown", onKey); return; }
      if (canPts) { e.preventDefault(); padd.click(); }
    }
    document.addEventListener("keydown", onKey);
    padd.addEventListener("click", function () {
      var t = Math.round(tnow() * 10) / 10, x = Math.round(px() * 1000) / 10, l = pts().filter(function (q) { return q.t !== t; }); l.push({ t: t, x: x });
      o.setPts(l); plist(); apply(); touch();
    });
    function close() { box.hidden = true; if (v1) { v1.remove(); v2.remove(); v1 = v2 = null; } }
    btn.addEventListener("click", function () {
      if (!box.hidden) { close(); return; }
      if (zoomStopOther && zoomStopOther !== close) zoomStopOther();
      zoomStopOther = close;
      box.hidden = false; v1 = mkVid(o.media(), o.poster); v2 = mkVid(o.media(), o.poster);
      stage.insertBefore(v1, band); phone.appendChild(v2); apply();
    });
    band.addEventListener("pointerdown", function (e) { e.preventDefault(); band.setPointerCapture(e.pointerId); drag = { x: e.clientX, p: px(), w: stage.getBoundingClientRect().width }; });
    band.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var p = drag.p + (e.clientX - drag.x) / drag.w * VID_A / (VID_A - PHONE_A);
      p = Math.round(Math.max(0, Math.min(1, p)) * 1000) / 10;
      var a = canPts && act();
      if (a) o.setPts(pts().map(function (q) { return q === a || q.t === a.t ? { t: q.t, x: p } : q; })); else o.setX(p === 50 ? undefined : p);
      apply(); plist(); touch();
    });
    band.addEventListener("pointerup", function () { drag = null; });
    band.addEventListener("pointercancel", function () { drag = null; });
    center.addEventListener("click", function () { o.setX(undefined); apply(); touch(); });
    // Zoom téléphone séparé de celui de l'ordinateur (Gus 28/12) : `phoneZoom` ; absent = le même qu'ordinateur.
    var zbox = null;
    if (o.setZoom) {
      var zr = el("input", { type: "range", min: "100", max: "250", step: "1", class: "nodirty" }), zl = el("span", { class: "zval" }), same = el("button", { type: "button", class: "zcenter", text: "Comme l'ordinateur" });
      var zcur = function () { var pz = o.get("phoneZoom"); return pz !== undefined ? Math.max(1, pz) : o.get("zoom") > 1 ? o.get("zoom") : 1; };
      var zpaint = function () { zr.value = String(Math.round(zcur() * 100)); zl.textContent = "Zoom téléphone " + Math.round(zcur() * 100) + " %" + (o.get("phoneZoom") === undefined ? " (comme l'ordinateur)" : ""); same.hidden = o.get("phoneZoom") === undefined; };
      zr.addEventListener("input", function () { o.setZoom(Math.round(zr.value) / 100); zpaint(); apply(); touch(); });
      same.addEventListener("click", function () { o.setZoom(undefined); zpaint(); apply(); touch(); });
      zpaint(); zbox = el("div", { class: "zoom" }, [zl, zr, same]);
    }
    stage.appendChild(band);
    box.appendChild(el("p", { class: "hint", text: o.hint }));
    box.appendChild(el("div", { class: "prow" }, [stage, phone]));
    box.appendChild(center); box.appendChild(padd); box.appendChild(pbox); plist(); if (zbox) box.appendChild(zbox);
    ["timeupdate", "seeked"].forEach(function (n) { stage.addEventListener(n, apply, true); phone.addEventListener(n, apply, true); }); // la bande suit le point en cours quand on lit l'extrait
    apply();
    var wrap = el("div", { class: "pctl" }, [btn, box]);
    wrap._open = function () { if (box.hidden) btn.click(); };
    return wrap;
  }
  // Extrait d'un film tel que le site le lit : extrait exporté, sinon le montage en blocs (lu dans le film complet), sinon l'extrait de la page.
  function bgExtract(c) {
    var e = vcOf(c), full = e.full || c.full;
    if (e.snipVideo || (e.snip && e.snip.v && (!e.snip.vf || !full || e.snip.vf === full)) || (typeof e.video === "string" && e.video)) return vcSnipOf(c);
    if (e.snip && full) return { src: full, start: e.snip.s, end: e.snip.s + e.snip.d, parts: e.snip.parts && e.snip.parts.length > 1 ? e.snip.parts : undefined };
    return c.video;
  }
  function filmPhoneCtl(c) {
    return phoneCtl({
      label: "Cadrage téléphone (fond de la liste)", poster: vcImg(c),
      hint: "Faites glisser la bande rouge : c'est la partie de l'extrait visible en fond de la liste sur téléphone. Pour changer de position à un plan précis : mettez l'extrait en pause à cet instant, cliquez sur « Ajouter un point ici », puis glissez la bande (elle règle le point en cours).",
      get: function (k) { // zoom / cadrage ordinateur : ceux du video club (ce que lit le site), sinon ceux de la page
        var cr = (k === "zoom" || k === "zoomPos") && vcCrop(c); if (cr) return k === "zoom" ? cr.z : cr.x + "% " + cr.y + "%";
        return (state.overrides[c.slate] || {})[k]; },
      setX: function (v) { setOverride(c, "phoneX", v); },
      setZoom: function (v) { setOverride(c, "phoneZoom", v); },
      setPts: function (l) { setOverride(c, "phoneXs", l && l.length ? l : undefined); },
      media: function () { return bgExtract(c); } // l'extrait ACTUEL du video club (celui du site), pas le vieil extrait de 30 s de la page (Gus 30/11)
    });
  }

  // Une seule source pour la vignette, l'extrait et le recadrage d'un film (Gus 25/11) : le video club (data/bibli/edits.json).
  // Les fiches (et spotlight, fiction) les lisent et les écrivent là ; le site les applique par-dessus les pages. Le titre reste
  // propre à chaque page. vcFilms = edits.json lu à l'ouverture de la page ; vcKey = clé du film (« s<id Slate> » ou clé d'un import).
  var vcFilms = {}, vcTodo = {};
  var vcMetaF = {}; // meta.json (robot) : client de chaque film des pages
  function vcMeta(c) { var m = vcMetaF[String(c.slate)]; return m && m.client || ""; }
  var vcLib = {}; // library.json (video club) : sert aux vidéos d'un même import
  function vcLoad() {
    var pr = vcLoad0(); pr.then(function () { setTimeout(function () { bibLoad().catch(function () {}); }, 600); }); // le video club se charge en avance : « edit » s'ouvre tout de suite
    return pr;
  }
  function vcLoad0() {
    return Promise.all([readFile(BIB_EDITS).then(function (o) { vcFilms = (o && o.films) || {}; }, function () { vcFilms = {}; }),
      readFile("data/bibli/meta.json").then(function (o) { vcMetaF = (o && o.films) || {}; }, function () { vcMetaF = {}; }),
      readFile(BIB_LIB).then(function (l) { vcLib = {}; ((l && l.items) || []).forEach(function (it) { vcLib[it.key] = it; }); }, function () { vcLib = {}; })]);
  }
  // Vidéos importées ensemble avec ce film (Gus 26/11) : le site les montre sous lui ; ici on les montre aussi (lignes de la carte), dans l'ordre du lot.
  // Dès qu'on y touche (ordre, masquer), la carte garde sa propre liste (overrides[id].extras) : propre à cette page.
  function vcGroupRows(c) {
    var me = vcLib[vcKey(c.slate)]; if (!me || !me.grp) return null;
    var ms = Object.keys(vcLib).map(function (k) { return vcLib[k]; }).filter(function (x) { return x.grp === me.grp && x.key !== me.key; }).sort(function (a, b) { return (a.gi || 0) - (b.gi || 0); });
    var ce = vcOf(c).extras || [];
    var rows = ms.map(function (m) { var n = extraFromFilm(Object.assign({}, m, vcFilms[m.key] || {})); n.auto = true; var h = ce.filter(function (x) { return x.key === m.key; })[0]; if (h && h.hide) n.hide = h.hide.slice(); return n; }).filter(function (n) { return n.full || n.video; });
    return rows.length ? rows : null;
  }
  // Film ajouté à la page pendant son encodage (Gus 27/11 : « Sans vidéo » alors que le film est prêt dans le video club) : la page garde la copie
  // faite à ce moment-là (vignette provisoire, ni film ni extrait). À l'ouverture, ce qui manque est repris du video club (library.json) ;
  // enregistré avec la prochaine publication. Le site fait pareil de son côté.
  function vcHeal(clips) {
    (clips || []).forEach(function (c) {
      var k = vcKey(c.slate), l = vcLib[k]; if (!l || /^s\d+$/.test(k)) return;
      if (!c.full && l.full) c.full = l.full;
      var sv = (l.snip && l.snip.v) || l.video; if (!c.video && sv) c.video = sv;
      if (l.img && (!c.img || /\/depot\//.test(c.img))) c.img = l.img;
    });
  }
  function vcKey(id) { return /^\d+$/.test(String(id)) ? "s" + id : String(id); }
  function vcOf(c) { return vcFilms[vcKey(c.slate)] || {}; }
  // « C » orange (Gus 24/12) : extrait fait par le robot (`snip.by = "claude"`, tools/extraits.py). Il disparaît dès qu'on refait l'extrait
  // à la main : le nouveau passage (ou le mp4 importé, `snipVideo`) n'a plus la marque.
  function byClaude(e) { return !!(e && e.snip && e.snip.by === "claude" && !e.snipVideo); }
  function claudeMark(title) { return el("span", { class: "cmark", text: "C", title: title }); }
  function vcImg(c) { var e = vcOf(c); return e.img || c.img; }
  function vcSnipOf(c) { var e = vcOf(c); return e.snipVideo || (e.snip && e.snip.v) || (typeof e.video === "string" && e.video) || c.video; }
  // Recadrage : celui du video club ({ z, x, y, t } ; null = aucun), sinon celui de la page (overrides zoom, zoomPos, zoomThumb).
  function vcCrop(c) {
    var e = vcOf(c); if (e.crop !== undefined) return e.crop;
    var o = state.overrides[c.slate] || {}; if (!(+o.zoom > 1)) return c.crop && +c.crop.z > 1 ? c.crop : null;
    var m = String(o.zoomPos || "").match(/(-?[\d.]+)%\s+(-?[\d.]+)%/);
    return { z: +o.zoom, x: m ? +m[1] : 50, y: m ? +m[2] : 50, t: !!o.zoomThumb };
  }
  function vcSetCrop(c, k, v) {
    var cr = Object.assign({ z: 1, x: 50, y: 50, t: false }, vcCrop(c) || {});
    if (k === "z") cr.z = v || 1;
    else if (k === "pos") { var m = String(v || "").match(/(-?[\d.]+)%\s+(-?[\d.]+)%/); cr.x = m ? +m[1] : 50; cr.y = m ? +m[2] : 50; }
    else cr.t = !!v;
    vcPatch(c.slate, { crop: cr.z > 1 ? cr : null });
  }
  function vcPatch(id, fields) {
    var k = vcKey(id), e = vcFilms[k] = Object.assign({}, vcFilms[k]);
    Object.keys(fields).forEach(function (f) { e[f] = fields[f]; });
    vcTodo[k] = Object.assign(vcTodo[k] || {}, fields); soon("vcPatch", vcSave, 1200);
    // Le video club en mémoire est mis à jour sur place (avant, on le jetait : le bouton « edit » suivant devait tout relire, Gus 26/11).
    if (bibCache) {
      var bf = bibCache.films.filter(function (x) { return x.key === k; })[0];
      if (bf && Object.keys(fields).every(function (x) { return fields[x] !== undefined && BIB_EK.indexOf(x) > -1; })) { bibApply(bf, fields); bibHay(bf); } else bibCache = null;
    }
  }
  function vcSave() {
    var todo = vcTodo, keys = Object.keys(todo); vcTodo = {};
    if (!keys.length || !canWeb) return;
    return commit([{ path: BIB_EDITS, edit: function (t) {
      var o = t ? JSON.parse(t) : { films: {} }; o.films = o.films || {};
      keys.forEach(function (k) { o.films[k] = Object.assign({}, o.films[k], todo[k]); });
      return json(o);
    } }], "Video club : retouches de " + keys.length + " film" + (keys.length > 1 ? "s" : "") + " (admin, " + (user && user.login || "") + ")")
      .catch(function (e) { keys.forEach(function (k) { vcTodo[k] = Object.assign({}, todo[k], vcTodo[k]); }); alert("Recadrage pas enregistré : " + e.message); });
  }
  // Crédits (Gus 25/11 : même principe, sauf le titre) : réal, prod, chefs op et rôles vivent dans le video club (dir, prod, dops,
  // roles). La carte montre les crédits tels que le site les affiche (même calcul que vcApply d'app.js) et les réécrit dans le video
  // club quand on les change ; les lignes en plus (3e ligne et suivantes, hors chefs op et rôles) restent celles de la page (sub).
  var VC_DOP = /^(?:co-)?dop\.?\s+/i;
  function vcNm(n) { return String(n || "").split(",")[0].trim(); }
  // Nom tel qu'il s'affiche dans les crédits, avec son sigle (AFC, SBC…) quand le chef op a une page (Gus 27/11) ; vcSep : « Nom, AFC & Nom2 » (la virgule avant un sigle fait partie du nom).
  var vcSep = /\s*&\s*|\s*,\s*(?![A-Z]{2,5}\b)/;
  function vcShow(n) { var k = bnrm(vcNm(n)), d = ((index && index.dps) || []).filter(function (x) { return bnrm(vcNm(x.name)) === k; })[0]; return d ? d.name : n; }
  function vcCredits(c) {
    var e = vcOf(c), multi = state === spot || state === fic, l = String(val(c, "sub") || "").split("\n").map(function (x) { return x.trim(); });
    var plain = l.filter(function (x) { return x && !VC_DOP.test(x); }), was = [];
    l.filter(function (x) { return VC_DOP.test(x); }).forEach(function (x) { was = was.concat(x.replace(VC_DOP, "").split(vcSep)); });
    var lines = [e.dir !== undefined ? e.dir : plain[0] || "", e.prod !== undefined ? e.prod : plain[1] || ""], extra = plain.slice(2), rl = [];
    if (multi) { if (!["dir", "prod"].some(function (k) { return e[k] !== undefined; })) return { text: val(c, "sub"), extra: extra, roleLines: rl }; }
    else {
      if (!["dir", "prod", "dops", "roles"].some(function (k) { return e[k] !== undefined; })) return { text: val(c, "sub"), extra: extra, roleLines: rl };
      var me = bnrm(vcNm(state.name)), dops = (e.dops ? e.dops.slice() : [state.name].concat(was)).filter(Boolean), ro = {};
      Object.keys(e.roles || {}).forEach(function (n) { if (e.roles[n]) ro[bnrm(vcNm(n))] = e.roles[n]; });
      var main = dops.filter(function (n) { return !ro[bnrm(vcNm(n))]; }), oth = dops.filter(function (n) { return ro[bnrm(vcNm(n))]; });
      if (ro[me]) { if (main.length) lines.push("DoP " + main.map(vcShow).join(" & ")); }
      else { var co = main.filter(function (n) { return bnrm(vcNm(n)) !== me; }); if (co.length) lines.push("co-DoP " + co.map(vcShow).join(" & ")); }
      oth.forEach(function (n) { var x = ro[bnrm(vcNm(n))] + " " + vcShow(n); rl.push({ line: x, name: n, role: ro[bnrm(vcNm(n))] }); lines.push(x); });
    }
    var out = lines.concat(extra).filter(Boolean); if (!lines[0] && lines[1]) out.unshift(""); // pas de réal mais une prod : la 1re ligne reste vide (sinon la prod serait relue comme le réal)
    return { text: out.join("\n"), extra: extra, roleLines: rl };
  }
  // Texte de la carte → video club (dir, prod ; fiches : chefs op et rôles) + lignes en plus dans la page.
  function vcSetCredits(c, text) {
    var cur = vcCredits(c), e = vcOf(c), multi = state === spot || state === fic, l = String(text || "").split("\n").map(function (x) { return x.trim(); });
    var keptRoles = {}, dopLine = null, plain = [];
    // Lignes « réal » puis « prod » par POSITION (Gus 09/12 : un producteur seul sur la 2e ligne devenait le réal parce que la ligne vide du réal était oubliée) :
    // la 1re ligne ordinaire = réal, la 2e = prod, même vides ; les lignes en plus (3e et suivantes) ne comptent que si elles ne sont pas vides.
    l.forEach(function (x) {
      if (x) {
        var r = cur.roleLines.filter(function (y) { return y.line === x; })[0];
        if (r && !multi) { keptRoles[r.name] = r.role; return; }
        if (VC_DOP.test(x) && !multi) { dopLine = x; return; }
      }
      if (x || plain.length < 2) plain.push(x);
    });
    var patch = { dir: plain[0] || "", prod: plain[1] || "" };
    plain = plain.slice(0, 2).concat(plain.slice(2).filter(Boolean));
    if (!multi) {
      var names = dopLine ? dopLine.replace(VC_DOP, "").split(vcSep).filter(Boolean) : [], me = bnrm(vcNm(state.name));
      // Chef op de la page : toujours crédité (rôle gardé s'il en avait un) ; « DoP X » quand il a un rôle, sinon « co-DoP X ».
      var all = [state.name].concat(names.filter(function (n) { return bnrm(vcNm(n)) !== me; }));
      Object.keys(keptRoles).forEach(function (n) { if (!all.some(function (x) { return bnrm(vcNm(x)) === bnrm(vcNm(n)); })) all.push(n); });
      var meRole = Object.keys(e.roles || {}).filter(function (n) { return bnrm(vcNm(n)) === me && e.roles[n]; })[0];
      if (meRole) keptRoles[meRole] = e.roles[meRole];
      patch.dops = all; patch.roles = Object.keys(keptRoles).length ? keptRoles : undefined;
    }
    vcPatch(c.slate, patch);
    var extra = plain.slice(2), base = String(val(c, "sub") || "").split("\n").map(function (x) { return x.trim(); }).filter(function (x) { return x && !VC_DOP.test(x); });
    // Lignes en plus : gardées dans la page, derrière ses deux premières lignes (réal, prod) qui ne servent plus que de secours.
    setOverride(c, "sub", [base[0] || patch.dir, base[1] || patch.prod].concat(extra).filter(Boolean).join("\n"));
  }
  // Bouton « edit » d'un film (Gus 26/11) : la fenêtre du video club (vignette, extrait, recadrage…), par-dessus la page.
  function vcEditBtn(c, after) {
    return el("button", { type: "button", class: "vcedit", text: "edit", title: "Vignette, extrait, recadrage… (fenêtre du video club : vaut pour tout le site)", on: { pointerdown: function (e) { e.stopPropagation(); }, click: function (e) {
      e.stopPropagation(); flushSaves();
      var btn = e.currentTarget, lab0 = btn.textContent; btn.textContent = "…"; btn.disabled = true; var back = function () { btn.textContent = lab0; btn.disabled = false; }; // retour visuel pendant l'ouverture
      showBibli({ key: vcKey(c.slate), opened: back, ctx: state === fic ? "fiction" : state === spot ? "spotlight" : (state && state.slug) || "club", done: function (f) {
        // Valeurs de la fenêtre reprises tout de suite (enregistrées dans edits.json par la fenêtre elle-même).
        if (f) { var x = vcFilms[vcKey(c.slate)] = Object.assign({}, vcFilms[vcKey(c.slate)]); ["img", "crop", "snip", "snipVideo", "video", "full"].forEach(function (k) { if (f[k] !== undefined) x[k] = f[k]; });
          // Stills et vidéos dessous modifiés dans la fenêtre (Gus 09/12) : la page les reprend aussi, sinon elle travaillait sur l'ancienne liste (stills invisibles, vidéo ajoutée ensuite écrasée).
          if (f._orig && JSON.stringify(f.extras || null) !== JSON.stringify(f._orig.extras || null)) x.extras = f.extras ? JSON.parse(JSON.stringify(f.extras)) : null;
          // Crédits (réal, prod, chefs op, rôles) et types modifiés dans la fenêtre (Gus 09/12) : la carte les montre dès la fermeture, sans recharger la page.
          // Seulement ce qui a vraiment changé dans la fenêtre (f._orig = valeurs des pages avant retouche) : le reste continue de venir de la page.
          if (f._orig) ["dir", "prod", "dops", "roles", "types"].forEach(function (k) {
            if (JSON.stringify(f[k] === undefined ? null : f[k]) === JSON.stringify(f._orig[k] === undefined ? null : f._orig[k])) return;
            if (f[k] === undefined) delete x[k]; else x[k] = JSON.parse(JSON.stringify(f[k]));
          }); }
        back(); after();
        // Extrait / vignette demandés au robot et pas encore prêts à la fermeture (Gus 09/12 : la fiche gardait l'ancien extrait) : on relit edits.json toutes les 6 s
        // (le résultat est rangé par la fenêtre ou par le video club) et la carte se met à jour dès qu'il est là.
        var kk = vcKey(c.slate);
        (function watch(n) {
          if (!btn.isConnected || n > 150) return;
          var p0 = (vcFilms[kk] || {}).pend; if (n === 0 && !p0 && !(f && f.pend)) return;
          readFile(BIB_EDITS).then(function (o) {
            var e = o && o.films && o.films[kk]; if (!btn.isConnected) return;
            if (e) { var was = JSON.stringify([vcFilms[kk] && vcFilms[kk].snipVideo, vcFilms[kk] && vcFilms[kk].snip, vcFilms[kk] && vcFilms[kk].img]); vcFilms[kk] = Object.assign({}, e, vcTodo[kk] || {}); if (was !== JSON.stringify([e.snipVideo, e.snip, e.img])) after(); }
            if (e && e.pend) setTimeout(function () { watch(n + 1); }, 6000);
          }, function () {});
        })(0);
      } });
    } } });
  }

  function filmCard(c) {
    var card = el("div", { class: "film" });
    var thumb = el("div", { class: "thumb" });
    function paintThumb() { var u = vcImg(c); thumb.style.backgroundImage = u ? 'url("' + imgShow(u) + '")' : ""; }
    paintThumb();
    var chips = el("div", { class: "chips" });
    thumb.appendChild(chips);
    // Snippet Slate (extrait d'aperçu) : petite pastille en haut à droite, pleine = extrait présent, vide = pas encore d'extrait
    // (vidéo à « snipper » sur Slate, puis « Relire le bundle »). Gus 03/11.
    if (c.full || c.video) {
      // Pastille d'extrait (comme dans le video club) : verte = extrait prêt, orange = choisi mais pas encore exporté, orange qui clignote = en cours d'export, grise = pas d'extrait
      var ve = vcOf(c), exOk = function () { var e = vcOf(c); return c.video || e.snipVideo || (e.snip && e.snip.v); };
      var mark = el("span", { class: "snipmark" });
      var paintMark = function () { var e = vcOf(c), w = e.pend && e.pend.snip, o = e.snip && !(e.snip.v || e.snipVideo) && !c.video; mark.className = "snipmark" + (w ? " wait" : o ? " old" : exOk() ? " on" : ""); mark.title = w ? "Extrait en cours d'export…" : o ? "Extrait choisi, pas encore exporté" : exOk() ? "Extrait présent" : "Pas d'extrait";
        if (cm) { cm.remove(); cm = null; }
        if (byClaude(e)) { cm = claudeMark("Extrait fait par Claude" + (e.snip.check ? " : à vérifier" : "")); thumb.appendChild(cm); } };
      var cm = null;
      paintMark(); thumb.appendChild(mark);
      // Pas d'extrait : un petit ciseau sous la pastille ouvre directement la fenêtre de montage ; « Exporter » enregistre et demande l'extrait au robot (la pastille clignote puis passe au vert).
      var full0 = ve.full || c.full;
      if (full0 && !exOk() && !ve.snip) {
        var cut = el("button", { type: "button", class: "snipcut", title: "Faire l'extrait (fenêtre de montage)", text: "✂", on: { click: function (ev) {
          ev.stopPropagation(); ev.preventDefault(); cut.disabled = true; var tv = el("video", { preload: "metadata", muted: true }), done = function () { cut.disabled = false; };
          tv.addEventListener("loadedmetadata", function () {
            var dur = tv.duration || 0; tv.removeAttribute("src"); done(); if (!dur) { alert("Durée de la vidéo illisible."); return; }
            montageWin([{ key: "f" + c.slate, title: c.title || "Film", full: full0, dur: dur }], { mode: "snip", max: 30, name: c.title, onSave: function (ps) {
              var sn = ps.length > 1 || ps[0].c ? { s: ps[0].s, d: ps[0].d, parts: ps } : { s: ps[0].s, d: ps[0].d }, id = encId();
              vcPatch(c.slate, { snip: sn }); paintMark(); cut.remove();
              encAsk("rapide", [{ id: id, kind: "snip", src: full0, s: sn.s, d: sn.d, parts: sn.parts }]).then(function (path) {
                vcPatch(c.slate, { pend: Object.assign({}, vcOf(c).pend || {}, { snip: { path: path, id: id, s: sn.s, d: sn.d, pj: JSON.stringify(sn.parts || null), from: full0 } }) }); paintMark();
                return encWait(path, 3000, 900000).then(function (jobs) {
                  var j = jobs.filter(function (y) { return y.id === id; })[0] || {}, cs = vcOf(c).snip;
                  if (j.answer && cs && cs.s === sn.s && cs.d === sn.d) vcPatch(c.slate, { snip: Object.assign({}, cs, { v: j.answer.video, vf: full0 }), pend: undefined }); else vcPatch(c.slate, { pend: undefined });
                  paintMark();
                });
              }).catch(function (e) {
                // Robot lent (Gus 09/12 : ffmpeg a mis 30 min à s'installer) : la demande reste « en attente » dans edits.json et le video club
                // la range dès que la réponse arrive. On ne l'efface que si la demande n'a pas pu être envoyée.
                if (vcOf(c).pend && vcOf(c).pend.snip && vcOf(c).pend.snip.id === id) { paintMark(); alert("Le robot d'encodage est lent : l'extrait s'appliquera tout seul quand il sera prêt (ouvrir le video club pour le ranger)."); return; }
                vcPatch(c.slate, { pend: undefined }); paintMark(); alert("Extrait pas exporté : " + e.message);
              });
            } });
          });
          tv.addEventListener("error", function () { done(); alert("La vidéo ne se lit pas : montage impossible."); });
          tv.src = full0;
        } } });
        // la vignette ouvre le recadrage au clic / au toucher : le ciseau garde ces gestes pour lui
        ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "dblclick"].forEach(function (n) { cut.addEventListener(n, function (ev) { ev.stopPropagation(); }); });
        thumb.appendChild(cut);
      }
    }
    var title = el("input", { type: "text", value: val(c, "title") });
    var sub = el("textarea", { rows: 2, title: "Crédits : enregistrés dans le video club (valent pour tout le site) ; le titre reste propre à la page" }); sub.value = vcCredits(c).text;
    var hide = el("button", {}), reset = el("button", { text: "Rétablir" });
    function sync() {
      var o = state.overrides[c.slate] || {};
      card.className = "film" + (state === fic ? " scope" : "") + (o.hidden ? " hidden" : "") + (o.title !== undefined || o.sub !== undefined ? " edited" : "");
      hide.textContent = o.hidden ? "Afficher" : "Masquer";
      reset.hidden = !(o.title !== undefined || o.sub !== undefined);
      chips.textContent = "";
      if (state === spot || state === fic) { if (c.artists && c.artists.length) chips.appendChild(el("span", { class: "chip", text: c.artists.join(" & ") })); } // spotlight, fiction : chef op crédité
      else if (c.featured) chips.appendChild(el("span", { class: "chip", text: "Featured " + c.featuredOrder }));
      if (!c.full && !c.video) chips.appendChild(el("span", { class: "chip", text: "Sans vidéo" }));
      var xs = extrasOf(o), ns = xs.filter(function (x) { return x.stills; }).length;
      if (ns) chips.appendChild(el("span", { class: "chip", text: ns > 1 ? ns + " galeries" : "Stills" }));
      if (xs.length > ns) chips.appendChild(el("span", { class: "chip", text: "+ " + (xs.length - ns) + " vidéo" + (xs.length - ns > 1 ? "s" : "") }));
      if (o.hover) chips.appendChild(el("span", { class: "chip", text: "Extrait au survol" }));
    }
    // Projet en stills (sans film) : extrait d'une autre vidéo Slate, joué seulement au survol (court métrage qu'on ne
    // peut pas montrer en entier, sans bande-annonce) ; au clic, le site montre la galerie. → overrides[id].hover
    var hoverBox = null;
    if (!c.full && !c.video) {
      var ho = (state.overrides[c.slate] || {}).hover;
      var hcheck = el("input", { type: "checkbox" }); hcheck.checked = !!ho;
      var hin = el("input", { type: "url", class: "stills nodirty", placeholder: "Lien de la vidéo, ou 🔍 pour la chercher dans le video club (son extrait jouera au survol)", value: ho ? ho.link || ho.title || "" : "" });
      var hst = el("p", { class: "hint", text: ho ? "Extrait : " + (ho.title || "") + (ho.link ? "" : " (video club)") : "" });
      // Recherche dans le video club (Gus 08/12) : l'extrait du film choisi (celui du video club, retouches comprises) jouera au survol ; pas de lien, pas d'adresse Slate : `hover: { title, video, img, key }`.
      var hfind = el("button", { type: "button", class: "btn ghost bplus", text: "🔍", title: "Chercher un film dans le video club : son extrait jouera au survol", on: { click: function () {
        function snipOf(f) { return f.snipVideo || (f.snip && f.snip.v) || f.video || ""; }
        bibPicker("Vidéo dont l'extrait jouera au survol", function (f) {
          var vid = snipOf(f);
          if (!vid) { hst.textContent = "« " + (f.title || "ce film") + " » n'a pas d'extrait (encodage en cours ?) : choisis-en un autre."; return; }
          var h = { title: f.title, video: vid, key: f.key }; if (f.img) h.img = f.img;
          hcheck.checked = true; hrow.hidden = false; setOverride(c, "hover", h); hin.value = f.title || ""; hst.textContent = "Extrait : " + (f.title || "") + " (video club)"; sync(); touch();
        }, { dop: state.slug && state !== fic && state !== spot ? rcBase(state.name || "") : undefined, exclude: function (f) { return f.key === vcKey(c.slate) || !snipOf(f); } });
      } } });
      // Import d'une vidéo de l'ordinateur (Gus 09/12) : pas besoin de créer un projet vidéo à côté. Le fichier part chez Amazon, le robot en tire un extrait 720p sans le son (même robot que dans « edit »),
      // puis il est posé en extrait au survol : `hover: { title, video }`. La page reste ouverte jusqu'au message vert (~1 min après l'envoi).
      function hupImport(f) {
        if (!canWeb) { hst.textContent = "Lecture seule : cette clé ne peut pas envoyer de vidéo."; return; }
        if (f.size > 1e9) { hst.textContent = "Vidéo trop lourde (1 Go au plus pour un extrait)."; return; }
        hst.textContent = "Envoi chez Amazon… 0 % · garde la page ouverte";
        upload(f, function (q) { if (hst.isConnected) hst.textContent = "Envoi chez Amazon… " + Math.round(q * 100) + " % · garde la page ouverte"; }).then(function (key) {
          var id = encId(); hst.textContent = "Demande au robot…";
          return encAsk("rapide", [{ id: id, kind: "extrait", key: key }]).then(function (path) {
            hst.textContent = "⟳ Compression de l'extrait (≈ 1 min) : garde la page ouverte jusqu'au message vert.";
            return encWait(path, 3000, 900000);
          }).then(function (jobs) {
            var j = jobs.filter(function (y) { return y.id === id; })[0] || {};
            if (!j.answer) throw new Error(j.error || "pas de réponse du robot");
            if (j.answer.gardé) aSupprimer(j.answer.key, "fichier envoyé d'un extrait importé", j.answer.os);
            var h = { title: f.name.replace(/\.[^.]+$/, ""), video: j.answer.video };
            hcheck.checked = true; hrow.hidden = false; setOverride(c, "hover", h); hin.value = h.title; hst.textContent = "✓ Extrait importé (720p sans le son) : " + h.title; sync(); touch();
          });
        }).catch(function (e) { hst.textContent = "Extrait pas importé : " + e.message; }).then(function () { hupz.classList.remove("busy"); });
      }
      var hupz = bigDrop({ title: "Glisse ici la vidéo de l'extrait", sub: "ou clique pour la choisir · compressée en 720p sans le son, jouée au survol", accept: "video/*", small: true, test: function (x) { return /^video\//.test(x.type) || /\.(mov|mp4|m4v|mkv|avi)$/i.test(x.name); }, on: function (l) { hupz.classList.add("busy"); hupImport(l[0]); } });
      var hrow = el("div", { class: "hrow" }, [el("div", { style: "display:flex;gap:6px;align-items:center" }, [hin, hfind]), hupz, hst]); hrow.hidden = !ho; hin.style.flex = "1";
      hcheck.addEventListener("change", function () {
        hrow.hidden = !hcheck.checked;
        if (!hcheck.checked && (state.overrides[c.slate] || {}).hover) { setOverride(c, "hover"); hin.value = ""; hst.textContent = ""; sync(); touch(); }
      });
      var hload = function (force) {
        var v = hin.value.trim(), cur = (state.overrides[c.slate] || {}).hover;
        if (!v) { if (cur) { setOverride(c, "hover"); hst.textContent = ""; sync(); touch(); } return; }
        if (!force && cur && v === cur.link) return;
        if (hin._busy === v) return; // Entrée déclenche aussi « change »
        hin._busy = v; hst.textContent = "Lecture du lien" + slateWait("…");
        importStills(v).then(function (d) {
          hin._busy = null;
          if (d.stills) throw new Error("C'est une page de stills : collez le lien d'une vidéo.");
          if (!d.video) throw new Error("Cette vidéo n'a pas d'extrait sur Slate : choisissez-en une qui en a un.");
          var h = { link: d.link, title: d.title, video: d.video }; if (d.img) h.img = d.img;
          setOverride(c, "hover", h); hin.value = d.link; hst.textContent = "Extrait : " + d.title; sync(); touch();
        }).catch(function (e) { hin._busy = null; hst.textContent = e.message; });
      };
      hin.addEventListener("change", function () { hload(false); });
      hin.addEventListener("keydown", function (e) { if (e.key === "Enter") hload(true); });
      hoverBox = el("div", { class: "hover" }, [el("label", { class: "hcheck" }, [hcheck, " Extrait vidéo au survol"]), hrow]);
    }
    // Sous le film dans le lecteur : stills et autres vidéos (liens Slate), enregistrés avec la fiche.
    var extras = extrasCtl(function () {
      var o = state.overrides[c.slate] || {}, g = vcGroupRows(c);
      // Stills / vidéos sous le film réglés dans le video club (edits.json) : ils passent devant ceux de la page, comme sur le site (vcApply) — la carte les montre et les modifie là (Gus 27/11).
      if (!g && vcOf(c).extras !== undefined) return Object.assign({}, o, { extras: (vcOf(c).extras || []).filter(function (x) { return !x.self; }) });
      if (!g) return o; if (!o.extras) return { extras: g };
      // La carte a sa liste (masquées, retirées) : les vidéos du lot y suivent le video club (titres, ordre) tant qu'on n'a pas changé l'ordre ici.
      var by = {}; g.forEach(function (n) { by[n.key] = n; });
      var rows = o.extras.map(function (x) { return x.key && by[x.key] ? Object.assign({}, by[x.key], x.hide ? { hide: x.hide } : {}) : x; });
      if (!o.extrasOrd) { var order = g.map(function (n) { return n.key; }), slots = [], keyed = []; rows.forEach(function (x, i) { if (x.key && order.indexOf(x.key) > -1) { slots.push(i); keyed.push(x); } }); keyed.sort(function (a, b) { return order.indexOf(a.key) - order.indexOf(b.key); }); slots.forEach(function (i, j) { rows[i] = keyed[j]; }); }
      return Object.assign({}, o, { extras: rows });
    }, function (list) {
      if (!vcGroupRows(c) && vcOf(c).extras !== undefined) { vcPatch(c.slate, { extras: list }); sync(); return; } // même source que le site : le video club
      var g = vcGroupRows(c); // ordre changé sur cette page ? alors la page garde son ordre (extrasOrd), sinon elle suit le video club
      if (g) { var gk = g.map(function (n) { return n.key; }), ks = list.filter(function (x) { return x.key && gk.indexOf(x.key) > -1; }).map(function (x) { return x.key; }); setOverride(c, "extrasOrd", ks.join() !== gk.filter(function (k) { return ks.indexOf(k) > -1; }).join() ? true : undefined); }
      setOverride(c, "extras", list.length ? list : undefined); setOverride(c, "stills"); setOverride(c, "stillsLink"); sync();
    }, "Lien Slate de stills ou d'une vidéo, ou lien d'une de nos bandes, à afficher sous le film", state === fic ? "fiction" : state === spot ? "spotlight" : state.slug, { picker: { dop: state.slug && state !== fic && state !== spot ? rcBase(state.name || "") : undefined, exclude: function (f) { return f.key === vcKey(c.slate) || String(f.slate) === String(c.slate); } }, sim: state.slug && state !== fic && state !== spot && pagePublish === publish ? c : null, main: !!(c.full || c.video || vcOf(c).full || vcOf(c).video || vcOf(c).snip) });
    title.addEventListener("input", function () { setOverride(c, "title", title.value); sync(); });
    sub.addEventListener("input", function () { vcSetCredits(c, sub.value); sync(); });
    hide.addEventListener("click", function () { setOverride(c, "hidden", (state.overrides[c.slate] || {}).hidden ? undefined : true); sync(); touch(); });
    reset.addEventListener("click", function () { setOverride(c, "title"); setOverride(c, "sub"); vcPatch(c.slate, { dir: undefined, prod: undefined, dops: undefined, roles: undefined }); title.value = c.title || ""; sub.value = vcCredits(c).text; sync(); touch(); });
    sync();
    // Projet en stills : le recadrage se règle sur l'extrait choisi pour le survol.
    var zvid = function () { var h = (state.overrides[c.slate] || {}).hover; return vcSnipOf(c) || (h && h.video); };
    // Recadrage : celui du video club (même réglage partout : fiches, video club, site), enregistré tout de suite dans edits.json.
    function mkZoom() {
      return state === fic ? scopeCtl(c, thumb, zvid) : zoomCtl(thumb, zvid, function () { var cr = vcCrop(c); return cr ? cr.z : undefined; }, function (z) { vcSetCrop(c, "z", z); sync(); },
        function () { var cr = vcCrop(c); return cr ? cr.x + "% " + cr.y + "%" : undefined; }, function (p) { vcSetCrop(c, "pos", p); sync(); },
        function () { var cr = vcCrop(c); return cr ? cr.t : undefined; }, function (t) { vcSetCrop(c, "t", t); sync(); }, function () {});
    }
    var zoom = mkZoom();
    // Bouton « edit » (Gus 26/11) : sous la vidéo, sur fond blanc, collé à droite de la ligne de recadrage.
    var editB = vcEditBtn(c, function () { paintThumb(); if (extras.redraw) extras.redraw(); if (zoom._apply) zoom._apply(); else { var z2 = mkZoom(); zoom.replaceWith(z2); zoom = z2; zoomIn(zoom).appendChild(editB); } if (document.activeElement !== sub) sub.value = vcCredits(c).text; sync(); });
    function zoomIn(z) { return z.classList.contains("zoom") ? z : z.querySelector(".zoom") || z; } // le bouton va dans la ligne « Recadrage », pas dans la case « aussi sur la vignette »
    zoomIn(zoom).appendChild(editB);
    card.appendChild(thumb); card.appendChild(zoom);
    card.appendChild(awardsCtl(c));
    // Client (Gus 26/11) : enregistré dans le video club comme les crédits ; affiché avant le titre sur le site (« McDo | Big Mac »).
    var cli = el("input", { type: "text", class: "nodirty bcli", placeholder: "Client (affiché avant le titre)", value: vcOf(c).cshow === false ? "" : vcOf(c).client || vcMeta(c) || "", title: "Client : « McDo | Big Mac » sur le site et dans les bandes. Vide = pas de client affiché." });
    cli.addEventListener("change", function () { var v = cli.value.trim(); vcPatch(c.slate, v ? { client: v, cshow: true } : { cshow: false }); }); // « cshow: false » = client caché (sinon affiché dès qu'il existe)
    card.appendChild(cli); card.appendChild(title); card.appendChild(sub);
    if (state === fic) card.appendChild(ficCtl(c));
    card.appendChild(infoCtl(c));
    card.appendChild(el("div", { class: "acts" }, [hide, reset]));
    if (hoverBox) card.appendChild(hoverBox);
    card.appendChild(extras);
    return card;
  }
