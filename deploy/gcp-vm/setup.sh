#!/usr/bin/env bash
# Builds the web app from GitHub and serves it over HTTPS with Caddy.
# Runs as the VM's startup script on every boot, so a reboot redeploys.
# Re-run by hand any time with:  sudo /usr/local/bin/rentals-update
set -euo pipefail
exec > >(tee -a /var/log/rentals-setup.log) 2>&1
echo "=== rentals setup $(date -Is) ==="

md() { curl -fsS -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/$1" || true; }
REPO=$(md instance/attributes/repo-url); REPO=${REPO:-https://github.com/sanjeevkpune/renter-management-system.git}
BRANCH=$(md instance/attributes/repo-branch); BRANCH=${BRANCH:-main}
SB_URL=$(md instance/attributes/supabase-url)
SB_KEY=$(md instance/attributes/supabase-anon-key)
DOMAIN=$(md instance/attributes/domain)
if [ -z "$DOMAIN" ]; then
  IP=$(md instance/network-interfaces/0/access-configs/0/external-ip)
  DOMAIN="rentals.${IP//./-}.sslip.io"
fi
echo "domain: $DOMAIN  branch: $BRANCH"

# 1 GB RAM is tight for the build: add swap once.
if ! swapon --show | grep -q /swapfile; then
  [ -f /swapfile ] || { fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile; }
  swapon /swapfile; grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

export DEBIAN_FRONTEND=noninteractive
if ! command -v node >/dev/null || ! node -v | grep -q '^v22'; then
  apt-get update -y && apt-get install -y ca-certificates curl gnupg git
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v caddy >/dev/null || { apt-get update -y; apt-get install -y caddy; }
command -v git >/dev/null || apt-get install -y git

SRC=/opt/rentals
if [ -d $SRC/.git ]; then
  git -C $SRC fetch --depth 1 origin "$BRANCH" && git -C $SRC reset --hard FETCH_HEAD
else
  git clone --depth 1 --branch "$BRANCH" "$REPO" $SRC
fi
cd $SRC/web
# The site's own address goes into admin invite messages as the place to open the app.
printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_ANON_KEY=%s\nVITE_APP_DOWNLOAD_URL=%s\n' \
  "$SB_URL" "$SB_KEY" "https://$DOMAIN" > .env.production.local
npm ci --no-audit --no-fund
npm run build
mkdir -p /var/www/rentals
rsync -a --delete dist/ /var/www/rentals/ 2>/dev/null || { rm -rf /var/www/rentals/*; cp -r dist/. /var/www/rentals/; }

cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	root * /var/www/rentals
	encode gzip
	file_server
	header /assets/* Cache-Control "public, max-age=31536000, immutable"
	header /index.html Cache-Control "no-cache"
}
CADDY
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

echo "=== done: https://$DOMAIN ($(git -C $SRC log -1 --format='%h %s')) ==="
