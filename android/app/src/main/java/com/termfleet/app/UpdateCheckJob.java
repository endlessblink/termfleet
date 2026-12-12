package com.termfleet.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

/**
 * Looks for a newer TermFleet app on the update server (the same pattern as the other apps:
 * a small version file beside the APK) and, when there is one, shows a notification. Tapping
 * it installs the update. Runs when the app opens and every 6 hours, only with a network.
 */
public class UpdateCheckJob extends JobService {
    private static final int JOB_NOW = 7101;
    private static final int JOB_PERIODIC = 7102;
    private static final int NOTIFICATION_ID = 7103;
    static final String CHANNEL = "app-updates";

    /** Called on every app open: one check now, and makes sure the 6-hourly check exists. */
    public static void schedule(Context context) {
        // The update check must never stop the app from opening: any problem here is ignored.
        try {
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            ComponentName service = new ComponentName(context, UpdateCheckJob.class);
            scheduler.schedule(new JobInfo.Builder(JOB_NOW, service)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .build());
            if (scheduler.getPendingJob(JOB_PERIODIC) == null) {
                // Persisted (survives a phone restart) needs RECEIVE_BOOT_COMPLETED in the manifest;
                // without it Android throws, which crashed the app on open (12 Dec 2026).
                scheduler.schedule(new JobInfo.Builder(JOB_PERIODIC, service)
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .setPeriodic(6 * 60 * 60 * 1000L)
                        .setPersisted(true)
                        .build());
            }
        } catch (RuntimeException e) {
            android.util.Log.w("TermFleetUpdate", "Could not schedule the update check", e);
        }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean retry = false;
                try {
                    UpdateInfo info = UpdateInfo.fetch(UpdateCheckJob.this);
                    if (info.isNewerThanInstalled(UpdateCheckJob.this)) notifyUpdate(info);
                    else cancelNotification(UpdateCheckJob.this);
                } catch (Exception e) {
                    // Offline or server down: try again later, never bother the user about it.
                    retry = params.getJobId() == JOB_NOW;
                }
                jobFinished(params, retry);
            }
        }, "termfleet-update-check").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    private void notifyUpdate(UpdateInfo info) {
        SharedPreferences prefs = getSharedPreferences("updates", MODE_PRIVATE);
        // One notification per new version: dismissing it is not undone every 6 hours.
        if (prefs.getLong("notifiedVersionCode", 0) == info.versionCode) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                    getString(R.string.update_channel), NotificationManager.IMPORTANCE_DEFAULT));
        }
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, UpdateActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        android.app.Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new android.app.Notification.Builder(this, CHANNEL)
                : new android.app.Notification.Builder(this);
        manager.notify(NOTIFICATION_ID, builder
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(getString(R.string.update_title))
                .setContentText(getString(R.string.update_text, info.versionName))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
        prefs.edit().putLong("notifiedVersionCode", info.versionCode).apply();
    }

    static void cancelNotification(Context context) {
        NotificationManager manager = (NotificationManager) context.getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(NOTIFICATION_ID);
    }
}
