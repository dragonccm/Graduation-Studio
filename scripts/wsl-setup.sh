#!/usr/bin/env bash
set -e

echo "listen_addresses = '*'" >> /etc/postgresql/16/main/postgresql.conf
echo "host all all 0.0.0.0/0 trust" >> /etc/postgresql/16/main/pg_hba.conf
echo "host all all 127.0.0.1/32 trust" >> /etc/postgresql/16/main/pg_hba.conf
echo "host all all ::1/128 trust" >> /etc/postgresql/16/main/pg_hba.conf
sed -i 's/bind 127.0.0.1 ::1/bind 0.0.0.0/' /etc/redis/redis.conf || true
sed -i 's/protected-mode yes/protected-mode no/' /etc/redis/redis.conf || true

service postgresql restart
service redis-server restart

sudo -u postgres psql -c "CREATE USER graduation WITH PASSWORD 'graduation_local_only' SUPERUSER;" || true
sudo -u postgres psql -c "ALTER USER graduation WITH PASSWORD 'graduation_local_only' SUPERUSER;" || true
sudo -u postgres psql -c "CREATE DATABASE graduation_studio OWNER graduation;" || true

echo "ALL SERVICES READY!"
