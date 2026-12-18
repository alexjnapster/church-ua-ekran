package android.webkit;

/** Compile-time stand-in for the API 26 class (the build compiles against API 23). Never packed into the APK:
 *  on Android 8+ the framework's own class is used, older systems never call onRenderProcessGone. */
public abstract class RenderProcessGoneDetail {
    public abstract boolean didCrash();
}
