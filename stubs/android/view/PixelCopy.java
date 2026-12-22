package android.view;

/** Compile-time stub: the class exists on Android 8+ (API 26); never packaged. */
public final class PixelCopy {
    public interface OnPixelCopyFinishedListener { void onPixelCopyFinished(int copyResult); }
    public static void request(Window source, android.graphics.Bitmap dest, OnPixelCopyFinishedListener listener, android.os.Handler handler) { }
}
