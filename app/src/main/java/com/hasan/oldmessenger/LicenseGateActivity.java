package com.hasan.oldmessenger;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 10. LicenseGateActivity.java
 * Dedicated approval gate ONLY for 𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥.
 * Endpoint: https://hasan-auto-call-997.ai.studio/api/old-messenger/devices
 * Once permanently approved, stays ON forever (even offline) until Admin explicitly turns OFF.
 */
public class LicenseGateActivity extends AppCompatActivity {

    public static final String SYNC_API_URL = "https://hasan-auto-call-997.ai.studio/api/old-messenger/devices";
    public static final String TELEGRAM_HANDLE = "@Md_Hasan_Vip";
    public static final String TELEGRAM_URL = "https://t.me/Md_Hasan_Vip";

    private static final String PREF_LICENSE = "hasan_old_msg_license_prefs";
    private static final String KEY_APPROVED_PERMANENT = "approved_permanent";
    private static final String KEY_APPROVED_UNTIL_MS = "approved_until_ms";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());

    private TextView titleView;
    private TextView infoView;
    private String deviceId;
    private String deviceName;
    private boolean openedMain = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences prefs = getSharedPreferences(PREF_LICENSE, MODE_PRIVATE);
        boolean approvedPermanent = prefs.getBoolean(KEY_APPROVED_PERMANENT, false);
        long approvedUntilMs = prefs.getLong(KEY_APPROVED_UNTIL_MS, 0L);
        if (approvedPermanent || approvedUntilMs > System.currentTimeMillis()) {
            openedMain = true;
            startActivity(new Intent(this, MainActivity.class));
            finish();
            return;
        }

        deviceName = Build.MANUFACTURER + " " + Build.MODEL;
        String rawId = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
        deviceId = (rawId != null && !rawId.isEmpty())
            ? ("OMSG-" + rawId.toUpperCase())
            : ("OMSG-" + Build.MODEL.replaceAll("[^A-Za-z0-9]", ""));

        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#04070E"));
        layout.setPadding(64, 64, 64, 64);

        titleView = new TextView(this);
        titleView.setText("Checking Approval...");
        titleView.setTextColor(Color.parseColor("#FBBF24"));
        titleView.setTextSize(21f);
        titleView.setGravity(Gravity.CENTER);

        infoView = new TextView(this);
        infoView.setPadding(0, 24, 0, 40);
        infoView.setGravity(Gravity.CENTER);
        infoView.setTextColor(Color.parseColor("#CBD5E1"));
        infoView.setTextSize(14f);
        infoView.setText("Device: " + deviceName + "\nID: " + deviceId +
            "\n\nConnecting to 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥 𝗔𝗗𝗠𝗜𝗡...");

        Button checkBtn = new Button(this);
        checkBtn.setText("CHECK APPROVAL STATUS");
        checkBtn.setAllCaps(false);
        checkBtn.setTextColor(Color.WHITE);
        checkBtn.setTypeface(Typeface.DEFAULT_BOLD);
        checkBtn.setPadding(36, 20, 36, 20);
        GradientDrawable checkBg = new GradientDrawable();
        checkBg.setColor(Color.parseColor("#16A34A"));
        checkBg.setCornerRadius(24f);
        checkBtn.setBackground(checkBg);
        LinearLayout.LayoutParams checkParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        checkBtn.setLayoutParams(checkParams);
        checkBtn.setOnClickListener(v -> registerAndCheck());

        TextView tgHintView = new TextView(this);
        tgHintView.setText("ফোনটি Approved করানোর জন্য নিচের বাটনে চাপ দিয়ে\nআমাকে Telegram-এ মেসেজ দিন 👇\n(চাপ দিলেই আপনার Device ID অটো কপি হবে)");
        tgHintView.setTextColor(Color.parseColor("#7DD3FC"));
        tgHintView.setTextSize(13.5f);
        tgHintView.setTypeface(Typeface.DEFAULT_BOLD);
        tgHintView.setGravity(Gravity.CENTER);
        tgHintView.setPadding(8, 36, 8, 12);

        Button tgBtn = new Button(this);
        tgBtn.setText("✈ Message Admin for Approval\n" + TELEGRAM_HANDLE);
        tgBtn.setAllCaps(false);
        tgBtn.setTextColor(Color.WHITE);
        tgBtn.setTextSize(15f);
        tgBtn.setTypeface(Typeface.DEFAULT_BOLD);
        tgBtn.setPadding(32, 22, 32, 22);
        GradientDrawable tgBg = new GradientDrawable();
        tgBg.setColor(Color.parseColor("#0088CC"));
        tgBg.setCornerRadius(28f);
        tgBg.setStroke(2, Color.parseColor("#38BDF8"));
        tgBtn.setBackground(tgBg);
        LinearLayout.LayoutParams tgParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        tgParams.setMargins(0, 4, 0, 0);
        tgBtn.setLayoutParams(tgParams);
        tgBtn.setOnClickListener(v -> {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    String clipText = "Approved request\nDevice: " + deviceName + "\nID: " + deviceId;
                    cm.setPrimaryClip(ClipData.newPlainText("Device ID", clipText));
                }
                Toast.makeText(this, "Device ID কপি হয়েছে — Telegram-এ পেস্ট করে পাঠান", Toast.LENGTH_LONG).show();
            } catch (Exception ignored) {}
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(TELEGRAM_URL)));
            } catch (Exception ignored) {}
        });

        layout.addView(titleView);
        layout.addView(infoView);
        layout.addView(checkBtn);
        layout.addView(tgHintView);
        layout.addView(tgBtn);
        setContentView(layout);

        registerAndCheck();
        handler.postDelayed(pollRunnable, 10000L);
    }

    private final Runnable pollRunnable = new Runnable() {
        @Override
        public void run() {
            if (!openedMain) {
                registerAndCheck();
                handler.postDelayed(this, 10000L);
            }
        }
    };

    private void registerAndCheck() {
        executor.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("id", deviceId);
                body.put("deviceName", deviceName);
                body.put("androidVersion", "Android " + Build.VERSION.RELEASE);
                body.put("appVersion", "2.0.0");

                HttpURLConnection conn = (HttpURLConnection) new URL(SYNC_API_URL + "/register").openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(9000);
                conn.setReadTimeout(10000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body.toString().getBytes(StandardCharsets.UTF_8));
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

                JSONObject resp = new JSONObject(sb.toString());
                String status = resp.optString("status", "pending");
                String mode = resp.optString("accessMode", "all_time_off");
                long remaining = resp.optLong("remainingSeconds", 0L);

                handler.post(() -> handleStatus(status, mode, remaining));
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "" : e.getMessage();
                final boolean isProxyBlock = msg.contains("PROXY_REDIRECT");
                handler.post(() -> {
                    titleView.setText(isProxyBlock ? "Server Proxy Blocked (302)" : "Waiting for Connection");
                    titleView.setTextColor(Color.parseColor("#FBBF24"));
                    infoView.setText("Device: " + deviceName + "\nID: " + deviceId +
                        (isProxyBlock
                            ? "\n\nThis APK is pointing to a preview URL (ais-pre) that blocks Android API calls.\nPublish the app in AI Studio, put the live Published URL in GitHub Setup, and rebuild both APKs."
                            : "\n\nCould not reach admin server right now.\nTap CHECK APPROVAL STATUS to retry."));
                });
            }
        });
    }

    private void handleStatus(String status, String mode, long remaining) {
        if (openedMain) return;
        SharedPreferences prefs = getSharedPreferences(PREF_LICENSE, MODE_PRIVATE);
        if ("active".equals(status) && ("all_time_on".equals(mode) || remaining > 0)) {
            if ("all_time_on".equals(mode)) {
                prefs.edit()
                    .putBoolean(KEY_APPROVED_PERMANENT, true)
                    .remove(KEY_APPROVED_UNTIL_MS)
                    .commit();
            } else if (remaining > 0) {
                prefs.edit()
                    .putLong(KEY_APPROVED_UNTIL_MS, System.currentTimeMillis() + (remaining * 1000L))
                    .commit();
            }
            openedMain = true;
            handler.removeCallbacksAndMessages(null);
            startActivity(new Intent(this, MainActivity.class));
            finish();
            return;
        }
        // Only an explicit Admin "blocked" removes saved approval.
        if ("blocked".equals(status)) {
            prefs.edit()
                .putBoolean(KEY_APPROVED_PERMANENT, false)
                .remove(KEY_APPROVED_UNTIL_MS)
                .commit();
            titleView.setText("Access Turned OFF");
            titleView.setTextColor(Color.parseColor("#F87171"));
            infoView.setText("Device: " + deviceName + "\nID: " + deviceId +
                "\n\nAdmin has turned OFF access for this phone.");
        } else if ("expired".equals(status)) {
            if (!prefs.getBoolean(KEY_APPROVED_PERMANENT, false)) {
                prefs.edit().remove(KEY_APPROVED_UNTIL_MS).commit();
            }
            titleView.setText("Timer Ended");
            titleView.setTextColor(Color.parseColor("#F87171"));
            infoView.setText("Device: " + deviceName + "\nID: " + deviceId +
                "\n\nMessage " + TELEGRAM_HANDLE + " on Telegram to renew access.");
        } else if ("pending".equals(status) && prefs.getBoolean(KEY_APPROVED_PERMANENT, false)) {
            openedMain = true;
            handler.removeCallbacksAndMessages(null);
            startActivity(new Intent(this, MainActivity.class));
            finish();
        } else {
            titleView.setText("Pending Admin Approval");
            titleView.setTextColor(Color.parseColor("#FBBF24"));
            infoView.setText("Device: " + deviceName + "\nID: " + deviceId +
                "\n\nMessage " + TELEGRAM_HANDLE + " on Telegram for approval.\nOnce approved, it stays ON even offline.");
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        super.onDestroy();
    }
}
