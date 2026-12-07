package dev.rokbot.nativeapp;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Routes RokBot settings deep links (`grokbot://app/v1/settings?id=<anchor>`,
 * `sand://app/v1/settings?id=<anchor>`, `rokbot-local://settings/<anchor>`)
 * to the corresponding native RokBot Activity.
 *
 * Official React Native settings (appearance, theme, language, timezone, notification-sound,
 * auto-review, permissions, data-sharing, import-memory) return {@code null} from
 * {@link #resolveTargetActivity(String)} so the RN router handles them directly.
 */
final class SettingsDeepLinkRouter {
    private static final String TAG = "RokBotSettingsDeepLink";

    private SettingsDeepLinkRouter() {}

    static String parseAnchor(Uri uri) {
        return uri == null ? null : parseAnchor(uri.toString());
    }

    static String parseAnchor(String rawUrl) {
        if (rawUrl == null) return null;
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) return null;
        URI uri;
        try {
            uri = URI.create(trimmed);
        } catch (Throwable ignored) {
            return null;
        }
        String scheme = uri.getScheme();
        if (scheme == null) return null;
        String lowScheme = scheme.toLowerCase(Locale.US);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
        String path = uri.getPath() == null ? "" : uri.getPath();

        if ("grokbot".equals(lowScheme) || "sand".equals(lowScheme)) {
            if (!"app".equals(host) || !"/v1/settings".equals(path)) return null;
            return extractQueryParam(uri.getRawQuery(), "id");
        }
        if ("rokbot-local".equals(lowScheme) || "grokbot-local".equals(lowScheme)) {
            if (!"settings".equals(host)) return null;
            String clean = path.startsWith("/") ? path.substring(1) : path;
            int slash = clean.indexOf('/');
            if (slash >= 0) clean = clean.substring(0, slash);
            String normalized = normalizeAnchor(clean);
            return normalized.isEmpty() ? null : normalized;
        }
        return null;
    }

    private static String extractQueryParam(String rawQuery, String key) {
        if (rawQuery == null || rawQuery.isEmpty()) return null;
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            String k = eq >= 0 ? pair.substring(0, eq) : pair;
            if (!key.equals(k)) continue;
            String rawVal = eq >= 0 ? pair.substring(eq + 1) : "";
            try {
                String decoded = URLDecoder.decode(rawVal, StandardCharsets.UTF_8.name());
                String normalized = normalizeAnchor(decoded);
                return normalized.isEmpty() ? null : normalized;
            } catch (Throwable ignored) {
                String normalized = normalizeAnchor(rawVal);
                return normalized.isEmpty() ? null : normalized;
            }
        }
        return null;
    }

    private static String normalizeAnchor(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.US);
    }

    static Class<?> resolveTargetActivity(String anchor) {
        String key = normalizeAnchor(anchor);
        if (key.isEmpty()) return null;
        switch (key) {
            case "usage":
            case "usage-and-billing":
            case "usage-breakdown":
            case "grok-bot-usage":
            case "personal-usage":
            case "plan":
            case "manage-plan":
            case "my-plan":
            case "usage-limits":
            case "additional-usage":
            case "usage-resets":
            case "on-demand":
            case "billing":
            case "cancel-trial":
            case "unified-plan":
                return UsageActivity.class;
            case "model":
                return ModelsActivity.class;
            case "input-suggestions":
                return SuggestionsSettingsActivity.class;
            case "proactive-interaction":
                return ProactiveSettingsActivity.class;
            case "migrate":
                return MigrateActivity.class;
            case "updates":
            case "update-status":
            case "rokbot-updates":
            case "grok-bot-updates":
            case "update-channel":
            case "automatic-updates":
                return UpdateActivity.class;
            case "about":
            case "rokbot-about":
                return AboutActivity.class;
            case "avatar-style":
                return AvatarStyleActivity.class;
            case "computer":
            case "computers":
            case "remote-desktop":
            case "your-computer":
            case "manage-devices":
            case "computer-use":
            case "bot-computer":
            case "update-computer":
            case "reset-computer":
            case "local-execution":
            case "egress":
                return ComputersActivity.class;
            case "notifications":
                return PushSettingsActivity.class;
            case "connection":
                return PairingActivity.class;
            case "account":
                return ProfileActivity.class;
            default:
                return null;
        }
    }

    static boolean tryOpen(Context from, Uri uri) {
        return uri != null && tryOpen(from, uri.toString());
    }

    static boolean tryOpen(Context from, String rawUrl) {
        if (from == null || rawUrl == null) return false;
        String anchor = parseAnchor(rawUrl);
        if (anchor == null) return false;
        Class<?> target = resolveTargetActivity(anchor);
        if (target == null) return false;
        Class<?> dest = (Storage.isPaired(from) || target == AboutActivity.class) ? target : PairingActivity.class;
        Intent intent = new Intent(from, dest);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (!(from instanceof Activity)) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }
        if (dest == PairingActivity.class) {
            intent.putExtra(PairingActivity.EXTRA_FROM_RN_MODAL, true);
        }
        try {
            from.startActivity(intent);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "Failed to open settings target " + dest.getSimpleName() + " for anchor=" + anchor, t);
            return false;
        }
    }
}
