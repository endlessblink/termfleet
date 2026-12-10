package com.termfleet.app;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** The update server's version file: {"versionCode":…,"versionName":"…","sha256":"…"}. */
final class UpdateInfo {
    final long versionCode;
    final String versionName;
    final String sha256;

    private UpdateInfo(long versionCode, String versionName, String sha256) {
        this.versionCode = versionCode;
        this.versionName = versionName;
        this.sha256 = sha256;
    }

    static String baseUrl(Context context) {
        String base = context.getString(R.string.updateBaseUrl);
        return base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
    }

    static UpdateInfo fetch(Context context) throws IOException {
        HttpURLConnection connection = open(baseUrl(context) + "/termfleet.json");
        try {
            if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
            JSONObject json = new JSONObject(read(connection.getInputStream()));
            String sha = json.getString("sha256").toLowerCase();
            if (!sha.matches("[0-9a-f]{64}")) throw new IOException("bad sha256");
            return new UpdateInfo(json.getLong("versionCode"), json.optString("versionName", ""), sha);
        } catch (org.json.JSONException e) {
            throw new IOException(e);
        } finally {
            connection.disconnect();
        }
    }

    boolean isNewerThanInstalled(Context context) {
        return versionCode > installedVersionCode(context);
    }

    @SuppressWarnings("deprecation")
    static long installedVersionCode(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return Long.MAX_VALUE;
        }
    }

    static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(10_000);
        connection.setReadTimeout(60_000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        return connection;
    }

    private static String read(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > 64 * 1024) throw new IOException("version file too large");
            }
            return out.toString("UTF-8");
        } finally {
            in.close();
        }
    }
}
