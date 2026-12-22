# Test website on a Google Cloud VM

A free-tier `e2-micro` VM builds the web app from GitHub and serves it over HTTPS
with Caddy (automatic Let's Encrypt certificate). The address is
`https://rentals.<ip-with-dashes>.sslip.io` (sslip.io turns the IP into a free domain).

The VM's startup script downloads `setup.sh` to `/usr/local/bin/rentals-update`
and runs it, so **every reboot redeploys the latest `main`**. To redeploy
without a reboot: SSH in and run `sudo rentals-update`. Log: `/var/log/rentals-setup.log`.

Instance metadata it reads:

| key | meaning |
| --- | --- |
| `supabase-url` | Supabase project URL the site talks to |
| `supabase-anon-key` | that project's public anon key |
| `repo-branch` | branch to build (default `main`) |
| `domain` | optional own domain instead of sslip.io |

Create (Cloud Shell):

```sh
gcloud compute addresses create rentals-ip --region=us-central1
gcloud compute instances create rentals-web --zone=us-central1-a \
  --machine-type=e2-micro --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-type=pd-standard --boot-disk-size=30GB \
  --address=rentals-ip --tags=http-server,https-server \
  --metadata=supabase-url=...,supabase-anon-key=...,startup-script='#!/bin/bash
curl -fsSL https://raw.githubusercontent.com/sanjeevkpune/renter-management-system/main/deploy/gcp-vm/setup.sh -o /usr/local/bin/rentals-update && chmod +x /usr/local/bin/rentals-update && /usr/local/bin/rentals-update'
```

Firewall rules `default-allow-http` / `default-allow-https` (ports 80, 443 for
those tags) must exist. Free tier covers the VM and a 30 GB standard disk in
us-west1 / us-central1 / us-east1; the public IPv4 address costs about USD 3.65 a month.
