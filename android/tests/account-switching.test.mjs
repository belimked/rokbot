import assert from 'node:assert/strict';
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const NATIVE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(NATIVE_ROOT, 'companion/src/main/java/dev/rokbot/nativeapp');

test('Android multi-account plumbing & UI hooks are present', () => {
  const pushSrc = fs.readFileSync(path.join(SRC_DIR, 'PushManager.java'), 'utf8');
  assert.match(pushSrc, /Storage\.getActiveClientDeviceId\(mContext\)/);

  const speedSrc = fs.readFileSync(path.join(SRC_DIR, 'SpeedTest.java'), 'utf8');
  assert.match(speedSrc, /ConnectionHistory\.hostKeyOf\(/);
  assert.match(speedSrc, /e\.hostKey\(\)/);

  const pairingSrc = fs.readFileSync(path.join(SRC_DIR, 'PairingActivity.java'), 'utf8');
  assert.match(pairingSrc, /"add_account_button"/);
  assert.match(pairingSrc, /startAddAccount\(\)/);
  assert.match(pairingSrc, /chooseClientDeviceIdForPairing/);
  assert.match(pairingSrc, /Storage\.setAccountMeta/);

  const profileSrc = fs.readFileSync(path.join(SRC_DIR, 'ProfileActivity.java'), 'utf8');
  assert.match(profileSrc, /"switch_account_button"/);
  assert.match(profileSrc, /EXTRA_SHOW_SETTINGS/);

  const histSrc = fs.readFileSync(path.join(SRC_DIR, 'ConnectionHistory.java'), 'utf8');
  assert.match(histSrc, /resolveFallbackServerUrl/);
  assert.match(histSrc, /se\.kind != SwitchException\.KIND_UNREACHABLE \|\| fallbackUrl == null/);

  const manifest = JSON.parse(fs.readFileSync(path.join(NATIVE_ROOT, 'recipes/manifest.json'), 'utf8'));
  const dexSha = crypto.createHash('sha256')
    .update(fs.readFileSync(path.join(NATIVE_ROOT, 'bin/classes2.dex')))
    .digest('hex');
  assert.equal(manifest.companionDexSha256, dexSha, 'manifest companionDexSha256 must match compiled classes2.dex');
});

test('JVM ConnectionHistory multi-account keys, legacy migration, and non-revoking clientDeviceId allocation', (t) => {
  const sdkRoot = [process.env.ANDROID_HOME, path.join(os.homedir(), 'Library/Android/sdk'), '/Users/lianqishi/Library/Android/sdk']
    .find(dir => dir && fs.existsSync(path.join(dir, 'platforms/android-36/android.jar')));
  const javac = ['javac', '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/javac']
    .find(bin => { try { return cp.spawnSync(bin, ['-version']).status === 0; } catch { return false; } });
  if (!sdkRoot || !javac) return t.skip('Android SDK (android-36) and a JDK are required');
  const java = javac.endsWith('javac') ? javac.slice(0, -1) : 'java';
  const androidJar = path.join(sdkRoot, 'platforms/android-36/android.jar');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-acct-switch-'));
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

  const companionClasses = path.join(tmp, 'companion-classes');
  const overrideClasses = path.join(tmp, 'override-classes');
  const testClasses = path.join(tmp, 'test-classes');
  fs.mkdirSync(companionClasses);
  fs.mkdirSync(overrideClasses);
  fs.mkdirSync(testClasses);

  const jsonSrcDir = path.join(tmp, 'ov-src/org/json');
  fs.mkdirSync(jsonSrcDir, { recursive: true });
  const orgJsonFiles = [];
  const writeJsonOv = (name, content) => {
    const p = path.join(jsonSrcDir, name);
    fs.writeFileSync(p, content);
    orgJsonFiles.push(p);
  };
  writeJsonOv('JSONObject.java', `package org.json;
import java.util.*;
public class JSONObject {
  public static final Object NULL = new Object() { @Override public String toString() { return "null"; } };
  final Map<String, Object> map;
  public JSONObject() { this.map = new LinkedHashMap<>(); }
  public JSONObject(String json) { this(asMap(Mini.parse(json))); }
  @SuppressWarnings("unchecked") static Map<String, Object> asMap(Object o) {
    if (!(o instanceof Map)) throw new RuntimeException("not an object");
    return (Map<String, Object>) o;
  }
  JSONObject(Map<String, Object> m) { this.map = m; }
  public boolean has(String k) { return map.containsKey(k); }
  public boolean isNull(String k) { Object v = map.get(k); return v == null || v == NULL; }
  public Object opt(String k) { Object v = map.get(k); if (v instanceof Map) return new JSONObject((Map) v); if (v instanceof List) return new JSONArray((List) v); return v; }
  public Object remove(String k) { return map.remove(k); }
  public JSONObject put(String k, Object v) {
    if (v instanceof JSONObject) map.put(k, ((JSONObject) v).map);
    else if (v instanceof JSONArray) map.put(k, ((JSONArray) v).list);
    else map.put(k, v == null ? NULL : v);
    return this;
  }
  public JSONObject put(String k, boolean v) { map.put(k, Boolean.valueOf(v)); return this; }
  public JSONObject put(String k, int v) { map.put(k, Integer.valueOf(v)); return this; }
  public JSONObject put(String k, long v) { map.put(k, Long.valueOf(v)); return this; }
  public JSONObject put(String k, double v) { map.put(k, Double.valueOf(v)); return this; }
  public String getString(String k) { Object v = map.get(k); if (v == null || v == NULL) throw new RuntimeException("missing " + k); return String.valueOf(v); }
  public int getInt(String k) { return optInt(k, 0); }
  public long getLong(String k) { return optLong(k, 0L); }
  public boolean getBoolean(String k) { return optBoolean(k, false); }
  @SuppressWarnings("unchecked") public JSONObject getJSONObject(String k) { Object v = map.get(k); if (!(v instanceof Map)) throw new RuntimeException("not object " + k); return new JSONObject((Map<String, Object>) v); }
  @SuppressWarnings("unchecked") public JSONArray getJSONArray(String k) { Object v = map.get(k); if (!(v instanceof List)) throw new RuntimeException("not array " + k); return new JSONArray((List<Object>) v); }
  public String optString(String k) { return optString(k, ""); }
  public String optString(String k, String d) { Object v = map.get(k); return v == null || v == NULL ? d : String.valueOf(v); }
  public long optLong(String k) { return optLong(k, 0L); }
  public long optLong(String k, long d) { Object v = map.get(k); return v instanceof Number ? ((Number) v).longValue() : d; }
  public int optInt(String k) { return optInt(k, 0); }
  public int optInt(String k, int d) { Object v = map.get(k); return v instanceof Number ? ((Number) v).intValue() : d; }
  public double optDouble(String k) { return optDouble(k, Double.NaN); }
  public double optDouble(String k, double d) { Object v = map.get(k); return v instanceof Number ? ((Number) v).doubleValue() : d; }
  public boolean optBoolean(String k) { return optBoolean(k, false); }
  public boolean optBoolean(String k, boolean d) { Object v = map.get(k); return v instanceof Boolean ? (Boolean) v : d; }
  @SuppressWarnings("unchecked") public JSONObject optJSONObject(String k) { Object v = map.get(k); return v instanceof Map ? new JSONObject((Map<String, Object>) v) : null; }
  @SuppressWarnings("unchecked") public JSONArray optJSONArray(String k) { Object v = map.get(k); return v instanceof List ? new JSONArray((List<Object>) v) : null; }
  public Iterator<String> keys() { return map.keySet().iterator(); }
  public int length() { return map.size(); }
  public JSONArray names() { return map.isEmpty() ? null : new JSONArray(new ArrayList<>(map.keySet())); }
  @Override public String toString() { return Mini.stringify(map); }
}`);
  writeJsonOv('JSONArray.java', `package org.json;
import java.util.*;
public class JSONArray {
  final List<Object> list;
  public JSONArray() { this.list = new ArrayList<>(); }
  public JSONArray(String json) { this(asList(Mini.parse(json))); }
  public JSONArray(Collection<?> c) { this.list = new ArrayList<>(c); }
  @SuppressWarnings("unchecked") static List<Object> asList(Object o) {
    if (!(o instanceof List)) throw new RuntimeException("not an array");
    return (List<Object>) o;
  }
  JSONArray(List<Object> l) { this.list = l; }
  public int length() { return list.size(); }
  public boolean isNull(int i) { Object v = opt(i); return v == null || v == JSONObject.NULL; }
  public Object remove(int i) { return i >= 0 && i < list.size() ? list.remove(i) : null; }
  public JSONArray put(Object v) {
    if (v instanceof JSONObject) list.add(((JSONObject) v).map);
    else if (v instanceof JSONArray) list.add(((JSONArray) v).list);
    else list.add(v == null ? JSONObject.NULL : v);
    return this;
  }
  public JSONArray put(int v) { list.add(Integer.valueOf(v)); return this; }
  public JSONArray put(long v) { list.add(Long.valueOf(v)); return this; }
  public JSONArray put(boolean v) { list.add(Boolean.valueOf(v)); return this; }
  public Object opt(int i) { return i >= 0 && i < list.size() ? list.get(i) : null; }
  public String getString(int i) { Object v = opt(i); if (v == null || v == JSONObject.NULL) throw new RuntimeException("missing " + i); return String.valueOf(v); }
  @SuppressWarnings("unchecked") public JSONObject getJSONObject(int i) { Object v = opt(i); if (!(v instanceof Map)) throw new RuntimeException("not object " + i); return new JSONObject((Map<String, Object>) v); }
  public String optString(int i) { return optString(i, ""); }
  public String optString(int i, String d) { Object v = opt(i); return v == null || v == JSONObject.NULL ? d : String.valueOf(v); }
  public int optInt(int i) { return optInt(i, 0); }
  public int optInt(int i, int d) { Object v = opt(i); return v instanceof Number ? ((Number) v).intValue() : d; }
  public long optLong(int i) { return optLong(i, 0L); }
  public long optLong(int i, long d) { Object v = opt(i); return v instanceof Number ? ((Number) v).longValue() : d; }
  public boolean optBoolean(int i) { return optBoolean(i, false); }
  public boolean optBoolean(int i, boolean d) { Object v = opt(i); return v instanceof Boolean ? (Boolean) v : d; }
  @SuppressWarnings("unchecked") public JSONObject optJSONObject(int i) { Object v = opt(i); return v instanceof Map ? new JSONObject((Map<String, Object>) v) : null; }
  @Override public String toString() { return Mini.stringify(list); }
}`);
  writeJsonOv('Mini.java', `package org.json;
import java.util.*;
final class Mini {
  final String s; int i;
  Mini(String s) { this.s = s; }
  static Object parse(String s) { return new Mini(s).val(); }
  void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
  Object val() {
    ws(); char c = s.charAt(i);
    if (c == '{') { i++; Map<String, Object> m = new LinkedHashMap<>(); ws(); if (s.charAt(i) == '}') { i++; return m; }
      while (true) { ws(); String k = str(); ws(); i++; m.put(k, val()); ws(); if (s.charAt(i++) == '}') return m; } }
    if (c == '[') { i++; List<Object> l = new ArrayList<>(); ws(); if (s.charAt(i) == ']') { i++; return l; }
      while (true) { l.add(val()); ws(); if (s.charAt(i++) == ']') return l; } }
    if (c == '"') return str();
    if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
    if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
    if (s.startsWith("null", i)) { i += 4; return JSONObject.NULL; }
    int start = i; while (i < s.length() && "0123456789.-+eE".indexOf(s.charAt(i)) >= 0) i++;
    String n = s.substring(start, i);
    return n.matches("-?\\\\d+") ? (Object) Long.parseLong(n) : (Object) Double.parseDouble(n);
  }
  String str() {
    i++; StringBuilder b = new StringBuilder();
    while (true) { char c = s.charAt(i++); if (c == '"') return b.toString();
      if (c == '\\\\') { char e = s.charAt(i++); if (e == 'u') { b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; }
        else b.append(e == 'n' ? '\\n' : e == 't' ? '\\t' : e == 'r' ? '\\r' : e); }
      else b.append(c); }
  }
  static String stringify(Object v) {
    if (v == null || v == JSONObject.NULL) return "null";
    if (v instanceof Boolean || v instanceof Number) return v.toString();
    if (v instanceof JSONObject) return v.toString();
    if (v instanceof JSONArray) return v.toString();
    if (v instanceof Map) {
      StringBuilder sb = new StringBuilder("{");
      boolean first = true;
      for (Object entryObj : ((Map<?, ?>) v).entrySet()) {
        Map.Entry<?, ?> e = (Map.Entry<?, ?>) entryObj;
        if (!first) sb.append(',');
        first = false;
        sb.append(quote(String.valueOf(e.getKey()))).append(':').append(stringify(e.getValue()));
      }
      return sb.append('}').toString();
    }
    if (v instanceof List) {
      StringBuilder sb = new StringBuilder("[");
      boolean first = true;
      for (Object item : (List<?>) v) {
        if (!first) sb.append(',');
        first = false;
        sb.append(stringify(item));
      }
      return sb.append(']').toString();
    }
    return quote(String.valueOf(v));
  }
  static String quote(String str) {
    StringBuilder sb = new StringBuilder("\\"");
    for (int k = 0; k < str.length(); k++) {
      char c = str.charAt(k);
      if (c == '\\\\' || c == '"') sb.append('\\\\').append(c);
      else if (c == '\\n') sb.append("\\\\n");
      else if (c == '\\r') sb.append("\\\\r");
      else if (c == '\\t') sb.append("\\\\t");
      else sb.append(c);
    }
    return sb.append('"').toString();
  }
}`);

  cp.execFileSync(
    javac,
    ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-d', overrideClasses, ...orgJsonFiles],
    { stdio: 'pipe' },
  );

  cp.execFileSync(
    javac,
    ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-cp', `${overrideClasses}:${androidJar}`, '-d', companionClasses, ...companionFiles],
    { stdio: 'pipe' },
  );

  const harness = path.join(tmp, 'AccountSwitchingHarness.java');
  fs.writeFileSync(harness, `import java.util.*;

public class AccountSwitchingHarness {
    static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    public static void main(String[] args) throws Exception {
        Class<?> histCls = Class.forName("dev.rokbot.nativeapp.ConnectionHistory");
        Class<?> entryCls = Class.forName("dev.rokbot.nativeapp.ConnectionHistory$Entry");

        var keyOf3 = histCls.getDeclaredMethod("keyOf", String.class, String.class, String.class, String.class, String.class);
        keyOf3.setAccessible(true);
        var hostKeyOf = histCls.getDeclaredMethod("hostKeyOf", String.class, String.class);
        hostKeyOf.setAccessible(true);
        var findMatch = histCls.getDeclaredMethod("findMatchingEntry", List.class, String.class, String.class, String.class, String.class, String.class);
        findMatch.setAccessible(true);
        var chooseCid = histCls.getDeclaredMethod("chooseClientDeviceId", List.class, String.class, String.class, String.class, boolean.class, java.util.function.Supplier.class);
        chooseCid.setAccessible(true);
        var serialize = histCls.getDeclaredMethod("serialize", List.class);
        serialize.setAccessible(true);
        var parse = histCls.getDeclaredMethod("parse", String.class);
        parse.setAccessible(true);
        var accountTitle = entryCls.getDeclaredMethod("accountTitle");
        accountTitle.setAccessible(true);
        var entryCtor = entryCls.getDeclaredConstructor();
        entryCtor.setAccessible(true);
        java.util.function.BiConsumer<Object, Map<String, Object>> fill = (obj, vals) -> {
            for (var en : vals.entrySet()) {
                try {
                    var f = entryCls.getDeclaredField(en.getKey());
                    f.setAccessible(true);
                    f.set(obj, en.getValue());
                } catch (Exception ex) { throw new RuntimeException(ex); }
            }
        };

        // 1. Two accounts on same Host produce distinct keys and survive serialize -> parse
        String kAdmin = (String) keyOf3.invoke(null, "server", "https://prokbot.cosfoc.com/", "default", "admin", "dev-1");
        String kHui = (String) keyOf3.invoke(null, "server", "https://prokbot.cosfoc.com", "u-hui", "huihui", "dev-2");
        check(!kAdmin.equals(kHui), "admin and huihui on same Host must have distinct keys");
        check(hostKeyOf.invoke(null, "server", "https://prokbot.cosfoc.com/")
                .equals(hostKeyOf.invoke(null, "server", "https://prokbot.cosfoc.com")), "hostKeyOf normalizes trailing slash");

        Object e1 = entryCtor.newInstance();
        fill.accept(e1, Map.ofEntries(
                Map.entry("id", "id-1"),
                Map.entry("type", "server"),
                Map.entry("address", "https://prokbot.cosfoc.com"),
                Map.entry("deviceId", "dev-1"),
                Map.entry("userId", "default"),
                Map.entry("username", "admin"),
                Map.entry("userDisplayName", "Admin"),
                Map.entry("userRole", "admin"),
                Map.entry("clientDeviceId", "android-base"),
                Map.entry("name", "RokBot Host"),
                Map.entry("lastUsedAt", 1000L)
        ));

        Object e2 = entryCtor.newInstance();
        fill.accept(e2, Map.ofEntries(
                Map.entry("id", "id-2"),
                Map.entry("type", "server"),
                Map.entry("address", "https://prokbot.cosfoc.com"),
                Map.entry("deviceId", "dev-2"),
                Map.entry("userId", "u-hui"),
                Map.entry("username", "huihui"),
                Map.entry("userDisplayName", "Huihui"),
                Map.entry("userRole", "member"),
                Map.entry("clientDeviceId", "android-acct-2"),
                Map.entry("reportedGatewayUrl", "https://prokbot.cosfoc.com"),
                Map.entry("lastUsedAt", 2000L)
        ));

        List<Object> list = new ArrayList<>();
        list.add(e1);
        list.add(e2);
        String json = (String) serialize.invoke(null, list);
        @SuppressWarnings("unchecked")
        List<Object> parsed = (List<Object>) parse.invoke(null, json);
        check(parsed.size() == 2, "Both accounts on same Host must survive JSON roundtrip");
        check("Admin".equals(accountTitle.invoke(parsed.get(0))), "Admin title preserved");
        check("Huihui".equals(accountTitle.invoke(parsed.get(1))), "Huihui title preserved");

        // 2. Legacy entry without userId/username matches by host + deviceId, NOT different deviceId
        Object legacy = entryCtor.newInstance();
        fill.accept(legacy, Map.of(
                "id", "id-leg",
                "type", "server",
                "address", "https://prokbot.cosfoc.com",
                "deviceId", "dev-1"
        ));
        List<Object> legList = List.of(legacy);
        check(findMatch.invoke(null, legList, "server", "https://prokbot.cosfoc.com", "default", "admin", "dev-1") == legacy,
                "Legacy entry must match active pairing with same deviceId");
        check(findMatch.invoke(null, legList, "server", "https://prokbot.cosfoc.com", "u-hui", "huihui", "dev-2") == null,
                "New user on same Host must NOT match legacy entry");

        // 3. clientDeviceId selection prevents cross-user revocation
        String hostKey = (String) hostKeyOf.invoke(null, "server", "https://prokbot.cosfoc.com");
        java.util.function.Supplier<String> gen = () -> "android-acct-fresh";
        check("android-base".equals(chooseCid.invoke(null, List.of(), "android-base", hostKey, "admin", false, gen)),
                "First login uses default clientDeviceId");
        check("android-acct-fresh".equals(chooseCid.invoke(null, list, "android-base", hostKey, "newuser", true, gen)),
                "Adding another account allocates fresh clientDeviceId");
        check("android-acct-fresh".equals(chooseCid.invoke(null, list, "android-base", hostKey, "", true, gen)),
                "Adding via pairing code with keepPrevious allocates fresh clientDeviceId");
        check("android-acct-2".equals(chooseCid.invoke(null, list, "android-base", hostKey, "HUIHUI", true, gen)),
                "Re-pairing existing saved username reuses its own clientDeviceId case-insensitively");

        // Tailcat entry with matching reportedGatewayUrl also reuses huihui's clientDeviceId when Host URL is entered
        Object tcHui = entryCtor.newInstance();
        fill.accept(tcHui, Map.of(
                "id", "id-tc",
                "type", "tailcat",
                "address", "tailcat://connect/tc123?port=8000",
                "reportedGatewayUrl", "https://prokbot.cosfoc.com",
                "username", "huihui",
                "clientDeviceId", "android-acct-tc"
        ));
        check("android-acct-tc".equals(chooseCid.invoke(null, List.of(tcHui), "android-base", hostKey, "huihui", true, gen)),
                "Tailcat entry matches public Host reportedGatewayUrl when re-pairing");

        // 4. Tailcat fallback server resolution
        var resolveFallback = histCls.getDeclaredMethod("resolveFallbackServerUrl", entryCls);
        resolveFallback.setAccessible(true);
        check("https://prokbot.cosfoc.com".equals(resolveFallback.invoke(null, tcHui)),
                "Tailcat entry with reportedGatewayUrl resolves direct fallback URL");
        check(resolveFallback.invoke(null, legacy) == null,
                "Entry without reportedGatewayUrl returns null fallback");

        System.out.println("ACCOUNT_SWITCHING_OK");
    }
}
`);

  cp.execFileSync(
    javac,
    ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-cp', `${overrideClasses}:${companionClasses}:${androidJar}`, '-d', testClasses, harness],
    { stdio: 'pipe' },
  );
  const out = cp.execFileSync(java, ['-cp', `${overrideClasses}:${testClasses}:${companionClasses}:${androidJar}`, 'AccountSwitchingHarness'], { encoding: 'utf8' });
  assert.match(out, /ACCOUNT_SWITCHING_OK/);
});
