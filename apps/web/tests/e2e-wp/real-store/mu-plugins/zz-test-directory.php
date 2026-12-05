<?php
/* ISOLATED TEST ENVIRONMENT ONLY. Stands in for the WordPress.org directory entry of "duosell-for-woocommerce".
 * Toggle with the option linkup_test_directory (default on). */
add_filter('plugins_api', function ($res, $action, $args) {
    if ($action !== 'plugin_information' || ($args->slug ?? '') !== 'duosell-for-woocommerce') return $res;
    if (get_option('linkup_test_directory', 'on') !== 'on') return new WP_Error('plugins_api_failed', 'Plugin not found in directory');
    return (object) ['name' => 'Duosell for WooCommerce', 'slug' => 'duosell-for-woocommerce', 'version' => '1.0.0',
        'download_link' => home_url('/test-dl/duosell-for-woocommerce.zip'), 'language_packs' => []];
}, 10, 3);
add_filter('http_request_host_is_external', fn($ok, $host) => $host === '127.0.0.1' ? true : $ok, 10, 2);
