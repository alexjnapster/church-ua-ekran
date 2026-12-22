package ua.church.kiosk;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Android's installer answers here; when it needs a person to press «Встановити», its screen is opened. */
public class UpdateReceiver extends BroadcastReceiver {
    private static void note(Context c, String state, boolean failed) {
        android.content.SharedPreferences.Editor e = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE).edit();
        e.putString("update_state", state);
        if (failed) e.putBoolean("relaunch_after_update", false);
        e.apply();
    }

    @Override
    public void onReceive(Context c, Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = (Intent) i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    c.startActivity(confirm);
                } catch (Exception ignored) {
                }
            }
            note(c, "ask", false);
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            // nothing was replaced: forget the relaunch and keep the reason for «screen health»
            note(c, "apk-fail " + st, true);
        }
    }
}
