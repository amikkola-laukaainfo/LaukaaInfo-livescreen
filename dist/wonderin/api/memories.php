<?php
/**
 * Wonderin API – Muistojen hallinta
 * Muistot tallennetaan memories-tauluun, joka voi viitata memory_places- ja/tai memory_collections-tauluun.
 * Muiston rakenne: { route_id, place_id?, collection_id?, memory_title, memory_year, story_text, media_url, media_type }
 *
 * /api/memories.php
 */
require_once dirname(__DIR__) . '/config.php';
session_start_secure();

$auth = ['jwt' => get_session_jwt(), 'user' => get_session_user()];
if (!$auth['jwt'] || !$auth['user']) {
    // Salli myös katselijoille lukuoikeus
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

// ── Hae muistot paikan, aihekokonaisuuden tai kartan mukaan ──────────────────
if ($action === 'list' || ($method === 'GET' && (isset($_GET['place_id']) || isset($_GET['collection_id']) || isset($_GET['route_id'])))) {
    $place_id      = $_GET['place_id'] ?? $body['place_id'] ?? '';
    $collection_id = $_GET['collection_id'] ?? $body['collection_id'] ?? '';
    $route_id      = $_GET['route_id'] ?? $body['route_id'] ?? '';
    if (!$place_id && !$collection_id && !$route_id) {
        json_response(['ok' => false, 'error' => 'place_id, collection_id tai route_id puuttuu.'], 400);
    }

    $query = '/rest/v1/memories?';
    $filters = [];
    if ($collection_id) $filters[] = 'collection_id=eq.' . urlencode($collection_id);
    if ($place_id)      $filters[] = 'place_id=eq.' . urlencode($place_id);
    if ($route_id)      $filters[] = 'route_id=eq.' . urlencode($route_id);
    $query .= implode('&', $filters) . '&select=*&order=sort_order.asc,created_at.asc';

    $res = supabase_request('GET', $query, null, $jwt);
    $data = ($res['status'] === 200 && is_array($res['data'])) ? $res['data'] : [];
    foreach ($data as &$m) {
        $m['memory_title'] = $m['title'] ?? ($m['memory_title'] ?? '');
        $m['story_text']   = $m['description'] ?? ($m['story_text'] ?? '');
        $m['memory_year']  = $m['year'] ?? ($m['memory_year'] ?? '');
    }
    unset($m);
    json_response(['ok' => true, 'data' => $data]);
}

// Muokkaus vaatii aina autentikoinnin ja muokattavan kartan
if (!$uid) json_response(['ok' => false, 'error' => 'Kirjautuminen vaaditaan.'], 401);

function verify_route_editable(string $map_id, string $jwt, string $uid): void {
    if (!empty($_SESSION['user']['is_dev'])) return;
    $mr = supabase_request('GET',
        '/rest/v1/routes?id=eq.' . urlencode($map_id) . '&owner_id=eq.' . urlencode($uid)
        . '&experience_type=eq.MEMORY&select=id,edit_expires_at,view_expires_at,archive_until',
        null, $jwt
    );
    if ($mr['status'] !== 200 || empty($mr['data'])) {
        json_response(['ok' => false, 'error' => 'Ei oikeutta.'], 403);
    }
    $map = $mr['data'][0];
    $st  = map_state($map['edit_expires_at'] ?? null, $map['view_expires_at'] ?? null, $map['archive_until'] ?? null);
    if (!in_array($st, ['EDITABLE', 'DRAFT'])) {
        json_response(['ok' => false, 'error' => 'Muokkausaika päättynyt.'], 403);
    }
}

function verify_memory_target_editable(?string $place_id, ?string $collection_id, ?string $route_id, string $jwt, string $uid): array {
    $resolved_route_id = $route_id ?: null;
    $resolved_place_id = $place_id ?: null;

    if ($resolved_place_id) {
        $res = supabase_request('GET',
            '/rest/v1/memory_places?id=eq.' . urlencode($resolved_place_id) . '&select=id,route_id',
            null, $jwt
        );
        if ($res['status'] !== 200 || empty($res['data'])) {
            json_response(['ok' => false, 'error' => 'Paikkaa ei löydy.'], 404);
        }
        $p_route = $res['data'][0]['route_id'];
        if ($resolved_route_id && $resolved_route_id !== $p_route) {
            json_response(['ok' => false, 'error' => 'Paikka ei kuulu tälle kartalle.'], 400);
        }
        $resolved_route_id = $p_route;
    }

    if ($collection_id) {
        $cres = supabase_request('GET',
            '/rest/v1/memory_collections?id=eq.' . urlencode($collection_id) . '&select=id,route_id,place_id',
            null, $jwt
        );
        if ($cres['status'] !== 200 || empty($cres['data'])) {
            json_response(['ok' => false, 'error' => 'Aihekokonaisuutta ei löydy.'], 404);
        }
        $c_route = $cres['data'][0]['route_id'];
        $c_place = $cres['data'][0]['place_id'] ?? null;
        if ($resolved_route_id && $resolved_route_id !== $c_route) {
            json_response(['ok' => false, 'error' => 'Aihekokonaisuus ei kuulu tälle kartalle.'], 400);
        }
        $resolved_route_id = $c_route;
        if (!$resolved_place_id && $c_place) {
            $resolved_place_id = $c_place;
        }
    }

    if (!$resolved_route_id) {
        json_response(['ok' => false, 'error' => 'place_id tai collection_id puuttuu.'], 400);
    }

    verify_route_editable($resolved_route_id, $jwt, $uid);
    return ['route_id' => $resolved_route_id, 'place_id' => $resolved_place_id];
}

// ── Luo muisto ────────────────────────────────────────────────────────────────
if ($action === 'create') {
    $place_id      = trim((string)($body['place_id'] ?? '')) ?: null;
    $collection_id = trim((string)($body['collection_id'] ?? '')) ?: null;
    $route_id      = trim((string)($body['route_id'] ?? '')) ?: null;
    if (!$place_id && !$collection_id) {
        json_response(['ok' => false, 'error' => 'place_id tai collection_id puuttuu.'], 400);
    }
    $target = verify_memory_target_editable($place_id, $collection_id, $route_id, $jwt, $uid);

    $title = trim($body['title'] ?? ($body['memory_title'] ?? ''));
    if (!$title) json_response(['ok' => false, 'error' => 'Otsikko puuttuu.'], 400);

    $payload = [
        'route_id'      => $target['route_id'],
        'place_id'      => $target['place_id'],
        'collection_id' => $collection_id,
        'title'         => $title,
        'description'   => trim($body['description'] ?? ($body['story_text'] ?? '')) ?: null,
        'year'          => !empty($body['year']) ? (int)$body['year'] : (!empty($body['memory_year']) ? (int)$body['memory_year'] : null),
        'media_url'     => trim($body['media_url']   ?? '') ?: null,
        'media_type'    => !empty($body['media_type']) ? strtoupper($body['media_type']) : null,
    ];

    $res = supabase_request('POST', '/rest/v1/memories', $payload, $jwt);
    if ($res['status'] === 201 && !empty($res['data'])) {
        $memory = $res['data'][0];
        $memory['memory_title'] = $memory['title'] ?? '';
        $memory['story_text']   = $memory['description'] ?? '';
        $memory['memory_year']  = $memory['year'] ?? '';
        json_response(['ok' => true, 'memory' => $memory]);
    }
    $errMsg = is_array($res['data']) ? ($res['data']['message'] ?? ($res['data']['error_description'] ?? json_encode($res['data'], JSON_UNESCAPED_UNICODE))) : (string)$res['data'];
    json_response(['ok' => false, 'error' => 'Tallennusvirhe (HTTP ' . $res['status'] . '): ' . $errMsg], 500);
}

// ── Päivitä muisto ────────────────────────────────────────────────────────────
if ($action === 'update') {
    $id = trim((string)($body['id'] ?? ''));
    if (!$id) json_response(['ok' => false, 'error' => 'id puuttuu.'], 400);

    $existing_res = supabase_request('GET',
        '/rest/v1/memories?id=eq.' . urlencode($id) . '&select=id,route_id,place_id,collection_id',
        null, $jwt
    );
    if ($existing_res['status'] !== 200 || empty($existing_res['data'])) {
        json_response(['ok' => false, 'error' => 'Muistoa ei löydy.'], 404);
    }
    $existing = $existing_res['data'][0];
    verify_memory_target_editable(
        $existing['place_id'] ?? null,
        $existing['collection_id'] ?? null,
        $existing['route_id'] ?? null,
        $jwt,
        $uid
    );

    $update = [];
    if (isset($body['title']) || isset($body['memory_title'])) {
        $update['title'] = trim($body['title'] ?? $body['memory_title']);
    }
    if (isset($body['description']) || isset($body['story_text'])) {
        $update['description'] = trim($body['description'] ?? $body['story_text']) ?: null;
    }
    if (isset($body['year']) || isset($body['memory_year'])) {
        $y = $body['year'] ?? $body['memory_year'];
        $update['year'] = $y ? (int)$y : null;
    }
    if (isset($body['media_url']))  $update['media_url']  = trim($body['media_url']) ?: null;
    if (isset($body['media_type'])) $update['media_type'] = $body['media_type'] ? strtoupper($body['media_type']) : null;
    if (array_key_exists('collection_id', $body)) {
        $new_cid = trim((string)($body['collection_id'] ?? '')) ?: null;
        if ($new_cid) {
            verify_memory_target_editable($existing['place_id'] ?? null, $new_cid, $existing['route_id'] ?? null, $jwt, $uid);
        }
        $update['collection_id'] = $new_cid;
    }

    $res = supabase_request('PATCH',
        '/rest/v1/memories?id=eq.' . urlencode($id),
        $update, $jwt
    );
    json_response(['ok' => $res['status'] < 300]);
}

// ── Poista muisto ─────────────────────────────────────────────────────────────
if ($action === 'delete') {
    $id = trim((string)($body['id'] ?? ''));
    if (!$id) json_response(['ok' => false, 'error' => 'id puuttuu.'], 400);

    $mr = supabase_request('GET',
        '/rest/v1/memories?id=eq.' . urlencode($id) . '&select=id,route_id,place_id,collection_id',
        null, $jwt
    );
    if ($mr['status'] !== 200 || empty($mr['data'])) {
        json_response(['ok' => false, 'error' => 'Muistoa ei löydy.'], 404);
    }
    $existing = $mr['data'][0];
    verify_memory_target_editable(
        $existing['place_id'] ?? null,
        $existing['collection_id'] ?? null,
        $existing['route_id'] ?? null,
        $jwt,
        $uid
    );

    $res = supabase_request('DELETE', '/rest/v1/memories?id=eq.' . urlencode($id), null, $jwt);
    json_response(['ok' => $res['status'] < 300]);
}

json_response(['ok' => false, 'error' => 'Tuntematon toiminto.'], 400);
