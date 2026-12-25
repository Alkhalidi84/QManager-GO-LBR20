#!/usr/bin/env bash
set -euo pipefail

BIN_PATH="${1:-qmanager-armv7}"
VERSION="${2:-1.2.1-lbr20}"
ARCH="${3:-arm_cortex-a7_neon-vfpv4}"
OUT_IPK="${4:-qmanager_${VERSION}_${ARCH}.ipk}"

[ -f "$BIN_PATH" ] || { echo "Missing binary: $BIN_PATH"; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/data/usr/bin"          "$WORK/data/etc/config"          "$WORK/data/etc/init.d"          "$WORK/data/lib/udev/rules.d"          "$WORK/control"

cp "$BIN_PATH" "$WORK/data/usr/bin/qmanager-core"
chmod 0755 "$WORK/data/usr/bin/qmanager-core"

cp deploy/openwrt/etc/config/qmanager "$WORK/data/etc/config/qmanager"
chmod 0644 "$WORK/data/etc/config/qmanager"

cp deploy/openwrt/etc/init.d/qmanager "$WORK/data/etc/init.d/qmanager"
chmod 0755 "$WORK/data/etc/init.d/qmanager"

cp deploy/openwrt/lib/udev/rules.d/99-qmanager-ignore-ttyusb3.rules    "$WORK/data/lib/udev/rules.d/99-qmanager-ignore-ttyusb3.rules"
chmod 0644 "$WORK/data/lib/udev/rules.d/99-qmanager-ignore-ttyusb3.rules"

INSTALLED_SIZE="$(du -sb "$WORK/data" | awk '{print $1}')"

cat <<EOF > "$WORK/control/control"
Package: qmanager
Version: ${VERSION}
Depends: libc
Section: utils
Architecture: ${ARCH}
Installed-Size: ${INSTALLED_SIZE}
Maintainer: QManager-GO LBR20 Edition
Description: QManager-GO tailored for ImmortalWrt LBR20 and Quectel EG18-EA
EOF

cat <<'EOF' > "$WORK/control/conffiles"
/etc/config/qmanager
EOF

cat <<'EOF' > "$WORK/control/postinst"
#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/qmanager enable 2>/dev/null || true
/etc/init.d/qmanager restart 2>/dev/null || true
exit 0
EOF
chmod 0755 "$WORK/control/postinst"

cat <<'EOF' > "$WORK/control/prerm"
#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/qmanager stop 2>/dev/null || true
/etc/init.d/qmanager disable 2>/dev/null || true
exit 0
EOF
chmod 0755 "$WORK/control/prerm"

printf '2.0
' > "$WORK/debian-binary"

(cd "$WORK/data" && tar --sort=name --format=gnu --numeric-owner --owner=0 --group=0 -I 'gzip -n' -cf "$WORK/data.tar.gz" .)
(cd "$WORK/control" && tar --sort=name --format=gnu --numeric-owner --owner=0 --group=0 -I 'gzip -n' -cf "$WORK/control.tar.gz" .)
(cd "$WORK" && tar --sort=name --format=gnu --numeric-owner --owner=0 --group=0 -I 'gzip -n' -cf "$OLDPWD/$OUT_IPK" ./debian-binary ./data.tar.gz ./control.tar.gz)

echo "Built IPK: $OUT_IPK ($(stat -c%s "$OUT_IPK") bytes)"
