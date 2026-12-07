package dev.rokbot.nativeapp;

import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Native overlay helpers for React Native voice calls and saved voice-call receipts:
 *   1) In-place Host voice/speed settings card rendered over React Native's {@code voice-call-settings}
 *      panel (backed by GET /local/voice/options, PUT /local/voice/preference, and per-Bot Storage).
 *   2) In-place Host voice/speed card rendered over React Native's Bot Edit screen ("语音通话" /
 *      "Voice Calls") replacing the upstream Carina/Liora voice/speed/language card cleanly.
 *   3) Click-to-replay pill buttons beside visible voice-call transcript bubbles backed by
 *      POST /local/voice/replay + MediaPlayer WAV playback.
 */
final class VoiceCallOverlay {
    private static final String TAG = "RokBotVoiceOverlay";
    private static final String SETTINGS_CARD_TAG = "rokbot_voice_settings_card";
    private static final String EDIT_VOICE_CARD_TAG = "rokbot_edit_voice_card";
    private static final String DROPDOWN_LAYER_TAG = "rokbot_voice_dropdown_layer";
    private static final String REPLAY_LAYER_TAG = "rokbot_voice_replay_layer";
    private static final long ACTIVE_CALL_WINDOW_MS = 30L * 60L * 1000L;
    private static final Pattern TIME_ONLY_RE = Pattern.compile("^\\d{1,2}:\\d{2}$");
    private static final Pattern RECEIPT_HEADER_RE = Pattern.compile(
            "^(?:语音聊天|Voice\\s*(?:call|chat))(?:\\s*[·•·]\\s*\\d{1,2}:\\d{2})?$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern SPEED_LABEL_RE = Pattern.compile("^\\d+(?:\\.\\d+)?x$", Pattern.CASE_INSENSITIVE);

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final WeakHashMap<View, Boolean> HOOKED_DECORS = new WeakHashMap<>();
    private static final WeakHashMap<View, Boolean> HIDDEN_SETTINGS_CHILDREN = new WeakHashMap<>();
    private static final WeakHashMap<View, Boolean> HIDDEN_EDIT_VOICE_CHILDREN = new WeakHashMap<>();

    private static int sReactTestIdRes = -1;
    private static boolean sReactTestIdResolved = false;

    private static WeakReference<Activity> sActivity = new WeakReference<>(null);
    private static boolean sResumed = false;
    private static boolean sScanScheduled = false;
    private static long sLastDrawScheduleMs = 0L;
    private static volatile boolean sCallScreenVisible = false;
    private static volatile String sCurrentAgentId = "";
    private static volatile String sCallAgentId = "";
    private static volatile long sLastVoiceMintMs = 0L;

    // Shared Host voice options cache
    private static boolean sOptionsLoading = false;
    private static boolean sOptionsLoaded = false;
    private static JSONObject sCachedOptions = null;
    private static String sOptionsError = null;

    // In-call Host voice card state
    private static boolean sSettingsOpen = false;
    private static String sSettingsAgentId = "";
    private static String sLastSettingsLayoutSig = "";
    private static WeakReference<ViewGroup> sHiddenSettingsTarget = new WeakReference<>(null);
    private static WeakReference<ViewGroup> sHiddenSettingsSibling = new WeakReference<>(null);
    private static WeakReference<TextView> sInCallVoiceValueRef = new WeakReference<>(null);
    private static WeakReference<TextView> sInCallSpeedValueRef = new WeakReference<>(null);

    // Bot Edit screen Host voice card state
    private static boolean sEditVoiceOpen = false;
    private static String sEditVoiceAgentId = "";
    private static String sLastEditVoiceLayoutSig = "";
    private static WeakReference<ViewGroup> sHiddenEditVoiceTarget = new WeakReference<>(null);
    private static WeakReference<TextView> sEditVoiceValueRef = new WeakReference<>(null);
    private static WeakReference<TextView> sEditSpeedValueRef = new WeakReference<>(null);

    // Floating dropdown state (shared by Bot Edit and In-Call cards)
    private static String sDropdownKind = ""; // "voice" | "speed" | ""
    private static String sDropdownAgentId = "";
    private static boolean sDropdownInCall = false;
    private static final Rect sDropdownCardRect = new Rect();
    private static final Rect sDropdownAnchorRect = new Rect();
    private static WeakReference<LinearLayout> sDropdownListRef = new WeakReference<>(null);
    private static WeakReference<ProgressBar> sDropdownSpinnerRef = new WeakReference<>(null);
    private static WeakReference<TextView> sDropdownHintRef = new WeakReference<>(null);
    private static final List<Map<String, Object>> sDropdownRowRefs = new ArrayList<>();

    // Audio replay state
    private static MediaPlayer sMediaPlayer = null;
    private static File sActiveWavFile = null;
    private static String sLoadingKey = "";
    private static String sPlayingKey = "";
    private static String sErrorKey = "";
    private static String sLastReplaySig = "";

    private static final Runnable SCAN = new Runnable() {
        @Override
        public void run() {
            sScanScheduled = false;
            if (!sResumed) return;
            Activity act = sActivity.get();
            if (act == null || act.isFinishing() || act.isDestroyed() || act.getWindow() == null) return;
            if (!Storage.isPaired(act)) {
                hideAll(act.getWindow().getDecorView());
                return;
            }
            try {
                scanAndRender(act, act.getWindow().getDecorView());
            } catch (Throwable t) {
                Log.w(TAG, "scan failed: " + t.getClass().getSimpleName());
            }
        }
    };

    private VoiceCallOverlay() {}

    static void onReactResumed(Activity activity) {
        if (activity == null || activity.getWindow() == null) return;
        sActivity = new WeakReference<>(activity);
        sResumed = true;
        View decor = activity.getWindow().getDecorView();
        if (decor != null && !HOOKED_DECORS.containsKey(decor)) {
            HOOKED_DECORS.put(decor, Boolean.TRUE);
            ViewTreeObserver vto = decor.getViewTreeObserver();
            vto.addOnGlobalLayoutListener(() -> scheduleScan(40L));
            vto.addOnScrollChangedListener(() -> scheduleScan(40L));
            vto.addOnDrawListener(() -> {
                if (!sResumed || sScanScheduled) return;
                long now = SystemClock.uptimeMillis();
                if (now - sLastDrawScheduleMs >= 100L) {
                    sLastDrawScheduleMs = now;
                    scheduleScan(80L);
                }
            });
        }
        scheduleScan(140L);
    }

    static boolean isCallScreenActive() {
        return sCallScreenVisible;
    }

    static void onReactPaused(Activity activity) {
        sResumed = false;
        sCallScreenVisible = false;
        MAIN.removeCallbacks(SCAN);
        sScanScheduled = false;
        stopPlayback(false);
        if (activity != null && activity.getWindow() != null) {
            hideAll(activity.getWindow().getDecorView());
        }
    }

    static void onGatewayRequest(String path, String agentId) {
        if (agentId == null || agentId.trim().isEmpty()) return;
        String clean = agentId.trim();
        if ("/api/openAgentWindowed".equals(path)
                || "/api/sendPrompt".equals(path)
                || "/api/markAgentViewed".equals(path)) {
            sCurrentAgentId = clean;
            scheduleScan(100L);
        }
    }

    static void onVoiceCallMinted(Context context, String agentId) {
        sLastVoiceMintMs = SystemClock.uptimeMillis();
        if (agentId != null && !agentId.trim().isEmpty()) {
            sCallAgentId = agentId.trim();
        }
        if (sResumed) {
            scheduleScan(180L);
            MAIN.postDelayed(() -> scheduleScan(0L), 900L);
        }
    }

    private static String activeAgentId() {
        if (sCurrentAgentId != null && !sCurrentAgentId.isEmpty()) return sCurrentAgentId;
        if (sCallAgentId != null && !sCallAgentId.isEmpty()) return sCallAgentId;
        String id = RokBotBootstrap.getLastAgentId();
        if (id == null || id.isEmpty()) id = RokBotBootstrap.getViewingAgentId();
        return id != null ? id : "";
    }

    private static String testIdOf(Context ctx, View v) {
        if (ctx == null || v == null) return "";
        if (!sReactTestIdResolved) {
            sReactTestIdResolved = true;
            try {
                sReactTestIdRes = ctx.getResources().getIdentifier("react_test_id", "id", ctx.getPackageName());
            } catch (Throwable ignored) {}
        }
        if (sReactTestIdRes > 0) {
            Object tag = v.getTag(sReactTestIdRes);
            if (tag instanceof String) return (String) tag;
        }
        Object viewTag = v.getTag();
        return viewTag instanceof String ? (String) viewTag : "";
    }

    private static void scheduleScan(long delayMs) {
        if (!sResumed) return;
        if (delayMs <= 0L) {
            MAIN.removeCallbacks(SCAN);
            sScanScheduled = true;
            MAIN.post(SCAN);
            return;
        }
        if (sScanScheduled) return;
        sScanScheduled = true;
        MAIN.postDelayed(SCAN, delayMs);
    }

    private static void hideAll(View decor) {
        if (sCallScreenVisible) {
            sCallScreenVisible = false;
            TaskProgressOverlay.onVoiceCallScreenChanged();
        }
        dismissDropdown(decor);
        resetSettingsState(decor);
        resetEditVoiceState(decor);
        sLastReplaySig = "";
        if (decor instanceof ViewGroup) {
            View layer = decor.findViewWithTag(REPLAY_LAYER_TAG);
            if (layer instanceof ViewGroup) ((ViewGroup) layer).removeAllViews();
        }
    }

    private static void resetSettingsState(View decor) {
        sSettingsOpen = false;
        sSettingsAgentId = "";
        sLastSettingsLayoutSig = "";
        sInCallVoiceValueRef = new WeakReference<>(null);
        sInCallSpeedValueRef = new WeakReference<>(null);
        ViewGroup prevTarget = sHiddenSettingsTarget.get();
        sHiddenSettingsTarget = new WeakReference<>(null);
        if (prevTarget != null) {
            try { prevTarget.setAlpha(1f); } catch (Throwable ignored) {}
        }
        ViewGroup prevSib = sHiddenSettingsSibling.get();
        sHiddenSettingsSibling = new WeakReference<>(null);
        if (prevSib != null) {
            try { prevSib.setAlpha(1f); } catch (Throwable ignored) {}
        }
        if (sDropdownInCall) dismissDropdown(decor);
        if (!sEditVoiceOpen) {
            sOptionsLoading = false;
            sOptionsLoaded = false;
            sCachedOptions = null;
            sOptionsError = null;
        }
        restoreHiddenChildren(HIDDEN_SETTINGS_CHILDREN);
        if (decor instanceof ViewGroup) {
            View card = decor.findViewWithTag(SETTINGS_CARD_TAG);
            if (card != null) card.setVisibility(View.GONE);
        }
    }

    private static void resetEditVoiceState(View decor) {
        sEditVoiceOpen = false;
        sEditVoiceAgentId = "";
        sLastEditVoiceLayoutSig = "";
        sEditVoiceValueRef = new WeakReference<>(null);
        sEditSpeedValueRef = new WeakReference<>(null);
        ViewGroup prevTarget = sHiddenEditVoiceTarget.get();
        sHiddenEditVoiceTarget = new WeakReference<>(null);
        if (prevTarget != null) {
            try { prevTarget.setAlpha(1f); } catch (Throwable ignored) {}
        }
        if (!sDropdownInCall) dismissDropdown(decor);
        if (!sSettingsOpen) {
            sOptionsLoading = false;
            sOptionsLoaded = false;
            sCachedOptions = null;
            sOptionsError = null;
        }
        restoreHiddenChildren(HIDDEN_EDIT_VOICE_CHILDREN);
        if (decor instanceof ViewGroup) {
            View card = decor.findViewWithTag(EDIT_VOICE_CARD_TAG);
            if (card != null) card.setVisibility(View.GONE);
        }
    }

    private static void dismissDropdown(View decor) {
        sDropdownKind = "";
        sDropdownAgentId = "";
        sDropdownListRef = new WeakReference<>(null);
        sDropdownSpinnerRef = new WeakReference<>(null);
        sDropdownHintRef = new WeakReference<>(null);
        sDropdownRowRefs.clear();
        if (decor instanceof ViewGroup) {
            View layer = decor.findViewWithTag(DROPDOWN_LAYER_TAG);
            if (layer instanceof ViewGroup) {
                ((ViewGroup) layer).removeAllViews();
                layer.setVisibility(View.GONE);
            }
        }
    }

    private static void restoreHiddenChildren(WeakHashMap<View, Boolean> hiddenMap) {
        if (hiddenMap.isEmpty()) return;
        for (View v : new ArrayList<>(hiddenMap.keySet())) {
            if (v != null) {
                try {
                    if (v.getVisibility() == View.INVISIBLE) v.setVisibility(View.VISIBLE);
                } catch (Throwable ignored) {}
            }
        }
        hiddenMap.clear();
    }

    private static final class TurnCandidate {
        final String key;
        final String text;
        final String speaker;
        final int left;
        final int top;
        final int right;
        final int bottom;
        final int containerLeft;
        final int containerRight;

        TurnCandidate(String key, String text, String speaker, int left, int top, int right, int bottom, int cLeft, int cRight) {
            this.key = key;
            this.text = text;
            this.speaker = speaker;
            this.left = left;
            this.top = top;
            this.right = right;
            this.bottom = bottom;
            this.containerLeft = cLeft;
            this.containerRight = cRight;
        }
    }

    private static final class ScanState {
        boolean hasComposer = false;
        boolean hasSearchBar = false;
        boolean hasHomeSection = false;
        boolean hasSettingsSheet = false;
        int profileHits = 0;
        boolean hasEditBotSave = false;
        int editBotHits = 0;
        int editVoiceHeaderBottom = -1;
        ViewGroup trackedEditVoiceCard = null;
        final List<View> voiceSettingsSlots = new ArrayList<>();
        TextView editVoiceLabel = null;
        TextView editSpeedLabel = null;
        TextView editLangLabel = null;
        boolean hasVoiceReceipt = false;
        boolean hasFullCallChrome = false;
        boolean hasCallStatusText = false;
        boolean hasCenteredCallTimer = false;
        boolean hasBottomCallLeft = false;
        boolean hasBottomCallRight = false;
        int toolbarTop = -1;
        ViewGroup settingsPanel = null;
        final Rect settingsRect = new Rect();
        final List<ViewGroup> transcriptContainers = new ArrayList<>();
        final List<View> turnViews = new ArrayList<>();
        final List<TextView> receiptHeaders = new ArrayList<>();
        final List<TextView> textNodes = new ArrayList<>();
    }

    private static void scanAndRender(Activity act, View decor) {
        if (!(decor instanceof ViewGroup)) return;
        ViewGroup decorGroup = (ViewGroup) decor;

        int screenW = act.getResources().getDisplayMetrics().widthPixels;
        int screenH = act.getResources().getDisplayMetrics().heightPixels;
        int topInset = topInsetPx(decor, act);
        int bottomInset = bottomInsetPx(decor, act);
        int headerMinY = Math.max(0, topInset - UiChrome.dp(act, 4));
        int headerMaxY = topInset + UiChrome.dp(act, 68);

        ScanState st = new ScanState();
        walkTree(act, decorGroup, st, screenW, screenH, headerMinY, headerMaxY, 0);

        boolean recentMint = sLastVoiceMintMs > 0L && (SystemClock.uptimeMillis() - sLastVoiceMintMs) < ACTIVE_CALL_WINDOW_MS;
        String agentId = activeAgentId();
        boolean hasActiveAgent = !agentId.isEmpty();
        boolean isHomeScreen = !st.hasComposer && (st.hasSearchBar || st.hasHomeSection);
        boolean isBotProfile = !st.hasSettingsSheet && st.profileHits >= 2;
        boolean isCallScreen = !isHomeScreen && !isBotProfile && !st.hasSettingsSheet && !st.hasComposer
                && (st.hasFullCallChrome || st.hasCallStatusText || st.hasCenteredCallTimer
                || (recentMint && st.hasBottomCallLeft && st.hasBottomCallRight));

        boolean prevCall = sCallScreenVisible;
        sCallScreenVisible = isCallScreen;
        if (prevCall != isCallScreen) {
            TaskProgressOverlay.onVoiceCallScreenChanged();
        }

        boolean showSettings = hasActiveAgent && st.settingsPanel != null && st.settingsRect.width() > 0 && st.settingsRect.height() > 0;
        renderSettingsCard(act, decorGroup, st, agentId, showSettings, screenW, screenH, headerMaxY, bottomInset);

        boolean canShowEditVoice = hasActiveAgent && !showSettings && !isHomeScreen && !isCallScreen
                && !st.hasSettingsSheet && !st.hasComposer && (st.hasEditBotSave || st.editBotHits >= 2);
        Rect editVoiceRect = new Rect();
        ViewGroup editVoiceCard = canShowEditVoice
                ? findEditVoiceCard(act, st, editVoiceRect, screenW, screenH, headerMaxY)
                : null;
        renderEditVoiceCard(act, decorGroup, editVoiceCard, editVoiceRect, agentId);

        boolean allowReplay = hasActiveAgent && !isHomeScreen && !isCallScreen && !isBotProfile
                && !canShowEditVoice
                && (st.hasVoiceReceipt || !st.transcriptContainers.isEmpty() || !st.turnViews.isEmpty());
        if (Log.isLoggable(TAG, Log.DEBUG)
                && (st.hasVoiceReceipt || !st.transcriptContainers.isEmpty() || !st.turnViews.isEmpty())) {
            Log.d(TAG, "scan allowReplay=" + allowReplay + " agent=" + activeAgentId()
                    + " home=" + isHomeScreen + " call=" + isCallScreen + " composer=" + st.hasComposer
                    + " receipt=" + st.hasVoiceReceipt + " headers=" + st.receiptHeaders.size()
                    + " turns=" + st.turnViews.size() + " texts=" + st.textNodes.size());
        }
        renderReplayButtons(act, decorGroup, st, allowReplay, screenW, screenH, headerMaxY, bottomInset);
    }

    private static void walkTree(
            Activity act, View v, ScanState st,
            int screenW, int screenH, int headerMinY, int headerMaxY, int depth) {
        boolean isTrackedTarget = v != null && (v == sHiddenSettingsTarget.get()
                || v == sHiddenSettingsSibling.get() || v == sHiddenEditVoiceTarget.get());
        if (v == null || depth > 40 || v.getVisibility() != View.VISIBLE || (!isTrackedTarget && v.getAlpha() <= 0.05f)) return;
        Object tag = v.getTag();
        if (SETTINGS_CARD_TAG.equals(tag) || EDIT_VOICE_CARD_TAG.equals(tag)
                || DROPDOWN_LAYER_TAG.equals(tag) || REPLAY_LAYER_TAG.equals(tag)) return;

        int w = v.getWidth();
        int h = v.getHeight();
        if (w <= 0 || h <= 0) return;

        int[] loc = new int[2];
        v.getLocationOnScreen(loc);
        int left = loc[0];
        int top = loc[1];
        int right = left + w;
        int bottom = top + h;
        if (right <= 0 || left >= screenW || bottom <= 0 || top >= screenH) return;
        Rect visibleRect = new Rect();
        if (!v.getGlobalVisibleRect(visibleRect) || !visibleRect.intersect(0, 0, screenW, screenH)) return;

        String testId = testIdOf(act, v);
        if ("voice-call-settings".equals(testId) && v instanceof ViewGroup) {
            st.settingsPanel = (ViewGroup) v;
            st.settingsRect.set(left, top, right, bottom);
            return;
        }
        ViewGroup trackedEdit = sHiddenEditVoiceTarget.get();
        if (trackedEdit != null && v == trackedEdit) {
            st.trackedEditVoiceCard = trackedEdit;
            return;
        }
        if ("edit-bot-save".equals(testId) || "voice-call-voice-save".equals(testId)) {
            st.hasEditBotSave = true;
        }
        if ("voice-settings-row-slot".equals(testId)) {
            st.voiceSettingsSlots.add(v);
        }
        if ("voice-call-island".equals(testId)) {
            return;
        }
        if ("voice-call-head".equals(testId)) {
            st.hasFullCallChrome = true;
        } else if ("voice-call-toolbar".equals(testId)) {
            st.hasFullCallChrome = true;
            if (st.toolbarTop < 0 || top < st.toolbarTop) st.toolbarTop = top;
        } else if ("voice-call-transcript".equals(testId) && v instanceof ViewGroup) {
            st.transcriptContainers.add((ViewGroup) v);
        } else if ("voice-call-turn".equals(testId)) {
            st.turnViews.add(v);
        } else if ("voice-call-receipt-pill".equals(testId)) {
            st.hasVoiceReceipt = true;
        }

        if (v instanceof EditText) {
            CharSequence hintCs = ((EditText) v).getHint();
            CharSequence txtCs = ((EditText) v).getText();
            String combined = ((hintCs != null ? hintCs.toString() : "") + " " + (txtCs != null ? txtCs.toString() : "")).trim().toLowerCase(Locale.US);
            if (combined.contains("搜索") || combined.contains("search")) {
                st.hasSearchBar = true;
            } else if (top > screenH * 0.45f) {
                st.hasComposer = true;
            }
        }

        if (v.isClickable() && w >= UiChrome.dp(act, 24) && h >= UiChrome.dp(act, 24)) {
            if (top >= screenH * 0.76f && w <= UiChrome.dp(act, 76) && h <= UiChrome.dp(act, 76)) {
                int cx = (left + right) / 2;
                if (cx < screenW * 0.42f) st.hasBottomCallLeft = true;
                else if (cx > screenW * 0.58f) st.hasBottomCallRight = true;
            }
        }

        if (v instanceof TextView && !(v instanceof EditText)) {
            CharSequence cs = ((TextView) v).getText();
            String text = cs != null ? cs.toString().trim() : "";
            if (!text.isEmpty()) {
                if ("Model Settings".equalsIgnoreCase(text) || "模型设置".equals(text)
                        || "Connection & Diagnostics".equalsIgnoreCase(text) || "连接与诊断".equals(text)) {
                    st.hasSettingsSheet = true;
                }
                if ("Library".equalsIgnoreCase(text) || "资料库".equals(text)
                        || "Routines".equalsIgnoreCase(text) || "例行任务".equals(text)
                        || "Instructions".equalsIgnoreCase(text) || "指令".equals(text)
                        || "Computer".equalsIgnoreCase(text) || "电脑".equals(text)) {
                    st.profileHits++;
                }
                if ("名称".equals(text) || "Name".equalsIgnoreCase(text)
                        || "外观".equals(text) || "Appearance".equalsIgnoreCase(text)
                        || "头像".equals(text) || "Avatar".equalsIgnoreCase(text)
                        || "语音通话".equals(text) || "Voice Calls".equalsIgnoreCase(text)
                        || "Voice Call".equalsIgnoreCase(text)) {
                    st.editBotHits++;
                }
                if (("语音通话".equals(text) || "Voice Calls".equalsIgnoreCase(text) || "Voice Call".equalsIgnoreCase(text))
                        && left < screenW * 0.45f) {
                    if (st.editVoiceHeaderBottom < 0 || bottom > st.editVoiceHeaderBottom) {
                        st.editVoiceHeaderBottom = bottom;
                    }
                }
                if (("语音".equals(text) || "Voice".equalsIgnoreCase(text)) && left < screenW * 0.45f) {
                    st.editVoiceLabel = (TextView) v;
                } else if (("速度".equals(text) || "Speed".equalsIgnoreCase(text)) && left < screenW * 0.45f) {
                    st.editSpeedLabel = (TextView) v;
                } else if (("语言".equals(text) || "Language".equalsIgnoreCase(text)) && left < screenW * 0.45f) {
                    st.editLangLabel = (TextView) v;
                }
                if (("搜索".equals(text) || "Search".equalsIgnoreCase(text)) && top > screenH * 0.65f) {
                    st.hasSearchBar = true;
                }
                if (("进行中".equals(text) || "已读".equals(text)) && left < screenW * 0.45f
                        && top > headerMaxY && top < screenH * 0.85f) {
                    st.hasHomeSection = true;
                }
                if (TIME_ONLY_RE.matcher(text).matches() && top > headerMaxY && bottom <= screenH * 0.50f) {
                    int cx = (left + right) / 2;
                    if (cx >= screenW * 0.30f && cx <= screenW * 0.70f) {
                        st.hasCenteredCallTimer = true;
                    }
                }
                if (RECEIPT_HEADER_RE.matcher(text).matches()) {
                    st.hasVoiceReceipt = true;
                    st.receiptHeaders.add((TextView) v);
                }
                if (isCallStatusLabel(text)) {
                    st.hasCallStatusText = true;
                }
                if (bottom > 0 && top < screenH && h < Math.round(screenH * 0.55f)) {
                    st.textNodes.add((TextView) v);
                }
            }
        }

        if (v instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) v;
            String clsName = vg.getClass().getSimpleName();
            boolean isScreenStack = clsName.contains("ScreenStack") || clsName.contains("ScreenContainer");
            int count = vg.getChildCount();
            for (int i = count - 1; i >= 0; i--) {
                View child = vg.getChildAt(i);
                boolean isTrackedChild = child != null && (child == sHiddenSettingsTarget.get()
                        || child == sHiddenSettingsSibling.get() || child == sHiddenEditVoiceTarget.get());
                if (child == null || child.getVisibility() != View.VISIBLE || (!isTrackedChild && child.getAlpha() <= 0.05f)) continue;
                int cw = child.getWidth();
                int ch = child.getHeight();
                if (cw <= 0 || ch <= 0) continue;
                int[] cLoc = new int[2];
                child.getLocationOnScreen(cLoc);
                int cLeft = cLoc[0];
                int cTop = cLoc[1];
                int cRight = cLeft + cw;
                int cBottom = cTop + ch;
                if (cRight <= 0 || cLeft >= screenW || cBottom <= 0 || cTop >= screenH) continue;
                walkTree(act, child, st, screenW, screenH, headerMinY, headerMaxY, depth + 1);
                boolean coversScreen = cw >= screenW * 0.85f && ch >= screenH * 0.72f
                        && cLeft <= screenW * 0.15f && cRight >= screenW * 0.85f && cTop <= screenH * 0.20f;
                boolean activeFullScreenContent = st.hasFullCallChrome
                        || st.hasCenteredCallTimer
                        || st.hasCallStatusText
                        || (!st.hasComposer && (st.hasVoiceReceipt || !st.transcriptContainers.isEmpty() || !st.turnViews.isEmpty()));
                if (isScreenStack
                        || (coversScreen && activeFullScreenContent)
                        || isOccludingFullScreenChild(child, cw, ch, cLeft, cTop, cRight, screenW, screenH)) {
                    break;
                }
            }
        }
    }

    private static boolean isOccludingFullScreenChild(
            View child, int cw, int ch, int cLeft, int cTop, int cRight, int screenW, int screenH) {
        Object tag = child.getTag();
        if (SETTINGS_CARD_TAG.equals(tag) || EDIT_VOICE_CARD_TAG.equals(tag)
                || DROPDOWN_LAYER_TAG.equals(tag) || REPLAY_LAYER_TAG.equals(tag)) return false;
        if (cw < screenW * 0.85f || ch < screenH * 0.72f) return false;
        if (cLeft > screenW * 0.15f || cRight < screenW * 0.85f || cTop > screenH * 0.20f) return false;
        if (child.getAlpha() < 0.90f) return false;
        if (child.getClass().getSimpleName().contains("Screen")) return true;
        if (child.isOpaque()) return true;
        Drawable bg = child.getBackground();
        if (bg instanceof ColorDrawable) {
            return ((ColorDrawable) bg).getAlpha() >= 220;
        }
        return bg != null && bg.getOpacity() == PixelFormat.OPAQUE && bg.getAlpha() >= 220;
    }

    private static boolean isCallStatusLabel(String text) {
        return "通话中".equals(text) || "正在聆听".equals(text) || "正在连接".equals(text)
                || "挂断".equals(text) || "免提".equals(text) || "静音".equals(text)
                || "Voice call".equalsIgnoreCase(text) || "In call".equalsIgnoreCase(text)
                || "Listening".equalsIgnoreCase(text) || "Connecting".equalsIgnoreCase(text)
                || "Connecting...".equalsIgnoreCase(text) || "End call".equalsIgnoreCase(text);
    }

    private static void renderSettingsCard(
            Activity act, ViewGroup decorGroup, ScanState st, String agentId,
            boolean show, int screenW, int screenH, int headerMaxY, int bottomInset) {
        if (!show) {
            if (sSettingsOpen) {
                resetSettingsState(decorGroup);
            } else {
                View existing = decorGroup.findViewWithTag(SETTINGS_CARD_TAG);
                if (existing != null && existing.getVisibility() != View.GONE) {
                    existing.setVisibility(View.GONE);
                }
            }
            return;
        }

        // Hide React Native's upstream 3-row card visually. In RN Android 1.27.0, testID
        // "voice-call-settings" sits on a childless placeholder sibling right alongside the
        // actual rounded 3-row card ViewGroup; hide both so Language | Auto and the 3rd-row stub vanish.
        ViewGroup panel = st.settingsPanel;
        sHiddenSettingsTarget = new WeakReference<>(panel);
        if (panel.getAlpha() > 0.01f) panel.setAlpha(0f);
        for (int i = 0; i < panel.getChildCount(); i++) {
            View child = panel.getChildAt(i);
            if (child != null && child.getVisibility() == View.VISIBLE) {
                child.setVisibility(View.INVISIBLE);
                HIDDEN_SETTINGS_CHILDREN.put(child, Boolean.TRUE);
            }
        }

        Rect sibRect = new Rect();
        ViewGroup actualCard = findInCallSettingsCardSibling(act, panel, st.settingsRect, screenW, sibRect);
        if (actualCard != null) {
            sHiddenSettingsSibling = new WeakReference<>(actualCard);
            if (actualCard.getAlpha() > 0.01f) actualCard.setAlpha(0f);
            for (int i = 0; i < actualCard.getChildCount(); i++) {
                View child = actualCard.getChildAt(i);
                if (child != null && child.getVisibility() == View.VISIBLE) {
                    child.setVisibility(View.INVISIBLE);
                    HIDDEN_SETTINGS_CHILDREN.put(child, Boolean.TRUE);
                }
            }
        }

        boolean agentChanged = agentId != null && !agentId.equals(sSettingsAgentId);
        boolean newlyOpened = !sSettingsOpen || agentChanged;
        sSettingsOpen = true;
        sSettingsAgentId = agentId != null ? agentId : "";

        int horizontalPad = UiChrome.dp(act, 16);
        Rect anchorRect = (actualCard != null && sibRect.width() > 0) ? sibRect : st.settingsRect;
        int minLeft = UiChrome.dp(act, 12);
        int leftPx = anchorRect.left >= minLeft && anchorRect.width() >= Math.round(screenW * 0.65f)
                ? anchorRect.left
                : horizontalPad;
        int cardW = anchorRect.left >= minLeft && anchorRect.width() >= Math.round(screenW * 0.65f)
                ? Math.min(anchorRect.width(), screenW - 2 * leftPx)
                : (screenW - 2 * horizontalPad);
        cardW = Math.max(UiChrome.dp(act, 260), Math.min(cardW, screenW - leftPx));

        int toolbarCeiling = st.toolbarTop > headerMaxY
                ? st.toolbarTop - UiChrome.dp(act, 12)
                : (screenH - bottomInset - UiChrome.dp(act, 96));
        int topPx = Math.max(headerMaxY + UiChrome.dp(act, 4), anchorRect.top);
        topPx = Math.min(topPx, Math.max(headerMaxY + UiChrome.dp(act, 4), toolbarCeiling - UiChrome.dp(act, 120)));

        LinearLayout card = getOrCreateOverlayCard(act, decorGroup, SETTINGS_CARD_TAG);
        if (newlyOpened) {
            populateNativeVoiceCard(act, card, decorGroup, sSettingsAgentId, true);
            fetchHostVoiceOptions(act);
        }

        String layoutSig = leftPx + ":" + topPx + ":" + cardW + ":" + sSettingsAgentId;
        if (!layoutSig.equals(sLastSettingsLayoutSig) || card.getVisibility() != View.VISIBLE) {
            sLastSettingsLayoutSig = layoutSig;
            UiChrome.Palette p = UiChrome.palette(act);
            int bg = p.dark ? 0xFF1C1C1E : 0xFFF4F4F5;
            card.setBackground(UiChrome.roundRect(bg, UiChrome.dp(act, 18), 0, 0));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(cardW, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.leftMargin = leftPx;
            lp.topMargin = topPx;
            card.setLayoutParams(lp);
            card.setElevation(0f);
            card.setVisibility(View.VISIBLE);
            card.bringToFront();
        }
        keepDropdownOnTop(decorGroup);
    }

    private static ViewGroup findInCallSettingsCardSibling(
            Activity act, ViewGroup settingsPanel, Rect panelRect, int screenW, Rect outRect) {
        ViewParent parent = settingsPanel != null ? settingsPanel.getParent() : null;
        if (!(parent instanceof ViewGroup)) return null;
        ViewGroup vg = (ViewGroup) parent;
        int minW = Math.round(screenW * 0.70f);
        int maxW = Math.round(screenW * 0.98f);
        int minH = UiChrome.dp(act, 90);
        int maxH = UiChrome.dp(act, 260);
        for (int i = 0; i < vg.getChildCount(); i++) {
            View sib = vg.getChildAt(i);
            if (!(sib instanceof ViewGroup) || sib == settingsPanel || sib.getVisibility() != View.VISIBLE) continue;
            ViewGroup sibGroup = (ViewGroup) sib;
            if (sibGroup.getChildCount() < 2) continue;
            int w = sibGroup.getWidth();
            int h = sibGroup.getHeight();
            if (w < minW || w > maxW || h < minH || h > maxH) continue;
            int[] loc = new int[2];
            sibGroup.getLocationOnScreen(loc);
            int top = loc[1];
            int bottom = top + h;
            if (bottom > panelRect.top && top < panelRect.bottom) {
                outRect.set(loc[0], top, loc[0] + w, bottom);
                return sibGroup;
            }
        }
        return null;
    }

    private static LinearLayout getOrCreateOverlayCard(Activity act, ViewGroup decorGroup, String cardTag) {
        View existing = decorGroup.findViewWithTag(cardTag);
        if (existing instanceof LinearLayout) {
            return (LinearLayout) existing;
        }
        if (existing != null) decorGroup.removeView(existing);
        LinearLayout card = new LinearLayout(act);
        card.setTag(cardTag);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setClickable(true);
        card.setFocusable(true);
        decorGroup.addView(card);
        return card;
    }

    private static void keepDropdownOnTop(ViewGroup decorGroup) {
        View layer = decorGroup.findViewWithTag(DROPDOWN_LAYER_TAG);
        if (layer != null && layer.getVisibility() == View.VISIBLE) {
            layer.bringToFront();
        }
    }

    private static void populateNativeVoiceCard(
            Activity act, LinearLayout card, ViewGroup decorGroup, String agentId, boolean isInCall) {
        card.removeAllViews();
        UiChrome.Palette p = UiChrome.palette(act);
        int hPadLeft = UiChrome.dp(act, 18);
        int hPadRight = UiChrome.dp(act, 16);
        int dividerColor = p.dark ? 0xFF2C2C2E : (isInCall ? 0xFFE5E5E7 : 0xFFEAEAEA);
        int valueColor = p.dark ? 0xFF8E8E93 : 0xFF8E8E93;
        int chevronColor = p.dark ? 0xFF8E8E93 : 0xFFAEAEB2;

        // Row 1: Voice
        LinearLayout voiceRow = new LinearLayout(act);
        voiceRow.setOrientation(LinearLayout.HORIZONTAL);
        voiceRow.setGravity(Gravity.CENTER_VERTICAL);
        voiceRow.setMinimumHeight(UiChrome.dp(act, 54));
        voiceRow.setPadding(hPadLeft, UiChrome.dp(act, 14), hPadRight, UiChrome.dp(act, 14));
        voiceRow.setClickable(true);

        TextView voiceTitle = new TextView(act);
        voiceTitle.setText(Localize.t(act, "语音", "Voice"));
        voiceTitle.setTextColor(p.textPrimary);
        voiceTitle.setTextSize(16);
        voiceRow.addView(voiceTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView voiceVal = new TextView(act);
        voiceVal.setTextColor(valueColor);
        voiceVal.setTextSize(16);
        voiceVal.setSingleLine(true);
        voiceVal.setEllipsize(TextUtils.TruncateAt.END);
        voiceVal.setGravity(Gravity.END);
        voiceVal.setMaxWidth(Math.round(act.getResources().getDisplayMetrics().widthPixels * 0.48f));
        voiceRow.addView(voiceVal);

        UpDownChevronView voiceChevron = new UpDownChevronView(act, chevronColor);
        LinearLayout.LayoutParams vchLp = new LinearLayout.LayoutParams(UiChrome.dp(act, 12), UiChrome.dp(act, 16));
        vchLp.leftMargin = UiChrome.dp(act, 6);
        voiceRow.addView(voiceChevron, vchLp);

        if (isInCall) sInCallVoiceValueRef = new WeakReference<>(voiceVal);
        else sEditVoiceValueRef = new WeakReference<>(voiceVal);

        voiceRow.setOnClickListener(v -> showFloatingDropdown(act, decorGroup, card, v, "voice", agentId, isInCall));
        card.addView(voiceRow);

        // Inset 1px divider
        View div = new View(act);
        div.setBackgroundColor(dividerColor);
        LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1);
        dlp.leftMargin = hPadLeft;
        dlp.rightMargin = hPadLeft;
        card.addView(div, dlp);

        // Row 2: Speed
        LinearLayout speedRow = new LinearLayout(act);
        speedRow.setOrientation(LinearLayout.HORIZONTAL);
        speedRow.setGravity(Gravity.CENTER_VERTICAL);
        speedRow.setMinimumHeight(UiChrome.dp(act, 54));
        speedRow.setPadding(hPadLeft, UiChrome.dp(act, 14), hPadRight, UiChrome.dp(act, 14));
        speedRow.setClickable(true);

        TextView speedTitle = new TextView(act);
        speedTitle.setText(Localize.t(act, "速度", "Speed"));
        speedTitle.setTextColor(p.textPrimary);
        speedTitle.setTextSize(16);
        speedRow.addView(speedTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView speedVal = new TextView(act);
        speedVal.setTextColor(valueColor);
        speedVal.setTextSize(16);
        speedVal.setSingleLine(true);
        speedRow.addView(speedVal);

        UpDownChevronView speedChevron = new UpDownChevronView(act, chevronColor);
        LinearLayout.LayoutParams schLp = new LinearLayout.LayoutParams(UiChrome.dp(act, 12), UiChrome.dp(act, 16));
        schLp.leftMargin = UiChrome.dp(act, 6);
        speedRow.addView(speedChevron, schLp);

        if (isInCall) sInCallSpeedValueRef = new WeakReference<>(speedVal);
        else sEditSpeedValueRef = new WeakReference<>(speedVal);

        speedRow.setOnClickListener(v -> showFloatingDropdown(act, decorGroup, card, v, "speed", agentId, isInCall));
        card.addView(speedRow);

        refreshCardLabels(act, agentId, isInCall);
    }

    private static void refreshCardLabels(Activity act, String agentId, boolean isInCall) {
        String id = Storage.getVoicePreferenceId(act, agentId);
        float speed = Storage.getVoicePreferenceSpeed(act, agentId);
        TextView voiceVal = (isInCall ? sInCallVoiceValueRef : sEditVoiceValueRef).get();
        if (voiceVal != null) {
            voiceVal.setText(resolveVoiceDisplayName(act, id, sCachedOptions));
        }
        TextView speedVal = (isInCall ? sInCallSpeedValueRef : sEditSpeedValueRef).get();
        if (speedVal != null) {
            speedVal.setText(formatSpeedShort(speed));
        }
    }

    private static void refreshAllOpenCardLabels(Activity act) {
        if (sSettingsOpen) refreshCardLabels(act, sSettingsAgentId, true);
        if (sEditVoiceOpen) refreshCardLabels(act, sEditVoiceAgentId, false);
    }

    private static void showFloatingDropdown(
            Activity act, ViewGroup decorGroup, View card, View anchorRow,
            String kind, String agentId, boolean isInCall) {
        int[] cardLoc = new int[2];
        card.getLocationOnScreen(cardLoc);
        int[] rowLoc = new int[2];
        anchorRow.getLocationOnScreen(rowLoc);
        sDropdownCardRect.set(cardLoc[0], cardLoc[1], cardLoc[0] + card.getWidth(), cardLoc[1] + card.getHeight());
        sDropdownAnchorRect.set(rowLoc[0], rowLoc[1], rowLoc[0] + anchorRow.getWidth(), rowLoc[1] + anchorRow.getHeight());
        sDropdownKind = kind;
        sDropdownAgentId = agentId != null ? agentId : "";
        sDropdownInCall = isInCall;

        if ("voice".equals(kind) && !sOptionsLoaded && !sOptionsLoading) {
            fetchHostVoiceOptions(act);
        }

        FrameLayout layer;
        View existing = decorGroup.findViewWithTag(DROPDOWN_LAYER_TAG);
        if (existing instanceof FrameLayout) {
            layer = (FrameLayout) existing;
            layer.removeAllViews();
        } else {
            if (existing != null) decorGroup.removeView(existing);
            layer = new FrameLayout(act);
            layer.setTag(DROPDOWN_LAYER_TAG);
            decorGroup.addView(layer, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        layer.setClickable(true);
        layer.setOnClickListener(v -> dismissDropdown(decorGroup));

        UiChrome.Palette p = UiChrome.palette(act);
        int screenW = act.getResources().getDisplayMetrics().widthPixels;
        int screenH = act.getResources().getDisplayMetrics().heightPixels;
        int headerMaxY = topInsetPx(decorGroup, act) + UiChrome.dp(act, 68);
        int bottomInset = bottomInsetPx(decorGroup, act);

        int menuW = Math.min(UiChrome.dp(act, 256), Math.round(screenW * 0.68f));
        int maxMenuH = Math.min(UiChrome.dp(act, 420), Math.round(screenH * 0.48f));
        int leftPx = Math.max(UiChrome.dp(act, 16), Math.min(sDropdownCardRect.left, screenW - menuW - UiChrome.dp(act, 16)));

        LinearLayout menu = new LinearLayout(act);
        menu.setOrientation(LinearLayout.VERTICAL);
        menu.setClickable(true);
        menu.setPadding(0, UiChrome.dp(act, 8), 0, UiChrome.dp(act, 8));
        int menuBg = p.dark ? 0xFF2C2C2E : 0xFFFFFFFF;
        int menuBorder = p.dark ? 0x22FFFFFF : 0x12000000;
        menu.setBackground(UiChrome.roundRect(menuBg, UiChrome.dp(act, 22), menuBorder, 1));
        menu.setElevation(UiChrome.dp(act, 14));

        ProgressBar spinner = new ProgressBar(act);
        LinearLayout.LayoutParams spinLp = new LinearLayout.LayoutParams(UiChrome.dp(act, 20), UiChrome.dp(act, 20));
        spinLp.gravity = Gravity.CENTER_HORIZONTAL;
        spinLp.topMargin = UiChrome.dp(act, 6);
        spinLp.bottomMargin = UiChrome.dp(act, 6);
        spinner.setVisibility(("voice".equals(kind) && !sOptionsLoaded && sOptionsLoading) ? View.VISIBLE : View.GONE);
        menu.addView(spinner, spinLp);
        sDropdownSpinnerRef = new WeakReference<>(spinner);

        TextView hint = new TextView(act);
        hint.setTextColor(p.textSecondary);
        hint.setTextSize(13);
        hint.setPadding(UiChrome.dp(act, 24), UiChrome.dp(act, 8), UiChrome.dp(act, 20), UiChrome.dp(act, 8));
        hint.setVisibility(View.GONE);
        hint.setOnClickListener(v -> {
            if ("voice".equals(sDropdownKind) && !sOptionsLoading && sOptionsError != null) {
                sOptionsError = null;
                sOptionsLoaded = false;
                spinner.setVisibility(View.VISIBLE);
                hint.setVisibility(View.GONE);
                fetchHostVoiceOptions(act);
            }
        });
        menu.addView(hint);
        sDropdownHintRef = new WeakReference<>(hint);

        ScrollView scroll = new ScrollView(act);
        LinearLayout list = new LinearLayout(act);
        list.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(list);
        sDropdownListRef = new WeakReference<>(list);

        menu.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if ("voice".equals(kind)) {
            populateVoiceDropdownRows(act, decorGroup, p, list, sCachedOptions, sOptionsError, hint, sDropdownAgentId);
        } else {
            populateSpeedDropdownRows(act, decorGroup, p, list, sDropdownAgentId);
        }

        menu.measure(
                View.MeasureSpec.makeMeasureSpec(menuW, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(maxMenuH, View.MeasureSpec.AT_MOST));
        int actualMenuH = Math.min(maxMenuH, menu.getMeasuredHeight());
        if (menu.getMeasuredHeight() > maxMenuH) {
            ViewGroup.LayoutParams slp = scroll.getLayoutParams();
            slp.height = maxMenuH - UiChrome.dp(act, 20);
            scroll.setLayoutParams(slp);
        }

        int topPx = sDropdownAnchorRect.bottom + UiChrome.dp(act, 4);
        int maxTop = screenH - bottomInset - actualMenuH - UiChrome.dp(act, 16);
        if (topPx > maxTop) {
            topPx = Math.max(headerMaxY + UiChrome.dp(act, 8), maxTop);
        }

        FrameLayout.LayoutParams mlp = new FrameLayout.LayoutParams(menuW, ViewGroup.LayoutParams.WRAP_CONTENT);
        mlp.gravity = Gravity.TOP | Gravity.START;
        mlp.leftMargin = leftPx;
        mlp.topMargin = topPx;

        layer.addView(menu, mlp);
        layer.setVisibility(View.VISIBLE);
        layer.bringToFront();
    }

    private static void fetchHostVoiceOptions(Activity act) {
        if (sOptionsLoading || sOptionsLoaded) return;
        sOptionsLoading = true;
        final Context appCtx = act.getApplicationContext();
        IO.execute(() -> {
            JSONObject opts = null;
            String err = null;
            try {
                opts = HostApiClient.getVoiceOptions(appCtx);
            } catch (Throwable t) {
                err = t.getMessage();
            }
            final JSONObject fOpts = opts;
            final String fErr = err;
            MAIN.post(() -> {
                sOptionsLoading = false;
                if (!sSettingsOpen && !sEditVoiceOpen) return;
                sOptionsLoaded = (fErr == null);
                sCachedOptions = fOpts;
                sOptionsError = fErr;
                refreshAllOpenCardLabels(act);

                ProgressBar sp = sDropdownSpinnerRef.get();
                if (sp != null) sp.setVisibility(View.GONE);
                LinearLayout list = sDropdownListRef.get();
                TextView hint = sDropdownHintRef.get();
                if ("voice".equals(sDropdownKind) && list != null && hint != null) {
                    View decor = act.getWindow() != null ? act.getWindow().getDecorView() : null;
                    if (decor instanceof ViewGroup) {
                        populateVoiceDropdownRows(act, (ViewGroup) decor, UiChrome.palette(act), list, fOpts, fErr, hint, sDropdownAgentId);
                    }
                }
            });
        });
    }

    private static void populateVoiceDropdownRows(
            Activity act, ViewGroup decorGroup, UiChrome.Palette p, LinearLayout container,
            JSONObject opts, String err, TextView hint, String agentId) {
        container.removeAllViews();
        sDropdownRowRefs.clear();

        List<String[]> items = new ArrayList<>();
        boolean allowAuto = opts == null || opts.optBoolean("automatic", true);
        if (allowAuto) {
            items.add(new String[] { "", Localize.t(act, "自动", "Automatic") });
        }

        JSONArray voices = opts != null ? opts.optJSONArray("voices") : null;
        if (voices != null) {
            for (int i = 0; i < voices.length(); i++) {
                JSONObject v = voices.optJSONObject(i);
                if (v == null) continue;
                String id = v.optString("id", "").trim();
                String name = v.optString("name", id).trim();
                if (!id.isEmpty()) {
                    items.add(new String[] { id, name });
                }
            }
        }

        if (err != null && !err.trim().isEmpty()) {
            hint.setText(Localize.t(act, "加载音色失败，点击重试", "Load failed, tap to retry"));
            hint.setTextColor(p.danger);
            hint.setVisibility(View.VISIBLE);
        } else if (opts != null && (voices == null || voices.length() == 0)) {
            hint.setText(Localize.t(act, "Host 暂未配置额外音色", "No custom Host voices"));
            hint.setTextColor(p.textSecondary);
            hint.setVisibility(View.VISIBLE);
        } else {
            hint.setVisibility(View.GONE);
        }

        String selectedId = Storage.getVoicePreferenceId(act, agentId);
        for (String[] item : items) {
            final String id = item[0];
            final String label = item[1];
            addDropdownOptionRow(act, p, container, id, label, selectedId.equals(id), v -> {
                applyVoicePreference(act, agentId, id, Storage.getVoicePreferenceSpeed(act, agentId));
                dismissDropdown(decorGroup);
            });
        }
    }

    private static void populateSpeedDropdownRows(
            Activity act, ViewGroup decorGroup, UiChrome.Palette p, LinearLayout container, String agentId) {
        container.removeAllViews();
        sDropdownRowRefs.clear();
        float curSpeed = Storage.getVoicePreferenceSpeed(act, agentId);
        String voiceId = Storage.getVoicePreferenceId(act, agentId);
        float[] speeds = new float[] { 0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f };
        for (float spd : speeds) {
            String label = formatSpeedShort(spd);
            boolean active = Math.abs(spd - curSpeed) < 0.025f;
            addDropdownOptionRow(act, p, container, label, label, active, v -> {
                applyVoicePreference(act, agentId, voiceId, spd);
                dismissDropdown(decorGroup);
            });
        }
    }

    private static void addDropdownOptionRow(
            Activity act, UiChrome.Palette p, LinearLayout container,
            String key, String label, boolean active, View.OnClickListener onClick) {
        LinearLayout row = new LinearLayout(act);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setClickable(true);
        row.setMinimumHeight(UiChrome.dp(act, 48));
        row.setPadding(UiChrome.dp(act, 24), UiChrome.dp(act, 12), UiChrome.dp(act, 20), UiChrome.dp(act, 12));
        if (active) {
            row.setBackgroundColor(p.dark ? 0x14FFFFFF : 0x08000000);
        }

        TextView titleView = new TextView(act);
        titleView.setText(label);
        titleView.setTextSize(16);
        titleView.setTextColor(p.textPrimary);
        titleView.setTypeface(null, active ? Typeface.BOLD : Typeface.NORMAL);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        row.addView(titleView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView checkView = new TextView(act);
        checkView.setText("✓");
        checkView.setTextSize(15);
        checkView.setTextColor(p.textPrimary);
        checkView.setVisibility(active ? View.VISIBLE : View.INVISIBLE);
        row.addView(checkView);

        Map<String, Object> ref = new HashMap<>();
        ref.put("id", key);
        ref.put("row", row);
        sDropdownRowRefs.add(ref);
        row.setOnClickListener(onClick);
        container.addView(row, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    private static String formatSpeedShort(float speed) {
        return String.format(Locale.US, "%.2fx", speed).replaceAll("\\.?0+x$", "x");
    }

    private static String resolveVoiceDisplayName(Context ctx, String voiceId, JSONObject opts) {
        if (voiceId == null || voiceId.trim().isEmpty()) {
            return Localize.t(ctx, "自动", "Automatic");
        }
        String cleanId = voiceId.trim();
        JSONArray voices = opts != null ? opts.optJSONArray("voices") : null;
        if (voices != null) {
            for (int i = 0; i < voices.length(); i++) {
                JSONObject v = voices.optJSONObject(i);
                if (v == null) continue;
                if (cleanId.equals(v.optString("id", "").trim())) {
                    String name = v.optString("name", "").trim();
                    if (!name.isEmpty()) return name;
                }
            }
        }
        return cleanId;
    }

    private static ViewGroup findEditVoiceCard(
            Activity act, ScanState st, Rect outRect, int screenW, int screenH, int headerMaxY) {
        int minW = Math.round(screenW * 0.70f);
        int maxW = Math.round(screenW * 0.98f);
        int minH = UiChrome.dp(act, 80);
        int maxH = UiChrome.dp(act, 280);
        int minVisibleH = UiChrome.dp(act, 70);

        if (st.trackedEditVoiceCard != null) {
            ViewGroup cur = st.trackedEditVoiceCard;
            int w = cur.getWidth();
            int h = cur.getHeight();
            int[] loc = new int[2];
            cur.getLocationOnScreen(loc);
            Rect visible = new Rect();
            boolean vis = cur.getGlobalVisibleRect(visible) && visible.intersect(0, 0, screenW, screenH);
            if (vis && w >= minW && w <= maxW && h >= minH && h <= maxH
                    && visible.height() >= minVisibleH && loc[1] >= headerMaxY - UiChrome.dp(act, 8)) {
                outRect.set(loc[0], loc[1], loc[0] + w, loc[1] + h);
                return cur;
            }
            return null;
        }

        List<View> anchors = new ArrayList<>();
        if (!st.voiceSettingsSlots.isEmpty()) {
            anchors.addAll(st.voiceSettingsSlots);
        }
        if (anchors.isEmpty()) {
            if (st.editVoiceLabel != null) anchors.add(st.editVoiceLabel);
            if (st.editSpeedLabel != null) anchors.add(st.editSpeedLabel);
            if (st.editLangLabel != null) anchors.add(st.editLangLabel);
        }
        if (anchors.isEmpty()) return null;

        if (st.editVoiceHeaderBottom > 0) {
            int[] firstLoc = new int[2];
            anchors.get(0).getLocationOnScreen(firstLoc);
            if (firstLoc[1] < st.editVoiceHeaderBottom - UiChrome.dp(act, 12)) {
                return null;
            }
        }

        ViewGroup candidate;
        if (anchors.size() == 1 && anchors.get(0) instanceof ViewGroup
                && anchors.get(0).getWidth() >= minW && anchors.get(0).getHeight() >= minH) {
            candidate = (ViewGroup) anchors.get(0);
        } else {
            candidate = commonAncestorGroup(anchors);
        }
        if (candidate == null) return null;

        ViewGroup cur = candidate;
        for (int step = 0; step < 5 && cur != null; step++) {
            int w = cur.getWidth();
            int h = cur.getHeight();
            if (w >= minW && w <= maxW && h >= minH && h <= maxH && !containsDisqualifyingEditContent(cur, 0)) {
                int[] loc = new int[2];
                cur.getLocationOnScreen(loc);
                Rect visible = new Rect();
                boolean vis = cur.getGlobalVisibleRect(visible) && visible.intersect(0, 0, screenW, screenH);
                if (vis && visible.height() >= minVisibleH && loc[1] >= headerMaxY - UiChrome.dp(act, 8)) {
                    outRect.set(loc[0], loc[1], loc[0] + w, loc[1] + h);
                    return cur;
                }
                return null;
            }
            ViewParent parent = cur.getParent();
            cur = parent instanceof ViewGroup ? (ViewGroup) parent : null;
        }
        return null;
    }

    private static ViewGroup commonAncestorGroup(List<View> views) {
        if (views == null || views.isEmpty()) return null;
        List<View> chain0 = new ArrayList<>();
        for (ViewParent p = views.get(0).getParent(); p instanceof ViewGroup; p = p.getParent()) {
            chain0.add((ViewGroup) p);
        }
        if (chain0.isEmpty()) return null;
        if (views.size() == 1) return (ViewGroup) chain0.get(0);
        for (View v : chain0) {
            boolean allContain = true;
            for (int i = 1; i < views.size(); i++) {
                if (!isDescendantOf(views.get(i), v)) {
                    allContain = false;
                    break;
                }
            }
            if (allContain) return (ViewGroup) v;
        }
        return null;
    }

    private static boolean isDescendantOf(View child, View ancestor) {
        for (ViewParent p = child != null ? child.getParent() : null; p instanceof View; p = p.getParent()) {
            if (p == ancestor) return true;
        }
        return false;
    }

    private static boolean containsDisqualifyingEditContent(View v, int depth) {
        if (v == null || depth > 8) return false;
        if (v instanceof EditText) return true;
        if (v instanceof TextView) {
            CharSequence cs = ((TextView) v).getText();
            String t = cs != null ? cs.toString().trim() : "";
            if ("名称".equals(t) || "Name".equalsIgnoreCase(t)
                    || "外观".equals(t) || "Appearance".equalsIgnoreCase(t)
                    || "头像".equals(t) || "Avatar".equalsIgnoreCase(t)) {
                return true;
            }
        }
        if (v instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) v;
            for (int i = 0; i < vg.getChildCount(); i++) {
                if (containsDisqualifyingEditContent(vg.getChildAt(i), depth + 1)) return true;
            }
        }
        return false;
    }

    private static void renderEditVoiceCard(
            Activity act, ViewGroup decorGroup, ViewGroup targetCard, Rect rect, String agentId) {
        if (targetCard == null || rect.width() <= 0 || rect.height() <= 0) {
            if (sEditVoiceOpen) {
                resetEditVoiceState(decorGroup);
            } else {
                View existing = decorGroup.findViewWithTag(EDIT_VOICE_CARD_TAG);
                if (existing != null && existing.getVisibility() != View.GONE) {
                    existing.setVisibility(View.GONE);
                }
            }
            return;
        }

        sHiddenEditVoiceTarget = new WeakReference<>(targetCard);
        if (targetCard.getAlpha() > 0.01f) targetCard.setAlpha(0f);
        for (int i = 0; i < targetCard.getChildCount(); i++) {
            View child = targetCard.getChildAt(i);
            if (child != null && child.getVisibility() == View.VISIBLE) {
                child.setVisibility(View.INVISIBLE);
                HIDDEN_EDIT_VOICE_CHILDREN.put(child, Boolean.TRUE);
            }
        }

        boolean agentChanged = agentId != null && !agentId.equals(sEditVoiceAgentId);
        boolean newlyOpened = !sEditVoiceOpen || agentChanged;
        sEditVoiceOpen = true;
        sEditVoiceAgentId = agentId != null ? agentId : "";

        LinearLayout card = getOrCreateOverlayCard(act, decorGroup, EDIT_VOICE_CARD_TAG);
        if (newlyOpened) {
            populateNativeVoiceCard(act, card, decorGroup, sEditVoiceAgentId, false);
            fetchHostVoiceOptions(act);
        }

        String layoutSig = rect.left + ":" + rect.top + ":" + rect.width() + ":" + sEditVoiceAgentId;
        if (!layoutSig.equals(sLastEditVoiceLayoutSig) || card.getVisibility() != View.VISIBLE) {
            sLastEditVoiceLayoutSig = layoutSig;
            UiChrome.Palette p = UiChrome.palette(act);
            int bg = p.dark ? 0xFF1C1C1E : 0xFFFFFFFF;
            card.setBackground(UiChrome.roundRect(bg, UiChrome.dp(act, 18), 0, 0));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(rect.width(), ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.leftMargin = rect.left;
            lp.topMargin = rect.top;
            card.setLayoutParams(lp);
            card.setElevation(0f);
            card.setVisibility(View.VISIBLE);
            card.bringToFront();
        }
        keepDropdownOnTop(decorGroup);
    }

    private static void applyVoicePreference(Activity act, String agentId, String voiceId, float speed) {
        String cleanAgent = agentId != null ? agentId.trim() : "";
        Storage.saveVoicePreference(act, cleanAgent, voiceId, speed);
        refreshAllOpenCardLabels(act);
        JSONObject pref = Storage.getVoicePreferenceObject(act, cleanAgent);
        if (cleanAgent.isEmpty()) {
            toast(act, Localize.t(act, "已保存语音通话设置。", "Saved voice call settings."));
            return;
        }
        final Context appCtx = act.getApplicationContext();
        IO.execute(() -> {
            try {
                JSONObject res = HostApiClient.putVoicePreference(appCtx, cleanAgent, pref);
                boolean applied = res != null && res.optBoolean("applied", false);
                MAIN.post(() -> {
                    if (applied) {
                        toast(act, Localize.t(act, "已切换音色，下一句实时生效。", "Applied to active call."));
                    }
                });
            } catch (Throwable ignored) {}
        });
    }

    private static void renderReplayButtons(
            Activity act, ViewGroup decorGroup, ScanState st,
            boolean allowReplay,
            int screenW, int screenH, int headerMaxY, int bottomInset) {
        FrameLayout layer;
        View existingLayer = decorGroup.findViewWithTag(REPLAY_LAYER_TAG);
        if (existingLayer instanceof FrameLayout) {
            layer = (FrameLayout) existingLayer;
        } else {
            if (existingLayer != null) decorGroup.removeView(existingLayer);
            layer = new FrameLayout(act);
            layer.setTag(REPLAY_LAYER_TAG);
            decorGroup.addView(layer, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }

        if (!allowReplay) {
            if (layer.getChildCount() > 0) layer.removeAllViews();
            sLastReplaySig = "";
            return;
        }

        int minY = headerMaxY + UiChrome.dp(act, 4);
        int maxY = screenH - bottomInset - UiChrome.dp(act, st.hasComposer ? 84 : 24);
        List<TurnCandidate> turns = new ArrayList<>();
        Set<String> seenCoords = new HashSet<>();

        if (!st.turnViews.isEmpty()) {
            collectTurnCandidatesFromTurnViews(act, st, turns, seenCoords, screenW, screenH, minY, maxY);
        } else {
            collectTurnCandidatesFromTextNodes(act, st, turns, seenCoords, screenW, screenH, minY, maxY);
        }

        if (turns.isEmpty()) {
            if (layer.getChildCount() > 0) layer.removeAllViews();
            sLastReplaySig = "";
            return;
        }

        UiChrome.Palette p = UiChrome.palette(act);
        int btnSize = UiChrome.dp(act, 24);
        int gap = UiChrome.dp(act, 6);
        int bubblePad = UiChrome.dp(act, 14);
        int safeMargin = UiChrome.dp(act, 6);

        StringBuilder sigBuilder = new StringBuilder();
        sigBuilder.append(p.dark ? 'D' : 'L').append('|').append(sLoadingKey).append('|').append(sPlayingKey).append('|').append(sErrorKey);
        List<int[]> placements = new ArrayList<>(turns.size());
        for (TurnCandidate turn : turns) {
            int bx;
            if ("user".equals(turn.speaker)) {
                bx = Math.max(turn.containerLeft + safeMargin, turn.left - bubblePad - btnSize - gap);
            } else {
                bx = Math.min(turn.containerRight - btnSize - safeMargin, turn.right + bubblePad + gap);
            }
            bx = Math.max(safeMargin, Math.min(bx, screenW - btnSize - safeMargin));
            int by = Math.max(minY, Math.min((turn.top + turn.bottom - btnSize) / 2, maxY - btnSize));
            placements.add(new int[] { bx, by });
            sigBuilder.append(';').append(turn.key).append('@').append(bx).append(',').append(by);
        }

        String nextSig = sigBuilder.toString();
        if (nextSig.equals(sLastReplaySig) && layer.getChildCount() == turns.size()) {
            return;
        }
        sLastReplaySig = nextSig;

        layer.removeAllViews();
        for (int i = 0; i < turns.size(); i++) {
            final TurnCandidate turn = turns.get(i);
            int[] pos = placements.get(i);
            String state = "idle";
            if (turn.key.equals(sLoadingKey)) state = "loading";
            else if (turn.key.equals(sPlayingKey)) state = "playing";
            else if (turn.key.equals(sErrorKey)) state = "error";

            ReplayButtonView btn = new ReplayButtonView(act, p, state);
            String preview = turn.text.length() > 16 ? turn.text.substring(0, 16) : turn.text;
            btn.setContentDescription(Localize.t(act, "重播语音: ", "Replay voice: ") + preview);
            btn.setClickable(true);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(btnSize, btnSize);
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.leftMargin = pos[0];
            lp.topMargin = pos[1];
            btn.setElevation(UiChrome.dp(act, 6));
            btn.setOnClickListener(v -> onReplayButtonClicked(act, turn));
            layer.addView(btn, lp);
        }
        layer.bringToFront();
    }

    private static void collectTurnCandidatesFromTurnViews(
            Activity act, ScanState st, List<TurnCandidate> turns, Set<String> seenCoords,
            int screenW, int screenH, int minY, int maxY) {
        for (View tvRoot : st.turnViews) {
            TextView primary = findBestTurnTextView(act, tvRoot, screenW, screenH);
            if (primary == null) continue;
            String text = primary.getText() != null ? primary.getText().toString().trim() : "";
            int[] loc = new int[2];
            primary.getLocationOnScreen(loc);
            int left = loc[0];
            int top = loc[1];
            int right = left + primary.getWidth();
            int bottom = top + primary.getHeight();
            if (top < minY || bottom > maxY) continue;

            ViewGroup container = findTranscriptContainer(primary, st.transcriptContainers, tvRoot);
            addCandidate(act, text, left, top, right, bottom, container, screenW, seenCoords, turns);
        }
    }

    private static void collectTurnCandidatesFromTextNodes(
            Activity act, ScanState st, List<TurnCandidate> turns, Set<String> seenCoords,
            int screenW, int screenH, int minY, int maxY) {
        boolean isModalTranscriptSheet = !st.hasComposer
                && !st.hasSettingsSheet
                && st.hasVoiceReceipt;
        Set<ViewGroup> containers = new HashSet<>(st.transcriptContainers);
        if (!isModalTranscriptSheet && containers.isEmpty()) {
            for (TextView header : st.receiptHeaders) {
                ViewGroup container = findReceiptContainer(act, header, screenW, screenH);
                if (container != null) containers.add(container);
            }
        }
        if (!isModalTranscriptSheet && containers.isEmpty()) return;

        for (TextView tv : st.textNodes) {
            String text = tv.getText() != null ? tv.getText().toString().trim() : "";
            if (!isEligibleTurnText(act, tv, text, screenW, screenH)) continue;

            int[] loc = new int[2];
            tv.getLocationOnScreen(loc);
            int left = loc[0];
            int top = loc[1];
            int right = left + tv.getWidth();
            int bottom = top + tv.getHeight();
            if (top < minY || bottom > maxY) continue;

            ViewGroup matched = isModalTranscriptSheet ? null : findTranscriptContainer(tv, containers, null);
            if (!isModalTranscriptSheet && matched == null) continue;

            addCandidate(act, text, left, top, right, bottom, matched, screenW, seenCoords, turns);
        }
    }

    private static void addCandidate(
            Activity act, String text, int left, int top, int right, int bottom,
            ViewGroup container, int screenW, Set<String> seenCoords, List<TurnCandidate> turns) {
        int cLeft = 0;
        int cRight = screenW;
        if (container != null && container.getWidth() >= UiChrome.dp(act, 140)) {
            int[] cLoc = new int[2];
            container.getLocationOnScreen(cLoc);
            cLeft = cLoc[0];
            cRight = cLoc[0] + container.getWidth();
        }
        int centerContainer = (cLeft + cRight) / 2;
        int centerBubble = (left + right) / 2;
        String speaker = centerBubble > centerContainer + UiChrome.dp(act, 14) ? "user" : "assistant";

        String dedupCoord = speaker + "@" + (top / 6) + ":" + text;
        if (!seenCoords.add(dedupCoord)) return;

        String key = activeAgentId() + "|" + speaker + "|" + text;
        turns.add(new TurnCandidate(key, text, speaker, left, top, right, bottom, cLeft, cRight));
    }

    private static TextView findBestTurnTextView(Activity act, View root, int screenW, int screenH) {
        if (root instanceof TextView && !(root instanceof EditText)) {
            TextView tv = (TextView) root;
            String text = tv.getText() != null ? tv.getText().toString().trim() : "";
            return isEligibleTurnText(act, tv, text, screenW, screenH) ? tv : null;
        }
        if (!(root instanceof ViewGroup)) return null;
        TextView best = null;
        int bestLen = -1;
        ViewGroup vg = (ViewGroup) root;
        for (int i = 0; i < vg.getChildCount(); i++) {
            View child = vg.getChildAt(i);
            if (child == null || child.getVisibility() != View.VISIBLE) continue;
            TextView cand = findBestTurnTextView(act, child, screenW, screenH);
            if (cand != null) {
                int len = cand.getText() != null ? cand.getText().length() : 0;
                if (len > bestLen) {
                    bestLen = len;
                    best = cand;
                }
            }
        }
        return best;
    }

    private static ViewGroup findTranscriptContainer(View leaf, Iterable<ViewGroup> containers, View stopAt) {
        for (ViewGroup rc : containers) {
            if (isDescendantOf(leaf, rc)) return rc;
        }
        if (stopAt != null && stopAt.getParent() instanceof ViewGroup) {
            return (ViewGroup) stopAt.getParent();
        }
        return null;
    }

    private static ViewGroup findReceiptContainer(Activity act, View leaf, int screenW, int screenH) {
        View cur = leaf;
        ViewGroup best = null;
        int minW = Math.round(screenW * 0.42f);
        int minH = UiChrome.dp(act, 72);
        int maxH = Math.round(screenH * 0.62f);
        for (int i = 0; i < 8; i++) {
            if (!(cur.getParent() instanceof ViewGroup)) break;
            ViewGroup parent = (ViewGroup) cur.getParent();
            String cls = parent.getClass().getSimpleName().toLowerCase(Locale.US);
            if (cls.contains("scroll") || cls.contains("recycler")) break;
            if (parent.getWidth() >= minW && parent.getHeight() >= minH && parent.getHeight() <= maxH) {
                best = parent;
            }
            cur = parent;
        }
        return best;
    }

    private static boolean isDescendantOf(View child, ViewGroup ancestor) {
        View cur = child;
        for (int i = 0; i < 16; i++) {
            if (!(cur.getParent() instanceof View)) return false;
            View p = (View) cur.getParent();
            if (p == ancestor) return true;
            cur = p;
        }
        return false;
    }

    private static boolean isEligibleTurnText(Activity act, TextView tv, String text, int screenW, int screenH) {
        if (text.length() < 2) return false;
        if (text.length() > 2400) return false;
        if (TIME_ONLY_RE.matcher(text).matches()) return false;
        if (RECEIPT_HEADER_RE.matcher(text).matches()) return false;
        if (SPEED_LABEL_RE.matcher(text).matches()) return false;
        if (isCallStatusLabel(text)) return false;
        if ("正在发送...".equals(text) || "发送".equals(text) || "取消".equals(text)
                || "确定".equals(text) || "复制".equals(text) || "重新生成".equals(text)
                || "Couldn't load this call.".equalsIgnoreCase(text) || "Retry".equalsIgnoreCase(text)
                || "无法加载此通话".equals(text) || "重试".equals(text)
                || "👍".equals(text) || "👎".equals(text) || "•••".equals(text) || "...".equals(text)
                || "今天".equals(text) || "昨天".equals(text) || "Today".equals(text) || "Yesterday".equals(text)) {
            return false;
        }
        if (tv.getWidth() < UiChrome.dp(act, 28) || tv.getHeight() < UiChrome.dp(act, 14)) return false;
        if (tv.getWidth() > Math.round(screenW * 0.88f) && tv.getHeight() < UiChrome.dp(act, 30)) return false;
        return tv.getHeight() <= Math.round(screenH * 0.45f);
    }

    private static void onReplayButtonClicked(Activity act, TurnCandidate turn) {
        if (turn.key.equals(sPlayingKey) || turn.key.equals(sLoadingKey)) {
            stopPlayback(true);
            return;
        }
        String agentId = activeAgentId();
        if (agentId.isEmpty()) {
            toast(act, Localize.t(act, "请先选择 Bot。", "Choose a Bot first."));
            return;
        }
        stopPlayback(false);
        sLoadingKey = turn.key;
        sErrorKey = "";
        scheduleScan(0L);

        final JSONObject voicePref = Storage.getVoicePreferenceObject(act, agentId);
        final Context appCtx = act.getApplicationContext();
        IO.execute(() -> {
            try {
                JSONObject res = HostApiClient.fetchVoiceReplay(appCtx, agentId, turn.speaker, turn.text, voicePref);
                String b64 = res != null ? res.optString("audioBase64", "") : "";
                if (b64.isEmpty()) {
                    throw new IllegalStateException(Localize.t(appCtx, "未返回音频。", "No audio returned."));
                }
                byte[] wavBytes = Base64.decode(b64, Base64.DEFAULT);
                File wavFile = new File(appCtx.getCacheDir(), "voice_replay_" + Integer.toHexString(turn.key.hashCode()) + ".wav");
                try (FileOutputStream fos = new FileOutputStream(wavFile)) {
                    fos.write(wavBytes);
                }
                MAIN.post(() -> {
                    if (!turn.key.equals(sLoadingKey)) {
                        try { wavFile.delete(); } catch (Throwable ignored) {}
                        return;
                    }
                    startMediaPlayback(act, turn.key, wavFile);
                });
            } catch (Throwable t) {
                String msg = t.getMessage();
                MAIN.post(() -> {
                    if (turn.key.equals(sLoadingKey)) {
                        sLoadingKey = "";
                        sErrorKey = turn.key;
                        scheduleScan(0L);
                    }
                    toast(act, msg != null && !msg.trim().isEmpty()
                            ? msg
                            : Localize.t(act, "重播失败，请稍后再试。", "Replay failed."));
                });
            }
        });
    }

    private static void startMediaPlayback(Activity act, String turnKey, File wavFile) {
        stopMediaPlayerOnly();
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            mp.setDataSource(wavFile.getAbsolutePath());
            mp.setOnCompletionListener(player -> {
                sLoadingKey = "";
                sPlayingKey = "";
                stopMediaPlayerOnly();
                scheduleScan(0L);
            });
            mp.setOnErrorListener((player, what, extra) -> {
                sLoadingKey = "";
                sPlayingKey = "";
                sErrorKey = turnKey;
                stopMediaPlayerOnly();
                scheduleScan(0L);
                toast(act, Localize.t(act, "音频播放失败。", "Audio playback failed."));
                return true;
            });
            mp.prepare();
            sMediaPlayer = mp;
            sActiveWavFile = wavFile;
            sLoadingKey = "";
            sPlayingKey = turnKey;
            mp.start();
            scheduleScan(0L);
        } catch (Throwable t) {
            sLoadingKey = "";
            sPlayingKey = "";
            sErrorKey = turnKey;
            try { wavFile.delete(); } catch (Throwable ignored) {}
            scheduleScan(0L);
            toast(act, Localize.t(act, "无法播放语音缓存。", "Could not play audio."));
        }
    }

    private static void stopPlayback(boolean rescan) {
        sLoadingKey = "";
        sPlayingKey = "";
        stopMediaPlayerOnly();
        if (rescan) scheduleScan(0L);
    }

    private static void stopMediaPlayerOnly() {
        MediaPlayer mp = sMediaPlayer;
        sMediaPlayer = null;
        if (mp != null) {
            try { if (mp.isPlaying()) mp.stop(); } catch (Throwable ignored) {}
            try { mp.release(); } catch (Throwable ignored) {}
        }
        File f = sActiveWavFile;
        sActiveWavFile = null;
        if (f != null) {
            try { f.delete(); } catch (Throwable ignored) {}
        }
    }

    private static void toast(Activity act, String msg) {
        if (act == null || act.isFinishing() || msg == null || msg.isEmpty()) return;
        Toast.makeText(act, msg, Toast.LENGTH_SHORT).show();
    }

    private static int topInsetPx(View decor, Activity act) {
        try {
            WindowInsets insets = decor.getRootWindowInsets();
            if (insets != null) {
                int top = insets.getSystemWindowInsetTop();
                if (top > 0) return top;
            }
        } catch (Throwable ignored) {}
        int resId = act.getResources().getIdentifier("status_bar_height", "dimen", "android");
        return resId > 0 ? act.getResources().getDimensionPixelSize(resId) : UiChrome.dp(act, 28);
    }

    private static int bottomInsetPx(View decor, Activity act) {
        try {
            WindowInsets insets = decor.getRootWindowInsets();
            if (insets != null) return insets.getSystemWindowInsetBottom();
        } catch (Throwable ignored) {}
        return UiChrome.dp(act, 12);
    }

    /** Crisp 24dp circular transcript bubble replay pill (▶ play, … loading, ■ stop). */
    private static final class ReplayButtonView extends View {
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path triPath = new Path();
        private final RectF stopRect = new RectF();
        private final String state;

        ReplayButtonView(Context context, UiChrome.Palette p, String state) {
            super(context);
            this.state = state;
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(UiChrome.dp(context, 1));
            if ("playing".equals(state)) {
                bgPaint.setColor(0x2610A37F);
                borderPaint.setColor(0xB310A37F);
                fgPaint.setColor(0xFF10A37F);
            } else if ("error".equals(state)) {
                bgPaint.setColor(0x22DC4446);
                borderPaint.setColor(0xB3DC4446);
                fgPaint.setColor(0xFFDC4446);
            } else {
                bgPaint.setColor(p.dark ? 0xD924242B : 0xEBFFFFFF);
                borderPaint.setColor(p.border);
                fgPaint.setColor(p.textPrimary);
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            float cx = w * 0.5f;
            float cy = h * 0.5f;
            float r = Math.min(w, h) * 0.5f - UiChrome.dp(getContext(), 0.8f);
            canvas.drawCircle(cx, cy, r, bgPaint);
            canvas.drawCircle(cx, cy, r, borderPaint);

            if ("playing".equals(state)) {
                float hs = r * 0.34f;
                stopRect.set(cx - hs, cy - hs, cx + hs, cy + hs);
                canvas.drawRoundRect(stopRect, hs * 0.25f, hs * 0.25f, fgPaint);
            } else if ("loading".equals(state)) {
                float dr = Math.max(1.5f, r * 0.13f);
                canvas.drawCircle(cx - r * 0.36f, cy, dr, fgPaint);
                canvas.drawCircle(cx, cy, dr, fgPaint);
                canvas.drawCircle(cx + r * 0.36f, cy, dr, fgPaint);
            } else {
                float dx = r * 0.38f;
                float dy = r * 0.42f;
                triPath.reset();
                triPath.moveTo(cx - dx * 0.55f, cy - dy);
                triPath.lineTo(cx + dx * 0.95f, cy);
                triPath.lineTo(cx - dx * 0.55f, cy + dy);
                triPath.close();
                canvas.drawPath(triPath, fgPaint);
            }
        }
    }

    /** Crisp stacked up/down chevrons (⇅) matching the official RN picker indicator. */
    private static final class UpDownChevronView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        UpDownChevronView(Context context, int color) {
            super(context);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
            paint.setStrokeWidth(Math.max(2f, UiChrome.dp(context, 1.4f)));
            paint.setColor(color);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            float cx = w * 0.5f;
            float dx = w * 0.28f;
            float dy = h * 0.17f;
            float topCy = h * 0.34f;
            float botCy = h * 0.66f;

            path.reset();
            path.moveTo(cx - dx, topCy + dy * 0.5f);
            path.lineTo(cx, topCy - dy * 0.5f);
            path.lineTo(cx + dx, topCy + dy * 0.5f);

            path.moveTo(cx - dx, botCy - dy * 0.5f);
            path.lineTo(cx, botCy + dy * 0.5f);
            path.lineTo(cx + dx, botCy - dy * 0.5f);
            canvas.drawPath(path, paint);
        }
    }
}
