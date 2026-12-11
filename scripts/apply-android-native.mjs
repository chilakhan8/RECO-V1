import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const appDir = path.join(androidDir, 'app');
const javaDestDir = path.join(appDir, 'src', 'main', 'java', 'com', 'recopro', 'music');
const nativeJavaSrcDir = path.join(rootDir, 'android-native', 'java', 'com', 'recopro', 'music');
const manifestPath = path.join(appDir, 'src', 'main', 'AndroidManifest.xml');
const buildGradlePath = path.join(appDir, 'build.gradle');
const resDir = path.join(appDir, 'src', 'main', 'res');

if (!fs.existsSync(appDir)) {
  console.error('Android project not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Copy native Java plugin, foreground MediaPlaybackService, and custom MainActivity
fs.mkdirSync(javaDestDir, { recursive: true });
for (const fileName of ['RecoMediaPlaybackService.java', 'RecoMediaPlugin.java', 'MainActivity.java']) {
  const src = path.join(nativeJavaSrcDir, fileName);
  const dest = path.join(javaDestDir, fileName);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing native Android source file: ${src}`);
  }
  fs.copyFileSync(src, dest);
  console.log(`Copied ${fileName} -> ${path.relative(rootDir, dest)}`);
}

// 2. Patch AndroidManifest.xml with clean, Play-Protect-safe permissions & mediaPlayback foreground service
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.WAKE_LOCK',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.RECORD_AUDIO',
    'android.permission.CAMERA',
  ];

  const missingPerms = requiredPermissions.filter((perm) => !manifest.includes(perm));
  if (missingPerms.length > 0) {
    const permTags = missingPerms
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    manifest = manifest.replace('<application', `${permTags}\n\n    <application`);
  }

  if (!manifest.includes('RecoMediaPlaybackService')) {
    const serviceTag = `
        <service
            android:name=".RecoMediaPlaybackService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />
    </application>`;
    manifest = manifest.replace('</application>', serviceTag);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Patched AndroidManifest.xml with Foreground Media Playback Service & clean permissions.');
}

// 3. Patch android/app/build.gradle with androidx.media dependency and Release Keystore signing
if (fs.existsSync(buildGradlePath)) {
  let gradle = fs.readFileSync(buildGradlePath, 'utf8');

  if (!gradle.includes('androidx.media:media:')) {
    gradle = gradle.replace(
      /dependencies\s*\{/,
      `dependencies {\n    implementation 'androidx.media:media:1.7.0'`
    );
  }

  if (!gradle.includes('RECO_RELEASE_SIGNING_CONFIG')) {
    gradle = gradle.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
      `$1\n            if (System.getenv("ANDROID_KEYSTORE_PATH") != null && file(System.getenv("ANDROID_KEYSTORE_PATH")).exists()) {\n                signingConfig signingConfigs.release\n            }`
    );

    const signingBlock = `
    // RECO_RELEASE_SIGNING_CONFIG
    signingConfigs {
        release {
            def ksFile = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksFile != null && file(ksFile).exists()) {
                storeFile file(ksFile)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`;
    gradle = gradle.replace(/buildTypes\s*\{/, signingBlock);
  }

  // Optional dynamic versionCode / versionName overrides from GitHub Actions
  if (process.env.ANDROID_VERSION_CODE) {
    gradle = gradle.replace(
      /versionCode\s+\d+/,
      `versionCode ${Number(process.env.ANDROID_VERSION_CODE) || 1}`
    );
  }
  if (process.env.ANDROID_VERSION_NAME) {
    gradle = gradle.replace(
      /versionName\s+"[^"]+"/,
      `versionName "${process.env.ANDROID_VERSION_NAME}"`
    );
  }

  fs.writeFileSync(buildGradlePath, gradle, 'utf8');
  console.log('Patched android/app/build.gradle with androidx.media:media:1.7.0 & release signing config.');
}

// 4. Copy RECO Pro branding icon into Android mipmap launcher folders (replaces default Capacitor icon)
const iconSrc = path.join(rootDir, 'public', 'pwa-512x512.png');
if (fs.existsSync(iconSrc) && fs.existsSync(resDir)) {
  const mipmapDirs = fs
    .readdirSync(resDir)
    .filter((entry) => entry.startsWith('mipmap-') && fs.statSync(path.join(resDir, entry)).isDirectory());

  for (const dir of mipmapDirs) {
    const fullDir = path.join(resDir, dir);
    for (const target of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const targetPath = path.join(fullDir, target);
      if (fs.existsSync(targetPath)) {
        fs.copyFileSync(iconSrc, targetPath);
      }
    }
  }
  console.log('Updated Android launcher icons with RECO Pro icon.');
}
