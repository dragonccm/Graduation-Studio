#!/usr/bin/env bash
set -e

# Start and ensure PostgreSQL
pg_ctlcluster 16 main start || service postgresql restart
pg_isready -h localhost

# Start and ensure Redis
service redis-server restart

echo "Postgres and Redis are permanently active!"

# Keep WSL session alive
exec tail -f /dev/null
