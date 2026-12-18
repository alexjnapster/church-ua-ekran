package ua.church.kiosk;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After a power cut the hall screen comes back by itself (the manager can switch this off in the app). */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        android.content.SharedPreferences sp = ctx.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        boolean updated = "android.intent.action.MY_PACKAGE_REPLACED".equals(intent.getAction()) && sp.getBoolean("relaunch_after_update", false);
        if (updated) sp.edit().putBoolean("relaunch_after_update", false).apply();
        // after its own update the screen returns to where it was, even with autostart off
        if (!updated && !sp.getBoolean("autostart", true)) return;
        try {
            Intent i = new Intent(ctx, MainActivity.class).putExtra(MainActivity.EXTRA_AUTO, true);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            ctx.startActivity(i);
        } catch (Exception ignored) {
            // Android 10+ may block a start from the background; the HOME mode covers those devices.
        }
    }
}
