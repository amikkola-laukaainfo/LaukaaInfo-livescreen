<?php
/**
 * Wonderin – Muistokartan katselunäkymä (perheelle / kutsutuille)
 * Pääsy: suora linkki share_token:lla tai 6-merkkinen katselukoodi
 * mediazoo.fi/laukaainfo-web/wonderin/viewer.php
 */
require_once __DIR__ . '/config.php';
session_start_secure();

$error   = '';
$map     = null;
$places  = [];

// ── Pääsy share_token:lla ─────────────────────────────────────────────────────
$token = $_GET['token'] ?? '';
if ($token) {
    $res = supabase_request('GET',
        '/rest/v1/routes?share_token=eq.' . urlencode($token)
        . '&experience_type=eq.MEMORY&select=id,title,description,view_expires_at,share_token,map_mode,svg_graph_data',
        null, null, true
    );
    if ($res['status'] === 200 && !empty($res['data'])) {
        $map = $res['data'][0];
        // Tarkista katseluaika
        if ($map['view_expires_at'] && strtotime($map['view_expires_at']) < time()) {
            $error = 'Katseluaika on päättynyt (' . date('d.m.Y', strtotime($map['view_expires_at'])) . '). Ota yhteyttä kartan omistajaan.';
            $map   = null;
        }
    } else {
        $error = 'Linkkiä ei löydy tai se on vanhentunut.';
    }
}

// ── Pääsy ID:llä tai share_tokenilla (jos kartta on julkinen tai sessio on aktiivinen)
$map_id_param = trim((string)($_GET['id'] ?? ''));
if (!$map && !$error) {
    $target_id = $map_id_param ?: ($_SESSION['viewer_map_id'] ?? '');
    if ($target_id) {
        $is_uuid = (bool)preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $target_id);
        $filter  = $is_uuid ? ('id=eq.' . urlencode($target_id)) : ('share_token=eq.' . urlencode($target_id));
        $res = supabase_request('GET',
            '/rest/v1/routes?' . $filter
            . '&experience_type=eq.MEMORY&select=id,title,description,view_expires_at,share_token,visibility,map_mode,svg_graph_data',
            null, null, true
        );
        if ($res['status'] === 200 && !empty($res['data'])) {
            $found = $res['data'][0];
            $has_session = (!empty($_SESSION['viewer_map_id']) && $_SESSION['viewer_map_id'] === $found['id']);
            if ($has_session || ($found['visibility'] ?? '') === 'public' || !$is_uuid) {
                $map = $found;
                if ($map['view_expires_at'] && strtotime($map['view_expires_at']) < time()) {
                    $error = 'Katseluaika on päättynyt.';
                    $map   = null;
                }
            } elseif ($map_id_param) {
                $error = 'Tähän kohdekarttaan ei ole katseluoikeutta.';
            }
        } elseif ($map_id_param) {
            $error = 'Kohdekarttaa ei löydy tai se on poistettu.';
        }
    }
}

// ── Jos omistaja on kirjautunut, ohjaa editoriin (ellei pyydetty esikatselu) ──
// ?view=1 tai ?preview=1 pakottaa katselijanäkymän myös omistajalle
$force_view = !empty($_GET['view']) || !empty($_GET['preview']);
$owner = get_session_user();
if ($owner && $map && !$error && !$force_view) {
    // Tarkista, onko tämä omistajan oma kartta
    $ocheck = supabase_request('GET',
        '/rest/v1/routes?id=eq.' . urlencode($map['id'])
        . '&owner_id=eq.' . urlencode($owner['id']) . '&select=id',
        null, get_session_jwt()
    );
    if ($ocheck['status'] === 200 && !empty($ocheck['data'])) {
        // Ohjaa editoriin, mutta lisää preview-linkki mukaan
        header('Location: ' . APP_BASE_URL . '/editor.php?map=' . urlencode($map['id']));
        exit;
    }
}

// ── Hae paikat, aihekokonaisuudet ja muistot jos kartta löytyi ────────────────
$all_collections = [];
if ($map) {
    $col_res = supabase_request('GET',
        '/rest/v1/memory_collections?route_id=eq.' . urlencode($map['id'])
        . '&visibility=eq.public&select=*&order=sort_order.asc,created_at.asc',
        null, null, true
    );
    if ($col_res['status'] === 200 && is_array($col_res['data'])) {
        $all_collections = $col_res['data'];
    }

    $ep_res = supabase_request('GET',
        '/rest/v1/memory_places?route_id=eq.' . urlencode($map['id']) . '&select=*&order=sort_order.asc,created_at.asc',
        null, null, true
    );
    $raw_places = ($ep_res['status'] === 200 && is_array($ep_res['data'])) ? $ep_res['data'] : [];

    foreach ($raw_places as $p) {
        $p['title'] = $p['name'] ?? ''; // normalisoi
        $p['is_placeless'] = false;
        $p['collections'] = array_values(array_filter($all_collections, fn($c) => ($c['place_id'] ?? null) === $p['id']));
        $mr = supabase_request('GET',
            '/rest/v1/memories?place_id=eq.' . urlencode($p['id'])
            . '&select=*&order=sort_order.asc,created_at.asc',
            null, null, true
        );
        $p['memories'] = ($mr['status'] === 200 && is_array($mr['data'])) ? $mr['data'] : [];
        $places[] = $p;
    }

    // Paikattomat aihekokonaisuudet samanarvoisina sisältökohteina
    $placeless_cols = array_values(array_filter($all_collections, fn($c) => empty($c['place_id'])));
    foreach ($placeless_cols as $pc) {
        $cmr = supabase_request('GET',
            '/rest/v1/memories?collection_id=eq.' . urlencode($pc['id'])
            . '&select=*&order=sort_order.asc,created_at.asc',
            null, null, true
        );
        $places[] = [
            'id'           => $pc['id'],
            'title'        => $pc['title'],
            'name'         => $pc['title'],
            'description'  => $pc['description'] ?? '',
            'lat'          => null,
            'lng'          => null,
            'is_placeless' => true,
            'collections'  => [],
            'memories'     => ($cmr['status'] === 200 && is_array($cmr['data'])) ? $cmr['data'] : [],
        ];
    }
}

// ── Hae karttojen väliset linkit (memory_map_links) ──────────────────────────
$map_links = [];
if ($map) {
    $ml_res = supabase_request('GET',
        '/rest/v1/memory_map_links?source_route_id=eq.' . urlencode($map['id'])
        . '&select=*&order=sort_order.asc,created_at.asc',
        null, null, true
    );
    if ($ml_res['status'] === 200 && is_array($ml_res['data'])) {
        $owner_uid = $owner['id'] ?? null;
        $target_cache = [];
        foreach ($ml_res['data'] as $lnk) {
            $tid = $lnk['target_route_id'] ?? '';
            if ($tid && !array_key_exists($tid, $target_cache)) {
                $tr = supabase_request('GET',
                    '/rest/v1/routes?id=eq.' . urlencode($tid)
                    . '&experience_type=eq.MEMORY&select=id,title,visibility,owner_id',
                    null, null, true
                );
                $target_cache[$tid] = ($tr['status'] === 200 && !empty($tr['data'])) ? $tr['data'][0] : null;
            }
            $trow = $tid ? ($target_cache[$tid] ?? null) : null;
            $t_accessible = $trow && (
                ($trow['visibility'] ?? '') === 'public'
                || ($owner_uid && ($trow['owner_id'] ?? null) === $owner_uid)
            );
            // Älä paljasta yksityisen kartan nimeä ulkopuoliselle
            if (!$t_accessible) continue;
            $lnk['target_title'] = $trow['title'] ?? '';
            $map_links[] = $lnk;
        }
    }
}

$total_memories = array_sum(array_map(fn($p) => count($p['memories'] ?? []), $places));

// ── Dynaaminen sanasto (GEO vs. SVG_GRAPH) ────────────────────────────────────
$is_svg_graph = ($map && ($map['map_mode'] ?? 'GEO') === 'SVG_GRAPH');
$svg_template = $is_svg_graph ? strtolower((string)($map['svg_graph_data']['template'] ?? 'mindmap')) : '';
$vocab_map = [
    'mindmap'   => ['singular' => 'aihe',  'plural' => 'aihetta',  'cap_plural' => 'Aihetta',  'in_this' => 'Tähän aiheeseen'],
    'process'   => ['singular' => 'vaihe', 'plural' => 'vaihetta', 'cap_plural' => 'Vaihetta', 'in_this' => 'Tähän vaiheeseen'],
    'radial'    => ['singular' => 'teema', 'plural' => 'teemaa',   'cap_plural' => 'Teemaa',   'in_this' => 'Tähän teemaan'],
    'hierarchy' => ['singular' => 'kohde', 'plural' => 'kohdetta', 'cap_plural' => 'Kohdetta', 'in_this' => 'Tähän kohteeseen'],
];
$vocab = $is_svg_graph
    ? ($vocab_map[$svg_template] ?? $vocab_map['mindmap'])
    : [
        'singular'   => 'paikka',
        'plural'     => empty($all_collections) ? 'paikkaa' : 'kohdetta',
        'cap_plural' => empty($all_collections) ? 'Paikkaa' : 'Kohdetta',
        'in_this'    => 'Tähän kohteeseen',
    ];
$item_unit_plural = $is_svg_graph ? 'sisältöä' : 'muistoa';
$item_unit_cap    = $is_svg_graph ? 'Sisältöä' : 'Muistoa';
?>
<!DOCTYPE html>
<html lang="fi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title><?= $map ? h($map['title']) . ($is_svg_graph ? ' – Wonderin' : ' – Wonderin Muistokartta') : 'Muistokartta – Wonderin' ?></title>
  <meta name="description" content="<?= $map ? h(mb_substr($map['description'] ?? 'Henkilökohtainen muistokartta.', 0, 140)) : 'Wonderin muistokartta' ?>">
  <meta name="robots" content="noindex, nofollow">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="assets/style.css">
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    .viewer-hero {
      background: linear-gradient(135deg, var(--bg2), var(--bg3));
      border-bottom: 1px solid var(--border);
      padding: 22px 20px 18px;
      text-align: center;
    }
    .viewer-stats { display: flex; justify-content: center; gap: 24px; flex-wrap: wrap; margin-top: 14px; }
    .viewer-stat  { text-align: center; }
    .viewer-stat .n { font-size: 1.8rem; font-weight: 800; color: var(--gold); }
    .viewer-stat .l { font-size: .8rem;  color: var(--text2); }
    .viewer-media img {
      width: 100%; border-radius: 10px; margin-top: 10px;
      max-height: 280px; object-fit: contain;
      background: rgba(0,0,0,.25);
      cursor: zoom-in;
      transition: opacity .15s, transform .15s;
    }
    .viewer-media img:hover { opacity: .88; transform: scale(1.01); }
    .img-zoom-hint {
      font-size: .72rem; color: var(--text2); text-align: center;
      margin-top: 4px; opacity: .7;
    }
    /* ── Lightbox ──────────────────────────────────────────────── */
    #lightbox-overlay {
      display: none;
      position: fixed; inset: 0; z-index: 9000;
      background: rgba(0,0,0,.88);
      backdrop-filter: blur(6px);
      align-items: center; justify-content: center;
      padding: 20px;
      animation: lb-in .2s ease;
    }
    #lightbox-overlay.open { display: flex; }
    @keyframes lb-in {
      from { opacity: 0; } to { opacity: 1; }
    }
    #lightbox-box {
      background: var(--bg2);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      max-width: min(860px, 95vw);
      width: 100%;
      max-height: 92vh;
      overflow-y: auto;
      box-shadow: 0 24px 80px rgba(0,0,0,.7);
      animation: lb-slide .22s ease;
    }
    @keyframes lb-slide {
      from { transform: translateY(18px) scale(.97); opacity: 0; }
      to   { transform: none; opacity: 1; }
    }
    #lightbox-img {
      width: 100%;
      max-height: 65vh;
      object-fit: contain;
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      background: #000;
      display: block;
    }
    #lightbox-body {
      padding: 20px 24px 24px;
    }
    #lightbox-close {
      position: absolute; top: 12px; right: 16px;
      background: rgba(0,0,0,.6); border: none;
      color: #fff; font-size: 1.4rem; line-height: 1;
      width: 36px; height: 36px; border-radius: 50%;
      cursor: pointer; display: flex; align-items: center; justify-content: center;
      transition: background .15s;
    }
    #lightbox-close:hover { background: rgba(220,50,50,.7); }
    .viewer-story { font-size: .9rem; line-height: 1.7; color: var(--text2); white-space: pre-line; }
    #viewer-map { height: 360px; border-radius: var(--radius-lg); overflow: hidden; border: 1px solid var(--border2); margin: 20px 20px 0; }
    .place-toggle { background: none; border: none; cursor: pointer; font-size: 1.2rem; color: var(--text2); transition: transform .2s; }
    .place-toggle.open { transform: rotate(180deg); }
    /* ── Navigointibaari ────────────────────────────────────────────────── */
    #place-nav {
      position: sticky; top: 64px; z-index: 800;
      background: var(--bg2);
      border-bottom: 1px solid var(--border);
      padding: 10px 20px;
      display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    }
    #place-nav .nav-label {
      flex: 1; text-align: center;
      font-weight: 700; font-size: .95rem; color: var(--gold);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #place-nav select {
      background: var(--bg3); color: var(--text1); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 5px 10px; font-size: .82rem;
      max-width: 180px; cursor: pointer;
    }
    .viewer-place { scroll-margin-top: 110px; }

    /* ── SVG_GRAPH kaksiosainen näkymä (desktop + mobiili) ───────── */
    .svg-split-layout {
      display: grid;
      grid-template-columns: 1fr;
      gap: 16px;
      padding: 14px 16px 28px;
      max-width: 1600px;
      margin: 0 auto;
    }
    .svg-graph-pane {
      position: relative;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: #f6f5f0;
      height: 46vh;
      min-height: 300px;
      max-height: 460px;
    }
    .svg-graph-pane #viewer-map {
      width: 100%;
      height: 100%;
      margin: 0;
      border-radius: 0;
      border: none;
      background: transparent;
    }
    .svg-graph-controls {
      position: absolute;
      top: 10px;
      right: 10px;
      z-index: 500;
      display: flex;
      gap: 6px;
    }
    .svg-graph-controls button {
      background: rgba(15, 23, 42, 0.82);
      color: #f8fafc;
      border: 1px solid rgba(255,255,255,0.18);
      border-radius: 8px;
      padding: 6px 10px;
      font-size: .78rem;
      font-weight: 600;
      cursor: pointer;
      backdrop-filter: blur(6px);
    }
    .svg-graph-controls button:hover { background: rgba(15, 23, 42, 0.95); }
    .svg-graph-pane.is-fullscreen {
      position: fixed;
      inset: 0;
      z-index: 8500;
      height: 100vh !important;
      max-height: none !important;
      border-radius: 0;
      border: none;
    }
    .svg-content-pane {
      background: var(--bg2);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .svg-content-header {
      border-bottom: 1px solid var(--border);
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    .svg-content-header h2 {
      font-size: 1.25rem;
      margin: 4px 0 6px;
    }
    .svg-content-pane .viewer-wrap {
      padding: 0;
      margin: 0;
      max-width: none;
    }
    .svg-content-pane .viewer-place {
      border: none;
      background: transparent;
      box-shadow: none;
      margin: 0;
      padding: 0;
    }
    .svg-content-pane .viewer-place-header {
      display: none !important;
    }
    .svg-content-pane .viewer-place-body {
      padding: 0 !important;
      border-top: none !important;
    }
    .svg-node-pin {
      transition: transform .18s ease, filter .18s ease;
    }
    .svg-node-pin.is-active {
      transform: scale(1.22);
      filter: drop-shadow(0 0 10px rgba(232,184,75,0.95));
    }
    #wonderin-breadcrumb-bar {
      display: none;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 18px;
      background: var(--bg2);
      border-bottom: 1px solid var(--border);
      font-size: .82rem;
    }
    .crumb-link {
      color: var(--gold);
      text-decoration: none;
      font-weight: 600;
    }
    .crumb-link:hover { text-decoration: underline; }
    .svg-open-map-card {
      margin-bottom: 14px;
      padding: 14px 16px;
      border-radius: 12px;
      border: 1px solid rgba(232,184,75,0.45);
      background: linear-gradient(135deg, rgba(232,184,75,0.14), rgba(212,134,58,0.08));
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    @media (min-width: 960px) {
      .svg-split-layout {
        grid-template-columns: minmax(0, 64%) minmax(320px, 36%);
        align-items: stretch;
        height: calc(100vh - 170px);
        min-height: 520px;
      }
      .svg-graph-pane {
        height: 100%;
        max-height: none;
      }
      .svg-content-pane {
        height: 100%;
        overflow-y: auto;
      }
    }
  </style>
</head>
<body>

<!-- Topbar -->
<nav class="topbar">
  <div class="topbar-brand">
    <div class="topbar-logo">W</div>
    <div>
      <div class="topbar-title">Wonderin</div>
      <div class="topbar-sub"><?= $is_svg_graph ? 'Interaktiivinen esitys' : 'Muistokartta' ?></div>
    </div>
  </div>
  <div class="topbar-nav">
    <?php if (!$owner): ?>
    <a href="index.php" class="btn btn-outline btn-sm">🔑 Kirjaudu sisään</a>
    <?php else: ?>
    <a href="editor.php" class="btn btn-gold btn-sm">✏️ Editori</a>
    <?php endif; ?>
  </div>
</nav>

<!-- Karttojen välinen murupolku -->
<div id="wonderin-breadcrumb-bar"></div>

<?php if ($error): ?>
<!-- Virheviesti -->
<div class="landing-hero" style="min-height:calc(100vh - 64px);">
  <div class="hero-icon" style="background:rgba(248,113,113,.2);font-size:2rem;">🔒</div>
  <h1 style="max-width:500px;text-align:center;"><?= h($error) ?></h1>
  <p class="text-muted mt-8">Muistokartan katseluoikeus saattaa olla päättynyt tai linkki on virheellinen.</p>
  <a href="index.php" class="btn btn-outline mt-20">← Etusivulle</a>
</div>

<?php elseif (!$map): ?>
<!-- Syötä katselukoodi -->
<div class="landing-hero" style="min-height:calc(100vh - 64px);">
  <div class="hero-icon">🎞️</div>
  <h1>Avaa muistokartta</h1>
  <p class="text-muted mt-8">Syötä saamasi 6-merkkinen katselukoodi.</p>
  <div class="card card-gold mt-20" style="max-width:380px;width:100%;">
    <form method="POST" action="index.php">
      <input type="hidden" name="action" value="viewer_pin">
      <div class="form-group">
        <label class="form-label">Katselukoodi</label>
        <input class="code-input form-control" type="text" name="pin" maxlength="6"
               placeholder="MUMMO7" oninput="this.value=this.value.toUpperCase()" required>
      </div>
      <button type="submit" class="btn btn-gold w-full mt-12">👁 Avaa muistokartta</button>
    </form>
  </div>
</div>

<?php else: ?>
<!-- Muistokartta löytyi – näytä se -->

<!-- Hero -->
<div class="viewer-hero">
  <h1 style="font-size:clamp(1.4rem,4vw,2rem);"><?= h($map['title']) ?></h1>
  <?php if (!empty($map['description'])): ?>
  <p class="text-muted mt-8" style="max-width:500px;margin:8px auto 0;"><?= h($map['description']) ?></p>
  <?php endif; ?>
  <div class="viewer-stats">
    <div class="viewer-stat"><div class="n"><?= count($places) ?></div><div class="l"><?= h($vocab['cap_plural']) ?></div></div>
    <div class="viewer-stat"><div class="n"><?= $total_memories ?></div><div class="l"><?= h($item_unit_cap) ?></div></div>
    <?php
      $years = array_filter(array_merge(...array_map(fn($p)=>array_column($p['memories']??[],'memory_year'),$places)));
      if ($years): sort($years);
    ?>
    <div class="viewer-stat"><div class="n"><?= h(min($years)) ?>–<?= h(max($years)) ?></div><div class="l">Vuodet</div></div>
    <?php endif; ?>
  </div>
  <?php
    $root_links = array_values(array_filter($map_links, fn($l) => empty($l['source_place_id'])));
    if (!empty($root_links)):
  ?>
  <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:14px;">
    <?php foreach ($root_links as $rl):
      $tgtNode = $rl['target_place_id'] ?: ($rl['target_node_id'] ?? '');
    ?>
    <button type="button" class="btn btn-outline btn-sm"
            onclick="openLinkedMap('<?= h($rl['target_route_id']) ?>', '<?= h($tgtNode) ?>')"
            style="border-color:rgba(232,184,75,0.5);color:var(--gold);">
      🔗 <?= h($rl['link_label'] ?: $rl['target_title']) ?> ↗
    </button>
    <?php endforeach; ?>
  </div>
  <?php endif; ?>
</div>

<?php if ($places): ?>
<!-- Navigointibaari -->
<div id="place-nav">
  <button class="btn btn-outline btn-sm" onclick="navigateTo(0)" title="Ensimmäinen">⏮</button>
  <button class="btn btn-outline btn-sm" id="btn-prev" onclick="navigatePrev()">◄ Edellinen</button>
  <div class="nav-label" id="nav-label"><?= h($places[0]['title'] ?? $places[0]['name'] ?? '') ?></div>
  <select id="place-jump" onchange="navigateTo(parseInt(this.value))" title="Siirry kohteeseen">
    <?php foreach ($places as $pi => $p): ?>
    <option value="<?= $pi ?>"><?= $pi+1 ?>. <?= h(mb_substr($p['title'] ?? $p['name'] ?? '', 0, 30)) ?></option>
    <?php endforeach; ?>
  </select>
  <button class="btn btn-outline btn-sm" id="btn-next" onclick="navigateNext()">Seuraava ►</button>
</div>

<?php if ($is_svg_graph): ?>
<div class="svg-split-layout">
  <div class="svg-graph-pane" id="svg-graph-pane">
    <div class="svg-graph-controls">
      <button type="button" onclick="fitSvgGraph()" title="Sovita graafi ruudulle">⊡ Sovita</button>
      <button type="button" id="btn-svg-fullscreen" onclick="toggleSvgFullscreen()">⛶ Koko näyttö</button>
    </div>
    <div id="viewer-map"></div>
  </div>
  <div class="svg-content-pane" id="svg-content-pane">
    <div class="svg-content-header">
      <div class="text-xs text-muted" id="svg-active-meta"></div>
      <h2 id="svg-active-title"><?= h($places[0]['title'] ?? $places[0]['name'] ?? '') ?></h2>
      <p class="text-sm text-muted" id="svg-active-desc" style="margin:6px 0 0;display:none;white-space:pre-line;line-height:1.55;"></p>
    </div>
    <div id="svg-learning-slot"></div>
    <div id="svg-open-map-slot"></div>
<?php else: ?>
<div id="viewer-map"></div>
<?php endif; ?>
<?php endif; ?>

<!-- Sisältökohteet -->
<div class="viewer-wrap">
  <?php foreach ($places as $pi => $place): ?>
  <div class="viewer-place" id="viewer-place-<?= $pi ?>" style="<?= ($is_svg_graph && $pi !== 0) ? 'display:none;' : '' ?>">
    <div class="viewer-place-header" onclick="navigateTo(<?= $pi ?>)">
      <div style="min-width:26px;height:26px;background:<?= !empty($place['is_placeless']) ? '#10b981' : 'var(--gold)' ?>;color:<?= !empty($place['is_placeless']) ? '#042f2e' : '#1a1200' ?>;font-size:.8rem;font-weight:800;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;"><?= !empty($place['is_placeless']) ? '🗂️' : ($pi+1) ?></div>
      <div style="flex:1;">
        <div class="place-name"><?= h($place['title'] ?? $place['name'] ?? 'Paikka') ?></div>
        <?php if (!$is_svg_graph && !empty($place['lat']) && !empty($place['lng'])): ?>
        <div class="text-muted text-xs"><?= number_format((float)$place['lat'], 4) ?>, <?= number_format((float)$place['lng'], 4) ?></div>
        <?php elseif (!empty($place['is_placeless']) && !empty($place['description'])): ?>
        <div class="text-muted text-xs"><?= h($place['description']) ?></div>
        <?php endif; ?>
      </div>
      <span class="badge badge-editable" style="font-size:.72rem;"><?= count($place['memories']) ?> <?= h($item_unit_plural) ?></span>
      <button class="place-toggle <?= $pi === 0 ? 'open' : '' ?>" id="toggle-<?= $pi ?>">▼</button>
    </div>
    <div class="viewer-place-body" id="place-body-<?= $pi ?>" <?= $pi === 0 ? '' : 'style="display:none;"' ?>>
      <?php
        $place_db_links = !$is_svg_graph
          ? array_values(array_filter($map_links, fn($l) => ($l['source_place_id'] ?? null) === ($place['id'] ?? null)))
          : [];
        if (!empty($place_db_links)):
      ?>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
        <?php foreach ($place_db_links as $pl):
          $tgtNode = $pl['target_place_id'] ?: ($pl['target_node_id'] ?? '');
        ?>
        <div class="svg-open-map-card" style="margin-bottom:0;">
          <div>
            <div style="font-weight:700;font-size:.9rem;color:var(--gold);">🔗 <?= h($pl['link_label'] ?: $pl['target_title']) ?></div>
            <div class="text-xs text-muted">Linkitetty kartta: <?= h($pl['target_title']) ?></div>
          </div>
          <button type="button" class="btn btn-gold btn-sm" onclick="openLinkedMap('<?= h($pl['target_route_id']) ?>', '<?= h($tgtNode) ?>')">Avaa kartta ↗</button>
        </div>
        <?php endforeach; ?>
      </div>
      <?php endif; ?>
      <?php if (!empty($place['collections'])): ?>
      <div class="viewer-topic-bar" id="topic-bar-<?= $pi ?>" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">
        <button type="button" class="btn btn-gold btn-sm topic-pill active" data-col="" onclick="filterViewerCollection(<?= $pi ?>, '')">
          Kaikki (<?= count($place['memories']) ?>)
        </button>
        <?php foreach ($place['collections'] as $col):
          $col_cnt = count(array_filter($place['memories'], fn($m) => ($m['collection_id'] ?? null) === $col['id']));
        ?>
        <button type="button" class="btn btn-outline btn-sm topic-pill" data-col="<?= h($col['id']) ?>" onclick="filterViewerCollection(<?= $pi ?>, '<?= h($col['id']) ?>')">
          🗂️ <?= h($col['title']) ?> (<?= $col_cnt ?>)
        </button>
        <?php endforeach; ?>
      </div>
      <?php endif; ?>
      <?php if (empty($place['memories'])): ?>
        <p class="text-muted text-sm svg-empty-msg" id="empty-msg-<?= $pi ?>"><?= $is_svg_graph ? (h($vocab['in_this']) . ' ei ole vielä lisätty sisältöä.') : 'Ei muistoja tässä kohteessa.' ?></p>
      <?php else: ?>
        <div class="memory-timeline">
          <?php foreach ($place['memories'] as $mi => $m): ?>
          <div class="memory-card" data-collection-id="<?= h($m['collection_id'] ?? '') ?>">
            <?php $my = $m['year'] ?? ($m['memory_year'] ?? ''); if (!empty($my)): ?>
            <div class="memory-year">📅 <?= h($my) ?></div>
            <?php endif; ?>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div class="memory-title"><?= h($m['title'] ?? ($m['memory_title'] ?? 'Muisto')) ?></div>
              <?php $speech_text = h($m['title'] ?? '') . (!empty($my) ? ('. Vuosi ' . h($my)) : '') . '. ' . h($m['description'] ?? ($m['story_text'] ?? '')); ?>
              <button type="button" class="btn btn-outline btn-sm tts-btn" style="font-size:.76rem;padding:3px 10px;"
                      onclick="toggleSpeech(this, `<?= addslashes($speech_text) ?>`)" title="Kuuntele puheteksti">
                🔊 Kuuntele
              </button>
            </div>
            <?php $st = $m['description'] ?? ($m['story_text'] ?? ''); if (!empty($st)): ?>
            <div class="viewer-story mt-8"><?= h($st) ?></div>
            <?php endif; ?>
            <?php if (!empty($m['media_url'])): ?>
            <div class="viewer-media">
              <?php if (($m['media_type'] ?? '') === 'IMAGE'): ?>
                <?php
                  $lt = h($m['title'] ?? ($m['memory_title'] ?? ''));
                  $ls = h($m['description'] ?? ($m['story_text'] ?? ''));
                  $lu = h($m['media_url']);
                ?>
                <div style="position:relative;">
                  <img src="<?= $lu ?>" alt="<?= $lt ?>"
                       loading="lazy" referrerpolicy="no-referrer"
                       onclick="openLightbox('<?= $lu ?>','<?= $lt ?>',`<?= addslashes($ls) ?>`)"
                       title="Klikkaa suurentaaksesi">
                  <div class="img-zoom-hint">🔍 Klikkaa suurentaaksesi</div>
                </div>
              <?php elseif (($m['media_type'] ?? '') === 'VIDEO'): ?>
                <?php
                  $vu  = $m['media_url'];
                  $vt  = h($m['title'] ?? ($m['memory_title'] ?? ''));
                  $vs  = h($m['description'] ?? ($m['story_text'] ?? ''));
                  $ytid = null;
                  $is_google_photos = false;
                  if (preg_match('/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]+)/', $vu, $ym)) {
                      $ytid = $ym[1];
                  } elseif (preg_match('#(photos\.app\.goo\.gl|photos\.google\.com|lh3\.googleusercontent\.com)#i', $vu)) {
                      $is_google_photos = true;
                  }
                ?>
                <?php if ($ytid): ?>
                <!-- YouTube thumbnail + play-painike kortissa -->
                <div class="yt-thumb-wrap" onclick="openVideoLightbox('<?= h($ytid) ?>','<?= $vt ?>',`<?= addslashes($vs) ?>`)"
                     style="position:relative;margin-top:10px;border-radius:10px;overflow:hidden;cursor:pointer;aspect-ratio:16/9;background:#000;">
                  <img src="https://img.youtube.com/vi/<?= h($ytid) ?>/hqdefault.jpg"
                       alt="<?= $vt ?>" loading="lazy"
                       style="width:100%;height:100%;object-fit:cover;opacity:.85;display:block;">
                  <!-- Play-nappi -->
                  <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
                    <div style="width:60px;height:60px;background:rgba(255,0,0,.88);border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 20px rgba(0,0,0,.5);transition:transform .15s;">
                      <svg viewBox="0 0 24 24" fill="#fff" width="28" height="28"><path d="M8 5v14l11-7z"/></svg>
                    </div>
                  </div>
                  <div style="position:absolute;bottom:8px;left:10px;font-size:.72rem;color:rgba(255,255,255,.75);">▶ Katso video</div>
                </div>
                <div class="img-zoom-hint">▶ Klikkaa katsoaksesi YouTube-videota</div>
                <?php elseif ($is_google_photos): ?>
                <!-- Google Kuvat -video: avautuu uuteen välilehteen -->
                <a href="<?= h($vu) ?>" target="_blank" rel="noopener noreferrer"
                   style="display:flex;align-items:center;gap:12px;margin-top:10px;padding:16px 20px;border-radius:12px;
                          background:linear-gradient(135deg, rgba(66,133,244,.15), rgba(219,68,55,.10));
                          border:1px solid rgba(66,133,244,.35);text-decoration:none;transition:all .2s;cursor:pointer;"
                   onmouseover="this.style.borderColor='rgba(66,133,244,.7)';this.style.transform='translateY(-1px)'"
                   onmouseout="this.style.borderColor='rgba(66,133,244,.35)';this.style.transform='none'">
                  <div style="width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,#4285F4,#EA4335);display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 4px 12px rgba(66,133,244,.4);">
                    <svg viewBox="0 0 24 24" fill="#fff" width="22" height="22"><path d="M8 5v14l11-7z"/></svg>
                  </div>
                  <div>
                    <div style="font-weight:700;font-size:.9rem;color:var(--text1);">▶ Avaa video Google Kuvissa</div>
                    <div style="font-size:.72rem;color:var(--text2);margin-top:2px;">Videoleike avautuu uudelle välilehdelle</div>
                  </div>
                </a>
                <?php else: ?>
                <!-- Muu video-tiedosto -->
                <div style="margin-top:10px;border-radius:10px;overflow:hidden;background:var(--bg3);cursor:pointer;padding:16px;text-align:center;"
                     onclick="openVideoLightbox(null,'<?= $vt ?>',`<?= addslashes($vs) ?>`, '<?= h($vu) ?>')">
                  <span style="font-size:2rem;">🎬</span>
                  <div class="img-zoom-hint mt-4">▶ Klikkaa toistaaksesi video</div>
                </div>
                <?php endif; ?>
              <?php elseif (($m['media_type'] ?? '') === 'AUDIO'): ?>
                <audio controls src="<?= h($m['media_url']) ?>" style="width:100%;margin-top:8px;"></audio>
              <?php elseif (stripos((string)$m['media_url'], '/wonderin/flip/') !== false): ?>
                <?php
                  $ft = h($m['title'] ?? ($m['memory_title'] ?? 'Flipbook-kuvaesitys'));
                  $fu = h($m['media_url']);
                ?>
                <button type="button"
                        onclick="openFlipbookViewerLightbox('<?= $fu ?>', '<?= $ft ?>')"
                        class="btn btn-gold btn-sm mt-8"
                        style="display:inline-flex;align-items:center;gap:8px;padding:10px 16px;font-weight:700;">
                  <span>📖 Avaa Flipbook-kuvaesitys</span>
                </button>
              <?php else: ?>
                <a href="<?= h($m['media_url']) ?>" target="_blank" class="btn btn-outline btn-sm mt-8">📄 Avaa liite</a>
              <?php endif; ?>
            </div>
            <?php endif; ?>
          </div>
          <?php if ($mi < count($place['memories']) - 1): ?>
          <div class="timeline-connector"></div>
          <?php endif; ?>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>
    </div>
  </div>
  <?php endforeach; ?>

  <?php if (empty($places)): ?>
  <div style="text-align:center;padding:60px 20px;">
    <p class="text-muted"><?= $is_svg_graph ? 'Esityksessä ei ole vielä sisältöä.' : 'Muistokartalla ei ole vielä paikkoja tai muistoja.' ?></p>
  </div>
  <?php endif; ?>

  <?php if (!$is_svg_graph): ?>
  <!-- Footer -->
  <div class="divider mt-32 mb-16"></div>
  <div style="text-align:center;" class="text-muted text-sm">
    <p>Muistokartta on luotu <strong>Wonderin</strong>-palvelulla · <a href="https://mediazoo.fi" target="_blank" class="text-gold">Mediazoo.fi</a></p>
    <p class="mt-4">Katseluoikeus: <?= $map['view_expires_at'] ? date('d.m.Y', strtotime($map['view_expires_at'])) : 'jatkuva' ?></p>
  </div>
  <?php endif; ?>
</div>
<?php if ($is_svg_graph && $places): ?>
  </div><!-- /.svg-content-pane -->
</div><!-- /.svg-split-layout -->
<div style="text-align:center;padding:8px 16px 24px;" class="text-muted text-sm">
  <p>Toteutettu <strong>Wonderin</strong>-alustalla · <a href="https://mediazoo.fi" target="_blank" class="text-gold">Mediazoo.fi</a></p>
</div>
<?php endif; ?>

<!-- Lightbox (kuva + video) -->
<div id="lightbox-overlay" onclick="closeLightbox(event)">
  <div id="lightbox-box" role="dialog" aria-modal="true">
    <button id="lightbox-close" onclick="closeLightbox()" aria-label="Sulje">&times;</button>
    <!-- Kuvatila -->
    <img id="lightbox-img" src="" alt="" referrerpolicy="no-referrer" style="display:none;">
    <!-- Videotila -->
    <div id="lightbox-video-wrap" style="display:none;position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:var(--radius-lg) var(--radius-lg) 0 0;background:#000;">
      <iframe id="lightbox-iframe" src="" allowfullscreen allow="autoplay"
              style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;"></iframe>
      <video id="lightbox-video" src="" controls
             style="position:absolute;top:0;left:0;width:100%;height:100%;"></video>
    </div>
    <div id="lightbox-body">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <div id="lightbox-title" style="font-weight:700;font-size:1.1rem;"></div>
        <button id="lightbox-tts-btn" class="btn btn-outline btn-sm" onclick="toggleLightboxSpeech()" style="font-size:.78rem;padding:3px 10px;flex-shrink:0;">
          🔊 Kuuntele
        </button>
      </div>
      <div id="lightbox-story" class="viewer-story"></div>
    </div>
  </div>
</div>

<!-- Flipbook-kuvaesityksen katselumodaali -->
<div id="flipbook-viewer-overlay" onclick="if(event.target===this)closeFlipbookViewerLightbox()"
     style="display:none;position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:16px;">
  <div style="width:95vw;max-width:1180px;height:88vh;background:#0b0f19;border:1px solid rgba(255,255,255,.12);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(0,0,0,.6);">
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 18px;border-bottom:1px solid rgba(255,255,255,.1);color:#fff;">
      <span id="flipbook-viewer-title" style="font-weight:700;font-size:.98rem;">📖 Flipbook-kuvaesitys</span>
      <button type="button" onclick="closeFlipbookViewerLightbox()"
              style="background:transparent;border:0;color:#ccc;font-size:1.4rem;cursor:pointer;line-height:1;padding:2px 6px;" aria-label="Sulje">&times;</button>
    </div>
    <iframe id="flipbook-viewer-iframe" src="about:blank" style="flex:1;width:100%;border:0;background:#FBF9F5;"></iframe>
  </div>
</div>

<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
const MAP_TITLE = <?= json_encode($map['title'] ?? 'Esitys') ?>;
const PLACES = <?= json_encode($places) ?>;
const MAP_MODE = <?= json_encode($map['map_mode'] ?? 'GEO') ?>;
const SVG_GRAPH_DATA = <?= json_encode($map['svg_graph_data'] ?? null) ?>;
const MAP_LINKS = <?= json_encode($map_links ?? []) ?>;
const ITEM_UNIT_PLURAL = <?= json_encode($item_unit_plural) ?>;
let svgBounds = null;

// ── Murupolku ja karttojen väliset linkit (open_map) ──────────────────────────
const TRAIL_KEY = 'wonderin_nav_trail';
function getNavTrail() {
  try {
    const raw = sessionStorage.getItem(TRAIL_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
function setNavTrail(arr) {
  try { sessionStorage.setItem(TRAIL_KEY, JSON.stringify(arr)); } catch {}
}
function renderBreadcrumbBar() {
  const bar = document.getElementById('wonderin-breadcrumb-bar');
  if (!bar) return;
  const trail = getNavTrail();
  if (!trail.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  const prev = trail[trail.length - 1];
  const crumbsHtml = trail.map((item, idx) =>
    `<a href="#" class="crumb-link" onclick="jumpToTrail(${idx});return false;">${item.title || 'Kartta'}</a>`
  ).join(' <span class="text-muted">→</span> ');
  bar.innerHTML = `
    <button type="button" class="btn btn-outline btn-sm" onclick="goBackTrail()" style="padding:3px 10px;font-size:.78rem;">← Palaa ylemmälle tasolle</button>
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
      ${crumbsHtml} <span class="text-muted">→</span> <strong>${MAP_TITLE}</strong>
    </div>`;
}
function goBackTrail() {
  const trail = getNavTrail();
  if (!trail.length) return;
  const prev = trail.pop();
  setNavTrail(trail);
  window.location.href = prev.url;
}
function jumpToTrail(idx) {
  const trail = getNavTrail();
  if (idx < 0 || idx >= trail.length) return;
  const target = trail[idx];
  setNavTrail(trail.slice(0, idx));
  window.location.href = target.url;
}
function openLinkedMap(mapId, targetNodeId) {
  if (!mapId) return;
  const trail = getNavTrail();
  const cleanCurrent = window.location.href;
  if (!trail.length || trail[trail.length - 1].url !== cleanCurrent) {
    trail.push({ url: cleanCurrent, title: MAP_TITLE });
    setNavTrail(trail);
  }
  const params = new URLSearchParams();
  params.set('id', mapId);
  if (targetNodeId) params.set('node', targetNodeId);
  if (new URLSearchParams(window.location.search).get('view')) params.set('view', '1');
  window.location.href = 'viewer.php?' + params.toString();
}
function getNodeActionForPlace(p) {
  if (!SVG_GRAPH_DATA || !Array.isArray(SVG_GRAPH_DATA.nodes) || !p || !p.node_id) return null;
  const node = SVG_GRAPH_DATA.nodes.find(n => n.id === p.node_id);
  return (node && node.action && node.action.type === 'open_map' && node.action.map_id) ? node.action : null;
}
function getLinksForPlace(p) {
  const result = [];
  if (p && p.id && Array.isArray(MAP_LINKS)) {
    MAP_LINKS.forEach(l => {
      if (l.source_place_id === p.id) {
        result.push({
          map_id: l.target_route_id,
          target_node_id: l.target_place_id || l.target_node_id || '',
          label: l.link_label || l.target_title || 'Avaa kartta',
          subtitle: l.target_title ? `Linkitetty kartta: ${l.target_title}` : 'Syventävä karttapohja',
        });
      }
    });
  }
  const legacyAct = getNodeActionForPlace(p);
  if (legacyAct && !result.some(r => r.map_id === legacyAct.map_id && r.target_node_id === (legacyAct.target_node_id || ''))) {
    result.push({
      map_id: legacyAct.map_id,
      target_node_id: legacyAct.target_node_id || '',
      label: 'Avaa kartta',
      subtitle: 'Tämä aihe linkittyy omaan laajempaan kokonaisuuteensa.',
    });
  }
  return result;
}
const LEARNING_ROLE_LABELS = {
  topic: 'AIHE',
  lesson: 'OPPI',
  video: 'VIDEO',
  exercise: 'HARJOITUS',
  checklist: 'TARKISTUS',
  quiz: 'TIETOVISA',
  place: 'PAIKKA',
  route: 'REITTI',
  submap: 'ALIKARTTA',
};
const svgLearningChecks = {};
const svgLearningQuiz = {};
function escHtml(v) {
  return String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function toggleSvgCheck(nodeKey, itemIdx) {
  const k = nodeKey + ':' + itemIdx;
  svgLearningChecks[k] = !svgLearningChecks[k];
  navigateTo(currentIdx);
}
function pickSvgQuiz(nodeKey, qIdx, optIdx) {
  svgLearningQuiz[nodeKey + ':' + qIdx] = optIdx;
  navigateTo(currentIdx);
}
function jumpToNodeId(nodeId) {
  const targetIdx = PLACES.findIndex(pl => pl.node_id === nodeId);
  if (targetIdx >= 0) navigateTo(targetIdx);
}
function getYtIdFromUrl(url) {
  if (!url) return null;
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
function findYtUrlInText(text) {
  if (!text) return null;
  const m = String(text).match(/https?:\/\/(?:www\.)?(?:youtube\.com\/(?:watch\?[^\s]+|shorts\/[^\s]+|embed\/[^\s]+)|youtu\.be\/[^\s]+)/i);
  return m ? m[0].replace(/[),.;]+$/, '') : null;
}
function closeSvgVideoPopup() {
  const el = document.getElementById('svg-video-popup');
  if (el) el.remove();
}
function openSvgVideoPopup(url, title) {
  closeSvgVideoPopup();
  const ytId = getYtIdFromUrl(url);
  const overlay = document.createElement('div');
  overlay.id = 'svg-video-popup';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,.84);display:flex;align-items:center;justify-content:center;padding:16px;';
  overlay.onclick = closeSvgVideoPopup;
  const box = document.createElement('div');
  box.style.cssText = 'width:100%;max-width:860px;background:#0f172a;border:1px solid rgba(255,255,255,.15);border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.6);';
  box.onclick = (e) => e.stopPropagation();
  const head = `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.1);color:#f8fafc;font-size:.88rem;font-weight:700;"><span>${escHtml(title || 'Video')}</span><button type="button" onclick="closeSvgVideoPopup()" style="background:none;border:none;color:#cbd5e1;font-size:1.1rem;cursor:pointer;">✕</button></div>`;
  const media = ytId
    ? `<div style="position:relative;padding-top:56.25%;background:#000;"><iframe src="https://www.youtube-nocookie.com/embed/${escHtml(ytId)}?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0;"></iframe></div>`
    : `<div style="background:#000;"><video src="${escHtml(url)}" controls autoplay style="width:100%;max-height:75vh;display:block;"></video></div>`;
  box.innerHTML = head + media;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
}
function renderSvgLearningBlock(svgNode, p, idx) {
  const parts = [];
  const learning = (svgNode && svgNode.learning && typeof svgNode.learning === 'object') ? svgNode.learning : null;
  const role = (svgNode && svgNode.learningRole) ? String(svgNode.learningRole) : '';
  const roleBadge = LEARNING_ROLE_LABELS[role] || '';
  const dur = learning && learning.durationMin ? Number(learning.durationMin) : 0;

  if (roleBadge || dur > 0) {
    parts.push(`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0 10px;">
      ${roleBadge ? `<span style="background:#18181b;color:#fff;font-size:.7rem;font-weight:700;padding:2px 9px;border-radius:999px;letter-spacing:.04em;">${escHtml(roleBadge)}</span>` : ''}
      ${dur > 0 ? `<span style="font-size:.76rem;color:#94a3b8;">⏱ ${dur} min</span>` : ''}
    </div>`);
  }

  const descForVideo = (p && p.description) ? p.description : (svgNode && svgNode.description ? svgNode.description : '');
  const resolvedVideo = (learning && learning.videoUrl) ? learning.videoUrl : findYtUrlInText(descForVideo);
  if (resolvedVideo) {
    const safeUrl = String(resolvedVideo).replace(/'/g, "\\'");
    const safeTitle = String((p && (p.title || p.name)) || (svgNode && svgNode.label) || 'Video').replace(/'/g, "\\'");
    parts.push(`<div style="margin:8px 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(59,130,246,.35);background:rgba(30,58,138,.22);display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <div style="font-size:.78rem;font-weight:700;color:#93c5fd;">🎬 Video-opastus</div>
      <button type="button" class="btn btn-sm" style="background:#2563eb;color:#fff;border:none;cursor:pointer;" onclick="openSvgVideoPopup('${safeUrl}', '${safeTitle}')">Toista ▶</button>
    </div>`);
  }

  const nodeKey = (svgNode && svgNode.id) ? String(svgNode.id) : ('idx-' + idx);
  if (learning && Array.isArray(learning.checklist) && learning.checklist.length > 0) {
    const itemsHtml = learning.checklist.map((item, cIdx) => {
      const checked = Boolean(svgLearningChecks[nodeKey + ':' + cIdx]);
      return `<button type="button" onclick="toggleSvgCheck('${escHtml(nodeKey)}', ${cIdx})" style="display:flex;align-items:flex-start;gap:8px;width:100%;text-align:left;padding:6px 8px;border-radius:8px;border:1px solid rgba(16,185,129,.25);background:${checked ? 'rgba(16,185,129,.18)' : 'rgba(15,23,42,.35)'};color:${checked ? '#94a3b8' : '#e2e8f0'};font-size:.8rem;cursor:pointer;margin-top:5px;">
        <span>${checked ? '☑' : '☐'}</span>
        <span style="${checked ? 'text-decoration:line-through;' : ''}">${escHtml(item)}</span>
      </button>`;
    }).join('');
    parts.push(`<div style="margin:10px 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(16,185,129,.35);background:rgba(6,78,59,.22);">
      <div style="font-size:.78rem;font-weight:700;color:#6ee7b7;">✅ Tarkistuslista</div>
      ${itemsHtml}
    </div>`);
  }

  if (learning && Array.isArray(learning.quiz) && learning.quiz.length > 0) {
    const qHtml = learning.quiz.map((q, qIdx) => {
      const picked = svgLearningQuiz[nodeKey + ':' + qIdx];
      const opts = Array.isArray(q.options) ? q.options : [];
      const optsHtml = opts.map((opt, oIdx) => {
        const isPicked = picked === oIdx;
        const isRight = oIdx === Number(q.answerIndex || 0);
        let bg = 'rgba(15,23,42,.45)', bd = 'rgba(148,163,184,.25)', col = '#e2e8f0';
        if (picked !== undefined) {
          if (isRight) { bg = 'rgba(16,185,129,.25)'; bd = 'rgba(16,185,129,.65)'; col = '#a7f3d0'; }
          else if (isPicked) { bg = 'rgba(239,68,68,.22)'; bd = 'rgba(239,68,68,.6)'; col = '#fecaca'; }
        }
        return `<button type="button" onclick="pickSvgQuiz('${escHtml(nodeKey)}', ${qIdx}, ${oIdx})" style="display:block;width:100%;text-align:left;padding:6px 9px;border-radius:8px;border:1px solid ${bd};background:${bg};color:${col};font-size:.78rem;cursor:pointer;margin-top:4px;">${escHtml(opt)}</button>`;
      }).join('');
      return `<div style="margin-top:7px;">
        <div style="font-size:.8rem;font-weight:600;color:#f1f5f9;">${escHtml(q.question || '')}</div>
        ${optsHtml}
      </div>`;
    }).join('');
    parts.push(`<div style="margin:10px 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(168,85,247,.35);background:rgba(88,28,135,.2);">
      <div style="font-size:.78rem;font-weight:700;color:#d8b4fe;">❓ Tietovisa</div>
      ${qHtml}
    </div>`);
  }

  const lPath = (SVG_GRAPH_DATA && Array.isArray(SVG_GRAPH_DATA.learningPath)) ? SVG_GRAPH_DATA.learningPath : [];
  if (lPath.length > 1 && svgNode && svgNode.id) {
    const pIdx = lPath.findIndex(s => s && s.nodeId === svgNode.id);
    if (pIdx !== -1) {
      const prevStep = pIdx > 0 ? lPath[pIdx - 1] : null;
      const nextStep = pIdx < lPath.length - 1 ? lPath[pIdx + 1] : null;
      parts.push(`<div style="margin:10px 0;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(15,23,42,.35);display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <span style="font-size:.75rem;color:#cbd5e1;">Koulutuspolku: ${pIdx + 1} / ${lPath.length}</span>
        <div style="display:flex;gap:6px;">
          ${prevStep ? `<button type="button" class="btn btn-sm" onclick="jumpToNodeId('${escHtml(prevStep.nodeId)}')">← Edellinen</button>` : ''}
          ${nextStep ? `<button type="button" class="btn btn-gold btn-sm" onclick="jumpToNodeId('${escHtml(nextStep.nodeId)}')">Seuraava →</button>` : ''}
        </div>
      </div>`);
    }
  }

  return parts.join('');
}
document.addEventListener('DOMContentLoaded', renderBreadcrumbBar);
let viewerMap  = null;
let placeMarkers = []; // indeksoitu samoin kuin PLACES
let currentIdx   = 0;
let currentTtsBtn = null;
let cachedVoices = [];

// Esilataa äänet (Chrome lataa asynkronisesti)
if ('speechSynthesis' in window) {
  cachedVoices = window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    cachedVoices = window.speechSynthesis.getVoices();
  };
}

// ── Puhesynteesi (TTS) ─────────────────────────────────────────────────────────
function toggleSpeech(btn, text) {
  if (!('speechSynthesis' in window)) {
    alert('Puhesynteesiä ei tueta tässä selaimessa.');
    return;
  }

  if (window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
    if (currentTtsBtn) {
      currentTtsBtn.innerHTML = '🔊 Kuuntele';
      currentTtsBtn.classList.remove('btn-gold');
      currentTtsBtn.classList.add('btn-outline');
    }
    if (currentTtsBtn === btn) {
      currentTtsBtn = null;
      return;
    }
  }

  const clean = (text || '').trim();
  if (!clean) return;

  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = 'fi-FI';
  utter.rate = 0.95;

  // Käytä esiladattuja ääniä tai hae uudelleen
  const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
  const fiVoice = voices.find(v => v.lang && v.lang.toLowerCase().startsWith('fi'));
  if (fiVoice) utter.voice = fiVoice;

  utter.onstart = () => {
    btn.innerHTML = '⏹ Pysäytä puhe';
    btn.classList.remove('btn-outline');
    btn.classList.add('btn-gold');
    currentTtsBtn = btn;
  };

  utter.onend = utter.onerror = () => {
    btn.innerHTML = '🔊 Kuuntele';
    btn.classList.remove('btn-gold');
    btn.classList.add('btn-outline');
    if (currentTtsBtn === btn) currentTtsBtn = null;
  };

  currentTtsBtn = btn;
  window.speechSynthesis.speak(utter);
}

function toggleLightboxSpeech() {
  const title = document.getElementById('lightbox-title')?.textContent || '';
  const story = document.getElementById('lightbox-story')?.textContent || '';
  const btn = document.getElementById('lightbox-tts-btn');
  if (btn) toggleSpeech(btn, title + '. ' + story);
}

// ── Lightbox: kuva ─────────────────────────────────────────────────────────────
function openLightbox(url, title, story) {
  _lightboxSetMeta(title, story);
  document.getElementById('lightbox-img').src     = url;
  document.getElementById('lightbox-img').alt     = title;
  document.getElementById('lightbox-img').style.display = '';
  document.getElementById('lightbox-video-wrap').style.display = 'none';
  document.getElementById('lightbox-iframe').src  = '';
  document.getElementById('lightbox-video').src   = '';
  _lightboxOpen();
}

// ── Lightbox: video (YouTube tai tiedosto) ─────────────────────────────────
function openVideoLightbox(ytid, title, story, videoUrl) {
  _lightboxSetMeta(title, story);
  document.getElementById('lightbox-img').style.display        = 'none';
  document.getElementById('lightbox-video-wrap').style.display = '';
  if (ytid) {
    document.getElementById('lightbox-iframe').src  = `https://www.youtube.com/embed/${ytid}?autoplay=1&rel=0`;
    document.getElementById('lightbox-video').style.display    = 'none';
    document.getElementById('lightbox-iframe').style.display   = '';
  } else {
    document.getElementById('lightbox-video').src   = videoUrl || '';
    document.getElementById('lightbox-video').style.display    = '';
    document.getElementById('lightbox-iframe').style.display   = 'none';
  }
  _lightboxOpen();
}

function _lightboxSetMeta(title, story) {
  document.getElementById('lightbox-title').textContent        = title || '';
  document.getElementById('lightbox-story').textContent        = story  || '';
  document.getElementById('lightbox-story').style.display      = story  ? '' : 'none';
  const lbBtn = document.getElementById('lightbox-tts-btn');
  if (lbBtn) {
    lbBtn.innerHTML = '🔊 Kuuntele';
    lbBtn.classList.remove('btn-gold');
    lbBtn.classList.add('btn-outline');
  }
}
function _lightboxOpen() {
  document.getElementById('lightbox-overlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeLightbox(e) {
  if (e && e.target !== document.getElementById('lightbox-overlay') &&
          e.target !== document.getElementById('lightbox-close')) return;
  document.getElementById('lightbox-overlay').classList.remove('open');
  // Pysäytä mahdollinen puhe
  if (window.speechSynthesis && window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
    if (currentTtsBtn) {
      currentTtsBtn.innerHTML = '🔊 Kuuntele';
      currentTtsBtn.classList.remove('btn-gold');
      currentTtsBtn.classList.add('btn-outline');
      currentTtsBtn = null;
    }
  }
  // Pysäytä video/iframe
  document.getElementById('lightbox-img').src    = '';
  document.getElementById('lightbox-iframe').src = '';
  document.getElementById('lightbox-video').src  = '';
  document.getElementById('lightbox-img').style.display        = 'none';
  document.getElementById('lightbox-video-wrap').style.display = 'none';
  document.body.style.overflow = '';
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('lightbox-overlay').classList.contains('open')) {
    closeLightbox({target: document.getElementById('lightbox-overlay')});
  }
  if (e.key === 'Escape' && document.getElementById('flipbook-viewer-overlay')?.style.display === 'flex') {
    closeFlipbookViewerLightbox();
  }
});

function openFlipbookViewerLightbox(url, title) {
  const overlay = document.getElementById('flipbook-viewer-overlay');
  const iframe = document.getElementById('flipbook-viewer-iframe');
  const titleEl = document.getElementById('flipbook-viewer-title');
  if (!overlay || !iframe) return;
  if (titleEl) titleEl.textContent = '📖 ' + (title || 'Flipbook-kuvaesitys');
  iframe.src = url;
  overlay.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeFlipbookViewerLightbox() {
  const overlay = document.getElementById('flipbook-viewer-overlay');
  const iframe = document.getElementById('flipbook-viewer-iframe');
  if (iframe) iframe.src = 'about:blank';
  if (overlay) overlay.style.display = 'none';
  document.body.style.overflow = '';
}

window.addEventListener('message', e => {
  if (e && e.data && e.data.type === 'CLOSE') {
    closeFlipbookViewerLightbox();
  }
});

// ── Leaflet-kartta (GEO tai SVG_GRAPH) ───────────────────────────────────────
function getViewerSvgDimensions() {
  const vb = (SVG_GRAPH_DATA && Array.isArray(SVG_GRAPH_DATA.viewBox) && SVG_GRAPH_DATA.viewBox.length === 4)
    ? SVG_GRAPH_DATA.viewBox : [0, 0, 1200, 800];
  return { width: Number(vb[2]) || 1200, height: Number(vb[3]) || 800 };
}

function getViewerPlaceCoords(p) {
  if (MAP_MODE === 'SVG_GRAPH') {
    if (p.canvas_x == null || p.canvas_y == null) return null;
    const nodes = (SVG_GRAPH_DATA && Array.isArray(SVG_GRAPH_DATA.nodes)) ? SVG_GRAPH_DATA.nodes : [];
    const node = p.node_id ? nodes.find(n => n.id === p.node_id) : null;
    if (p.node_id && nodes.length > 0 && !node) return null;
    const { height } = getViewerSvgDimensions();
    const nw = Number(node?.width) || 146;
    const nh = Number(node?.height) || 46;
    const edgeX = Number(p.canvas_x) + (nw / 2) - 4;
    const edgeY = Number(p.canvas_y) - (nh / 2) + 4;
    return [height - edgeY, edgeX];
  }
  if (!p.lat || !p.lng) return null;
  return [Number(p.lat), Number(p.lng)];
}

(function initViewerMap() {
  if (!PLACES.length) return;
  const isSvg = (MAP_MODE === 'SVG_GRAPH' && SVG_GRAPH_DATA && SVG_GRAPH_DATA.svg);

  if (isSvg) {
    const { width, height } = getViewerSvgDimensions();
    svgBounds = [[0, 0], [height, width]];
    viewerMap = L.map('viewer-map', { crs: L.CRS.Simple, minZoom: -2, maxZoom: 3, attributionControl: false });
    const parser = new DOMParser();
    const doc = parser.parseFromString(SVG_GRAPH_DATA.svg, 'image/svg+xml');
    const svgEl = doc.documentElement;
    if (svgEl && svgEl.tagName.toLowerCase() === 'svg') {
      if (!svgEl.getAttribute('viewBox')) svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const bgRect = svgEl.querySelector('[data-role="background"]');
      const bgColor = (bgRect && bgRect.getAttribute('fill')) || '#f6f5f0';
      const paneEl = document.getElementById('svg-graph-pane');
      const mapEl  = document.getElementById('viewer-map');
      if (paneEl) paneEl.style.background = bgColor;
      if (mapEl)  mapEl.style.background  = bgColor;
      L.svgOverlay(svgEl, svgBounds, { interactive: false }).addTo(viewerMap);
    }
    viewerMap.fitBounds(svgBounds, { padding: [12, 12] });
  } else {
    const geoPlaces = PLACES.filter(p => p.lat && p.lng);
    if (!geoPlaces.length) { document.getElementById('viewer-map').style.display = 'none'; return; }

    const center = [PLACES[0].lat || geoPlaces[0].lat, PLACES[0].lng || geoPlaces[0].lng];
    viewerMap = L.map('viewer-map').setView(center, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(viewerMap);
  }

  const bounds = [];
  PLACES.forEach((p, i) => {
    const coords = getViewerPlaceCoords(p);
    if (!coords) { placeMarkers.push(null); return; }
    const icon = L.divIcon({
      className: '',
      html: `<div class="${isSvg ? 'svg-node-pin' : ''}" data-pin-idx="${i}" style="width:34px;height:34px;background:linear-gradient(135deg,#e8b84b,#d4863a);border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;">
               <span style="transform:rotate(45deg);font-size:.85rem;font-weight:800;">${i+1}</span></div>`,
      iconSize: [34,34], iconAnchor: [17,34]
    });
    let popupHtml = `<strong>${p.title||p.name||''}</strong><br><small>${p.memories?.length||0} ${ITEM_UNIT_PLURAL}</small>`;
    if (Array.isArray(p.collections) && p.collections.length > 0) {
      popupHtml += `<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">` +
        p.collections.map(c => {
          const cnt = (p.memories || []).filter(m => m.collection_id === c.id).length;
          return `<a href="#" onclick="selectTopicFromMap(${i}, '${c.id}');return false;" style="font-size:.78rem;color:#b45309;font-weight:600;text-decoration:none;">🗂️ ${c.title} (${cnt}) →</a>`;
        }).join('') + `</div>`;
    }
    const marker = L.marker(coords, { icon })
      .addTo(viewerMap)
      .bindPopup(popupHtml);
    marker.on('click', () => navigateTo(i));
    placeMarkers.push(marker);
    bounds.push(coords);
  });

  if (!isSvg && bounds.length > 1) viewerMap.fitBounds(bounds, { padding: [40, 40] });
})();

function selectTopicFromMap(placeIdx, colId) {
  navigateTo(placeIdx);
  filterViewerCollection(placeIdx, colId);
}

function filterViewerCollection(placeIdx, colId) {
  const bar = document.getElementById('topic-bar-' + placeIdx);
  if (bar) {
    bar.querySelectorAll('.topic-pill').forEach(btn => {
      const active = (btn.getAttribute('data-col') || '') === (colId || '');
      btn.classList.toggle('btn-gold', active);
      btn.classList.toggle('btn-outline', !active);
      btn.classList.toggle('active', active);
    });
  }
  const body = document.getElementById('place-body-' + placeIdx);
  if (!body) return;
  body.querySelectorAll('.memory-card').forEach(card => {
    const cid = card.getAttribute('data-collection-id') || '';
    card.style.display = (!colId || cid === colId) ? '' : 'none';
  });
}

function fitSvgGraph() {
  if (viewerMap && svgBounds) {
    viewerMap.invalidateSize();
    viewerMap.fitBounds(svgBounds, { padding: [12, 12] });
  }
}

function toggleSvgFullscreen() {
  const pane = document.getElementById('svg-graph-pane');
  const btn  = document.getElementById('btn-svg-fullscreen');
  if (!pane) return;
  const full = pane.classList.toggle('is-fullscreen');
  document.body.style.overflow = full ? 'hidden' : '';
  if (btn) btn.textContent = full ? '✕ Sulje koko näyttö' : '⛶ Koko näyttö';
  setTimeout(fitSvgGraph, 120);
}

// ── Päänavigointifunktio ──────────────────────────────────────────────────────
function navigateTo(idx, isInitial = false) {
  if (idx < 0 || idx >= PLACES.length) return;
  currentIdx = idx;

  // Avaa kohde, sulje muut
  PLACES.forEach((_, i) => {
    const placeCard = document.getElementById('viewer-place-' + i);
    const body      = document.getElementById('place-body-' + i);
    const toggle    = document.getElementById('toggle-' + i);
    const open      = (i === idx);
    if (MAP_MODE === 'SVG_GRAPH' && placeCard) {
      placeCard.style.display = open ? '' : 'none';
    }
    if (body) body.style.display = open ? '' : 'none';
    if (toggle) toggle.classList.toggle('open', open);
  });

  // Päivitä navigointibaari
  const p = PLACES[idx];
  const pTitle = p.title || p.name || '';
  const label = document.getElementById('nav-label');
  if (label) label.textContent = `${idx+1} / ${PLACES.length} – ${pTitle}`;

  if (MAP_MODE === 'SVG_GRAPH') {
    const sTitle = document.getElementById('svg-active-title');
    const sMeta  = document.getElementById('svg-active-meta');
    const sDesc  = document.getElementById('svg-active-desc');
    const sPane  = document.getElementById('svg-content-pane');
    if (sTitle) sTitle.textContent = pTitle;
    if (sMeta)  sMeta.textContent  = `${idx + 1} / ${PLACES.length} · ${p.memories?.length || 0} ${ITEM_UNIT_PLURAL}`;
    if (sDesc) {
      const svgNode = (SVG_GRAPH_DATA && Array.isArray(SVG_GRAPH_DATA.nodes) && p.node_id)
        ? SVG_GRAPH_DATA.nodes.find(n => n.id === p.node_id)
        : null;
      const descText = (p.description && p.description.trim())
        ? p.description
        : ((svgNode && svgNode.description) ? svgNode.description : '');
      sDesc.textContent = descText;
      sDesc.style.display = descText ? '' : 'none';
    }
    const emptyEl = document.getElementById('empty-msg-' + idx);
    const svgNode = (SVG_GRAPH_DATA && Array.isArray(SVG_GRAPH_DATA.nodes) && p.node_id)
      ? SVG_GRAPH_DATA.nodes.find(n => n.id === p.node_id)
      : null;

    const learningSlot = document.getElementById('svg-learning-slot');
    let hasLearningContent = false;
    if (learningSlot) {
      learningSlot.innerHTML = renderSvgLearningBlock(svgNode, p, idx);
      hasLearningContent = Boolean(learningSlot.innerHTML.trim());
    }

    if (emptyEl) {
      const hasDesc = Boolean(sDesc && sDesc.style.display !== 'none');
      emptyEl.style.display = (hasDesc || hasLearningContent || getLinksForPlace(p).length > 0) ? 'none' : '';
    }
    if (sPane) sPane.scrollTop = 0;

    const actionSlot = document.getElementById('svg-open-map-slot');
    if (actionSlot) {
      const links = getLinksForPlace(p);
      if (links.length > 0) {
        actionSlot.innerHTML = links.map(act => {
          const safeMapId = String(act.map_id).replace(/'/g, "\\'");
          const safeNodeId = String(act.target_node_id || '').replace(/'/g, "\\'");
          const safeLabel = String(act.label || 'Avaa kartta').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const safeSub = String(act.subtitle || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          return `<div class="svg-open-map-card">
            <div>
              <div style="font-weight:700;font-size:.92rem;color:var(--gold);">🔗 ${safeLabel}</div>
              <div class="text-xs text-muted">${safeSub}</div>
            </div>
            <button type="button" class="btn btn-gold btn-sm" onclick="openLinkedMap('${safeMapId}', '${safeNodeId}')">Avaa kartta ↗</button>
          </div>`;
        }).join('');
      } else {
        actionSlot.innerHTML = '';
      }
    }

    document.querySelectorAll('.svg-node-pin').forEach(el => {
      el.classList.toggle('is-active', Number(el.getAttribute('data-pin-idx')) === idx);
    });
  }

  const jump = document.getElementById('place-jump');
  if (jump) jump.value = idx;

  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  if (btnPrev) btnPrev.disabled = idx === 0;
  if (btnNext) btnNext.disabled = idx === PLACES.length - 1;

  // Kartta seuraa
  const coords = getViewerPlaceCoords(p);
  if (viewerMap && coords) {
    if (MAP_MODE === 'SVG_GRAPH') {
      if (!isInitial) viewerMap.panTo(coords);
    } else {
      viewerMap.flyTo(coords, Math.max(viewerMap.getZoom(), 13), { duration: 0.8 });
      if (placeMarkers[idx]) placeMarkers[idx].openPopup();
    }
  }

  // Vieritä paikkaan vain GEO-tilassa (ei alkuavauksessa SVG-tilassa)
  if (MAP_MODE !== 'SVG_GRAPH') {
    const el = document.querySelector(`.viewer-place:nth-child(${idx + 1})`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function navigatePrev() { navigateTo(currentIdx - 1); }
function navigateNext() { navigateTo(currentIdx + 1); }

// Näppäimistöohjaus: nuolinäppäimet
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const pane = document.getElementById('svg-graph-pane');
    if (pane && pane.classList.contains('is-fullscreen')) { toggleSvgFullscreen(); return; }
  }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); navigateNext(); }
  if (e.key === 'ArrowLeft'  || e.key === 'ArrowUp')   { e.preventDefault(); navigatePrev(); }
  if (e.key === 'Home') { e.preventDefault(); navigateTo(0); }
});

// Näytä aloituskohde (URL ?node=... tai ensimmäinen kohde)
const initialNodeParam = new URLSearchParams(window.location.search).get('node');
let initialIdx = 0;
if (initialNodeParam) {
  const foundIdx = PLACES.findIndex(p => p.node_id === initialNodeParam || p.id === initialNodeParam);
  if (foundIdx >= 0) initialIdx = foundIdx;
}
navigateTo(initialIdx, true);
</script>
<?php endif; ?>
</body>
</html>

