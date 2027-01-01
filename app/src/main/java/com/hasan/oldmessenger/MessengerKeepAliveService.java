package com.hasan.oldmessenger;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

/**
 * 11. MessengerKeepAliveService.java
 * Lightweight foreground service keeping calls and Messenger session alive when minimized.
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
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥")
            .setContentText("Messenger session & calls active")
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
        startForeground(NOTIFICATION_ID, notification);
        return START_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Old Messenger Active Session",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
