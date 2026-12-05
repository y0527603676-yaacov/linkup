<?php
/**
 * Removing the plugin from WordPress: delete its own settings. Partner coupons it created are set to draft
 * (kept, so the store can review or re-enable them; never deleted), and records kept by Duosell for commissions
 * and accounting are not affected.
 */
defined('WP_UNINSTALL_PLUGIN') || exit;
$duosell_coupon_ids = get_posts(array('post_type' => 'shop_coupon', 'post_status' => 'publish', 'numberposts' => 500, 'fields' => 'ids',
                                     'meta_key' => '_duosell_managed', 'meta_value' => '1')); // phpcs:ignore WordPress.DB.SlowDBQuery -- runs once, bounded
foreach ($duosell_coupon_ids as $duosell_id) {
    wp_update_post(array('ID' => $duosell_id, 'post_status' => 'draft'));
}
foreach (array('duosell_connection_key', 'duosell_last_sync', 'duosell_products_pass', 'duosell_consent_mode', 'duosell_migrated') as $duosell_opt) {
    delete_option($duosell_opt);
}
if (function_exists('as_unschedule_all_actions')) {
    as_unschedule_all_actions('duosell_sync');
}
