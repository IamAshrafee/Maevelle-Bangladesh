#!/bin/sh
set -eu
if [ "${RENEWED_LINEAGE:-}" = /etc/letsencrypt/live/maevelle.bd ]; then
    /usr/sbin/nginx -t
    /usr/bin/systemctl reload nginx
fi
