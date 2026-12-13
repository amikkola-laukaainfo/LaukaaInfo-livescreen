<?php
/**
 * Wonderin Muistokartta – Kirjautuminen & Aktivointikoodi
 * mediazoo.fi/laukaainfo-web/wonderin/index.php
 */
require_once __DIR__ . '/config.php';
session_start_secure();

// Jos jo kirjautunut, ohjaa editoriin
if (!empty($_SESSION['user'])) {
    header('Location: ' . APP_BASE_URL . '/editor.php');
    exit;
}

$error = '';
$info  = '';
$step  = 'start'; // 'start' | 'magic_sent'

// ── POST: Lähetä magic link ──────────────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $action = $_POST['action'] ?? '';

    if ($action === 'magic_link') {
        $email = trim($_POST['email'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $error = 'Tarkista sähköpostiosoite.';
        } else {
            // Lähetä magic link Supabasen kautta
            $redirect_url = APP_BASE_URL . '/index.php';

            // Kokeillaan ensin Admin API:lla (ohittaa sähköpostirajoitukset ja mixonet:// -ongelman kokonaan)
            $admin_res = supabase_request('POST', '/auth/v1/admin/generate_link', [
                'type'        => 'magiclink',
                'email'       => $email,
                'redirect_to' => $redirect_url,
            ], null, true);

            $token_hash = $admin_res['data']['hashed_token']
                ?? ($admin_res['data']['properties']['hashed_token'] ?? null);

            if ($token_hash) {
                $verify_res = supabase_request('POST', '/auth/v1/verify', [
                    'type'       => 'email',
                    'token_hash' => $token_hash,
                ]);
                if ($verify_res['status'] === 200 && !empty($verify_res['data']['access_token'])) {
                    $_SESSION['access_token'] = $verify_res['data']['access_token'];
                    $_SESSION['user']         = $verify_res['data']['user'];
                    header('Location: ' . APP_BASE_URL . '/editor.php');
                    exit;
                }
            }

            $action_link = $admin_res['data']['action_link']
                ?? ($admin_res['data']['properties']['action_link'] ?? null);

            if ($action_link && !str_contains($action_link, 'mixonet://')) {
                header('Location: ' . $action_link);
                exit;
            }

            // Fallback: tavallinen OTP sähköpostilla
            $res = supabase_request('POST', '/auth/v1/otp?redirect_to=' . urlencode($redirect_url), [
                'email'       => $email,
                'create_user' => true,
            ]);
            if ($res['status'] === 200 || $res['status'] === 204) {
                $step = 'magic_sent';
                $info = 'Kirjautumislinkki on lähetetty osoitteeseen ' . htmlspecialchars($email, ENT_QUOTES) . '.';
            } else {
                $err_msg = '';
                if (!empty($res['data'])) {
                    if (is_array($res['data'])) {
                        $err_msg = $res['data']['msg'] ?? ($res['data']['message'] ?? ($res['data']['error_description'] ?? json_encode($res['data'], JSON_UNESCAPED_UNICODE)));
                    } else {
                        $err_msg = (string)$res['data'];
                    }
                }
                $error = 'Virhe linkin lähetyksessä' . ($res['status'] ? ' (HTTP ' . $res['status'] . ($err_msg ? ': ' . $err_msg : '') . ')' : '') . '. Yritä uudelleen.';
            }
        }
    }

    if ($action === 'password_login') {
        $email    = trim($_POST['email'] ?? '');
        $password = (string)($_POST['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '') {
            $error = 'Syötä sähköpostiosoite ja salasana.';
        } else {
            $pw_res = supabase_request('POST', '/auth/v1/token?grant_type=password', [
                'email'    => $email,
                'password' => $password,
            ]);
            if ($pw_res['status'] === 200 && !empty($pw_res['data']['access_token']) && !empty($pw_res['data']['user'])) {
                $_SESSION['access_token'] = $pw_res['data']['access_token'];
                $_SESSION['user']         = $pw_res['data']['user'];
                header('Location: ' . APP_BASE_URL . '/editor.php');
                exit;
            } else {
                $msg = is_array($pw_res['data']) ? ($pw_res['data']['error_description'] ?? $pw_res['data']['msg'] ?? '') : '';
                $error = 'Salasanakirjautuminen epäonnistui' . ($msg ? ': ' . $msg : '. Tarkista sähköposti ja salasana.');
            }
        }
    }

    // Aktivointikoodi (katselu-PIN-koodilla suoraan katselijaksi)
    if ($action === 'viewer_pin') {
        $pin = strtoupper(trim($_POST['pin'] ?? ''));
        // Etsi kartta view_pin_hash-arvon perusteella (SHA-256)
        $pin_hash = hash('sha256', $pin);
        $res = supabase_request('GET',
            '/rest/v1/routes?view_pin_hash=eq.' . urlencode($pin_hash)
            . '&experience_type=eq.MEMORY&select=id,title,share_token,view_expires_at',
            null, null, true
        );
        if ($res['status'] === 200 && !empty($res['data'])) {
            $map = $res['data'][0];
            $_SESSION['viewer_token'] = $pin;
            $_SESSION['viewer_map_id'] = $map['id'];
            header('Location: ' . APP_BASE_URL . '/viewer.php?id=' . urlencode($map['id']));
            exit;
        } else {
            $error = 'Katselukoodi ei löydy tai se on vanhentunut.';
        }
    }
}

// ── Käsittele magic link callback (token URL:ssa) ─────────────────────────
$auth_message = $_GET['auth'] ?? '';
if ($auth_message === 'required') $error = 'Kirjaudu sisään jatkaaksesi.';
?>
<!DOCTYPE html>
<html lang="fi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Wonderin – Muistokartta</title>
  <meta name="description" content="Luo henkilökohtainen muistokartta perheesi tarinoista. Wonderin Muistokartta-palvelu Mediazoon digitointipalveluiden rinnalla.">
  <meta name="robots" content="noindex">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="assets/style.css">
</head>
<body>

<!-- Topbar -->
<nav class="topbar">
  <div class="topbar-brand">
    <div class="topbar-logo">W</div>
    <div>
      <div class="topbar-title">Wonderin</div>
      <div class="topbar-sub">Henkilökohtaiset muistokartat</div>
    </div>
  </div>
  <div class="topbar-nav">
    <a href="viewer.php" class="btn btn-outline btn-sm">🔍 Katselukoodi</a>
  </div>
</nav>

<!-- Landing hero -->
<main class="landing-hero">
  <div class="hero-icon">🗺️</div>

  <h1 style="max-width:640px;">
    Tervetuloa <span class="text-gold">omalle muistokartallesi</span> ❤️
  </h1>
  <p class="text-muted mt-8" style="max-width:560px; font-size:1.05rem;">
    Täällä voit koota vanhat valokuvat, kaitafilmit, videot, äänitteet ja tarinat yhteen paikkaan. Lisää muistoihin liittyvät paikat kartalle ja rakenna vähitellen omaa tai koko perheen yhteistä muistojen maailmaa.
  </p>
  <p class="text-muted mt-8" style="max-width:560px; font-size:0.98rem;">
    Voit myös koota kuvista näyttäviä albumeita ja kuvaesityksiä, joissa vanhat kuvat pääsevät taas kertomaan tarinaansa.
  </p>

  <div class="card card-gold mt-24" style="max-width:460px; width:100%;">

    <?php if ($step === 'magic_sent'): ?>
      <div class="alert alert-success">
        <span>✉️</span>
        <div><?= $info ?></div>
      </div>
      <p class="text-muted text-sm mt-12">
        Tarkista sähköpostisi ja napsauta viestissä olevaa linkkiä. Pääset sen kautta suoraan omalle muistokartallesi.
      </p>
      <div class="mt-16">
        <a href="index.php" class="btn btn-outline w-full">← Palaa etusivulle</a>
      </div>

    <?php else: ?>

      <?php if ($error): ?>
        <div class="alert alert-error mb-16">⚠️ <?= h($error) ?></div>
      <?php endif; ?>

      <!-- Kirjautuminen omistajana -->
      <h2 class="mb-4">Kirjaudu muistokartallesi</h2>
      <p class="text-muted text-sm mb-16">Saat kirjautumislinkin sähköpostiisi – ei salasanaa tarvita.</p>

      <form method="POST" action="index.php" id="form-magic">
        <input type="hidden" name="action" value="magic_link">
        <div class="form-group">
          <label class="form-label" for="email">Sähköpostiosoite</label>
          <input class="form-control" type="email" name="email" id="email"
                 placeholder="oma@sahkoposti.fi" required autocomplete="email">
        </div>
        <button type="submit" class="btn btn-gold w-full mt-12" id="btn-magic">
          📨 Lähetä kirjautumislinkki
        </button>
      </form>

      <details style="margin-top:14px;"<?= (isset($_POST['action']) && $_POST['action'] === 'password_login') || strpos($error, '429') !== false ? ' open' : '' ?>>
        <summary style="cursor:pointer;font-size:.82rem;color:var(--text2);user-select:none;">🔑 Admin / kirjautuminen salasanalla (ei sähköpostirajaa)</summary>
        <form method="POST" action="index.php" style="margin-top:10px;">
          <input type="hidden" name="action" value="password_login">
          <div class="form-group">
            <label class="form-label" for="pw-email">Sähköpostiosoite</label>
            <input class="form-control" type="email" name="email" id="pw-email"
                   value="<?= htmlspecialchars($_POST['email'] ?? '', ENT_QUOTES) ?>"
                   placeholder="admin@laukaainfo.fi" required autocomplete="email">
          </div>
          <div class="form-group">
            <label class="form-label" for="pw-pass">Salasana</label>
            <input class="form-control" type="password" name="password" id="pw-pass"
                   placeholder="••••••••" required autocomplete="current-password">
          </div>
          <button type="submit" class="btn btn-outline w-full mt-8">
            🔐 Kirjaudu salasanalla
          </button>
        </form>
      </details>

      <div class="divider"></div>

      <!-- Katselukoodi -->
      <h3 class="mb-4">Sinulle on jaettu muistokartta?</h3>
      <p class="text-muted text-sm mb-12">Syötä 6-merkkinen katselukoodi, jonka sait omistajalta.</p>
      <form method="POST" action="index.php" id="form-pin">
        <input type="hidden" name="action" value="viewer_pin">
        <div class="form-group">
          <label class="form-label" for="pin">Katselukoodi</label>
          <input class="code-input form-control" type="text" name="pin" id="pin"
                 placeholder="MUMMO7" maxlength="6" autocomplete="off"
                 oninput="this.value=this.value.toUpperCase()">
        </div>
        <button type="submit" class="btn btn-outline w-full mt-10">
          👁 Avaa muistokartta
        </button>
      </form>

    <?php endif; ?>
  </div>

  <!-- Aktivointikoodin lunastus -->
  <div class="card mt-16" style="max-width:460px; width:100%; text-align:center;">
    <p class="text-muted text-sm">
      Onko sinulla Mediazoon digitointipalvelusta saatu aktivointikoodi?
      <a href="redeem.php" class="text-gold">Lunasta aktivointikoodi →</a>
    </p>
  </div>

  <!-- Ominaisuudet -->
  <div class="grid-3 mt-32" style="max-width:860px; width:100%;">
    <div class="card" style="text-align:center;">
      <div style="font-size:2rem; margin-bottom:10px;">📍</div>
      <h4>Muistot löytävät paikkansa</h4>
      <p class="text-muted text-sm mt-4">Missä oli lapsuudenkoti? Entä mummolan piha, vanha koulu tai paikka, jossa tapahtui jotain erityistä? Merkitse muistot kartalle.</p>
    </div>
    <div class="card" style="text-align:center;">
      <div style="font-size:2rem; margin-bottom:10px;">🎞️</div>
      <h4>Kuvat ja tarinat heräävät eloon</h4>
      <p class="text-muted text-sm mt-4">Valokuvat, kaitafilmit, videot ja äänitteet. Kokoa kuvista albumeita, selaa niitä kuin kirjaa ja liitä mukaan tarinoita ja puhetta.</p>
    </div>
    <div class="card" style="text-align:center;">
      <div style="font-size:2rem; margin-bottom:10px;">👨‍👩‍👧‍👦</div>
      <h4>Muistot kuuluvat kaikille</h4>
      <p class="text-muted text-sm mt-4">Jaa oma muistokarttasi läheisten kanssa. Perheenjäsenet voivat tutustua muistoihin helposti katselukoodin avulla – ilman omaa käyttäjätiliä.</p>
    </div>
  </div>
</main>

<script>
// Käsittele Supabase magic link callback (#access_token=...)
(function() {
  const hash = window.location.hash;
  if (hash.includes('access_token=')) {
    const params = new URLSearchParams(hash.slice(1));
    const token = params.get('access_token');
    const type  = params.get('type');
    if (token && (type === 'magiclink' || type === 'signup' || type === 'recovery')) {
      // Lähetä token PHP:lle session-tallennusta varten
      fetch('api/auth.php', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'set_session', access_token: token})
      }).then(r => r.json()).then(d => {
        if (d.ok) window.location.href = 'editor.php';
        else {
          document.body.innerHTML = '<div style="text-align:center;padding:40px;color:#f87171;">Kirjautumisvirhe: ' + (d.error||'tuntematon') + '</div>';
        }
      }).catch(() => {
        window.location.href = 'editor.php?token=' + encodeURIComponent(token);
      });
    }
  }
})();
</script>
</body>
</html>
