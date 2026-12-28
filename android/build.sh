#!/bin/sh
# Builds staysorted.apk with plain command-line tools (Ubuntu packages: aapt dalvik-exchange zipalign apksigner libandroid-23-java).
# KEY is a private signing key. Keep it: updates install over the old app only if they use the same key.
set -e; cd "$(dirname "$0")"; JAR=${JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}; KEY=${KEY:-$HOME/staysorted-test.keystore}; PASS=${PASS:?set PASS to the key password}
rm -rf build; mkdir -p build/classes
[ -f "$KEY" ] || keytool -genkeypair -keystore "$KEY" -storepass "$PASS" -keypass "$PASS" -alias pg -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=StaySorted test" >/dev/null
javac -nowarn --release 8 -cp "$JAR" -d build/classes src/com/staysorted/app/*.java
dalvik-exchange --dex --min-sdk-version=24 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -S res -I "$JAR" -F build/raw.apk
(cd build && aapt add raw.apk classes.dex >/dev/null && zipalign -f 4 raw.apk aligned.apk)
apksigner sign --ks "$KEY" --ks-pass "pass:$PASS" --min-sdk-version 24 --out build/staysorted.apk build/aligned.apk
