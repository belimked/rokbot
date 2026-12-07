import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BACKEND_LOCAL_BYPASS_RPCS,
  BACKEND_LOCAL_BYPASS_SLASHED_RPCS,
  HBC98_OPCODES,
  buildBackendCallBody,
  discoverHbcAnchors,
} from '../patchers/build-hbc-recipe.mjs';
import { applyBytepatch } from '../patchers/hermes.mjs';
import { HbcVm } from './hbc-vm.mjs';
import zlib from 'node:zlib';

const NATIVE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(NATIVE_ROOT, 'companion/src/main/java/dev/rokbot/nativeapp');
const RUNTIME_SETTINGS_RPCS = [
  'aiserver.v1.GrokBotService/GetGrokBotUserRuntimeSettings',
  'aiserver.v1.GrokBotService/UpdateGrokBotUserRuntimeSettings',
];

function buildSyntheticHbcWithBackendCall() {
  const strings = ['', 'post', 'apply', '/', ...BACKEND_LOCAL_BYPASS_RPCS, ...BACKEND_LOCAL_BYPASS_SLASHED_RPCS];
  const stringFirstId = new Map(strings.map((s, idx) => [s, idx]));
  const callBody = buildBackendCallBody({ stringFirstId }, 0);

  const align4 = n => (n + 3) & ~3;
  const fhOff = 128;
  const stOff = align4(fhOff + 12);
  const ssOff = align4(stOff + 4 * strings.length);
  const strChunks = strings.map(s => Buffer.from(s, 'latin1'));
  const strOffsets = [];
  let ssSize = 0;
  for (const chunk of strChunks) {
    assert.ok(chunk.length < 255);
    strOffsets.push(ssSize);
    ssSize += chunk.length;
  }
  const bcOff = align4(ssOff + ssSize);
  const totalLen = bcOff + callBody.length + 20;
  const buf = Buffer.alloc(totalLen);

  buf.writeBigUInt64LE(0x1f1903c103bc1fc6n, 0);
  buf.writeUInt32LE(98, 8);
  buf.writeUInt32LE(totalLen, 32);
  buf.writeUInt32LE(1, 40);
  buf.writeUInt32LE(strings.length, 52);
  buf.writeUInt32LE(ssSize, 60);

  const w0 = (bcOff & 0x01ffffff) | ((4 & 0x1f) << 25);
  const w1 = (callBody.length & 0x3fff);
  buf.writeUInt32LE(w0 >>> 0, fhOff);
  buf.writeUInt32LE(w1 >>> 0, fhOff + 4);
  buf[fhOff + 8] = 16;
  buf[fhOff + 9] = 2;
  buf[fhOff + 10] = 2;
  buf[fhOff + 11] = 5;

  for (let i = 0; i < strings.length; i++) {
    const word = ((strOffsets[i] & 0x7fffff) << 1) | ((strChunks[i].length & 0xff) << 24);
    buf.writeUInt32LE(word >>> 0, stOff + 4 * i);
    strChunks[i].copy(buf, ssOff + strOffsets[i]);
  }
  callBody.copy(buf, bcOff);
  return buf;
}

test('BACKEND_LOCAL_BYPASS_RPCS includes user runtime settings RPCs and HbcVm routes both to this.post', async () => {
  for (const rpc of RUNTIME_SETTINGS_RPCS) {
    assert.ok(
      BACKEND_LOCAL_BYPASS_RPCS.includes(rpc),
      `BackendClient.call / callPublic whitelist must bypass cloud auth for ${rpc}`
    );
  }
  const vm = new HbcVm(buildSyntheticHbcWithBackendCall());
  const posted = [];
  const client = {
    auth: {
      validAccessToken() {
        throw new Error('SandNetError notAuthenticated');
      },
    },
    async post(rpcPath, reqBody) {
      posted.push({ rpcPath, reqBody });
      return { settings: { hasSeenOnboarding: true } };
    },
  };

  for (const rpc of RUNTIME_SETTINGS_RPCS) {
    const res = await vm.run(0, null, client, [rpc, {}, { timeoutMs: 5000 }]);
    assert.deepEqual(res, { settings: { hasSeenOnboarding: true } });
  }
  assert.deepEqual(posted.map(p => p.rpcPath), RUNTIME_SETTINGS_RPCS);
});

for (const name of ['R8OkHttpInterceptor127.java', 'R8OkHttpInterceptor126.java', 'R8OkHttpInterceptor.java', 'NetworkInterceptor.java']) {
  test(`${name} answers user runtime settings locally once paired, before forwarding to the Host`, () => {
    const source = fs.readFileSync(path.join(SOURCE_DIR, name), 'utf8');
    const local = source.indexOf('GatewayEndpointRouter.localUserRuntimeSettingsResponse(path)');
    assert.ok(local > 0, 'checks localUserRuntimeSettingsResponse(path)');
    const block = source.slice(local - 180, local + 260);
    assert.match(block, /"POST"\.equals\(httpMethod\)/, 'only POST');
    assert.match(block, /token != null && !token\.isEmpty\(\)/, 'only once paired');
    assert.match(block, /return jsonOkResponse\(request,\s*runtimeSettingsStub\);/, 'answers 200 JSON');
    const tokenRead = source.indexOf('String token = Storage.getToken(mContext);');
    const forward = source.indexOf('rewriteRpcPath(path)');
    assert.ok(tokenRead > 0 && tokenRead < local, 'after token is read');
    assert.ok(forward > local, 'before forwarding to Host');
  });
}

test('JVM Regression: runtime settings response, upstream OAuth guard, SignOutRow, and paired BrowserSignInScreen CTA interception', (t) => {
  const sdkRoot = [process.env.ANDROID_HOME, path.join(os.homedir(), 'Library/Android/sdk'), '/Users/lianqishi/Library/Android/sdk']
    .find(dir => dir && fs.existsSync(path.join(dir, 'platforms/android-36/android.jar')));
  const javac = ['javac', '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/javac']
    .find(bin => { try { return cp.spawnSync(bin, ['-version']).status === 0; } catch { return false; } });
  if (!sdkRoot || !javac) return t.skip('Android SDK (android-36) and a JDK are required');
  const java = javac.endsWith('javac') ? javac.slice(0, -1) : 'java';
  const androidJar = path.join(sdkRoot, 'platforms/android-36/android.jar');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-signin-trap-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const companionFiles = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.java')) companionFiles.push(full);
    }
  };
  walk(path.join(NATIVE_ROOT, 'companion/compile-stubs/src/main/java'));
  walk(path.join(NATIVE_ROOT, 'companion/src/main/java'));

  const writeOverride = (rel, content) => {
    const p = path.join(tmp, 'ov-src', rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
    return p;
  };
  const writeHarness = (rel, content) => {
    const p = path.join(tmp, 'src', rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
    return p;
  };

  const companionClasses = path.join(tmp, 'companion-classes');
  const overrideClasses = path.join(tmp, 'override-classes');
  const classes = path.join(tmp, 'classes');
  fs.mkdirSync(companionClasses);
  fs.mkdirSync(overrideClasses);
  fs.mkdirSync(classes);

  cp.execFileSync(
    javac,
    ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-cp', androidJar, '-d', companionClasses, ...companionFiles],
    { stdio: 'pipe' },
  );

  const ovFiles = [
    writeOverride('android/util/Base64.java', `package android.util;
public final class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_WRAP = 2;
    public static String encodeToString(byte[] input, int flags) {
        return java.util.Base64.getEncoder().encodeToString(input);
    }
    public static byte[] decode(String str, int flags) {
        return java.util.Base64.getDecoder().decode(str);
    }
}`),
    writeOverride('android/graphics/Rect.java', `package android.graphics;
public final class Rect {
    public int left;
    public int top;
    public int right;
    public int bottom;
    public Rect() {}
    public Rect(int left, int top, int right, int bottom) {
        this.left = left; this.top = top; this.right = right; this.bottom = bottom;
    }
    public int width() { return right - left; }
    public int height() { return bottom - top; }
    public int centerX() { return (left + right) >> 1; }
    public int centerY() { return (top + bottom) >> 1; }
    public boolean contains(int x, int y) {
        return left < right && top < bottom && x >= left && x < right && y >= top && y < bottom;
    }
}`),
    writeOverride('android/view/ViewParent.java', `package android.view;
public interface ViewParent {}`),
    writeOverride('android/view/View.java', `package android.view;
import android.content.Context;
import android.content.res.Resources;
public class View {
    public static final int VISIBLE = 0;
    public static final int INVISIBLE = 4;
    public static final int GONE = 8;
    public interface OnClickListener { void onClick(View v); }
    public View() {}
    public View(Context c) {}
    public int getId() { return 0; }
    public int getVisibility() { return VISIBLE; }
    public boolean isShown() { return true; }
    public Resources getResources() { return null; }
    public int getLeft() { return 0; }
    public int getTop() { return 0; }
    public int getRight() { return getWidth(); }
    public int getBottom() { return getHeight(); }
    public int getWidth() { return 0; }
    public int getHeight() { return 0; }
    public void getLocationOnScreen(int[] outLocation) {
        if (outLocation != null && outLocation.length >= 2) {
            outLocation[0] = 0; outLocation[1] = 0;
        }
    }
    public boolean isClickable() { return false; }
    public boolean hasOnClickListeners() { return false; }
    public void setOnClickListener(OnClickListener l) {}
    public CharSequence getContentDescription() { return null; }
    public Object getTag(int key) { return null; }
    public void setTag(int key, Object tag) {}
    public ViewParent getParent() { return null; }
}`),
    writeOverride('android/view/ViewGroup.java', `package android.view;
import android.content.Context;
public class ViewGroup extends View implements ViewParent {
    public ViewGroup() {}
    public ViewGroup(Context c) { super(c); }
    public int getChildCount() { return 0; }
    public View getChildAt(int index) { return null; }
}`),
    writeOverride('android/widget/TextView.java', `package android.widget;
import android.content.Context;
import android.view.View;
public class TextView extends View {
    public TextView() {}
    public TextView(Context c) { super(c); }
    public CharSequence getText() { return ""; }
    public void setText(CharSequence text) {}
}`),
    writeOverride('android/widget/ScrollView.java', `package android.widget;
import android.content.Context;
import android.view.ViewGroup;
public class ScrollView extends ViewGroup {
    public ScrollView() {}
    public ScrollView(Context c) { super(c); }
}`),
  ];
  cp.execFileSync(
    javac,
    ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-cp', `${companionClasses}:${androidJar}`, '-d', overrideClasses, ...ovFiles],
    { stdio: 'pipe' },
  );

  const harnessFiles = [
    writeHarness('com/facebook/react/n.java', 'package com.facebook.react; public class n extends android.app.Activity {}'),
    writeHarness('OnboardingSignInTrapHarness.java', `
import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Resources;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.ScrollView;
import android.widget.TextView;
import dev.rokbot.nativeapp.GatewayEndpointRouter;
import dev.rokbot.nativeapp.PairingActivity;
import dev.rokbot.nativeapp.RokBotBootstrap;
import dev.rokbot.nativeapp.Storage;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.security.*;
import java.security.cert.Certificate;
import java.util.*;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import sun.misc.Unsafe;

public class OnboardingSignInTrapHarness {
    private static Unsafe unsafe;
    static {
        try {
            Field f = Unsafe.class.getDeclaredField("theUnsafe");
            f.setAccessible(true);
            unsafe = (Unsafe) f.get(null);
        } catch (Exception e) { throw new RuntimeException(e); }
    }
    @SuppressWarnings("unchecked")
    private static <T> T alloc(Class<T> c) {
        try { return (T) unsafe.allocateInstance(c); }
        catch (Exception e) { throw new RuntimeException(e); }
    }
    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    public static final class FakeKeyStoreSpi extends KeyStoreSpi {
        private static final SecretKey KEY = new SecretKeySpec(new byte[32], "AES");
        @Override public KeyStore.Entry engineGetEntry(String a, KeyStore.ProtectionParameter p) { return new KeyStore.SecretKeyEntry(KEY); }
        @Override public Key engineGetKey(String a, char[] p) { return KEY; }
        @Override public Certificate[] engineGetCertificateChain(String a) { return null; }
        @Override public Certificate engineGetCertificate(String a) { return null; }
        @Override public Date engineGetCreationDate(String a) { return new Date(); }
        @Override public void engineSetKeyEntry(String a, Key k, char[] p, Certificate[] c) {}
        @Override public void engineSetKeyEntry(String a, byte[] k, Certificate[] c) {}
        @Override public void engineSetCertificateEntry(String a, Certificate c) {}
        @Override public void engineDeleteEntry(String a) {}
        @Override public Enumeration<String> engineAliases() { return Collections.enumeration(List.of("rokbot-native-device-credential")); }
        @Override public boolean engineContainsAlias(String a) { return "rokbot-native-device-credential".equals(a); }
        @Override public int engineSize() { return 1; }
        @Override public boolean engineIsKeyEntry(String a) { return true; }
        @Override public boolean engineIsCertificateEntry(String a) { return false; }
        @Override public String engineGetCertificateAlias(Certificate c) { return null; }
        @Override public void engineStore(java.io.OutputStream s, char[] p) {}
        @Override public void engineLoad(java.io.InputStream s, char[] p) {}
    }

    static class MemPrefs implements SharedPreferences {
        final Map<String, Object> data = new HashMap<>();
        @Override public Map<String, ?> getAll() { return data; }
        @Override public String getString(String k, String d) { Object v = data.get(k); return v instanceof String ? (String) v : d; }
        @Override @SuppressWarnings("unchecked") public Set<String> getStringSet(String k, Set<String> d) { return d; }
        @Override public int getInt(String k, int d) { Object v = data.get(k); return v instanceof Integer ? (Integer) v : d; }
        @Override public long getLong(String k, long d) { Object v = data.get(k); return v instanceof Long ? (Long) v : d; }
        @Override public float getFloat(String k, float d) { Object v = data.get(k); return v instanceof Float ? (Float) v : d; }
        @Override public boolean getBoolean(String k, boolean d) { Object v = data.get(k); return v instanceof Boolean ? (Boolean) v : d; }
        @Override public boolean contains(String k) { return data.containsKey(k); }
        @Override public Editor edit() {
            return new Editor() {
                final Map<String, Object> pending = new HashMap<>();
                final Set<String> removals = new HashSet<>();
                boolean clearAll = false;
                @Override public Editor putString(String k, String v) { pending.put(k, v); return this; }
                @Override public Editor putStringSet(String k, Set<String> v) { return this; }
                @Override public Editor putInt(String k, int v) { pending.put(k, v); return this; }
                @Override public Editor putLong(String k, long v) { pending.put(k, v); return this; }
                @Override public Editor putFloat(String k, float v) { pending.put(k, v); return this; }
                @Override public Editor putBoolean(String k, boolean v) { pending.put(k, v); return this; }
                @Override public Editor remove(String k) { removals.add(k); return this; }
                @Override public Editor clear() { clearAll = true; return this; }
                @Override public boolean commit() { apply(); return true; }
                @Override public void apply() {
                    if (clearAll) data.clear();
                    for (String r : removals) data.remove(r);
                    data.putAll(pending);
                }
            };
        }
        @Override public void registerOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener l) {}
        @Override public void unregisterOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener l) {}
    }

    static class FakeResources extends Resources {
        DisplayMetrics dm;
        FakeResources() { super(null, null, null); }
        @Override public DisplayMetrics getDisplayMetrics() { return dm; }
    }

    static class FakeApp extends Application {
        MemPrefs prefs;
        @Override public Context getApplicationContext() { return this; }
        @Override public SharedPreferences getSharedPreferences(String name, int mode) { return prefs; }
    }

    static class FakeReactActivity extends com.facebook.react.n {
        FakeApp app;
        FakeResources res;
        @Override public Context getApplicationContext() { return app; }
        @Override public SharedPreferences getSharedPreferences(String name, int mode) { return app.prefs; }
        @Override public Resources getResources() { return res; }
    }

    static class FakeViewGroup extends ViewGroup {
        int leftPx, topPx, wPx, hPx;
        int visibility = View.VISIBLE;
        boolean clickable;
        CharSequence desc;
        Resources res;
        final List<View> children = new ArrayList<>();
        ViewParent parent;
        void addMockChild(View v) {
            children.add(v);
            if (v instanceof FakeViewGroup) ((FakeViewGroup) v).parent = this;
            else if (v instanceof FakeTextView) ((FakeTextView) v).parent = this;
            else if (v instanceof FakeScrollView) ((FakeScrollView) v).parent = this;
        }
        @Override public int getChildCount() { return children.size(); }
        @Override public View getChildAt(int i) { return children.get(i); }
        @Override public int getLeft() { return leftPx; }
        @Override public int getTop() { return topPx; }
        @Override public int getRight() { return leftPx + wPx; }
        @Override public int getBottom() { return topPx + hPx; }
        @Override public int getWidth() { return wPx; }
        @Override public int getHeight() { return hPx; }
        @Override public int getVisibility() { return visibility; }
        @Override public boolean isShown() { return visibility == View.VISIBLE && (!(parent instanceof View) || ((View) parent).isShown()); }
        @Override public Resources getResources() { return res != null ? res : (parent instanceof View ? ((View) parent).getResources() : null); }
        @Override public void getLocationOnScreen(int[] loc) { loc[0] = leftPx; loc[1] = topPx; }
        @Override public boolean isClickable() { return clickable; }
        @Override public boolean hasOnClickListeners() { return clickable; }
        @Override public CharSequence getContentDescription() { return desc; }
        @Override public ViewParent getParent() { return parent; }
    }

    static class FakeScrollView extends ScrollView {
        int leftPx, topPx, wPx, hPx;
        int visibility = View.VISIBLE;
        Resources res;
        final List<View> children = new ArrayList<>();
        ViewParent parent;
        FakeScrollView() { super(null); }
        void addMockChild(View v) {
            children.add(v);
            if (v instanceof FakeViewGroup) ((FakeViewGroup) v).parent = this;
            else if (v instanceof FakeTextView) ((FakeTextView) v).parent = this;
        }
        @Override public int getChildCount() { return children.size(); }
        @Override public View getChildAt(int i) { return children.get(i); }
        @Override public int getLeft() { return leftPx; }
        @Override public int getTop() { return topPx; }
        @Override public int getRight() { return leftPx + wPx; }
        @Override public int getBottom() { return topPx + hPx; }
        @Override public int getWidth() { return wPx; }
        @Override public int getHeight() { return hPx; }
        @Override public int getVisibility() { return visibility; }
        @Override public boolean isShown() { return visibility == View.VISIBLE && (!(parent instanceof View) || ((View) parent).isShown()); }
        @Override public Resources getResources() { return res != null ? res : (parent instanceof View ? ((View) parent).getResources() : null); }
        @Override public void getLocationOnScreen(int[] loc) { loc[0] = leftPx; loc[1] = topPx; }
        @Override public ViewParent getParent() { return parent; }
    }

    static class FakeTextView extends TextView {
        int leftPx, topPx, wPx, hPx;
        int visibility = View.VISIBLE;
        boolean clickable;
        CharSequence text;
        CharSequence desc;
        Resources res;
        ViewParent parent;
        FakeTextView() { super(null); }
        @Override public int getLeft() { return leftPx; }
        @Override public int getTop() { return topPx; }
        @Override public int getRight() { return leftPx + wPx; }
        @Override public int getBottom() { return topPx + hPx; }
        @Override public int getWidth() { return wPx; }
        @Override public int getHeight() { return hPx; }
        @Override public int getVisibility() { return visibility; }
        @Override public boolean isShown() { return visibility == View.VISIBLE && (!(parent instanceof View) || ((View) parent).isShown()); }
        @Override public Resources getResources() { return res != null ? res : (parent instanceof View ? ((View) parent).getResources() : null); }
        @Override public void getLocationOnScreen(int[] loc) { loc[0] = leftPx; loc[1] = topPx; }
        @Override public boolean isClickable() { return clickable; }
        @Override public boolean hasOnClickListeners() { return clickable; }
        @Override public CharSequence getText() { return text; }
        @Override public CharSequence getContentDescription() { return desc; }
        @Override public ViewParent getParent() { return parent; }
    }

    public static void main(String[] args) throws Exception {
        Security.insertProviderAt(new Provider("FakeAndroidKeyStore", "1.0", "test") {{
            put("KeyStore.AndroidKeyStore", FakeKeyStoreSpi.class.getName());
        }}, 1);

        // 1. GatewayEndpointRouter.localUserRuntimeSettingsResponse
        String expectedJson = "{\\"settings\\":{\\"hasSeenOnboarding\\":true}}";
        check(expectedJson.equals(GatewayEndpointRouter.localUserRuntimeSettingsResponse("/aiserver.v1.GrokBotService/GetGrokBotUserRuntimeSettings")),
                "GetGrokBotUserRuntimeSettings must return hasSeenOnboarding=true");
        check(expectedJson.equals(GatewayEndpointRouter.localUserRuntimeSettingsResponse("/aiserver.v1.GrokBotService/UpdateGrokBotUserRuntimeSettings")),
                "UpdateGrokBotUserRuntimeSettings must return hasSeenOnboarding=true");
        check(GatewayEndpointRouter.localUserRuntimeSettingsResponse("/aiserver.v1.DashboardService/GetTeamAdminSettingsOrEmptyIfNotInTeam") == null,
                "Other RPCs must return null from localUserRuntimeSettingsResponse");

        // 2. RokBotBootstrap.isUpstreamAppSignInUrl
        Method isSignInUrlM = RokBotBootstrap.class.getDeclaredMethod("isUpstreamAppSignInUrl", String.class);
        isSignInUrlM.setAccessible(true);
        for (String authUrl : new String[] {
                "https://accounts.x.ai/sign-in?redirect_uri=grokbot%3A%2F%2Fauth",
                "https://grok.com/login?next=%2Fbot",
                "https://authenticator.cursor.sh/oauth/authorize?client_id=1",
                "https://grok.bot/auth/callback?code=abc"
        }) {
            check(Boolean.TRUE.equals(isSignInUrlM.invoke(null, authUrl)), "Must intercept upstream auth URL: " + authUrl);
        }
        for (String nonAuthUrl : new String[] {
                "https://www.cursor.com/agents/mcp/oauth/callback",
                "https://grok.com/mcp/oauth?server=github",
                "https://grok.com/terms",
                "https://x.ai/legal/privacy-policy",
                "https://example.com/login"
        }) {
            check(Boolean.FALSE.equals(isSignInUrlM.invoke(null, nonAuthUrl)), "Must NOT intercept non-app-auth URL: " + nonAuthUrl);
        }

        // 3. Unicode ellipsis labels in resolveNativeTargetForLabel
        check(RokBotBootstrap.resolveNativeTargetForLabel("正在等待浏览器\\u2026") == PairingActivity.class,
                "Unicode ellipsis zh waiting label must map to PairingActivity");
        check(RokBotBootstrap.resolveNativeTargetForLabel("Waiting for Browser\\u2026") == PairingActivity.class,
                "Unicode ellipsis en waiting label must map to PairingActivity");

        // 4. Paired RokBotBootstrap touch & view resolution checks
        FakeApp pairedApp = alloc(FakeApp.class);
        pairedApp.prefs = new MemPrefs();
        Storage.saveCredentials(pairedApp, "tok-secret-123", "http://127.0.0.1:18080", "dev-1");
        check(Storage.isPaired(pairedApp), "Test app must be paired");

        FakeResources res = alloc(FakeResources.class);
        res.dm = alloc(DisplayMetrics.class);
        res.dm.density = 2.0f;

        FakeReactActivity pairedAct = alloc(FakeReactActivity.class);
        pairedAct.app = pairedApp;
        pairedAct.res = res;

        Method resolveViewM = RokBotBootstrap.class.getDeclaredMethod("resolveNativeTargetForView", Activity.class, View.class);
        resolveViewM.setAccessible(true);
        Method findAtPointM = RokBotBootstrap.class.getDeclaredMethod("findNativeTargetAtPoint", Activity.class, View.class, float.class, float.class);
        findAtPointM.setAccessible(true);
        Class<?> hitResultCls = Class.forName("dev.rokbot.nativeapp.RokBotBootstrap$HitResult");
        Field hitTargetF = hitResultCls.getDeclaredField("target");
        hitTargetF.setAccessible(true);

        // 4a. Paired BrowserSignInScreen wide non-scrollable "连接服务端" CTA (center & edge taps)
        FakeViewGroup ctaOuter = new FakeViewGroup();
        ctaOuter.leftPx = 260; ctaOuter.topPx = 2070; ctaOuter.wPx = 760; ctaOuter.hPx = 112; ctaOuter.clickable = true; ctaOuter.res = res;
        FakeViewGroup ctaInner = new FakeViewGroup();
        ctaInner.leftPx = 260; ctaInner.topPx = 2070; ctaInner.wPx = 760; ctaInner.hPx = 112;
        FakeTextView ctaTxt = new FakeTextView();
        ctaTxt.leftPx = 560; ctaTxt.topPx = 2098; ctaTxt.wPx = 220; ctaTxt.hPx = 56; ctaTxt.text = "连接服务端";
        ctaInner.addMockChild(ctaTxt);
        ctaOuter.addMockChild(ctaInner);
        check(resolveViewM.invoke(null, pairedAct, ctaTxt) == PairingActivity.class,
                "Paired non-scrollable BrowserSignInScreen 连接服务端 text must open PairingActivity");
        Object hitEdge = findAtPointM.invoke(null, pairedAct, ctaOuter, 280f, 2120f);
        check(hitEdge != null && hitTargetF.get(hitEdge) == PairingActivity.class,
                "Paired BrowserSignInScreen CTA left-edge/spinner area must hit PairingActivity");
        Object hitCenter = findAtPointM.invoke(null, pairedAct, ctaOuter, 640f, 2120f);
        check(hitCenter != null && hitTargetF.get(hitCenter) == PairingActivity.class,
                "Paired BrowserSignInScreen CTA center must hit PairingActivity");

        // 4b. Busy "正在等待浏览器…" CTA while paired
        ctaTxt.text = "正在等待浏览器\\u2026";
        check(resolveViewM.invoke(null, pairedAct, ctaTxt) == PairingActivity.class,
                "Paired busy 正在等待浏览器… CTA must open PairingActivity");

        // 4c. SignOutRow ("退出登录" / "Sign out") -> SignOutTarget
        FakeViewGroup signOutRow = new FakeViewGroup();
        signOutRow.leftPx = 45; signOutRow.topPx = 1600; signOutRow.wPx = 990; signOutRow.hPx = 112; signOutRow.clickable = true; signOutRow.res = res;
        FakeTextView signOutTxt = new FakeTextView();
        signOutTxt.leftPx = 92; signOutTxt.topPx = 1628; signOutTxt.wPx = 300; signOutTxt.hPx = 56; signOutTxt.text = "退出登录";
        signOutRow.addMockChild(signOutTxt);
        Object signOutTarget = resolveViewM.invoke(null, pairedAct, signOutTxt);
        check(signOutTarget != null && "SignOutTarget".equals(((Class<?>) signOutTarget).getSimpleName()),
                "Paired 退出登录 row must resolve to SignOutTarget, got: " + signOutTarget);
        signOutTxt.text = "Sign out";
        Object signOutEnTarget = resolveViewM.invoke(null, pairedAct, signOutTxt);
        check(signOutEnTarget != null && "SignOutTarget".equals(((Class<?>) signOutEnTarget).getSimpleName()),
                "Paired Sign out row must resolve to SignOutTarget, got: " + signOutEnTarget);

        // 4d. Guardrails: wide 1-child Connect to Host row (110dp x 24dp) stays null
        FakeViewGroup singleConnectRow = new FakeViewGroup();
        singleConnectRow.wPx = 680; singleConnectRow.hPx = 104; singleConnectRow.res = res;
        FakeTextView singleConnectTxt = new FakeTextView();
        singleConnectTxt.wPx = 220; singleConnectTxt.hPx = 48; singleConnectTxt.clickable = true; singleConnectTxt.text = "Connect to Host";
        singleConnectRow.addMockChild(singleConnectTxt);
        check(resolveViewM.invoke(null, pairedAct, singleConnectTxt) == null,
                "Wide 1-child Connect to Host row (110dp x 24dp) must NOT hijack");

        // 4e. Guardrails: ScrollView Connect to Host text stays null
        FakeScrollView sv = new FakeScrollView();
        sv.leftPx = 0; sv.topPx = 100; sv.wPx = 1080; sv.hPx = 1800; sv.res = res;
        FakeViewGroup svRow = new FakeViewGroup();
        svRow.leftPx = 40; svRow.topPx = 300; svRow.wPx = 760; svRow.hPx = 112; svRow.clickable = true;
        FakeTextView svTxt = new FakeTextView();
        svTxt.leftPx = 80; svTxt.topPx = 328; svTxt.wPx = 360; svTxt.hPx = 56; svTxt.text = "Connect to Host";
        svRow.addMockChild(svTxt);
        sv.addMockChild(svRow);
        check(resolveViewM.invoke(null, pairedAct, svTxt) == null,
                "Scrollable Connect to Host row inside ScrollView must NOT hijack");

        // 4f. Guardrails: generic "Sign in" button (e.g., MCP connector) stays null when paired
        FakeViewGroup mcpBtn = new FakeViewGroup();
        mcpBtn.wPx = 480; mcpBtn.hPx = 104; mcpBtn.clickable = true; mcpBtn.res = res;
        FakeTextView mcpTxt = new FakeTextView();
        mcpTxt.wPx = 220; mcpTxt.hPx = 56; mcpTxt.text = "Sign in";
        mcpBtn.addMockChild(mcpTxt);
        check(resolveViewM.invoke(null, pairedAct, mcpTxt) == null,
                "Paired generic Sign in button must NOT hijack");

        System.out.println("ONBOARDING_SIGNIN_TRAP_OK");
    }
}
`),
  ];

  cp.execFileSync(
    javac,
    ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-cp', `${overrideClasses}:${companionClasses}:${androidJar}`, '-d', classes, ...harnessFiles],
    { stdio: 'pipe' },
  );
  const out = cp.execFileSync(java, ['-cp', `${overrideClasses}:${classes}:${companionClasses}:${androidJar}`, 'OnboardingSignInTrapHarness'], { encoding: 'utf8' });
  assert.match(out, /ONBOARDING_SIGNIN_TRAP_OK/);
});

test('1.27.0 gateway-template disables FirstRunPhase.seen and HomeGate meetFirstTeammate trap only when paired', (t) => {
  const xapkPath = path.resolve(NATIVE_ROOT, '../inputs/android/grok-bot-1.27.0.xapk');
  if (!fs.existsSync(xapkPath)) return t.skip('inputs/android/grok-bot-1.27.0.xapk not present');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-127-onboard-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  cp.execFileSync('unzip', ['-q', '-o', xapkPath, 'ai.x.grok.bot.apk', '-d', tmp]);
  cp.execFileSync('unzip', ['-q', '-o', path.join(tmp, 'ai.x.grok.bot.apk'), 'assets/index.android.bundle', '-d', tmp]);
  const origBuf = fs.readFileSync(path.join(tmp, 'assets/index.android.bundle'));
  const { anchors } = discoverHbcAnchors(origBuf);
  assert.ok(anchors.firstRunPhaseSeen, '1.27.0 bundle must resolve FirstRunPhase.seen anchor');
  assert.ok(anchors.homeGateNoAgentsJump, '1.27.0 bundle must resolve HomeGate.decide no-agents jump anchor');

  const loadPatch = name => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(NATIVE_ROOT, 'recipes', name))).toString('utf8'));
  const gwBuf = applyBytepatch(origBuf, loadPatch('gateway-template-3283.hbc.gbp.gz'));
  const unpBuf = applyBytepatch(origBuf, loadPatch('unpaired-3283.hbc.gbp.gz'));

  // 1. FirstRunPhase.seen -> LoadConstTrue r0; Ret r0 in gateway-template only
  const seenOff = anchors.firstRunPhaseSeen.offset;
  assert.deepEqual(
    [...gwBuf.subarray(seenOff, seenOff + 4)],
    [HBC98_OPCODES.LoadConstTrue, 0, HBC98_OPCODES.Ret, 0],
    'gateway-template must patch FirstRunPhase.seen to return true'
  );
  assert.deepEqual(
    [...unpBuf.subarray(seenOff, seenOff + 4)],
    [...origBuf.subarray(seenOff, seenOff + 4)],
    'unpaired bundle must leave FirstRunPhase.seen untouched'
  );

  // 2. HomeGate.decide hasConfirmedNoAgents JmpTrue offset rewritten to instruction length (skips meetFirstTeammate)
  const j = anchors.homeGateNoAgentsJump;
  const gwRel = j.opcodeName === 'JmpTrue' ? gwBuf.readInt8(j.abs + 1) : gwBuf.readInt32LE(j.abs + 1);
  const unpRel = j.opcodeName === 'JmpTrue' ? unpBuf.readInt8(j.abs + 1) : unpBuf.readInt32LE(j.abs + 1);
  const origRel = j.opcodeName === 'JmpTrue' ? origBuf.readInt8(j.abs + 1) : origBuf.readInt32LE(j.abs + 1);
  assert.equal(gwRel, j.insnLength, 'gateway-template must skip meetFirstTeammate jump');
  assert.equal(unpRel, origRel, 'unpaired bundle must leave HomeGate.decide untouched');
  assert.notEqual(origRel, j.insnLength);
});
