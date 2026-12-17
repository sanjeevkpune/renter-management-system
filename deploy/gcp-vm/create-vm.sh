#!/usr/bin/env bash
# Run once in Google Cloud Shell to create the testers' web server.
# Usage: bash create-vm.sh [zone]
set -euo pipefail
ZONE=${1:-us-central1-a}; REGION=${ZONE%-*}
NAME=rentals-web
BRANCH=${BRANCH:-main}
SB_URL=${SB_URL:-https://zkcgjcmzgfyjusyfahjn.supabase.co}
# Public anon key (already shipped inside every copy of the web app).
SB_KEY=${SB_KEY:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InprY2dqY216Z2Z5anVzeWZhaGpuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNzg0MjEsImV4cCI6MjExMTk1NDQyMX0.miCwbIZ9PQ2C9t4z05q0FAkGuuOtWHwirzpAss1vROc}
SCRIPT_URL=${SCRIPT_URL:-https://raw.githubusercontent.com/sanjeevkpune/renter-management-system/$BRANCH/deploy/gcp-vm/setup.sh}

gcloud services enable compute.googleapis.com
for p in http:80 https:443; do
  n=default-allow-${p%%:*}
  gcloud compute firewall-rules describe $n >/dev/null 2>&1 || \
    gcloud compute firewall-rules create $n --network=default --allow=tcp:${p##*:} \
      --target-tags=${p%%:*}-server --source-ranges=0.0.0.0/0
done
gcloud compute addresses describe rentals-ip --region=$REGION >/dev/null 2>&1 || \
  gcloud compute addresses create rentals-ip --region=$REGION
IP=$(gcloud compute addresses describe rentals-ip --region=$REGION --format='value(address)')

cat > /tmp/rentals-startup.sh <<S
#!/bin/bash
curl -fsSL $SCRIPT_URL -o /usr/local/bin/rentals-update && chmod +x /usr/local/bin/rentals-update && /usr/local/bin/rentals-update
S
gcloud compute instances create $NAME --zone=$ZONE \
  --machine-type=e2-micro --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-type=pd-standard --boot-disk-size=30GB \
  --address=$IP --tags=http-server,https-server \
  --metadata=repo-branch=$BRANCH,supabase-url=$SB_URL,supabase-anon-key=$SB_KEY \
  --metadata-from-file=startup-script=/tmp/rentals-startup.sh
echo
echo "Created. In ~10 minutes the site will be at: https://rentals.${IP//./-}.sslip.io"
echo "Watch the build: gcloud compute ssh $NAME --zone=$ZONE -- sudo tail -f /var/log/rentals-setup.log"
