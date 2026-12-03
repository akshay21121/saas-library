# Wildcard DNS & Custom Domain SSL Provisioning Guide

## 1. Main SaaS & Wildcard Subdomains (`*.library.masterdesk.in`)
1. Point DNS `A` / `AAAA` records for BOTH:
   - `library.masterdesk.in` -> `<SERVER_PUBLIC_IP>`
   - `*.library.masterdesk.in` -> `<SERVER_PUBLIC_IP>`
2. Issue wildcard Let's Encrypt certificate via Certbot DNS-01 (example with Cloudflare DNS plugin):
   ```bash
   certbot certonly --dns-cloudflare \
     --dns-cloudflare-credentials /etc/letsencrypt/cloudflare.ini \
     -d library.masterdesk.in -d "*.library.masterdesk.in"
   ```
3. Certbot renewal runs automatically via `systemd` timer (`certbot.timer`) with `systemctl reload nginx` deploy hook.

## 2. Customer Custom Domains (`study.customdomain.com`)
LibraryPilot never fakes domain verification. Each added custom domain remains `PENDING` until live DNS checks pass:
1. Library Owner adds domain in **Website & Domains**.
2. Library Owner configures DNS at their registrar:
   - `TXT` record at `_librarypilot.<hostname>` = `<verificationToken>`
   - `CNAME` record at `<hostname>` -> `library.masterdesk.in`
3. Backend runs real `node:dns/promises` (`resolveTxt` + `resolveCname`) verification before marking `VERIFIED`.
4. Issue SSL certificate for verified domain via Certbot or Caddy on-demand TLS:
   ```bash
   certbot --nginx -d study.customdomain.com --non-interactive --agree-tos -m ops@library.masterdesk.in
   ```

## 3. Hostname Routing & Environment Requirements
- `https://library.masterdesk.in/` -> Main SaaS Marketing Website (public home)
- `https://library.masterdesk.in/admin` -> Super Admin Console (`/admin`, restricted to `SUPREME_ADMIN` + Email OTP)
- `https://{library-slug}.library.masterdesk.in/` -> Tenant Library Public Website
- `https://{library-slug}.library.masterdesk.in/login` -> Tenant Library Owner Login (Email OTP)
- `https://{custom-domain}/` & `https://{custom-domain}/login` -> Verified Custom Domain Website & Owner Login
- Ensure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (or `SMTP_PASS`), and `SMTP_FROM` are configured in `apps/api/.env` so 6-digit login OTPs, password resets, and enquiry alerts dispatch cleanly.
