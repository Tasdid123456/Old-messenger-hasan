package com.hasan.oldmessenger;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * 11. MessengerKeepAliveService.java
 * Lightweight foreground service keeping calls and Messenger session alive when minimized.
 * Crash-proof on Android 7 through Android 16 (guards FGS microphone permission on API 34+).
 */
public class MessengerKeepAliveService extends Service {

    private static final String CHANNEL_ID = "old_messenger_keep_alive";
    private static final int NOTIFICATION_ID = 7201;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥")
                .setContentText("Messenger session & calls active")
                .setSmallIcon(android.R.drawable.sym_action_call)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
            boolean hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int fgsType = hasMic
                    ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && hasMic) {
                    fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                }
                startForeground(NOTIFICATION_ID, notification, fgsType);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return START_STICKY;
        } catch (Throwable ignored) {
            try {
                stopSelf();
            } catch (Throwable ignored2) {}
            return START_NOT_STICKY;
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Old Messenger Active Session",
                    NotificationManager.IMPORTANCE_LOW
                );
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) {
                    manager.createNotificationChannel(channel);
                }
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
