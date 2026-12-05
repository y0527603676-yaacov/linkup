#!/usr/bin/env bash
# Packages the WooCommerce plugin into apps/web/public/downloads for the "connect store" screen.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/apps/web/public/downloads"
mkdir -p "$OUT"
rm -f "$OUT/duosell-for-woocommerce.zip" "$OUT/linkup-connector.zip"
cd "$ROOT/plugins/woocommerce"
zip -qr "$OUT/duosell-for-woocommerce.zip" duosell-for-woocommerce -x '*.DS_Store'
echo "built $OUT/duosell-for-woocommerce.zip"
# The earlier connector (before the rename), for stores that still run it.
zip -qr "$OUT/linkup-connector.zip" linkup-connector -x '*.DS_Store'
# Previous release kept downloadable for rollback (WordPress → Plugins → Add New → Upload → "Replace current with uploaded").
cp "$ROOT/plugins/woocommerce/releases/linkup-connector-0.2.1.zip" "$OUT/linkup-connector-0.2.1.zip"
