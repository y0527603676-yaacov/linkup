=== Duosell for WooCommerce ===
Contributors: duosell
Tags: affiliate, influencer, coupons, referral, commission
Requires at least: 6.4
Tested up to: 7.1
Requires PHP: 7.4
WC requires at least: 8.0
WC tested up to: 11.0
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Connect your WooCommerce store to Duosell: personal coupons and links for creators, 30-day referral tracking and secure sales reporting.

== Description ==

Duosell connects online stores with creators who sell for them on commission. This plugin is the store-side part of the connection:

* Keeps creators' personal coupons in your store. It only creates and updates coupons it created itself; your own coupons are never touched.
* Remembers, for 30 days, which creator's link brought a visitor (a first-party cookie on your own domain), so a purchase on a later visit is still credited to the right creator.
* Reports orders, refunds and cancellations to Duosell with a signed request, so commissions are calculated once and corrected automatically.
* Sends your product catalogue (name, price, stock, image) so creators can choose what to promote.
* Duosell never changes your products, prices or orders.

Works with the classic checkout and the block checkout, and with WooCommerce's High-Performance Order Storage.

A Duosell account is required. The plugin does nothing until a store manager connects it.

Duosell is an independent service. It is not affiliated with or endorsed by WooCommerce or Automattic.

== External service ==

This plugin relies on the Duosell service (https://duosell.app), operated by Duosell. Data is sent to https://ycuvcpslvkgndytubycn.supabase.co/functions/v1/woo (Duosell's server, hosted on Supabase) only after a store manager connects the store:

* Orders: order id, status, totals, tax, shipping, coupon codes used, the Duosell referral code and its time, refunds, and a SHA-256 hash of the buyer's e-mail (used only to detect self-referrals). No names, addresses, phone numbers or payment details are sent.
* Products: id, name, link, image, price, currency, stock and categories.
* A periodic status check (plugin version), which also returns the partner coupons to keep in the store.

Terms of use: https://duosell.app/terms
Privacy policy: https://duosell.app/privacy

== Privacy ==

The plugin sets one first-party cookie, `duosell_ref`, only when a visitor arrives through a Duosell creator link. It holds the creator's code and the time of the visit, lasts 30 days and is used only to credit a sale to that creator.

* If your site uses a consent banner that supports the WP Consent API, the cookie is set only after the visitor accepts marketing cookies.
* Without such a banner, the store chooses in Duosell: set the cookie and mention it in the cookie notice, or never set it without consent.
* Personal coupons keep working either way.

Please mention the cookie in your privacy and cookie notice.

== Installation ==

The easiest way: in Duosell, open "Connect your store", choose "Connect with one approval" and approve on your WordPress site. Duosell installs, activates and connects the plugin. The temporary access used for this is deleted right away.

Manual installation:

1. Install and activate the plugin.
2. In Duosell, create a connection key.
3. Paste it in WooCommerce → Duosell.

== Frequently Asked Questions ==

= Does Duosell keep access to my site? =

No. When you connect with one approval, Duosell uses a temporary WordPress application password once and deletes it at the end of the setup, even if a step fails. You can verify this under Users → Profile → Application Passwords.

= What happens when I disconnect or remove the plugin? =

The plugin stops sending data. Partner coupons it created are set to draft (not deleted), and removing the plugin deletes its settings. Your sales and commission history in Duosell is kept.

= Which data leaves my store? =

See "External service" above. No customer names, addresses, phone numbers or payment details.

= I used the earlier connector of this service. Do I need to reconnect? =

No. The service was previously called LINKUP. When this plugin is activated it copies the earlier connector's settings once, and keeps recognising the coupons, order references and cookies the earlier connector created. Then deactivate and delete the earlier connector.

== Screenshots ==

1. The Duosell page in WooCommerce: connection status, last sync and the cookie notice.
2. WordPress's own approval page. Duosell receives a temporary application password, never your password.
3. The approval screen in Duosell: what will be installed, the temporary access and the visitor cookie, each with details.

== Changelog ==

= 1.0.0 =
* First public release on WordPress.org, under the service's new name, Duosell.
* Carries over the connection, coupons, order references and cookies of the earlier connector.
* Visitor consent: respects the WP Consent API (marketing), or the store's own setting (notice / require).
* Block checkout (Store API) support for referrals.
* The plugin stops by itself when the store disconnects in Duosell.
* Partner coupons go to draft on disconnect or uninstall.
* Uninstall removes the plugin's settings.
* Translation-ready interface.
