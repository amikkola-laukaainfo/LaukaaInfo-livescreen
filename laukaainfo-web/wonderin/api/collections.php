<?php
/**
 * Wonderin API – Aihekokonaisuuksien (memory_collections) hallinta
 * Tukee sekä paikkapisteisiin sidottuja että paikattomia (place_id = NULL) aiheita.
 * /api/collections.php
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
$method = $_SERVER['REQUEST_METHOD'];
$body   = ($method === 'POST') ? (json_decode(file_get_contents('php://input'), true) ?? []) : [];
$action = $body['action'] ?? ($_GET['action'] ?? ($method === 'GET' ? 'list' : ''));

function verify_collection_map_editable(string $route_id, string $jwt, string $uid): void {
    if (!empty($_SESSION['user']['is_dev'])) return;
    $res = supabase_request('GET',
        '/rest/v1/routes?id=eq.' . urlencode($route_id)
        . '&owner_id=eq.' . urlencode($uid)
        . '&experience_type=eq.MEMORY&select=id,edit_expires_at,view_expires_at,archive_until',
        null, $jwt
    );
    if ($res['status'] !== 200 || empty($res['data'])) {
        json_response(['ok' => false, 'error' => 'Karttaa ei löydy tai ei oikeutta.'], 403);
    }
    $map = $res['data'][0];
    $st  = map_state($map['edit_expires_at'] ?? null, $map['view_expires_at'] ?? null, $map['archive_until'] ?? null);
    if (!in_array($st, ['EDITABLE', 'DRAFT'])) {
        json_response(['ok' => false, 'error' => 'Muokkausaika päättynyt.'], 403);
    }
}

// ── Listaa aihekokonaisuudet ─────────────────────────────────────────────────
if ($action === 'list' || ($method === 'GET' && isset($_GET['route_id']))) {
    $route_id = $_GET['route_id'] ?? ($body['route_id'] ?? '');
    $place_id = $_GET['place_id'] ?? ($body['place_id'] ?? '');
    if (!$route_id) json_response(['ok' => false, 'error' => 'route_id puuttuu.'], 400);

    $viewer_map = $_SESSION['viewer_map_id'] ?? null;
    if ($viewer_map !== $route_id && empty($_SESSION['user']['is_dev'])) {
        if (!$uid) json_response(['ok' => false, 'error' => 'Ei oikeutta.'], 403);
        $own = supabase_request('GET',
            '/rest/v1/routes?id=eq.' . urlencode($route_id) . '&owner_id=eq.' . urlencode($uid)
            . '&experience_type=eq.MEMORY&select=id',
            null, $jwt
        );
        if ($own['status'] !== 200 || empty($own['data'])) {
            json_response(['ok' => false, 'error' => 'Ei oikeutta.'], 403);
        }
    }

    $query = '/rest/v1/memory_collections?route_id=eq.' . urlencode($route_id);
    if ($place_id === 'null') {
        $query .= '&place_id=is.null';
    } elseif ($place_id !== '') {
        $query .= '&place_id=eq.' . urlencode($place_id);
    }
    $query .= '&select=*&order=sort_order.asc,created_at.asc';

    $res = supabase_request('GET', $query, null, $jwt);
    $data = ($res['status'] === 200 && is_array($res['data'])) ? $res['data'] : [];
    json_response(['ok' => true, 'collections' => $data]);
}

// Muokkaus vaatii aina autentikoinnin
if (!$uid) json_response(['ok' => false, 'error' => 'Kirjautuminen vaaditaan.'], 401);

// ── Luo aihekokonaisuus ──────────────────────────────────────────────────────
if ($action === 'create') {
    $route_id = trim($body['route_id'] ?? '');
    $place_id = trim($body['place_id'] ?? '') ?: null;
    $title    = trim($body['title'] ?? '');
    if (!$route_id) json_response(['ok' => false, 'error' => 'route_id puuttuu.'], 400);
    if (!$title)    json_response(['ok' => false, 'error' => 'Aiheen otsikko puuttuu.'], 400);

    verify_collection_map_editable($route_id, $jwt, $uid);

    if ($place_id !== null) {
        $pr = supabase_request('GET',
            '/rest/v1/memory_places?id=eq.' . urlencode($place_id) . '&route_id=eq.' . urlencode($route_id) . '&select=id',
            null, $jwt
        );
        if ($pr['status'] !== 200 || empty($pr['data'])) {
            json_response(['ok' => false, 'error' => 'Paikkaa ei löydy tältä kartalta.'], 404);
        }
    }

    $cnt_res = supabase_request('GET',
        '/rest/v1/memory_collections?route_id=eq.' . urlencode($route_id) . '&select=id',
        null, $jwt
    );
    $order = is_array($cnt_res['data']) ? count($cnt_res['data']) : 0;

    $vis = strtolower(trim($body['visibility'] ?? 'public'));
    if (!in_array($vis, ['public', 'private', 'draft'], true)) $vis = 'public';

    $payload = [
        'route_id'    => $route_id,
        'place_id'    => $place_id,
        'title'       => $title,
        'description' => trim($body['description'] ?? '') ?: null,
        'cover_image' => trim($body['cover_image'] ?? '') ?: null,
        'visibility'  => $vis,
        'sort_order'  => isset($body['sort_order']) ? (int)$body['sort_order'] : $order,
        'node_id'     => trim($body['node_id'] ?? '') ?: null,
    ];

    $res = supabase_request('POST', '/rest/v1/memory_collections', $payload, $jwt);
    if ($res['status'] === 201 && !empty($res['data'])) {
        json_response(['ok' => true, 'collection' => $res['data'][0]]);
    }
    $errMsg = is_array($res['data']) ? ($res['data']['message'] ?? json_encode($res['data'], JSON_UNESCAPED_UNICODE)) : (string)$res['data'];
    json_response(['ok' => false, 'error' => 'Tallennusvirhe (HTTP ' . $res['status'] . '): ' . $errMsg], 500);
}

// ── Päivitä aihekokonaisuus ──────────────────────────────────────────────────
if ($action === 'update') {
    $id = trim($body['id'] ?? '');
    if (!$id) json_response(['ok' => false, 'error' => 'id puuttuu.'], 400);

    $cr = supabase_request('GET',
        '/rest/v1/memory_collections?id=eq.' . urlencode($id) . '&select=id,route_id',
        null, $jwt
    );
    if ($cr['status'] !== 200 || empty($cr['data'])) {
        json_response(['ok' => false, 'error' => 'Aihekokonaisuutta ei löydy.'], 404);
    }
    $route_id = $cr['data'][0]['route_id'];
    verify_collection_map_editable($route_id, $jwt, $uid);

    $update = [];
    if (isset($body['title'])) {
        $t = trim($body['title']);
        if (!$t) json_response(['ok' => false, 'error' => 'Otsikko ei voi olla tyhjä.'], 400);
        $update['title'] = $t;
    }
    if (array_key_exists('description', $body)) $update['description'] = trim((string)$body['description']) ?: null;
    if (array_key_exists('cover_image', $body)) $update['cover_image'] = trim((string)$body['cover_image']) ?: null;
    if (array_key_exists('node_id', $body))     $update['node_id']     = trim((string)$body['node_id']) ?: null;
    if (isset($body['sort_order']))             $update['sort_order']  = (int)$body['sort_order'];
    if (isset($body['visibility'])) {
        $vis = strtolower(trim($body['visibility']));
        if (in_array($vis, ['public', 'private', 'draft'], true)) $update['visibility'] = $vis;
    }
    if (array_key_exists('place_id', $body)) {
        $pid = trim((string)($body['place_id'] ?? '')) ?: null;
        if ($pid !== null) {
            $pr = supabase_request('GET',
                '/rest/v1/memory_places?id=eq.' . urlencode($pid) . '&route_id=eq.' . urlencode($route_id) . '&select=id',
                null, $jwt
            );
            if ($pr['status'] !== 200 || empty($pr['data'])) {
                json_response(['ok' => false, 'error' => 'Paikkaa ei löydy tältä kartalta.'], 404);
            }
        }
        $update['place_id'] = $pid;
    }

    if (empty($update)) json_response(['ok' => true]);

    $res = supabase_request('PATCH',
        '/rest/v1/memory_collections?id=eq.' . urlencode($id),
        $update, $jwt
    );
    if ($res['status'] < 300) {
        json_response(['ok' => true, 'collection' => $res['data'][0] ?? null]);
    }
    json_response(['ok' => false, 'error' => 'Päivitys epäonnistui (HTTP ' . $res['status'] . ').'], 500);
}

// ── Poista aihekokonaisuus ───────────────────────────────────────────────────
if ($action === 'delete') {
    $id = trim($body['id'] ?? '');
    if (!$id) json_response(['ok' => false, 'error' => 'id puuttuu.'], 400);

    $cr = supabase_request('GET',
        '/rest/v1/memory_collections?id=eq.' . urlencode($id) . '&select=id,route_id',
        null, $jwt
    );
    if ($cr['status'] !== 200 || empty($cr['data'])) {
        json_response(['ok' => false, 'error' => 'Aihekokonaisuutta ei löydy.'], 404);
    }
    verify_collection_map_editable($cr['data'][0]['route_id'], $jwt, $uid);

    $res = supabase_request('DELETE', '/rest/v1/memory_collections?id=eq.' . urlencode($id), null, $jwt);
    json_response(['ok' => $res['status'] < 300]);
}

json_response(['ok' => false, 'error' => 'Tuntematon toiminto.'], 400);

