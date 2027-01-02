package com.hasan.oldmessenger.admin;

import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Shader;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 17. AdminMainActivity.java
 * Dedicated standalone Admin App ONLY for 𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥.
 * Isolated Server API: https://hasan-auto-call-997.ai.studio/api/old-messenger/devices
 * Default Passcode: hasan997
 */
public class AdminMainActivity extends AppCompatActivity {

    public static final String SYNC_API_URL = "https://hasan-auto-call-997.ai.studio/api/old-messenger/devices";
    public static final String AUTH_BASE_URL = "https://hasan-auto-call-997.ai.studio/api/old-messenger/admin/auth";

    private static final String PREF_AUTH = "hasan_old_msg_admin_auth";
    private static final String KEY_TOKEN = "session_token";
    private static final String KEY_UNLOCKED_FOREVER = "admin_unlocked_forever";
    private static final String KEY_CACHED_DEVICES = "cached_devices_json";
    private static final String KEY_PENDING_OPS = "pending_offline_ops_json";
    private static final String KEY_DELETED_IDS = "deleted_device_ids_json";
    private static final String KEY_CUSTOM_SERVER_ORIGIN = "custom_server_origin";
    private static final String LOCAL_PASS_SHA256 = "9676f4fd0faba7752d95c47312f0d276ce29faa89fac3aba22191227628501cb";
    private static final String LOCAL_OFFLINE_TOKEN = "local_offline_admin_session";
    private boolean lastErrorWasProxy = false;

    private String getActiveOrigin() {
        String custom = getSharedPreferences(PREF_AUTH, MODE_PRIVATE).getString(KEY_CUSTOM_SERVER_ORIGIN, "");
        if (custom != null && !custom.trim().isEmpty()) {
            return custom.trim().replaceAll("/+$", "");
        }
        return "https://hasan-auto-call-997.ai.studio";
    }

    private String getSyncApiUrl() {
        return getActiveOrigin() + "/api/old-messenger/devices";
    }

    private String getAuthBaseUrl() {
        return getActiveOrigin() + "/api/old-messenger/admin/auth";
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final List<DeviceRecord> devices = new ArrayList<>();

    private LinearLayout listContainer;
    private TextView tvAdminTitle;
    private TextView tvAdminStatus;
    private String sessionToken;
    private boolean isOffline = false;
    private float hueShift = 0f;

    static class DeviceRecord {
        String id;
        String name;
        String androidVer;
        String status;
        String mode;
        long remainingSeconds;
        int assignedMinutes;

        DeviceRecord(String id, String name, String androidVer, String status, String mode, long remainingSeconds, int assignedMinutes) {
            this.id = id;
            this.name = name;
            this.androidVer = androidVer;
            this.status = status;
            this.mode = mode;
            this.remainingSeconds = remainingSeconds;
            this.assignedMinutes = assignedMinutes;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_admin);

        tvAdminTitle = findViewById(R.id.tvAdminTitle);
        tvAdminStatus = findViewById(R.id.tvAdminStatus);
        listContainer = findViewById(R.id.deviceListContainer);

        SharedPreferences prefs = getSharedPreferences(PREF_AUTH, MODE_PRIVATE);
        sessionToken = prefs.getString(KEY_TOKEN, null);
        boolean unlockedForever = prefs.getBoolean(KEY_UNLOCKED_FOREVER, false);

        loadCachedDevices();
        renderDevices();

        Button btnApproveAll = findViewById(R.id.btnApproveAll);
        Button btnAllOn = findViewById(R.id.btnAllTimeOn);
        Button btnAllOff = findViewById(R.id.btnAllTimeOff);
        Button btnLogout = findViewById(R.id.btnAdminLogout);

        btnApproveAll.setOnClickListener(v -> {
            if (!ensureLoggedIn()) return;
            for (DeviceRecord d : devices) {
                if ("pending".equals(d.status)) {
                    d.status = "active";
                    d.mode = "all_time_on";
                    d.remainingSeconds = 0;
                }
            }
            saveCachedDevices();
            renderDevices();
            runAdminMutation("POST", getSyncApiUrl() + "/approve-all", "{}", "All pending approved permanently");
        });

        btnAllOn.setOnClickListener(v -> {
            if (!ensureLoggedIn()) return;
            for (DeviceRecord d : devices) {
                d.status = "active";
                d.mode = "all_time_on";
                d.remainingSeconds = 0;
            }
            saveCachedDevices();
            renderDevices();
            runAdminMutation("POST", getSyncApiUrl() + "/bulk", "{\"mode\":\"all_time_on\"}", "All phones Always ON");
        });

        btnAllOff.setOnClickListener(v -> {
            if (!ensureLoggedIn()) return;
            for (DeviceRecord d : devices) {
                d.status = "blocked";
                d.mode = "all_time_off";
                d.remainingSeconds = 0;
            }
            saveCachedDevices();
            renderDevices();
            runAdminMutation("POST", getSyncApiUrl() + "/bulk", "{\"mode\":\"all_time_off\"}", "All phones turned OFF");
        });

        btnLogout.setOnClickListener(v -> confirmLogoutAdmin());
        tvAdminStatus.setOnClickListener(v -> showServerUrlDialog());

        startTitleAnimation();
        startTimerLoop();

        if (!unlockedForever && (sessionToken == null || sessionToken.isEmpty())) {
            showPasswordDialog("Sign In (Default: hasan997)");
        } else {
            if (sessionToken == null || sessionToken.isEmpty()) {
                sessionToken = LOCAL_OFFLINE_TOKEN;
                prefs.edit().putString(KEY_TOKEN, LOCAL_OFFLINE_TOKEN).putBoolean(KEY_UNLOCKED_FOREVER, true).commit();
            }
            syncPendingAndFetch();
        }
    }

    private boolean ensureLoggedIn() {
        boolean unlockedForever = getSharedPreferences(PREF_AUTH, MODE_PRIVATE).getBoolean(KEY_UNLOCKED_FOREVER, false);
        if (unlockedForever) {
            if (sessionToken == null || sessionToken.isEmpty()) {
                sessionToken = LOCAL_OFFLINE_TOKEN;
            }
            return true;
        }
        if (sessionToken == null || sessionToken.isEmpty()) {
            showPasswordDialog("Sign In (Default: hasan997)");
            return false;
        }
        return true;
    }

    private void showPasswordDialog(String title) {
        final EditText input = new EditText(this);
        input.setInputType(
            InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_PASSWORD
                | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        );
        input.setSingleLine(true);
        input.setHint("Enter password (hasan997)");

        new AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage("Separate Admin App for 𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥.")
            .setView(input)
            .setCancelable(false)
            .setPositiveButton("Sign In", (dialog, which) -> loginAdmin(input.getText().toString()))
            .show();
    }

    private String sha256Hex(String value) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b & 0xff));
            }
            return hex.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private boolean matchesLocalDefaultPasscode(String candidate) {
        if (candidate == null || candidate.isEmpty()) return false;
        return LOCAL_PASS_SHA256.equals(sha256Hex(candidate));
    }

    private void loginAdmin(final String rawPassword) {
        final String password = rawPassword == null ? "" : rawPassword.trim();
        if (password.isEmpty()) {
            showPasswordDialog("Please Enter Password");
            return;
        }
        executor.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("password", password);
                String resp = sendRequest("POST", getAuthBaseUrl() + "/login", body.toString(), null);
                JSONObject obj = new JSONObject(resp);
                String tok = obj.optString("token", "");
                if (!tok.isEmpty()) {
                    sessionToken = tok;
                    getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit()
                        .putString(KEY_TOKEN, tok)
                        .putBoolean(KEY_UNLOCKED_FOREVER, true)
                        .commit();
                    isOffline = false;
                    lastErrorWasProxy = false;
                    handler.post(() -> {
                        Toast.makeText(this, "Unlocked forever · Live Sync active", Toast.LENGTH_SHORT).show();
                        syncPendingAndFetch();
                    });
                } else {
                    handler.post(() -> showPasswordDialog("Incorrect Password — Try Again"));
                }
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "" : e.getMessage();
                if (msg.contains("HTTP 401")) {
                    handler.post(() -> showPasswordDialog("Incorrect Password — Try Again"));
                    return;
                }
                lastErrorWasProxy = msg.contains("PROXY_REDIRECT");
                // Server returned 302 cookie-check proxy redirect or is offline/unreachable:
                // verify default passcode locally so Admin is never locked out.
                if (matchesLocalDefaultPasscode(password)) {
                    sessionToken = LOCAL_OFFLINE_TOKEN;
                    getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit()
                        .putString(KEY_TOKEN, LOCAL_OFFLINE_TOKEN)
                        .putBoolean(KEY_UNLOCKED_FOREVER, true)
                        .commit();
                    isOffline = true;
                    handler.post(() -> {
                        renderDevices();
                        Toast.makeText(
                            this,
                            lastErrorWasProxy
                                ? "Unlocked forever · Tap status bar to set Published URL"
                                : "Unlocked forever in Offline Mode",
                            Toast.LENGTH_LONG
                        ).show();
                    });
                } else {
                    handler.post(() -> showPasswordDialog(
                        lastErrorWasProxy
                            ? "Server Proxy Blocked — Enter hasan997"
                            : "Offline — Check Connection or Password"
                    ));
                }
            }
        });
    }

    private void showServerUrlDialog() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setHint("https://your-published-app.run.app");
        input.setText(getActiveOrigin());

        new AlertDialog.Builder(this)
            .setTitle("Live Server URL")
            .setMessage("Preview URLs (ais-pre / ais-dev) block Android API calls with HTTP 302. Publish the app and paste the live Published URL here:")
            .setView(input)
            .setPositiveButton("Save & Sync", (dialog, which) -> {
                String raw = input.getText().toString().trim().replaceAll("/+$", "");
                raw = raw.replaceAll("/api/.*$", "");
                if (!raw.startsWith("http://") && !raw.startsWith("https://")) {
                    Toast.makeText(this, "Enter a valid https:// URL", Toast.LENGTH_SHORT).show();
                    return;
                }
                getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit()
                    .putString(KEY_CUSTOM_SERVER_ORIGIN, raw)
                    .commit();
                lastErrorWasProxy = false;
                syncPendingAndFetch();
            })
            .setNeutralButton("Reset", (dialog, which) -> {
                getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit()
                    .remove(KEY_CUSTOM_SERVER_ORIGIN)
                    .commit();
                syncPendingAndFetch();
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    private void confirmLogoutAdmin() {
        new AlertDialog.Builder(this)
            .setTitle("Lock Admin App?")
            .setMessage("Your saved phone list and all approved phones will remain safe and unlocked.")
            .setPositiveButton("Lock", (dialog, which) -> logoutAdmin())
            .setNegativeButton("Cancel", null)
            .show();
    }

    private void logoutAdmin() {
        final String tok = sessionToken;
        sessionToken = null;
        getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit()
            .remove(KEY_TOKEN)
            .putBoolean(KEY_UNLOCKED_FOREVER, false)
            .commit();
        if (tok != null && !LOCAL_OFFLINE_TOKEN.equals(tok)) {
            executor.execute(() -> {
                try {
                    sendRequest("POST", getAuthBaseUrl() + "/logout", "{}", tok);
                } catch (Exception ignored) {}
            });
        }
        showPasswordDialog("Sign In (Default: hasan997)");
    }

    private void syncPendingAndFetch() {
        final String token = sessionToken;
        if (token == null || token.isEmpty()) return;
        executor.execute(() -> {
            try {
                SharedPreferences prefs = getSharedPreferences(PREF_AUTH, MODE_PRIVATE);
                String rawQueue = prefs.getString(KEY_PENDING_OPS, "[]");
                JSONArray queue = new JSONArray(rawQueue);
                JSONArray remaining = new JSONArray();
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject op = queue.getJSONObject(i);
                    try {
                        String opMethod = op.getString("method");
                        if ("PATCH".equalsIgnoreCase(opMethod)) opMethod = "POST";
                        sendRequest(opMethod, op.getString("url"), op.optString("body", null), token);
                    } catch (Exception opErr) {
                        remaining.put(op);
                    }
                }
                if (remaining.length() == 0) {
                    prefs.edit().remove(KEY_PENDING_OPS).commit();
                } else {
                    prefs.edit().putString(KEY_PENDING_OPS, remaining.toString()).commit();
                }
                String resp = sendRequest("GET", getSyncApiUrl(), null, token);
                isOffline = false;
                lastErrorWasProxy = false;
                applyServerDeviceList(resp);
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "" : e.getMessage();
                lastErrorWasProxy = msg.contains("PROXY_REDIRECT");
                isOffline = true;
                handler.post(this::renderDevices);
            }
        });
    }

    private void runAdminMutation(final String method, final String url, final String jsonBody, final String successMsg) {
        final String token = sessionToken;
        if (token == null || token.isEmpty()) return;
        executor.execute(() -> {
            try {
                String resp = sendRequest(method, url, jsonBody, token);
                isOffline = false;
                applyServerDeviceList(resp);
                handler.post(() -> Toast.makeText(this, successMsg, Toast.LENGTH_SHORT).show());
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "" : e.getMessage();
                isOffline = true;
                enqueueOfflineOp(method, url, jsonBody);
                final boolean needsAuth = msg.contains("HTTP 401");
                handler.post(() -> {
                    renderDevices();
                    Toast.makeText(
                        this,
                        needsAuth
                            ? "Live session expired — Tap status bar to reconnect sync"
                            : "Saved offline · Will sync when online",
                        Toast.LENGTH_LONG
                    ).show();
                });
            }
        });
    }

    private void applyServerDeviceList(String jsonResp) throws Exception {
        JSONObject root = new JSONObject(jsonResp);
        JSONArray arr = root.getJSONArray("devices");
        Set<String> deleted = loadDeletedIds();
        final List<DeviceRecord> serverList = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.getJSONObject(i);
            String id = obj.getString("id");
            if (deleted.contains(id)) continue;
            serverList.add(new DeviceRecord(
                id,
                obj.optString("deviceName", id),
                obj.optString("androidVersion", "Android"),
                obj.optString("status", "pending"),
                obj.optString("accessMode", "all_time_off"),
                obj.optLong("remainingSeconds", 0L),
                obj.optInt("assignedMinutes", 0)
            ));
        }
        // Smart merge: NEVER drop locally saved or permanently approved phones when server resets or lags!
        handler.post(() -> {
            java.util.LinkedHashMap<String, DeviceRecord> merged = new java.util.LinkedHashMap<>();
            java.util.Map<String, DeviceRecord> localMap = new java.util.HashMap<>();
            for (DeviceRecord local : devices) {
                if (!deleted.contains(local.id)) {
                    localMap.put(local.id, local);
                }
            }
            for (DeviceRecord srv : serverList) {
                DeviceRecord local = localMap.remove(srv.id);
                if (local != null && "pending".equals(srv.status)
                    && ("active".equals(local.status) || "blocked".equals(local.status))) {
                    // Keep Admin's saved decision instead of reverting to stale server "pending"
                    srv.status = local.status;
                    srv.mode = local.mode;
                    srv.remainingSeconds = local.remainingSeconds;
                    srv.assignedMinutes = local.assignedMinutes;
                }
                merged.put(srv.id, srv);
            }
            // Keep any cached/approved local devices missing from server response
            for (DeviceRecord remainingLocal : localMap.values()) {
                merged.put(remainingLocal.id, remainingLocal);
            }
            devices.clear();
            devices.addAll(merged.values());
            saveCachedDevices();
            renderDevices();
        });
    }

    private void enqueueOfflineOp(String method, String url, String body) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREF_AUTH, MODE_PRIVATE);
            JSONArray queue = new JSONArray(prefs.getString(KEY_PENDING_OPS, "[]"));
            JSONObject op = new JSONObject();
            op.put("method", method);
            op.put("url", url);
            if (body != null) op.put("body", body);
            queue.put(op);
            prefs.edit().putString(KEY_PENDING_OPS, queue.toString()).commit();
        } catch (Exception ignored) {}
    }

    private void saveCachedDevices() {
        try {
            JSONArray arr = new JSONArray();
            for (DeviceRecord d : devices) {
                JSONObject o = new JSONObject();
                o.put("id", d.id);
                o.put("deviceName", d.name);
                o.put("androidVersion", d.androidVer);
                o.put("status", d.status);
                o.put("accessMode", d.mode);
                o.put("remainingSeconds", d.remainingSeconds);
                o.put("assignedMinutes", d.assignedMinutes);
                arr.put(o);
            }
            // Use commit() so approved phones persist immediately even if app closes right away
            getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit().putString(KEY_CACHED_DEVICES, arr.toString()).commit();
        } catch (Exception ignored) {}
    }

    private void loadCachedDevices() {
        try {
            String raw = getSharedPreferences(PREF_AUTH, MODE_PRIVATE).getString(KEY_CACHED_DEVICES, "[]");
            JSONArray arr = new JSONArray(raw);
            devices.clear();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                devices.add(new DeviceRecord(
                    o.getString("id"),
                    o.optString("deviceName", "Phone"),
                    o.optString("androidVersion", "Android"),
                    o.optString("status", "pending"),
                    o.optString("accessMode", "all_time_off"),
                    o.optLong("remainingSeconds", 0L),
                    o.optInt("assignedMinutes", 0)
                ));
            }
        } catch (Exception ignored) {}
    }

    private Set<String> loadDeletedIds() {
        Set<String> out = new HashSet<>();
        try {
            JSONArray arr = new JSONArray(getSharedPreferences(PREF_AUTH, MODE_PRIVATE).getString(KEY_DELETED_IDS, "[]"));
            for (int i = 0; i < arr.length(); i++) out.add(arr.getString(i));
        } catch (Exception ignored) {}
        return out;
    }

    private void saveDeletedId(String id) {
        try {
            Set<String> deleted = loadDeletedIds();
            deleted.add(id);
            JSONArray arr = new JSONArray();
            for (String item : deleted) arr.put(item);
            getSharedPreferences(PREF_AUTH, MODE_PRIVATE).edit().putString(KEY_DELETED_IDS, arr.toString()).commit();
        } catch (Exception ignored) {}
    }

    private void confirmDeleteDevice(final DeviceRecord d) {
        new AlertDialog.Builder(this)
            .setTitle("Delete " + d.name + "?")
            .setMessage("Remove this phone from the Admin list permanently?")
            .setPositiveButton("Delete", (dialog, which) -> {
                if (!ensureLoggedIn()) return;
                saveDeletedId(d.id);
                devices.remove(d);
                saveCachedDevices();
                renderDevices();
                runAdminMutation("DELETE", getSyncApiUrl() + "/" + d.id, null, d.name + " deleted");
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    private String sendRequest(String method, String urlStr, String body, String token) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setRequestMethod(method);
        conn.setConnectTimeout(9000);
        conn.setReadTimeout(10000);
        if (token != null && !token.isEmpty() && !LOCAL_OFFLINE_TOKEN.equals(token)) {
            conn.setRequestProperty("Authorization", "Bearer " + token);
        }
        if (body != null) {
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
        }
        int code = conn.getResponseCode();
        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
            conn.disconnect();
            throw new Exception("PROXY_REDIRECT HTTP " + code);
        }
        InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
        StringBuilder sb = new StringBuilder();
        if (is != null) {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
        }
        conn.disconnect();
        if (code < 200 || code >= 300) {
            throw new Exception("HTTP " + code);
        }
        return sb.toString();
    }

    private void renderDevices() {
        if (tvAdminStatus != null) {
            tvAdminStatus.setText(isOffline
                ? (lastErrorWasProxy
                    ? "Proxy Blocked (HTTP 302) · Tap here to set Published URL"
                    : "Offline Mode · Cached (" + devices.size() + ") · Tap to edit Server URL")
                : "Live Sync Active · Real Old Messenger Phones (" + devices.size() + ")");
        }
        listContainer.removeAllViews();
        if (devices.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText(lastErrorWasProxy
                ? "Cannot load phone list because this APK uses a preview URL (ais-pre / ais-dev) blocked by HTTP 302.\n\n1. Publish the app in AI Studio.\n2. Put the Published URL in GitHub Setup and rebuild Main + Admin APKs.\n3. Or tap the status line above to paste the Published URL here."
                : "No 𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥 phones registered yet.");
            empty.setTextColor(Color.parseColor(lastErrorWasProxy ? "#FBBF24" : "#94A3B8"));
            empty.setPadding(24, 32, 24, 32);
            listContainer.addView(empty);
            return;
        }
        for (final DeviceRecord d : devices) {
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setBackgroundColor(Color.parseColor("#0F172A"));
            card.setPadding(24, 20, 24, 20);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            );
            lp.setMargins(0, 0, 0, 14);
            card.setLayoutParams(lp);

            TextView title = new TextView(this);
            title.setText(d.name + "  [" + d.id + "]");
            title.setTextColor(Color.WHITE);
            title.setTextSize(15f);

            TextView meta = new TextView(this);
            meta.setText(d.androidVer + " · " + formatRemaining(d));
            meta.setTextColor("active".equals(d.status)
                ? Color.parseColor("#34D399")
                : "pending".equals(d.status) ? Color.parseColor("#FBBF24") : Color.parseColor("#F87171"));
            meta.setTextSize(12f);

            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setPadding(0, 14, 0, 0);

            final boolean isCurrentlyOn = "active".equals(d.status);
            final boolean isPending = "pending".equals(d.status);

            row.addView(makeBtn("ON", isCurrentlyOn ? "#15803D" : "#16A34A", v -> {
                if (!ensureLoggedIn()) return;
                d.status = "active";
                d.mode = "all_time_on";
                d.remainingSeconds = 0;
                saveCachedDevices();
                renderDevices();
                if (isPending) {
                    runAdminMutation("POST", getSyncApiUrl() + "/" + d.id + "/approve", "{}", d.name + " approved Always ON");
                } else {
                    runAdminMutation("POST", getSyncApiUrl() + "/" + d.id, "{\"action\":\"all_time_on\"}", d.name + " turned Always ON");
                }
            }));
            row.addView(makeBtn("OFF", "blocked".equals(d.status) ? "#9A3412" : "#EA580C", v -> {
                if (!ensureLoggedIn()) return;
                d.status = "blocked";
                d.mode = "all_time_off";
                d.remainingSeconds = 0;
                saveCachedDevices();
                renderDevices();
                runAdminMutation("POST", getSyncApiUrl() + "/" + d.id, "{\"action\":\"all_time_off\"}", d.name + " turned OFF");
            }));
            row.addView(makeBtn("Time", "#0284C7", v -> showDeviceControlDialog(d)));
            row.addView(makeBtn("Delete", "#DC2626", v -> confirmDeleteDevice(d)));

            card.addView(title);
            card.addView(meta);
            card.addView(row);
            listContainer.addView(card);
        }
    }

    private Button makeBtn(String label, String hexColor, android.view.View.OnClickListener listener) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(11f);
        b.setTextColor(Color.WHITE);
        b.setSingleLine(true);
        b.setPadding(8, 10, 8, 10);
        b.setBackgroundColor(Color.parseColor(hexColor));
        b.setOnClickListener(listener);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        );
        params.setMargins(0, 0, 8, 0);
        b.setLayoutParams(params);
        return b;
    }

    private void showDeviceControlDialog(final DeviceRecord d) {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(48, 24, 48, 8);

        TextView daysLabel = new TextView(this);
        daysLabel.setText("Days (0 - 3650)");
        final EditText daysInput = new EditText(this);
        daysInput.setInputType(InputType.TYPE_CLASS_NUMBER);
        daysInput.setHint("Days");
        daysInput.setText("0");

        TextView hoursLabel = new TextView(this);
        hoursLabel.setText("Hours (0 - 23)");
        final EditText hoursInput = new EditText(this);
        hoursInput.setInputType(InputType.TYPE_CLASS_NUMBER);
        hoursInput.setHint("Hours");
        hoursInput.setText("0");

        TextView minsLabel = new TextView(this);
        minsLabel.setText("Minutes (Total min 10)");
        final EditText minsInput = new EditText(this);
        minsInput.setInputType(InputType.TYPE_CLASS_NUMBER);
        minsInput.setHint("Minutes");
        minsInput.setText("30");

        container.addView(daysLabel);
        container.addView(daysInput);
        container.addView(hoursLabel);
        container.addView(hoursInput);
        container.addView(minsLabel);
        container.addView(minsInput);

        new AlertDialog.Builder(this)
            .setTitle(d.name + " — Control")
            .setMessage("Approved phones stay ON permanently offline until turned OFF. Or set a custom duration (Days + Hours + Minutes):")
            .setView(container)
            .setPositiveButton("Set Timer", (dialog, which) -> {
                if (!ensureLoggedIn()) return;
                int days = 0;
                int hours = 0;
                int mins = 0;
                try { days = Math.max(0, Integer.parseInt(daysInput.getText().toString().trim())); } catch (Exception ignored) {}
                try { hours = Math.max(0, Integer.parseInt(hoursInput.getText().toString().trim())); } catch (Exception ignored) {}
                try { mins = Math.max(0, Integer.parseInt(minsInput.getText().toString().trim())); } catch (Exception ignored) {}
                int totalMins = Math.max(10, (days * 1440) + (hours * 60) + mins);
                d.status = "active";
                d.mode = "timed";
                d.assignedMinutes = totalMins;
                d.remainingSeconds = totalMins * 60L;
                saveCachedDevices();
                renderDevices();
                runAdminMutation("POST", getSyncApiUrl() + "/" + d.id, "{\"action\":\"set_duration\",\"minutes\":" + totalMins + "}", "Timer set: " + days + "d " + hours + "h " + mins + "m");
            })
            .setNeutralButton("Always ON", (dialog, which) -> {
                if (!ensureLoggedIn()) return;
                d.status = "active";
                d.mode = "all_time_on";
                d.remainingSeconds = 0;
                saveCachedDevices();
                renderDevices();
                runAdminMutation("POST", getSyncApiUrl() + "/" + d.id, "{\"action\":\"all_time_on\"}", d.name + " Always ON");
            })
            .setNegativeButton("Turn OFF", (dialog, which) -> {
                if (!ensureLoggedIn()) return;
                d.status = "blocked";
                d.mode = "all_time_off";
                d.remainingSeconds = 0;
                saveCachedDevices();
                renderDevices();
                runAdminMutation("POST", getSyncApiUrl() + "/" + d.id, "{\"action\":\"all_time_off\"}", d.name + " turned OFF");
            })
            .show();
    }

    private String formatRemaining(DeviceRecord d) {
        if ("pending".equals(d.status)) return "Waiting for Approval";
        if ("blocked".equals(d.status) || "all_time_off".equals(d.mode)) return "OFF (Admin Stopped)";
        if ("all_time_on".equals(d.mode)) return "Approved · Always ON";
        if ("expired".equals(d.status) || d.remainingSeconds <= 0) return "Timer Ended";
        long days = d.remainingSeconds / 86400;
        long h = (d.remainingSeconds % 86400) / 3600;
        long m = (d.remainingSeconds % 3600) / 60;
        long s = d.remainingSeconds % 60;
        if (days > 0) return String.format("%dd %02d:%02d:%02d left", days, h, m, s);
        return String.format("%02d:%02d:%02d left", h, m, s);
    }

    private void startTimerLoop() {
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                boolean changed = false;
                boolean expiredChanged = false;
                for (DeviceRecord d : devices) {
                    if ("active".equals(d.status) && "timed".equals(d.mode) && d.remainingSeconds > 0) {
                        d.remainingSeconds--;
                        if (d.remainingSeconds == 0) {
                            d.status = "expired";
                            expiredChanged = true;
                        }
                        changed = true;
                    }
                }
                if (expiredChanged) saveCachedDevices();
                if (changed) renderDevices();
                handler.postDelayed(this, 1000L);
            }
        }, 1000L);
    }

    private void startTitleAnimation() {
        final int[] colors = new int[]{
            Color.parseColor("#38BDF8"), Color.parseColor("#34D399"),
            Color.parseColor("#FBBF24"), Color.parseColor("#F43F5E"),
            Color.parseColor("#38BDF8")
        };
        final Matrix m = new Matrix();
        tvAdminTitle.post(() -> {
            final float w = Math.max(1f, tvAdminTitle.getWidth());
            final LinearGradient shader = new LinearGradient(0, 0, w, 0, colors, null, Shader.TileMode.REPEAT);
            tvAdminTitle.getPaint().setShader(shader);
            handler.post(new Runnable() {
                @Override
                public void run() {
                    hueShift += w * 0.025f;
                    m.setTranslate(hueShift, 0);
                    shader.setLocalMatrix(m);
                    tvAdminTitle.invalidate();
                    handler.postDelayed(this, 40L);
                }
            });
        });
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        super.onDestroy();
    }
}
