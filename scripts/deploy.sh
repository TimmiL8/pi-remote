#!/usr/bin/env bash
# Builds the app and copies it to the Raspberry Pi.
set -euo pipefail

PI="tima@192.168.1.73"

npm run build
rsync -az --delete dist/ "$PI:~/pi-remote/"
ssh "$PI" 'sudo systemctl restart pi-remote'
echo "Deployed: http://192.168.1.73:8080"
