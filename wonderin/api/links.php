<?php
/**
 * Wonderin API – Karttojen välisten linkkien hallinta (memory_map_links)
 * Tukee karttalinkkejä, solmulinkkejä ja useita linkkejä samasta solmusta.
 * /api/links.php
 */
require_once dirname(__DIR__) . '/config.php';
session_start_secure();

$auth = ['jwt' => get_session_jwt(), 'user' => get_session_user()];
if (!$auth['jwt'] || !$auth['user']) {
    $viewer_ok = !empty($_SESSION['viewer_map_id']);
    if (!$viewer_ok) {
        json_response(['ok' => false, 'error' => 'Kirjautuminen vaaditaan.'], 401);
    }
}

$jwt    = $auth['jwt'] ?? SUPABASE_ANON_KEY;
$uid    = $auth['user']['id'] ?? null;
$is_dev = !empty($_SESSION['user']['is_dev']);
$method = $_SERVER['REQUEST_METHOD'];
$body   = ($method === 'POST') ? (json_decode(file_get_contents('php://input'), true) ?? []) : [];
$action = $body['action'] ?? ($_GET['action'] ?? ($method === 'GET' ? 'list' : ''));

function verify_link_source_editable(string $route_id, string $jwt, string $uid, bool $is_dev): void {
    if ($is_dev) return;
    $res = supabase_request('GET',
        '/rest/v1/routes?id=eq.' . urlencode($route_id)
        . '&owner_id=eq.' . urlencode($uid)
        . '&experience_type=eq.MEMORY&select=id,edit_expires_at,view_expires_at,archive_until',
        null, $jwt
    );
    if ($res['status'] !== 200 || empty($res['data'])) {
        json_response(['ok' => false, 'error' => 'Lähtökarttaa ei löydy tai ei oikeutta.'], 403);
    }
    $map = $res['data'][0];
    $st  = map_state($map['edit_expires_at'] ?? null, $map['view_expires_at'] ?? null, $map['archive_until'] ?? null);
    if (!in_array($st, ['EDITABLE', 'DRAFT'], true)) {
        json_response(['ok' => false, 'error' => 'Muokkausaika päättynyt.'], 403);
    }
}

function get_accessible_route(string $route_id, string $jwt, ?string $uid, bool $is_dev): ?array {
    $res = supabase_request('GET',
        '/rest/v1/routes?id=eq.' . urlencode($route_id)
        . '&experience_type=eq.MEMORY&select=id,title,owner_id,visibility,map_mode',
        null, $jwt
    );
    if ($res['status'] !== 200 || empty($res['data'])) return null;
    $r = $res['data'][0];
    $can_read = $is_dev
        || ($uid && ($r['owner_id'] ?? null) === $uid)
        || (($r['visibility'] ?? '') === 'public');
    return $can_read ? $r : null;
}

// ── Hae kohdekartan solmut (editorin kohdesolmu-pudotusvalikkoon) ─────────────
if ($action === 'target_places') {
    $target_route_id = trim((string)($_GET['target_route_id'] ?? $body['target_route_id'] ?? ''));
    if (!$target_route_id) json_response(['ok' => false, 'error' => 'target_route_id puuttuu.'], 400);

    $route = get_accessible_route($target_route_id, $jwt, $uid, $is_dev);
    if (!$route) {
        json_response(['ok' => false, 'error' => 'Kohdekarttaa ei löydy tai ei katseluoikeutta.'], 403);
    }

    $pr = supabase_request('GET',
        '/rest/v1/memory_places?route_id=eq.' . urlencode($target_route_id)
        . '&select=id,name,node_id,sort_order&order=sort_order.asc,created_at.asc',
        null, $jwt
    );
    $places = ($pr['status'] === 200 && is_array($pr['data'])) ? $pr['data'] : [];
    json_response(['ok' => true, 'places' => $places]);
}

// ── Listaa kartan lähtevät ja saapuvat linkit ─────────────────────────────────
if ($action === 'list' || ($method === 'GET' && isset($_GET['route_id']))) {
    $route_id = trim((string)($_GET['route_id'] ?? $body['route_id'] ?? ''));
    if (!$route_id) json_response(['ok' => false, 'error' => 'route_id puuttuu.'], 400);

    $viewer_map = $_SESSION['viewer_map_id'] ?? null;
    $route = get_accessible_route($route_id, $jwt, $uid, $is_dev);
    if (!$route && $viewer_map !== $route_id) {
        json_response(['ok' => false, 'error' => 'Ei oikeutta karttaan.'], 403);
    }

    $out_res = supabase_request('GET',
        '/rest/v1/memory_map_links?source_route_id=eq.' . urlencode($route_id)
        . '&select=*&order=sort_order.asc,created_at.asc',
        null, $jwt
    );
    $in_res = supabase_request('GET',
        '/rest/v1/memory_map_links?target_route_id=eq.' . urlencode($route_id)
        . '&select=*&order=created_at.asc',
        null, $jwt
    );

    $raw_out = ($out_res['status'] === 200 && is_array($out_res['data'])) ? $out_res['data'] : [];
    $raw_in  = ($in_res['status'] === 200 && is_array($in_res['data'])) ? $in_res['data'] : [];

    // Rikasta vain käyttäjälle sallittujen karttojen otsikot (ei koskaan yksityisten karttojen tietoja)
    $cache_routes = [];
    $resolve_route_title = function (string $rid) use (&$cache_routes, $jwt, $uid, $is_dev): ?array {
        if (!array_key_exists($rid, $cache_routes)) {
            $cache_routes[$rid] = get_accessible_route($rid, $jwt, $uid, $is_dev);
        }
        return $cache_routes[$rid];
    };

    $outgoing = [];
    foreach ($raw_out as $l) {
        $tr = $resolve_route_title($l['target_route_id']);
        $l['target_accessible'] = ($tr !== null);
        $l['target_title'] = $tr ? $tr['title'] : 'Yksityinen tai poistettu kartta';
        $outgoing[] = $l;
    }

    $incoming = [];
    foreach ($raw_in as $l) {
        $sr = $resolve_route_title($l['source_route_id']);
        // Älä paljasta yksityistä lähdekarttaa ulkopuoliselle
        if ($sr === null) continue;
        $l['source_title'] = $sr['title'];
        $incoming[] = $l;
    }

    json_response(['ok' => true, 'outgoing' => $outgoing, 'incoming' => $incoming]);
}

// Kirjoitustoiminnot vaativat aina kirjautumisen
if (!$uid) json_response(['ok' => false, 'error' => 'Kirjautuminen vaaditaan.'], 401);

// ── Luo linkki ───────────────────────────────────────────────────────────────
if ($action === 'create') {
    $source_route_id = trim((string)($body['source_route_id'] ?? ''));
    $source_place_id = trim((string)($body['source_place_id'] ?? '')) ?: null;
    $target_route_id = trim((string)($body['target_route_id'] ?? ''));
    $target_place_id = trim((string)($body['target_place_id'] ?? '')) ?: null;
    $target_node_id  = trim((string)($body['target_node_id'] ?? '')) ?: null;
    $link_label      = trim((string)($body['link_label'] ?? ''));

    if (!$source_route_id || !$target_route_id) {
        json_response(['ok' => false, 'error' => 'source_route_id ja target_route_id vaaditaan.'], 400);
    }
    verify_link_source_editable($source_route_id, $jwt, $uid, $is_dev);

    $target_route = get_accessible_route($target_route_id, $jwt, $uid, $is_dev);
    if (!$target_route) {
        json_response(['ok' => false, 'error' => 'Kohdekarttaa ei löydy tai siihen ei ole käyttöoikeutta.'], 403);
    }

    if ($source_place_id !== null) {
        $sp = supabase_request('GET',
            '/rest/v1/memory_places?id=eq.' . urlencode($source_place_id)
            . '&route_id=eq.' . urlencode($source_route_id) . '&select=id',
            null, $jwt
        );
        if ($sp['status'] !== 200 || empty($sp['data'])) {
            json_response(['ok' => false, 'error' => 'Lähtösolmu ei kuulu tälle kartalle.'], 400);
        }
    }

    if ($target_place_id !== null) {
        $tp = supabase_request('GET',
            '/rest/v1/memory_places?id=eq.' . urlencode($target_place_id)
            . '&route_id=eq.' . urlencode($target_route_id) . '&select=id,node_id',
            null, $jwt
        );
        if ($tp['status'] !== 200 || empty($tp['data'])) {
            json_response(['ok' => false, 'error' => 'Kohdesolmu ei kuulu valittuun kohdekarttaan.'], 400);
        }
        if (!$target_node_id && !empty($tp['data'][0]['node_id'])) {
            $target_node_id = $tp['data'][0]['node_id'];
        }
    }

    if ($source_route_id === $target_route_id && $source_place_id === $target_place_id) {
        json_response(['ok' => false, 'error' => 'Solmu ei voi linkittää itseensä.'], 400);
    }

    if ($link_label === '') {
        $link_label = 'Avaa: ' . ($target_route['title'] ?? 'Kartta');
    }

    $payload = [
        'source_route_id' => $source_route_id,
        'source_place_id' => $source_place_id,
        'target_route_id' => $target_route_id,
        'target_place_id' => $target_place_id,
        'target_node_id'  => $target_node_id,
        'link_label'      => $link_label,
    ];

    $res = supabase_request('POST', '/rest/v1/memory_map_links', $payload, $jwt);
    if ($res['status'] === 201 && !empty($res['data'])) {
        $link = $res['data'][0];
        $link['target_accessible'] = true;
        $link['target_title'] = $target_route['title'] ?? '';
        json_response(['ok' => true, 'link' => $link]);
    }
    $errMsg = is_array($res['data']) ? ($res['data']['message'] ?? json_encode($res['data'], JSON_UNESCAPED_UNICODE)) : (string)$res['data'];
    json_response(['ok' => false, 'error' => 'Linkin tallennus epäonnistui: ' . $errMsg], 500);
}

// ── Päivitä linkki ───────────────────────────────────────────────────────────
if ($action === 'update') {
    $id = trim((string)($body['id'] ?? ''));
    if (!$id) json_response(['ok' => false, 'error' => 'id puuttuu.'], 400);

    $lr = supabase_request('GET',
        '/rest/v1/memory_map_links?id=eq.' . urlencode($id) . '&select=*',
        null, $jwt
    );
    if ($lr['status'] !== 200 || empty($lr['data'])) {
        json_response(['ok' => false, 'error' => 'Linkkiä ei löydy.'], 404);
    }
    $existing = $lr['data'][0];
    verify_link_source_editable($existing['source_route_id'], $jwt, $uid, $is_dev);

    $target_route_id = trim((string)($body['target_route_id'] ?? $existing['target_route_id']));
    $target_route = get_accessible_route($target_route_id, $jwt, $uid, $is_dev);
    if (!$target_route) {
        json_response(['ok' => false, 'error' => 'Kohdekarttaa ei löydy tai ei oikeutta.'], 403);
    }

    $update = [];
    if (isset($body['link_label'])) $update['link_label'] = trim((string)$body['link_label']) ?: ('Avaa: ' . $target_route['title']);
    if (isset($body['target_route_id'])) $update['target_route_id'] = $target_route_id;
    if (array_key_exists('target_place_id', $body)) {
        $tpid = trim((string)($body['target_place_id'] ?? '')) ?: null;
        if ($tpid !== null) {
            $tp = supabase_request('GET',
                '/rest/v1/memory_places?id=eq.' . urlencode($tpid)
                . '&route_id=eq.' . urlencode($target_route_id) . '&select=id,node_id',
                null, $jwt
            );
            if ($tp['status'] !== 200 || empty($tp['data'])) {
                json_response(['ok' => false, 'error' => 'Kohdesolmu ei kuulu kohdekarttaan.'], 400);
            }
            $update['target_node_id'] = $tp['data'][0]['node_id'] ?? null;
        } else {
            $update['target_node_id'] = trim((string)($body['target_node_id'] ?? '')) ?: null;
        }
        $update['target_place_id'] = $tpid;
    }

    if (empty($update)) json_response(['ok' => true]);

    $res = supabase_request('PATCH', '/rest/v1/memory_map_links?id=eq.' . urlencode($id), $update, $jwt);
    json_response(['ok' => $res['status'] < 300]);
}

// ── Poista linkki ────────────────────────────────────────────────────────────
if ($action === 'delete') {
    $id = trim((string)($body['id'] ?? ''));
    if (!$id) json_response(['ok' => false, 'error' => 'id puuttuu.'], 400);

    $lr = supabase_request('GET',
        '/rest/v1/memory_map_links?id=eq.' . urlencode($id) . '&select=id,source_route_id',
        null, $jwt
    );
    if ($lr['status'] !== 200 || empty($lr['data'])) {
        json_response(['ok' => false, 'error' => 'Linkkiä ei löydy.'], 404);
    }
    verify_link_source_editable($lr['data'][0]['source_route_id'], $jwt, $uid, $is_dev);

    $res = supabase_request('DELETE', '/rest/v1/memory_map_links?id=eq.' . urlencode($id), null, $jwt);
    json_response(['ok' => $res['status'] < 300]);
}

json_response(['ok' => false, 'error' => 'Tuntematon toiminto.'], 400);

