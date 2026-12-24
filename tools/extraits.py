#!/usr/bin/env python3
"""Robot « extraits automatiques » (Gus 24/12) : fait les extraits au survol manquants des films des pages des chefs op.

Règles : ~5 s sans son 720p ; part du plan qui contient l'image de la vignette ; finit sur une coupe (3 à 8 s, le plus près de 5 ;
plan très long : coupé librement) ; vignette introuvable → plan à 70 % du film, marqué « à vérifier » ; plan voisin avec moins de
texte (OCR) ; sous-titres : recadrage ; un extrait existant n'est jamais touché. Chaque extrait fait ici porte snip.by = "claude"
(« C » orange dans l'admin ; il disparaît quand l'extrait est refait à la main). Le film est lu chez nous seulement (CloudFront) :
copie absente → film sauté et signalé, jamais de lecture chez Slate.

Usage (depuis la racine du dépôt, branche main) :
  python3 tools/extraits.py --liste                      # compte et liste les films concernés
  python3 tools/extraits.py --essai DOSSIER --films a,b  # fabrique en local, n'envoie et n'écrit rien
  python3 tools/extraits.py --lot 25                     # envoie chez Amazon et écrit data/bibli/edits.json
"""
import argparse, zlib, base64, io, json, os, random, re, shutil, string, subprocess, sys, tempfile, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image

CDN = "https://d3toxii6rvamjf.cloudfront.net/"
SLATE = "https://d1ko11x0ybxl0h.cloudfront.net/"
BUCKET = "kinou-videos"
EDITS = "data/bibli/edits.json"
RAPPORT = "data/extraits/rapport.json"
W, H = 160, 90  # petites images pour les coupes et la vignette
VIGNETTE_SEULE = {"s3541"}  # contenu adulte ailleurs dans le film : extrait pris seulement sur le plan de la vignette


def lire(p, defaut=None):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return defaut


# ---------- Films concernés ----------
def inventaire():
    edits = (lire(EDITS) or {}).get("films", {})
    lib = {i["key"]: i for i in (lire("data/bibli/library.json") or {}).get("items", [])}
    ailleurs = set()
    for nom in ("fiction", "spotlight", "home"):
        page = lire("data/%s.json" % nom) or {}
        ailleurs |= {str(c.get("slate")) for c in (page.get("films") or page.get("slides") or []) if c.get("video")}
        ailleurs |= {k for k, o in (page.get("overrides") or {}).items() if (o.get("hover") or {}).get("video")}
    films = {}
    for d in (lire("data/dps/index.json") or {}).get("dps", []):
        fiche = lire("data/dps/%s.json" % d["slug"]) or {}
        ov = fiche.get("overrides") or {}
        for c in fiche.get("clips") or []:
            ident = str(c["slate"])
            k = "s" + ident if ident.isdigit() else ident
            o, v, l = ov.get(ident) or {}, edits.get(k) or {}, lib.get(k) or {}
            txt = lambda x: x if isinstance(x, str) else ""
            existe = (c.get("video") or (o.get("hover") or {}).get("video") or v.get("snipVideo") or v.get("snip")
                      or txt(v.get("video")) or l.get("snip") or l.get("video") or (v.get("pend") or {}).get("snip"))
            f = films.get(k)
            if not f:
                zoom = None
                if v.get("crop") and float(v["crop"].get("z") or 1) > 1:
                    zoom = v["crop"]
                elif "crop" not in v and float(o.get("zoom") or 1) > 1:
                    m = re.search(r"(-?[\d.]+)%\s+(-?[\d.]+)%", str(o.get("zoomPos") or ""))
                    zoom = {"z": float(o["zoom"]), "x": float(m.group(1)) if m else 50, "y": float(m.group(2)) if m else 50}
                f = films[k] = {"k": k, "titre": o.get("title") or c.get("title") or k, "dops": [], "cats": [], "existe": False,
                                "full": txt(v.get("full")) or c.get("full") or l.get("full") or "",
                                "img": v.get("img") or c.get("img") or l.get("img") or "", "thumbT": v.get("thumbT"), "zoom": zoom}
            f["existe"] = f["existe"] or bool(existe) or ident in ailleurs
            f["dops"].append(d["slug"])
            f["cats"].append(c.get("cat") or "")
    return [f for f in films.values() if not f["existe"] and f["full"]]


# ---------- Adresses chez nous ----------
def chez_nous(url):
    if url.startswith(CDN):
        return url
    if url.startswith(SLATE):
        return CDN + url[len(SLATE):]
    return ""


def chemin_slatecdn(u):
    """Chemin kinou/production/… caché dans une adresse d'image Slate (pour lire NOTRE copie au même chemin)."""
    m = re.match(r"^https://images\.slatecdn\.net/[^/]+/(.+)$", u or "")
    if not m:
        return ""
    b = "".join(x for x in re.split(r"[?#]", m.group(1))[0].split("/") if ":" not in x)
    b = re.sub(r"\.[a-z0-9]+$", "", b, flags=re.I)
    try:
        o = base64.urlsafe_b64decode(b + "=" * (-len(b) % 4)).decode()
    except Exception:
        return ""
    return urllib.parse.unquote(urllib.parse.urlparse(o).path).lstrip("/") if o.startswith("https://") else ""


def vignettes_chez_nous(img):
    if img.startswith(CDN):
        return [img]
    if img.startswith("https://raw.githubusercontent.com/Kinou-DoP/admin/main/data/"):
        return [img]
    m = re.search(r"kinou/production/.+", chemin_slatecdn(img))  # comme ourThumb du site
    if not m:
        return []
    p = m.group(0)
    q = urllib.parse.quote(re.sub(r"\.[A-Za-z0-9]+$", "", p))
    return [CDN + "thumbs/" + q + "-800.webp", CDN + urllib.parse.quote(p)]


def telecharger(url, dest=None):
    req = urllib.request.Request(url, headers={"User-Agent": "kinou-robot"})
    for essai in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                if dest is None:
                    return r.read()
                with open(dest, "wb") as f:
                    shutil.copyfileobj(r, f, 1 << 20)
                return dest
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
        except Exception:
            pass
        time.sleep(3 * (essai + 1))
    raise RuntimeError("téléchargement impossible")


# ---------- Lecture du film : une petite image par image du film ----------
def sonde(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height,avg_frame_rate:format=duration", "-of", "json", path], capture_output=True, check=True)
    d = json.loads(r.stdout)
    s = d["streams"][0]
    a, b = s["avg_frame_rate"].split("/")
    fps = float(a) / float(b) if float(b) else 25
    return float(d["format"]["duration"]), int(s["width"]), int(s["height"]), fps if 10 <= fps <= 120 else 25


def petites_images(path):
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-map", "0:v:0", "-vf", "scale=%d:%d:flags=area" % (W, H),
                          "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
    taille = W * H * 3
    images = []
    while True:
        b = p.stdout.read(taille)
        if len(b) < taille:
            break
        images.append(np.frombuffer(b, np.uint8).reshape(H, W, 3))
    if p.wait() or not images:
        raise RuntimeError("film illisible")
    return np.stack(images)


def cadre_utile(img_max):
    """Zone sans les bandes noires : (y0, y1, x0, x1)."""
    lum = img_max.mean(axis=2)
    lig = np.where(np.percentile(lum, 90, axis=1) > 24)[0]
    col = np.where(np.percentile(lum, 90, axis=0) > 24)[0]
    h, w = lum.shape
    y0, y1 = (lig[0], lig[-1] + 1) if len(lig) > h * .3 else (0, h)
    x0, x1 = (col[0], col[-1] + 1) if len(col) > w * .25 else (0, w)
    return int(y0), int(y1), int(x0), int(x1)


# ---------- Coupes de plan ----------
def ressemblance(x, y):
    """Même composition, quelle que soit la luminosité : 1 = identique."""
    u, v = x.mean(axis=2), y.mean(axis=2)
    u, v = u - u.mean(), v - v.mean()
    return float((u * v).sum() / max(1e-3, np.linalg.norm(u) * np.linalg.norm(v)))


def coupes(images, fps):
    """Numéros des images qui commencent un nouveau plan (coupe franche, ou fondu au noir)."""
    n = len(images)
    a = images.astype(np.int16)
    diff = np.zeros(n)
    histo = np.zeros(n)
    prec = None
    for i in range(n):
        h = np.concatenate([np.bincount(a[i, :, :, c].ravel() >> 4, minlength=16) for c in range(3)]) / (W * H)
        if i:
            diff[i] = np.abs(a[i] - a[i - 1]).mean()
            histo[i] = np.abs(h - prec).sum() / 6  # 0 (pareil) à 1 (rien en commun)
        prec = h
    r = max(3, int(fps * .4))
    c = []
    for i in range(1, n):
        autour = np.concatenate([diff[max(1, i - r):i], diff[i + 1:i + 1 + r]])
        fond = np.median(autour) if len(autour) else 0
        franche = diff[i] > 14 and diff[i] > 3 * fond + 4 and histo[i] > .08
        tres = diff[i] > 40 and diff[i] > 2 * fond + 8
        if (franche or tres) and ressemblance(a[i - 1], a[i]) < .9:  # même composition (éclair, lumière) : pas une coupe
            c.append(i)
    noir = a.reshape(n, -1).mean(axis=1) < 10
    c = sorted(set(c) | {i for i in range(1, n) if noir[i] != noir[i - 1]})
    # Flash (ou image parasite) : quelques images après, on revoit l'image d'avant → ce n'est pas une coupe.
    court = max(3, int(round(fps * .25)))
    faux = set()
    for i in c:
        for j in c:
            if i < j <= i + court and (np.abs(a[j] - a[i - 1]).mean() < 12 or ressemblance(a[i - 1], a[j]) > .88):
                faux.update(x for x in c if i <= x <= j)
    c = [i for i in c if i not in faux]
    # Coupes très rapprochées : le plan d'avant finit à la première, le suivant commence à la dernière.
    plans, debut, k = [], 0, 0
    while k < len(c):
        m = k
        while m + 1 < len(c) and c[m + 1] - c[m] < fps * .2:
            m += 1
        if c[k] > debut:
            plans.append((debut, c[k]))
        debut, k = c[m], m + 1
    plans.append((debut, n))
    return plans, noir


# ---------- Retrouver la vignette ----------
def vecteur(im):
    a = np.asarray(im.convert("RGB").resize((48, 27), Image.BILINEAR), np.float32).ravel()
    a = a - a.mean()
    n = np.linalg.norm(a)
    return a / n if n > 1e-3 else None


def trouver_vignette(images, cadre, data):
    try:
        im = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        return None, 0
    im.thumbnail((640, 640))
    y0, y1, x0, x1 = cadre_utile(np.asarray(im))
    im = im.crop((x0, y0, x1, y1))
    fy0, fy1, fx0, fx1 = cadre
    fh, fw = fy1 - fy0, fx1 - fx0
    ra = (im.width / im.height) / ((fw * 1920 / W) / (fh * 1080 / H))  # forme de la vignette / forme de l'image du film

    def cibles(echelles, positions):
        res = set()
        for z in echelles:  # vignette rognée ou agrandie
            w = int(round(fw * z * min(1, ra)))
            h = int(round(fh * z * min(1, 1 / ra)))
            for px in positions if w < fw else (.5,):
                for py in positions if h < fh else (.5,):
                    res.add((fx0 + int((fw - w) * px), fy0 + int((fh - h) * py), w, h))
        return sorted(res)

    v = vecteur(im)
    if v is None:
        return None, 0

    def chercher(liste, numeros):
        notes = np.full(len(numeros), -1.0)
        for x, y, w, h in liste:
            bloc = np.stack([vecteur_np(images[i][y:y + h, x:x + w]) for i in numeros])
            notes = np.maximum(notes, bloc @ v)
        return notes

    tous = np.arange(len(images))
    notes = chercher(cibles((1.0, .85), (0, .5, 1)), tous)  # dégrossissage
    if notes.max() < .95:  # recherche fine sur les images les plus proches
        bons = tous[np.argsort(notes)[::-1][:120]]
        notes[bons] = np.maximum(notes[bons], chercher(cibles((1.0, .94, .88, .82, .76, .7), (0, .2, .35, .5, .65, .8, 1)), bons))
    i = int(np.argmax(notes))
    return i, float(notes[i])


def vecteur_np(a):
    v = vecteur(Image.fromarray(a))
    return v if v is not None else np.zeros(48 * 27 * 3, np.float32)


# ---------- Texte à l'écran ----------
def image_film(path, t):
    vf = "scale=1280:-2"
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", "%.3f" % t, "-i", path, "-frames:v", "1", "-vf", vf, "-f", "image2pipe",
                        "-vcodec", "png", "-"], capture_output=True)
    return Image.open(io.BytesIO(r.stdout)).convert("RGB") if r.stdout else None


_OCR = None


def lire_texte(im):
    """Textes à l'image (détecteur RapidOCR, lit aussi les titres stylés) : (haut, bas, centre x, nb de lettres, gauche,
    droite, penchant en degrés), en fractions de l'image."""
    global _OCR
    if _OCR is None:
        from rapidocr_onnxruntime import RapidOCR
        _OCR = RapidOCR()
    res, _ = _OCR(np.asarray(im.convert("RGB"))[:, :, ::-1], use_cls=False)
    boites = []
    for quad, texte, conf in res or []:
        mot = re.sub(r"[^A-Za-zÀ-ÿ0-9]", "", texte)
        xs, ys = [p[0] for p in quad], [p[1] for p in quad]
        haut, bas, g, d = min(ys) / im.height, max(ys) / im.height, min(xs) / im.width, max(xs) / im.width
        if float(conf) < .55 or len(mot) < (2 if bas - haut > .1 else 3) or bas - haut < .012:
            continue
        angle = np.degrees(np.arctan2(quad[1][1] - quad[0][1], quad[1][0] - quad[0][0]))
        boites.append((haut, bas, (g + d) / 2, len(mot), g, d, abs(float(angle))))
    return boites


class Lecture:
    """Textes lus dans le film, un moment toutes les 0,4 s, gardés en mémoire."""

    def __init__(self, path, fps):
        self.path, self.fps, self.pas, self.vu = path, fps, max(1, int(round(fps * .4))), {}
        self.fouille = False

    def moments(self, a, b):
        pts = set(range((a // self.pas + 1) * self.pas, b - 2, self.pas)) | {a + 2, max(a + 2, b - 3)}
        return sorted(x for x in pts if a <= x < b)

    def _lire(self, i):
        im = image_film(self.path, i / self.fps)
        return lire_texte(im) if im else []

    def lire(self, a, b):
        pts = self.moments(a, b)
        neufs = [i for i in pts if i not in self.vu]
        self.vu.update((i, self._lire(i)) for i in neufs)
        return [self.vu[i] for i in pts]


def est_sous_titre(b):
    return b[0] > .7 and .2 < b[2] < .8 and b[1] - b[0] < .085


def sous_titres(lectures):
    """Petit texte centré en bas, au moins 2 moments : hauteur (fraction) où couper, sinon None."""
    hauts = [min(b[0] for b in bas) for bas in ([b for b in l if est_sous_titre(b)] for l in lectures) if bas]
    return min(hauts) if len(hauts) >= 2 else None


def en_marge(b):
    return b[5] < .2 or b[4] > .8 or b[1] < .14 or b[0] > .86


def meme_place(a, b):
    return abs(a[2] - b[2]) < .03 and abs(a[0] - b[0]) < .03 and abs((a[5] - a[4]) - (b[5] - b[4])) < .08


def filigranes(lect, plans):
    """Texte immobile dans la marge sur une grande partie des plans (nom de marque, produit) : boîtes (x0, y0, x1, y1)."""
    longs = [(a, b) for a, b in plans if b - a >= lect.fps * .8]
    longs = longs[::max(1, len(longs) // 14)]
    if len(longs) < 4:
        return []
    vus = [[b for b in lect._lire((a + z) // 2) if en_marge(b)] for a, z in longs]
    res = []
    for i, l in enumerate(vus):
        for b in l:
            n = sum(any(meme_place(b, c) for c in autre) for autre in vus)
            if n >= max(3, len(longs) * .4) and not any(meme_place(b, r) for r in res):
                res.append(b)
    return res


def poids_texte(boites, vue, marques_texte):
    """1 = un texte à ce moment dans la zone affichée (titre, carton, logo, mentions) ; 0 = rien, ou seulement le nom
    sur un produit."""
    vus = [b for b in boites if vue[0] < b[2] < vue[2] and vue[1] < (b[0] + b[1]) / 2 < vue[3]
           and (b[6] < 5 or b[1] - b[0] > .12)  # petit et penché : texte imprimé sur un produit ; un grand titre penché compte
           and not (b[5] < .09 or b[4] > .91)  # collé au bord (filigrane vertical)
           and not any(meme_place(b, m) for m in marques_texte)]
    if sum(b[3] for b in vus) >= 25:
        return 1.0
    return 1.0 if any((b[1] - b[0] > .025 and b[3] >= 6) or (b[1] - b[0] > .06 and b[3] >= 2) for b in vus) else 0.0


# ---------- Logos incrustés (chaîne, « -12 ») ----------
def contours(im):
    a = np.asarray(im, np.int16)
    g = np.zeros(a.shape, bool)
    g[1:, :] |= np.abs(np.diff(a, axis=0)) > 22
    g[:, 1:] |= np.abs(np.diff(a, axis=1)) > 22
    return g


def petit(path, t):
    im = image_film(path, t)
    return im.convert("L").resize((640, 360), Image.BILINEAR) if im else None


def logos(path, plans, noir, fps):
    """Contours immobiles d'un plan à l'autre, dans les coins : [(masque, boîte en fractions)]."""
    longs = [(a, b) for a, b in plans if b - a >= fps * .8 and not noir[a:b].mean() > .3]
    if len(longs) < 5:
        return []
    choisis = longs[::max(1, len(longs) // 24)]
    ims = [petit(path, (a + b) / 2 / fps) for a, b in choisis]
    g = np.stack([contours(i) for i in ims if i])
    fixe = g.mean(axis=0) > .6
    res = []
    for y0, y1 in ((0, 90), (270, 360)):
        for x0, x1 in ((0, 140), (500, 640)):
            m = np.zeros_like(fixe)
            m[y0:y1, x0:x1] = fixe[y0:y1, x0:x1]
            ys, xs = np.nonzero(m)
            if len(ys) < 25:
                continue
            bx = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
            w, h = bx[2] - bx[0], bx[3] - bx[1]
            if w < 6 or h < 6 or len(ys) / (w * h) < .08:  # une ligne (bord de bande noire) n'est pas un logo
                continue
            res.append((m, ((bx[0] - 4) / 640, (bx[1] - 4) / 360, (bx[2] + 4) / 640, (bx[3] + 4) / 360)))
    return res


def logos_du_passage(path, liste, s, d):
    """Les logos vraiment présents dans ce passage."""
    g = [contours(i) for i in (petit(path, s + d * p) for p in (.2, .5, .8)) if i]
    return [box for m, box in liste if g and np.mean([x[m].mean() for x in g]) > .55]


# ---------- Zoom ----------
def fenetre_page(zoom):
    """Zone de l'image affichée par le recadrage déjà réglé sur la page (x0, y0, côté)."""
    if not zoom:
        return 0.0, 0.0, 1.0
    z = float(zoom["z"])
    return float(zoom.get("x", 50)) / 100 * (1 - 1 / z), float(zoom.get("y", 50)) / 100 * (1 - 1 / z), 1 / z


def cadrer(zoom_page, interdits):
    """Plus petit zoom (≤ 1,4) à graver dans l'extrait pour sortir les zones interdites de l'image affichée.
    Renvoie (crop ou None, zone affichée, réussi)."""
    px, py, pc = fenetre_page(zoom_page)

    def libre(v):
        return not any(v[0] < b[2] - .002 and b[0] < v[2] - .002 and v[1] < b[3] - .002 and b[1] < v[3] - .002 for b in interdits)

    base = (px, py, px + pc, py + pc)
    if libre(base):
        return None, base, True
    for zi in range(102, 141):
        z = zi / 100
        cands = []
        for x in range(0, 101, 5):
            for y in range(0, 101, 5):
                x0, y0 = x / 100 * (1 - 1 / z), y / 100 * (1 - 1 / z)
                v = (x0 + px / z, y0 + py / z, x0 + (px + pc) / z, y0 + (py + pc) / z)
                if libre(v):
                    cands.append((abs(x - 50) + abs(y - 50), x, y, v))
        if cands:
            _, x, y, v = min(cands)
            return {"z": z, "x": x, "y": y}, v, True
    return None, base, False


# ---------- Choix du passage ----------
def passages(plans, noir, fps, t, n):
    """Passages possibles (coût, début, fin), du plus conforme au moins conforme : début de plan → fin de plan, 3 à 8 s."""
    idx = next((i for i, (a, b) in enumerate(plans) if a <= t < b), len(plans) - 1)
    tout = n <= 150 * fps
    res = []
    for i, (a, b) in enumerate(plans):
        if not tout and i != idx and abs(a - t) > 45 * fps:
            continue
        base = 0 if i == idx else 2 + abs(a - t) / fps * .1
        libres = []  # début et fin au milieu d'un plan
        if b - a > 8 * fps:  # très long plan : on coupe librement dedans
            debuts = list(range(a, int(b - 5 * fps) + 1, max(1, int(fps))))
            if a <= t < b and t - a > 4 * fps:
                debuts.append(int(min(t - fps, b - 5 * fps)))
            for d in debuts:
                cout = (0 if d <= t < d + 5 * fps else 2 + abs(d - t) / fps * .1) + (d - a) / fps * .01
                libres.append((cout, d, d + int(round(5 * fps))))
        for j in range(i, len(plans)):
            fin = plans[j][1]
            duree = (fin - a) / fps
            if duree > 8:
                break
            if j > i and plans[j][0] != plans[j - 1][1] and noir[plans[j - 1][1]:plans[j][0]].any():
                break  # fondu au noir entre les deux
            if duree < 3 and not (b - a < 3 * fps and len(plans) == 1):
                continue
            cout = base if not (i < idx <= j) else 1
            res.append((cout + abs(duree - 5) * .3, a, fin))
        res += libres
        if b - a > 5.5 * fps:  # en dernier recours : finir avant la fin du plan (un titre arrive)
            for duree in (5, 4, 3):
                res.append((base + 5 + (5 - duree) * .3, a, a + int(round(duree * fps))))
    res = [p for p in res if p[2] <= n and not noir[p[1]:p[2]].mean() > .3]
    return sorted(res) or [(0, max(0, min(t, int(n - 5 * fps))), min(n, max(0, min(t, int(n - 5 * fps))) + int(5 * fps)))]


def entre_les_textes(lect, fil, plans, t, n):
    """Plages sans aucun texte, même à cheval sur le milieu d'un plan : début et fin sur une coupe quand c'est possible."""
    fps = lect.fps
    bornes = sorted({p[0] for p in plans} | {p[1] for p in plans})
    zone = (0, n) if n <= 150 * fps else (max(0, int(t - 45 * fps)), min(n, int(t + 45 * fps)))
    lec = lect.lire(*zone)
    plages, debut, fin = [], None, None
    for m, boites in zip(lect.moments(*zone), lec):
        if poids_texte([b for b in boites if not est_sous_titre(b)], (0, 0, 1, 1), fil):  # les mentions du bas : zoom
            if debut is not None:
                plages.append((debut, fin))
            debut = None
        else:
            debut, fin = (m if debut is None else debut), m + 1
    if debut is not None:
        plages.append((debut, fin))
    res = []
    for a, b in plages:
        deb = next((x for x in bornes if a - lect.pas <= x <= b - 3 * fps), a)
        fins = [x for x in bornes if 3 * fps <= x - deb and x - deb <= 8 * fps and x <= b + 2]
        f = min(fins, key=lambda x: abs(x - deb - 5 * fps)) if fins else min(b, deb + int(5 * fps))
        if f - deb >= 3 * fps:
            res.append((5 + abs(deb - t) / fps * .1, int(deb), int(min(f, n))))
    return sorted(res)


def choisir(path, plans, noir, fps, zoom, t, n, marques, seul=False):
    lect = Lecture(path, fps)
    fil = filigranes(lect, plans)
    meilleur = None
    liste = passages(plans, noir, fps, t, n)
    if seul:  # le plan de la vignette, rien d'autre
        a, b = next(((a, b) for a, b in plans if a <= t < b), plans[-1])
        deb = max(a, min(t, b - int(5 * fps)))
        liste = [(0, deb, min(b, deb + int(5 * fps)))]
        lect.fouille = True
    rang = -1
    while liste or (meilleur["texte"] > .05 and fil is not None and not lect.fouille):
        if not liste:  # rien de propre de coupe à coupe : on cherche entre les textes
            lect.fouille = True
            liste = entre_les_textes(lect, fil, plans, t, n)
            continue
        cout, deb, fin = liste.pop(0)
        rang += 1
        if meilleur and not lect.fouille and (len(lect.vu) > 320 or (meilleur["texte"] < .12 and rang > 60)):
            liste = []
            continue
        lec = lect.lire(deb, fin)
        st = sous_titres(lec)
        lg = logos_du_passage(path, marques, deb / fps, (fin - deb) / fps)
        st = st - .01 if st and st >= .72 else None
        fg = [(f[4] - .02, f[0] - .02, f[5] + .02, f[1] + .045) for f in fil]  # large : petite ligne sous le logo
        crop, vue, ok = cadrer(zoom, lg + fg + ([(0, st, 1, 1)] if st else []))
        if not ok and fg:  # trop près du bord pour tous les sortir : les autres d'abord
            crop, vue, ok = cadrer(zoom, lg + ([(0, st, 1, 1)] if st else []))
        if not ok and st:  # impossible de tout sortir : les sous-titres d'abord
            crop, vue, _ = cadrer(zoom, [(0, st, 1, 1)])
        part = sum(poids_texte(x, vue, fil) for x in lec) / len(lec)  # part des moments avec du texte
        note = part * 100 + cout + (25 if part else 0)
        if meilleur is None or note < meilleur["note"]:
            meilleur = {"note": note, "vue": vue, "deb": deb, "nb": fin - deb, "texte": part, "crop": crop, "st": bool(st), "logos": len(lg), "filigranes": len(fil),
                        "logo_reste": bool(lg) and not ok, "vignette": deb <= t < fin}
        if not part:  # les passages sont triés : le premier sans texte est le bon
            break
    meilleur["lect"], meilleur["fil"] = lect, fil
    return meilleur


# ---------- Couper les textes à l'image près ----------
MORCEAU = .5  # plus court, un morceau de montage fait « glitch »
MARGE = 3     # images retirées du côté d'un texte (apparition en fondu)


def plages_propres(lect, fil, vue, lum, a, b):
    """Plages [début, fin) sans texte ni noir entre a et b : un contrôle toutes les 0,2 s, puis la limite à l'image près."""
    def sale(i):
        if lum[i] < 18:
            return True
        if i not in lect.vu:
            lect.vu[i] = lect._lire(i)
        return bool(poids_texte(lect.vu[i], vue, fil))

    points = sorted(set(range(a, b, max(1, int(round(lect.fps * .2))))) | {b - 1})
    etats = [sale(i) for i in points]
    res, debut, borne_sale = [], None if etats[0] else a, False
    for k in range(1, len(points)):
        if etats[k] == etats[k - 1]:
            continue
        bas, haut = points[k - 1], points[k]
        while haut - bas > 1:  # dichotomie : « haut » est la première image du nouvel état
            m = (bas + haut) // 2
            if sale(m) == etats[k]:
                haut = m
            else:
                bas = m
        if etats[k]:
            res.append((debut + (MARGE if borne_sale else 0), haut - MARGE))
            debut = None
        else:
            debut, borne_sale = haut, True
    if debut is not None:
        res.append((debut + (MARGE if borne_sale else 0), b))
    return [(x, y) for x, y in res if y > x]


def nettoyer(ch, plans, noir, lum, fps, t, n):
    """Passage choisi → morceaux [(début, nombre d'images)] sans aucun texte : raccourci juste avant / après le texte ;
    sinon un autre passage d'au moins 1,7 s ; sinon plusieurs morceaux propres bout à bout (0,5 s au moins chacun)."""
    lect, fil, vue = ch["lect"], ch["fil"], ch["vue"]
    a, b = ch["deb"], ch["deb"] + ch["nb"]
    ici = plages_propres(lect, fil, vue, lum, a, b)
    if ici == [(a, b)]:
        return [(a, b - a)], False
    deux, cinq, court = int(1.7 * fps), int(5 * fps), int(round(MORCEAU * fps))
    longue = max(ici, key=lambda p: p[1] - p[0], default=None)
    if longue and longue[1] - longue[0] >= deux:
        return [(longue[0], longue[1] - longue[0])], False
    zone = (0, n) if n <= 150 * fps else (max(0, int(t - 45 * fps)), min(n, int(t + 45 * fps)))
    tout = plages_propres(lect, fil, vue, lum, *zone)
    loin = lambda p: 0 if p[0] <= t < p[1] else min(abs(p[0] - t), abs(p[1] - t))
    longues = [p for p in tout if p[1] - p[0] >= deux]
    if longues:
        x, y = min(longues, key=loin)
        return [(x, min(y - x, cinq))], False
    morceaux = []  # plages propres découpées aux coupes de plan
    for x, y in tout:
        for u, v in plans:
            g, d = max(x, u), min(y, v)
            if d - g >= court:
                morceaux.append((g, d))
    pris, total = [], 0
    for g, d in sorted(morceaux, key=loin):
        garde = min(d - g, int(2.5 * fps), int(6 * fps) - total)
        if garde >= court:
            pris.append((g, garde))
            total += garde
        if total >= cinq - court // 2:
            break
    if total < 1.2 * fps:  # presque rien de propre : on garde le passage choisi, signalé
        return [(a, b - a)], True
    return sorted(pris), False


# ---------- Fabrication ----------
def encoder(path, s, nb, fps, crop, W0, H0, out):
    vf = "setpts=PTS-STARTPTS,"
    if crop:
        z = crop["z"]
        vf += "crop=%d/%s:%d/%s:(%d-%d/%s)*%.4f:(%d-%d/%s)*%.4f,scale=%d:%d:flags=lanczos," % (
            W0, z, H0, z, W0, W0, z, crop["x"] / 100, H0, H0, z, crop["y"] / 100, W0, H0)
    vf += "scale='min(1280,iw)':-2:flags=lanczos,format=yuv420p"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "%.6f" % max(0, s - .5 / fps), "-i", path, "-frames:v", str(nb),
                    "-fps_mode", "passthrough", "-an", "-map", "0:v:0", "-vf", vf, "-c:v", "libx264", "-preset", "slow", "-crf", "24",
                    "-maxrate", "3M", "-bufsize", "6M", "-movflags", "+faststart", out], check=True)


def traiter(f, tmp, sortie):
    url = chez_nous(f["full"])
    res = {"k": f["k"], "titre": f["titre"], "dops": f["dops"], "cat": f["cats"][0]}
    if not url:
        return dict(res, erreur="film pas chez nous")
    film = os.path.join(tmp, "film.mp4")
    if not telecharger(url, film):
        return dict(res, erreur="copie absente chez nous")
    dur, W0, H0, fps = sonde(film)
    if dur > 3 * 3600:
        return dict(res, erreur="film trop long")
    images = petites_images(film)
    n = len(images)
    cadre = cadre_utile(np.percentile(images[::max(1, n // 60)], 95, axis=0))
    plans, noir = coupes(images, fps)

    t, score, vdata = None, 0, None
    for v in vignettes_chez_nous(f["img"]):
        vdata = telecharger(v)
        if vdata:
            break
    if vdata:
        pas = max(1, int(round(fps / 6)))
        i, score = trouver_vignette(images[::pas], cadre, vdata)
        if i is not None:
            a0 = max(0, i * pas - pas)  # puis à l'image près
            j, fin = trouver_vignette(images[a0:a0 + 2 * pas + 1], cadre, vdata)
            t, score = (a0 + j, fin) if fin > score else (min(n - 1, i * pas), score)
    source = "vignette"
    if f.get("thumbT") is not None and 0 <= f["thumbT"] < dur:
        t, source = min(n - 1, int(f["thumbT"] * fps)), "vignette"
    elif t is None or score < .82:
        t, source = int(n * .7), "70 %"

    seul = f["k"] in VIGNETTE_SEULE
    ch = choisir(film, plans, noir, fps, f["zoom"], t, n, logos(film, plans, noir, fps), seul)
    lum = images.reshape(n, -1).mean(axis=1)
    morceaux, sale = ([(ch["deb"], ch["nb"])], ch["texte"] > 0) if seul else nettoyer(ch, plans, noir, lum, fps, t, n)
    crop = ch["crop"]
    ex = os.path.join(sortie, f["k"] + ".mp4")
    bouts = []
    for i, (deb, nb) in enumerate(morceaux):
        bout = os.path.join(tmp, "bout%d.mp4" % i)
        encoder(film, deb / fps, nb, fps, crop, W0, H0, bout)
        bouts.append(bout)
    with open(os.path.join(tmp, "liste.txt"), "w") as out:
        out.write("".join("file '%s'\n" % x for x in bouts))
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", os.path.join(tmp, "liste.txt"), "-c", "copy",
                    "-movflags", "+faststart", ex], check=True)
    parts = [{"s": round(deb / fps, 3), "d": round(nb / fps, 3)} for deb, nb in morceaux]
    s, d = parts[0]["s"], round(sum(x["d"] for x in parts), 3)
    notes = []
    if source == "70 %":
        notes.append("vignette non retrouvée : pris à 70 %" if vdata else "pas de vignette chez nous : pris à 70 %")
    elif .82 <= score < .9 and f.get("thumbT") is None:
        notes.append("vignette retrouvée de justesse")
    if sale:
        notes.append("du texte reste à l'image")
    if len(parts) > 1:
        notes.append("montage de %d morceaux sans texte" % len(parts))
    elif d < 3:
        notes.append("court (%s s) pour éviter le texte" % str(round(d, 1)).replace(".", ","))
    if crop:
        quoi = [n for n, oui in (("les sous-titres", ch["st"]), ("un logo", (ch["logos"] or ch["filigranes"]) and not ch["logo_reste"])) if oui]
        notes.append("zoom %d %% pour %s" % (round(crop["z"] * 100), " et ".join(quoi)))
    if ch["logo_reste"]:
        notes.append("un logo reste à l'image")
    res.update(s=s, d=d, parts=parts, crop=crop, fichier=ex, source=source, score=round(score, 3), t=round(t / fps, 2),
               plan_vignette=ch["vignette"], plans=len(plans), dur=round(dur, 1), notes=notes,
               verifier=source == "70 %" or sale)
    if vdata and sortie:
        with open(os.path.join(sortie, f["k"] + ".vignette"), "wb") as out:
            out.write(vdata)
    return res


def un_film(f, sortie):
    tmp = tempfile.mkdtemp(prefix="ext-")
    t0 = time.time()
    try:
        res = traiter(f, tmp, sortie)
    except Exception as e:  # jamais d'adresse dans les journaux (dépôt public)
        res = {"k": f["k"], "titre": f["titre"], "dops": f["dops"], "cat": f["cats"][0], "erreur": type(e).__name__}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    res["secondes"] = round(time.time() - t0)
    print("%s : %s (%d s)" % (f["k"], res.get("erreur") or "ok, %.1f s à %.1f" % (res["d"], res["s"]), res["secondes"]), flush=True)
    return res


# ---------- Envoi et écriture ----------
def git(*args, check=True):
    env = dict(os.environ, GIT_AUTHOR_NAME="kinou-robot", GIT_COMMITTER_NAME="kinou-robot",
               GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com",
               GIT_COMMITTER_EMAIL="41898282+github-actions[bot]@users.noreply.github.com")
    return subprocess.run(["git"] + list(args), check=check, env=env).returncode


def enregistrer(faits, rates):
    """Repart toujours de la dernière version de main ; n'écrit que sur les films qui n'ont toujours pas d'extrait."""
    for essai in range(15):
        try:
            git("fetch", "-q", "origin", "main")
            git("reset", "-q", "--hard", "origin/main")
            libres = {f["k"]: f for f in inventaire()}
            edits = lire(EDITS) or {"films": {}}
            ecrits = 0
            for r in faits:
                f = libres.get(r["k"])
                if not f:
                    continue
                p0 = r["parts"][0]  # format des montages de l'admin : s, d = premier bloc
                snip = {"s": p0["s"], "d": p0["d"], "v": r["v"], "by": "claude"}
                if f["full"].startswith(CDN):
                    snip["vf"] = f["full"]
                if r["crop"] or len(r["parts"]) > 1:
                    snip["parts"] = [dict(x, c=r["crop"]) if r["crop"] else x for x in r["parts"]]
                if r["verifier"]:
                    snip["check"] = True
                edits["films"].setdefault(r["k"], {})["snip"] = snip
                ecrits += 1
            with open(EDITS, "w", encoding="utf-8") as out:
                out.write(json.dumps(edits, ensure_ascii=False, indent=2) + "\n")
            rap = lire(RAPPORT) or {"faits": {}, "rates": {}}
            for r in faits:
                rap["faits"][r["k"]] = {x: r[x] for x in ("titre", "dops", "s", "d", "v", "source", "notes")}
                rap["rates"].pop(r["k"], None)
            for r in rates:
                rap["rates"][r["k"]] = {x: r[x] for x in ("titre", "dops", "erreur")}
            os.makedirs(os.path.dirname(RAPPORT), exist_ok=True)
            with open(RAPPORT, "w", encoding="utf-8") as out:
                out.write(json.dumps(rap, ensure_ascii=False, indent=2) + "\n")
            git("add", EDITS, RAPPORT)
            git("commit", "-q", "-m", "Extraits automatiques : %d faits, %d sautés" % (ecrits, len(rates)))
            git("push", "-q", "origin", "HEAD:main")
            return
        except subprocess.CalledProcessError:
            time.sleep(3 + essai * 2 + random.random() * 8)
    raise SystemExit("enregistrement impossible")


def acces_amazon():
    if not (os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL") and os.environ.get("AWS_ROLE_COPIE")):
        return
    d = tempfile.mkdtemp(prefix="aws-")
    with open(os.path.join(d, "config"), "w") as f:
        f.write("[profile robot]\nregion = %s\ncredential_process = node %s\n"
                % (os.environ.get("AWS_REGION", "eu-north-1"), os.path.abspath("tools/aws-cle.mjs")))
    for k in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        os.environ.pop(k, None)
    os.environ.update(AWS_CONFIG_FILE=os.path.join(d, "config"), AWS_PROFILE="robot")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--liste", action="store_true")
    ap.add_argument("--essai")
    ap.add_argument("--films", default="")
    ap.add_argument("--lot", type=int, default=0)
    ap.add_argument("--paquets", type=int, default=1)  # 0 = jusqu'à la fin
    ap.add_argument("--part", default="0/1")
    a = ap.parse_args()
    films = inventaire()
    choisis = [x for x in a.films.split(",") if x]
    if choisis:
        films = [f for k in choisis for f in films if f["k"] == k]
    if a.liste:
        print(len(films), "films sans extrait")
        for f in films:
            print(f["k"], f["cats"][0], f["titre"], f["dops"][0], sep="\t")
        return
    if a.essai:
        os.makedirs(a.essai, exist_ok=True)
        res = [un_film(f, a.essai) for f in films]
        with open(os.path.join(a.essai, "essai.json"), "w", encoding="utf-8") as out:
            json.dump(res, out, ensure_ascii=False, indent=2)
        return
    if a.lot < 1:
        ap.error("--liste, --essai ou --lot")
    i, sur = (int(x) for x in a.part.split("/"))
    acces_amazon()
    debut, paquets, refus = time.time(), 0, 0
    while not a.paquets or paquets < a.paquets:
        if time.time() - debut > 4.5 * 3600:  # un passage GitHub s'arrête à 6 h : relancer pour la suite
            print("temps écoulé : relancer pour finir")
            break
        deja = (lire(RAPPORT) or {}).get("rates", {})
        films = [f for f in inventaire() if f["k"] not in deja and zlib.crc32(f["k"].encode()) % sur == i]
        if choisis:
            films = [f for f in films if f["k"] in choisis]
        films = films[:min(a.lot, 30)]
        if not films:
            print("rien à faire")
            break
        sortie = tempfile.mkdtemp(prefix="extraits-")
        faits, rates = [], []
        for f in films:
            r = un_film(f, sortie)
            if not r.get("erreur"):
                ident = "".join(random.choices(string.ascii_lowercase + string.digits, k=14))
                cle = "nous/%s/extrait-%d.mp4" % (ident, round(r["s"] * 1000))
                p = subprocess.run(["aws", "s3", "cp", r["fichier"], "s3://%s/%s" % (BUCKET, cle), "--only-show-errors",
                                    "--content-type", "video/mp4", "--cache-control", "public, max-age=31536000, immutable"])
                os.remove(r["fichier"])
                if p.returncode:  # panne d'envoi : le film n'est pas noté « sauté », il sera refait
                    refus += 1
                    if refus >= 3:
                        enregistrer(faits, rates)
                        raise SystemExit("Amazon refuse les envois : arrêt")
                    continue
                r["v"], refus = CDN + cle, 0
            (rates if r.get("erreur") else faits).append(r)
        shutil.rmtree(sortie, ignore_errors=True)
        enregistrer(faits, rates)
        paquets += 1
        print("Paquet %d : faits %d, sautés %d" % (paquets, len(faits), len(rates)), flush=True)
        for r in rates:
            print("  SAUTÉ %s « %s » : %s" % (r["k"], r["titre"], r["erreur"]))
        if not faits and len(rates) >= 10:
            raise SystemExit("tout un paquet en échec : arrêt")


if __name__ == "__main__":
    main()
