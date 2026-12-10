package com.termfleet.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Toast;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Opened from the "update ready" notification: downloads the new APK, checks it matches the
 * version file's sha256, and hands it to Android's installer (Android shows its own confirm
 * screen). No screen of its own beyond short toasts.
 */
public class UpdateActivity extends Activity {
    private boolean askedForInstallPermission;
    private boolean started;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        askedForInstallPermission = savedInstanceState != null && savedInstanceState.getBoolean("asked");
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBoolean("asked", askedForInstallPermission);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (started) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            if (askedForInstallPermission) {
                // Came back without allowing it.
                Toast.makeText(this, R.string.update_needs_permission, Toast.LENGTH_LONG).show();
                finish();
                return;
            }
            askedForInstallPermission = true;
            Toast.makeText(this, R.string.update_allow_once, Toast.LENGTH_LONG).show();
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())));
            return;
        }
        started = true;
        Toast.makeText(this, R.string.update_downloading, Toast.LENGTH_SHORT).show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                final int error = install();
                if (error != 0) {
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            Toast.makeText(UpdateActivity.this, error, Toast.LENGTH_LONG).show();
                        }
                    });
                }
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        finish();
                    }
                });
            }
        }, "termfleet-update-install").start();
    }

    /** Returns 0 when Android's installer took over, otherwise a message to show. */
    private int install() {
        PackageInstaller.Session session = null;
        try {
            UpdateInfo info = UpdateInfo.fetch(this);
            if (!info.isNewerThanInstalled(this)) {
                UpdateCheckJob.cancelNotification(this);
                return R.string.update_already_current;
            }
            PackageInstaller installer = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params =
                    new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(getPackageName());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            }
            session = installer.openSession(installer.createSession(params));
            HttpURLConnection connection = UpdateInfo.open(UpdateInfo.baseUrl(this) + "/termfleet.apk");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try {
                if (connection.getResponseCode() != 200) return R.string.update_failed;
                InputStream in = connection.getInputStream();
                OutputStream out = session.openWrite("termfleet.apk", 0, -1);
                try {
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buffer)) > 0) {
                        digest.update(buffer, 0, n);
                        out.write(buffer, 0, n);
                    }
                    session.fsync(out);
                } finally {
                    out.close();
                    in.close();
                }
            } finally {
                connection.disconnect();
            }
            if (!hex(digest.digest()).equals(info.sha256)) {
                session.abandon();
                return R.string.update_failed;
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent status = PendingIntent.getBroadcast(this, 0,
                    new Intent(this, InstallReceiver.class), flags);
            session.commit(status.getIntentSender());
            session.close();
            UpdateCheckJob.cancelNotification(this);
            return 0;
        } catch (IOException | NoSuchAlgorithmException | RuntimeException e) {
            if (session != null) session.abandon();
            return R.string.update_failed;
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(String.format("%02x", b));
        return out.toString();
    }
}
