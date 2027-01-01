package com.hasan.oldmessenger;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.provider.Settings;
import android.view.Gravity;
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

public class MainActivity extends AppCompatActivity {

    public static final String MESSENGER_URL = "https://www.messenger.com/";
    public static final String DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    public static final String SYNC_API_URL = "https://hasan-auto-call-997.ai.studio/api/old-messenger/devices";

    private static final String PREF_LICENSE = "hasan_old_msg_license_prefs";
    private static final String KEY_APPROVED_PERMANENT = "approved_permanent";
    private static final String KEY_APPROVED_UNTIL_MS = "approved_until_ms";
    private static final long POLL_INTERVAL_MS = 25000L;
    private static final int REQ_MEDIA = 4102;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private FrameLayout rootLayout;
    private WebView webView;
    private TextView offlineBanner;
    private MessengerSessionManager sessionManager;
    private String callOverlayScript = "";
    private boolean lastOnlineState = true;
    private boolean isLockingNow = false;

    private final Runnable licensePollRunnable = new Runnable() {
        @Override
        public void run() {
            reRegisterDeviceQuietly();
            handler.postDelayed(this, POLL_INTERVAL_MS);
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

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
        requestMediaPermissions();

        lastOnlineState = sessionManager.isOnline();
        offlineBanner.setVisibility(lastOnlineState ? View.GONE : View.VISIBLE);

        String startUrl = sessionManager.getResumeUrl(MESSENGER_URL);
        webView.loadUrl(startUrl);

        sessionManager.startPeriodicFlush(webView);
        sessionManager.registerNetworkListener(this::handleNetworkStateChanged);

        startKeepAliveService();
        reRegisterDeviceQuietly();
        handler.postDelayed(licensePollRunnable, POLL_INTERVAL_MS);
    }

    private void handleNetworkStateChanged(boolean online) {
        sessionManager.applyCacheMode(webView, online);
        offlineBanner.setVisibility(online ? View.GONE : View.VISIBLE);
        if (online && !lastOnlineState) {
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
        } catch (Exception ignored) {}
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
                if (url != null && shouldReturnToMessengerHome(url)) {
                    view.loadUrl(MESSENGER_URL);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame() && !sessionManager.isOnline()) {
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
    }

    private void startKeepAliveService() {
        try {
            Intent svc = new Intent(this, MessengerKeepAliveService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {}
    }

    private void lockAppFromAdmin(String reasonMsg) {
        if (isLockingNow || isFinishing() || isDestroyed()) return;
        isLockingNow = true;
        SharedPreferences prefs = getSharedPreferences(PREF_LICENSE, MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_APPROVED_PERMANENT, false)
            .remove(KEY_APPROVED_UNTIL_MS)
            .commit();
        handler.post(() -> {
            Toast.makeText(this, reasonMsg, Toast.LENGTH_LONG).show();
            Intent intent = new Intent(this, LicenseGateActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            finish();
        });
    }

    private void reRegisterDeviceQuietly() {
        if (executor.isShutdown()) return;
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
                    if ("blocked".equals(status) || "all_time_off".equals(mode) || "expired".equals(status)) {
                        lockAppFromAdmin("Access turned OFF by Admin.");
                    }
                }
            } catch (Exception ignored) {
                // Offline — keep saved session intact until server confirms lock
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        reRegisterDeviceQuietly();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    @Override
    protected void onPause() {
        sessionManager.recordUrlAndFlush(webView != null ? webView.getUrl() : null);
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onStop() {
        sessionManager.recordUrlAndFlush(webView != null ? webView.getUrl() : null);
        CookieManager.getInstance().flush();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(licensePollRunnable);
        sessionManager.stopPeriodicFlush();
        sessionManager.unregisterNetworkListener();
        sessionManager.recordUrlAndFlush(webView != null ? webView.getUrl() : null);
        CookieManager.getInstance().flush();
        executor.shutdownNow();
        super.onDestroy();
    }
}
