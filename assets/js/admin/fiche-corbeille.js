// Supprimer la page d'un chef op + corbeille (Gus 07/12) : comme la corbeille du video club. La page supprimée quitte la liste du site
// (data/dps/index.json) et son fichier (data/dps/<adresse>.json) ; les deux sont gardés 30 jours dans data/dps/trash.json avec leur auteur,
// restaurables depuis la liste des chefs op (bouton « Corbeille »). Les images (portrait, CV) ne sont pas effacées : une page restaurée les retrouve.
// Les liens de l'accueil vers cette page ne sont pas touchés (la confirmation les signale). Page d'aperçu de lien du site : retirée au prochain passage de tools/share-pages.mjs.
// (Portée globale partagée avec les autres fichiers de assets/js/ ; ordre de chargement : voir index.html.)

  var DP_TRASH = "data/dps/trash.json", DP_TRASH_DAYS = 30;
  function dpTrashItems(o) { return ((o && o.items) || []).filter(function (x) { return Date.now() - Date.parse(x.at) <= DP_TRASH_DAYS * 864e5; }); }
  function dpTrashRead() { return readFile(DP_TRASH).catch(function () { return null; }); }
  function dpBy() { return user && user.login || ""; }
  // Supprimer : l'entrée de la liste + le fichier vont dans la corbeille, en un seul enregistrement.
  function dpDelete(slug, name, done) {
    Promise.all([readFile("data/dps/" + slug + ".json").catch(function () { return null; }), readFile("data/home.json").catch(function () { return null; })]).then(function (r) {
      var fiche = r[0], home = r[1] ? JSON.stringify(r[1]) : "", onHome = home.indexOf('"' + slug + '"') > -1;
      if (!window.confirm("Supprimer la page de " + name + " ?\n\nElle quitte le site et va à la corbeille (restaurable " + DP_TRASH_DAYS + " jours depuis la liste des chefs op)." + (onHome ? "\n\n⚠ Elle est utilisée sur la home page : le lien de l'accueil vers ce chef op ne marchera plus tant qu'il n'est pas retiré (ou la page restaurée)." : ""))) return;
      var at = new Date().toISOString(), entry = null;
      var files = [
        { path: "data/dps/index.json", edit: function (t) { var cur = t ? JSON.parse(t) : { dps: [] }, n = (cur.dps || []).filter(function (d) { if (d.slug === slug) { entry = d; return false; } return true; }); return n.length === (cur.dps || []).length ? null : json({ dps: n }); } },
        { path: DP_TRASH, edit: function (t) {
          var o = t ? JSON.parse(t) : { items: [] }; o.items = dpTrashItems(o).filter(function (x) { return x.slug !== slug; });
          o.items.push({ slug: slug, name: name, entry: entry || index.dps.filter(function (d) { return d.slug === slug; })[0] || { slug: slug, name: name }, fiche: fiche, at: at, by: dpBy() });
          return json(o);
        } }
      ];
      if (fiche) files.push({ path: "data/dps/" + slug + ".json", remove: true });
      return commit(files, "Page supprimée : " + name + " (admin, " + dpBy() + ")").then(function () {
        index.dps = index.dps.filter(function (d) { return d.slug !== slug; });
        if (done) done();
      });
    }).catch(function (e) { alert("Pas supprimé : " + e.message); });
  }
  // Bouton en bas d'une fiche ouverte.
  function dpDeleteCtl() {
    var b = el("button", { type: "button", class: "btn ghost bdelb", text: "Supprimer cette page", title: "La page va à la corbeille (restaurable 30 jours)" });
    b.addEventListener("click", function () { b.disabled = true; dpDelete(state.slug, state.name || state.slug, function () { dirty = false; location.hash = "#/dops"; }); setTimeout(function () { b.disabled = false; }, 1500); });
    return el("div", { class: "dpdel" }, [el("span", { class: "label", text: "Zone sensible" }), b, el("p", { class: "hint", text: "La page quitte le site tout de suite ; elle reste " + DP_TRASH_DAYS + " jours dans la corbeille (bouton « Corbeille » de la liste des chefs op)." })]);
  }
  // Corbeille : fenêtre de la liste des chefs op.
  function dpTrashOpen(onChange) {
    var ov = el("div", { class: "bmodal btrashm" }), box = el("div", { class: "bmbox" }), list = el("div", { class: "btrashl" });
    function close() { ov.remove(); }
    function drawT(o) {
      list.textContent = ""; var l = dpTrashItems(o).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      if (!l.length) { list.appendChild(el("p", { class: "hint", text: "La corbeille est vide." })); return; }
      l.forEach(function (x) {
        var left = Math.max(0, Math.ceil(DP_TRASH_DAYS - (Date.now() - Date.parse(x.at)) / 864e5));
        list.appendChild(el("div", { class: "bpr" }, [el("span", { class: "bpt" }, [x.name || x.slug, el("small", { text: "Supprimée le " + fdate(String(x.at).slice(0, 10)) + (x.by ? " par " + x.by : "") + " · oubliée dans " + left + " jour" + (left > 1 ? "s" : "") + (x.fiche ? "" : " · sans fiche") })]),
          el("button", { type: "button", class: "btn ghost", text: "Restaurer", on: { click: function () { restore(x, this); } } }),
          el("button", { type: "button", class: "btn ghost bdelb", text: "Supprimer pour de bon", on: { click: function () { forget(x); } } })]));
      });
    }
    function reload() { return dpTrashRead().then(function (o) { drawT(o); return o; }); }
    function same(y, x) { return y.slug === x.slug && y.at === x.at; }
    function forget(x) {
      if (!confirm("Supprimer la page de " + (x.name || x.slug) + " pour de bon ? Elle ne pourra plus être restaurée.")) return;
      commit([{ path: DP_TRASH, edit: function (t) { if (!t) return null; var o = JSON.parse(t); o.items = (o.items || []).filter(function (y) { return !same(y, x); }); return json(o); } }], "Corbeille des pages : suppression définitive de " + (x.name || x.slug) + " (admin, " + dpBy() + ")").then(reload, function (e) { alert("Pas supprimé : " + e.message); });
    }
    function restore(x, btn) {
      btn.disabled = true; btn.textContent = "…";
      if (index.dps.some(function (d) { return d.slug === x.slug; })) { alert("Une page existe déjà à cette adresse."); btn.disabled = false; btn.textContent = "Restaurer"; return; }
      var files = [
        { path: "data/dps/index.json", edit: function (t) {
          var cur = t ? JSON.parse(t) : { dps: [] }, dps = (cur.dps || []).slice(); if (dps.some(function (d) { return d.slug === x.slug; })) return null;
          var e = x.entry || { slug: x.slug, name: x.name }, k = surname(e.name || x.name || ""), at = dps.findIndex(function (d) { return surname(d.name) > k; });
          dps.splice(at < 0 ? dps.length : at, 0, e); return json({ dps: dps });
        } },
        { path: DP_TRASH, edit: function (t) { if (!t) return null; var o = JSON.parse(t); o.items = (o.items || []).filter(function (y) { return !same(y, x); }); return json(o); } }
      ];
      if (x.fiche) files.push({ path: "data/dps/" + x.slug + ".json", text: json(x.fiche) });
      commit(files, "Page restaurée : " + (x.name || x.slug) + " (admin, " + dpBy() + ")").then(function () { if (onChange) onChange(); close(); }, function (e) { btn.disabled = false; btn.textContent = "Restaurer"; alert("Pas restaurée : " + e.message); });
    }
    box.appendChild(el("span", { class: "label", text: "Corbeille · les pages y restent " + DP_TRASH_DAYS + " jours avant d'être oubliées" })); box.appendChild(list);
    box.appendChild(el("p", { class: "hint", text: "Une page restaurée revient dans la liste avec ses films, ses réglages et sa mise en ligne d'avant." }));
    box.appendChild(el("div", { class: "fwbtns" }, [el("button", { type: "button", class: "btn ghost", text: "Fermer", on: { click: close } })]));
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); }); ov.appendChild(box); document.body.appendChild(ov);
    list.appendChild(el("p", { class: "hint", text: "Chargement…" })); reload();
  }
  // Bouton « Corbeille (n) » à côté de « + Ajouter un chef op » (liste des chefs op).
  function dpTrashBtn() {
    var head = view.querySelector(".list-head"); if (!head || !canWeb) return;
    var b = el("button", { type: "button", class: "btn ghost dptrash", text: "Corbeille", title: "Pages supprimées, restaurables " + DP_TRASH_DAYS + " jours", on: { click: function () { dpTrashOpen(showList); } } });
    head.appendChild(b);
    dpTrashRead().then(function (o) { var n = dpTrashItems(o).length; if (n) b.textContent = "Corbeille (" + n + ")"; });
  }
