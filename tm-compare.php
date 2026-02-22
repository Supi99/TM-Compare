<?php
/**
 * Plugin Name: TM Campaign Compare
 * Description: Compare your Trackmania campaign times against friends using the official Nadeo API — see who's fastest on every map.
 * Version: 2.3.0
 * Author: supertiluca.it
 * Author URI: https://supertiluca.it
 */

if ( ! defined( 'ABSPATH' ) ) exit;

// ─── Costanti ──────────────────────────────────────────────────────────────
define( 'TMC_VERSION',      '2.3.0' );
define( 'TMC_CORE_URL',     'https://prod.trackmania.core.nadeo.online' );
define( 'TMC_LIVE_URL',     'https://live-services.trackmania.nadeo.live' );
define( 'TMC_TMIO_URL',     'https://trackmania.io/api' );
define( 'TMC_USER_AGENT',   'TM-Campaign-Compare / supertiluca.it / contact@supertiluca.it' );
define( 'TMC_TOKEN_OPTION',      'tmc_nadeo_token' );       // token NadeoLiveServices
define( 'TMC_TOKEN_CORE_OPTION', 'tmc_nadeo_core_token' );  // token NadeoServices (Core)

// ─── Settings page ─────────────────────────────────────────────────────────
add_action( 'admin_menu', function() {
    add_options_page(
        'TM Campaign Compare',
        'TM Compare',
        'manage_options',
        'tm-compare-settings',
        'tmc_settings_page'
    );
});

function tmc_settings_page() {
    if ( isset($_POST['tmc_save']) && check_admin_referer('tmc_settings') ) {
        update_option( 'tmc_ds_login',    sanitize_text_field($_POST['tmc_ds_login']) );
        update_option( 'tmc_ds_password', sanitize_text_field($_POST['tmc_ds_password']) );
        // Invalida token cached quando cambiano le credenziali
        delete_option( TMC_TOKEN_OPTION );
        delete_option( TMC_TOKEN_CORE_OPTION );
        echo '<div class="notice notice-success"><p>Credenziali salvate. Token sarà rigenerato alla prossima richiesta.</p></div>';
    }

    $login = esc_attr( get_option('tmc_ds_login', '') );
    ?>
    <div class="wrap">
      <h1>TM Campaign Compare — Impostazioni</h1>
      <p>Inserisci le credenziali del tuo <strong>Dedicated Server Account</strong> creato su
         <a href="https://www.trackmania.com/player/dedicated-servers" target="_blank">trackmania.com/player/dedicated-servers</a>.</p>
      <p><em>Nota: le credenziali vengono salvate nel database WordPress. Assicurati che il tuo sito sia accessibile solo a utenti di fiducia.</em></p>
      <form method="post">
        <?php wp_nonce_field('tmc_settings'); ?>
        <table class="form-table">
          <tr>
            <th>DS Login</th>
            <td><input type="text" name="tmc_ds_login" value="<?= $login ?>" class="regular-text"></td>
          </tr>
          <tr>
            <th>DS Password</th>
            <td><input type="password" name="tmc_ds_password" value="" class="regular-text"
                       placeholder="lascia vuoto per non modificare"></td>
          </tr>
        </table>
        <?php submit_button('Salva', 'primary', 'tmc_save'); ?>
      </form>
      <?php
      $token = tmc_get_token();
      if ( is_wp_error($token) ) {
          echo '<div class="notice notice-error"><p>⚠ Token non valido: ' . esc_html($token->get_error_message()) . '</p></div>';
      } elseif ( $token ) {
          echo '<div class="notice notice-success"><p>✓ Connessione OK — token attivo.</p></div>';
      }
      ?>
    </div>
    <?php
}

// ─── Ottieni / rinnova token Nadeo ─────────────────────────────────────────
// $audience: 'NadeoLiveServices' (default) oppure 'NadeoServices' (Core API)
function tmc_get_token( $audience = 'NadeoLiveServices' ) {
    $option_key = ( $audience === 'NadeoServices' ) ? TMC_TOKEN_CORE_OPTION : TMC_TOKEN_OPTION;

    $cached = get_option( $option_key );
    if ( $cached && isset($cached['token'], $cached['expires']) && time() < $cached['expires'] ) {
        return $cached['token'];
    }

    $login    = get_option('tmc_ds_login', '');
    $password = get_option('tmc_ds_password', '');

    if ( empty($login) || empty($password) ) {
        return new WP_Error('tmc_no_credentials', 'Credenziali dedicated server non configurate. Vai su Impostazioni → TM Compare.');
    }

    $credentials = base64_encode( $login . ':' . $password );

    $response = wp_remote_post( TMC_CORE_URL . '/v2/authentication/token/basic', [
        'headers' => [
            'Content-Type'  => 'application/json',
            'Authorization' => 'Basic ' . $credentials,
            'User-Agent'    => TMC_USER_AGENT,
        ],
        'body'    => json_encode( ['audience' => $audience] ),
        'timeout' => 15,
    ]);

    if ( is_wp_error($response) ) {
        return new WP_Error('tmc_auth_error', $response->get_error_message());
    }

    $code = wp_remote_retrieve_response_code($response);
    $body = json_decode( wp_remote_retrieve_body($response), true );

    if ( $code !== 200 ) {
        return new WP_Error('tmc_auth_error', "HTTP $code: " . ($body['message'] ?? 'errore sconosciuto'));
    }

    $token = $body['accessToken'] ?? null;
    if ( !$token ) {
        return new WP_Error('tmc_auth_error', 'Token non trovato nella risposta');
    }

    update_option( $option_key, [
        'token'   => $token,
        'expires' => time() + 55 * 60,
    ]);

    return $token;
}

// ─── Helper: chiama trackmania.io (no auth) ────────────────────────────────
function tmio_request( $endpoint ) {
    $response = wp_remote_get( TMC_TMIO_URL . $endpoint, [
        'headers' => [
            'User-Agent' => TMC_USER_AGENT,
            'Accept'     => 'application/json',
        ],
        'timeout' => 15,
    ]);

    if ( is_wp_error($response) ) return [ '_error' => $response->get_error_message() ];

    $code = wp_remote_retrieve_response_code($response);
    $body = wp_remote_retrieve_body($response);

    if ( $code !== 200 ) return [ '_error' => "HTTP $code", '_body' => substr($body, 0, 300) ];

    $data = json_decode( $body, true );
    return json_last_error() === JSON_ERROR_NONE ? $data : [ '_error' => 'JSON parse error', '_raw' => substr($body, 0, 200) ];
}

// ─── Helper: GET Nadeo Live Services (con token) ──────────────────────────
function tmc_live_get( $path ) {
    $token = tmc_get_token( 'NadeoLiveServices' );
    if ( is_wp_error($token) ) return [ '_error' => $token->get_error_message() ];

    $response = wp_remote_get( TMC_LIVE_URL . $path, [
        'headers' => [
            'Authorization' => 'nadeo_v1 t=' . $token,
            'User-Agent'    => TMC_USER_AGENT,
            'Accept'        => 'application/json',
        ],
        'timeout' => 15,
    ]);

    if ( is_wp_error($response) ) return [ '_error' => $response->get_error_message() ];

    $code = wp_remote_retrieve_response_code($response);
    $body = wp_remote_retrieve_body($response);

    if ( $code === 401 ) {
        delete_option( TMC_TOKEN_OPTION );
        $token2 = tmc_get_token( 'NadeoLiveServices' );
        if ( !is_wp_error($token2) ) return tmc_live_get( $path ); // retry once
    }

    if ( $code !== 200 ) return [ '_error' => "HTTP $code", '_body' => substr($body, 0, 300) ];

    $data = json_decode( $body, true );
    return json_last_error() === JSON_ERROR_NONE ? $data : [ '_error' => 'JSON parse error' ];
}

// ─── Helper: GET Nadeo Core Services (con token NadeoServices) ────────────
function tmc_core_get( $path ) {
    $token = tmc_get_token( 'NadeoServices' );
    if ( is_wp_error($token) ) return [ '_error' => $token->get_error_message() ];

    $response = wp_remote_get( TMC_CORE_URL . $path, [
        'headers' => [
            'Authorization' => 'nadeo_v1 t=' . $token,
            'User-Agent'    => TMC_USER_AGENT,
            'Accept'        => 'application/json',
        ],
        'timeout' => 15,
    ]);

    if ( is_wp_error($response) ) return [ '_error' => $response->get_error_message() ];

    $code = wp_remote_retrieve_response_code($response);
    $body = wp_remote_retrieve_body($response);

    if ( $code === 401 ) {
        delete_option( TMC_TOKEN_CORE_OPTION );
        $token2 = tmc_get_token( 'NadeoServices' );
        if ( !is_wp_error($token2) ) return tmc_core_get( $path ); // retry once
    }

    if ( $code !== 200 ) return [ '_error' => "HTTP $code", '_body' => substr($body, 0, 300) ];

    $data = json_decode( $body, true );
    return json_last_error() === JSON_ERROR_NONE ? $data : [ '_error' => 'JSON parse error' ];
}

// ─── Helper: POST Nadeo Live Services (con token) ─────────────────────────
function tmc_live_post( $path, $body_array ) {
    $token = tmc_get_token();
    if ( is_wp_error($token) ) return [ '_error' => $token->get_error_message() ];

    $response = wp_remote_post( TMC_LIVE_URL . $path, [
        'headers' => [
            'Content-Type'  => 'application/json',
            'Authorization' => 'nadeo_v1 t=' . $token,
            'User-Agent'    => TMC_USER_AGENT,
        ],
        'body'    => json_encode($body_array),
        'timeout' => 20,
    ]);

    if ( is_wp_error($response) ) return [ '_error' => $response->get_error_message() ];

    $code = wp_remote_retrieve_response_code($response);
    $body = wp_remote_retrieve_body($response);

    if ( $code === 401 ) {
        delete_option( TMC_TOKEN_OPTION );
        $token2 = tmc_get_token();
        if ( !is_wp_error($token2) ) return tmc_live_post( $path, $body_array ); // retry once
    }

    if ( $code !== 200 ) return [ '_error' => "HTTP $code", '_body' => substr($body, 0, 300) ];

    $data = json_decode( $body, true );
    return json_last_error() === JSON_ERROR_NONE ? $data : [ '_error' => 'JSON parse error' ];
}

// ─── Shortcode ─────────────────────────────────────────────────────────────
add_shortcode( 'tm_compare', 'tm_compare_shortcode' );
function tm_compare_shortcode() {
    ob_start();
    wp_enqueue_script( 'tm-compare-js',  plugin_dir_url(__FILE__) . 'tm-compare.js',  [], TMC_VERSION, true );
    wp_enqueue_style(  'tm-compare-css', plugin_dir_url(__FILE__) . 'tm-compare.css', [], TMC_VERSION );
    wp_localize_script( 'tm-compare-js', 'tmCompareConfig', [
        'ajaxUrl' => admin_url('admin-ajax.php'),
        'nonce'   => wp_create_nonce('tm_compare_nonce'),
    ]);
    echo '<div id="tm-compare-root"></div>';
    return ob_get_clean();
}

// ─── AJAX: lista campagne stagionali ───────────────────────────────────────
add_action( 'wp_ajax_tm_get_campaigns',        'tm_ajax_get_campaigns' );
add_action( 'wp_ajax_nopriv_tm_get_campaigns', 'tm_ajax_get_campaigns' );
function tm_ajax_get_campaigns() {
    check_ajax_referer( 'tm_compare_nonce', 'nonce' );
    $data = tmio_request('/campaigns/seasonal/0');
    if ( isset($data['_error']) ) { wp_send_json_error($data); return; }
    wp_send_json_success( $data['campaigns'] ?? [] );
}

// ─── AJAX: dettaglio campagna ──────────────────────────────────────────────
add_action( 'wp_ajax_tm_get_campaign',        'tm_ajax_get_campaign' );
add_action( 'wp_ajax_nopriv_tm_get_campaign', 'tm_ajax_get_campaign' );
function tm_ajax_get_campaign() {
    check_ajax_referer( 'tm_compare_nonce', 'nonce' );
    $id = sanitize_text_field( $_GET['id'] ?? '' );
    if ( empty($id) ) { wp_send_json_error('Missing id'); return; }
    $data = tmio_request('/campaign/seasonal/' . urlencode($id));
    if ( isset($data['_error']) ) { wp_send_json_error($data); return; }
    wp_send_json_success($data);
}

// ─── AJAX: profilo player ──────────────────────────────────────────────────
add_action( 'wp_ajax_tm_get_player',        'tm_ajax_get_player' );
add_action( 'wp_ajax_nopriv_tm_get_player', 'tm_ajax_get_player' );
function tm_ajax_get_player() {
    check_ajax_referer( 'tm_compare_nonce', 'nonce' );
    $accountId = sanitize_text_field( $_GET['accountId'] ?? '' );
    if ( empty($accountId) ) { wp_send_json_error('Missing accountId'); return; }
    $data = tmio_request('/player/' . urlencode($accountId));
    if ( isset($data['_error']) ) { wp_send_json_error($data); return; }
    wp_send_json_success($data);
}

// ─── AJAX: tempi player su un set di mappe ─────────────────────────────────
// Usa Nadeo Core API: GET /v2/mapRecords/by-account/?accountIdList=...&mapId=...
// Una chiamata per ogni mappa con tutti i player in accountIdList.
add_action( 'wp_ajax_tm_player_records',        'tm_ajax_player_records' );
add_action( 'wp_ajax_nopriv_tm_player_records', 'tm_ajax_player_records' );
function tm_ajax_player_records() {
    set_time_limit(120);
    check_ajax_referer( 'tm_compare_nonce', 'nonce' );

    $maps_raw       = $_POST['maps']       ?? '';
    $accountIds_raw = $_POST['accountIds'] ?? '';

    $maps       = json_decode( stripslashes($maps_raw),       true ) ?: [];
    $accountIds = json_decode( stripslashes($accountIds_raw), true ) ?: [];

    if ( empty($maps) )       { wp_send_json_error('Missing maps');       return; }
    if ( empty($accountIds) ) { wp_send_json_error('Missing accountIds'); return; }

    // Indice mapId → mapUid per ricostruire la risposta
    $mapId_to_uid = [];
    $mapIds       = [];
    foreach ( $maps as $map ) {
        $mapId  = $map['mapId']  ?? '';
        $mapUid = $map['mapUid'] ?? '';
        if ( $mapId && $mapUid ) {
            $mapId_to_uid[$mapId] = $mapUid;
            $mapIds[] = $mapId;
        }
    }

    if ( empty($mapIds) ) {
        wp_send_json_error('No valid mapIds found');
        return;
    }

    // Inizializza risultati con null
    $results = [];
    foreach ( $maps as $map ) {
        $mapUid = $map['mapUid'] ?? '';
        if ( $mapUid ) $results[$mapUid] = array_fill_keys( $accountIds, null );
    }

    // Una chiamata per mappa con tutti i player in accountIdList
    // Rate limit Nadeo: ~2 req/sec → 550ms di pausa tra le chiamate
    $accounts_csv = implode(',', array_map('urlencode', $accountIds));
    $call_count   = 0;
    foreach ( $mapIds as $mapId ) {
        if ( $call_count > 0 ) usleep(550000);
        $call_count++;

        $qs   = 'accountIdList=' . $accounts_csv . '&mapId=' . urlencode($mapId);
        $data = tmc_core_get( '/v2/mapRecords/by-account/?' . $qs );

        if ( isset($data['_error']) ) continue;

        foreach ( (array)$data as $record ) {
            $rMapId = $record['mapId']               ?? '';
            $rAccId = $record['accountId']            ?? '';
            $time   = $record['recordScore']['time']  ?? null;

            if ( isset($mapId_to_uid[$rMapId]) && in_array($rAccId, $accountIds) ) {
                $uid = $mapId_to_uid[$rMapId];
                $results[$uid][$rAccId] = $time;
            }
        }
    }

    wp_send_json_success($results);
}