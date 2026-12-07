// JVM verification for SettingsDeepLinkRouter and companion dex presence.
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const NATIVE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(NATIVE_ROOT, 'companion/src/main/java/dev/rokbot/nativeapp');

test('classes2.dex includes SettingsDeepLinkRouter and RokBotBootstrap/CanvasLinks wire it', () => {
  const dex = fs.readFileSync(path.join(NATIVE_ROOT, 'bin/classes2.dex'));
  assert.ok(dex.includes(Buffer.from('Ldev/rokbot/nativeapp/SettingsDeepLinkRouter;')));

  const boot = fs.readFileSync(path.join(SRC, 'RokBotBootstrap.java'), 'utf8');
  assert.match(boot, /SettingsDeepLinkRouter\.parseAnchor\(data\)/);
  assert.match(boot, /SettingsDeepLinkRouter\.tryOpen\(activity, data\)/);

  const links = fs.readFileSync(path.join(SRC, 'CanvasLinks.java'), 'utf8');
  assert.match(links, /SettingsDeepLinkRouter\.tryOpen\(activity, url\)/);
  assert.match(links, /SettingsDeepLinkRouter\.tryOpen\(who, intent\.getData\(\)\)/);
});

test('SettingsDeepLinkRouter (JVM): parses URLs and resolves RokBot native activities vs RN-native pass-through', () => {
  const javacBin = ['javac', '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/javac']
    .find(bin => { try { return cp.spawnSync(bin, ['-version']).status === 0; } catch { return false; } });
  assert.ok(javacBin, 'JDK required');
  const javaBin = javacBin.endsWith('javac') ? javacBin.slice(0, -1) : 'java';

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-settings-dl-'));
  try {
    const androidDir = path.join(tmp, 'src/android');
    fs.mkdirSync(path.join(androidDir, 'app'), { recursive: true });
    fs.mkdirSync(path.join(androidDir, 'content'), { recursive: true });
    fs.mkdirSync(path.join(androidDir, 'net'), { recursive: true });
    fs.mkdirSync(path.join(androidDir, 'util'), { recursive: true });

    fs.writeFileSync(path.join(androidDir, 'app/Activity.java'), 'package android.app; public class Activity extends android.content.Context {}');
    fs.writeFileSync(path.join(androidDir, 'content/Context.java'), 'package android.content; public class Context { public void startActivity(Intent i) {} }');
    fs.writeFileSync(path.join(androidDir, 'content/Intent.java'), 'package android.content; public class Intent { public static final int FLAG_ACTIVITY_SINGLE_TOP = 1; public static final int FLAG_ACTIVITY_NEW_TASK = 2; public Intent(Context c, Class<?> cls) {} public Intent addFlags(int f) { return this; } public Intent putExtra(String k, boolean v) { return this; } }');
    fs.writeFileSync(path.join(androidDir, 'net/Uri.java'), 'package android.net; public class Uri {}');
    fs.writeFileSync(path.join(androidDir, 'util/Log.java'), 'package android.util; public class Log { public static int w(String t, String m, Throwable e) { return 0; } }');

    const pkg = path.join(tmp, 'src/dev/rokbot/nativeapp');
    fs.mkdirSync(pkg, { recursive: true });
    fs.copyFileSync(path.join(SRC, 'SettingsDeepLinkRouter.java'), path.join(pkg, 'SettingsDeepLinkRouter.java'));
    fs.writeFileSync(path.join(pkg, 'Storage.java'), 'package dev.rokbot.nativeapp; class Storage { static boolean isPaired(android.content.Context c) { return true; } }');
    for (const act of [
      'UsageActivity', 'ModelsActivity', 'SuggestionsSettingsActivity', 'ProactiveSettingsActivity',
      'MigrateActivity', 'UpdateActivity', 'AboutActivity', 'AvatarStyleActivity',
      'ComputersActivity', 'PushSettingsActivity', 'ProfileActivity',
    ]) {
      fs.writeFileSync(path.join(pkg, `${act}.java`), `package dev.rokbot.nativeapp; public class ${act} {}`);
    }
    fs.writeFileSync(path.join(pkg, 'PairingActivity.java'), 'package dev.rokbot.nativeapp; public class PairingActivity { public static final String EXTRA_FROM_RN_MODAL = "fromRnModal"; }');

    fs.writeFileSync(path.join(pkg, 'SettingsDeepLinkHarness.java'), `package dev.rokbot.nativeapp;
public class SettingsDeepLinkHarness {
  private static String clsName(Class<?> c) { return c == null ? "null" : c.getSimpleName(); }
  public static void main(String[] args) {
    String[] out = {
      String.valueOf(SettingsDeepLinkRouter.parseAnchor("grokbot://app/v1/settings?id=usage")),
      String.valueOf(SettingsDeepLinkRouter.parseAnchor("sand://app/v1/settings?id=Input-Suggestions")),
      String.valueOf(SettingsDeepLinkRouter.parseAnchor("rokbot-local://settings/proactive-interaction")),
      String.valueOf(SettingsDeepLinkRouter.parseAnchor("grokbot://app/v1/chat?id=agent-1")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("usage")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("usage-and-billing")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("model")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("input-suggestions")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("proactive-interaction")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("migrate")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("updates")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("update-channel")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("about")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("avatar-style")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("remote-desktop")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("notifications")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("connection")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("account")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("theme")),
      clsName(SettingsDeepLinkRouter.resolveTargetActivity("language")),
    };
    System.out.print(String.join("\\n", out));
  }
}
`);

    const sources = [];
    const walk = d => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.java')) sources.push(p);
      }
    };
    walk(path.join(tmp, 'src'));
    fs.mkdirSync(path.join(tmp, 'classes'), { recursive: true });
    cp.execFileSync(javacBin, ['--release', '17', '-encoding', 'UTF-8', '-d', path.join(tmp, 'classes'), ...sources], { stdio: 'pipe' });
    const lines = cp.execFileSync(javaBin, ['-cp', path.join(tmp, 'classes'), 'dev.rokbot.nativeapp.SettingsDeepLinkHarness'], { encoding: 'utf8' }).split('\n');
    assert.deepEqual(lines, [
      'usage',
      'input-suggestions',
      'proactive-interaction',
      'null',
      'UsageActivity',
      'UsageActivity',
      'ModelsActivity',
      'SuggestionsSettingsActivity',
      'ProactiveSettingsActivity',
      'MigrateActivity',
      'UpdateActivity',
      'UpdateActivity',
      'AboutActivity',
      'AvatarStyleActivity',
      'ComputersActivity',
      'PushSettingsActivity',
      'PairingActivity',
      'ProfileActivity',
      'null',
      'null',
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
