package dev.rokbot.nativeapp;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.view.animation.PathInterpolator;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import java.util.WeakHashMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Non-invasive native DecorView overlay for Android React Native:
 * - In a Chat screen: mounts a tactile skeuomorphic-modern Dynamic Progress Capsule
 *   right next to the Bot identity pill in the top header bar. Tapping opens a smooth
 *   spring-animated floating glassmorphic progress popover with checklist toggles, live
 *   background workers, and quick actions.
 * - Bot Profile quick-action rows ("任务进度" and "主动互动") live inside the native-backed
 *   top "Model & Status" settings card via {@link BotProfileCardBridge}.
 */
final class TaskProgressOverlay {
    private static final String TAG = "RokBotTaskOverlay";
    private static final long MIN_SCAN_INTERVAL_MS = 220L;
    private static final long POLL_ACTIVE_MS = 6_000L;
    private static final long POLL_IDLE_MS = 22_000L;
    private static final int OVERLAY_TAG = 0x524b5450; // "RKTP"
    private static final int POPOVER_TAG = 0x524b504f; // "RKPO"
    private static final Pattern RECEIPT_HEADER_RE = Pattern.compile(
            "^(?:语音聊天|Voice\\s*(?:call|chat))(?:\\s*[·•·]\\s*\\d{1,2}:\\d{2})?$",
            Pattern.CASE_INSENSITIVE);

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final ExecutorService IO = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rokbot-task-overlay");
        t.setDaemon(true);
        return t;
    });
    private static final WeakHashMap<View, Boolean> HOOKED = new WeakHashMap<>();
    private static final ConcurrentHashMap<String, TaskProgressModel.AgentProgressSnapshot> CACHE = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Long> LAST_FETCH = new ConcurrentHashMap<>();

    private static WeakReference<Activity> sActivity = new WeakReference<>(null);
    private static int sReactTestIdRes = -1;
    private static boolean sReactTestIdResolved = false;
    private static volatile String sCurrentAgentId = "";
    private static volatile boolean sResumed = false;
    private static volatile boolean sPopoverOpen = false;
    private static boolean sScanScheduled = false;
    private static long sLastScanAt = 0L;
    private static String sRenderedCapsuleKey = "";
    private static String sLastBotName = "";
    private static boolean sApplyingShrink = false;
    private static PillShrinkState sShrinkState = null;

    private static final Runnable SCAN = () -> {
        sScanScheduled = false;
        sLastScanAt = SystemClock.uptimeMillis();
        Activity act = sActivity.get();
        if (act != null && !act.isFinishing() && !act.isDestroyed() && sResumed) {
            try {
                scan(act);
            } catch (Throwable t) {
                Log.w(TAG, "scan failed: " + t.getClass().getSimpleName());
            }
        }
    };

    private static final Runnable POLL = new Runnable() {
        @Override
        public void run() {
            if (!sResumed) return;
            Activity act = sActivity.get();
            String id = activeAgentId();
            boolean capsuleEnabled = act == null || Storage.isTaskCapsuleEnabled(act);
            if (act != null && !id.isEmpty() && Storage.isPaired(act) && capsuleEnabled) {
                fetchSnapshot(act, id, false);
            }
            TaskProgressModel.AgentProgressSnapshot snap = id.isEmpty() ? null : CACHE.get(id);
            boolean active = capsuleEnabled && snap != null && (snap.isRunning || !snap.workers.isEmpty()
                    || (snap.activeProgress != null && snap.activeProgress.open > 0));
            MAIN.postDelayed(this, active ? POLL_ACTIVE_MS : POLL_IDLE_MS);
        }
    };

    private TaskProgressOverlay() {}

    static void onReactResumed(Activity activity) {
        if (activity == null || activity.getWindow() == null) return;
        sActivity = new WeakReference<>(activity);
        sResumed = true;
        View decor = activity.getWindow().getDecorView();
        if (decor != null && !HOOKED.containsKey(decor)) {
            HOOKED.put(decor, Boolean.TRUE);
            ViewTreeObserver vto = decor.getViewTreeObserver();
            vto.addOnGlobalLayoutListener(() -> scheduleScan(0L));
        }
        scheduleScan(120L);
        MAIN.removeCallbacks(POLL);
        MAIN.postDelayed(POLL, 800L);
    }

    static void onReactPaused(Activity activity) {
        sResumed = false;
        sPopoverOpen = false;
        sRenderedCapsuleKey = "";
        MAIN.removeCallbacks(SCAN);
        MAIN.removeCallbacks(POLL);
        sScanScheduled = false;
        restoreShrunkPill();
        if (activity != null && activity.getWindow() != null) {
            View decor = activity.getWindow().getDecorView();
            hideOverlay(decor);
            removePopoverImmediate(decor);
        }
    }

    static void onVoiceCallScreenChanged() {
        if (sResumed) scheduleScan(0L);
    }

    static void onGatewayRequest(String path, String agentId) {
        if (agentId == null || agentId.trim().isEmpty()) return;
        String clean = agentId.trim();
        if ("/api/openAgentWindowed".equals(path)
                || "/api/sendPrompt".equals(path)
                || "/api/markAgentViewed".equals(path)) {
            boolean changed = !clean.equals(sCurrentAgentId);
            sCurrentAgentId = clean;
            Log.i(TAG, "onGatewayRequest path=" + path + " agent=" + clean + " resumed=" + sResumed);
            if (changed) {
                sPopoverOpen = false;
                sRenderedCapsuleKey = "";
            }
            Activity act = sActivity.get();
            if (act != null && sResumed && Storage.isPaired(act)) {
                if (changed || "/api/sendPrompt".equals(path)) {
                    fetchSnapshot(act, clean, true);
                }
                scheduleScan(80L);
            }
        }
    }

    static void onProgressSignal(String agentId) {
        if (agentId == null || agentId.trim().isEmpty()) return;
        String clean = agentId.trim();
        Activity act = sActivity.get();
        if (act != null && sResumed && Storage.isPaired(act) && clean.equals(activeAgentId())) {
            fetchSnapshot(act, clean, true);
        }
    }

    private static String activeAgentId() {
        if (sCurrentAgentId != null && !sCurrentAgentId.isEmpty()) return sCurrentAgentId;
        String id = RokBotBootstrap.getLastAgentId();
        if (id == null || id.isEmpty()) id = RokBotBootstrap.getViewingAgentId();
        return id != null ? id : "";
    }

    private static void fetchSnapshot(Activity act, String agentId, boolean force) {
        long now = SystemClock.uptimeMillis();
        Long last = LAST_FETCH.get(agentId);
        if (!force && last != null && now - last < 2_500L) return;
        LAST_FETCH.put(agentId, now);
        final Context appCtx = act.getApplicationContext();
        IO.execute(() -> {
            try {
                JSONObject res = HostApiClient.getAgentTaskProgress(appCtx, agentId);
                TaskProgressModel.AgentProgressSnapshot snap = TaskProgressModel.parseSnapshot(res);
                Log.i(TAG, "fetchSnapshot agent=" + agentId + " ok=" + (snap != null));
                if (snap != null) CACHE.put(agentId, snap);
                MAIN.post(() -> {
                    sRenderedCapsuleKey = "";
                    scheduleScan(0L);
                    Activity cur = sActivity.get();
                    if (sPopoverOpen && cur != null && cur.getWindow() != null) {
                        View d = cur.getWindow().getDecorView();
                        if (d instanceof ViewGroup && snap != null) {
                            refreshOpenPopoverContent(cur, (ViewGroup) d, agentId, snap);
                        }
                    }
                });
            } catch (Throwable ignored) {}
        });
    }

    private static void scheduleScan(long delayMs) {
        if (sScanScheduled || !sResumed) return;
        sScanScheduled = true;
        long since = SystemClock.uptimeMillis() - sLastScanAt;
        MAIN.postDelayed(SCAN, Math.max(delayMs, MIN_SCAN_INTERVAL_MS - since));
    }

    private static void scan(Activity act) {
        View decor = act.getWindow() != null ? act.getWindow().getDecorView() : null;
        if (!(decor instanceof ViewGroup)) return;
        if (!Storage.isPaired(act)) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }
        String agentId = activeAgentId();
        if (agentId.isEmpty()) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }

        int topInset = topInsetPx(decor, act);
        ScreenState screen = inspectScreen(act, decor, topInset);
        if (!screen.botName.isEmpty()) sLastBotName = screen.botName;
        Log.i(TAG, "scan agent=" + agentId + " comp=" + screen.hasComposer + " hdr=" + screen.hasBotHeader
                + " rightCtrl=" + screen.rightControlLeft
                + " pill=[" + screen.botPillLeft + "," + screen.botPillTop + "-" + screen.botPillRight + "," + screen.botPillBottom + "]");

        if (screen.isSettingsSheet) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }

        if (screen.isBotProfile) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }
        if (screen.isModalOverlay || screen.hasBlockingCallIsland) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }
        if (VoiceCallOverlay.isCallScreenActive()) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }

        if (!Storage.isTaskCapsuleEnabled(act)) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }

        if (screen.hasComposer && screen.hasBotHeader) {
            TaskProgressModel.AgentProgressSnapshot snap = CACHE.get(agentId);
            if (snap == null) {
                fetchSnapshot(act, agentId, false);
                hideOverlay(decor);
                return;
            }
            boolean hasVisibleProgress = snap.isRunning
                    || !snap.workers.isEmpty()
                    || (snap.activeProgress != null && (snap.activeProgress.open > 0 || snap.activeProgress.total > 0))
                    || !snap.tasks.isEmpty();
            if (hasVisibleProgress) {
                renderHeaderCapsule(act, (ViewGroup) decor, agentId, sLastBotName, snap, screen, topInset);
                return;
            }
        }
        hideOverlay(decor);
        removePopoverImmediate(decor);
    }

    private static final class ScreenState {
        boolean hasComposer = false;
        boolean hasBotHeader = false;
        boolean isBotProfile = false;
        boolean isSettingsSheet = false;
        boolean isModalOverlay = false;
        boolean hasBlockingCallIsland = false;
        String botName = "";
        View botPillView = null;
        TextView botTitleView = null;
        int botPillLeft = 0;
        int botPillTop = 0;
        int botPillRight = 0;
        int botPillBottom = 0;
        boolean hasBotPillCandidate = false;
        View pillCandidateView = null;
        int pillLeft = 0;
        int pillTop = 0;
        int pillRight = 0;
        int pillBottom = 0;
        int rightControlLeft = Integer.MAX_VALUE;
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

    private static ScreenState inspectScreen(Activity act, View root, int topInset) {
        ScreenState st = new ScreenState();
        int screenW = root.getWidth() > 0 ? root.getWidth() : act.getResources().getDisplayMetrics().widthPixels;
        int screenH = root.getHeight() > 0 ? root.getHeight() : act.getResources().getDisplayMetrics().heightPixels;
        st.rightControlLeft = screenW - UiChrome.dp(act, 60);
        int headerMinY = Math.max(0, topInset - UiChrome.dp(act, 6));
        int headerMaxY = topInset + UiChrome.dp(act, 84);
        int[] profileHits = new int[1];
        walkTree(act, root, st, profileHits, screenW, screenH, headerMinY, headerMaxY, 0);
        if (!st.hasBotHeader && st.hasBotPillCandidate) {
            st.hasBotHeader = true;
            st.botPillLeft = st.pillLeft;
            st.botPillTop = st.pillTop;
            st.botPillRight = st.pillRight;
            st.botPillBottom = st.pillBottom;
            st.botPillView = st.pillCandidateView;
            st.botTitleView = findFirstVisibleTextView(st.pillCandidateView);
        }
        st.isBotProfile = !st.isSettingsSheet && profileHits[0] >= 2;
        return st;
    }

    private static TextView findFirstVisibleTextView(View root) {
        if (root == null || root.getVisibility() != View.VISIBLE || root.getAlpha() <= 0.05f) return null;
        if (root instanceof TextView && !(root instanceof EditText)) {
            CharSequence cs = ((TextView) root).getText();
            if (cs != null && !cs.toString().trim().isEmpty()) return (TextView) root;
        }
        if (root instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) root;
            for (int i = 0; i < vg.getChildCount(); i++) {
                TextView found = findFirstVisibleTextView(vg.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private static boolean hasVisibleButtonContent(View v) {
        if (v == null || v.getVisibility() != View.VISIBLE || v.getAlpha() <= 0.05f) return false;
        if (v.getBackground() != null || v instanceof TextView || v instanceof android.widget.ImageView) {
            return true;
        }
        if (v instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) v;
            for (int i = 0; i < vg.getChildCount(); i++) {
                View c = vg.getChildAt(i);
                if (c == null || c.getVisibility() != View.VISIBLE || c.getAlpha() <= 0.05f) continue;
                if (c.getWidth() <= 0 || c.getHeight() <= 0) continue;
                if (!(c instanceof ViewGroup) || hasVisibleButtonContent(c)) return true;
            }
        }
        return false;
    }

    private static boolean isSameOrDescendant(View child, View ancestor) {
        if (child == null || ancestor == null) return false;
        View cur = child;
        while (cur != null) {
            if (cur == ancestor) return true;
            if (!(cur.getParent() instanceof View)) break;
            cur = (View) cur.getParent();
        }
        return false;
    }

    private static void walkTree(Activity act, View v, ScreenState st, int[] profileHits,
                                 int screenW, int screenH, int headerMinY, int headerMaxY, int depth) {
        if (v == null || v.getVisibility() != View.VISIBLE || v.getAlpha() <= 0.05f || depth > 64) return;
        Object tag = v.getTag();
        if (Integer.valueOf(OVERLAY_TAG).equals(tag) || Integer.valueOf(POPOVER_TAG).equals(tag)) return;
        int w = v.getWidth();
        int h = v.getHeight();
        if (w <= 0 || h <= 0) return;
        int[] vLoc = new int[2];
        v.getLocationOnScreen(vLoc);
        if (vLoc[0] + w <= 0 || vLoc[0] >= screenW || vLoc[1] + h <= 0 || vLoc[1] >= screenH) return;

        String testId = testIdOf(act, v);
        if ("voice-call-island".equals(testId)) {
            if (vLoc[1] <= headerMaxY) {
                if (vLoc[0] >= screenW * 0.55f) {
                    if (vLoc[0] < st.rightControlLeft) st.rightControlLeft = vLoc[0];
                } else {
                    st.hasBlockingCallIsland = true;
                }
            }
            return;
        }
        if ("voice-call-head".equals(testId) || "voice-call-toolbar".equals(testId)
                || "voice-call-settings".equals(testId) || "edit-bot-save".equals(testId)
                || "voice-call-voice-save".equals(testId)) {
            st.isModalOverlay = true;
        }

        if (v instanceof EditText) {
            if (v.getHeight() > 0 && v.getWidth() > 0) st.hasComposer = true;
        } else if (v instanceof TextView) {
            CharSequence cs = ((TextView) v).getText();
            if (cs != null) {
                String text = cs.toString().trim();
                if (!text.isEmpty()) {
                    if ("Model Settings".equalsIgnoreCase(text) || "模型设置".equals(text)
                            || "Connection & Diagnostics".equalsIgnoreCase(text) || "连接与诊断".equals(text)) {
                        st.isSettingsSheet = true;
                    }
                    if ("Library".equalsIgnoreCase(text) || "资料库".equals(text)
                            || "Routines".equalsIgnoreCase(text) || "例行任务".equals(text)
                            || "Instructions".equalsIgnoreCase(text) || "指令".equals(text)
                            || "Computer".equalsIgnoreCase(text) || "电脑".equals(text)) {
                        profileHits[0]++;
                    }

                    boolean inHeaderBand = vLoc[1] >= headerMinY && vLoc[1] <= headerMaxY;
                    if (inHeaderBand && RECEIPT_HEADER_RE.matcher(text).matches()) {
                        st.isModalOverlay = true;
                    } else if (!st.hasBotHeader && v.getHeight() > 0 && v.getHeight() <= UiChrome.dp(act, 56)
                            && !"<".equals(text) && !"...".equals(text) && !"•••".equals(text)
                            && !text.matches("^\\d{1,2}:\\d{2}$")) {
                        // Locate top-bar Bot name pill: visible text in [headerMinY .. headerMaxY], left of center
                        if (inHeaderBand && vLoc[0] >= UiChrome.dp(act, 48)
                                && vLoc[0] < screenW * 0.65f) {
                            View pill = findBoundingPillAncestor(act, v, screenW);
                            int[] pLoc = new int[2];
                            pill.getLocationOnScreen(pLoc);
                            if (pLoc[0] + pill.getWidth() <= screenW - UiChrome.dp(act, 44)) {
                                st.hasBotHeader = true;
                                st.botName = text;
                                st.botPillView = pill;
                                st.botTitleView = (TextView) v;
                                st.botPillLeft = pLoc[0];
                                st.botPillTop = pLoc[1];
                                st.botPillRight = pLoc[0] + pill.getWidth();
                                st.botPillBottom = pLoc[1] + pill.getHeight();
                            }
                        }
                    }
                }
            }
        }

        // Geometric fallback for React Native Fabric top-bar Bot identity pill & right controls
        if (v.isClickable() && v.getWidth() >= UiChrome.dp(act, 24) && v.getHeight() >= UiChrome.dp(act, 28)
                && v.getHeight() <= UiChrome.dp(act, 58)) {
            if (vLoc[1] >= headerMinY && vLoc[1] <= headerMaxY) {
                if (vLoc[0] >= UiChrome.dp(act, 48) && vLoc[0] + v.getWidth() <= screenW * 0.78f
                        && v.getWidth() >= UiChrome.dp(act, 52) && !st.hasBotPillCandidate) {
                    st.hasBotPillCandidate = true;
                    st.pillCandidateView = v;
                    st.pillLeft = vLoc[0];
                    st.pillTop = vLoc[1];
                    st.pillRight = vLoc[0] + v.getWidth();
                    st.pillBottom = vLoc[1] + v.getHeight();
                } else if (vLoc[0] >= screenW * 0.62f
                        && v.getWidth() >= UiChrome.dp(act, 28)
                        && v.getWidth() <= UiChrome.dp(act, 56)
                        && !isSameOrDescendant(v, st.botPillView)
                        && hasVisibleButtonContent(v)) {
                    if (vLoc[0] < st.rightControlLeft) st.rightControlLeft = vLoc[0];
                }
            }
        }

        if (v instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) v;
            String clsName = vg.getClass().getSimpleName();
            boolean isScreenStack = clsName.contains("ScreenStack") || clsName.contains("ScreenContainer");
            for (int i = vg.getChildCount() - 1; i >= 0; i--) {
                View child = vg.getChildAt(i);
                if (child == null || child.getVisibility() != View.VISIBLE || child.getAlpha() <= 0.05f) continue;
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
                walkTree(act, child, st, profileHits, screenW, screenH, headerMinY, headerMaxY, depth + 1);
                boolean coversScreen = cw >= screenW * 0.85f && ch >= screenH * 0.72f
                        && cLeft <= screenW * 0.15f && cRight >= screenW * 0.85f && cTop <= screenH * 0.20f;
                boolean activeFullScreenContent = st.isModalOverlay || st.isSettingsSheet || st.isBotProfile;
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
        if (Integer.valueOf(OVERLAY_TAG).equals(tag) || Integer.valueOf(POPOVER_TAG).equals(tag)) return false;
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

    private static View findBoundingPillAncestor(Activity act, View leaf, int screenW) {
        View cur = leaf;
        int maxH = UiChrome.dp(act, 54);
        int maxW = Math.round(screenW * 0.76f);
        int minLeft = UiChrome.dp(act, 44);
        int slack = UiChrome.dp(act, 10);
        for (int i = 0; i < 4; i++) {
            if (!(cur.getParent() instanceof View)) break;
            View parent = (View) cur.getParent();
            if (parent.getHeight() <= 0 || parent.getHeight() > maxH || parent.getWidth() > maxW) break;
            if ((cur.isClickable() || cur.getBackground() != null) && parent.getWidth() > cur.getWidth() + slack) break;
            int[] loc = new int[2];
            parent.getLocationOnScreen(loc);
            if (loc[0] < minLeft) break;
            cur = parent;
        }
        return cur;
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

    private static LinearLayout ensureContainer(Activity act, ViewGroup decor) {
        View existing = decor.findViewWithTag(OVERLAY_TAG);
        if (existing instanceof LinearLayout) return (LinearLayout) existing;
        LinearLayout box = new LinearLayout(act);
        box.setTag(OVERLAY_TAG);
        box.setOrientation(LinearLayout.VERTICAL);
        decor.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        return box;
    }

    private static void hideOverlay(View decor) {
        restoreShrunkPill();
        if (decor == null) return;
        View existing = decor.findViewWithTag(OVERLAY_TAG);
        if (existing != null) existing.setVisibility(View.GONE);
        sRenderedCapsuleKey = "";
    }

    private static void removePopoverImmediate(View decor) {
        sPopoverOpen = false;
        if (decor instanceof ViewGroup) {
            View pop = decor.findViewWithTag(POPOVER_TAG);
            if (pop != null) ((ViewGroup) decor).removeView(pop);
        }
    }

    private static final class ShrunkNode {
        final WeakReference<View> viewRef;
        final int naturalWidth;
        int appliedWidth;
        final int origRightInset;
        final boolean isTitle;
        final TextUtils.TruncateAt origEllipsize;
        final int origMaxLines;
        final int origMaxWidth;

        ShrunkNode(View view, int naturalWidth, int appliedWidth, int origRightInset,
                   boolean isTitle, TextUtils.TruncateAt origEllipsize, int origMaxLines, int origMaxWidth) {
            this.viewRef = new WeakReference<>(view);
            this.naturalWidth = naturalWidth;
            this.appliedWidth = appliedWidth;
            this.origRightInset = origRightInset;
            this.isTitle = isTitle;
            this.origEllipsize = origEllipsize;
            this.origMaxLines = origMaxLines;
            this.origMaxWidth = origMaxWidth;
        }
    }

    private static final class PillShrinkState {
        final WeakReference<View> pillRef;
        final WeakReference<TextView> titleViewRef;
        final String botName;
        int naturalPillWidth;
        int appliedPillWidth;
        View.OnLayoutChangeListener layoutGuard;
        final List<ShrunkNode> nodes = new ArrayList<>();

        PillShrinkState(View pill, TextView titleView, String botName, int naturalPillWidth, int appliedPillWidth) {
            this.pillRef = new WeakReference<>(pill);
            this.titleViewRef = new WeakReference<>(titleView);
            this.botName = botName;
            this.naturalPillWidth = naturalPillWidth;
            this.appliedPillWidth = appliedPillWidth;
        }

        void detachListener() {
            View pill = pillRef.get();
            if (pill != null && layoutGuard != null) {
                pill.removeOnLayoutChangeListener(layoutGuard);
            }
            layoutGuard = null;
        }

        boolean allMatchAppliedWidth() {
            for (ShrunkNode n : nodes) {
                View v = n.viewRef.get();
                if (v == null || !v.isAttachedToWindow()) return false;
                if (v.getWidth() != n.appliedWidth) return false;
            }
            return true;
        }
    }

    private static int resolveNaturalPillWidth(View pill, String botName) {
        if (pill == null) return 0;
        PillShrinkState st = sShrinkState;
        if (st != null && st.pillRef.get() == pill) {
            String name = botName != null ? botName : "";
            if (!name.equals(st.botName)) {
                restoreShrunkPill();
                return pill.getWidth();
            }
            if (pill.getWidth() == st.appliedPillWidth) {
                return st.naturalPillWidth;
            }
            st.detachListener();
            sShrinkState = null;
            return pill.getWidth();
        }
        restoreShrunkPill();
        return pill.getWidth();
    }

    private static List<View> buildPillChain(View pill, TextView titleView) {
        List<View> chain = new ArrayList<>();
        if (titleView != null && isSameOrDescendant(titleView, pill)) {
            List<View> rev = new ArrayList<>();
            View cur = titleView;
            while (cur != null) {
                rev.add(cur);
                if (cur == pill) break;
                if (!(cur.getParent() instanceof View)) break;
                cur = (View) cur.getParent();
            }
            for (int i = rev.size() - 1; i >= 0; i--) {
                chain.add(rev.get(i));
            }
        }
        if (chain.isEmpty()) chain.add(pill);
        return chain;
    }

    private static ShrunkNode findMatchingShrunkNode(PillShrinkState prev, View target) {
        if (prev == null || target == null) return null;
        for (ShrunkNode n : prev.nodes) {
            if (n.viewRef.get() == target && target.getWidth() == n.appliedWidth) {
                return n;
            }
        }
        return null;
    }

    private static void collectFullBleedBgChildren(Activity act, ViewGroup parent, List<View> chain,
                                                   PillShrinkState cur, int naturalPillW,
                                                   List<View> out, int depth) {
        if (parent == null || depth > 2) return;
        int minFullW = naturalPillW - UiChrome.dp(act, 6);
        int maxLeft = UiChrome.dp(act, 4);
        for (int i = 0; i < parent.getChildCount(); i++) {
            View child = parent.getChildAt(i);
            if (child == null || child.getVisibility() != View.VISIBLE) continue;
            if (chain.contains(child)) {
                if (child instanceof ViewGroup) {
                    collectFullBleedBgChildren(act, (ViewGroup) child, chain, cur, naturalPillW, out, depth + 1);
                }
                continue;
            }
            ShrunkNode old = findMatchingShrunkNode(cur, child);
            int w = old != null ? old.naturalWidth : child.getWidth();
            if (child.getLeft() <= maxLeft && w >= minFullW) {
                out.add(child);
                if (child instanceof ViewGroup) {
                    collectFullBleedBgChildren(act, (ViewGroup) child, chain, cur, naturalPillW, out, depth + 1);
                }
            }
        }
    }

    private static void applyPillShrink(Activity act, View pill, TextView titleView, String botName,
                                        int naturalPillW, int targetPillW) {
        if (pill == null || targetPillW <= 0 || naturalPillW <= 0) return;
        String safeName = botName != null ? botName : "";
        PillShrinkState cur = sShrinkState;
        if (cur != null && cur.pillRef.get() == pill && safeName.equals(cur.botName)
                && cur.titleViewRef.get() == titleView && cur.appliedPillWidth == targetPillW
                && cur.allMatchAppliedWidth()) {
            return;
        }
        if (cur != null && cur.pillRef.get() != pill) {
            restoreShrunkPill();
            cur = null;
        } else if (cur != null) {
            cur.detachListener();
        }

        List<View> chain = buildPillChain(pill, titleView);
        List<View> bgChildren = new ArrayList<>();
        if (pill instanceof ViewGroup) {
            collectFullBleedBgChildren(act, (ViewGroup) pill, chain, cur, naturalPillW, bgChildren, 0);
        }
        List<View> targets = new ArrayList<>(chain.size() + bgChildren.size());
        targets.addAll(chain);
        targets.addAll(bgChildren);

        int[] pillLoc = new int[2];
        pill.getLocationOnScreen(pillLoc);
        int origPillRight = pillLoc[0] + naturalPillW;
        int pillNewRightOnScreen = pillLoc[0] + targetPillW;

        PillShrinkState next = new PillShrinkState(pill, titleView, safeName, naturalPillW, targetPillW);

        sApplyingShrink = true;
        try {
            for (int i = 0; i < targets.size(); i++) {
                View node = targets.get(i);
                ShrunkNode old = findMatchingShrunkNode(cur, node);
                int[] nLoc = new int[2];
                node.getLocationOnScreen(nLoc);

                int nodeNatW = old != null ? old.naturalWidth : (node == pill ? naturalPillW : node.getWidth());
                int origRightInset = old != null
                        ? old.origRightInset
                        : Math.max(0, origPillRight - (nLoc[0] + nodeNatW));
                boolean isTitle = (node == titleView);
                TextUtils.TruncateAt origEllipsize = old != null
                        ? old.origEllipsize
                        : (isTitle ? titleView.getEllipsize() : null);
                int origMaxLines = old != null
                        ? old.origMaxLines
                        : (isTitle ? titleView.getMaxLines() : Integer.MAX_VALUE);
                int origMaxWidth = old != null
                        ? old.origMaxWidth
                        : (isTitle ? titleView.getMaxWidth() : Integer.MAX_VALUE);

                int newW;
                int nh = node.getHeight();
                if (node == pill) {
                    newW = targetPillW;
                    if (nh > 0) {
                        node.measure(View.MeasureSpec.makeMeasureSpec(newW, View.MeasureSpec.EXACTLY),
                                View.MeasureSpec.makeMeasureSpec(nh, View.MeasureSpec.EXACTLY));
                        node.layout(node.getLeft(), node.getTop(), node.getLeft() + newW, node.getBottom());
                        node.invalidate();
                        node.invalidateOutline();
                    }
                } else if (isTitle) {
                    int rightInset = Math.min(UiChrome.dp(act, 12), Math.max(UiChrome.dp(act, 8), origRightInset));
                    newW = Math.min(nodeNatW, Math.max(UiChrome.dp(act, 20), (pillNewRightOnScreen - rightInset) - nLoc[0]));
                    titleView.setMaxLines(1);
                    titleView.setEllipsize(TextUtils.TruncateAt.END);
                    titleView.setMaxWidth(newW);
                    if (nh > 0) {
                        titleView.measure(View.MeasureSpec.makeMeasureSpec(newW, View.MeasureSpec.EXACTLY),
                                View.MeasureSpec.makeMeasureSpec(nh, View.MeasureSpec.EXACTLY));
                        titleView.layout(titleView.getLeft(), titleView.getTop(), titleView.getLeft() + newW, titleView.getBottom());
                        titleView.invalidate();
                    }
                } else {
                    newW = Math.min(nodeNatW, Math.max(UiChrome.dp(act, 24), (pillNewRightOnScreen - origRightInset) - nLoc[0]));
                    if (nh > 0 && newW != node.getWidth()) {
                        node.measure(View.MeasureSpec.makeMeasureSpec(newW, View.MeasureSpec.EXACTLY),
                                View.MeasureSpec.makeMeasureSpec(nh, View.MeasureSpec.EXACTLY));
                        node.layout(node.getLeft(), node.getTop(), node.getLeft() + newW, node.getBottom());
                        node.invalidate();
                        node.invalidateOutline();
                    }
                }
                next.nodes.add(new ShrunkNode(node, nodeNatW, newW, origRightInset, isTitle, origEllipsize, origMaxLines, origMaxWidth));
            }
        } finally {
            sApplyingShrink = false;
        }

        View.OnLayoutChangeListener guard = (v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (sApplyingShrink) return;
            PillShrinkState st = sShrinkState;
            if (st == null || st.pillRef.get() != v) return;
            int w = right - left;
            if (w > 0 && w != st.appliedPillWidth) {
                st.naturalPillWidth = w;
                sRenderedCapsuleKey = "";
                if (sResumed) {
                    MAIN.removeCallbacks(SCAN);
                    sScanScheduled = true;
                    MAIN.post(SCAN);
                }
            }
        };
        pill.addOnLayoutChangeListener(guard);
        next.layoutGuard = guard;
        sShrinkState = next;
    }

    private static void restoreShrunkPill() {
        PillShrinkState st = sShrinkState;
        if (st == null) return;
        st.detachListener();
        sShrinkState = null;
        sApplyingShrink = true;
        try {
            for (int i = st.nodes.size() - 1; i >= 0; i--) {
                ShrunkNode node = st.nodes.get(i);
                View v = node.viewRef.get();
                if (v == null || !v.isAttachedToWindow()) continue;
                if (node.isTitle && v instanceof TextView) {
                    TextView tv = (TextView) v;
                    tv.setMaxWidth(node.origMaxWidth);
                    tv.setMaxLines(node.origMaxLines);
                    tv.setEllipsize(node.origEllipsize);
                }
                int h = v.getHeight();
                if (h > 0 && node.naturalWidth > 0 && v.getWidth() == node.appliedWidth) {
                    v.measure(View.MeasureSpec.makeMeasureSpec(node.naturalWidth, View.MeasureSpec.EXACTLY),
                            View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
                    v.layout(v.getLeft(), v.getTop(), v.getLeft() + node.naturalWidth, v.getBottom());
                    v.invalidate();
                    v.invalidateOutline();
                }
            }
        } finally {
            sApplyingShrink = false;
        }
    }

    private static int phaseColor(UiChrome.Palette p, String phase) {
        if ("blocked".equals(phase)) return p.warning;
        return p.accent;
    }

    private static void renderHeaderCapsule(Activity act, ViewGroup decor, String agentId, String botName,
                                            TaskProgressModel.AgentProgressSnapshot snap, ScreenState screen, int topInset) {
        boolean zh = Localize.isChinese(act);
        UiChrome.Palette p = UiChrome.palette(act);
        int done = snap.activeProgress != null ? snap.activeProgress.done
                : (int) snap.tasks.stream().filter(t -> "done".equals(t.status)).count();
        int total = snap.activeProgress != null ? snap.activeProgress.total
                : (int) snap.tasks.stream().filter(t -> !"canceled".equals(t.status)).count();
        String phase = snap.activeProgress != null ? snap.activeProgress.phase
                : (snap.tasks.stream().anyMatch(t -> "for_review".equals(t.status)) ? "blocked" : "working");
        boolean hasStalled = snap.workers.stream().anyMatch(w -> w.stalled);
        String captionPhase = hasStalled ? "stalled" : phase;
        boolean activeSweep = "working".equals(phase) || snap.workers.stream().anyMatch(w -> "running".equals(w.status));

        String firstOpenTitle = "";
        for (TaskProgressModel.TaskItem item : snap.tasks) {
            if (!"done".equals(item.status) && !"canceled".equals(item.status) && !item.title.isEmpty()) {
                firstOpenTitle = item.title;
                break;
            }
        }
        String headlineText = snap.activeProgress != null && !snap.activeProgress.summary.isEmpty()
                ? snap.activeProgress.summary
                : (!firstOpenTitle.isEmpty() ? firstOpenTitle : (zh ? "任务进度" : "Task Progress"));
        boolean hasRunningWorker = snap.workers.stream().anyMatch(w -> "running".equals(w.status));
        String stateLabel = "stalled".equals(captionPhase)
                ? (zh ? "疑似停滞" : "Stalled")
                : "blocked".equals(captionPhase)
                        ? (zh ? "待确认" : "Needs input")
                        : "done".equals(captionPhase)
                                ? (zh ? "已完成" : "Done")
                                : hasRunningWorker
                                        ? (zh ? "后台运行中" : "Running")
                                        : (zh ? "推进中" : "Working");

        Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        textPaint.setTypeface(Typeface.DEFAULT_BOLD);
        textPaint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 11.5f, act.getResources().getDisplayMetrics()));
        float headlineW = textPaint.measureText(headlineText);
        textPaint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 9.5f, act.getResources().getDisplayMetrics()));
        float stateW = textPaint.measureText(stateLabel) + UiChrome.dp(act, 10);
        int desiredCapsuleW = Math.round(Math.max(headlineW, stateW)) + UiChrome.dp(act, 52);
        desiredCapsuleW = Math.max(UiChrome.dp(act, 86), Math.min(UiChrome.dp(act, 148), desiredCapsuleW));

        int[] decorLoc = new int[2];
        decor.getLocationOnScreen(decorLoc);
        int screenW = decor.getWidth() > 0 ? decor.getWidth() : act.getResources().getDisplayMetrics().widthPixels;
        int rowLeft = (screen.botPillLeft > 0 ? screen.botPillLeft : UiChrome.dp(act, 64)) - decorLoc[0];
        int rowRight = (screen.rightControlLeft < Integer.MAX_VALUE
                ? (screen.rightControlLeft - decorLoc[0])
                : (screenW - UiChrome.dp(act, 60))) - UiChrome.dp(act, 6);
        int totalRowW = rowRight - rowLeft;
        int gap = UiChrome.dp(act, 6);
        int naturalPillW = screen.botPillView != null
                ? resolveNaturalPillWidth(screen.botPillView, botName)
                : (screen.botPillRight > screen.botPillLeft ? (screen.botPillRight - screen.botPillLeft) : UiChrome.dp(act, 112));
        if (naturalPillW <= 0) naturalPillW = UiChrome.dp(act, 112);

        TaskProgressModel.InlineHeaderLayout layout = TaskProgressModel.computeInlineHeaderLayout(
                totalRowW, gap, naturalPillW, UiChrome.dp(act, 84),
                desiredCapsuleW, UiChrome.dp(act, 98), UiChrome.dp(act, 86),
                UiChrome.dp(act, 68), UiChrome.dp(act, 78));
        if (!layout.fits) {
            hideOverlay(decor);
            removePopoverImmediate(decor);
            return;
        }

        if (screen.botPillView != null && layout.botPillWidth < naturalPillW - 2) {
            applyPillShrink(act, screen.botPillView, screen.botTitleView, botName, naturalPillW, layout.botPillWidth);
        } else {
            restoreShrunkPill();
        }

        int detectedH = screen.botPillBottom > screen.botPillTop ? (screen.botPillBottom - screen.botPillTop) : 0;
        int pillHeight = detectedH > 0
                ? Math.max(UiChrome.dp(act, 36), Math.min(UiChrome.dp(act, 44), detectedH))
                : UiChrome.dp(act, 40);
        int centerYInDecor = (screen.botPillBottom > screen.botPillTop
                ? (screen.botPillTop + screen.botPillBottom) / 2
                : (topInset + UiChrome.dp(act, 30))) - decorLoc[1];
        int pillTopInDecor = Math.max(topInset + UiChrome.dp(act, 4), centerYInDecor - pillHeight / 2);
        int pillLeftInDecor = rowLeft + layout.botPillWidth + gap;
        int maxAvailW = layout.capsuleWidth;

        String renderKey = agentId + "|" + phase + "|" + captionPhase + "|" + done + "/" + total + "|" + activeSweep
                + "|" + headlineText + "|" + stateLabel + "|" + layout.botPillWidth + "|" + pillLeftInDecor
                + "|" + pillTopInDecor + "|" + pillHeight + "|" + maxAvailW + "|" + p.dark + "|" + sPopoverOpen;
        LinearLayout box = ensureContainer(act, decor);
        if (renderKey.equals(sRenderedCapsuleKey) && box.getVisibility() == View.VISIBLE) {
            return;
        }
        sRenderedCapsuleKey = renderKey;
        Log.i(TAG, "capsule natBotW=" + naturalPillW + " botW=" + layout.botPillWidth
                + " capW=" + layout.capsuleWidth + " left=" + pillLeftInDecor + " rowRight=" + rowRight);

        box.setVisibility(View.VISIBLE);
        box.setGravity(Gravity.START);
        box.setClipChildren(false);
        box.setClipToPadding(false);
        box.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        box.removeAllViews();

        int shadowPad = UiChrome.dp(act, 16);
        box.setPadding(shadowPad, shadowPad, shadowPad, shadowPad);
        box.setBackground(new PillShadowDrawable(
                p, shadowPad, pillHeight / 2f, UiChrome.dp(act, 2.5f), UiChrome.dp(act, 9.5f),
                0x16000000, 0x42000000));

        FrameLayout.LayoutParams flp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.START
        );
        flp.setMargins(pillLeftInDecor - shadowPad, pillTopInDecor - shadowPad, 0, 0);
        box.setLayoutParams(flp);

        boolean compact = maxAvailW < UiChrome.dp(act, 96);
        int padH = UiChrome.dp(act, compact ? 7 : 8);
        int ringSize = UiChrome.dp(act, compact ? 16 : 18);
        int ringGap = UiChrome.dp(act, compact ? 4 : 5);
        int chevSize = UiChrome.dp(act, compact ? 8 : 9);
        int chevGap = UiChrome.dp(act, compact ? 3 : 4);
        int chromeW = padH * 2 + ringSize + ringGap + chevGap + chevSize;

        LinearLayout capsule = new LinearLayout(act);
        capsule.setOrientation(LinearLayout.HORIZONTAL);
        capsule.setGravity(Gravity.CENTER_VERTICAL);
        capsule.setContentDescription("rokbot_task_capsule");
        capsule.setMinimumHeight(pillHeight);
        capsule.setBackground(new TactileCapsuleDrawable(p, sPopoverOpen, pillHeight / 2f));
        capsule.setOutlineProvider(null);
        capsule.setClipToOutline(false);
        capsule.setElevation(0f);
        capsule.setStateListAnimator(null);
        capsule.setPadding(padH, UiChrome.dp(act, 3), padH, UiChrome.dp(act, 3));

        AnimatedProgressRingView ring = new AnimatedProgressRingView(act, total > 0 ? (done / (float) total) : (activeSweep ? 0.35f : 1f), phase, activeSweep, p);
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(ringSize, ringSize);
        rlp.rightMargin = ringGap;
        capsule.addView(ring, rlp);

        // Two-line inner stack: concise task headline on top, state-animated micro-label underneath
        LinearLayout textStack = new LinearLayout(act);
        textStack.setOrientation(LinearLayout.VERTICAL);
        textStack.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);

        int maxStackTextW = Math.max(UiChrome.dp(act, 24), maxAvailW - chromeW);
        TextView headlineTv = new TextView(act);
        headlineTv.setText(headlineText);
        headlineTv.setTextColor(p.textPrimary);
        headlineTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        headlineTv.setTypeface(Typeface.DEFAULT_BOLD);
        headlineTv.setIncludeFontPadding(false);
        headlineTv.setSingleLine(true);
        headlineTv.setEllipsize(TextUtils.TruncateAt.END);
        headlineTv.setMaxWidth(maxStackTextW);
        textStack.addView(headlineTv);

        LinearLayout captionRow = new LinearLayout(act);
        captionRow.setOrientation(LinearLayout.HORIZONTAL);
        captionRow.setGravity(Gravity.CENTER_VERTICAL);
        CaptionStatusDotView dotView = new CaptionStatusDotView(act, captionPhase, p);
        int dotSize = UiChrome.dp(act, 7);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dotSize, dotSize);
        dotLp.rightMargin = UiChrome.dp(act, 3);
        captionRow.addView(dotView, dotLp);

        CaptionTextView capTv = new CaptionTextView(act, captionPhase, p);
        capTv.setText(stateLabel);
        capTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
        capTv.setTypeface(Typeface.DEFAULT_BOLD);
        capTv.setIncludeFontPadding(false);
        capTv.setSingleLine(true);
        capTv.setEllipsize(TextUtils.TruncateAt.END);
        capTv.setMaxWidth(Math.max(UiChrome.dp(act, 18), maxStackTextW - UiChrome.dp(act, 10)));
        captionRow.addView(capTv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout.LayoutParams crLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        crLp.topMargin = UiChrome.dp(act, 1);
        textStack.addView(captionRow, crLp);
        capsule.addView(textStack, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        ChevronIconView chev = new ChevronIconView(act, p.textSecondary, sPopoverOpen);
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(chevSize, chevSize);
        clp.leftMargin = chevGap;
        capsule.addView(chev, clp);

        applyTactilePressPhysics(capsule, () -> {
            if (sPopoverOpen) {
                dismissPopover(decor, capsule, chev);
            } else {
                showPopover(act, decor, agentId, botName, snap, capsule, chev);
            }
        });

        LinearLayout.LayoutParams capLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, pillHeight);
        box.addView(capsule, capLp);
    }

    private static void applyTactilePressPhysics(View view, Runnable onClick) {
        view.setClickable(true);
        view.setOnTouchListener((v, ev) -> {
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    v.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                    v.animate().cancel();
                    v.animate().scaleX(0.93f).scaleY(0.93f).setDuration(85L)
                            .setInterpolator(new AccelerateInterpolator(1.2f)).start();
                    break;
                case MotionEvent.ACTION_UP:
                    v.animate().cancel();
                    v.animate().scaleX(1f).scaleY(1f).setDuration(220L)
                            .setInterpolator(new OvershootInterpolator(1.6f)).start();
                    if (ev.getX() >= 0 && ev.getX() <= v.getWidth() && ev.getY() >= 0 && ev.getY() <= v.getHeight()) {
                        onClick.run();
                    }
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    v.animate().cancel();
                    v.animate().scaleX(1f).scaleY(1f).setDuration(180L).start();
                    break;
            }
            return true;
        });
    }

    private static void showPopover(Activity act, ViewGroup decor, String agentId, String botName,
                                    TaskProgressModel.AgentProgressSnapshot snap,
                                    View capsule, ChevronIconView chev) {
        removePopoverImmediate(decor);
        sPopoverOpen = true;
        sRenderedCapsuleKey = "";
        if (chev != null) chev.animateExpanded(true);

        UiChrome.Palette p = UiChrome.palette(act);
        FrameLayout layer = new FrameLayout(act);
        layer.setTag(POPOVER_TAG);
        layer.setClipChildren(false);
        layer.setClipToPadding(false);

        // Transparent outside-tap catcher (no dimming scrim overlay)
        View scrim = new View(act);
        scrim.setBackgroundColor(Color.TRANSPARENT);
        scrim.setOnClickListener(v -> dismissPopover(decor, capsule, chev));
        layer.addView(scrim, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        int[] capLoc = new int[2];
        int[] decLoc = new int[2];
        capsule.getLocationOnScreen(capLoc);
        decor.getLocationOnScreen(decLoc);
        int screenW = decor.getWidth() > 0 ? decor.getWidth() : act.getResources().getDisplayMetrics().widthPixels;
        int cardW = Math.min(UiChrome.dp(act, 276), Math.max(UiChrome.dp(act, 236), screenW - UiChrome.dp(act, 92)));
        int capCenterX = (capLoc[0] - decLoc[0]) + capsule.getWidth() / 2;
        int cardLeft = Math.max(UiChrome.dp(act, 14), Math.min(screenW - cardW - UiChrome.dp(act, 14), capCenterX - cardW / 2));
        int topPos = (capLoc[1] - decLoc[1]) + capsule.getHeight() + UiChrome.dp(act, 8);
        int cardRadius = UiChrome.dp(act, 16);

        int cardShadowPad = UiChrome.dp(act, 18);
        FrameLayout cardWrap = new FrameLayout(act);
        cardWrap.setClipChildren(false);
        cardWrap.setClipToPadding(false);
        cardWrap.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        cardWrap.setPadding(cardShadowPad, cardShadowPad, cardShadowPad, cardShadowPad);
        cardWrap.setBackground(new PillShadowDrawable(
                p, cardShadowPad, cardRadius, UiChrome.dp(act, 6), UiChrome.dp(act, 13),
                0x20000000, 0x58000000));

        LinearLayout card = new LinearLayout(act);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setTag(cardW);
        card.setBackground(new TactilePopoverDrawable(p, cardRadius));
        card.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View view, android.graphics.Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), cardRadius);
            }
        });
        card.setClipToOutline(true);
        card.setElevation(0f);
        card.setClickable(true); // absorb taps inside card

        populatePopoverCard(act, decor, card, agentId, botName, snap, cardW);
        cardWrap.addView(card, new FrameLayout.LayoutParams(cardW, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout.LayoutParams clp = new FrameLayout.LayoutParams(
                cardW + cardShadowPad * 2, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        clp.setMargins(cardLeft - cardShadowPad, topPos - cardShadowPad, 0, 0);
        layer.addView(cardWrap, clp);

        decor.addView(layer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        int pivotX = Math.max(UiChrome.dp(act, 24), Math.min(cardW - UiChrome.dp(act, 24), capCenterX - cardLeft)) + cardShadowPad;
        cardWrap.setPivotX(pivotX);
        cardWrap.setPivotY(cardShadowPad);
        cardWrap.setAlpha(0f);
        cardWrap.setScaleX(0.90f);
        cardWrap.setScaleY(0.90f);
        cardWrap.setTranslationY(-UiChrome.dp(act, 10));

        cardWrap.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .translationY(0f)
                .setDuration(260L)
                .setInterpolator(new PathInterpolator(0.22f, 1f, 0.36f, 1f))
                .start();
    }

    private static void dismissPopover(ViewGroup decor, View capsule, ChevronIconView chev) {
        sPopoverOpen = false;
        sRenderedCapsuleKey = "";
        if (chev != null) chev.animateExpanded(false);
        if (capsule != null) {
            capsule.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        }
        View existing = decor.findViewWithTag(POPOVER_TAG);
        if (!(existing instanceof ViewGroup)) return;
        ViewGroup layer = (ViewGroup) existing;
        View scrim = layer.getChildCount() > 0 ? layer.getChildAt(0) : null;
        View cardWrap = layer.getChildCount() > 1 ? layer.getChildAt(1) : null;
        if (scrim != null) scrim.animate().alpha(0f).setDuration(170L).start();
        if (cardWrap != null) {
            cardWrap.animate()
                    .alpha(0f)
                    .scaleX(0.91f)
                    .scaleY(0.91f)
                    .translationY(-UiChrome.dp(decor.getContext(), 10))
                    .setDuration(170L)
                    .setInterpolator(new AccelerateInterpolator(1.3f))
                    .setListener(new AnimatorListenerAdapter() {
                        @Override public void onAnimationEnd(Animator animation) {
                            if (layer.getParent() instanceof ViewGroup) {
                                ((ViewGroup) layer.getParent()).removeView(layer);
                            }
                        }
                    })
                    .start();
        } else {
            decor.removeView(layer);
        }
    }

    private static void refreshOpenPopoverContent(Activity act, ViewGroup decor, String agentId,
                                                  TaskProgressModel.AgentProgressSnapshot snap) {
        View existing = decor.findViewWithTag(POPOVER_TAG);
        if (!(existing instanceof ViewGroup)) return;
        ViewGroup layer = (ViewGroup) existing;
        if (layer.getChildCount() < 2 || !(layer.getChildAt(1) instanceof ViewGroup)) return;
        ViewGroup wrap = (ViewGroup) layer.getChildAt(1);
        LinearLayout card = wrap instanceof LinearLayout
                ? (LinearLayout) wrap
                : (wrap.getChildCount() > 0 && wrap.getChildAt(0) instanceof LinearLayout ? (LinearLayout) wrap.getChildAt(0) : null);
        if (card == null) return;
        int cardW = card.getTag() instanceof Integer ? (Integer) card.getTag()
                : UiChrome.dp(act, 276);
        populatePopoverCard(act, decor, card, agentId, sLastBotName, snap, cardW);
    }

    private static void populatePopoverCard(Activity act, ViewGroup decor, LinearLayout card, String agentId,
                                            String botName, TaskProgressModel.AgentProgressSnapshot snap, int cardW) {
        boolean zh = Localize.isChinese(act);
        UiChrome.Palette p = UiChrome.palette(act);
        card.removeAllViews();

        int done = snap.activeProgress != null ? snap.activeProgress.done
                : (int) snap.tasks.stream().filter(t -> "done".equals(t.status)).count();
        int total = snap.activeProgress != null ? snap.activeProgress.total
                : (int) snap.tasks.stream().filter(t -> !"canceled".equals(t.status)).count();
        String phase = snap.activeProgress != null ? snap.activeProgress.phase
                : (snap.tasks.stream().anyMatch(t -> "for_review".equals(t.status)) ? "blocked" : "working");
        boolean activeSweep = "working".equals(phase) || snap.workers.stream().anyMatch(w -> "running".equals(w.status));
        int accent = phaseColor(p, phase);
        int pct = total > 0 ? Math.max(0, Math.min(100, Math.round(done * 100f / total))) : (activeSweep ? 38 : 100);

        // Ultra-compact 1-line Header
        LinearLayout head = new LinearLayout(act);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(UiChrome.dp(act, 11), UiChrome.dp(act, 8), UiChrome.dp(act, 9), UiChrome.dp(act, 6));

        AnimatedProgressRingView ring = new AnimatedProgressRingView(act,
                total > 0 ? (done / (float) total) : (activeSweep ? 0.35f : 1f), phase, activeSweep, p);
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(UiChrome.dp(act, 18), UiChrome.dp(act, 18));
        rlp.rightMargin = UiChrome.dp(act, 7);
        head.addView(ring, rlp);

        TextView title = new TextView(act);
        String summaryTitle = (snap.activeProgress != null && !snap.activeProgress.summary.isEmpty())
                ? snap.activeProgress.summary
                : (zh ? "当前任务进度" : "Active Task Progress");
        title.setText(summaryTitle);
        title.setTextColor(p.textPrimary);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        head.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        View closeBtn = UiChrome.makeVectorIconButton(act, "close", "close_progress_popover", p,
                v -> dismissPopover(decor, decor.findViewWithTag(OVERLAY_TAG), null));
        LinearLayout.LayoutParams clp = (LinearLayout.LayoutParams) closeBtn.getLayoutParams();
        clp.width = UiChrome.dp(act, 24);
        clp.height = UiChrome.dp(act, 24);
        clp.leftMargin = UiChrome.dp(act, 6);
        closeBtn.setLayoutParams(clp);
        head.addView(closeBtn);
        card.addView(head);

        // Thin recessed progress track
        FrameLayout trackWrap = new FrameLayout(act);
        int trackBg = p.dark ? 0x26FFFFFF : 0x140F172A;
        trackWrap.setBackground(UiChrome.roundRect(trackBg, UiChrome.dp(act, 2), 0, 0));
        View fill = new View(act);
        fill.setBackground(UiChrome.roundRect(accent, UiChrome.dp(act, 2), 0, 0));
        int fullTrackW = Math.max(UiChrome.dp(act, 140), cardW - UiChrome.dp(act, 22));
        int fillW = Math.max(UiChrome.dp(act, 10), Math.round(fullTrackW * (pct / 100f)));
        trackWrap.addView(fill, new FrameLayout.LayoutParams(fillW, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout.LayoutParams trLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, UiChrome.dp(act, 2.5f));
        trLp.setMargins(UiChrome.dp(act, 11), 0, UiChrome.dp(act, 11), UiChrome.dp(act, 6));
        card.addView(trackWrap, trLp);

        // Compact scrollable tasks & workers list (true max-height without excess blank padding)
        final int maxBodyH = Math.round(act.getResources().getDisplayMetrics().heightPixels * 0.25f);
        ScrollView bodyScroll = new ScrollView(act) {
            @Override protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
                super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(maxBodyH, MeasureSpec.AT_MOST));
            }
        };
        bodyScroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        LinearLayout body = new LinearLayout(act);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(UiChrome.dp(act, 9), UiChrome.dp(act, 1), UiChrome.dp(act, 9), UiChrome.dp(act, 6));

        for (TaskProgressModel.TaskItem item : snap.tasks) {
            LinearLayout row = new LinearLayout(act);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setContentDescription(TaskProgressModel.statusLabel(item.status, zh));
            row.setBackground(UiChrome.roundRect(p.bgSurface2, UiChrome.dp(act, 9), 0, 0));
            row.setPadding(UiChrome.dp(act, 8), UiChrome.dp(act, 5), UiChrome.dp(act, 8), UiChrome.dp(act, 5));
            LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rowLp.bottomMargin = UiChrome.dp(act, 3);

            boolean isDone = "done".equals(item.status);
            boolean isCanceled = "canceled".equals(item.status);
            boolean showNote = !item.notes.isEmpty()
                    && ("for_review".equals(item.status) || "in_progress".equals(item.status));

            TaskStatusIconView statusIcon = new TaskStatusIconView(act, item.status, p);
            int iconSize = UiChrome.dp(act, 17);
            LinearLayout.LayoutParams chkLp = new LinearLayout.LayoutParams(iconSize, iconSize);
            chkLp.rightMargin = UiChrome.dp(act, 6);
            row.addView(statusIcon, chkLp);

            LinearLayout copy = new LinearLayout(act);
            copy.setOrientation(LinearLayout.VERTICAL);
            TextView tvTitle = new TextView(act);
            tvTitle.setText(item.title.isEmpty() ? item.key : item.title);
            tvTitle.setTextColor(p.textPrimary);
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
            tvTitle.setSingleLine(true);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            if (isDone) tvTitle.setAlpha(0.68f);
            if (isCanceled) {
                tvTitle.setAlpha(0.55f);
                tvTitle.setPaintFlags(tvTitle.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
            }
            copy.addView(tvTitle);
            if (showNote) {
                TextView tvNotes = new TextView(act);
                tvNotes.setText(item.notes);
                tvNotes.setTextColor(p.textSecondary);
                tvNotes.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
                tvNotes.setSingleLine(true);
                tvNotes.setEllipsize(TextUtils.TruncateAt.END);
                copy.addView(tvNotes);
            }
            row.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

            row.setOnClickListener(v -> {
                v.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                String nextStatus = isDone ? "in_progress" : "done";
                IO.execute(() -> {
                    try {
                        JSONObject req = new JSONObject()
                                .put("op", "update")
                                .put("key", item.key)
                                .put("status", nextStatus);
                        JSONObject res = HostApiClient.mutateAgentTask(act.getApplicationContext(), agentId, req);
                        TaskProgressModel.AgentProgressSnapshot updated = TaskProgressModel.parseSnapshot(res);
                        if (updated != null) {
                            CACHE.put(agentId, updated);
                            MAIN.post(() -> {
                                sRenderedCapsuleKey = "";
                                scheduleScan(0L);
                                refreshOpenPopoverContent(act, decor, agentId, updated);
                            });
                        }
                    } catch (Throwable err) {
                        MAIN.post(() -> Toast.makeText(act, err.getMessage(), Toast.LENGTH_SHORT).show());
                    }
                });
            });
            body.addView(row, rowLp);
        }

        if (!snap.workers.isEmpty()) {
            if (!snap.tasks.isEmpty()) {
                View sep = new View(act);
                sep.setBackgroundColor(p.border);
                LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1);
                sLp.setMargins(UiChrome.dp(act, 2), UiChrome.dp(act, 2), UiChrome.dp(act, 2), UiChrome.dp(act, 4));
                body.addView(sep, sLp);
            }

            for (TaskProgressModel.WorkerItem w : snap.workers) {
                LinearLayout wRow = new LinearLayout(act);
                wRow.setOrientation(LinearLayout.HORIZONTAL);
                wRow.setGravity(Gravity.CENTER_VERTICAL);
                wRow.setBackground(UiChrome.roundRect(p.bgSurface2, UiChrome.dp(act, 9), 0, 0));
                wRow.setPadding(UiChrome.dp(act, 8), UiChrome.dp(act, 5), UiChrome.dp(act, 8), UiChrome.dp(act, 5));
                LinearLayout.LayoutParams wLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                wLp.bottomMargin = UiChrome.dp(act, 3);

                View pulseDot = new View(act);
                int dotSz = UiChrome.dp(act, 6.5f);
                pulseDot.setBackground(UiChrome.circle(w.stalled ? p.warning : p.accent, 0, 0));
                LinearLayout.LayoutParams dLp = new LinearLayout.LayoutParams(dotSz, dotSz);
                dLp.rightMargin = UiChrome.dp(act, 6);
                wRow.addView(pulseDot, dLp);

                LinearLayout wCopy = new LinearLayout(act);
                wCopy.setOrientation(LinearLayout.VERTICAL);
                TextView wTitle = new TextView(act);
                wTitle.setText("[" + w.kind + "] " + (w.title.isEmpty() ? w.workId : w.title));
                wTitle.setTextColor(p.textPrimary);
                wTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                wTitle.setTypeface(Typeface.DEFAULT_BOLD);
                wTitle.setSingleLine(true);
                wTitle.setEllipsize(TextUtils.TruncateAt.END);
                wCopy.addView(wTitle);

                TextView wMeta = new TextView(act);
                wMeta.setText(TaskProgressModel.formatDuration(w.elapsedMs, zh)
                        + " · " + w.toolCallCount + (zh ? " 次调用" : " calls"));
                wMeta.setTextColor(w.stalled ? p.warning : p.textSecondary);
                wMeta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
                wMeta.setSingleLine(true);
                wMeta.setEllipsize(TextUtils.TruncateAt.END);
                wCopy.addView(wMeta);
                wRow.addView(wCopy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
                body.addView(wRow, wLp);
            }
        }

        bodyScroll.addView(body);
        card.addView(bodyScroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        // Hairline divider + Simplified circular icon-only footer
        View footerDivider = new View(act);
        footerDivider.setBackgroundColor(p.border);
        card.addView(footerDivider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1));

        LinearLayout footer = new LinearLayout(act);
        footer.setOrientation(LinearLayout.HORIZONTAL);
        footer.setGravity(Gravity.CENTER_VERTICAL);
        footer.setPadding(UiChrome.dp(act, 10), UiChrome.dp(act, 6), UiChrome.dp(act, 10), UiChrome.dp(act, 7));

        PopoverActionIconButton nudgeBtn = new PopoverActionIconButton(act, "ping", true, p,
                zh ? "催进度" : "Ask update", v -> triggerNudgeAsync(act, agentId, "status", ""));
        PopoverActionIconButton resumeBtn = new PopoverActionIconButton(act, "resume", false, p,
                zh ? "继续推进" : "Resume", v -> triggerNudgeAsync(act, agentId, "resume", ""));
        PopoverActionIconButton proactiveBtn = new PopoverActionIconButton(act, "proactive", false, p,
                zh ? "主动互动" : "Proactive", v -> {
            dismissPopover(decor, decor.findViewWithTag(OVERLAY_TAG), null);
            Intent i = new Intent(act, ProactiveSettingsActivity.class);
            i.putExtra(ProactiveSettingsActivity.EXTRA_AGENT_ID, agentId);
            if (!botName.isEmpty()) i.putExtra(ProactiveSettingsActivity.EXTRA_AGENT_NAME, botName);
            act.startActivity(i);
        });
        PopoverActionIconButton boardBtn = new PopoverActionIconButton(act, "board", false, p,
                zh ? "完整看板" : "Full board", v -> {
            dismissPopover(decor, decor.findViewWithTag(OVERLAY_TAG), null);
            Intent i = new Intent(act, TaskProgressActivity.class);
            i.putExtra(TaskProgressActivity.EXTRA_AGENT_ID, agentId);
            if (!botName.isEmpty()) i.putExtra(TaskProgressActivity.EXTRA_AGENT_NAME, botName);
            act.startActivity(i);
        });

        int iconBtnSz = UiChrome.dp(act, 30);
        LinearLayout.LayoutParams bFirst = new LinearLayout.LayoutParams(iconBtnSz, iconBtnSz);
        LinearLayout.LayoutParams bGap = new LinearLayout.LayoutParams(iconBtnSz, iconBtnSz);
        bGap.leftMargin = UiChrome.dp(act, 8);
        footer.addView(nudgeBtn, bFirst);
        footer.addView(resumeBtn, bGap);
        footer.addView(proactiveBtn, bGap);
        footer.addView(boardBtn, bGap);

        View spacer = new View(act);
        footer.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));
        TextView pctNote = new TextView(act);
        pctNote.setText(pct + "%");
        pctNote.setTextColor(p.textMuted);
        pctNote.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        pctNote.setTypeface(Typeface.DEFAULT_BOLD);
        footer.addView(pctNote);
        card.addView(footer);
    }

    private static void triggerNudgeAsync(Activity act, String agentId, String kind, String workId) {
        boolean zh = Localize.isChinese(act);
        IO.execute(() -> {
            try {
                JSONObject req = new JSONObject().put("kind", kind);
                if (workId != null && !workId.isEmpty()) req.put("workId", workId);
                JSONObject res = HostApiClient.nudgeAgentTask(act.getApplicationContext(), agentId, req);
                TaskProgressModel.AgentProgressSnapshot updated = TaskProgressModel.parseSnapshot(res);
                if (updated != null) CACHE.put(agentId, updated);
                MAIN.post(() -> {
                    Toast.makeText(act, zh ? "已向 Bot 发送进度指令" : "Nudge sent to Bot", Toast.LENGTH_SHORT).show();
                    sRenderedCapsuleKey = "";
                    scheduleScan(0L);
                });
            } catch (Throwable err) {
                MAIN.post(() -> Toast.makeText(act, err.getMessage(), Toast.LENGTH_SHORT).show());
            }
        });
    }

    /** Native RokBot floating glass pill drawable matching `<`, Bot name, and `...`. */
    private static final class TactileCapsuleDrawable extends Drawable {
        private final UiChrome.Palette palette;
        private final boolean open;
        private final float radiusPx;
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        TactileCapsuleDrawable(UiChrome.Palette p, boolean open, float radiusPx) {
            this.palette = p;
            this.open = open;
            this.radiusPx = radiusPx;
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(1f);
        }

        @Override public void draw(Canvas canvas) {
            Rect b = getBounds();
            if (b.width() <= 0 || b.height() <= 0) return;
            RectF r = new RectF(b.left + 0.5f, b.top + 0.5f, b.right - 0.5f, b.bottom - 0.5f);
            fillPaint.setColor(palette.dark ? 0xFF2C2C2E : 0xFFFFFFFF);
            canvas.drawRoundRect(r, radiusPx, radiusPx, fillPaint);

            int rim = open
                    ? (palette.dark ? 0x3CFCFCFC : 0x28141414)
                    : (palette.dark ? 0x26FCFCFC : 0x16141414);
            borderPaint.setColor(rim);
            canvas.drawRoundRect(r, radiusPx, radiusPx, borderPaint);
        }

        @Override public void setAlpha(int alpha) {}
        @Override public void setColorFilter(ColorFilter cf) {}
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Soft Gaussian shadow matching React Native Fabric's top header pill shadows without box clipping. */
    private static final class PillShadowDrawable extends Drawable {
        private final UiChrome.Palette palette;
        private final float padPx;
        private final float radiusPx;
        private final float dyPx;
        private final int lightColor;
        private final int darkColor;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        PillShadowDrawable(UiChrome.Palette p, float padPx, float radiusPx, float dyPx, float blurPx,
                           int lightColor, int darkColor) {
            this.palette = p;
            this.padPx = padPx;
            this.radiusPx = radiusPx;
            this.dyPx = dyPx;
            this.lightColor = lightColor;
            this.darkColor = darkColor;
            paint.setStyle(Paint.Style.FILL);
            if (blurPx > 0.5f) {
                paint.setMaskFilter(new BlurMaskFilter(blurPx, BlurMaskFilter.Blur.NORMAL));
            }
        }

        @Override public void draw(Canvas canvas) {
            Rect b = getBounds();
            if (b.width() <= padPx * 2f || b.height() <= padPx * 2f) return;
            paint.setColor(palette.dark ? darkColor : lightColor);
            RectF r = new RectF(b.left + padPx, b.top + padPx + dyPx, b.right - padPx, b.bottom - padPx + dyPx);
            canvas.drawRoundRect(r, radiusPx, radiusPx, paint);
        }

        @Override public void setAlpha(int alpha) {}
        @Override public void setColorFilter(ColorFilter cf) {}
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Native Android sheet card drawable matching UiChrome cards. */
    private static final class TactilePopoverDrawable extends Drawable {
        private final UiChrome.Palette palette;
        private final float radiusPx;
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        TactilePopoverDrawable(UiChrome.Palette p, float radiusPx) {
            this.palette = p;
            this.radiusPx = radiusPx;
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(1.2f);
        }

        @Override public void draw(Canvas canvas) {
            Rect b = getBounds();
            if (b.width() <= 0 || b.height() <= 0) return;
            RectF r = new RectF(b.left + 0.6f, b.top + 0.6f, b.right - 0.6f, b.bottom - 0.6f);
            fillPaint.setColor(palette.bgCard);
            canvas.drawRoundRect(r, radiusPx, radiusPx, fillPaint);

            borderPaint.setColor(palette.dark ? palette.border : 0x18141414);
            canvas.drawRoundRect(r, radiusPx, radiusPx, borderPaint);
        }

        @Override public void setAlpha(int alpha) {}
        @Override public void setColorFilter(ColorFilter cf) {}
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Radial animated SVG-style progress ring with recessed track + orbital sweep for active work. */
    private static final class AnimatedProgressRingView extends View {
        private final float fraction;
        private final String phase;
        private final boolean spin;
        private final UiChrome.Palette palette;
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint sweepPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float angle = 0f;
        private ValueAnimator anim;

        AnimatedProgressRingView(Context ctx, float fraction, String phase, boolean spin, UiChrome.Palette p) {
            super(ctx);
            this.fraction = Math.max(0f, Math.min(1f, fraction));
            this.phase = phase;
            this.spin = spin;
            this.palette = p;
            int color = phaseColor(p, phase);
            trackPaint.setStyle(Paint.Style.STROKE);
            trackPaint.setColor(p.dark ? 0x2EFFFFFF : 0x1E0F172A);
            arcPaint.setStyle(Paint.Style.STROKE);
            arcPaint.setStrokeCap(Paint.Cap.ROUND);
            arcPaint.setColor(color);
            sweepPaint.setStyle(Paint.Style.STROKE);
            sweepPaint.setStrokeCap(Paint.Cap.ROUND);
            sweepPaint.setColor((color & 0x00FFFFFF) | 0xAA000000);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (spin && anim == null) {
                anim = ValueAnimator.ofFloat(0f, 360f);
                anim.setDuration(1200L);
                anim.setRepeatCount(ValueAnimator.INFINITE);
                anim.setInterpolator(new LinearInterpolator());
                anim.addUpdateListener(a -> {
                    angle = (float) a.getAnimatedValue();
                    invalidate();
                });
                anim.start();
            }
        }

        @Override protected void onDetachedFromWindow() {
            if (anim != null) {
                anim.cancel();
                anim = null;
            }
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            float stroke = Math.max(3f, Math.min(w, h) * 0.145f);
            trackPaint.setStrokeWidth(stroke);
            arcPaint.setStrokeWidth(stroke);
            sweepPaint.setStrokeWidth(stroke);

            float pad = stroke * 0.8f;
            RectF oval = new RectF(pad, pad, w - pad, h - pad);
            canvas.drawArc(oval, 0f, 360f, false, trackPaint);
            float sweep = Math.max(20f, 360f * fraction);
            canvas.drawArc(oval, -90f, sweep, false, arcPaint);
            if (spin) {
                canvas.drawArc(oval, angle - 90f, 68f, false, sweepPaint);
            }
            if ("done".equals(phase)) {
                float cx = w * 0.5f, cy = h * 0.5f, r = Math.min(w, h) * 0.2f;
                Path chk = new Path();
                chk.moveTo(cx - r * 0.65f, cy);
                chk.lineTo(cx - r * 0.12f, cy + r * 0.52f);
                chk.lineTo(cx + r * 0.72f, cy - r * 0.45f);
                arcPaint.setStrokeWidth(Math.max(2.4f, stroke * 0.8f));
                canvas.drawPath(chk, arcPaint);
            }
        }
    }

    /** Crisp rotating chevron indicator for the progress capsule. */
    private static final class ChevronIconView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float rotationDeg;

        ChevronIconView(Context ctx, int color, boolean expanded) {
            super(ctx);
            this.rotationDeg = expanded ? 180f : 0f;
            setRotation(rotationDeg);
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
            paint.setStrokeWidth(Math.max(2.5f, UiChrome.dp(ctx, 1.6f)));
        }

        void animateExpanded(boolean expanded) {
            float target = expanded ? 180f : 0f;
            if (Math.abs(target - rotationDeg) < 1f) return;
            rotationDeg = target;
            animate().rotation(target).setDuration(230L).setInterpolator(new OvershootInterpolator(1.2f)).start();
        }

        @Override protected void onDraw(Canvas canvas) {
            int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            float cx = w * 0.5f, cy = h * 0.52f, r = Math.min(w, h) * 0.28f;
            Path p = new Path();
            p.moveTo(cx - r, cy - r * 0.45f);
            p.lineTo(cx, cy + r * 0.55f);
            p.lineTo(cx + r, cy - r * 0.45f);
            canvas.drawPath(p, paint);
        }
    }

    /** Compact icon-only indicator for task status (done check, review alert, active spinner, queued dashed, canceled). */
    static final class TaskStatusIconView extends View {
        private final String status;
        private final UiChrome.Palette palette;
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint markPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float spinAngle = 0f;
        private ValueAnimator anim;

        TaskStatusIconView(Context ctx, String status, UiChrome.Palette p) {
            super(ctx);
            this.status = status != null ? status : "queued";
            this.palette = p;
            fillPaint.setStyle(Paint.Style.FILL);
            strokePaint.setStyle(Paint.Style.STROKE);
            strokePaint.setStrokeCap(Paint.Cap.ROUND);
            markPaint.setStyle(Paint.Style.STROKE);
            markPaint.setStrokeCap(Paint.Cap.ROUND);
            markPaint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if ("in_progress".equals(status) && anim == null) {
                anim = ValueAnimator.ofFloat(0f, 360f);
                anim.setDuration(1100L);
                anim.setRepeatCount(ValueAnimator.INFINITE);
                anim.setInterpolator(new LinearInterpolator());
                anim.addUpdateListener(a -> {
                    spinAngle = (float) a.getAnimatedValue();
                    invalidate();
                });
                anim.start();
            }
        }

        @Override protected void onDetachedFromWindow() {
            if (anim != null) {
                anim.cancel();
                anim = null;
            }
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            float cx = w * 0.5f, cy = h * 0.5f;
            float r = Math.min(w, h) * 0.42f;
            float sw = Math.max(2f, r * 0.22f);

            if ("done".equals(status)) {
                fillPaint.setColor(palette.accent);
                canvas.drawCircle(cx, cy, r, fillPaint);
                markPaint.setColor(palette.accentText);
                markPaint.setStrokeWidth(sw * 1.05f);
                Path chk = new Path();
                chk.moveTo(cx - r * 0.42f, cy + r * 0.03f);
                chk.lineTo(cx - r * 0.10f, cy + r * 0.36f);
                chk.lineTo(cx + r * 0.46f, cy - r * 0.30f);
                canvas.drawPath(chk, markPaint);
                return;
            }

            if ("for_review".equals(status)) {
                fillPaint.setColor(0x22D97706);
                canvas.drawCircle(cx, cy, r, fillPaint);
                strokePaint.setColor(palette.warning);
                strokePaint.setStrokeWidth(sw * 0.85f);
                strokePaint.setPathEffect(null);
                canvas.drawCircle(cx, cy, r - sw * 0.3f, strokePaint);
                markPaint.setColor(palette.warning);
                markPaint.setStrokeWidth(sw * 1.05f);
                canvas.drawLine(cx, cy - r * 0.42f, cx, cy + r * 0.06f, markPaint);
                fillPaint.setColor(palette.warning);
                canvas.drawCircle(cx, cy + r * 0.38f, Math.max(1.5f, sw * 0.62f), fillPaint);
                return;
            }

            if ("in_progress".equals(status)) {
                strokePaint.setPathEffect(null);
                strokePaint.setStrokeWidth(sw * 0.9f);
                strokePaint.setColor(palette.dark ? 0x2EFFFFFF : 0x1E141414);
                RectF oval = new RectF(cx - r * 0.88f, cy - r * 0.88f, cx + r * 0.88f, cy + r * 0.88f);
                canvas.drawArc(oval, 0f, 360f, false, strokePaint);
                strokePaint.setColor(palette.accent);
                canvas.drawArc(oval, spinAngle - 90f, 118f, false, strokePaint);
                return;
            }

            if ("canceled".equals(status)) {
                strokePaint.setPathEffect(null);
                strokePaint.setStrokeWidth(sw * 0.8f);
                strokePaint.setColor(palette.dark ? 0x38FFFFFF : 0x32141414);
                canvas.drawCircle(cx, cy, r * 0.88f, strokePaint);
                markPaint.setColor(palette.textMuted);
                markPaint.setStrokeWidth(sw * 0.85f);
                float d = r * 0.34f;
                canvas.drawLine(cx - d, cy - d, cx + d, cy + d, markPaint);
                canvas.drawLine(cx + d, cy - d, cx - d, cy + d, markPaint);
                return;
            }

            // queued
            strokePaint.setColor(palette.dark ? 0x55FFFFFF : 0x52141414);
            strokePaint.setStrokeWidth(sw * 0.8f);
            float dash = Math.max(3f, r * 0.32f);
            strokePaint.setPathEffect(new DashPathEffect(new float[]{dash, dash}, 0f));
            canvas.drawCircle(cx, cy, r * 0.86f, strokePaint);
        }
    }

    /** State-aware micro indicator beside the caption beneath the header capsule. */
    private static final class CaptionStatusDotView extends View {
        private final String phase;
        private final UiChrome.Palette palette;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float t = 0f;
        private ValueAnimator anim;

        CaptionStatusDotView(Context ctx, String phase, UiChrome.Palette p) {
            super(ctx);
            this.phase = phase != null ? phase : "working";
            this.palette = p;
            paint.setStyle(Paint.Style.FILL);
            ringPaint.setStyle(Paint.Style.STROKE);
            ringPaint.setStrokeCap(Paint.Cap.ROUND);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!"done".equals(phase) && anim == null) {
                anim = ValueAnimator.ofFloat(0f, 1f);
                anim.setDuration("blocked".equals(phase) ? 1600L : 1300L);
                anim.setRepeatCount(ValueAnimator.INFINITE);
                anim.setRepeatMode("blocked".equals(phase) ? ValueAnimator.RESTART : ValueAnimator.REVERSE);
                anim.addUpdateListener(a -> {
                    t = (float) a.getAnimatedValue();
                    invalidate();
                });
                anim.start();
            }
        }

        @Override protected void onDetachedFromWindow() {
            if (anim != null) {
                anim.cancel();
                anim = null;
            }
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            float cx = w * 0.5f, cy = h * 0.5f;
            float r = Math.min(w, h) * 0.25f;

            if ("done".equals(phase)) {
                ringPaint.setColor(palette.textSecondary);
                ringPaint.setStrokeWidth(Math.max(2f, w * 0.14f));
                Path chk = new Path();
                chk.moveTo(cx - r * 1.15f, cy + r * 0.05f);
                chk.lineTo(cx - r * 0.2f, cy + r * 0.95f);
                chk.lineTo(cx + r * 1.25f, cy - r * 0.85f);
                canvas.drawPath(chk, ringPaint);
                return;
            }

            if ("blocked".equals(phase)) {
                int c = palette.dark ? 0xFFFBBF24 : 0xFFD97706;
                ringPaint.setColor(c);
                ringPaint.setStrokeWidth(Math.max(1.5f, w * 0.10f));
                ringPaint.setAlpha(Math.round(180 * (1f - t)));
                canvas.drawCircle(cx, cy, r * (1f + t * 0.85f), ringPaint);
                paint.setColor(c);
                paint.setAlpha(255);
                canvas.drawCircle(cx, cy, r, paint);
                return;
            }

            if ("stalled".equals(phase)) {
                paint.setColor(palette.warning);
                paint.setAlpha(Math.round(70 + 185 * (1f - t)));
                canvas.drawCircle(cx, cy, r, paint);
                return;
            }

            // working: pulsing monochrome ink dot
            paint.setColor(palette.accent);
            paint.setAlpha(Math.round(115 + 140 * t));
            canvas.drawCircle(cx, cy, r * (0.86f + 0.26f * t), paint);
        }
    }

    /** State-colored micro-caption with moving monochrome shimmer highlight when actively working. */
    private static final class CaptionTextView extends TextView {
        private final String phase;
        private final UiChrome.Palette palette;
        private final Matrix shaderMatrix = new Matrix();
        private LinearGradient shimmer;
        private ValueAnimator anim;
        private float shift = 0f;

        CaptionTextView(Context ctx, String phase, UiChrome.Palette p) {
            super(ctx);
            this.phase = phase != null ? phase : "working";
            this.palette = p;
            if ("blocked".equals(this.phase) || "stalled".equals(this.phase)) {
                setTextColor(p.dark ? 0xFFFBBF24 : 0xFFB45309);
            } else {
                setTextColor(p.textSecondary);
            }
        }

        @Override protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            if ("working".equals(phase) && w > 0) {
                int base = palette.dark ? 0xFF8E8E93 : 0xFF6E6E73;
                int peak = palette.dark ? 0xFFF5F5F7 : 0xFF141414;
                shimmer = new LinearGradient(
                        -w, 0, w * 0.55f, 0,
                        new int[]{base, peak, base},
                        new float[]{0f, 0.5f, 1f},
                        Shader.TileMode.CLAMP);
                getPaint().setShader(shimmer);
            }
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if ("working".equals(phase) && anim == null) {
                anim = ValueAnimator.ofFloat(0f, 1f);
                anim.setDuration(2000L);
                anim.setRepeatCount(ValueAnimator.INFINITE);
                anim.setInterpolator(new LinearInterpolator());
                anim.addUpdateListener(a -> {
                    shift = (float) a.getAnimatedValue();
                    if (shimmer != null && getWidth() > 0) {
                        shaderMatrix.setTranslate(shift * getWidth() * 2.1f, 0f);
                        shimmer.setLocalMatrix(shaderMatrix);
                        invalidate();
                    }
                });
                anim.start();
            }
        }

        @Override protected void onDetachedFromWindow() {
            if (anim != null) {
                anim.cancel();
                anim = null;
            }
            super.onDetachedFromWindow();
        }
    }

    /** Simplified 30dp circular icon button for the compact popover footer toolbar. */
    private static final class PopoverActionIconButton extends View {
        private final String kind;
        private final boolean primary;
        private final UiChrome.Palette palette;
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fillFgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        PopoverActionIconButton(Context ctx, String kind, boolean primary, UiChrome.Palette p,
                                String tooltip, View.OnClickListener onClick) {
            super(ctx);
            this.kind = kind;
            this.primary = primary;
            this.palette = p;
            setContentDescription(tooltip);
            bgPaint.setStyle(Paint.Style.FILL);
            bgPaint.setColor(primary ? p.accent : p.bgSurface2);
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(1.5f);
            borderPaint.setColor(primary ? p.accent : p.border);
            int fg = primary ? p.accentText : p.textPrimary;
            fgPaint.setStyle(Paint.Style.STROKE);
            fgPaint.setStrokeCap(Paint.Cap.ROUND);
            fgPaint.setStrokeJoin(Paint.Join.ROUND);
            fgPaint.setColor(fg);
            fillFgPaint.setStyle(Paint.Style.FILL);
            fillFgPaint.setColor(fg);

            applyTactilePressPhysics(this, () -> {
                if (onClick != null) onClick.onClick(this);
            });
        }

        @Override protected void onDraw(Canvas canvas) {
            int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            float cx = w * 0.5f, cy = h * 0.5f;
            float rad = Math.min(w, h) * 0.5f - 1f;
            canvas.drawCircle(cx, cy, rad, bgPaint);
            if (!primary) canvas.drawCircle(cx, cy, rad, borderPaint);

            float u = Math.min(w, h) * 0.24f;
            fgPaint.setStrokeWidth(Math.max(2.2f, u * 0.24f));

            if ("ping".equals(kind)) {
                Path bell = new Path();
                bell.moveTo(cx - u * 0.65f, cy + u * 0.35f);
                bell.lineTo(cx - u * 0.48f, cy - u * 0.15f);
                bell.cubicTo(cx - u * 0.45f, cy - u * 0.72f, cx + u * 0.45f, cy - u * 0.72f, cx + u * 0.48f, cy - u * 0.15f);
                bell.lineTo(cx + u * 0.65f, cy + u * 0.35f);
                bell.close();
                canvas.drawPath(bell, fgPaint);
                canvas.drawArc(new RectF(cx - u * 0.24f, cy + u * 0.25f, cx + u * 0.24f, cy + u * 0.72f),
                        0f, 180f, false, fgPaint);
                return;
            }
            if ("resume".equals(kind)) {
                Path play = new Path();
                play.moveTo(cx - u * 0.35f, cy - u * 0.55f);
                play.lineTo(cx + u * 0.58f, cy);
                play.lineTo(cx - u * 0.35f, cy + u * 0.55f);
                play.close();
                canvas.drawPath(play, fillFgPaint);
                return;
            }
            if ("proactive".equals(kind)) {
                float y1 = cy - u * 0.42f, y2 = cy + u * 0.42f;
                canvas.drawLine(cx - u * 0.72f, y1, cx + u * 0.72f, y1, fgPaint);
                canvas.drawLine(cx - u * 0.72f, y2, cx + u * 0.72f, y2, fgPaint);
                canvas.drawCircle(cx + u * 0.28f, y1, u * 0.20f, fillFgPaint);
                canvas.drawCircle(cx - u * 0.28f, y2, u * 0.20f, fillFgPaint);
                return;
            }
            // board: crisp stacked checklist lines
            float xL = cx - u * 0.58f, xR = cx + u * 0.58f;
            canvas.drawLine(xL, cy - u * 0.46f, xR, cy - u * 0.46f, fgPaint);
            canvas.drawLine(xL, cy, xR, cy, fgPaint);
            canvas.drawLine(xL, cy + u * 0.46f, xR * 0.96f, cy + u * 0.46f, fgPaint);
        }
    }
}
