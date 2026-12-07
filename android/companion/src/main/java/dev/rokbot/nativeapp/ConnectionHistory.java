package dev.rokbot.nativeapp;

import android.content.Context;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Saved Host & account connections (Tailcat links and direct server URLs) the user can switch
 * between without pairing again.
 *
 * Each entry keeps its own device credential: the device token, per-account {@code clientDeviceId},
 * and, for Tailcat, the tunnel identity (private key). Sensitive tokens and Tailcat identities are
 * sealed with the Android Keystore AES-GCM key from {@link Storage}. Entries are keyed by
 * host (type + address) and account identity (userId / username / deviceId), so multiple accounts
 * on the same Host coexist cleanly.
 */
final class ConnectionHistory {
    static final String TYPE_TAILCAT = "tailcat";
    static final String TYPE_SERVER = "server";
    static final String PREF_KEY = "connectionHistory.v1";
    static final int MAX_ENTRIES = 20;

    private ConnectionHistory() {}

    static final class Entry {
        String id;
        String type;
        String address;
        String deviceId;
        String userId;
        String username;
        String userDisplayName;
        String userRole;
        String clientDeviceId;
        String name;
        String customName;
        String reportedGatewayUrl;
        long lastUsedAt;
        String tokenHash;
        String sealedToken;
        String sealedIdentity;

        boolean isTailcat() {
            return TYPE_TAILCAT.equals(type);
        }

        String hostKey() {
            return hostKeyOf(type, address);
        }

        String key() {
            return keyOf(type, address, userId, username, deviceId);
        }

        String hostLabel() {
            if (customName != null && !customName.trim().isEmpty()) return customName.trim();
            if (name != null && !name.trim().isEmpty()) return HostProfile.rebrandHostName(name.trim());
            return shortAddress(type, address);
        }

        String roleLabel(Context ctx) {
            if ("member".equalsIgnoreCase(userRole)) return Localize.t(ctx, "普通用户", "Member");
            if ("admin".equalsIgnoreCase(userRole)) return Localize.t(ctx, "管理员", "Admin");
            return "";
        }

        /** Account-first title for saved account switcher lists. */
        String accountTitle() {
            if (customName != null && !customName.trim().isEmpty()) return customName.trim();
            if (userDisplayName != null && !userDisplayName.trim().isEmpty()) return userDisplayName.trim();
            if (username != null && !username.trim().isEmpty()) return "@" + username.trim();
            return hostLabel();
        }

        String accountMetaLine(Context ctx) {
            List<String> parts = new ArrayList<>();
            if (username != null && !username.trim().isEmpty()) {
                parts.add("@" + username.trim());
            }
            String role = roleLabel(ctx);
            if (!role.isEmpty()) parts.add(role);
            String host = (name != null && !name.trim().isEmpty())
                    ? HostProfile.rebrandHostName(name.trim())
                    : shortAddress(type, address);
            if (!host.isEmpty()) parts.add(host);
            if (isTailcat() && (reportedGatewayUrl != null && !reportedGatewayUrl.isEmpty())) {
                parts.add("Tailcat");
            }
            return String.join(" · ", parts);
        }

        /** Renamed label, else the account title, else the Host's hostName / address. */
        String displayName() {
            return accountTitle();
        }

        JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id);
                o.put("type", type);
                o.put("address", address);
                if (deviceId != null) o.put("deviceId", deviceId);
                if (userId != null) o.put("userId", userId);
                if (username != null) o.put("username", username);
                if (userDisplayName != null) o.put("userDisplayName", userDisplayName);
                if (userRole != null) o.put("userRole", userRole);
                if (clientDeviceId != null) o.put("clientDeviceId", clientDeviceId);
                if (name != null) o.put("name", name);
                if (customName != null) o.put("customName", customName);
                if (reportedGatewayUrl != null) o.put("reportedGatewayUrl", reportedGatewayUrl);
                o.put("lastUsedAt", lastUsedAt);
                if (tokenHash != null) o.put("tokenHash", tokenHash);
                if (sealedToken != null) o.put("sealedToken", sealedToken);
                if (sealedIdentity != null) o.put("sealedIdentity", sealedIdentity);
            } catch (Exception ignored) {}
            return o;
        }

        static Entry fromJson(JSONObject o) {
            if (o == null) return null;
            Entry e = new Entry();
            e.id = o.optString("id", "");
            e.type = o.optString("type", "");
            e.address = o.optString("address", "");
            e.deviceId = optNullable(o, "deviceId");
            e.userId = optNullable(o, "userId");
            e.username = optNullable(o, "username");
            e.userDisplayName = optNullable(o, "userDisplayName");
            e.userRole = optNullable(o, "userRole");
            e.clientDeviceId = optNullable(o, "clientDeviceId");
            e.name = optNullable(o, "name");
            e.customName = optNullable(o, "customName");
            e.reportedGatewayUrl = optNullable(o, "reportedGatewayUrl");
            e.lastUsedAt = o.optLong("lastUsedAt", 0L);
            e.tokenHash = optNullable(o, "tokenHash");
            e.sealedToken = optNullable(o, "sealedToken");
            e.sealedIdentity = optNullable(o, "sealedIdentity");
            if (e.id.isEmpty() || e.address.isEmpty()
                    || !(TYPE_TAILCAT.equals(e.type) || TYPE_SERVER.equals(e.type))) {
                return null;
            }
            return e;
        }
    }

    static final class SwitchException extends Exception {
        static final int KIND_INVALID = 1;      // the Host rejected the stored token
        static final int KIND_UNREACHABLE = 2;  // network / tunnel failure
        static final int KIND_LOCKED = 3;       // the sealed credential can no longer be opened
        static final int KIND_MISSING = 4;
        final int kind;

        SwitchException(int kind, String message) {
            super(message);
            this.kind = kind;
        }
    }

    // ---- pure helpers (JVM-tested) ----

    private static String optNullable(JSONObject o, String key) {
        if (!o.has(key) || o.isNull(key)) return null;
        String v = o.optString(key, "");
        return v.isEmpty() ? null : v;
    }

    static String hostKeyOf(String type, String address) {
        String t = type == null ? "" : type;
        String a = address == null ? "" : address.trim();
        if (TYPE_SERVER.equals(t)) {
            while (a.endsWith("/")) a = a.substring(0, a.length() - 1);
            a = a.toLowerCase(Locale.ROOT);
        }
        return t + "|" + a;
    }

    static String keyOf(String type, String address) {
        return hostKeyOf(type, address);
    }

    static String keyOf(String type, String address, String userId, String username, String deviceId) {
        String host = hostKeyOf(type, address);
        if (userId != null && !userId.trim().isEmpty()) return host + "|u:" + userId.trim();
        if (username != null && !username.trim().isEmpty()) return host + "|n:" + username.trim().toLowerCase(Locale.ROOT);
        if (deviceId != null && !deviceId.trim().isEmpty()) return host + "|d:" + deviceId.trim();
        return host;
    }

    static boolean entryMatchesHost(Entry e, String hostKey) {
        if (e == null || hostKey == null || hostKey.isEmpty()) return false;
        if (hostKey.equals(e.hostKey())) return true;
        return e.reportedGatewayUrl != null && !e.reportedGatewayUrl.trim().isEmpty()
                && hostKey.equals(hostKeyOf(TYPE_SERVER, e.reportedGatewayUrl));
    }

    static Entry findMatchingEntry(List<Entry> entries, String type, String address, String userId, String username, String deviceId) {
        if (entries == null || entries.isEmpty()) return null;
        String exactKey = keyOf(type, address, userId, username, deviceId);
        Entry byKey = findByKey(entries, exactKey);
        if (byKey != null) return byKey;

        String host = hostKeyOf(type, address);
        String trimDid = deviceId != null ? deviceId.trim() : "";
        String trimUid = userId != null ? userId.trim() : "";
        String trimUser = username != null ? username.trim().toLowerCase(Locale.ROOT) : "";

        if (!trimDid.isEmpty()) {
            for (Entry e : entries) {
                if (host.equals(e.hostKey()) && trimDid.equals(e.deviceId)) return e;
            }
        }
        if (!trimUid.isEmpty()) {
            for (Entry e : entries) {
                if (host.equals(e.hostKey()) && trimUid.equals(e.userId)) return e;
            }
        }
        if (!trimUser.isEmpty()) {
            for (Entry e : entries) {
                if (host.equals(e.hostKey()) && e.username != null && trimUser.equals(e.username.trim().toLowerCase(Locale.ROOT))) {
                    return e;
                }
            }
        }
        if (trimUid.isEmpty() && trimUser.isEmpty()) {
            for (Entry e : entries) {
                boolean entryUnscoped = (e.userId == null || e.userId.isEmpty())
                        && (e.username == null || e.username.isEmpty())
                        && (e.deviceId == null || e.deviceId.isEmpty() || trimDid.isEmpty());
                if (host.equals(e.hostKey()) && entryUnscoped) return e;
            }
        }
        return null;
    }

    /**
     * Picks a non-colliding clientDeviceId when pairing so logging in as another account on the
     * same Host never triggers Auth.bindClientIdentity cross-user revocation of saved accounts.
     */
    static String chooseClientDeviceId(
            List<Entry> saved,
            String defaultCid,
            String hostKey,
            String username,
            boolean keepPrevious,
            Supplier<String> freshIdGenerator) {
        String trimUser = username != null ? username.trim().toLowerCase(Locale.ROOT) : "";
        if (saved != null && !trimUser.isEmpty()) {
            for (Entry e : saved) {
                if (entryMatchesHost(e, hostKey)
                        && e.username != null && trimUser.equals(e.username.trim().toLowerCase(Locale.ROOT))
                        && e.clientDeviceId != null && !e.clientDeviceId.trim().isEmpty()) {
                    return e.clientDeviceId.trim();
                }
            }
        }
        if ((saved == null || saved.isEmpty()) && !keepPrevious) {
            return defaultCid;
        }
        return freshIdGenerator.get();
    }

    static String chooseClientDeviceIdForPairing(
            Context context, String rawAddress, boolean isTailcat, String username, boolean keepPrevious) {
        List<Entry> saved = load(context);
        String defaultCid = HostApiClient.clientDeviceId(context);
        String canonicalHost = "";
        try {
            if (isTailcat || TailcatManager.looksLikeTailcatInput(rawAddress)) {
                canonicalHost = hostKeyOf(TYPE_TAILCAT, TailcatManager.normalizeLink(context, rawAddress));
            } else {
                canonicalHost = hostKeyOf(TYPE_SERVER, HostApiClient.normalizeServerUrl(rawAddress));
            }
        } catch (Throwable ignored) {
            canonicalHost = hostKeyOf(isTailcat ? TYPE_TAILCAT : TYPE_SERVER, rawAddress);
        }
        return chooseClientDeviceId(saved, defaultCid, canonicalHost, username, keepPrevious,
                HostApiClient::generateAccountClientDeviceId);
    }

    /** "tailcat://connect/tcAbCd…WxYz" or the server URL without a trailing slash. */
    static String shortAddress(String type, String address) {
        if (address == null) return "";
        String a = address.trim();
        if (TYPE_TAILCAT.equals(type)) {
            String prefix = "tailcat://connect/";
            if (a.startsWith(prefix)) {
                String rest = a.substring(prefix.length());
                int q = rest.indexOf('?');
                String node = q >= 0 ? rest.substring(0, q) : rest;
                String port = q >= 0 ? rest.substring(q) : "";
                if (node.length() > 14) node = node.substring(0, 8) + "…" + node.substring(node.length() - 4);
                return "tailcat://" + node + ("?port=8000".equals(port) ? "" : port.replace("?port=", ":"));
            }
            return a;
        }
        while (a.endsWith("/")) a = a.substring(0, a.length() - 1);
        return a;
    }

    static String tokenHash(String token) {
        if (token == null) return null;
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(("rokbot-history|" + token).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 12; i++) sb.append(String.format(Locale.ROOT, "%02x", d[i] & 0xff));
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    static List<Entry> parse(String raw) {
        List<Entry> out = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return out;
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                Entry e = Entry.fromJson(arr.optJSONObject(i));
                if (e != null) out.add(e);
            }
        } catch (Exception ignored) {}
        return out;
    }

    static String serialize(List<Entry> entries) {
        JSONArray arr = new JSONArray();
        for (Entry e : entries) arr.put(e.toJson());
        return arr.toString();
    }

    /** Most recently used first; keeps at most MAX_ENTRIES (never drops the pinned key). */
    static List<Entry> ordered(List<Entry> entries, String keepKey) {
        List<Entry> list = new ArrayList<>(entries);
        Collections.sort(list, (a, b) -> Long.compare(b.lastUsedAt, a.lastUsedAt));
        while (list.size() > MAX_ENTRIES) {
            int drop = list.size() - 1;
            if (keepKey != null && keepKey.equals(list.get(drop).key())) drop--;
            list.remove(drop);
        }
        return list;
    }

    static Entry findByKey(List<Entry> entries, String key) {
        for (Entry e : entries) if (e.key().equals(key)) return e;
        return null;
    }

    static Entry findById(List<Entry> entries, String id) {
        if (id == null) return null;
        for (Entry e : entries) if (id.equals(e.id)) return e;
        return null;
    }

    static boolean isUnauthorized(Throwable t) {
        if (t instanceof HostApiClient.ApiException) {
            int code = ((HostApiClient.ApiException) t).statusCode;
            return code == 401 || code == 403;
        }
        return false;
    }

    // ---- persistence ----

    static synchronized List<Entry> load(Context context) {
        return ordered(parse(Storage.getRawPref(context, PREF_KEY)), currentKey(context));
    }

    private static synchronized void save(Context context, List<Entry> entries) {
        Storage.setRawPref(context, PREF_KEY, serialize(ordered(entries, currentKey(context))));
    }

    /** Type + host + account identity of the active pairing, or null when unpaired. */
    static String currentKey(Context context) {
        if (context == null || !Storage.isPaired(context)) return null;
        boolean tailcat = Storage.isTailcatEnabled(context);
        String type = tailcat ? TYPE_TAILCAT : TYPE_SERVER;
        String addr = tailcat ? Storage.getTailcatLink(context) : Storage.getGatewayUrl(context);
        return keyOf(type, addr, Storage.getAccountUserId(context), Storage.getAccountUsername(context), Storage.getDeviceId(context));
    }

    static String currentHostKey(Context context) {
        if (context == null || !Storage.isPaired(context)) return null;
        boolean tailcat = Storage.isTailcatEnabled(context);
        return tailcat
                ? hostKeyOf(TYPE_TAILCAT, Storage.getTailcatLink(context))
                : hostKeyOf(TYPE_SERVER, Storage.getGatewayUrl(context));
    }

    static boolean isCurrent(Context context, Entry e) {
        String key = currentKey(context);
        if (key == null || e == null) return false;
        if (key.equals(e.key())) return true;
        String hostKey = currentHostKey(context);
        String activeDid = Storage.getDeviceId(context);
        return hostKey != null && hostKey.equals(e.hostKey())
                && activeDid != null && !activeDid.isEmpty() && activeDid.equals(e.deviceId);
    }

    /**
     * Upserts the active pairing (sealed token and Tailcat identity, display name, last used).
     * Cheap when nothing changed: the token is compared by a salted hash, not decrypted.
     * {@code replaceKey}: entry the active pairing used to be stored under (Edit Connection).
     */
    static synchronized Entry recordCurrent(Context context, String replaceKey) {
        if (context == null || !Storage.isPaired(context)) return null;
        String token = Storage.getToken(context);
        if (token == null || token.isEmpty()) return null;
        boolean tailcat = Storage.isTailcatEnabled(context);
        String address = tailcat ? Storage.getTailcatLink(context) : Storage.getGatewayUrl(context);
        if (address == null || address.isEmpty()) return null;
        String type = tailcat ? TYPE_TAILCAT : TYPE_SERVER;
        String deviceId = Storage.getDeviceId(context);
        String userId = Storage.getAccountUserId(context);
        String username = Storage.getAccountUsername(context);
        String key = keyOf(type, address, userId, username, deviceId);

        List<Entry> entries = parse(Storage.getRawPref(context, PREF_KEY));
        Entry e = findMatchingEntry(entries, type, address, userId, username, deviceId);
        if (e == null && replaceKey != null && !replaceKey.equals(key)) {
            e = findByKey(entries, replaceKey);
            if (e == null) {
                // Backward compatibility when replaceKey was host-only or lacked account suffix.
                for (Entry candidate : entries) {
                    if (replaceKey.equals(candidate.hostKey())
                            && (deviceId == null || deviceId.equals(candidate.deviceId))) {
                        e = candidate;
                        break;
                    }
                }
            }
        }
        if (e == null) {
            e = new Entry();
            e.id = UUID.randomUUID().toString();
            entries.add(e);
        }
        e.type = type;
        e.address = address;
        e.deviceId = deviceId;
        if (userId != null && !userId.isEmpty()) e.userId = userId;
        if (username != null && !username.isEmpty()) e.username = username;
        String storedRole = Storage.getAccountRole(context);
        if (storedRole != null && !storedRole.isEmpty()) e.userRole = storedRole;
        String profileDisplay = HostProfile.displayName(context);
        String storedDisplay = Storage.getAccountDisplayName(context);
        if (profileDisplay != null && !profileDisplay.isEmpty()) e.userDisplayName = profileDisplay;
        else if (storedDisplay != null && !storedDisplay.isEmpty()) e.userDisplayName = storedDisplay;
        String cid = Storage.getActiveClientDeviceId(context);
        if (cid != null && !cid.isEmpty()) e.clientDeviceId = cid;
        e.reportedGatewayUrl = Storage.getReportedGatewayUrl(context);
        String host = HostProfile.hostName(context);
        if (host != null && !host.isEmpty()) e.name = host;
        e.lastUsedAt = System.currentTimeMillis();
        String hash = tokenHash(token);
        try {
            if (e.sealedToken == null || hash == null || !hash.equals(e.tokenHash)) {
                e.sealedToken = Storage.sealForHistory(token);
                e.tokenHash = hash;
            }
            if (tailcat) {
                String identity = Storage.getTailcatIdentity(context);
                if (identity != null && !identity.isEmpty()) {
                    String opened = e.sealedIdentity != null ? Storage.openFromHistory(e.sealedIdentity) : null;
                    if (!identity.equals(opened)) e.sealedIdentity = Storage.sealForHistory(identity);
                }
            } else {
                e.sealedIdentity = null;
            }
        } catch (Throwable t) {
            // Keystore unavailable: keep the entry without a credential (switching will ask to re-pair).
            android.util.Log.w("RokBotHistory", "could not seal connection credential", t);
        }
        save(context, entries);
        return e;
    }

    static Entry recordCurrent(Context context) {
        return recordCurrent(context, null);
    }

    /** Called on every launch: devices paired before rokbot.3 get their pairing into the history. */
    static void ensureCurrentRecorded(Context context) {
        if (context == null || !Storage.isPaired(context)) return;
        try {
            boolean tailcat = Storage.isTailcatEnabled(context);
            String type = tailcat ? TYPE_TAILCAT : TYPE_SERVER;
            String addr = tailcat ? Storage.getTailcatLink(context) : Storage.getGatewayUrl(context);
            Entry e = findMatchingEntry(
                    parse(Storage.getRawPref(context, PREF_KEY)),
                    type, addr,
                    Storage.getAccountUserId(context),
                    Storage.getAccountUsername(context),
                    Storage.getDeviceId(context));
            String hash = tokenHash(Storage.getToken(context));
            if (e == null || e.sealedToken == null || hash == null || !hash.equals(e.tokenHash)) {
                recordCurrent(context);
            }
        } catch (Throwable t) {
            android.util.Log.w("RokBotHistory", "history migration failed", t);
        }
    }

    /** HostProfile refreshed: remember the account display name and Host's name for the active entry. */
    static synchronized void noteProfile(Context context, String displayName, String hostName) {
        if (context == null || !Storage.isPaired(context)) return;
        List<Entry> entries = parse(Storage.getRawPref(context, PREF_KEY));
        Entry e = null;
        for (Entry item : entries) {
            if (isCurrent(context, item)) { e = item; break; }
        }
        if (e == null) return;
        boolean changed = false;
        String cleanHost = hostName != null ? hostName.trim() : "";
        String cleanDisp = displayName != null ? displayName.trim() : "";
        if (!cleanHost.isEmpty() && !cleanHost.equals(e.name)) {
            e.name = cleanHost;
            changed = true;
        }
        if (!cleanDisp.isEmpty() && !cleanDisp.equals(e.userDisplayName)) {
            e.userDisplayName = cleanDisp;
            changed = true;
        }
        if (changed) save(context, entries);
    }

    static synchronized void noteHostName(Context context, String hostName) {
        noteProfile(context, null, hostName);
    }

    static synchronized void rename(Context context, String id, String newName) {
        List<Entry> entries = parse(Storage.getRawPref(context, PREF_KEY));
        Entry e = findById(entries, id);
        if (e == null) return;
        String n = newName != null ? newName.trim() : "";
        e.customName = n.isEmpty() ? null : (n.length() > 60 ? n.substring(0, 60) : n);
        save(context, entries);
    }

    /** Removes a saved connection. The active one cannot be removed (use Disconnect & Unpair). */
    static synchronized boolean delete(Context context, String id) {
        List<Entry> entries = parse(Storage.getRawPref(context, PREF_KEY));
        Entry e = findById(entries, id);
        if (e == null || isCurrent(context, e)) return false;
        entries.remove(e);
        save(context, entries);
        return true;
    }

    /** Unpair: the active entry's credential was revoked locally, so forget it too. */
    static synchronized void forgetCurrent(Context context) {
        List<Entry> entries = parse(Storage.getRawPref(context, PREF_KEY));
        Entry e = null;
        for (Entry item : entries) {
            if (isCurrent(context, item)) { e = item; break; }
        }
        if (e != null) {
            entries.remove(e);
            Storage.setRawPref(context, PREF_KEY, serialize(entries));
        }
    }

    // ---- switching (call off the main thread) ----

    static String resolveFallbackServerUrl(Entry target) {
        if (target == null || target.reportedGatewayUrl == null) return null;
        String raw = target.reportedGatewayUrl.trim();
        if (raw.isEmpty()) return null;
        String lower = raw.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) return null;
        try {
            return HostApiClient.normalizeServerUrl(raw);
        } catch (Throwable ignored) {
            while (raw.endsWith("/")) raw = raw.substring(0, raw.length() - 1);
            return raw;
        }
    }

    static Entry switchTo(Context context, String id) throws SwitchException {
        Context app = context.getApplicationContext() != null ? context.getApplicationContext() : context;
        Entry target = findById(load(app), id);
        if (target == null) {
            throw new SwitchException(SwitchException.KIND_MISSING, Localize.t(app, "该账号连接已不存在。", "This account connection no longer exists."));
        }
        if (isCurrent(app, target)) return target;
        String token = target.sealedToken != null ? Storage.openFromHistory(target.sealedToken) : null;
        if (token == null || token.isEmpty()) {
            throw new SwitchException(SwitchException.KIND_LOCKED, Localize.t(app,
                    "无法读取这个账号保存的凭证，请重新登录。",
                    "The saved credential for this account can't be read. Please sign in again."));
        }
        String originalKey = target.key();
        // Keep the latest state of the connection we are leaving.
        recordCurrent(app);

        JSONObject status;
        if (target.isTailcat()) {
            String identity = target.sealedIdentity != null ? Storage.openFromHistory(target.sealedIdentity) : null;
            String fallbackUrl = resolveFallbackServerUrl(target);
            boolean switchedDirectFallback = false;
            TailcatManager.TunnelSession pending = null;
            SwitchException tailcatFailure = null;
            try {
                pending = TailcatManager.get().startPending(app, target.address, identity);
            } catch (RuntimeException e) {
                tailcatFailure = new SwitchException(SwitchException.KIND_UNREACHABLE, e.getMessage() != null ? e.getMessage()
                        : Localize.t(app, "无法建立 Tailcat 隧道。", "Could not start the Tailcat tunnel."));
            }
            if (tailcatFailure == null) {
                try {
                    int tcConnectMs = fallbackUrl != null ? 4000 : 10000;
                    int tcReadMs = fallbackUrl != null ? 6000 : 20000;
                    status = verify(app, pending.localUrl, token, tcConnectMs, tcReadMs);
                    Storage.saveTailcatCredentials(app, token, pending.link, target.deviceId, pending.identityJson, target.reportedGatewayUrl);
                    TailcatManager.get().commitPending(pending);
                } catch (SwitchException se) {
                    TailcatManager.get().dropPending(pending);
                    if (se.kind != SwitchException.KIND_UNREACHABLE || fallbackUrl == null) {
                        throw se;
                    }
                    tailcatFailure = se;
                    status = null;
                }
            } else {
                status = null;
            }
            if (status == null) {
                if (fallbackUrl == null) {
                    throw tailcatFailure;
                }
                status = verify(app, fallbackUrl, token, 10000, 20000);
                Storage.saveCredentials(app, token, fallbackUrl, target.deviceId, fallbackUrl);
                TailcatManager.get().clear();
                switchedDirectFallback = true;
            }
            if (!switchedDirectFallback) {
                // Keep direct recordCurrent(app, originalKey) symmetric below.
            }
        } else {
            status = verify(app, target.address, token, 10000, 20000);
            Storage.saveCredentials(app, token, target.address, target.deviceId, target.reportedGatewayUrl);
            TailcatManager.get().clear();
        }

        String uid = (target.userId != null && !target.userId.isEmpty()) ? target.userId
                : (status != null ? status.optString("userId", "").trim() : "");
        String role = (target.userRole != null && !target.userRole.isEmpty()) ? target.userRole
                : (status != null ? status.optString("role", "").trim() : "");
        Storage.setAccountMeta(app, uid, target.username, target.userDisplayName, role, target.clientDeviceId);

        // Same follow-up as a successful pairing (PairingActivity.attemptPairing).
        HostProfile.clear();
        try {
            RokBotBootstrap.ensurePairedBundleFile(app, true);
        } catch (Throwable ignored) {}
        NotificationService.sync(app, true);
        PushManager.getInstance(app).syncDeviceAsync(RokBotBootstrap.isForeground(), true);
        HostProfile.refresh(app, true);
        AppUpdater.onPairingChanged(app);
        Entry now = recordCurrent(app, originalKey);
        return now != null ? now : target;
    }

    private static JSONObject verify(Context app, String server, String token, int connectTimeoutMs, int readTimeoutMs) throws SwitchException {
        try {
            return HostApiClient.checkStatus(server, token, connectTimeoutMs, readTimeoutMs);
        } catch (Throwable t) {
            if (isUnauthorized(t)) {
                throw new SwitchException(SwitchException.KIND_INVALID, Localize.t(app,
                        "这个账号的设备凭证已失效（Host 可能已移除此设备），请重新登录。",
                        "This account's device credential is no longer valid (the Host may have removed this device). Please sign in again."));
            }
            String msg = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            throw new SwitchException(SwitchException.KIND_UNREACHABLE, Localize.t(app,
                    "无法连接到该 Host：" + msg, "Could not reach this Host: " + msg));
        }
    }

    static String hostOf(String url) {
        try {
            Uri u = Uri.parse(url);
            return u.getHost();
        } catch (Throwable t) {
            return null;
        }
    }
}
