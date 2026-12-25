package io.github.jsackey101.workout;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Ongoing notification showing the running rest / timed-set countdown.
 * Android renders the countdown itself (chronometer), so it keeps ticking while the app
 * is in the background or the phone is locked. The end-of-timer alert is a separate,
 * exactly scheduled notification from @capacitor/local-notifications.
 */
@CapacitorPlugin(name = "TimerNotification")
public class TimerNotificationPlugin extends Plugin {

    private static final String CHANNEL_ID = "timer_live";
    private static final int NOTIFICATION_ID = 2001;

    @Override
    public void load() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Running timer", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Live countdown while a rest or timed set is running");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        getContext().getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    /** show({ title, body, endsAt?: epoch ms, paused?: boolean }) */
    @SuppressLint("MissingPermission") // checked below
    @PluginMethod
    public void show(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            call.resolve();
            return;
        }
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch != null) launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(
            ctx, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_workout)
            .setColor(0xFFC6F432)
            .setContentTitle(call.getString("title", "Timer"))
            .setContentText(call.getString("body", ""))
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

        Long endsAt = call.getLong("endsAt");
        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        if (!paused && endsAt != null) {
            b.setWhen(endsAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
            long left = endsAt - System.currentTimeMillis();
            if (left > 0) b.setTimeoutAfter(left); // disappear at zero instead of counting negative
        }
        NotificationManagerCompat.from(ctx).notify(NOTIFICATION_ID, b.build());
        call.resolve();
    }

    @PluginMethod
    public void hide(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancel(NOTIFICATION_ID);
        call.resolve();
    }
}
