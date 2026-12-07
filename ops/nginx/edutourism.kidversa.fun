# /etc/nginx/sites-available/edutourism.kidversa.fun
#
# Kidversa EduTourism v2 — edge VPS.
#   https://edutourism.kidversa.fun        → web container 127.0.0.1:8002
#   https://edutourism.kidversa.fun:8003   → OpenWA container 127.0.0.1:8004
#
# Routing aplikasi (SPA, /api, /public, /uploads, SSE) sudah ditangani nginx
# di container web; file ini hanya TLS + proxy. Co-exist dengan vhost lain:
# server_name eksplisit, tanpa default_server.
#
# Port loopback mengikuti compose.prod.yml:
#   web  127.0.0.1:8002:80
#   wa   127.0.0.1:8004:2785

map $http_upgrade $wa_connection_upgrade {
    default upgrade;
    ''      '';
}

# ─── HTTP → HTTPS + ACME ────────────────────────────────────────────────
server {
    listen 80;
    server_name edutourism.kidversa.fun;
    server_tokens off;

    # Jaga renewal certbot (webroot) tetap bisa.
    location ^~ /.well-known/acme-challenge/ {
        root /var/www/certbot;
        default_type text/plain;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

# ─── Aplikasi ───────────────────────────────────────────────────────────
server {
    listen 443 ssl;
    server_name edutourism.kidversa.fun;

    ssl_certificate     /etc/letsencrypt/live/edutourism.kidversa.fun/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/edutourism.kidversa.fun/privkey.pem;
    include             /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam         /etc/letsencrypt/ssl-dhparams.pem;

    server_tokens off;
    client_max_body_size 52m;   # sama dengan container web + Fiber BodyLimit

    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/json application/javascript application/xml image/svg+xml;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "geolocation=(), microphone=(), payment=()" always;

    location / {
        proxy_pass http://127.0.0.1:8002;
        proxy_http_version 1.1;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # SSE (/api/stream, /public/stream) + batch WA (~100 s):
        # jangan buffer respons; heartbeat 15 s menjaga koneksi tetap hidup.
        proxy_buffering off;
        proxy_read_timeout 200s;
        proxy_send_timeout 200s;
    }
}

# ─── Dashboard OpenWA ───────────────────────────────────────────────────
# URL tombol di SPA: https://edutourism.kidversa.fun:8003
server {
    listen 8003 ssl;
    server_name edutourism.kidversa.fun;

    ssl_certificate     /etc/letsencrypt/live/edutourism.kidversa.fun/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/edutourism.kidversa.fun/privkey.pem;
    include             /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam         /etc/letsencrypt/ssl-dhparams.pem;

    server_tokens off;
    client_max_body_size 52m;

    location / {
        proxy_pass http://127.0.0.1:8004;
        proxy_http_version 1.1;

        # $http_host mempertahankan :8003 untuk dashboard di port non-standar.
        proxy_set_header Host              $http_host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Socket.IO / WebSocket dashboard.
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $wa_connection_upgrade;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
