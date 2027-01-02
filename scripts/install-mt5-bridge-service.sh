#!/usr/bin/env bash
set -euo pipefail

# TeleTrade Standalone MT5 Market Data Bridge Installer (Ubuntu + Wine)
# Installs isolated Xvfb (:125) and systemd service for scripts/mt5_bridge.py on port 8009.
# Reads credentials exclusively from /etc/teletrade/mt5-bridge.env (chmod 600).

ENV_DIR="/etc/teletrade"
ENV_FILE="${ENV_DIR}/mt5-bridge.env"
BRIDGE_SCRIPT="/var/www/trading-app/scripts/mt5_bridge.py"
WINE_PREFIX="${WINE_PREFIX:-/root/.wine}"
WINE_PYTHON="${WINE_PYTHON:-/root/.wine/drive_c/Program Files/Python310/python.exe}"
DISPLAY_NUM="${DISPLAY_NUM:-:125}"

mkdir -p "${ENV_DIR}"
chmod 700 "${ENV_DIR}"

if [ ! -f "${ENV_FILE}" ]; then
  TOKEN=$(openssl rand -hex 24)
  cat > "${ENV_FILE}" <<EOF
MT5_PATH=C:/Program Files/MetaTrader 5/terminal64.exe
MT5_LOGIN=
MT5_PASSWORD=
MT5_SERVER=
MT5_PORTABLE=true
MT5_BRIDGE_HOST=0.0.0.0
MT5_BRIDGE_PORT=8009
MT5_BRIDGE_TOKEN=${TOKEN}
EOF
  chmod 600 "${ENV_FILE}"
  echo "Created ${ENV_FILE} — fill in MT5_LOGIN, MT5_PASSWORD, and MT5_SERVER to activate."
fi

cat > /etc/systemd/system/teletrade-xvfb.service <<EOF
[Unit]
Description=TeleTrade MT5 Virtual Display (${DISPLAY_NUM})
After=network.target

[Service]
Type=simple
ExecStart=/usr/bin/Xvfb ${DISPLAY_NUM} -screen 0 1024x768x16 -ac -nolisten tcp
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/teletrade-mt5-bridge.service <<EOF
[Unit]
Description=TeleTrade Standalone MT5 Market Data Bridge (Port 8009)
After=network.target teletrade-xvfb.service
Requires=teletrade-xvfb.service

[Service]
Type=simple
Environment=DISPLAY=${DISPLAY_NUM}
Environment=WINEPREFIX=${WINE_PREFIX}
Environment=WINEDLLOVERRIDES=mscoree,mshtml=
Environment=WINEDEBUG=-all
EnvironmentFile=${ENV_FILE}
ExecStart=/usr/bin/wine "${WINE_PYTHON}" -u "${BRIDGE_SCRIPT}"
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
echo "Installed teletrade-xvfb.service and teletrade-mt5-bridge.service."
echo "To activate after setting MT5 credentials in ${ENV_FILE}:"
echo "  systemctl enable --now teletrade-xvfb.service teletrade-mt5-bridge.service"
