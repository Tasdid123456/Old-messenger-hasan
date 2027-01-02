package com.hasan.oldmessenger;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.provider.Settings;
import android.util.Rational;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 08. MainActivity.java
 * Standalone 𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥 fullscreen wrapper for https://www.messenger.com/
 * Features:
 *   - ZERO overlap with any other app.
 *   - Permanent ALL-TIME Messenger ID login (offline & after app close/restart).
 *   - Auto-injects assets/call/hasan_call_overlay.js for Android Phone Call List,
 *     exact Group Name top-left, Group DP exclusion, 50+ scrolling members,
 *     live camera/screen video, All-Emoji reactions, and Host Mute/Kick controls.
 */
public class MainActivity extends AppCompatActivity {

    public static final String MESSENGER_URL = "https://www.messenger.com/";
    public static final String DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    public static final String SYNC_API_URL = "https://hasan-auto-call-997.ai.studio/api/old-messenger/devices";

    private static final String PREF_LICENSE = "hasan_old_msg_license_prefs";
    private static final String KEY_APPROVED_PERMANENT = "approved_permanent";
    private static final String KEY_APPROVED_UNTIL_MS = "approved_until_ms";
    private static final int REQ_MEDIA = 4102;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private FrameLayout rootLayout;
    private WebView webView;
    private TextView offlineBanner;
    private MessengerSessionManager sessionManager;
    private String callOverlayScript = "";
    private boolean lastOnlineState = true;
    private volatile boolean isInActiveCall = false;
    private boolean isInPipMode = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            sessionManager = new MessengerSessionManager(this);
            callOverlayScript = readAsset("call/hasan_call_overlay.js");

            rootLayout = new FrameLayout(this);
            rootLayout.setBackgroundColor(Color.BLACK);

            webView = new WebView(this);
            webView.setBackgroundColor(Color.BLACK);
            sessionManager.configurePersistentWebView(webView, DESKTOP_UA);
            webView.addJavascriptInterface(new HasanAndroidBridge(), "Android");

            offlineBanner = new TextView(this);
            offlineBanner.setText("Offline · Messenger Login Saved — Auto-sync when online");
            offlineBanner.setTextColor(Color.parseColor("#E2E8F0"));
            offlineBanner.setTextSize(11f);
            offlineBanner.setGravity(Gravity.CENTER);
            offlineBanner.setBackgroundColor(Color.parseColor("#D90F172A"));
            offlineBanner.setPadding(24, 14, 24, 14);
            offlineBanner.setVisibility(View.GONE);

            FrameLayout.LayoutParams bannerParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            bannerParams.gravity = Gravity.TOP;

            rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            rootLayout.addView(offlineBanner, bannerParams);
            setContentView(rootLayout);

            setupOverlayDocumentStart();
            setupWebViewClients();

            lastOnlineState = sessionManager.isOnline();
            offlineBanner.setVisibility(lastOnlineState ? View.GONE : View.VISIBLE);

            // Always resume last Messenger URL while preserving cookies & offline cache
            String startUrl = sessionManager.getResumeUrl(MESSENGER_URL);
            webView.loadUrl(startUrl);

            sessionManager.startPeriodicFlush(webView);
            sessionManager.registerNetworkListener(this::handleNetworkStateChanged);

            // Ask mic/camera permissions safely AFTER UI is shown (never start FGS on launch!)
            handler.postDelayed(this::requestMediaPermissions, 600L);
            reRegisterDeviceQuietly();
        } catch (Throwable err) {
            showStartupErrorScreen(err);
        }
    }

    private void showStartupErrorScreen(Throwable err) {
        try {
            String fullMsg = (err != null && err.getMessage() != null ? err.getMessage() : "")
                + " " + android.util.Log.getStackTraceString(err);
            boolean isMissingWebView = fullMsg.contains("MissingWebViewPackageException")
                || fullMsg.contains("No WebView installed")
                || fullMsg.contains("Failed to load WebView provider");

            android.widget.ScrollView scroll = new android.widget.ScrollView(this);
            scroll.setBackgroundColor(Color.parseColor("#04070E"));
            android.widget.LinearLayout box = new android.widget.LinearLayout(this);
            box.setOrientation(android.widget.LinearLayout.VERTICAL);
            box.setPadding(52, 96, 52, 64);

            TextView t = new TextView(this);
            t.setText(isMissingWebView ? "Android System WebView চালু নেই!" : "Main App Startup Error");
            t.setTextColor(Color.parseColor(isMissingWebView ? "#FBBF24" : "#F87171"));
            t.setTextSize(20f);
            t.setGravity(Gravity.CENTER);

            TextView msg = new TextView(this);
            if (isMissingWebView) {
                msg.setText("আপনার ফোনে (" + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + ") "
                    + "Android System WebView বন্ধ (Disabled) বা আপডেট করা নেই — তাই অ্যাপটি চালু হতে পারছে না।\n\n"
                    + "সমাধান (মাত্র ১ মিনিট):\n"
                    + "১) নিচের সবুজ বাটনে চাপ দিয়ে Google Play Store থেকে Android System WebView Enable / Update করুন।\n"
                    + "২) অথবা Settings → Apps → Android System WebView গিয়ে Enable দিন।\n"
                    + "৩) এরপর নিচের RETRY বাটনে চাপ দিন।");
                msg.setTextSize(14f);
            } else {
                String trace = android.util.Log.getStackTraceString(err);
                msg.setText("Android: " + Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")\nDevice: "
                    + Build.MANUFACTURER + " " + Build.MODEL + "\n\n"
                    + (err != null ? err.getClass().getName() + ": " + err.getMessage() : "Unknown error")
                    + "\n\n" + (trace != null && trace.length() > 1400 ? trace.substring(0, 1400) : trace));
                msg.setTextSize(12f);
                msg.setTextIsSelectable(true);
            }
            msg.setTextColor(Color.parseColor("#E2E8F0"));
            msg.setPadding(0, 28, 0, 36);

            box.addView(t);
            box.addView(msg);

            if (isMissingWebView) {
                android.widget.Button playBtn = new android.widget.Button(this);
                playBtn.setText("Play Store-এ WebView Enable / Update করুন");
                playBtn.setAllCaps(false);
                playBtn.setTextColor(Color.WHITE);
                playBtn.setBackgroundColor(Color.parseColor("#16A34A"));
                playBtn.setOnClickListener(v -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")));
                    } catch (Throwable e1) {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview")));
                        } catch (Throwable ignored) {}
                    }
                });
                box.addView(playBtn);

                android.widget.Button settingsBtn = new android.widget.Button(this);
                settingsBtn.setText("Settings → Apps (WebView Enable)");
                settingsBtn.setAllCaps(false);
                settingsBtn.setTextColor(Color.WHITE);
                settingsBtn.setBackgroundColor(Color.parseColor("#0284C7"));
                android.widget.LinearLayout.LayoutParams sp = new android.widget.LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                sp.setMargins(0, 18, 0, 0);
                settingsBtn.setLayoutParams(sp);
                settingsBtn.setOnClickListener(v -> {
                    try {
                        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:com.google.android.webview"));
                        startActivity(i);
                    } catch (Throwable e1) {
                        try {
                            startActivity(new Intent(Settings.ACTION_APPLICATION_SETTINGS));
                        } catch (Throwable ignored) {}
                    }
                });
                box.addView(settingsBtn);

                android.widget.Button devBtn = new android.widget.Button(this);
                devBtn.setText("Google Chrome-এ এখনই Messenger খুলুন");
                devBtn.setAllCaps(false);
                devBtn.setTextColor(Color.WHITE);
                devBtn.setBackgroundColor(Color.parseColor("#334155"));
                android.widget.LinearLayout.LayoutParams dp = new android.widget.LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                dp.setMargins(0, 18, 0, 0);
                devBtn.setLayoutParams(dp);
                devBtn.setOnClickListener(v -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(MESSENGER_URL)));
                    } catch (Throwable ignored) {}
                });
                box.addView(devBtn);
            }

            android.widget.Button retry = new android.widget.Button(this);
            retry.setText("RETRY");
            retry.setAllCaps(false);
            android.widget.LinearLayout.LayoutParams rp = new android.widget.LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            rp.setMargins(0, 24, 0, 0);
            retry.setLayoutParams(rp);
            retry.setOnClickListener(v -> recreate());
            box.addView(retry);

            scroll.addView(box);
            setContentView(scroll);
        } catch (Throwable ignored) {}
    }

    private void handleNetworkStateChanged(boolean online) {
        sessionManager.applyCacheMode(webView, online);
        offlineBanner.setVisibility(online ? View.GONE : View.VISIBLE);
        if (online && !lastOnlineState) {
            // Reconnected after being offline — refresh Messenger cleanly without wiping cookies
            sessionManager.recordUrlAndFlush(webView.getUrl());
            webView.reload();
            reRegisterDeviceQuietly();
        }
        lastOnlineState = online;
    }

    private void setupOverlayDocumentStart() {
        if (callOverlayScript == null || callOverlayScript.trim().isEmpty()) return;
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                Set<String> allowedOrigins = new HashSet<>(Arrays.asList(
                    "https://www.messenger.com",
                    "https://www.facebook.com",
                    "https://m.facebook.com"
                ));
                WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    wrapSafeOverlay(callOverlayScript),
                    allowedOrigins
                );
            }
        } catch (Throwable ignored) {}
    }

    private void setupWebViewClients() {
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                    String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
                    // Keep Messenger & Facebook auth/2FA flows strictly inside the SAME persistent WebView
                    if (host.contains("messenger.com") || host.contains("facebook.com") || host.contains("fbcdn.net") || host.equals("m.me")) {
                        return false;
                    }
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                injectOverlay(view);
                sessionManager.recordUrlAndFlush(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectOverlay(view);
                handler.postDelayed(() -> injectOverlay(view), 1200L);
                sessionManager.recordUrlAndFlush(url);
                // If Facebook login finishes on the Facebook feed/home instead of returning to Messenger,
                // send the user directly to the Messenger chat list (never touching login/2FA/checkpoint pages).
                if (url != null && shouldReturnToMessengerHome(url)) {
                    view.loadUrl(MESSENGER_URL);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame() && !sessionManager.isOnline()) {
                    // Stay on cached Messenger UI silently — NEVER clear cookies or redirect to error page!
                    offlineBanner.setVisibility(View.VISIBLE);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    try {
                        request.grant(request.getResources());
                    } catch (Exception ignored) {}
                });
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                // Keep popup login/call URLs strictly inside the SAME WebView session jar
                WebView temp = new WebView(view.getContext());
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        if (req != null && req.getUrl() != null) {
                            view.loadUrl(req.getUrl().toString());
                        }
                        v.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }
        });
    }

    private boolean shouldReturnToMessengerHome(String url) {
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            if (!host.endsWith("facebook.com")) return false;
            String path = uri.getPath() == null ? "/" : uri.getPath().toLowerCase();
            String full = url.toLowerCase();
            if (full.contains("login") || full.contains("checkpoint") || full.contains("two_step")
                || full.contains("two_factor") || full.contains("recover") || full.contains("confirm")
                || full.contains("verify") || full.contains("security") || full.contains("dialog")
                || full.contains("oauth") || full.contains("consent") || full.contains("privacy")
                || full.contains("r.php") || full.contains("device-based") || full.contains("auth")) {
                return false;
            }
            return sessionManager.hasSavedLoginSession()
                && ("/".equals(path) || path.isEmpty() || "/home.php".equals(path));
        } catch (Exception ignored) {
            return false;
        }
    }

    private class HasanAndroidBridge {
        @JavascriptInterface
        public void setSpeakerphoneOn(final boolean on) {
            runOnUiThread(() -> {
                try {
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    if (am != null) {
                        am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                        am.setSpeakerphoneOn(on);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setCallActive(final boolean active) {
            isInActiveCall = active;
            runOnUiThread(() -> {
                if (active) {
                    startKeepAliveService();
                }
                updatePipAutoEnterParams(active);
            });
        }

        @JavascriptInterface
        public void enterCallPip() {
            runOnUiThread(() -> enterCallPipIfSupported());
        }
    }

    private boolean supportsPip() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private PictureInPictureParams buildCallPipParams(boolean autoEnter) {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(3, 4));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(autoEnter);
        }
        return builder.build();
    }

    private void updatePipAutoEnterParams(boolean active) {
        if (!supportsPip()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                setPictureInPictureParams(buildCallPipParams(active));
            } catch (Exception ignored) {}
        }
    }

    private void enterCallPipIfSupported() {
        if (!supportsPip() || !isInActiveCall || isInPipMode) return;
        try {
            enterPictureInPictureMode(buildCallPipParams(true));
        } catch (Exception ignored) {}
    }

    private void injectOverlay(WebView view) {
        if (view == null || callOverlayScript == null || callOverlayScript.trim().isEmpty()) return;
        view.evaluateJavascript(wrapSafeOverlay(callOverlayScript), null);
    }

    private String wrapSafeOverlay(String js) {
        return "(function(){try{" + js + "\n}catch(__err){try{console.error('OLD_MSG_OVERLAY',__err);}catch(_){}}})();";
    }

    private String readAsset(String assetPath) {
        StringBuilder sb = new StringBuilder();
        try (InputStream is = getAssets().open(assetPath);
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line).append('\n');
            }
        } catch (Exception ignored) {
            return "";
        }
        return sb.toString();
    }

    private void requestMediaPermissions() {
        try {
            String[] perms = new String[]{
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.CAMERA
            };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms = new String[]{
                    Manifest.permission.RECORD_AUDIO,
                    Manifest.permission.CAMERA,
                    Manifest.permission.POST_NOTIFICATIONS
                };
            }
            boolean need = false;
            for (String p : perms) {
                if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                    need = true;
                    break;
                }
            }
            if (need) {
                ActivityCompat.requestPermissions(this, perms, REQ_MEDIA);
            }
        } catch (Throwable ignored) {}
    }

    private boolean hasRecordAudioPermission() {
        try {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        // Only start foreground service when actually inside an active call (never on launch!)
        if (requestCode == REQ_MEDIA && isInActiveCall && hasRecordAudioPermission()) {
            startKeepAliveService();
        }
    }

    private void startKeepAliveService() {
        if (!isInActiveCall || !hasRecordAudioPermission()) return;
        try {
            Intent svc = new Intent(this, MessengerKeepAliveService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Throwable ignored) {}
    }

    private void reRegisterDeviceQuietly() {
        executor.execute(() -> {
            try {
                String rawId = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
                String deviceId = (rawId != null && !rawId.isEmpty())
                    ? ("OMSG-" + rawId.toUpperCase())
                    : ("OMSG-" + Build.MODEL.replaceAll("[^A-Za-z0-9]", ""));
                JSONObject body = new JSONObject();
                body.put("id", deviceId);
                body.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
                body.put("androidVersion", "Android " + Build.VERSION.RELEASE);
                body.put("appVersion", "2.0.0");

                HttpURLConnection conn = (HttpURLConnection) new URL(SYNC_API_URL + "/register").openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }

                int code = conn.getResponseCode();
                InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                StringBuilder sb = new StringBuilder();
                if (is != null) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                    }
                }
                conn.disconnect();

                if (code >= 200 && code < 300) {
                    JSONObject resp = new JSONObject(sb.toString());
                    String status = resp.optString("status", "pending");
                    String mode = resp.optString("accessMode", "all_time_off");
                    // ONLY explicit Admin "blocked" locks out a previously approved phone
                    if ("blocked".equals(status) && "all_time_off".equals(mode)) {
                        SharedPreferences prefs = getSharedPreferences(PREF_LICENSE, MODE_PRIVATE);
                        prefs.edit()
                            .putBoolean(KEY_APPROVED_PERMANENT, false)
                            .remove(KEY_APPROVED_UNTIL_MS)
                            .commit();
                        handler.post(() -> {
                            Toast.makeText(this, "Access turned OFF by Admin.", Toast.LENGTH_LONG).show();
                            startActivity(new Intent(this, LicenseGateActivity.class));
                            finish();
                        });
                    }
                }
            } catch (Exception ignored) {
                // Offline — keep permanent approval & Messenger login strictly untouched!
            }
        });
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Pressing phone Home button during an active call keeps the live call list floating in PiP
        if (isInActiveCall && supportsPip()) {
            enterCallPipIfSupported();
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        isInPipMode = isInPictureInPictureMode;
        if (offlineBanner != null && isInPictureInPictureMode) {
            offlineBanner.setVisibility(View.GONE);
        }
        if (webView != null) {
            final String js = "try{if(window.__HASAN_SET_PIP_MODE__)window.__HASAN_SET_PIP_MODE__("
                + (isInPictureInPictureMode ? "true" : "false")
                + ");}catch(_){}";
            webView.evaluateJavascript(js, null);
        }
    }

    @Override
    public void onBackPressed() {
        if (isInActiveCall && supportsPip()) {
            enterCallPipIfSupported();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    private final Runnable liveStatusPollRunnable = new Runnable() {
        @Override
        public void run() {
            if (sessionManager != null && sessionManager.isOnline()) {
                reRegisterDeviceQuietly();
            }
            handler.postDelayed(this, 15000L);
        }
    };

    @Override
    protected void onResume() {
        super.onResume();
        handler.removeCallbacks(liveStatusPollRunnable);
        if (sessionManager != null && sessionManager.isOnline()) {
            reRegisterDeviceQuietly();
        }
        handler.postDelayed(liveStatusPollRunnable, 15000L);
    }

    @Override
    protected void onPause() {
        handler.removeCallbacks(liveStatusPollRunnable);
        try {
            if (sessionManager != null) sessionManager.recordUrlAndFlush(webView != null ? webView.getUrl() : null);
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        super.onPause();
    }

    @Override
    protected void onStop() {
        handler.removeCallbacks(liveStatusPollRunnable);
        try {
            if (sessionManager != null) sessionManager.recordUrlAndFlush(webView != null ? webView.getUrl() : null);
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(liveStatusPollRunnable);
        try {
            if (sessionManager != null) {
                sessionManager.stopPeriodicFlush();
                sessionManager.unregisterNetworkListener();
                sessionManager.recordUrlAndFlush(webView != null ? webView.getUrl() : null);
            }
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        executor.shutdownNow();
        super.onDestroy();
    }
}
