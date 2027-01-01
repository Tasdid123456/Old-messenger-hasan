package com.hasan.oldmessenger;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

/**
 * 09. MessengerSessionManager.java
 * Guarantees PERMANENT ALL-TIME Messenger login persistence:
 *   - Persists cookies (including c_user / xs / datr / fr) to disk immediately and periodically.
 *   - Enables DOM Storage, Database, and offline cache (LOAD_CACHE_ELSE_NETWORK).
 *   - NEVER clears cookies, cache, history, or IndexedDB.
 *   - Detects offline/online transitions cleanly so Messenger stays usable offline.
 */
public class MessengerSessionManager {

    public interface ConnectivityListener {
        void onConnectionChanged(boolean online);
    }

    private static final String PREF_SESSION = "hasan_old_msg_session_prefs";
    private static final String KEY_HAS_LOGIN_SESSION = "has_messenger_login";
    private static final String KEY_LAST_URL = "last_messenger_url";
    private static final String KEY_LAST_FLUSH_MS = "last_cookie_flush_ms";

    private final Context appContext;
    private final SharedPreferences prefs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private ConnectivityListener listener;
    private boolean flushingActive = false;

    public MessengerSessionManager(Context context) {
        this.appContext = context.getApplicationContext();
        this.prefs = appContext.getSharedPreferences(PREF_SESSION, Context.MODE_PRIVATE);
        this.connectivityManager = (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    public boolean isOnline() {
        if (connectivityManager == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network net = connectivityManager.getActiveNetwork();
                if (net == null) return false;
                NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(net);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            android.net.NetworkInfo info = connectivityManager.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception ignored) {
            return false;
        }
    }

    public void configurePersistentWebView(WebView webView, String desktopUa) {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        try {
            String dbPath = appContext.getDir("old_msg_web_db", Context.MODE_PRIVATE).getPath();
            s.setDatabasePath(dbPath);
        } catch (Exception ignored) {}
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(desktopUa);
        applyCacheMode(webView, isOnline());

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);
        cm.flush();
    }

    public void applyCacheMode(WebView webView, boolean online) {
        if (webView == null) return;
        WebSettings s = webView.getSettings();
        s.setCacheMode(online ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
    }

    public void recordUrlAndFlush(String url) {
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.flush();
            String messengerCookies = cm.getCookie("https://www.messenger.com/");
            String fbCookies = cm.getCookie("https://www.facebook.com/");
            boolean loggedIn = hasSessionToken(messengerCookies) || hasSessionToken(fbCookies);

            SharedPreferences.Editor editor = prefs.edit();
            editor.putLong(KEY_LAST_FLUSH_MS, System.currentTimeMillis());
            if (loggedIn) {
                editor.putBoolean(KEY_HAS_LOGIN_SESSION, true);
            }
            if (url != null && url.startsWith("https://www.messenger.com/")) {
                editor.putString(KEY_LAST_URL, url);
            }
            editor.apply();
        } catch (Exception ignored) {}
    }

    private boolean hasSessionToken(String cookieStr) {
        if (cookieStr == null || cookieStr.isEmpty()) return false;
        return cookieStr.contains("c_user=") && cookieStr.contains("xs=");
    }

    public boolean hasSavedLoginSession() {
        if (prefs.getBoolean(KEY_HAS_LOGIN_SESSION, false)) return true;
        try {
            CookieManager cm = CookieManager.getInstance();
            return hasSessionToken(cm.getCookie("https://www.messenger.com/"))
                || hasSessionToken(cm.getCookie("https://www.facebook.com/"));
        } catch (Exception ignored) {
            return false;
        }
    }

    public String getResumeUrl(String fallbackUrl) {
        String saved = prefs.getString(KEY_LAST_URL, fallbackUrl);
        if (saved == null || !saved.startsWith("https://")) return fallbackUrl;
        return saved;
    }

    public void startPeriodicFlush(final WebView webView) {
        if (flushingActive) return;
        flushingActive = true;
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (!flushingActive) return;
                recordUrlAndFlush(webView != null ? webView.getUrl() : null);
                handler.postDelayed(this, 5000L);
            }
        }, 5000L);
    }

    public void stopPeriodicFlush() {
        flushingActive = false;
        handler.removeCallbacksAndMessages(null);
    }

    public void registerNetworkListener(final ConnectivityListener cb) {
        this.listener = cb;
        if (connectivityManager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    handler.post(() -> {
                        if (listener != null) listener.onConnectionChanged(true);
                    });
                }

                @Override
                public void onLost(Network network) {
                    handler.post(() -> {
                        boolean stillOnline = isOnline();
                        if (listener != null) listener.onConnectionChanged(stillOnline);
                    });
                }
            };
            NetworkRequest req = new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build();
            connectivityManager.registerNetworkCallback(req, networkCallback);
        } catch (Exception ignored) {}
    }

    public void unregisterNetworkListener() {
        this.listener = null;
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
            networkCallback = null;
        }
    }
}
